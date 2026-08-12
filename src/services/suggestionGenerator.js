import { query } from '../config/db.js';
import { decrypt } from '../config/encrypt.js';
import { verifyGrounding, verifyGroundingWithJudge } from './groundingCheck.js';
import crypto from 'crypto';
import fs from 'fs';
import { extractLatestUserMessage, tokenizePrompt, calculateJaccardSimilarity } from './loopDetector.js';

// Generic checklist fallback suggestion if grounding checks fail
const GENERIC_FALLBACK_SUGGESTION = {
  resolvedPrompt: "Before proceeding, please verify your configuration settings and trace the request path directly. Review the logs around the failing component, check if the required environment variables or tables are initialized, and outline a step-by-step test case to debug the inputs and outputs of the failed function.",
  candidatePrompts: [
    "Verify the configuration schema and trace the request path using debug assertions to ensure input inputs align with function signatures.",
    "Add explicit logs around the failing component and verify that the target tables or keys are fully initialized before re-running."
  ],
  failedReason: "The session entered a repetitive pattern because the model lacks explicit error tracking and context on the environment configuration."
};

/**
 * Safely parses LLM JSON response, stripping markdown blocks if present.
 */
export function parseResolutionResponse(rawText, promptCount = 1) {
  let cleanText = '';
  try {
    cleanText = rawText.trim();
    const firstBrace = cleanText.indexOf('{');
    const lastBrace = cleanText.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      cleanText = cleanText.substring(firstBrace, lastBrace + 1);
    }
    
    let parsed = null;
    let tempText = cleanText;
    while (tempText.includes('}')) {
      try {
        parsed = JSON.parse(tempText);
        break; // successfully parsed!
      } catch (parseErr) {
        // Find the last index of '}' and truncate it to try parsing again
        const lastIdx = tempText.lastIndexOf('}');
        if (lastIdx === -1 || lastIdx === tempText.indexOf('{')) {
          throw parseErr; // throw the original error if we can't clean it further
        }
        tempText = tempText.substring(0, lastIdx).trim();
      }
    }
    
    if (promptCount === 2) {
      return {
        candidatePrompts: parsed.candidate_prompts || [],
        failedReason: parsed.failed_reason || null,
        estimatedTokensSaved: Number(parsed.estimated_tokens_saved) || 0,
        estimatedCostSaved: Number(parsed.estimated_cost_saved) || 0.0
      };
    }
    
    return {
      resolvedPrompt: parsed.resolved_prompt || null,
      failedReason: parsed.failed_reason || null,
      estimatedTokensSaved: Number(parsed.estimated_tokens_saved) || 0,
      estimatedCostSaved: Number(parsed.estimated_cost_saved) || 0.0
    };
  } catch (err) {
    console.error('[SaaSCheck Parser Error]:', err.message);
    console.error('[SaaSCheck Parser Debug] rawText was:', JSON.stringify(rawText));
    console.error('[SaaSCheck Parser Debug] cleanText was:', JSON.stringify(cleanText));
    return null;
  }
}

/**
 * Common internal runner to analyze session context and query DeepSeek.
 */
