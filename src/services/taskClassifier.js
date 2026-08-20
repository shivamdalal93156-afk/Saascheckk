import { query } from '../config/db.js';

/**
 * Task Classifier Module
 * 1. Fast Keyword Classifier (classifyTaskCategory)
 * 2. In-Process Zero-Network Heuristic Pre-Filter (classifyComplexityHeuristic)
 * 3. Fast 200ms-Capped LLM Complexity Judge (classifyComplexity)
 * 4. Shared Task & Skill Recommendation Engine (classifyTaskAndRecommendSkill)
 * 5. Low-Latency Per-Session Skill Trigger (evaluateRealtimeSkillSuggestion)
 */

export const CATEGORY_SKILL_MAP = {
  'debugging': {
    skill_name: 'debug-investigation',
    short_description: 'Diagnostic logging and step-by-step bug investigation',
    verification: 'Error reproduction test passes and root cause log trace is confirmed'
  },
  'database': {
    skill_name: 'db-schema-migrations',
    short_description: 'PostgreSQL schema design and migration conventions',
    verification: 'Migration runs cleanly and rollback is tested'
  },
  'api': {
    skill_name: 'api-contract-spec',
    short_description: 'REST endpoint definitions and request payload contracts',
    verification: 'Endpoint returns expected 200 payload and matches contract schema'
  },
  'data-analysis': {
    skill_name: 'data-analysis-rules',
    short_description: 'Data transformation, aggregation, and chart formatting',
    verification: 'Output data matches target schema and aggregation numbers reconcile'
  },
  'document-generation': {
    skill_name: 'pdf-document-formatting',
    short_description: 'PDF report layout, styling, and document export rules',
    verification: 'Document builds without overflow and visual export layout passes'
  },
  'frontend-ui': {
    skill_name: 'frontend-design',
    short_description: 'React component patterns, Tailwind tokens, and UI styling',
    verification: 'Component renders without console errors and matches design tokens'
  }
};

/**
 * Detects whether a prompt contains concrete technical / software engineering context signals.
 * Used to disambiguate natural language words (e.g. "fix", "route", "design", "table", "report")
 * from authentic programming tasks.
 */
