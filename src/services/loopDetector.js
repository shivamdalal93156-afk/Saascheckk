/**
 * SaaSCheck Jaccard similarity loop detector
 */

/**
 * Tokenizes text by downcasing, stripping punctuation, splitting by whitespace,
 * and filtering out tokens under 3 characters.
 * @param {string} text 
 * @returns {Set<string>} Set of filtered tokens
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
 * @param {Set<string>} setA 
 * @param {Set<string>} setB 
 * @returns {number} Jaccard similarity score [0.0 - 1.0]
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
 * Inspects a sequence of session prompt logs for a stuck loop pattern:
 * - At least 3 prompts
 * - Occurring within a 10-minute sliding sub-window
 * - Consecutive prompt pairs have a Jaccard similarity score >= 0.70
 * 
 * @param {Array<Object>} prompts - Array of prompt logs sorted by created_at ascending
 * @returns {Object} { isLoop: boolean, loopPrompts: Array<Object>, jaccardScores: Array<number> }
 */
export function detectLoop(prompts) {
  if (!prompts || prompts.length < 3) {
    return { isLoop: false, loopPrompts: [], jaccardScores: [] };
  }

  // Iterate backwards to find a 10-minute window of at least 3 prompts matching Jaccard criteria
  for (let i = prompts.length - 1; i >= 2; i--) {
    const p3 = prompts[i];
    
    // We check a sliding sub-window ending at index i
    // Find all prompts within 10 minutes of p3
    const p3Time = new Date(p3.created_at).getTime();
    const windowPrompts = [];
    
    for (let j = i; j >= 0; j--) {
      const p = prompts[j];
      const pTime = new Date(p.created_at).getTime();
      if (p3Time - pTime <= 10 * 60 * 1000) {
        windowPrompts.unshift(p); // Prepend to keep chronological order
      } else {
        break; // Out of 10 minute window
      }
    }

    // Must have at least 3 prompts inside this window
    if (windowPrompts.length < 3) {
      continue;
    }

    // Now look for any sliding contiguous sequence of >= 3 prompts in the window where consecutive pairs have Jaccard >= 0.70
    for (let wStart = 0; wStart <= windowPrompts.length - 3; wStart++) {
      const subSeq = windowPrompts.slice(wStart);
      if (subSeq.length < 3) continue;

      let isLoopSeq = true;
      const scores = [];

      for (let k = 0; k < subSeq.length - 1; k++) {
        const tokensA = tokenizePrompt(subSeq[k].prompt_text);
        const tokensB = tokenizePrompt(subSeq[k + 1].prompt_text);
        const score = calculateJaccardSimilarity(tokensA, tokensB);
        scores.push(score);

        if (score < 0.70) {
          isLoopSeq = false;
          break;
        }
      }

      if (isLoopSeq && subSeq.length >= 3) {
        return {
          isLoop: true,
          loopPrompts: subSeq,
          jaccardScores: scores
        };
      }
    }
  }

  return { isLoop: false, loopPrompts: [], jaccardScores: [] };
}