export async function queryDeepSeekAnalyst(orgId, sessionId, promptCount = 1) {
  const apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;
  if (!apiKey || apiKey === 'sk-ds-mock-platform-key') {
    throw new Error('Platform analysis key (SAASCHECK_ANALYSIS_API_KEY) is not configured.');
  }

  // 1. Fetch raw session transcript
  const transcriptRes = await query(
    `SELECT prompt_text, completion_text, created_at 
     FROM prompt_logs 
     WHERE session_id = $1 
     ORDER BY created_at ASC`,
    [sessionId]
  );
  
  const transcriptLines = [];
  for (const row of transcriptRes.rows) {
    transcriptLines.push(`[User Prompt]: ${row.prompt_text}`);
    transcriptLines.push(`[Model Completion]: ${row.completion_text}`);
    transcriptLines.push('---');
  }
  const rawTranscript = transcriptLines.join('\n');

  // 2. Fetch session state-graph
  const graphRes = await query(
    `SELECT graph_data FROM session_state_graphs WHERE org_id = $1 AND session_id = $2`,
    [orgId, sessionId]
  );
  const stateGraphJson = graphRes.rows.length > 0 
    ? JSON.stringify(graphRes.rows[0].graph_data, null, 2) 
    : '{}';

  // 3. System prompt construction
  let outputSchemaText = '';
  if (promptCount === 2) {
    outputSchemaText = `Output ONLY a raw JSON object matching this schema, no markdown wrappers:
{
  "candidate_prompts": ["first candidate prompt", "second candidate prompt"],
  "failed_reason": "concise explanation of why they got stuck",
  "estimated_tokens_saved": 12000,
  "estimated_cost_saved": 0.05
}`;
  } else {
    outputSchemaText = `Output ONLY a raw JSON object matching this schema, no markdown wrappers:
{
  "resolved_prompt": "the single ideal prompt that would have succeeded on turn 1",
  "failed_reason": "concise explanation of why they got stuck",
  "estimated_tokens_saved": 12000,
  "estimated_cost_saved": 0.05
}`;
  }

  const systemPrompt = `You are a Senior Agent Debugger. Your task is to analyze a failed development session where a developer/agent got stuck in a repetitive loop.

Input Context:
1. The State-Graph Timeline showing the decisions made, nodes status (current vs superseded), and replacing nodes.
2. The full chronological raw session text.

Rules:
- You MUST only use facts and details present in the provided session. Do NOT introduce new specifics, packages, or unverified filenames.
- ${outputSchemaText}`;

  const userMessage = `=== STATE-GRAPH TIMELINE ===\n${stateGraphJson}\n\n=== RAW TRANSCRIPT ===\n${rawTranscript}`;

  // 4. Hit selected platform-owned API
  const provider = (process.env.ANALYSIS_PROVIDER || 'deepseek').toLowerCase();
  let text = '';

  try {
    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
      const response = await fetchWithRetry(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [
            { role: 'user', parts: [{ text: userMessage }] }
          ],
          systemInstruction: {
            parts: [{ text: systemPrompt }]
          },
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        })
      });

      if (!response.ok) {
        throw new Error(`Gemini API returned HTTP ${response.status}: ${await response.text()}`);
      }

      const data = await response.json();
      text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else {
      // DeepSeek API
      const response = await fetchWithRetry('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: 'deepseek-v4-flash',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessage }
          ],
          temperature: 0.1
        })
      });

      if (!response.ok) {
        throw new Error(`DeepSeek API returned HTTP ${response.status}: ${await response.text()}`);
      }

      const data = await response.json();
      text = data.choices?.[0]?.message?.content || '';
    }

    const parsed = parseResolutionResponse(text, promptCount);
    if (!parsed) {
      throw new Error(`Failed to parse suggestions response from ${provider === 'gemini' ? 'Gemini' : 'DeepSeek'}.`);
    }

    // 5. Run Mechanical & Hybrid Grounding Check against raw transcript
    if (promptCount === 2) {
      const valid1 = await verifyGroundingWithJudge(parsed.candidatePrompts[0], rawTranscript, orgId);
      const valid2 = await verifyGroundingWithJudge(parsed.candidatePrompts[1], rawTranscript, orgId);
      if (!valid1 || !valid2) {
        console.warn('[Grounding Check Failed] On-demand candidate prompts failed grounding check. Falling back to generic checklist.');
        return {
          candidatePrompts: GENERIC_FALLBACK_SUGGESTION.candidatePrompts,
          failedReason: parsed.failedReason || GENERIC_FALLBACK_SUGGESTION.failedReason,
          estimatedTokensSaved: parsed.estimatedTokensSaved,
          estimatedCostSaved: parsed.estimatedCostSaved
        };
      }
    } else {
      const valid = await verifyGroundingWithJudge(parsed.resolvedPrompt, rawTranscript, orgId);
      if (!valid) {
        console.warn('[Grounding Check Failed] Batch resolved prompt failed grounding check. Falling back to generic checklist.');
        return {
          resolvedPrompt: GENERIC_FALLBACK_SUGGESTION.resolvedPrompt,
          failedReason: parsed.failedReason || GENERIC_FALLBACK_SUGGESTION.failedReason,
          estimatedTokensSaved: parsed.estimatedTokensSaved,
          estimatedCostSaved: parsed.estimatedCostSaved
        };
      }
    }

    return parsed;
  } catch (err) {
    console.warn('[SaaSCheck Analyst Fail-Open Fallback Triggered]:', err.message);
    if (promptCount === 2) {
      return {
        candidatePrompts: GENERIC_FALLBACK_SUGGESTION.candidatePrompts,
        failedReason: "Session encountered repetitive friction. Verify configuration settings and request parameters.",
        estimatedTokensSaved: 1000,
        estimatedCostSaved: 0.005
      };
    }
    return {
      resolvedPrompt: GENERIC_FALLBACK_SUGGESTION.resolvedPrompt,
      failedReason: "Session encountered repetitive friction. Verify configuration settings and request parameters.",
      estimatedTokensSaved: 1000,
      estimatedCostSaved: 0.005
    };
  }
}

