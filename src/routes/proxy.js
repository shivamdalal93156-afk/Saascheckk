import express from 'express';
import { query } from '../config/db.js';
import { decrypt } from '../config/encrypt.js';
import crypto from 'crypto';

const router = express.Router();

// Helper to calculate token cost based on model name
export function calculateCost(model, inputTokens, outputTokens) {
  const m = (model || '').toLowerCase();
  let inputRate = 5 / 1000000;  // $5 per MTok default
  let outputRate = 15 / 1000000; // $15 per MTok default

  if (m.includes('haiku')) {
    inputRate = 1 / 1000000;   // $1 per MTok
    outputRate = 5 / 1000000;  // $5 per MTok
  } else if (m.includes('sonnet')) {
    inputRate = 3 / 1000000;   // $3 per MTok
    outputRate = 15 / 1000000; // $15 per MTok
  } else if (m.includes('opus')) {
    inputRate = 15 / 1000000;
    outputRate = 75 / 1000000;
  } else if (m.includes('gpt-4o-mini')) {
    inputRate = 0.15 / 1000000;
    outputRate = 0.6 / 1000000;
  } else if (m.includes('gpt-4o')) {
    inputRate = 5 / 1000000;
    outputRate = 15 / 1000000;
  } else if (m.includes('o1') || m.includes('o3')) {
    inputRate = 15 / 1000000;
    outputRate = 60 / 1000000;
  }

  const cost = (inputTokens * inputRate) + (outputTokens * outputRate);
  return Number(cost.toFixed(6));
}

