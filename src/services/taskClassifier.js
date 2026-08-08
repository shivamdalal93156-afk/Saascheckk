/**
 * Task Classifier Module
 * Classifies prompt text into priority-ordered task categories:
 * 1. debugging (highest priority)
 * 2. database
 * 3. api
 * 4. data-analysis
 * 5. document-generation
 * 6. frontend-ui (lowest priority)
 * 7. general (fallback)
 */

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