/**
 * Out-of-band runner to analyze a flagged loop and generate a suggestion card (Batch path).
 */
export async function generateLoopResolution(orgId, sessionId, developerKeyId, projectName, provider, loopPrompts) {
  try {
    const result = await queryDeepSeekAnalyst(orgId, sessionId, 1);
    
    const resUpdate = await query(
      `UPDATE loop_resolutions 
       SET resolved_prompt = $1, 
           failed_reason = $2, 
           estimated_tokens_saved = $3, 
           estimated_cost_saved = $4,
           status = 'resolved'
       WHERE org_id = $5 AND session_id = $6
       RETURNING id`,
      [
        result.resolvedPrompt, 
        result.failedReason, 
        result.estimatedTokensSaved, 
        result.estimatedCostSaved, 
        orgId, 
        sessionId
      ]
    );

    console.log(`[SaaSCheck Loop Analyst] Successfully generated batch loop resolution for session ${sessionId}`);

    // Trigger Out-of-Band Prompt-Optimization Verification Loop (§7)
    if (resUpdate.rows.length > 0) {
      const loopResId = resUpdate.rows[0].id;
      const { verifyLoopResolution } = await import('./loopVerificationService.js');
      await verifyLoopResolution(loopResId);
    }

  } catch (err) {
    console.error('[SaaSCheck Loop Analyst Exception] Fail-open catch:', err.message);
    await query(
      `UPDATE loop_resolutions 
       SET status = 'failed_to_resolve', failed_reason = $1
       WHERE org_id = $2 AND session_id = $3`,
      [`Resolution failed: ${err.message}`, orgId, sessionId]
    ).catch(e => console.error('Secondary error saving failed loop status:', e.message));
  }
}

/**
 * Executes on-demand manual "I'm Stuck" self-trigger resolution for a developer session.
 * Reuses existing queryDeepSeekAnalyst() engine and fetchWithRetry() wrapper.
 */
export async function generateManualStuckResolution(orgId, sessionId, developerKeyId, projectName = 'General Session') {
  try {
    const result = await queryDeepSeekAnalyst(orgId, sessionId, 1);

    const loopDetailsJson = {
      trigger_mode: 'manual_self_trigger',
      prompt_history_analyzed: true,
      requested_at: new Date().toISOString()
    };

    const seqRes = await query(
      `SELECT COALESCE(MAX(loop_sequence_number), 0) + 1 as next_seq 
       FROM public.loop_resolutions 
       WHERE org_id = $1 AND session_id = $2`,
      [orgId, sessionId]
    );
    const nextSeq = seqRes.rows[0].next_seq;

    const insertRes = await query(
      `INSERT INTO public.loop_resolutions (
         org_id, session_id, developer_key_id, project_name, loop_sequence_number, loop_details,
         resolved_prompt, failed_reason, estimated_tokens_saved, estimated_cost_saved,
         status, trigger_type
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'resolved', 'manual')
       RETURNING id, session_id, project_name, loop_sequence_number, flagged_at, loop_details, resolved_prompt, failed_reason, estimated_tokens_saved, estimated_cost_saved, status, trigger_type`,
      [
        orgId,
        sessionId,
        developerKeyId,
        projectName || 'General Session',
        nextSeq,
        JSON.stringify(loopDetailsJson),
        result.resolvedPrompt,
        result.failedReason,
        result.estimatedTokensSaved || 0,
        result.estimatedCostSaved || 0.0,
      ]
    );

    console.log(`[SaaSCheck Manual Analyst] Successfully generated manual breakout resolution for session ${sessionId}`);

    if (insertRes.rows.length > 0) {
      const loopResId = insertRes.rows[0].id;
      const { verifyLoopResolution } = await import('./loopVerificationService.js');
      await verifyLoopResolution(loopResId).catch(e => console.warn('[Manual Verification Non-Blocking Warning]:', e.message));
    }

    return insertRes.rows[0];
  } catch (err) {
    console.error('[SaaSCheck Manual Analyst Exception]:', err.message);
    throw err;
  }
}