export function hasTechnicalContext(promptText) {
  if (!promptText || typeof promptText !== 'string') return false;
  const text = promptText;
  const lower = text.toLowerCase();

  // 1. Code blocks or file content markers
  if (/```|<file|<file_content|<attached_file|git diff|diff --git/i.test(text)) {
    return true;
  }

  // 2. File extensions and code paths
  if (/\.(js|ts|jsx|tsx|py|sql|go|java|rs|cpp|c|html|css|scss|json|yaml|yml|sh|bash|env|md)\b/i.test(text) ||
      /\b(src\/|components\/|lib\/|routes\/|controllers\/|models\/|services\/|utils\/|node_modules\/|public\/)/i.test(text)) {
    return true;
  }

  // 3. Programming language keywords & constructs
  if (/\b(const|let|var|function|def|class|import|export|return|async|await|console\.log|print\(|throw new|public static|interface|enum|typedef|struct|lambda|try|catch|finally)\b/i.test(text)) {
    return true;
  }

  // 4. SQL keywords
  if (/\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|FROM|WHERE|JOIN|GROUP BY|ORDER BY|FOREIGN KEY|PRIMARY KEY|CREATE TABLE|ALTER TABLE|CREATE INDEX)\b/i.test(text)) {
    return true;
  }

  // 5. HTML / XML tags or JSX elements
  if (/<[a-zA-Z0-9_-]+(\s+[^>]*)?>[\s\S]*?<\/[a-zA-Z0-9_-]+>|<[a-zA-Z0-9_-]+(\s+[^>]*)?\/>/i.test(text)) {
    return true;
  }

  // 6. Explicit technical nouns / error terms
  if (/\b(stacktrace|traceback|typeerror|referenceerror|syntaxerror|nullpointer|runtime|exception|npm|pip|cargo|docker|kubernetes|postgres|postgresql|mongodb|prisma|knex|endpoint|api|webhook|json|jwt|uuid|sdk|cli|rest api|http|https|localhost|graphql|tailwind|flexbox|css|dom)\b/i.test(lower)) {
    return true;
  }

  return false;
}

export function classifyTaskCategory(promptText) {
  const text = (promptText || '').toLowerCase();
  const isTech = hasTechnicalContext(promptText);

  // 1. Debugging & Troubleshooting (Highest Priority — active bug context dominates)
  // Unambiguous technical errors:
  if (/\b(typeerror|referenceerror|syntaxerror|stacktrace|traceback|uncaught|segfault|nullpointer|runtimeerror|assertionerror|npm err!)\b/i.test(text)) {
    return 'debugging';
  }
  // Context-dependent debugging:
  if (isTech && /\b(error|exception|bug|fix|failed|crash)\b/i.test(text)) {
    return 'debugging';
  }

  // 2. Database Schema & Queries
  // Unambiguous database terms:
  if (/\b(postgres|postgresql|mongodb|prisma|knex|foreign key|create table|alter table|create index|db index|db schema|migration script|sql query)\b/i.test(text)) {
    return 'database';
  }
  // Context-dependent database terms:
  if (isTech && /\b(sql|schema|migration|orm|db table|database table)\b/i.test(text)) {
    return 'database';
  }

  // 3. API Integration / Backend Endpoints
  // Unambiguous API terms:
  if (/\b(express\.js|fastapi|graphql|rest api|webhook payload|http status|request body|bearer token|cors header|status 200|status 404|status 500|api endpoint)\b/i.test(text)) {
    return 'api';
  }
  // Context-dependent API terms:
  if (isTech && /\b(api|endpoint|express|route|controller|axios|fetch|rest|webhook|payload)\b/i.test(text)) {
    return 'api';
  }

  // 4. Data Analysis / Data Processing
  // Unambiguous data analysis terms:
  if (/\b(pandas|dataframe|recharts|numpy|matplotlib|seaborn|json\.parse|json stringify|csv dataset|data aggregate)\b/i.test(text)) {
    return 'data-analysis';
  }
  // Context-dependent data terms:
  if (isTech && /\b(chart|data processing|dataset|csv|transform data|aggregate)\b/i.test(text)) {
    return 'data-analysis';
  }

  // 5. PDF / Document / Report Generation
  // Unambiguous document generation terms:
  if (/\b(jspdf|html2canvas|pdfkit|export as pdf|generate pdf document|markdown to pdf)\b/i.test(text)) {
    return 'document-generation';
  }
  // Context-dependent document terms:
  if (isTech && /\b(pdf|docx?|pptx|excel|export pdf|generate pdf)\b/i.test(text)) {
    return 'document-generation';
  }

  // 6. Frontend / UI Design
  // Unambiguous frontend terms:
  if (/\b(tailwind|flexbox|tailwindcss|jsx|tsx|react component|css module|glassmorphism|styled-components|lucide-react)\b/i.test(text)) {
    return 'frontend-ui';
  }
  // Context-dependent UI terms:
  if (isTech && /\b(component|css|react|ui|button|layout|styling|design|dark mode)\b/i.test(text)) {
    return 'frontend-ui';
  }

  // 7. General / Unclassified Fallback
  return 'general';
}

/**
 * Local In-Process Zero-Network Heuristic Pre-Filter
 * Evaluates obvious trivial vs obvious complex prompts in 0ms without network calls.
 */
export function classifyComplexityHeuristic(promptText) {
  const text = (promptText || '').trim();
  const lower = text.toLowerCase();
  const len = text.length;

  const category = classifyTaskCategory(promptText);

  // 1. Obvious Trivial (< 80 chars, simple typo fix, single question, basic string change)
  if (len < 80) {
    if (/\b(typo|rename|spelling|comment|format|indent|console\.log|import|export|fix typo)\b/i.test(lower) || len < 40) {
      return { complexityScore: 1, category, isAmbiguous: false, method: 'heuristic-trivial' };
    }
    return { complexityScore: 2, category, isAmbiguous: false, method: 'heuristic-simple' };
  }

  // 2. Obvious Highly Complex (> 1500 chars, multi-file code diffs, state graph logic, multi-layer async/DB migrations)
  const hasCodeBlocks = (text.match(/```/g) || []).length >= 2;
  const hasDiffMarkers = /^[+-]\s/m.test(text);
  const isLarge = len > 1500;
  const fileExtMatches = (text.match(/\.(js|ts|jsx|tsx|py|sql|go|java)\b/g) || []).length;
  const isMultiFile = /\b(files?|modules?|components?|packages?|services?)\b/gi.test(text) && fileExtMatches > 1;

  if (isLarge || (hasCodeBlocks && isMultiFile) || (hasDiffMarkers && len > 500) || /\b(refactor|migration|architecture|deadlock|concurrency|state machine)\b/i.test(lower)) {
    return { complexityScore: 4, category, isAmbiguous: false, method: 'heuristic-complex' };
  }

  // 3. Ambiguous Middle-Tier Case (Requires 200ms LLM Judge evaluation if enabled)
  const defaultScore = category === 'debugging' ? 3 : 2;
  return { complexityScore: defaultScore, category, isAmbiguous: true, method: 'heuristic-ambiguous' };
}

