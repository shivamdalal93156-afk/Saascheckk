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
  'debugging': 'debug-investigation',
  'database': 'db-schema-migrations',
  'api': 'api-contract-spec',
  'data-analysis': 'data-analysis-rules',
  'document-generation': 'pdf-document-formatting',
  'frontend-ui': 'frontend-design'
};

export function classifyTaskCategory(promptText) {
  const text = (promptText || '').toLowerCase();

  // 1. Debugging & Troubleshooting (Highest Priority — active bug context dominates)
  if (/\b(error|exception|traceback|stacktrace|bug|fix|failed|typeerror|referenceerror|crash|uncaught)\b/i.test(text)) {
    return 'debugging';
  }

  // 2. Database Schema & Queries
  if (/\b(sql|postgres|postgresql|mongodb|schema|migration|foreign key|orm|prisma|knex|db index|create index|add index|sql index|db table|database table|create table|alter table)\b/i.test(text)) {
    return 'database';
  }

  // 3. API Integration / Backend Endpoints
  if (/\b(api|endpoint|express|route|controller|axios|fetch|rest|webhook|payload|http status)\b/i.test(text)) {
    return 'api';
  }

  // 4. Data Analysis / Data Processing
  if (/\b(pandas|dataframe|chart|recharts|data processing|dataset|csv|json parse|transform data|aggregate)\b/i.test(text)) {
    return 'data-analysis';
  }

  // 5. PDF / Document / Report Generation
  if (/\b(pdf|doc|docx|pptx|excel|report|export pdf|jspdf|html2canvas|generate pdf)\b/i.test(text)) {
    return 'document-generation';
  }

  // 6. Frontend / UI Design
  if (/\b(component|css|jsx|tsx|react|ui|tailwind|flexbox|button|layout|styling|design|dark mode|glassmorphism)\b/i.test(text)) {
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
  const skillName = CATEGORY_SKILL_MAP[category] || 'general-rules';
  const isMatched = category !== 'general';

  const suggestionText = isMatched 
    ? `This session looks like ${category} work — consider attaching the ${skillName} skill file.`
    : getSkillRecommendationForCategory('general', turnCount);

  return {
    category,
    skillName,
    suggestionText,
    isMatched
  };
}

/**
 * Low-Latency Per-Session Skill Recommendation Trigger
 * Evaluates session logical turn count based strictly on MAX(developer_turn_number).
 * Triggers after every N=3 logical developer turns (configurable).
 */
export async function evaluateRealtimeSkillSuggestion({
  orgId,
  developerKeyId,
  sessionId,
  turnThreshold = 3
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

    // Trigger evaluation ONLY on multiples of N=3 logical developer turns
    if (turnCount < turnThreshold || turnCount % turnThreshold !== 0) {
      return { suggested: false, reason: 'turn-threshold-not-met', turnCount };
    }

    // 2. Fetch aggregated session text for category classification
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

    // 3. Log recommendation idempotently to skill_suggestions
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