/**
 * Incremental session state-graph builder
 */
export async function updateSessionStateGraph(orgId, sessionId, promptText, responseText) {
  try {
    const graphRes = await query(
      `SELECT graph_data FROM session_state_graphs WHERE org_id = $1 AND session_id = $2`,
      [orgId, sessionId]
    );

    let graph = { nodes: [] };
    let isNew = true;
    if (graphRes.rows.length > 0) {
      graph = graphRes.rows[0].graph_data;
      isNew = false;
    }

    const newNodeId = String(graph.nodes.length + 1);
    const newNode = {
      id: newNodeId,
      prompt_text: promptText,
      response_text: responseText,
      status: 'current',
      replaced_by: null
    };

    const activeNodes = graph.nodes.filter(n => n.status === 'current');

    if (activeNodes.length > 0) {
      const decision = await classifySupersessionTiered(orgId, activeNodes, promptText);
      const supersedesNodeId = decision.supersedes ? decision.supersededNodeId : null;

      if (supersedesNodeId) {
        for (const n of graph.nodes) {
          if (n.id === supersedesNodeId) {
            n.status = 'superseded';
            n.replaced_by = newNodeId;
            break;
          }
        }
      }
    }

    graph.nodes.push(newNode);

    if (isNew) {
      await query(
        `INSERT INTO session_state_graphs (org_id, session_id, graph_data, updated_at) 
         VALUES ($1, $2, $3, NOW())`,
        [orgId, sessionId, JSON.stringify(graph)]
      );
    } else {
      await query(
        `UPDATE session_state_graphs 
         SET graph_data = $1, updated_at = NOW() 
         WHERE org_id = $2 AND session_id = $3`,
        [JSON.stringify(graph), orgId, sessionId]
      );
    }
    console.log(`[Session State-Graph] Updated session ${sessionId} with node ${newNodeId}`);
  } catch (err) {
    console.error('[Session State-Graph Update Error]:', err.message);
  }
}

const timelineClassificationCache = new Map();

/**
 * Classifies whether a new prompt supersedes previous active decisions.
 * Uses tiered routing: heuristic first, then ambiguity checks, then LLM with caching.
 * Additionally samples 5% of heuristic classifications for validation.
 */
export async function classifySupersessionTiered(orgId, activeNodes, promptText) {
  const lastNode = activeNodes[activeNodes.length - 1];
  const newText = promptText || '';
  const lastText = lastNode.prompt_text || '';

  // Heuristic regexes (expanded for standard English + global Hinglish and mixed-language commands)
  const supersessionPhrases = [
    /\binstead\b/i,
    /\bno wait\b/i,
    /\bscrap that\b/i,
    /\bactually do\b/i,
    /\bactually\b/i,
    /\bno, do\b/i,
    /\brevert\b/i,
    /\bscrap\b/i,
    /\bcancel\b/i,
    /\bhatao\b/i,      // Hinglish: "remove" / "scrap"
    /\bchhodo\b/i,     // Hinglish: "leave it"
    /\bgalat\b/i,      // Hinglish: "wrong"
    /\bnahi\b/i,       // Hinglish: "no"
    /\bnhi\b/i,        // Hinglish: "no" (variant)
    /\bradd\b/i,       // Hinglish: "cancel"
    /revert kr/i,      // Hinglish: "do revert"
    /change kr/i       // Hinglish: "do change"
  ];
  
  const matchesRule = supersessionPhrases.some(regex => regex.test(newText));
  
  if (matchesRule) {
    const decision = { supersedes: true, supersededNodeId: lastNode.id, tier: 'heuristic' };
    triggerSamplingValidation(orgId, activeNodes, promptText, decision);
    return decision;
  }

  // Ambiguity check
  const ambiguousPhrases = [
    /^(no|incorrect|wrong|error|fail|change|revert|fix|correction|oops)\b/i,
    /\bnot working\b/i,
    /\bfailed\b/i
  ];
  const matchesAmbiguous = ambiguousPhrases.some(regex => regex.test(newText));

  // Compute user command Jaccard similarity
  const userNew = extractLatestUserMessage(newText);
  const userPrev = extractLatestUserMessage(lastText);
  const tokensNew = tokenizePrompt(userNew);
  const tokensPrev = tokenizePrompt(userPrev);
  const jaccard = calculateJaccardSimilarity(tokensNew, tokensPrev);

  // Escalate to LLM if ambiguous
  const isAmbiguous = matchesAmbiguous || (jaccard > 0.40 && jaccard < 0.90);

  if (isAmbiguous) {
    // Check Cache
    const promptHash = crypto.createHash('sha256').update(newText.trim()).digest('hex');
    if (timelineClassificationCache.has(promptHash)) {
      return { ...timelineClassificationCache.get(promptHash), tier: 'cache' };
    }

    // Call cheapest capable LLM
    const decision = await callLLMClassifier(orgId, activeNodes, promptText);
    timelineClassificationCache.set(promptHash, decision);
    return { ...decision, tier: 'llm' };
  }

  // Clear non-match
  const decision = { supersedes: false, supersededNodeId: null, tier: 'heuristic' };
  triggerSamplingValidation(orgId, activeNodes, promptText, decision);
  return decision;
}

