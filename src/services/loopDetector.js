/**
 * SaaSCheck Cascading Similarity Loop Detector (Jaccard -> Cosine Embeddings)
 */

import { query } from '../config/db.js';
import { decrypt } from '../config/encrypt.js';

/**
 * Tokenizes text by downcasing, stripping punctuation, splitting by whitespace,
 * and filtering out tokens under 3 characters.
 */
export function tokenizePrompt(text) {
  if (!text) return new Set();
  
  const clean = text.toLowerCase()
    .replace(/[^\w\s]/g, ' ') // replace punctuation with spaces
    .split(/\s+/)             // split by whitespace
    .filter(token => token.length >= 3); // keep tokens of length >= 3
    
  return new Set(clean);
}

/**
 * Calculates Jaccard similarity coefficient between two sets
 */
export function calculateJaccardSimilarity(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return 0;
  
  let intersectionCount = 0;
  for (const item of setA) {
    if (setB.has(item)) {
      intersectionCount++;
    }
  }
  
  const unionCount = setA.size + setB.size - intersectionCount;
  return intersectionCount / unionCount;
}

/**
 * Calculates cosine similarity between two vectors (dot product since OpenAI embeddings are normalized)
 */
export function calculateCosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
  let dotProduct = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
  }
  return dotProduct;
}

import crypto from 'crypto';

/**
 * Retrieves embeddings for a text block using the org's OpenAI key or platform fallback.
 * Checks DB cache (prompt_embeddings table keyed by prompt_hash + model_version) first.
 */
export async function getEmbedding(text, orgId, modelVersion = 'text-embedding-3-small') {
  if (!text) return [];

  const promptHash = crypto.createHash('sha256').update(text.trim()).digest('hex');

  // 1. Check DB Cache
  try {
    const cacheRes = await query(
      `SELECT embedding FROM public.prompt_embeddings 
       WHERE prompt_hash = $1 AND model_version = $2`,
      [promptHash, modelVersion]
    );

    if (cacheRes.rows.length > 0) {
      // Postgres jsonb column returns parsed object/array automatically or JSON string
      const raw = cacheRes.rows[0].embedding;
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    }
  } catch (cacheErr) {
    console.warn('[Embeddings Cache Warning] Error reading embedding cache:', cacheErr.message);
  }

  // 2. Cache Miss: Fetch using platform API key ONLY (never org/client key)
  const apiKey = process.env.SAASCHECK_EMBEDDING_API_KEY || process.env.SAASCHECK_ANALYSIS_API_KEY || process.env.OPENAI_API_KEY;
  
  if (!apiKey || apiKey === 'sk-ds-mock-platform-key') {
    throw new Error('No valid platform API key available for generating embeddings.');
  }

  const provider = (process.env.ANALYSIS_PROVIDER || 'openai').toLowerCase();

  let vector;

  if (provider === 'gemini' && apiKey) {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'models/gemini-embedding-001',
        content: { parts: [{ text }] }
      })
    });

    if (!response.ok) {
      throw new Error(`Gemini Embeddings API returned HTTP ${response.status}: ${await response.text()}`);
    }

    const data = await response.json();
    vector = data.embedding?.values || [];
  } else {
    const response = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: modelVersion,
        input: text
      })
    });

    if (!response.ok) {
      throw new Error(`OpenAI Embeddings API returned HTTP ${response.status}: ${await response.text()}`);
    }

    const data = await response.json();
    vector = data.data[0].embedding;
  }

  // 3. Write to DB Cache asynchronously
  try {
    await query(
      `INSERT INTO public.prompt_embeddings (prompt_hash, model_version, embedding)
       VALUES ($1, $2, $3)
       ON CONFLICT (prompt_hash, model_version) DO NOTHING`,
      [promptHash, modelVersion, JSON.stringify(vector)]
    );
  } catch (insertErr) {
    console.warn('[Embeddings Cache Warning] Error writing to embedding cache:', insertErr.message);
  }

  return vector;
}

