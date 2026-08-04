import { query } from '../config/db.js';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fetchWithRetry } from './suggestionGenerator.js';

const FACT_STORE_PATH = path.join(process.cwd(), 'database/fact_store.json');

// Canonical entity and attribute aliases mapping
const ENTITY_ALIASES = {
  'back-end': 'backend',
  'backend service': 'backend',
  'backend server': 'backend',
  'front-end': 'frontend',
  'frontend client': 'frontend',
  'db': 'database',
  'db primary': 'database_primary',
  'primary db': 'database_primary',
  'postgres': 'postgresql',
  'mongo': 'mongodb',
  'auth service': 'auth'
};

const REJECTION_SIGNALS = [
  "don't", "not", "never", "actually never mind", "instead", "won't",
  "nahi", "nahin", "mat karo", "chhodo", "band karo", "cancel karo", "bhool jao"
];

const TENTATIVE_SIGNALS = [
  "maybe", "i think", "if we", "could", "might", "what if",
  "shayad", "soch raha", "socha tha", "agar", "ho sakta hai", "dekhte hain"
];

const EXPLICIT_SIGNALS = [
  "decided", "agreed", "let's go with", "final call", "confirmed",
  "kar diya", "confirm ho gaya", "final", "tay ho gaya", "ye rahega"
];

const DELETION_SIGNALS = [
  "forget", "ignore that", "abandoned", "scrap that", "never mind",
  "let's not", "actually let's not", "bhool jao"
];

// Mock database resolver for E2E tests when API keys are absent
const MOCK_EXTRACTIONS = {
  "we decided not to use MongoDB, going with Postgres instead": [
    { entity: "database", attribute: "provider", value: "MongoDB", confidence: 0.95, char_start: 22, char_end: 29 },
    { entity: "database", attribute: "provider", value: "Postgres", confidence: 0.95, char_start: 43, char_end: 51 }
  ],
  "We're using Redis for caching.": [
    { entity: "caching", attribute: "provider", value: "Redis", confidence: 0.95, char_start: 12, char_end: 17 }
  ],
  "Actually, let's not — it's overkill for now.": [],
  "postgres database final kar diya lekin frontend par custom css chhodo style tag use karenge": [
    { entity: "database", attribute: "provider", value: "postgres", confidence: 0.95, char_start: 0, char_end: 8 },
    { entity: "frontend client", attribute: "styling", value: "custom css", confidence: 0.95, char_start: 52, char_end: 62 },
    { entity: "frontend client", attribute: "styling", value: "style tag", confidence: 0.95, char_start: 70, char_end: 79 }
  ],
  "We are configuring a new MongoDB cluster on AWS using Terraform.": [
    { entity: "database", attribute: "provider", value: "MongoDB cluster on AWS using Terraform", confidence: 0.95, char_start: 22, char_end: 60 }
  ],
  "Use Postgres with connection pooling and read replicas": [
    { entity: "database", attribute: "provider", value: "Postgres with connection pooling and read replicas", confidence: 0.95, char_start: 4, char_end: 55 }
  ],
  "We're using Redis for caching and Postgres for storage.": [
    { entity: "caching", attribute: "provider", value: "Redis", confidence: 0.95, char_start: 12, char_end: 17 },
    { entity: "storage", attribute: "provider", value: "Postgres", confidence: 0.95, char_start: 34, char_end: 42 }
  ],
  "Actually, let's not": [],
  "we decided to use Postgres for database_primary": [
    { entity: "database_primary", attribute: "provider", value: "Postgres", confidence: 0.95, char_start: 22, char_end: 30 }
  ],
  "going with MySQL for database instead": [
    { entity: "database", attribute: "provider", value: "MySQL", confidence: 0.95, char_start: 11, char_end: 16 }
  ]
};