/**
 * Asynchronously validates heuristic classifications against LLM logic on 5% of traffic.
 * Logs output to a persistent local log file in the conversation artifacts directory.
 */
function triggerSamplingValidation(orgId, activeNodes, promptText, heuristicDecision) {
  if (Math.random() >= 0.05) return; // 5% sample rate
  
  // Async call so it doesn't block the request path
  Promise.resolve().then(async () => {
    try {
      const llmDecision = await callLLMClassifier(orgId, activeNodes, promptText);
      const agreement = heuristicDecision.supersedes === llmDecision.supersedes;
      
      const logEntry = JSON.stringify({
        timestamp: new Date().toISOString(),
        orgId,
        promptSnippet: promptText.slice(0, 150),
        heuristicDecision: heuristicDecision.supersedes,
        llmDecision: llmDecision.supersedes,
        agreement,
        tierUsed: heuristicDecision.tier
      }) + '\n';

      const logPath = 'C:/Users/SHIVAM/.gemini/antigravity-ide/brain/a5bb6e72-b1c1-4804-be76-9f845e466583/sampling_validation.log';
      fs.appendFileSync(logPath, logEntry, 'utf8');
      console.log(`[Heuristic Validation Sample] Agreement: ${agreement}. Heuristic: ${heuristicDecision.supersedes}, LLM: ${llmDecision.supersedes}`);
    } catch (err) {
      console.warn('[Heuristic Validation Error]:', err.message);
    }
  });
}
// --------------------------------------------------------------------------------
// Key Pool Rotation & Cooldown State Management
// --------------------------------------------------------------------------------
let keyPoolState = [];

export function initKeyPoolState(overridePoolString = null) {
  const poolStr = overridePoolString !== null 
    ? overridePoolString 
    : (process.env.SAASCHECK_ANALYSIS_API_KEY_POOL || process.env.SAASCHECK_ANALYSIS_API_KEY || '');
    
  const rawKeys = poolStr
    .split(',')
    .map(k => k.trim())
    .filter(k => k && k !== 'sk-ds-mock-platform-key');

  keyPoolState = rawKeys.map(key => {
    const existing = keyPoolState.find(item => item.key === key);
    if (existing) return existing;
    return {
      key,
      status: 'active',
      cooldownUntil: null
    };
  });

  return keyPoolState;
}

export function getKeyPoolState() {
  if (keyPoolState.length === 0) {
    initKeyPoolState();
  }
  
  const now = Date.now();
  for (const item of keyPoolState) {
    if (item.status === 'cooling_down' && item.cooldownUntil && now >= item.cooldownUntil) {
      console.log(`[Key Pool Reactivation] Cooldown period expired for key ...${item.key.slice(-4)}. Reactivating key.`);
      item.status = 'active';
      item.cooldownUntil = null;
    }
  }
  
  return keyPoolState;
}

export function getNextActiveKey() {
  const pool = getKeyPoolState();
  if (pool.length === 0) return null;

  const activeItem = pool.find(item => item.status === 'active');
  return activeItem ? activeItem.key : null;
}