/**
 * Fast LLM Complexity Judge with 200ms Hard Timeout Cap and Heuristic Pre-Filter.
 */
export async function classifyComplexity(promptText, options = {}) {
  const startTime = Date.now();

  // 1. Run Zero-Network Heuristic Pre-Filter (0ms)
  const heuristic = classifyComplexityHeuristic(promptText);

  // If unambiguous, return immediately without network call
  if (!heuristic.isAmbiguous || options.skipLlm === true) {
    return {
      ...heuristic,
      latencyMs: Date.now() - startTime
    };
  }

  // 2. Ambiguous case: Attempt fast LLM Judge with strict 200ms timeout cap
  const apiKey = options.apiKey || process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return {
      ...heuristic,
      method: 'heuristic-fallback-nokey',
      latencyMs: Date.now() - startTime
    };
  }

  const timeoutMs = options.timeoutMs || 200; // Strict 200ms cap
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const isDeepSeek = options.isDeepSeek !== undefined ? options.isDeepSeek : Boolean(process.env.DEEPSEEK_API_KEY);
    const endpoint = options.endpoint || (isDeepSeek 
      ? 'https://api.deepseek.com/chat/completions'
      : 'https://api.openai.com/v1/chat/completions');

    const systemPrompt = `You are a Fast Prompt Complexity Judge. Score prompt reasoning complexity on a 1-5 integer scale:
1 = Trivial (single typo, format, simple question)
2 = Simple (basic CRUD function, straightforward helper)
3 = Moderate (multi-function feature, database query tweak)
4 = Complex (multi-file refactor, complex async/state graph)
5 = Expert (cryptographic protocol, compiler AST, deep concurrency)
Output ONLY raw JSON: {"complexity_score": N, "category": "debugging|database|api|data-analysis|document-generation|frontend-ui|general"}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: isDeepSeek ? 'deepseek-v4-flash' : 'gpt-5.6-luna',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: promptText.slice(0, 1000) }
        ],
        max_tokens: 40,
        temperature: 0.0
      }),
      signal: controller.signal
    });

    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const rawContent = data.choices?.[0]?.message?.content || '';
      const firstBrace = rawContent.indexOf('{');
      const lastBrace = rawContent.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1) {
        const jsonStr = rawContent.slice(firstBrace, lastBrace + 1);
        const parsed = JSON.parse(jsonStr);
        const score = Number(parsed.complexity_score);
        if (score >= 1 && score <= 5) {
          return {
            complexityScore: score,
            category: parsed.category || heuristic.category,
            method: 'llm-judge',
            latencyMs: Date.now() - startTime
          };
        }
      }
    }
  } catch (err) {
    clearTimeout(timer);
  }

  return {
    ...heuristic,
    method: 'heuristic-fallback-timeout',
    latencyMs: Date.now() - startTime
  };
}

export function getSkillRecommendationForCategory(category, turnCount = 1) {
  const tLabel = `${turnCount} turn${turnCount === 1 ? '' : 's'}`;
  switch (category) {
    case 'debugging':
      return `This session took ${tLabel} to resolve. This looks like a debugging workflow — attaching a debug-investigation skill (log extraction patterns, step-by-step diagnostic workflow) typically resolves issues in fewer turns. Consider adding one if this pattern repeats.`;
    case 'database':
      return `This session took ${tLabel} to resolve. This looks like database schema work — using a db-schema-migrations skill with your table conventions and constraints typically leads to immediate resolution. Consider adding one if this pattern repeats.`;
    case 'api':
      return `This session took ${tLabel} to resolve. This looks like API integration work — attaching an api-contract-spec skill defining your routes and payload contracts typically prevents multi-turn retries. Consider adding one if this pattern repeats.`;
    case 'data-analysis':
      return `This session took ${tLabel} to resolve. This looks like data analysis work — attaching a data-analysis-rules skill with expected schemas and transformations typically speeds up resolution. Consider adding one if this pattern repeats.`;
    case 'document-generation':
      return `This session took ${tLabel} to resolve. This looks like recurring document generation — using a pdf-document-formatting skill for your report structure and styling rules typically reduces back-and-forth iterations. Consider adding one if this pattern repeats.`;
    case 'frontend-ui':
      return `This session took ${tLabel} to resolve. This looks like frontend design work — using a frontend-design skill (design tokens, styling conventions, component patterns) typically produces more consistent output on the first pass. Consider adding one if this pattern repeats.`;
    default:
      return `This session took ${tLabel} to resolve — sessions with an attached skill or rules file typically resolve faster. Consider adding a dedicated skill file for this workflow if this pattern repeats.`;
  }
}

/**
 * Shared module function: Classifies task category from session prompt text
 * and recommends a specific named skill file.
 */
export function classifyTaskAndRecommendSkill(fullText, turnCount = 1) {
  const category = classifyTaskCategory(fullText);
  const entry = CATEGORY_SKILL_MAP[category];
  const skillName = typeof entry === 'object' ? entry.skill_name : (entry || 'general-rules');
  const shortDescription = typeof entry === 'object' ? entry.short_description : '';
  const verification = typeof entry === 'object' ? (entry.verification || '') : '';
  const isMatched = category !== 'general';

  const suggestionText = isMatched 
    ? `This session looks like ${category} work — consider attaching the ${skillName} skill file.`
    : getSkillRecommendationForCategory('general', turnCount);

  return {
    category,
    skillName,
    shortDescription,
    verification,
    suggestionText,
    isMatched
  };
}

/**
 * Lightweight LLM Difficulty / Iteration Judge for Skill Suggestions.
 * Evaluates whether a multi-turn session has reached genuine difficulty/iteration
 * (repeated corrections, multi-step troubleshooting, re-prompting on same problem).
 * Uses DeepSeek/OpenAI out-of-band call with strict timeout cap.
 */
export async function judgeSessionDifficulty(fullText, turnCount, options = {}) {
  const apiKey = options.apiKey || process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY;
  if (!apiKey) {
    // Signal fallback to turn-count N >= 3 rule when API key is missing
    return null;
  }

  const timeoutMs = options.timeoutMs || 400; // 400ms timeout cap for out-of-band judge
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const isDeepSeek = options.isDeepSeek !== undefined ? options.isDeepSeek : Boolean(process.env.DEEPSEEK_API_KEY);
    const endpoint = options.endpoint || (isDeepSeek 
      ? 'https://api.deepseek.com/chat/completions'
      : 'https://api.openai.com/v1/chat/completions');

    const systemPrompt = `You are a Session Difficulty & Iteration Judge for AI coding assistants.
