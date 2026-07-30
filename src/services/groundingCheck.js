/**
 * Non-LLM mechanical grounding check targeting technical code details
 */

/**
 * Helper to check if a token is a technical code entity:
 * - Contains special characters: '.', '/', '_', '-' (indicates paths, filenames, snake_case/dashed identifiers)
 * - Contains lowercase and uppercase letters together (indicates camelCase / PascalCase)
 * - Is completely uppercase and >= 3 characters (indicates uppercase constants/acronyms)
 * - Contains numbers/digits
 */
function isCodeEntity(token) {
  const hasDotInMiddle = token.includes('.') && !token.startsWith('.') && !token.endsWith('.');
  if (hasDotInMiddle || token.includes('/') || token.includes('_') || token.includes('-')) {
    return true;
  }
  const hasLower = /[a-z]/.test(token);
  const hasUpper = /[A-Z]/.test(token);
  if (hasLower && hasUpper) {
    return true; // camelCase / PascalCase
  }
  if (!hasLower && hasUpper && token.length >= 3) {
    return true; // UPPERCASE constant
  }
  if (/\d/.test(token)) {
    return true; // Numbers / version constants
  }
  return false;
}

/**
 * Standardizes and tokenizes text to extract potential code entities.
 */
function extractCodeEntities(text) {
  if (!text) return new Set();

  // Extract alphanumeric tokens plus dots, slashes, underscores, dashes
  const matches = text.match(/[a-zA-Z0-9_\-\.\/]+/g) || [];

  const entities = new Set();
  for (const m of matches) {
    // Strip trailing sentence-punctuation (., !, ?, ,, ;, :)
    const cleaned = m.replace(/[.!?,;:~]+$/, '');
    if (cleaned.length >= 3 && isCodeEntity(cleaned)) {
      entities.add(cleaned.toLowerCase());
    }
  }
  return entities;
}

/**
 * Mechanically verifies if all unique code entities/keywords in the suggested prompt appear in the source session text.
 */
export function verifyGrounding(suggestedPrompt, sourceSessionText) {
  if (!suggestedPrompt) return false;
  if (!sourceSessionText) return false;

  const suggestedEntities = extractCodeEntities(suggestedPrompt);
  const sourceTextLower = sourceSessionText.toLowerCase();

  // If no specific code entities are found in the suggestion, it passes mechanical check
  if (suggestedEntities.size === 0) return true;

  for (const entity of suggestedEntities) {
    // Check if the entity is contained literally in the lowercased source session text
    if (!sourceTextLower.includes(entity)) {
      console.warn(`[Grounding Check Failed] Suggested code entity "${entity}" is not present in the source session transcript.`);
      return false;
    }
  }

  return true;
}
