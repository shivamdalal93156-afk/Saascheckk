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

  // 2. Cache Miss: Fetch from OpenAI API
  let apiKey = process.env.OPENAI_API_KEY;
  
  if (orgId) {
    try {
      const res = await query(
        `SELECT encrypted_api_key, encrypted_inference_api_key 
         FROM integrations 
         WHERE org_id = $1 AND provider = 'openai'`,
        [orgId]
      );
      if (res.rows.length > 0) {
        const row = res.rows[0];
        const encryptedKey = row.encrypted_inference_api_key || row.encrypted_api_key;
        if (encryptedKey) {
          apiKey = decrypt(encryptedKey);
        }
      }
    } catch (err) {
      console.error('[Loop Detector Embeddings] Error fetching org OpenAI key:', err.message);
    }
  }
  
  if (!apiKey) {
    apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;
  }
  
  if (!apiKey || apiKey === 'sk-ds-mock-platform-key') {
    throw new Error('No valid API key available for generating embeddings (SAASCHECK_ANALYSIS_API_KEY is mock).');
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
 * Evaluates the similarity between a new prompt and the last prompt of a confirmed loop
 * using the exact same cascading check.
 */
export async function evaluateContinuationAndBreakout(lastPromptText, newPromptText, orgId) {
  const tokensA = tokenizePrompt(lastPromptText);
  const tokensB = tokenizePrompt(newPromptText);
  
  const jaccard = calculateJaccardSimilarity(tokensA, tokensB);
  
  if (jaccard >= 0.70) {
    return { status: 'continuation', method: 'jaccard', score: jaccard };
  }
  if (jaccard < 0.50) {
    return { status: 'breakout', method: 'jaccard', score: jaccard };
  }
  
  // Escalate to Cosine Embeddings for borderline cases [0.50, 0.70]
  try {
    const vecA = await getEmbedding(lastPromptText, orgId);
    const vecB = await getEmbedding(newPromptText, orgId);
    const cosine = calculateCosineSimilarity(vecA, vecB);
    
    if (cosine >= 0.75) {
      return { status: 'continuation', method: 'cosine', score: cosine };
    } else {
      return { status: 'breakout', method: 'cosine', score: cosine };
    }
  } catch (err) {
    console.error('[Continuation Check] Cosine escalation failed, falling open to breakout:', err.message);
    return { status: 'breakout', method: 'error', error: err.message };
  }
}

/**
 * Inspects a sequence of session prompt logs for a stuck loop pattern
 * evaluating the last 5 consecutive prompts in the active session.
 */
export async function detectLoop(prompts, orgId) {
  if (!prompts || prompts.length < 3) {
    return { isLoop: false, loopPrompts: [], jaccardScores: [], methodUsed: 'none' };
  }

  // Evaluate the last 5 prompts of the active session
  const windowPrompts = prompts.slice(-5);

  let isLoopSeq = true;
  const jaccardScores = [];
  const borderlineIndices = [];

  // Step 1: Check Jaccard Similarity on consecutive pairs
  for (let k = 0; k < windowPrompts.length - 1; k++) {
    const tokensA = tokenizePrompt(windowPrompts[k].prompt_text);
    const tokensB = tokenizePrompt(windowPrompts[k + 1].prompt_text);
    const score = calculateJaccardSimilarity(tokensA, tokensB);
    jaccardScores.push(score);

    if (score < 0.50) {
      isLoopSeq = false;
      break;
    } else if (score < 0.70) {
      borderlineIndices.push(k);
    }
  }

  // If any pair Jaccard was < 0.50, it is not a loop
  if (!isLoopSeq) {
    return { isLoop: false, loopPrompts: [], jaccardScores: [], methodUsed: 'jaccard' };
  }

  // If all Jaccard scores are >= 0.70, the loop is confirmed immediately
  if (borderlineIndices.length === 0) {
    return {
      isLoop: true,
      loopPrompts: windowPrompts,
      jaccardScores,
      methodUsed: 'jaccard'
    };
  }

  // Step 2: Escalate borderline cases to Cosine Similarity on Embeddings
  const finalScores = [...jaccardScores];
  try {
    for (const idx of borderlineIndices) {
      const textA = windowPrompts[idx].prompt_text;
      const textB = windowPrompts[idx + 1].prompt_text;
      const vecA = await getEmbedding(textA, orgId);
      const vecB = await getEmbedding(textB, orgId);
      const cosine = calculateCosineSimilarity(vecA, vecB);

      if (cosine < 0.75) {
        // Did not cross the embedding threshold
        return { isLoop: false, loopPrompts: [], jaccardScores: [], methodUsed: 'cosine' };
      }
      finalScores[idx] = cosine;
    }

    return {
      isLoop: true,
      loopPrompts: windowPrompts,
      jaccardScores: finalScores,
      methodUsed: 'cosine'
    };
  } catch (err) {
    console.error('[Loop Detection] Cosine escalation failed:', err.message);
    return { isLoop: false, loopPrompts: [], jaccardScores: [], methodUsed: 'error', error: err.message };
  }
}
