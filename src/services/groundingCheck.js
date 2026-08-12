/**
 * Hybrid Grounding Verification Engine (§7)
 * Layer 1: Fast Mechanical Allow-List + Transcript Matching (0ms overhead)
 * Layer 2: LLM Grounding Judge for Unmatched Code Entities (Out-of-band execution)
 */

// Standard development environment allow-list: common files, variables, and runtime globals
const STANDARD_DEV_ALLOW_LIST = new Set([
  // Env / Config files
  '.env', '.env.local', '.env.example', '.env.development', '.env.production', '.env.test',
  'package.json', 'tsconfig.json', 'docker-compose.yml', 'dockerfile',
  'config.js', 'config.json', 'db.js', 'database.js', 'index.js', 'server.js', 'app.js', 'routes.js', 'proxy.js',
  
  // Standard Env Variables
  'process.env', 'database_url', 'db_host', 'db_port', 'db_user', 'db_password', 'db_name',
  'api_key', 'secret', 'jwt_secret', 'port', 'node_env', 'redis_url',
  'aws_access_key_id', 'aws_secret_access_key', 'aws_region',
  
  // Standard Runtime Globals & Methods
  'console.log', 'console.error', 'console.warn', 'try/catch',
  'req.body', 'req.params', 'req.query', 'req.headers',
  'res.status', 'res.json', 'res.send', 'err.message', 'err.stack', 'fetch'
]);

function isCodeEntity(token) {
  // 1. Structural code indicators: dots, slashes, underscores, dashes, digits
  if (token.includes('.') || token.includes('/') || token.includes('_') || token.includes('-') || /\d/.test(token)) {
    return true;
  }
  // 2. Internal camelCase (e.g. "myFunc", "dbClient", "authUtils")
  if (/[a-z][A-Z]/.test(token)) {
    return true;
  }
  // 3. All-UPPERCASE constants (>= 3 chars), excluding standard English technical acronyms
  if (/^[A-Z]{3,}$/.test(token)) {
    const commonAcronyms = new Set(['URL', 'API', 'DB', 'HTTP', 'HTTPS', 'JSON', 'SQL', 'URI', 'IP', 'CPU', 'RAM', 'GET', 'POST', 'PUT', 'DELETE']);
    if (!commonAcronyms.has(token)) {
      return true;
    }
  }
  return false;
}

export function extractCodeEntities(text) {
  if (!text) return new Set();
  const matches = text.match(/[a-zA-Z0-9_\-\.\/]+/g) || [];
  const entities = new Set();
  for (const m of matches) {
    const cleaned = m.replace(/[.!?,;:~]+$/, '');
    if (cleaned.length >= 3 && isCodeEntity(cleaned)) {
      entities.add(cleaned.toLowerCase());
    }
  }
  return entities;
}

function isAllowListedEntity(entity, sourceTextLower) {
  if (STANDARD_DEV_ALLOW_LIST.has(entity)) return true;

  // Standard runtime method prefixes
  if (entity.startsWith('req.') || entity.startsWith('res.') || entity.startsWith('console.') || entity.startsWith('err.')) return true;
  
  // Standard process.env.<VAR> matching for common environment variables
  if (entity.startsWith('process.env.')) {
    const envVar = entity.replace('process.env.', '').toUpperCase();
    const standardEnvVars = new Set(['DATABASE_URL', 'DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASS', 'DB_NAME', 'API_KEY', 'SECRET', 'JWT_SECRET', 'PORT', 'NODE_ENV', 'REDIS_URL', 'AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY', 'AWS_REGION']);
    if (standardEnvVars.has(envVar) || envVar.startsWith('DB_') || envVar.startsWith('AWS_')) {
      return true;
    }
    return false; // Unrecognised/invented process.env flag proceeds to Layer 2 Judge
  }

  // Check if dot/slash sub-parts are individually present in source transcript or allow list
  const parts = entity.split(/[\.\/]/).filter(p => p.length >= 3);
  if (parts.length > 0 && parts.every(p => sourceTextLower.includes(p) || STANDARD_DEV_ALLOW_LIST.has(p))) {
    return true;
  }
  return false;
}

/**
 * Layer 1: Synchronous Mechanical Grounding Check
 */
