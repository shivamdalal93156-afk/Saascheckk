import { query } from '../config/db.js';
import { decrypt } from '../config/encrypt.js';

/**
 * Safely parses LLM JSON response, stripping markdown blocks if present.
 */
export function parseResolutionResponse(rawText) {
  try {
    let cleanText = rawText.trim();
    
    // Strip markdown code block fences if returned by the LLM
    if (cleanText.startsWith('```')) {
      cleanText = cleanText.replace(/^```(?:json)?\s*/i, '');
      cleanText = cleanText.replace(/\s*```$/, '');
    }
    
    const parsed = JSON.parse(cleanText.trim());
    return {
      resolvedPrompt: parsed.resolved_prompt || null,
      failedReason: parsed.failed_reason || null,
      estimatedTokensSaved: Number(parsed.estimated_tokens_saved) || 0,
      estimatedCostSaved: Number(parsed.estimated_cost_saved) || 0.0
    };
  } catch (err) {
    console.error('[SaaSCheck Loop Analyst Parser Error]:', err.message);
    return null;
  }
}

/**
 * Out-of-band runner to analyze a flagged loop and generate a suggestion card.
 */
export async function generateLoopResolution(orgId, sessionId, developerKeyId, projectName, provider, loopPrompts) {
  try {
    // 1. Fetch the inference API key for the provider
    const intRes = await query(
      `SELECT encrypted_inference_api_key FROM integrations 
       WHERE org_id = $1 AND provider = $2`,
      [orgId, provider]
    );

    if (intRes.rows.length === 0 || !intRes.rows[0].encrypted_inference_api_key) {
      console.warn(`[SaaSCheck Loop Analyst] Inference key missing for org ${orgId}, provider ${provider}.`);
      await query(
        `UPDATE loop_resolutions 
         SET status = 'failed_to_resolve', failed_reason = 'Inference API key not configured for this provider in the integrations settings.'
         WHERE org_id = $1 AND session_id = $2`,
        [orgId, sessionId]
      );
      return;
    }

    const realApiKey = decrypt(intRes.rows[0].encrypted_inference_api_key);

    // 2. Fetch full chronological session prompts and completions to build context
    const fullSessionRes = await query(
      `SELECT prompt_text, completion_text, created_at 
       FROM prompt_logs 
       WHERE session_id = $1 
       ORDER BY created_at ASC`,
      [sessionId]
    );

    const transcriptLines = [];
    for (const row of fullSessionRes.rows) {
      transcriptLines.push(`[User Prompt]: ${row.prompt_text}`);
      transcriptLines.push(`[Model Completion]: ${row.completion_text}`);
      transcriptLines.push('---');
    }
    const transcriptText = transcriptLines.join('\n');

    // 3. Construct System Prompt & User Message
    const systemPrompt = `You are a Senior Agent Debugger. Your task is to analyze a failed development session where a developer/agent got stuck in a repetitive loop trying to accomplish a coding task.

Input: The sequence of prompts and responses from the session.

Output Requirements:
You must output a JSON object containing:
1. "resolved_prompt": A single, high-quality, comprehensive prompt that would have achieved the correct result in the first turn, eliminating the loop.
2. "failed_reason": A concise (one-sentence) explanation of why the original attempts failed (e.g., "The model lacked context on the routing table setup, causing repeated attempts to bind the wrong middleware").
3. "estimated_tokens_saved": An estimate of the total tokens wasted in the redundant attempts.
4. "estimated_cost_saved": The estimated cost wasted in the loop.

Format: Output ONLY raw JSON matching this schema, no markdown wrappers:
{
  "resolved_prompt": "...",
  "failed_reason": "...",
  "estimated_tokens_saved": 12000,
  "estimated_cost_saved": 0.05
}`;

    const userMessageContent = `Here is the transcript of the stuck session:\n\n${transcriptText}`;

    let responseText = '';

    // 4. Invoke LLM upstream based on provider
    if (provider === 'openai') {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${realApiKey}`
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessageContent }
          ],
          temperature: 0.1
        })
      });

      if (!response.ok) {
        throw new Error(`OpenAI API returned HTTP ${response.status}: ${await response.text()}`);
      }
      const data = await response.json();
      responseText = data.choices?.[0]?.message?.content || '';

    } else if (provider === 'deepseek') {
      const response = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${realApiKey}`
        },
        body: JSON.stringify({
          model: 'deepseek-v4-flash',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userMessageContent }
          ],
          temperature: 0.1
        })
      });

      if (!response.ok) {
        throw new Error(`DeepSeek API returned HTTP ${response.status}: ${await response.text()}`);
      }
      const data = await response.json();
      responseText = data.choices?.[0]?.message?.content || '';

    } else if (provider === 'anthropic') {
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': realApiKey,
          'anthropic-version': '2023-06-01'
        },
        body: JSON.stringify({
          model: 'claude-3-5-sonnet-20241022',
          system: systemPrompt,
          messages: [
            { role: 'user', content: userMessageContent }
          ],
          max_tokens: 4000,
          temperature: 0.1
        })
      });

      if (!response.ok) {
        throw new Error(`Anthropic API returned HTTP ${response.status}: ${await response.text()}`);
      }
      const data = await response.json();
      responseText = data.content?.[0]?.text || '';
    } else {
      throw new Error(`Unsupported loop resolution provider: ${provider}`);
    }

    // 5. Parse output and update database
    const card = parseResolutionResponse(responseText);
    if (!card) {
      throw new Error('Upstream response format was malformed or failed to parse.');
    }

    await query(
      `UPDATE loop_resolutions 
       SET resolved_prompt = $1, 
       	   failed_reason = $2, 
       	   estimated_tokens_saved = $3, 
       	   estimated_cost_saved = $4,
       	   status = 'resolved'
       WHERE org_id = $5 AND session_id = $6`,
      [card.resolvedPrompt, card.failedReason, card.estimatedTokensSaved, card.estimatedCostSaved, orgId, sessionId]
    );

    console.log(`[SaaSCheck Loop Analyst] Successfully generated loop resolution for session ${sessionId}`);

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