// Out-of-band logger function (strict fail-open)
export async function logRequestAsync({
  orgId,
  developerKeyId,
  sessionId,
  provider,
  model,
  promptText,
  completionText,
  usage,
  projectName
}) {
  try {
    const inputTokens = usage 
      ? (usage.input_tokens || usage.prompt_tokens || 0) 
      : 0;
    const outputTokens = usage 
      ? (usage.output_tokens || usage.completion_tokens || 0) 
      : 0;
    const costUsd = calculateCost(model, inputTokens, outputTokens);

    await query(
      `INSERT INTO prompt_logs (
        org_id, developer_key_id, session_id, provider, model, 
        prompt_text, completion_text, input_tokens, output_tokens, cost_usd, project_name
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        orgId,
        developerKeyId,
        sessionId,
        provider,
        model,
        promptText,
        completionText,
        Number(inputTokens),
        Number(outputTokens),
        costUsd,
        projectName
      ]
    );

    // 1. Fetch recent prompts in the active session to perform loop detection
    const sessionLogs = await query(
      `SELECT id, prompt_text, created_at 
       FROM prompt_logs 
       WHERE session_id = $1 
       ORDER BY created_at ASC`,
      [sessionId]
    );

    // Import dynamically to avoid circular dependencies
    const { detectLoop } = await import('../services/loopDetector.js');
    const detection = detectLoop(sessionLogs.rows);

    if (detection.isLoop) {
      // Check if loop has already been flagged for this session
      const existingRes = await query(
        `SELECT id FROM loop_resolutions WHERE org_id = $1 AND session_id = $2`,
        [orgId, sessionId]
      );

      if (existingRes.rows.length === 0) {
        // Calculate loop token counts and wasted cost
        const promptIds = detection.loopPrompts.map(p => p.id);
        const statsRes = await query(
          `SELECT SUM(input_tokens + output_tokens) as total_tokens, SUM(cost_usd) as total_cost 
           FROM prompt_logs 
           WHERE id = ANY($1)`,
          [promptIds]
        );
        const totalWastedTokens = statsRes.rows[0]?.total_tokens || 0;
        const totalWastedCost = statsRes.rows[0]?.total_cost || 0.0;

        const loopDetails = {
          prompt_ids: promptIds,
          jaccard_scores: detection.jaccardScores,
          flagged_at: new Date().toISOString()
        };

        // Insert pending resolution record
        await query(
          `INSERT INTO loop_resolutions (
            org_id, session_id, developer_key_id, project_name, 
            loop_details, estimated_tokens_saved, estimated_cost_saved, status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')
          ON CONFLICT (org_id, session_id) DO NOTHING`,
          [
            orgId,
            sessionId,
            developerKeyId,
            projectName,
            JSON.stringify(loopDetails),
            Number(totalWastedTokens),
            Number(totalWastedCost)
          ]
        );

        // Async trigger suggestion generation out-of-band
        const { generateLoopResolution } = await import('../services/suggestionGenerator.js');
        generateLoopResolution(
          orgId,
          sessionId,
          developerKeyId,
          projectName,
          provider,
          detection.loopPrompts
        ).catch(e => console.error('[Loop Resolution Trigger Error]:', e.message));
      }
    }
  } catch (err) {
    // Fail-open: Catch and log database errors to stderr without breaking the gateway flow
    console.error('[SaaSCheck Proxy Logging Error] Fail-open catch:', err.message);
  }
}

// Extract prompt text in a standardized conversational JSON string
function formatPromptText(body) {
  if (body && body.messages) {
    return JSON.stringify(body.messages);
  }
  return '';
}

// Helper to determine session id (30-min window)
async function getOrCreateSession(developerKeyId, projectName) {
  try {
    const res = await query(
      `SELECT session_id, created_at FROM prompt_logs 
       WHERE developer_key_id = $1 AND project_name = $2 
       ORDER BY created_at DESC LIMIT 1`,
      [developerKeyId, projectName]
    );

    if (res.rows.length > 0) {
      const lastCreatedAt = new Date(res.rows[0].created_at).getTime();
      const diffMs = Date.now() - lastCreatedAt;
      if (diffMs < 30 * 60 * 1000) {
        return res.rows[0].session_id;
      }
    }
  } catch (err) {
    console.error('[SaaSCheck Proxy Session Resolution Error] Fail-open fallback:', err.message);
  }
  return crypto.randomUUID();
}

// ----------------------------------------------------
// Endpoints
// ----------------------------------------------------

// 1. OpenAI Proxy Endpoint
router.post('/proxy/openai/v1/chat/completions', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid Authorization header' });
  }
  const virtualKey = authHeader.slice(7).trim();

  try {
    const devKeyRes = await query(
      'SELECT id, org_id, developer_name FROM developer_keys WHERE api_key = $1',
      [virtualKey]
    );
    if (devKeyRes.rows.length === 0) {
      return res.status(401).json({ error: 'Unauthorized: Invalid developer API key' });
    }
    const { id: developerKeyId, org_id: orgId } = devKeyRes.rows[0];

    const integrationRes = await query(
      "SELECT encrypted_api_key FROM integrations WHERE org_id = $1 AND provider = 'openai'",
      [orgId]
    );
    if (integrationRes.rows.length === 0) {
      return res.status(422).json({ error: 'Unprocessable Entity: OpenAI integration is not configured for this organization' });
    }
    const realApiKey = decrypt(integrationRes.rows[0].encrypted_api_key);

    const projectName = req.headers['x-project-name'] || req.headers['x-project-path'] || 'default-project';
    const sessionId = await getOrCreateSession(developerKeyId, projectName);

    const model = req.body.model || 'unknown-model';
    const promptText = formatPromptText(req.body);

    const upstreamUrl = 'https://api.openai.com/v1/chat/completions';
    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${realApiKey}`
    };

    console.log(`[Proxy] Forwarding OpenAI request to upstream for org ${orgId}...`);
    const upstreamResponse = await fetch(upstreamUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(req.body)
    });

    if (!upstreamResponse.ok) {
      const errorText = await upstreamResponse.text();
      return res.status(upstreamResponse.status)
        .set('Content-Type', upstreamResponse.headers.get('content-type') || 'application/json')
        .send(errorText);
    }

    if (req.body.stream) {
      res.writeHead(upstreamResponse.status, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      });

      const reader = upstreamResponse.body.getReader();
      const decoder = new TextDecoder();
      let fullCompletionText = '';
      let aggregatedUsage = null;

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          res.write(value);

          try {
            const chunkStr = decoder.decode(value, { stream: true });
            const lines = chunkStr.split('\n');
            for (const line of lines) {
              const trimmed = line.trim();
              if (trimmed.startsWith('data: ')) {
                const dataStr = trimmed.slice(6);
                if (dataStr === '[DONE]') continue;
                try {
                  const parsed = JSON.parse(dataStr);
                  if (parsed.choices?.[0]?.delta?.content) {
                    fullCompletionText += parsed.choices[0].delta.content;
                  }
                  if (parsed.usage) {
                    aggregatedUsage = parsed.usage;
                  }
                } catch (e) {
                  // Ignore parser issues on partial event chunks
                }
              }
            }
          } catch (err) {
            // Fail-open response parsing error
          }
        }
      } finally {
        res.end();
      }

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'openai',
        model,
        promptText,
        completionText: fullCompletionText,
        usage: aggregatedUsage,
        projectName
      });

    } else {
      const responseData = await upstreamResponse.json();
      res.status(upstreamResponse.status).json(responseData);

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'openai',
        model,
        promptText,
        completionText: responseData.choices?.[0]?.message?.content || '',
        usage: responseData.usage || null,
        projectName
      });
    }

  } catch (err) {
    console.error('[OpenAI Proxy Error]:', err.message);
    return res.status(502).json({ error: `Bad Gateway: ${err.message}` });
  }
});

