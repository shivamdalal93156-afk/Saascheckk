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

    // 1. Insert prompt log record
    const logRes = await query(
      `INSERT INTO prompt_logs (
        org_id, developer_key_id, session_id, provider, model, 
        prompt_text, completion_text, input_tokens, output_tokens, cost_usd, project_name, cost_is_estimated
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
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
    const newLogId = logRes.rows[0].id;

    // Dynamically import services to avoid circular dependencies
    const { detectLoop, evaluateContinuationAndBreakout } = await import('../services/loopDetector.js');
    const { generateLoopResolution, updateSessionStateGraph } = await import('../services/suggestionGenerator.js');

    // 2. Update Session State-Graph
    await updateSessionStateGraph(orgId, sessionId, promptText, completionText);

    // 3. Check for any active pending loop
    const pendingRes = await query(
      `SELECT id, loop_details, loop_sequence_number, estimated_tokens_saved, estimated_cost_saved 
       FROM loop_resolutions 
       WHERE org_id = $1 AND session_id = $2 AND status = 'pending'
       ORDER BY loop_sequence_number DESC LIMIT 1`,
      [orgId, sessionId]
    );

    if (pendingRes.rows.length > 0) {
      const activeLoop = pendingRes.rows[0];
      const lastPromptText = activeLoop.loop_details.last_prompt_text || '';

      // Run continuation check
      const contCheck = await evaluateContinuationAndBreakout(lastPromptText, promptText, orgId);

      if (contCheck.status === 'continuation') {
        console.log(`[Loop Suppressor] Ongoing loop detected in session ${sessionId}. Suppressing LLM call.`);

        // Append prompt details
        const updatedDetails = {
          ...activeLoop.loop_details,
          prompt_ids: [...(activeLoop.loop_details.prompt_ids || []), newLogId],
          last_prompt_text: promptText
        };

        const wastedTokens = Number(activeLoop.estimated_tokens_saved || 0) + Number(inputTokens) + Number(outputTokens);
        const wastedCost = Number(activeLoop.estimated_cost_saved || 0) + Number(costUsd);

        await query(
          `UPDATE loop_resolutions 
           SET loop_details = $1, 
               estimated_tokens_saved = $2, 
               estimated_cost_saved = $3,
               last_evaluated_prompt_index = last_evaluated_prompt_index + 1
           WHERE id = $4`,
          [JSON.stringify(updatedDetails), wastedTokens, wastedCost, activeLoop.id]
        );
        return; // Suppressed
      } else {
        console.log(`[Loop Breakout] Developer broke out of the pending loop in session ${sessionId}.`);
        await query(
          `UPDATE loop_resolutions 
           SET status = 'resolved', resolved_at = NOW() 
           WHERE id = $1`,
          [activeLoop.id]
        );

        // Evaluate if they immediately entered a NEW loop sequence with this breakout prompt
        const sessionLogs = await query(
          `SELECT id, prompt_text, created_at, input_tokens, output_tokens, cost_usd 
           FROM prompt_logs 
           WHERE session_id = $1 
           ORDER BY created_at ASC`,
          [sessionId]
        );

        const detection = await detectLoop(sessionLogs.rows, orgId);
        if (detection.isLoop) {
          const nextSeq = activeLoop.loop_sequence_number + 1;
          const promptIds = detection.loopPrompts.map(p => p.id);
          const totalWastedTokens = detection.loopPrompts.reduce((acc, p) => acc + Number(p.input_tokens || 0) + Number(p.output_tokens || 0), 0);
          const totalWastedCost = detection.loopPrompts.reduce((acc, p) => acc + Number(p.cost_usd || 0.0), 0.0);

          const loopDetails = {
            prompt_ids: promptIds,
            jaccard_scores: detection.jaccardScores,
            flagged_at: new Date().toISOString(),
            last_prompt_text: promptText
          };

          await query(
            `INSERT INTO loop_resolutions (
              org_id, session_id, developer_key_id, project_name, 
              loop_details, estimated_tokens_saved, estimated_cost_saved, status, loop_sequence_number, last_evaluated_prompt_index
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', $8, $9)`,
            [
              orgId,
              sessionId,
              developerKeyId,
              projectName,
              JSON.stringify(loopDetails),
              Number(totalWastedTokens),
              Number(totalWastedCost),
              nextSeq,
              promptIds.length
            ]
          );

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
    } else {
      // 4. No pending loop exists: run loop detection
      const sessionLogs = await query(
        `SELECT id, prompt_text, created_at, input_tokens, output_tokens, cost_usd 
         FROM prompt_logs 
         WHERE session_id = $1 
         ORDER BY created_at ASC`,
        [sessionId]
      );

      const detection = await detectLoop(sessionLogs.rows, orgId);

      if (detection.isLoop) {
        const promptIds = detection.loopPrompts.map(p => p.id);
        const totalWastedTokens = detection.loopPrompts.reduce((acc, p) => acc + Number(p.input_tokens || 0) + Number(p.output_tokens || 0), 0);
        const totalWastedCost = detection.loopPrompts.reduce((acc, p) => acc + Number(p.cost_usd || 0.0), 0.0);

        const loopDetails = {
          prompt_ids: promptIds,
          jaccard_scores: detection.jaccardScores,
          flagged_at: new Date().toISOString(),
          last_prompt_text: promptText
        };

        await query(
          `INSERT INTO loop_resolutions (
            org_id, session_id, developer_key_id, project_name, 
            loop_details, estimated_tokens_saved, estimated_cost_saved, status, loop_sequence_number, last_evaluated_prompt_index
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending', 1, $8)`,
          [
            orgId,
            sessionId,
            developerKeyId,
            projectName,
            JSON.stringify(loopDetails),
            Number(totalWastedTokens),
            Number(totalWastedCost),
            promptIds.length
          ]
        );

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

// POST /api/proxy-routes - Provision a new proxy route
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

    return res.status(201).json({
      proxy_route: proxyRoute
    });
  } catch (err) {
    console.error('[Proxy Route Provisioning Error]:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/sessions/:sessionId/stuck - On-demand loop analysis stuck button endpoint
router.post('/sessions/:sessionId/stuck', async (req, res) => {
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
      `SELECT dk.id as developer_key_id, dk.org_id, dk.developer_name 
       FROM developer_keys dk 
       WHERE dk.api_key = $1`,
      [virtualKey]
    );
    if (devKeyRes.rows.length === 0) {
      return res.status(401).json({ error: 'Unauthorized: Invalid developer API key' });
    }
    const { org_id: orgId } = devKeyRes.rows[0];
    const { sessionId } = req.params;

    // Trigger analysis using platform-owned DeepSeek key (requesting 2 candidates)
    const { queryDeepSeekAnalyst } = await import('../services/suggestionGenerator.js');
    const result = await queryDeepSeekAnalyst(orgId, sessionId, 2);

    return res.json({
      candidate_prompts: result.candidatePrompts,
      failed_reason: result.failedReason,
      estimated_tokens_saved: result.estimatedTokensSaved,
      estimated_cost_saved: result.estimatedCostSaved
    });

  } catch (err) {
    console.error('[Stuck Endpoint Exception] Fallback to generic card:', err.message);
    // Return generic fallback suggestions on failure
    return res.json({
      candidate_prompts: [
        "Verify the configuration schema and trace the request path using debug assertions to ensure input inputs align with function signatures.",
        "Add explicit logs around the failing component and verify that the target tables or keys are fully initialized before re-running."
      ],
      failed_reason: `The session was analyzed but encountered an upstream processing error (Error: ${err.message}).`,
      estimated_tokens_saved: 0,
      estimated_cost_saved: 0.0
    });
  }
});

// GET /api/loop-resolutions/summary - Fetch aggregated loop resolution metrics for the authenticated organization
router.get('/loop-resolutions/summary', requireAuth, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const summaryRes = await query(
      `SELECT 
         COALESCE(SUM(estimated_cost_saved), 0.0)::numeric as estimated_cost_saved_total,
         COALESCE(SUM(estimated_tokens_saved), 0)::integer as estimated_tokens_saved_total,
         COUNT(*) FILTER (WHERE status = 'pending')::integer as active_loops_count
       FROM loop_resolutions
       WHERE org_id = $1 AND status != 'dismissed'`,
      [org_id]
    );

    return res.json(summaryRes.rows[0]);
  } catch (err) {
    console.error('Error fetching loop resolutions summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/proxy-routes - List proxy routes for the authenticated organization with linked keys count
router.get('/proxy-routes', requireAuth, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const routesRes = await query(
      `SELECT pr.id, pr.label, pr.compatibility_mode, pr.upstream_base_url, pr.created_at,
              COUNT(dk.id)::integer as developer_keys_count
       FROM proxy_routes pr
       LEFT JOIN developer_keys dk ON pr.id = dk.proxy_route_id
       WHERE pr.org_id = $1
       GROUP BY pr.id
       ORDER BY pr.created_at DESC`,
      [org_id]
    );

    return res.json(routesRes.rows);
  } catch (err) {
    console.error('Error listing proxy routes:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PATCH /api/proxy-routes/:id - Edit proxy route label/URL or rotate upstream API key
router.patch('/proxy-routes/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const { label, upstream_base_url, upstream_api_key } = req.body;

  try {
    const routeCheck = await query(
      'SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2',
      [id, org_id]
    );
    if (routeCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Proxy route not found.' });
    }

    let updateQuery = `UPDATE proxy_routes SET `;
    const queryParams = [];
    const setClauses = [];

    if (label !== undefined && typeof label === 'string' && label.trim() !== '') {
      queryParams.push(label.trim());
      setClauses.push(`label = $${queryParams.length}`);
    }

    if (upstream_base_url !== undefined && typeof upstream_base_url === 'string' && upstream_base_url.trim() !== '') {
      queryParams.push(upstream_base_url.trim());
      setClauses.push(`upstream_base_url = $${queryParams.length}`);
    }

    if (upstream_api_key !== undefined && typeof upstream_api_key === 'string' && upstream_api_key.trim() !== '') {
      const encryptedKey = encrypt(upstream_api_key.trim());
      queryParams.push(encryptedKey);
      setClauses.push(`encrypted_upstream_api_key = $${queryParams.length}`);
    }

    if (setClauses.length === 0) {
      return res.status(400).json({ error: 'No valid fields provided for update.' });
    }

    queryParams.push(id, org_id);
    updateQuery += setClauses.join(', ') + ` WHERE id = $${queryParams.length - 1} AND org_id = $${queryParams.length} RETURNING id, label, compatibility_mode, upstream_base_url, created_at`;

    const updateRes = await query(updateQuery, queryParams);
    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error updating proxy route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// DELETE /api/proxy-routes/:id - Delete proxy route (blocked if keys are linked)
router.delete('/proxy-routes/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    const routeCheck = await query(
      'SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2',
      [id, org_id]
    );
    if (routeCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Proxy route not found.' });
    }

    const keysCheck = await query(
      'SELECT COUNT(*)::integer as key_count FROM developer_keys WHERE proxy_route_id = $1',
      [id]
    );
    if (keysCheck.rows[0].key_count > 0) {
      return res.status(400).json({
        error: 'Cannot delete route while developer keys are still linked to it. Reassign or remove those keys first.'
      });
    }

    await query('DELETE FROM proxy_routes WHERE id = $1 AND org_id = $2', [id, org_id]);
    return res.json({ message: 'Proxy route deleted successfully.' });
  } catch (err) {
    console.error('Error deleting proxy route:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/developer-keys - List developer keys for the authenticated organization (masked)
router.get('/developer-keys', requireAuth, async (req, res) => {
  const org_id = req.user.orgId;
  try {
    const keysRes = await query(
      `SELECT dk.id, dk.developer_name, dk.api_key, dk.created_at, dk.proxy_route_id,
              pr.label as proxy_route_label
       FROM developer_keys dk
       LEFT JOIN proxy_routes pr ON dk.proxy_route_id = pr.id
       WHERE dk.org_id = $1
       ORDER BY dk.created_at DESC`,
      [org_id]
    );

    // Mask the api_key column (e.g. sk-sc-dev-xxxx...abcd)
    const maskedKeys = keysRes.rows.map(row => {
      const key = row.api_key;
      let maskedKey = 'sk-sc-dev-xxxx...';
      if (key && key.length > 15) {
        maskedKey = key.slice(0, 14) + 'xxxx...' + key.slice(-4);
      }
      return {
        ...row,
        api_key: maskedKey
      };
    });

    return res.json(maskedKeys);
  } catch (err) {
    console.error('Error listing developer keys:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PATCH /api/developer-keys/:id/reassign - Reassign developer key to a different proxy route
router.patch('/developer-keys/:id/reassign', requireAuth, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const { proxy_route_id } = req.body;

  if (!proxy_route_id) {
    return res.status(400).json({ error: 'proxy_route_id is required.' });
  }

  try {
    const keyCheck = await query(
      'SELECT id FROM developer_keys WHERE id = $1 AND org_id = $2',
      [id, org_id]
    );
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    const routeCheck = await query(
      'SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2',
      [proxy_route_id, org_id]
    );
    if (routeCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid proxy_route_id for this organization.' });
    }

    const reassignRes = await query(
      `UPDATE developer_keys
       SET proxy_route_id = $1
       WHERE id = $2 AND org_id = $3
       RETURNING id, developer_name, proxy_route_id`,
      [proxy_route_id, id, org_id]
    );

    return res.json(reassignRes.rows[0]);
  } catch (err) {
    console.error('Error reassigning developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer-keys - Create a developer key for a named developer
router.post('/developer-keys', requireAuth, async (req, res) => {
  const { developer_name, proxy_route_id } = req.body;
  const org_id = req.user.orgId;

  if (!developer_name || typeof developer_name !== 'string' || developer_name.trim() === '') {
    return res.status(400).json({ error: 'developer_name is required.' });
  }
  if (!proxy_route_id) {
    return res.status(400).json({ error: 'proxy_route_id is required.' });
  }

  try {
    // Validate that the proxy route belongs to the organization
    const routeCheck = await query(
      'SELECT id FROM proxy_routes WHERE id = $1 AND org_id = $2',
      [proxy_route_id, org_id]
    );
    if (routeCheck.rows.length === 0) {
      return res.status(400).json({ error: 'Invalid proxy_route_id for this organization.' });
    }

    // Generate virtual key
    const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');

    const devKeyRes = await query(
      `INSERT INTO developer_keys (org_id, developer_name, api_key, proxy_route_id)
       VALUES ($1, $2, $3, $4)
       RETURNING id, developer_name, api_key, created_at, proxy_route_id`,
      [org_id, developer_name.trim(), virtualKey, proxy_route_id]
    );

    return res.status(201).json(devKeyRes.rows[0]);
  } catch (err) {
    console.error('Error creating developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/developer-keys/:id/rotate - Rotate an existing developer API key
router.post('/developer-keys/:id/rotate', requireAuth, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;

  try {
    // Verify ownership
    const keyCheck = await query(
      'SELECT id FROM developer_keys WHERE id = $1 AND org_id = $2',
      [id, org_id]
    );
    if (keyCheck.rows.length === 0) {
      return res.status(404).json({ error: 'Developer key not found.' });
    }

    // Generate new virtual key
    const virtualKey = 'sk-sc-dev-' + crypto.randomBytes(16).toString('hex');

    const rotateRes = await query(
      `UPDATE developer_keys
       SET api_key = $1
       WHERE id = $2 AND org_id = $3
       RETURNING id, developer_name, api_key, created_at, proxy_route_id`,
      [virtualKey, id, org_id]
    );

    return res.json(rotateRes.rows[0]);
  } catch (err) {
    console.error('Error rotating developer key:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/team-usage-summary - Fetch usage summary metrics aggregated per developer key
router.get('/team-usage-summary', requireAuth, async (req, res) => {
  const org_id = req.user.orgId;

  try {
    const summaryRes = await query(
      `SELECT 
         dk.id as developer_key_id,
         dk.developer_name,
         COALESCE(pl_summary.tokens_used, 0)::bigint as tokens_used,
         COALESCE(lr_summary.tokens_wasted, 0)::bigint as tokens_wasted,
         COALESCE(lr_summary.cost_wasted, 0.000000)::numeric as cost_wasted,
         CASE 
           WHEN COALESCE(pl_summary.tokens_used, 0) = 0 THEN 0.0
           ELSE ROUND((COALESCE(lr_summary.tokens_wasted, 0)::numeric / pl_summary.tokens_used::numeric * 100), 2)::double precision
         END as waste_pct
       FROM developer_keys dk
       LEFT JOIN (
         SELECT developer_key_id, SUM(input_tokens + output_tokens) as tokens_used
         FROM prompt_logs
         WHERE org_id = $1
         GROUP BY developer_key_id
       ) pl_summary ON dk.id = pl_summary.developer_key_id
       LEFT JOIN (
         SELECT developer_key_id, SUM(estimated_tokens_saved) as tokens_wasted, SUM(estimated_cost_saved) as cost_wasted
         FROM loop_resolutions
         WHERE org_id = $1 AND status != 'dismissed'
         GROUP BY developer_key_id
       ) lr_summary ON dk.id = lr_summary.developer_key_id
       WHERE dk.org_id = $1
       ORDER BY waste_pct DESC`,
      [org_id]
    );

    return res.json(summaryRes.rows);
  } catch (err) {
    console.error('Error fetching team usage summary:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/loop-resolutions - List loop resolutions (status != 'dismissed')
router.get('/loop-resolutions', requireAuth, async (req, res) => {
  const org_id = req.user.orgId;
  try {
    const loopsRes = await query(
      `SELECT lr.id, lr.session_id, lr.project_name, lr.flagged_at::text as flagged_at, 
              lr.loop_details, lr.resolved_prompt, lr.failed_reason, 
              lr.estimated_tokens_saved::bigint as estimated_tokens_saved, 
              lr.estimated_cost_saved::numeric as estimated_cost_saved, 
              lr.status, dk.developer_name
       FROM loop_resolutions lr
       JOIN developer_keys dk ON lr.developer_key_id = dk.id
       WHERE lr.org_id = $1 AND lr.status != 'dismissed'
       ORDER BY lr.flagged_at DESC`,
      [org_id]
    );
    return res.json(loopsRes.rows);
  } catch (err) {
    console.error('Error fetching loop resolutions:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// PATCH /api/loop-resolutions/:id - Dismiss loop resolution
router.patch('/loop-resolutions/:id', requireAuth, async (req, res) => {
  const { id } = req.params;
  const org_id = req.user.orgId;
  const { status } = req.body;

  if (status !== 'dismissed') {
    return res.status(400).json({ error: 'Invalid status update. Only "dismissed" is allowed.' });
  }

  try {
    const updateRes = await query(
      `UPDATE loop_resolutions
       SET status = $1
       WHERE id = $2 AND org_id = $3
       RETURNING id, status`,
      [status, id, org_id]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'Loop resolution not found.' });
    }

    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error updating loop resolution status:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/org-settings/budget-threshold - Fetch monthly budget threshold for organization
router.get('/org-settings/budget-threshold', requireAuth, async (req, res) => {
  const org_id = req.user.orgId;
  try {
    const orgRes = await query(
      'SELECT budget_threshold_usd::numeric as budget_threshold_usd FROM organizations WHERE id = $1',
      [org_id]
    );
    if (orgRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }
    return res.json(orgRes.rows[0]);
  } catch (err) {
    console.error('Error fetching budget threshold:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// POST /api/org-settings/budget-threshold - Update monthly budget threshold for organization
router.post('/org-settings/budget-threshold', requireAuth, async (req, res) => {
  const org_id = req.user.orgId;
  const { budget_threshold_usd } = req.body;

  if (budget_threshold_usd === undefined || isNaN(parseFloat(budget_threshold_usd))) {
    return res.status(400).json({ error: 'budget_threshold_usd is required and must be a number.' });
  }

  try {
    const updateRes = await query(
      `UPDATE organizations
       SET budget_threshold_usd = $1
       WHERE id = $2
       RETURNING id, budget_threshold_usd::numeric as budget_threshold_usd`,
      [parseFloat(budget_threshold_usd), org_id]
    );

    if (updateRes.rows.length === 0) {
      return res.status(404).json({ error: 'Organization not found.' });
    }

    return res.json(updateRes.rows[0]);
  } catch (err) {
    console.error('Error updating budget threshold:', err.message);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

export default router;

