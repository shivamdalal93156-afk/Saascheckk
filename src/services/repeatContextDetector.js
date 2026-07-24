import { 
  getEmbedding, 
  calculateCosineSimilarity, 
  tokenizePrompt, 
  calculateJaccardSimilarity 
} from './loopDetector.js';

/**
 * Evaluates if two prompt context segments are semantically similar.
 * Cheap exact-match & Jaccard token pre-filters first, escalating to cosine similarity.
 *
 * @param {string} contextA - The first context string.
 * @param {string} contextB - The second context string.
 * @param {string} orgId - Organization UUID to resolve custom API keys.
 * @param {number} threshold - Cosine similarity threshold (defaults to 0.85).
 * @returns {Promise<{similar: boolean, method: 'exact' | 'floor' | 'jaccard' | 'embeddings' | 'error', score: number}>}
 */
export async function areContextsSemanticallySimilar(contextA, contextB, orgId, threshold = 0.85) {
  if (!contextA || !contextB) {
    return { similar: false, method: 'floor', score: 0 };
  }
  
  // 1. Exact match check (Free, instant)
  if (contextA.trim() === contextB.trim()) {
    return { similar: true, method: 'exact', score: 1.0 };
  }

  // 2. Minimum length floor (Free)
  const maxLen = Math.max(contextA.length, contextB.length);
  if (maxLen < 200) {
    return { similar: false, method: 'floor', score: 0 };
  }

  // 3. Jaccard Token Overlap High-Similarity Pre-filter (Free/CPU)
  const tokensA = tokenizePrompt(contextA);
  const tokensB = tokenizePrompt(contextB);
  const jaccard = calculateJaccardSimilarity(tokensA, tokensB);

  // If vocabulary overlap is extremely high, skip embeddings and return true
  if (jaccard >= 0.75) {
    return { similar: true, method: 'jaccard', score: jaccard };
  }

  // 4. Escalate to OpenAI Cosine Embeddings for all other cases
  try {
    const vecA = await getEmbedding(contextA, orgId);
    const vecB = await getEmbedding(contextB, orgId);
    const cosine = calculateCosineSimilarity(vecA, vecB);
    return {
      similar: cosine >= threshold,
      method: 'embeddings',
      score: cosine
    };
  } catch (err) {
    console.warn('[Semantic Similarity] Embeddings similarity check failed:', err.message);
    return { similar: false, method: 'error', score: 0 };
  }
}