export function markKeyCoolingDown(key, retryAfterSeconds = 60) {
  const pool = getKeyPoolState();
  const target = pool.find(item => item.key === key);
  if (target) {
    const cooldownMs = (retryAfterSeconds && retryAfterSeconds > 0 ? retryAfterSeconds : 60) * 1000;
    target.status = 'cooling_down';
    target.cooldownUntil = Date.now() + cooldownMs;
    console.warn(`[Key Pool Cooldown] Key ...${key.slice(-4)} marked cooling_down until ${new Date(target.cooldownUntil).toISOString()} (${cooldownMs / 1000}s cooldown).`);
  }
}

function substituteApiKey(url, options, activeKey) {
  let targetUrl = url;
  if (targetUrl.includes('key=')) {
    targetUrl = targetUrl.replace(/key=[^&]+/, `key=${activeKey}`);
  }

  const targetOptions = { ...options };
  if (targetOptions.headers) {
    const newHeaders = { ...targetOptions.headers };
    if (newHeaders.authorization || newHeaders.Authorization) {
      const authKey = newHeaders.authorization ? 'authorization' : 'Authorization';
      if (typeof newHeaders[authKey] === 'string' && newHeaders[authKey].startsWith('Bearer ')) {
        newHeaders[authKey] = `Bearer ${activeKey}`;
      }
    }
    if (newHeaders['x-api-key'] || newHeaders['X-Api-Key']) {
      const xKey = newHeaders['x-api-key'] ? 'x-api-key' : 'X-Api-Key';
      newHeaders[xKey] = activeKey;
    }
    targetOptions.headers = newHeaders;
  }

  return { url: targetUrl, options: targetOptions };
}

export function parseCooldownSeconds(res, responseText = '') {
  // 1. Check standard HTTP Retry-After header
  try {
    const headerVal = res.headers ? (res.headers.get('retry-after') || res.headers.get('Retry-After')) : null;
    if (headerVal) {
      const parsedSec = parseFloat(headerVal);
      if (!isNaN(parsedSec) && parsedSec > 0) {
        return Math.ceil(parsedSec);
      }
      const parsedDate = Date.parse(headerVal);
      if (!isNaN(parsedDate) && parsedDate > Date.now()) {
        return Math.ceil((parsedDate - Date.now()) / 1000);
      }
    }
  } catch (e) {}

  // 2. Parse provider response body (Gemini / Google RPC format)
  if (responseText) {
    try {
      const json = typeof responseText === 'string' ? JSON.parse(responseText) : responseText;
      const details = json.error?.details || json.details;
      if (Array.isArray(details)) {
        const retryInfo = details.find(d => 
          (d['@type'] && d['@type'].includes('RetryInfo')) || d.retryDelay !== undefined
        );
        if (retryInfo && retryInfo.retryDelay) {
          const delayStr = String(retryInfo.retryDelay);
          const match = delayStr.match(/([0-9.]+)/);
          if (match) {
            const sec = parseFloat(match[1]);
            if (!isNaN(sec) && sec > 0) {
              console.log(`[Cooldown Parser] Extracted retryDelay "${retryInfo.retryDelay}" (${sec}s) from Google RPC RetryInfo.`);
              return Math.ceil(sec);
            }
          }
        }
      }

      // Fallback regex scan on error.message (e.g. "Please retry in 56.578s")
      const msg = json.error?.message || (typeof responseText === 'string' ? responseText : '');
      const msgMatch = msg.match(/retry in ([0-9.]+)s/i) || msg.match(/retry after ([0-9.]+)s/i);
      if (msgMatch) {
        const sec = parseFloat(msgMatch[1]);
        if (!isNaN(sec) && sec > 0) {
          console.log(`[Cooldown Parser] Extracted retryDelay (${sec}s) from error message.`);
          return Math.ceil(sec);
        }
      }
    } catch (e) {}
  }

  // 3. Fallback to default 60s
  return 60;
}