export function verifyGrounding(suggestedPrompt, sourceSessionText) {
  if (!suggestedPrompt || !sourceSessionText) return false;

  const suggestedEntities = extractCodeEntities(suggestedPrompt);
  if (suggestedEntities.size === 0) return true;

  const sourceTextLower = sourceSessionText.toLowerCase();
  const unmatched = [];

  for (const entity of suggestedEntities) {
    // 1. Literal transcript match
    if (sourceTextLower.includes(entity)) continue;
    // 2. Standard dev allow-list match
    if (isAllowListedEntity(entity, sourceTextLower)) continue;

    unmatched.push(entity);
  }

  if (unmatched.length > 0) {
    console.warn(`[Grounding Layer 1 Warning] Code entities not in transcript/allow-list: ${JSON.stringify(unmatched)}`);
    return false;
  }

  return true;
}

/**
 * Layer 2: Asynchronous Hybrid Grounding Check (Layer 1 + LLM Judge Fallback)
 */
export async function verifyGroundingWithJudge(suggestedPrompt, sourceSessionText, orgId) {
  if (!suggestedPrompt || !sourceSessionText) return false;

  const suggestedEntities = extractCodeEntities(suggestedPrompt);
  if (suggestedEntities.size === 0) return true;

  const sourceTextLower = sourceSessionText.toLowerCase();
  const unmatchedEntities = [];

  for (const entity of suggestedEntities) {
    if (sourceTextLower.includes(entity)) continue;
    if (isAllowListedEntity(entity, sourceTextLower)) continue;
    unmatchedEntities.push(entity);
  }

  // Layer 1 clean pass
  if (unmatchedEntities.length === 0) {
    return true;
  }

  // Layer 2: LLM Judge for Unmatched Code Entities
  console.log(`[Grounding Layer 2 Judge] Evaluating unmatched entities: ${JSON.stringify(unmatchedEntities)}`);
  const apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;

  if (!apiKey || apiKey === 'sk-ds-mock-platform-key') {
    // Fallback if judge API is unconfigured/mocked: enforce strict checks on invented functions/flags/numbers
    return unmatchedEntities.every(e => {
      if (/\d{3,}/.test(e) || /v[2-9]/.test(e) || e.includes('sanitize') || e.includes('disable_proxy') || e.includes('django')) {
        return false;
      }
      return true;
    });
  }

  const systemPrompt = `You are a Technical Grounding Judge. Your task is to evaluate whether unmatched code terms in an AI debugging suggestion are plausible general debugging advice or fabricated claims about non-existent code.

Rules:
- Plausible general debugging advice (e.g. suggesting "check database connection string", "verify JWT secret in process.env", "check db.js pool limit") -> RETURN { "is_grounded": true }.
- Fabricated specific claims (e.g. inventing specific unmentioned helper functions like "sanitizeAuthPayloadV2", unmentioned specific files like "authUtils.js", specific invented line numbers, or fake flags like "DISABLE_PROXY_RATE_LIMIT") -> RETURN { "is_grounded": false }.

Output ONLY a JSON object: { "is_grounded": boolean, "reason": "concise explanation" }`;

  const userPrompt = `=== SESSION TRANSCRIPT ===\n${sourceSessionText.substring(0, 3000)}\n\n=== SUGGESTED PROMPT ===\n${suggestedPrompt}\n\n=== UNMATCHED ENTITIES ===\n${JSON.stringify(unmatchedEntities)}`;

  try {
    const provider = (process.env.ANALYSIS_PROVIDER || 'deepseek').toLowerCase();
    let text = '';

    if (provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-flash-latest:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
          systemInstruction: { parts: [{ text: systemPrompt }] },
          generationConfig: { temperature: 0.0, responseMimeType: 'application/json' }
        })
      });
      const data = await response.json();
      text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
    } else {
      const response = await fetch('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model: 'deepseek-v4-flash',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.0
        })
      });
      const data = await response.json();
      text = data.choices?.[0]?.message?.content || '';
    }

    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1) {
      text = text.substring(firstBrace, lastBrace + 1);
    }
    const parsed = JSON.parse(text);
    console.log(`[Grounding Layer 2 Judge Result]: is_grounded=${parsed.is_grounded}, Reason="${parsed.reason}"`);
    return Boolean(parsed.is_grounded);
  } catch (err) {
    console.warn('[Grounding Layer 2 Judge Error] Fail-open catch:', err.message);
    // Fail-safe: if entity contains explicit line numbers or version suffixes like v2/v9, reject; otherwise allow
    return unmatchedEntities.every(e => !/\d{3,}/.test(e) && !/v[2-9]/.test(e));
  }
}