// 2. Anthropic Proxy Endpoint
router.post('/proxy/anthropic/v1/messages', async (req, res) => {
  const virtualKey = req.headers['x-api-key'] || '';
  if (!virtualKey) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid x-api-key header' });
  }

  try {
    const devKeyRes = await query(
      'SELECT id, org_id, developer_name FROM developer_keys WHERE api_key = $1',
      [virtualKey]
    );
    if (devKeyRes.rows.length === 0) {
      return res.status(401).json({ error: 'Unauthorized: Invalid developer API key' });
    }
    const { id: developerKeyId, org_id: orgId } = devKeyRes.rows[0];

    const integrationRes = await query(
      "SELECT encrypted_api_key FROM integrations WHERE org_id = $1 AND provider = 'anthropic'",
      [orgId]
    );
    if (integrationRes.rows.length === 0) {
      return res.status(422).json({ error: 'Unprocessable Entity: Anthropic integration is not configured for this organization' });
    }
    const realApiKey = decrypt(integrationRes.rows[0].encrypted_api_key);

    const projectName = req.headers['x-project-name'] || req.headers['x-project-path'] || 'default-project';
    const sessionId = await getOrCreateSession(developerKeyId, projectName);

    const model = req.body.model || 'unknown-model';
    const promptText = formatPromptText(req.body);

    const upstreamUrl = 'https://api.anthropic.com/v1/messages';
    const headers = {
      'Content-Type': 'application/json',
      'x-api-key': realApiKey,
      'anthropic-version': req.headers['anthropic-version'] || '2023-06-01'
    };

    console.log(`[Proxy] Forwarding Anthropic request to upstream for org ${orgId}...`);
    const upstreamResponse = await fetch(upstreamUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(req.body)
    });

    if (!upstreamResponse.ok) {
      const errorText = await upstreamResponse.text();
      return res.status(upstreamResponse.status)
        .set('Content-Type', upstreamResponse.headers.get('content-type') || 'application/json')
        .send(errorText);
    }

    if (req.body.stream) {
      res.writeHead(upstreamResponse.status, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      });

      const reader = upstreamResponse.body.getReader();
      const decoder = new TextDecoder();
      let fullCompletionText = '';
      let aggregatedUsage = null;

      try {
        let currentEvent = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          res.write(value);

          try {
            const chunkStr = decoder.decode(value, { stream: true });
            const lines = chunkStr.split('\n');
            for (const line of lines) {
              const trimmed = line.trim();
              if (trimmed.startsWith('event: ')) {
                currentEvent = trimmed.slice(7);
              } else if (trimmed.startsWith('data: ')) {
                const dataStr = trimmed.slice(6);
                try {
                  const parsed = JSON.parse(dataStr);
                  if (currentEvent === 'content_block_delta' && parsed.delta?.text) {
                    fullCompletionText += parsed.delta.text;
                  }
                  if (parsed.message?.usage) {
                    aggregatedUsage = parsed.message.usage;
                  }
                  if (parsed.usage) {
                    aggregatedUsage = { ...aggregatedUsage, ...parsed.usage };
                  }
                } catch (e) {
                  // Ignore JSON parse errors on fragments
                }
              }
            }
          } catch (err) {
            // Fail-open response parsing error
          }
        }
      } finally {
        res.end();
      }

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'anthropic',
        model,
        promptText,
        completionText: fullCompletionText,
        usage: aggregatedUsage,
        projectName
      });

    } else {
      const responseData = await upstreamResponse.json();
      res.status(upstreamResponse.status).json(responseData);

      let textContent = '';
      if (responseData.content && Array.isArray(responseData.content)) {
        textContent = responseData.content
          .filter(c => c.type === 'text')
          .map(c => c.text)
          .join('');
      }

      logRequestAsync({
        orgId,
        developerKeyId,
        sessionId,
        provider: 'anthropic',
        model,
        promptText,
        completionText: textContent,
        usage: responseData.usage || null,
        projectName
      });
    }

  } catch (err) {
    console.error('[Anthropic Proxy Error]:', err.message);
    return res.status(502).json({ error: `Bad Gateway: ${err.message}` });
  }
});

export default router;
