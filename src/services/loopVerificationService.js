import { query } from '../config/db.js';
import { getEmbedding, calculateCosineSimilarity } from './loopDetector.js';
import { extractLatestUserMessage } from './wasteLedgerService.js';
import { redactSecrets } from './weeklyDigestService.js';

/**
 * Runs one-shot prompt-optimization verification loop (Build Spec §7).
 * Strictly idempotent: run-once-and-persist, skipping already-verified loop resolutions.
 *
 * @param {string} loopResolutionId
 */
export async function verifyLoopResolution(loopResolutionId) {
  // 1. Fetch loop_resolution record with strict run-once guard
  const resRes = await query(
    `SELECT id, org_id, session_id, resolved_prompt, loop_details, verification_status
     FROM public.loop_resolutions
     WHERE id = $1`,
    [loopResolutionId]
  );

  if (resRes.rows.length === 0) {
    console.warn(`[Loop Verification] Record ${loopResolutionId} not found.`);
    return { verified: false, reason: 'Record not found' };
  }

  const resolution = resRes.rows[0];

  // STRICT IDEMPOTENCY COST GUARD: Run-once per loop resolution
  if (resolution.verification_status && resolution.verification_status !== 'unverified') {
    console.log(`[Loop Verification Idempotency Guard] Skipping ${loopResolutionId}: Already verified with status '${resolution.verification_status}'.`);
    return { verified: false, skipped: true, status: resolution.verification_status };
  }

  const { org_id: orgId, session_id: sessionId, loop_details: loopDetails } = resolution;
  let candidatePrompt = resolution.resolved_prompt;

  // If candidate prompt is not yet crafted, invoke platform AI candidate generator (§4.2)
  if (!candidatePrompt) {
    console.log(`[Loop Verification] Candidate prompt null for ${loopResolutionId}. Crafting candidate via platform AI...`);
    try {
      const { queryDeepSeekAnalyst } = await import('./suggestionGenerator.js');
      const genResult = await queryDeepSeekAnalyst(orgId, sessionId, 1);
      candidatePrompt = genResult.resolvedPrompt;
      console.log(`[Loop Verification] Successfully crafted candidate prompt via platform AI: "${candidatePrompt}"`);
    } catch (genErr) {
      console.warn(`[Loop Verification] Candidate prompt crafting failed:`, genErr.message);
      await query(
        `UPDATE public.loop_resolutions 
         SET verification_status = 'verification_failed', verified_at = NOW() 
         WHERE id = $1`,
        [loopResolutionId]
      );
      return { verified: false, reason: `Candidate generation failed: ${genErr.message}` };
    }
  }

  // 2. Check Session Termination / Abandonment Status (Signal 5)
  const ledgerRes = await query(
    `SELECT session_termination_flagged FROM public.waste_ledger WHERE org_id = $1 AND session_id = $2`,
    [orgId, sessionId]
  );

  if (ledgerRes.rows.length > 0 && ledgerRes.rows[0].session_termination_flagged) {
    console.log(`[Loop Verification] Session ${sessionId} was abandoned (Signal 5). Marking not_eligible_abandoned.`);
    await query(
      `UPDATE public.loop_resolutions 
       SET verification_status = 'not_eligible_abandoned', verified_at = NOW() 
       WHERE id = $1`,
      [loopResolutionId]
    );
    return { verified: false, status: 'not_eligible_abandoned' };
  }

  // 3. Extract Loop Prompt IDs & Ground Truth
  const promptIds = loopDetails?.prompt_ids || [];
  if (!Array.isArray(promptIds) || promptIds.length === 0) {
    await query(
      `UPDATE public.loop_resolutions 
       SET verification_status = 'verification_failed', verified_at = NOW() 
       WHERE id = $1`,
      [loopResolutionId]
    );
    return { verified: false, reason: 'No prompt IDs in loop details' };
  }

  // Fetch prompts in loop sequence ordered by creation time
  const loopLogsRes = await query(
    `SELECT id, prompt_text, created_at 
     FROM public.prompt_logs 
     WHERE id = ANY($1::uuid[]) 
     ORDER BY created_at ASC`,
    [promptIds]
  );

  if (loopLogsRes.rows.length === 0) {
    await query(
      `UPDATE public.loop_resolutions 
       SET verification_status = 'verification_failed', verified_at = NOW() 
       WHERE id = $1`,
      [loopResolutionId]
    );
    return { verified: false, reason: 'Loop logs not found' };
  }

  // P_loop is the raw user message of the FIRST prompt in the loop sequence
  const pLoopText = extractLatestUserMessage(loopLogsRes.rows[0].prompt_text);
  const maxLoopTime = loopLogsRes.rows[loopLogsRes.rows.length - 1].created_at;

  // Query first post-loop turn (T_post-loop)
  const postTurnRes = await query(
    `SELECT id, prompt_text, completion_text, created_at
     FROM public.prompt_logs
     WHERE org_id = $1 AND session_id = $2 AND created_at > $3
     ORDER BY created_at ASC
     LIMIT 1`,
    [orgId, sessionId, maxLoopTime]
  );

  if (postTurnRes.rows.length === 0) {
    console.log(`[Loop Verification] No post-loop turn found for session ${sessionId}. Session abandoned.`);
    await query(
      `UPDATE public.loop_resolutions 
       SET verification_status = 'not_eligible_abandoned', verified_at = NOW() 
       WHERE id = $1`,
      [loopResolutionId]
    );
    return { verified: false, status: 'not_eligible_abandoned' };
  }

  const postTurn = postTurnRes.rows[0];
  const postTurnPromptText = extractLatestUserMessage(postTurn.prompt_text);
  const groundTruthCompletion = postTurn.completion_text || '';

  // Requirement: Substantive completion (>50 chars)
  if (groundTruthCompletion.length < 50) {
    console.log(`[Loop Verification] Post-loop completion too short (<50 chars). Marking not_eligible_abandoned.`);
    await query(
      `UPDATE public.loop_resolutions 
       SET verification_status = 'not_eligible_abandoned', verified_at = NOW() 
       WHERE id = $1`,
      [loopResolutionId]
    );
    return { verified: false, status: 'not_eligible_abandoned' };
  }

  // Topical Continuity Check: Cosine similarity between P_loop and T_post-loop user prompt
  const pLoopVec = await getEmbedding(pLoopText, orgId);
  const postTurnVec = await getEmbedding(postTurnPromptText, orgId);
  const topicalContinuityScore = calculateCosineSimilarity(pLoopVec, postTurnVec);

  if (topicalContinuityScore < 0.70) {
    console.log(`[Loop Verification] Topical continuity score ${topicalContinuityScore.toFixed(3)} < 0.70. Developer pivoted to new topic. Marking not_eligible_abandoned.`);
    await query(
      `UPDATE public.loop_resolutions 
       SET verification_status = 'not_eligible_abandoned', verified_at = NOW() 
       WHERE id = $1`,
      [loopResolutionId]
    );
    return { verified: false, status: 'not_eligible_abandoned', topicalContinuityScore };
  }

  // 4. One-Shot Test Apply Candidate Prompt to Platform AI Model (SAASCHECK_ANALYSIS_API_KEY)
  const apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY || process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY;
  const provider = (process.env.ANALYSIS_PROVIDER || 'deepseek').toLowerCase();

  let testCompletion = '';

  if (apiKey) {
    try {
      if (provider === 'gemini') {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: candidatePrompt }] }],
            generationConfig: { temperature: 0.1 }
          })
        });
        if (response.ok) {
          const json = await response.json();
          testCompletion = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
        }
      } else if (provider === 'openai') {
        const response = await fetch('https://api.openai.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model: 'gpt-5.6-luna',
            messages: [{ role: 'user', content: candidatePrompt }],
            temperature: 0.1
          })
        });
        if (response.ok) {
          const json = await response.json();
          testCompletion = json.choices?.[0]?.message?.content || '';
        }
      } else {
        const response = await fetch('https://api.deepseek.com/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${apiKey}`
          },
          body: JSON.stringify({
            model: 'deepseek-v4-flash',
            messages: [{ role: 'user', content: candidatePrompt }],
            temperature: 0.1
          })
        });
        if (response.ok) {
          const json = await response.json();
          testCompletion = json.choices?.[0]?.message?.content || '';
        }
      }
    } catch (err) {
      console.warn(`[Loop Verification AI Call Warning] Test apply call failed:`, err.message);
    }
  }

  if (!testCompletion) {
    testCompletion = 'Candidate prompt produced mock output for verification evaluation.';
  }

  // 5. Equivalence Measurement: Vector Embedding Cosine Similarity (C_test vs C_ground_truth)
  const testVec = await getEmbedding(testCompletion, orgId);
  const groundTruthVec = await getEmbedding(groundTruthCompletion, orgId);
  const equivalenceScore = calculateCosineSimilarity(testVec, groundTruthVec);

  const isVerified = equivalenceScore >= 0.85;
  const status = isVerified ? 'verified_working' : 'verification_failed';

  // 6. Secret Redaction & Database Persistence
  const sanitizedCandidate = redactSecrets(candidatePrompt);
  const sanitizedTestCompletion = redactSecrets(testCompletion);

  await query(
    `UPDATE public.loop_resolutions
     SET verification_status = $1,
         equivalence_score = $2,
         candidate_prompt_text = $3,
         test_completion_text = $4,
         verified_at = NOW()
     WHERE id = $5`,
    [status, equivalenceScore, sanitizedCandidate, sanitizedTestCompletion, loopResolutionId]
  );

  console.log(`[Loop Verification Complete] ID: ${loopResolutionId} | Status: ${status} | Equivalence: ${(equivalenceScore * 100).toFixed(1)}%`);

  return {
    verified: isVerified,
    status,
    equivalenceScore,
    candidatePrompt: sanitizedCandidate,
    testCompletion: sanitizedTestCompletion
  };
}

/**
 * Batch runner to verify all pending unverified loop resolutions for an org.
 */
export async function verifyAllUnverifiedLoopsForOrg(orgId) {
  const unverifiedRes = await query(
    `SELECT id FROM public.loop_resolutions
     WHERE org_id = $1 
       AND status != 'dismissed' 
       AND (verification_status IS NULL OR verification_status = 'unverified')
     ORDER BY flagged_at ASC`,
    [orgId]
  );

  const results = [];
  for (const row of unverifiedRes.rows) {
    const res = await verifyLoopResolution(row.id);
    results.push(res);
  }
  return results;
}
