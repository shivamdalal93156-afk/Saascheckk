import express from 'express';
import { query } from '../config/db.js';
import { encrypt, decrypt } from '../config/encrypt.js';
import { requireAuth } from '../middleware/auth.js';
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
        prompt_text, completion_text, input_tokens, output_tokens, cost_usd, project_name, cost_is_estimated
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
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
        projectName,
        true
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

// 1. OpenAI-Compatible Proxy Endpoint
router.post('/proxy/openai-compatible/*', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const xApiKey = req.headers['x-api-key'] || '';
  let virtualKey = '';
  if (authHeader.startsWith('Bearer ')) {
    virtualKey = authHeader.slice(7).trim();
  } else if (xApiKey) {
    virtualKey = xApiKey.trim();
  }

  if (!virtualKey) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid API key' });
  }

  try {
    const devKeyRes = await query(
      `SELECT dk.id as developer_key_id, dk.org_id, dk.developer_name, r.encrypted_upstream_api_key, r.upstream_base_url, r.compatibility_mode
       FROM developer_keys dk 
       JOIN proxy_routes r ON dk.proxy_route_id = r.id 
       WHERE dk.api_key = $1`,
      [virtualKey]
    );
    if (devKeyRes.rows.length === 0) {
      return res.status(401).json({ error: 'Unauthorized: Invalid developer API key' });
    }
    const { developer_key_id: developerKeyId, org_id: orgId, encrypted_upstream_api_key: encryptedUpstreamApiKey, upstream_base_url: upstreamBaseUrl, compatibility_mode: compatibilityMode } = devKeyRes.rows[0];

    // Validate compatibility mode
    if (compatibilityMode !== 'openai-compatible') {
      return res.status(400).json({ error: `Bad Request: Key compatibility mode is ${compatibilityMode}, but route is openai-compatible.` });
    }

    const realApiKey = decrypt(encryptedUpstreamApiKey);
    const projectName = req.headers['x-project-name'] || req.headers['x-project-path'] || 'default-project';
    const sessionId = await getOrCreateSession(developerKeyId, projectName);

    const model = req.body.model || 'unknown-model';
    const promptText = formatPromptText(req.body);

    const trailingPath = req.params[0] || '';
    const base = upstreamBaseUrl.endsWith('/') ? upstreamBaseUrl : upstreamBaseUrl + '/';
    const cleanPath = trailingPath.startsWith('/') ? trailingPath.slice(1) : trailingPath;
    const queryString = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    const upstreamUrl = `${base}${cleanPath}${queryString}`;

    const headers = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${realApiKey}`
    };

    console.log(`[Proxy] Forwarding OpenAI-compatible request to ${upstreamUrl} for org ${orgId}...`);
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
    console.error('[OpenAI Proxy Error]:', err.message, err.stack, err.cause);
    return res.status(502).json({ error: `Bad Gateway: ${err.message}` });
  }
});

// 2. Anthropic-Compatible Proxy Endpoint
router.post('/proxy/anthropic-compatible/*', async (req, res) => {
  const authHeader = req.headers.authorization || '';
  const xApiKey = req.headers['x-api-key'] || '';
  let virtualKey = '';
  if (authHeader.startsWith('Bearer ')) {
    virtualKey = authHeader.slice(7).trim();
  } else if (xApiKey) {
    virtualKey = xApiKey.trim();
  }

  if (!virtualKey) {
    return res.status(401).json({ error: 'Unauthorized: Missing or invalid API key' });
  }

  try {
    const devKeyRes = await query(
      `SELECT dk.id as developer_key_id, dk.org_id, dk.developer_name, r.encrypted_upstream_api_key, r.upstream_base_url, r.compatibility_mode
       FROM developer_keys dk 
       JOIN proxy_routes r ON dk.proxy_route_id = r.id 
       WHERE dk.api_key = $1`,
      [virtualKey]
    );
    if (devKeyRes.rows.length === 0) {
      return res.status(401).json({ error: 'Unauthorized: Invalid developer API key' });
    }
    const { developer_key_id: developerKeyId, org_id: orgId, encrypted_upstream_api_key: encryptedUpstreamApiKey, upstream_base_url: upstreamBaseUrl, compatibility_mode: compatibilityMode } = devKeyRes.rows[0];

    // Validate compatibility mode
    if (compatibilityMode !== 'anthropic-compatible') {
      return res.status(400).json({ error: `Bad Request: Key compatibility mode is ${compatibilityMode}, but route is anthropic-compatible.` });
    }

    const realApiKey = decrypt(encryptedUpstreamApiKey);
    const projectName = req.headers['x-project-name'] || req.headers['x-project-path'] || 'default-project';
    const sessionId = await getOrCreateSession(developerKeyId, projectName);

    const model = req.body.model || 'unknown-model';
    const promptText = formatPromptText(req.body);

    const trailingPath = req.params[0] || '';
    const base = upstreamBaseUrl.endsWith('/') ? upstreamBaseUrl : upstreamBaseUrl + '/';
    const cleanPath = trailingPath.startsWith('/') ? trailingPath.slice(1) : trailingPath;
    const queryString = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    const upstreamUrl = `${base}${cleanPath}${queryString}`;

    const headers = {
      'Content-Type': 'application/json',
      'x-api-key': realApiKey,
      'anthropic-version': req.headers['anthropic-version'] || '2023-06-01'
    };

    console.log(`[Proxy] Forwarding Anthropic-compatible request to ${upstreamUrl} for org ${orgId}...`);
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

// POST /api/proxy-routes - Provision a new proxy route and generated developer key
router.post('/proxy-routes', requireAuth, async (req, res) => {
  const { label, upstream_base_url, upstream_api_key, compatibility_mode } = req.body;
  const org_id = req.user.orgId;

  if (!label || typeof label !== 'string' || label.trim() === '') {
    return res.status(400).json({ error: 'label is required.' });
  }
  if (!upstream_base_url || typeof upstream_base_url !== 'string' || upstream_base_url.trim() === '') {
    return res.status(400).json({ error: 'upstream_base_url is required.' });
  }
  if (!upstream_api_key || typeof upstream_api_key !== 'string' || upstream_api_key.trim() === '') {
    return res.status(400).json({ error: 'upstream_api_key is required.' });
  }
  if (!compatibility_mode || !['openai-compatible', 'anthropic-compatible'].includes(compatibility_mode)) {
    return res.status(400).json({ error: 'compatibility_mode must be either "openai-compatible" or "anthropic-compatible".' });
  }

  try {
    // 1. Encrypt upstream key
    const encryptedKey = encrypt(upstream_api_key.trim());

    // 2. Insert proxy route
    const routeRes = await query(
      `INSERT INTO proxy_routes (org_id, label, upstream_base_url, encrypted_upstream_api_key, compatibility_mode)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, label, upstream_base_url, compatibility_mode, created_at`,
      [org_id, label.trim(), upstream_base_url.trim(), encryptedKey, compatibility_mode]
    );
    const proxyRoute = routeRes.rows[0];

    // 3. Generate virtual API key
    const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');

    // 4. Insert developer key linked to proxy route
    const devKeyRes = await query(
      `INSERT INTO developer_keys (org_id, developer_name, api_key, proxy_route_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, developer_name, api_key`,
      [org_id, `Key for ${label.trim()}`, virtualKey, proxyRoute.id]
    );

    return res.status(201).json({
      proxy_route: proxyRoute,
      developer_key: {
        id: devKeyRes.rows[0].id,
        developer_name: devKeyRes.rows[0].developer_name,
        api_key: devKeyRes.rows[0].api_key
      }
    });
  } catch (err) {
    console.error('[Proxy Route Provisioning Error]:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;