Analyze the session prompt history and turn count (${turnCount} turns). Determine if the session shows signs of genuine difficulty or iteration (e.g. repeated error corrections, multi-step debugging, re-prompting on same problem, complex multi-turn work).
Output ONLY raw JSON: {"is_iterative_or_difficult": true|false, "reason": "brief explanation"}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: isDeepSeek ? 'deepseek-v4-flash' : 'gpt-5.6-luna',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: fullText.slice(-2000) }
        ],
        max_tokens: 60,
        temperature: 0.0
      }),
      signal: controller.signal
    });

    clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const rawContent = data.choices?.[0]?.message?.content || '';
      const firstBrace = rawContent.indexOf('{');
      const lastBrace = rawContent.lastIndexOf('}');
      if (firstBrace !== -1 && lastBrace !== -1) {
        const jsonStr = rawContent.slice(firstBrace, lastBrace + 1);
        const parsed = JSON.parse(jsonStr);
        return Boolean(parsed.is_iterative_or_difficult);
      }
    }
    return null; // Fallback
  } catch (err) {
    clearTimeout(timer);
    return null; // Fallback on timeout or error
  }
}

/**
 * Low-Latency Per-Session Skill Recommendation Trigger
 * Evaluates session logical turn count based strictly on MAX(developer_turn_number).
 * Uses turnCount >= 2 as a cheap pre-filter, then runs an out-of-band difficulty/iteration judge.
 * Falls back to fixed N=3 turn-count behavior if difficulty judge times out or fails.
 */