/**
 * Extracts only the raw content of the latest user message from a prompt_text string or JSON array.
 * Excludes system prompts, assistant history, and prior turn context to prevent score inflation.
 */
export function extractLatestUserMessage(promptText) {
  if (!promptText) return '';
  try {
    const messages = typeof promptText === 'string' ? JSON.parse(promptText) : promptText;
    if (Array.isArray(messages)) {
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user') {
          const content = messages[i].content;
          if (typeof content === 'string') return content.trim();
          if (Array.isArray(content)) {
            return content.filter(c => c.type === 'text').map(c => c.text).join(' ').trim();
          }
        }
      }
    }
  } catch (e) {
    return promptText.trim();
  }
  return promptText.trim();
}

/**
 * Evaluates the similarity between a new prompt and the last prompt of a confirmed loop
 * using the exact same cascading check.
 */
export async function evaluateContinuationAndBreakout(lastPromptText, newPromptText, orgId) {
  const userA = extractLatestUserMessage(lastPromptText);
  const userB = extractLatestUserMessage(newPromptText);

  const tokensA = tokenizePrompt(userA);
  const tokensB = tokenizePrompt(userB);
  
  const jaccard = calculateJaccardSimilarity(tokensA, tokensB);
  
  if (jaccard >= 0.70) {
    return { status: 'continuation', method: 'jaccard', score: jaccard };
  }
  if (jaccard < 0.50) {
    return { status: 'breakout', method: 'jaccard', score: jaccard };
  }
  
  // Escalate to Cosine Embeddings for borderline cases [0.50, 0.70]
  try {
    const vecA = await getEmbedding(userA, orgId);
    const vecB = await getEmbedding(userB, orgId);
    const cosine = calculateCosineSimilarity(vecA, vecB);
    
    if (cosine >= 0.95) {
      return { status: 'continuation', method: 'cosine', score: cosine };
    } else {
      return { status: 'breakout', method: 'cosine', score: cosine };
    }
  } catch (err) {
    console.error('[Continuation Check] Cosine escalation failed, falling open to breakout:', err.message);
    return { status: 'breakout', method: 'error', error: err.message };
  }
}

const VERIFICATION_INTENT_REGEX = /(verify|confirm|test|check|make sure|validate|double check|run tests)/i;

export function checkPriorTurnSuccess(completionText) {
  if (!completionText || typeof completionText !== 'string') return false;
  const lower = completionText.toLowerCase();
  const hasError = /(error|failed|exception|cannot|unable to|failed to|crash)/i.test(lower) && !/(no error|0 error|without error)/i.test(lower);
  return !hasError;
}

/**
 * Inspects a sequence of session prompt logs for stuck loop patterns by evaluating
 * consecutive pairs across the session history and finding contiguous sub-sequences.
 * 
 * THRESHOLD DESIGN: A loop is flagged if there exists a sub-sequence of >= 2 consecutive
 * high-similarity pairs (connecting >= 3 repeated prompts). Requiring >= 2 pairs (>= 3 prompts)
 * is a deliberately conservative production threshold to prevent false positives on routine 1-off
 * developer retries while catching genuine stuck developer loops.
 */