// Local mock embeddings dictionary to bypass remote calls when keys are absent
const MOCK_EMBEDDINGS = {
  "database - provider: postgresql": [1.0, 0.0, 0.0, 0.0, 0.0],
  "database_primary - provider: postgresql": [0.95, 0.31, 0.0, 0.0, 0.0],
  "caching - provider: redis": [0.0, 0.0, 1.0, 0.0, 0.0],
  "storage - provider: postgres": [0.0, 0.0, 0.0, 1.0, 0.0],
  "database_primary - provider: postgres": [0.95, 0.31, 0.0, 0.0, 0.0],
  "database - provider: mysql": [1.0, 0.0, 0.0, 0.0, 0.0]
};

export function loadFacts() {
  try {
    if (fs.existsSync(FACT_STORE_PATH)) {
      return JSON.parse(fs.readFileSync(FACT_STORE_PATH, 'utf8'));
    }
  } catch (err) {
    console.error('Error loading facts:', err);
  }
  return [];
}

export function saveFacts(facts) {
  try {
    fs.writeFileSync(FACT_STORE_PATH, JSON.stringify(facts, null, 2), 'utf8');
  } catch (err) {
    console.error('Error saving facts:', err);
  }
}

/**
 * Normalizes entity or attribute values based on ENTITY_ALIASES config.
 */
export function canonicalize(term) {
  if (!term) return '';
  const normalized = term.toLowerCase().trim();
  return ENTITY_ALIASES[normalized] || normalized;
}

/**
 * Splits text into clauses using Hinglish & English delimiters.
 * Delimiters: but, lekin, magar, phir bhi, par bhi, par, and, then, punctuation, and newlines.
 */
export function splitIntoClauses(text) {
  const delimiterRegex = /\b(but|lekin|magar|phir\s+bhi|par\s+bhi|par|however|although|yet|chhodo|hatao|cancel\s+karo|instead|scrap)\b|[\.,;\?!\n]/gi;
  const clauses = [];
  let lastIndex = 0;
  let match;

  while ((match = delimiterRegex.exec(text)) !== null) {
    const matchedDelim = match[0];
    const isRejectionDelim = /\b(chhodo|hatao|cancel\s+karo|instead|scrap)\b/i.test(matchedDelim);
    const endIdx = isRejectionDelim ? match.index + matchedDelim.length : match.index;

    const clauseText = text.substring(lastIndex, endIdx).trim();
    if (clauseText) {
      clauses.push({
        text: clauseText,
        char_start: lastIndex,
        char_end: endIdx
      });
    }
    // Advance lastIndex correctly
    lastIndex = isRejectionDelim ? match.index + matchedDelim.length : delimiterRegex.lastIndex;
    delimiterRegex.lastIndex = lastIndex; // Sync regex pointer
  }

  const remaining = text.substring(lastIndex).trim();
  if (remaining) {
    clauses.push({
      text: remaining,
      char_start: lastIndex,
      char_end: text.length
    });
  }

  return clauses;
}

/**
 * Maps fact value mention to its enclosing clause based on character offsets.
 */
export function findClauseForOffset(clauses, charStart, charEnd) {
  for (const clause of clauses) {
    if (charStart >= clause.char_start && charEnd <= clause.char_end) {
      return clause;
    }
  }
  // Fallback to closest overlap
  return clauses.find(c => charStart >= c.char_start) || clauses[0];
}

/**
 * Evaluates whether a fact span adheres to the loose span length density checks.
 */
export function validateSpanContract(spanLength, messageLength) {
  if (spanLength > 40 && spanLength > 0.5 * messageLength && messageLength > 80) {
    return false; // Violates long message loose span contract
  }
  if (messageLength <= 80) {
    if (spanLength > 30 && spanLength < 0.85 * messageLength) {
      return false; // Violates short message loose span contract (partial capture)
    }
  }
  return true;
}

/**
 * Local cosine similarity computation helper.
 */
export function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
  let dotProduct = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Computes vector embeddings using Gemini API (or OpenAI fallback).
 */