export async function fetchWithRetry(url, options, retries = 5, delay = 4000) {
  const initialPool = getKeyPoolState();

  if (initialPool.length === 0) {
    throw new Error('Platform analysis key (SAASCHECK_ANALYSIS_API_KEY or SAASCHECK_ANALYSIS_API_KEY_POOL) is not configured.');
  }

  let attempt = 0;
  while (attempt < retries) {
    const activeKey = getNextActiveKey();

    if (!activeKey) {
      const activePool = getKeyPoolState();
      const cooldownList = activePool
        .map(k => `...${k.key.slice(-4)} (cooldown until ${new Date(k.cooldownUntil).toISOString()})`)
        .join(', ');
      
      const poolExhaustedMsg = `[Key Pool Exhausted] All ${activePool.length} analysis API key(s) in the pool are cooling down due to rate limits / quota exhaustion: [${cooldownList}]`;
      console.error(poolExhaustedMsg);
      throw new Error(poolExhaustedMsg);
    }

    const { url: currentUrl, options: currentOptions } = substituteApiKey(url, options, activeKey);

    try {
      const res = await fetch(currentUrl, currentOptions);

      // 429 Rate Limit / Quota Exceeded
      if (res.status === 429) {
        const clonedRes = res.clone();
        let errorDetails = '';
        try {
          errorDetails = await clonedRes.text();
        } catch (e) {}

        const retryAfterSec = parseCooldownSeconds(res, errorDetails);

        const maskedKey = `...${activeKey.slice(-4)}`;
        markKeyCoolingDown(activeKey, retryAfterSec);

        const nextKey = getNextActiveKey();
        const nextMasked = nextKey ? `...${nextKey.slice(-4)}` : 'NONE (Pool Exhausted)';
        console.warn(`[Key Pool Rotation] Key ${maskedKey} hit HTTP 429 / Quota Exhaustion. Marking cooling_down for ${retryAfterSec}s. Switching to next key ${nextMasked}. Error: ${errorDetails.slice(0, 150)}`);

        attempt++;
        continue; // Immediate retry with next key in pool
      }

      if (res.status >= 500) {
        throw new Error(`Server error (${res.status})`);
      }

      return res;

    } catch (err) {
      if (err.message && err.message.includes('[Key Pool Exhausted]')) {
        throw err;
      }

      attempt++;
      if (attempt >= retries) throw err;
      const backoff = delay * attempt;
      console.warn(`[Fetch Retry] Attempt ${attempt} failed: ${err.message}. Retrying in ${backoff}ms...`);
      await new Promise(resolve => setTimeout(resolve, backoff));
    }
  }
}

/**
 * Underlying LLM query for state-graph classification.
 */
export async function callLLMClassifier(orgId, activeNodes, promptText) {
  const apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;
  if (!apiKey || apiKey === 'sk-ds-mock-platform-key') {
    return { supersedes: false, supersededNodeId: null };
  }

  const systemPrompt = `You are a state-graph timeline analyzer. Determine if the new prompt in a coding session supersedes and replaces the decisions or context of previous prompts (indicating a change of direction, correction of an error, or scraping of previous approaches).
Output ONLY a JSON object:
{
  "supersedes": true,
  "superseded_node_id": "ID of the node that is superseded"
}
If it does not supersede any node, output:
{
  "supersedes": false,
  "superseded_node_id": null
}`;

  const contextText = activeNodes.map(n => `Node ${n.id}: ${n.prompt_text}`).join('\n');
  const userMessage = `Active Decisions:\n${contextText}\n\nNew Prompt:\n${promptText}`;

  const provider = (process.env.ANALYSIS_PROVIDER || 'deepseek').toLowerCase();
  let answerText = '';

  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
    const response = await fetchWithRetry(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: userMessage }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
      })
    });

    if (response.ok) {
      const resData = await response.json();
      answerText = resData.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else {
      console.warn(`[LLM Classifier Error] Gemini returned status: ${response.status} ${response.statusText}`);
    }
  } else {
    // DeepSeek API
    const response = await fetchWithRetry('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'deepseek-v4-flash',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userMessage }
        ],
        temperature: 0.1
      })
    });

    if (response.ok) {
      const resData = await response.json();
      answerText = resData.choices?.[0]?.message?.content || '';
    } else {
      console.warn(`[LLM Classifier Error] DeepSeek returned status: ${response.status} ${response.statusText}`);
    }
  }

  if (answerText) {
    let cleanText = answerText.trim();
    const firstBrace = cleanText.indexOf('{');
    const lastBrace = cleanText.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
      cleanText = cleanText.substring(firstBrace, lastBrace + 1);
    }
    const parsed = JSON.parse(cleanText);
    return {
      supersedes: Boolean(parsed.supersedes),
      supersededNodeId: parsed.superseded_node_id ? String(parsed.superseded_node_id) : null
    };
  }

  return { supersedes: false, supersededNodeId: null };
}