export async function detectLoop(prompts, orgId) {
  if (!prompts || prompts.length < 3) {
    return { isLoop: false, loopPrompts: [], jaccardScores: [], methodUsed: 'none' };
  }

  // 1. Calculate pairwise similarity for all consecutive pairs in prompt history
  const pairResults = [];
  let usedMethod = 'jaccard';

  for (let k = 0; k < prompts.length - 1; k++) {
    const userA = extractLatestUserMessage(prompts[k].prompt_text);
    const userB = extractLatestUserMessage(prompts[k + 1].prompt_text);

    // SUPPRESSION RULE (AND LOGIC):
    // Only suppress if BOTH:
    //   1. Prompt B matches verification/testing intent ("confirm this works", "check again", "verify") AND
    //   2. The prior turn's assistant completion actually succeeded (no error/failure).
    // If the prior turn failed/errored, a "confirm/check" follow-up is NOT suppressed (it is a genuine stuck loop!).
    const isVerificationIntent = VERIFICATION_INTENT_REGEX.test(userB);
    const priorTurnSucceeded = checkPriorTurnSuccess(prompts[k].completion_text);
    const isSuppressedVerification = isVerificationIntent && priorTurnSucceeded;

    if (isSuppressedVerification) {
      pairResults.push({ index: k, isHigh: false, score: 0.0, method: 'suppressed_verification' });
      continue;
    }

    const tokensA = tokenizePrompt(userA);
    const tokensB = tokenizePrompt(userB);
    const jaccard = calculateJaccardSimilarity(tokensA, tokensB);

    // AGENTIC SUBSTANTIVE PROGRESS RULE:
    // If user prompt similarity is high (>=0.90) BUT the AI Assistant's completion responses
    // across turns k and k+1 are substantively different (AI response similarity < 0.60, indicating different sub-tasks/tool steps),
    // then this is normal agentic context resend (tracked separately as Structural Overhead), NOT a stuck developer loop!
    const compA = prompts[k].completion_text || '';
    const compB = prompts[k + 1].completion_text || '';
    if (compA && compB && jaccard >= 0.90) {
      const compJaccard = calculateJaccardSimilarity(tokenizePrompt(compA), tokenizePrompt(compB));
      if (compJaccard < 0.60) {
        pairResults.push({ index: k, isHigh: false, score: jaccard, method: 'agentic_progress_suppressed' });
        continue;
      }
    }

    if (jaccard >= 0.90) {
      pairResults.push({ index: k, isHigh: true, score: jaccard, method: 'jaccard' });
    } else if (jaccard >= 0.75) {
      // Escalate borderline Jaccard [0.75, 0.90) to Cosine embeddings
      try {
        const vecA = await getEmbedding(userA, orgId);
        const vecB = await getEmbedding(userB, orgId);
        const cosine = calculateCosineSimilarity(vecA, vecB);
        usedMethod = 'cosine';

        if (cosine >= 0.95) {
          pairResults.push({ index: k, isHigh: true, score: cosine, method: 'cosine' });
        } else {
          pairResults.push({ index: k, isHigh: false, score: cosine, method: 'cosine' });
        }
      } catch (err) {
        console.warn(`[Loop Detection] Cosine escalation failed for pair ${k}:`, err.message);
        pairResults.push({ index: k, isHigh: false, score: jaccard, method: 'jaccard' });
      }
    } else {
      pairResults.push({ index: k, isHigh: false, score: jaccard, method: 'jaccard' });
    }
  }

  // 2. Find all contiguous sub-sequences of high-similarity pairs
  const runs = [];
  let currentRun = [];

  for (const pair of pairResults) {
    if (pair.isHigh) {
      currentRun.push(pair);
    } else {
      if (currentRun.length >= 2) {
        runs.push([...currentRun]);
      }
      currentRun = [];
    }
  }
  if (currentRun.length >= 2) {
    runs.push([...currentRun]);
  }

  // If any high-similarity runs exist, return the latest run (most recent loop in session history)
  if (runs.length > 0) {
    const latestRun = runs[runs.length - 1];
    const startIndex = latestRun[0].index;
    const endIndex = latestRun[latestRun.length - 1].index + 1; // inclusive of last prompt in loop

    const matchedPrompts = prompts.slice(startIndex, endIndex + 1);
    const matchedScores = latestRun.map(p => p.score);
    const hasCosine = latestRun.some(p => p.method === 'cosine');

    return {
      isLoop: true,
      loopPrompts: matchedPrompts,
      jaccardScores: matchedScores,
      methodUsed: hasCosine ? 'cosine' : 'jaccard'
    };
  }

  return { isLoop: false, loopPrompts: [], jaccardScores: pairResults.map(p => p.score), methodUsed: usedMethod };
}