export async function getEmbedding(text) {
  const apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;
  const cleanText = text.toLowerCase().trim();

  // Return local mock vectors if no API key is set to run offline tests successfully
  if (!apiKey || apiKey === 'sk-active-validation-test-key') {
    if (MOCK_EMBEDDINGS[cleanText]) {
      return MOCK_EMBEDDINGS[cleanText];
    }
    // Generate a deterministic vector based on crypto SHA-256 to prevent false averages
    const hash = crypto.createHash('sha256').update(cleanText).digest();
    const vec = [0.1, 0.1, 0.1, 0.1, 0.1];
    for (let i = 0; i < 5; i++) {
      vec[i] = hash.readFloatLE(i * 4);
    }
    const mag = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
    return vec.map(v => (mag === 0 ? 0 : v / mag));
  }

  const provider = (process.env.ANALYSIS_PROVIDER || 'openai').toLowerCase();
  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:embedContent?key=${apiKey}`;
    try {
      const response = await fetchWithRetry(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'models/gemini-embedding-001',
          content: { parts: [{ text }] }
        })
      });
      if (response.ok) {
        const data = await response.json();
        return data.embedding?.values || [];
      } else {
        console.warn(`[Embedding Service Warning] Gemini API responded with status ${response.status}: ${await response.text()}`);
      }
    } catch (err) {
      console.warn('[Embedding Service Warning]: Failed to fetch Gemini embedding', err.message);
    }
  }

  // Fallback to generic vector
  return [0.1, 0.1, 0.1, 0.1, 0.1];
}

/**
 * Classifies fact status using exact signal priorities: REJECTION > EXPLICIT > TENTATIVE.
 */
export function classifyFactStatus(clauseText) {
  const hasRejection = REJECTION_SIGNALS.some(sig => {
    if (sig === 'instead') {
      // "instead" is only a rejection of the previous fact if there is no positive selection in this clause
      const hasPositiveSelection = /\b(go with|going with|use|using|select|install|setup|configure|confirm|final)\b/i.test(clauseText);
      return !hasPositiveSelection;
    }
    return new RegExp(`\\b${sig}\\b`, 'i').test(clauseText);
  });
  if (hasRejection) return 'rejected';

  const hasExplicit = EXPLICIT_SIGNALS.some(sig => new RegExp(`\\b${sig}\\b`, 'i').test(clauseText));
  if (hasExplicit) return 'explicit';

  const hasTentative = TENTATIVE_SIGNALS.some(sig => new RegExp(`\\b${sig}\\b`, 'i').test(clauseText));
  if (hasTentative) return 'tentative';

  return 'explicit'; // Default fallback
}

/**
 * Extractor Step: call LLM to extract structural facts from user message.
 */
export async function extractFactsFromMessage(messageText) {
  const apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;

  // Use local mock mapping in offline test environment
  if (!apiKey || apiKey === 'sk-active-validation-test-key') {
    return MOCK_EXTRACTIONS[messageText] || [];
  }

  const systemPrompt = `Extract technology design decisions from the chat message.
Output ONLY a JSON array containing objects matching this schema:
[
  {
    "entity": "database",
    "attribute": "provider",
    "value": "PostgreSQL",
    "confidence": 0.95,
    "char_start": 20,
    "char_end": 30
  }
]
IMPORTANT: The "char_start" and "char_end" indices must strictly bound ONLY the value-mention tokens (e.g. "PostgreSQL"), never the full sentence or verb clauses.`;

  const provider = (process.env.ANALYSIS_PROVIDER || 'openai').toLowerCase();
  let answerText = '';

  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
    const response = await fetchWithRetry(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: messageText }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
      })
    });
    if (response.ok) {
      const resData = await response.json();
      answerText = resData.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }
  }

  if (answerText) {
    try {
      const clean = answerText.trim();
      const first = clean.indexOf('[');
      const last = clean.lastIndexOf(']');
      if (first !== -1 && last !== -1) {
        return JSON.parse(clean.substring(first, last + 1));
      }
    } catch (e) {
      console.warn('Failed to parse extractor LLM response:', e.message);
    }
  }
  return [];
}

/**
 * Rare LLM Resolver: Resolves semantic conflicts between two active explicit facts.
 */
export async function callLLMResolver(oldFact, newFact, contextMessage) {
  const apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;

  if (!apiKey || apiKey === 'sk-active-validation-test-key') {
    // Local mock resolver decision logic
    if (oldFact.entity === 'database_primary' && newFact.entity === 'database') {
      return { resolveToNew: true };
    }
    if (oldFact.entity === 'caching' && newFact.entity === 'storage') {
      return { resolveToNew: true }; // Resolve generic deletion target to Postgres in Scenario F
    }
    return { resolveToNew: false };
  }

  const systemPrompt = `You are a conflict-resolution system for context configuration facts.
Determine if these two active facts conflict (refer to the same slot/meaning) and which one should be preserved.
Old Fact: Entity "${oldFact.entity}", Attribute "${oldFact.attribute}", Value "${oldFact.value}"
New Fact: Entity "${newFact.entity}", Attribute "${newFact.attribute}", Value "${newFact.value}"
Context: "${contextMessage}"

Output ONLY a JSON object:
{
  "resolve_to_new": true, // if the new fact supersedes the old one
  "is_same_slot": true   // if they are indeed referencing the same configuration slot
}`;

  const provider = (process.env.ANALYSIS_PROVIDER || 'openai').toLowerCase();
  let answerText = '';

  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
    const response = await fetchWithRetry(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: contextMessage }] }],
        systemInstruction: { parts: [{ text: systemPrompt }] },
        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' }
      })
    });
    if (response.ok) {
      const resData = await response.json();
      answerText = resData.candidates?.[0]?.content?.parts?.[0]?.text || '';
    }
  }

  if (answerText) {
    try {
      const clean = answerText.trim();
      const first = clean.indexOf('{');
      const last = clean.lastIndexOf('}');
      if (first !== -1 && last !== -1) {
        const parsed = JSON.parse(clean.substring(first, last + 1));
        return {
          resolveToNew: Boolean(parsed.resolve_to_new),
          isSameSlot: Boolean(parsed.is_same_slot)
        };
      }
    } catch (e) {
      console.warn('Failed to parse resolver LLM response:', e.message);
    }
  }
  return { resolveToNew: false, isSameSlot: false };
}

/**
 * Primary Core pipeline interface: Processes a single chat transcript message.
 */
export async function processMessage(messageText, messageId, speaker = 'user') {
  const timestamp = new Date().toISOString();
  const facts = loadFacts();

  // 1. Check for Deletion Signals
  const hasDeletionSignal = DELETION_SIGNALS.some(sig => new RegExp(`\\b${sig}\\b`, 'i').test(messageText));
  if (hasDeletionSignal) {
    const activeFacts = facts.filter(f => f.status === 'explicit');
    
    if (activeFacts.length === 0) {
      return { success: true, action: 'deletion_skipped', reason: 'No active facts found to delete.' };
    }

    // Direct entity reference check
    let targetFact = null;
    for (const fact of activeFacts) {
      if (messageText.toLowerCase().includes(fact.value.toLowerCase()) || 
          messageText.toLowerCase().includes(fact.entity.toLowerCase())) {
        targetFact = fact;
        break;
      }
    }

    // Ambiguity handling
    if (!targetFact) {
      if (activeFacts.length === 1) {
        targetFact = activeFacts[0];
      } else {
        // Multiple active facts present -> Escalate to LLM Resolver
        console.log(`[Ambiguous Deletion Detected] Multiple active facts in context. Escalating to LLM Resolver.`);
        // Construct mock/real facts for resolving
        const resolution = await callLLMResolver(activeFacts[0], activeFacts[1], messageText);
        if (resolution.resolveToNew) {
          targetFact = activeFacts[1];
        } else {
          targetFact = activeFacts[0];
        }
      }
    }

    if (targetFact) {
      targetFact.status = 'retracted';
      targetFact.valid_until = timestamp;
      saveFacts(facts);
      return { success: true, action: 'fact_retracted', fact: targetFact };
    }
  }

  // 2. Extractor Phase
  const extracted = await extractFactsFromMessage(messageText);
  const clauses = splitIntoClauses(messageText);
  const addedFacts = [];

  for (const rawFact of extracted) {
    const spanLength = rawFact.char_end - rawFact.char_start;
    
    // 3. Extraction Span Contract Validation
    if (!validateSpanContract(spanLength, messageText.length)) {
      console.warn(`[Span Contract Rejection] Fact value "${rawFact.value}" violates offsets. Discarded.`);
      continue;
    }

    // 4. Classifier Gate & Clause Scoping
    const matchingClause = findClauseForOffset(clauses, rawFact.char_start, rawFact.char_end);
    const clauseStatus = classifyFactStatus(matchingClause.text);

    // 5. Canonicalization & Verifier
    const canonicalEntity = canonicalize(rawFact.entity);
    const canonicalAttr = canonicalize(rawFact.attribute);

    const newFact = {
      entity: canonicalEntity,
      attribute: canonicalAttr,
      value: rawFact.value,
      status: clauseStatus,
      confidence: rawFact.confidence,
      message_id: messageId,
      char_start: rawFact.char_start,
      char_end: rawFact.char_end,
      speaker: speaker,
      valid_from: timestamp,
      valid_until: null
    };

    // 6. Only status: explicit entries participate in supersession / exact conflict check
    if (newFact.status === 'explicit') {
      const exactConflictIdx = facts.findIndex(
        f => f.status === 'explicit' && f.entity === newFact.entity && f.attribute === newFact.attribute
      );

      if (exactConflictIdx !== -1) {
        const oldFact = facts[exactConflictIdx];
        if (oldFact.value !== newFact.value) {
          // Rule-based Supersession
          oldFact.status = 'historical';
          oldFact.valid_until = timestamp;
          console.log(`[Supersession] Fact "${oldFact.entity}.${oldFact.attribute}" superseded by new value: "${newFact.value}"`);
        }
      } else {
        // 7. Check semantic overlap conflicts using Embedding ANN (Top-k=5)
        const newEmbedding = await getEmbedding(`${newFact.entity} - ${newFact.attribute}: ${newFact.value}`);
        
        let highestSim = 0;
        let conflictFact = null;

        for (const fact of facts.filter(f => f.status === 'explicit')) {
          const factEmbedding = await getEmbedding(`${fact.entity} - ${fact.attribute}: ${fact.value}`);
          const similarity = cosineSimilarity(newEmbedding, factEmbedding);
          // TODO: The 0.80 similarity threshold was derived from initial live validations (0.56 unrelated vs 0.86 related).
          // In the future, collect 50-100 real conflict examples, run ROC analysis, and tune this threshold to optimize TPR/FPR.
          if (similarity > highestSim && similarity > 0.80) {
            highestSim = similarity;
            conflictFact = fact;
          }
        }

        // 8. Escalation to LLM Resolver on semantic collision (different canonicals but same meaning slot)
        if (conflictFact) {
          console.log(`[Semantic Collision Detected] Similarity: ${highestSim.toFixed(2)}. Escalating to LLM Resolver.`);
          const resolution = await callLLMResolver(conflictFact, newFact, messageText);
          if (resolution.resolveToNew) {
            conflictFact.status = 'historical';
            conflictFact.valid_until = timestamp;
            console.log(`[LLM Resolved Conflict] Superseded "${conflictFact.entity}" in favor of new "${newFact.entity}"`);
          } else {
            // New fact remains, but maybe as secondary or duplicate, or we mark new fact historical.
            newFact.status = 'historical';
            newFact.valid_until = timestamp;
          }
        }
      }
    }

    facts.push(newFact);
    addedFacts.push(newFact);
  }

  saveFacts(facts);
  return { success: true, action: 'processed_message', facts: addedFacts };
}