export async function evaluateRealtimeSkillSuggestion({
  orgId,
  developerKeyId,
  sessionId,
  turnThreshold = 3,
  judgeOptions = {}
}) {
  try {
    // 1. Grouped logical turn count query (MAX developer_turn_number)
    const turnRes = await query(
      `SELECT MAX(developer_turn_number) AS max_turn
       FROM public.prompt_logs
       WHERE org_id = $1 AND session_id = $2`,
      [orgId, sessionId]
    );

    const turnCount = turnRes.rows.length > 0 ? (Number(turnRes.rows[0].max_turn) || 0) : 0;

    // Cheap Pre-filter: Don't evaluate at all before turn 2 (avoids wasting calls on trivial turn 1 sessions)
    if (turnCount < 2) {
      return { suggested: false, reason: 'turn-threshold-not-met', turnCount };
    }

    // 2. Fetch aggregated session text for category classification & difficulty judgment
    const logsRes = await query(
      `SELECT prompt_text FROM public.prompt_logs
       WHERE org_id = $1 AND session_id = $2
       ORDER BY created_at ASC`,
      [orgId, sessionId]
    );

    const fullText = logsRes.rows.map(r => r.prompt_text || '').join('\n');
    const recommendation = classifyTaskAndRecommendSkill(fullText, turnCount);
    console.log(`[Real-Time Skill Router Debug] Session: ${sessionId}, Turn: ${turnCount}, Category: ${recommendation.category}, Matched: ${recommendation.isMatched}`);

    if (!recommendation.isMatched) {
      return { suggested: false, reason: 'generic-category', turnCount };
    }

    // 3. Out-of-band Difficulty / Iteration Judgment
    let isWarranted = false;
    const difficultyResult = await judgeSessionDifficulty(fullText, turnCount, judgeOptions);

    if (difficultyResult !== null) {
      // Difficulty judge succeeded
      isWarranted = difficultyResult;
      console.log(`[Real-Time Skill Router Debug] Session: ${sessionId}, Turn: ${turnCount}, LLM Difficulty Judge Result: ${isWarranted}`);
    } else {
      // Fallback discipline: Fall back to fixed turn-count rule (turnCount >= turnThreshold && turnCount % turnThreshold === 0)
      isWarranted = (turnCount >= turnThreshold && turnCount % turnThreshold === 0);
      console.log(`[Real-Time Skill Router Debug] Session: ${sessionId}, Turn: ${turnCount}, Fallback Turn-Count Result: ${isWarranted}`);
    }

    if (!isWarranted) {
      return { suggested: false, reason: 'session-not-iterative-or-difficult', turnCount };
    }

    // 4. Log recommendation idempotently to skill_suggestions
    await query(
      `INSERT INTO public.skill_suggestions (
         org_id, developer_key_id, session_id, category, skill_name, suggestion_text, turn_count
       ) VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (session_id, category) DO NOTHING`,
      [
        orgId,
        developerKeyId,
        sessionId,
        recommendation.category,
        recommendation.skillName,
        recommendation.suggestionText,
        turnCount
      ]
    );

    console.log(`[Real-Time Skill Router] Session ${sessionId} (Turn ${turnCount}): Suggested '${recommendation.skillName}' for category '${recommendation.category}'`);

    return {
      suggested: true,
      ...recommendation,
      turnCount
    };
  } catch (err) {
    console.error('[Real-Time Skill Router] Error evaluating skill suggestion:', err.message);
    return { suggested: false, error: err.message };
  }
}
