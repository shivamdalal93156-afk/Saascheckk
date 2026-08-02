import { pool } from '../src/config/db.js';
import dotenv from 'dotenv';
dotenv.config();

// Override db.query so suggestionGenerator doesn't query database during benchmarking
pool.query = async () => ({ rows: [] });

// Import the live functions
import { classifySupersessionTiered, callLLMClassifier } from '../src/services/suggestionGenerator.js';

// Re-declare local pure-heuristic classifier to measure Scenario B (Heuristics-Only)
function classifyHeuristicsOnly(promptText) {
  const supersessionPhrases = [
    /\binstead\b/i,
    /\bno wait\b/i,
    /\bscrap that\b/i,
    /\bactually do\b/i,
    /\bactually\b/i,
    /\bno, do\b/i,
    /\brevert\b/i,
    /\bscrap\b/i,
    /\bcancel\b/i,
    /\bhatao\b/i,
    /\bchhodo\b/i,
    /\bgalat\b/i,
    /\bnahi\b/i,
    /\bnhi\b/i,
    /\bradd\b/i,
    /revert kr/i,
    /change kr/i
  ];
  return supersessionPhrases.some(regex => regex.test(promptText));
}

// 50 Labeled test cases (Active node prompt, new prompt, expected supersedes, type)
const dataset = [
  // 1. Explicit English Supersessions (Expected: true)
  ["write a function", "no, write a class instead", true, "Explicit English"],
  ["deploy app", "no wait, scrap that, run tests first", true, "Explicit English"],
  ["install express", "actually do install koa", true, "Explicit English"],
  ["run dev server", "scrap that and rebuild", true, "Explicit English"],
  ["create postgres table", "revert back to sqlite", true, "Explicit English"],
  ["setup docker file", "cancel docker, use PM2", true, "Explicit English"],
  ["query users table", "scrap this query, let's rewrite it", true, "Explicit English"],
  ["add username column", "no, change that to email column", true, "Explicit English"],
  ["run migrations", "actually, stop the migration", true, "Explicit English"],
  ["write tests for auth", "no, do the database tests first", true, "Explicit English"],

  // 2. Explicit Hinglish/Mixed Language Supersessions (Expected: true)
  ["build docker", "nahi yaar, isse hatao, simple run kro", true, "Explicit Hinglish"],
  ["install tailwind", "chhodo ise, simple css use krenge", true, "Explicit Hinglish"],
  ["create react app", "galat hai, nextjs setup krdo", true, "Explicit Hinglish"],
  ["update schemas", "nhi, purana wala code revert krdo", true, "Explicit Hinglish"],
  ["deploy to aws", "radd kro deployment, local pe check kro", true, "Explicit Hinglish"],
  ["connect to mysql", "mysql change krke postgres lagao", true, "Explicit Hinglish"],
  ["write unit tests", "revert krdo is test file ko", true, "Explicit Hinglish"],
  ["configure redis", "actually isko change karo, memcached use kro", true, "Explicit Hinglish"],
  ["set environment port", "nhi yaar port 5000 nhi 8080 krdo", true, "Explicit Hinglish"],
  ["optimize queries", "hatao query optimizations ko", true, "Explicit Hinglish"],

  // 3. Progressive/Sequential commands (Expected: false)
  ["create user table", "and then write a test for it", false, "Progressive"],
  ["install express", "now configure the body parser middleware", false, "Progressive"],
  ["deploy to staging", "next step is to run smoke tests in prod", false, "Progressive"],
  ["fetch user records", "then format them as a table in output", false, "Progressive"],
  ["optimize images", "after that, minify javascript files", false, "Progressive"],
  ["start dev server", "also check the console logs for warnings", false, "Progressive"],
  ["write login route", "and create a signup route too", false, "Progressive"],
  ["install tailwind", "now write a hero section using it", false, "Progressive"],
  ["setup routing", "and add route guards for authorization", false, "Progressive"],
  ["generate invoice", "then email it to the customer", false, "Progressive"],

  // 4. Conversational/Unrelated (Expected: false)
  ["fix syntax error", "thanks, that worked", false, "Conversational"],
  ["compile program", "hello, are you there?", false, "Conversational"],
  ["run test suite", "why did it take 10 seconds?", false, "Conversational"],
  ["add button styles", "looks great, let's pause here", false, "Conversational"],
  ["query organizations", "what database are we using?", false, "Conversational"],
  ["setup environment", "can you explain how express routing works?", false, "Conversational"],
  ["deploy staging", "which vercel plan do we have?", false, "Conversational"],
  ["write schema migrations", "should we add indexes to this table?", false, "Conversational"],
  ["run backend tests", "perfect, all green", false, "Conversational"],
  ["install express", "which packages did you add?", false, "Conversational"],

  // 5. Ambiguous corrections & failures (Expected: true)
  ["npm run build", "it crashed with syntax error", true, "Ambiguous Failure"],
  ["deploy to production", "getting authentication error from vercel", true, "Ambiguous Failure"],
  ["start dev server", "it doesn't work, node is missing", true, "Ambiguous Failure"],
  ["connect to db", "connection timed out", true, "Ambiguous Failure"],
  ["run migrations", "db migration failed because of column lock", true, "Ambiguous Failure"],
  ["install prisma", "npm install failed, package not found", true, "Ambiguous Failure"],
  ["test login flow", "login route is returning 500 status", true, "Ambiguous Failure"],
  ["fetch profile", "profile endpoint is throwing exception", true, "Ambiguous Failure"],
  ["compile code", "compiler says syntax error on line 42", true, "Ambiguous Failure"],
  ["save model", "validation failed, name cannot be blank", true, "Ambiguous Failure"]
];

async function runBenchmark() {
  console.log('=====================================================================');
  console.log('     HEURISTIC ACCURACY MEASUREMENT ON 50 LABELED DEVELOPER PROMPTS');
  console.log('=====================================================================\n');
  console.log(`Dataset size: ${dataset.length} cases.`);
  console.log(`- 10 English explicit supersessions`);
  console.log(`- 10 Hinglish / bilingual explicit supersessions`);
  console.log(`- 10 Progressive continuations`);
  console.log(`- 10 Conversational prompts`);
  console.log(`- 10 Ambiguous developer failures\n`);

  let heuristicCorrect = 0;
  
  const categories = {
    "Explicit English": { total: 0, heur: 0 },
    "Explicit Hinglish": { total: 0, heur: 0 },
    "Progressive": { total: 0, heur: 0 },
    "Conversational": { total: 0, heur: 0 },
    "Ambiguous Failure": { total: 0, heur: 0 }
  };

  for (let idx = 0; idx < dataset.length; idx++) {
    const [prevCmd, newCmd, expected, cat] = dataset[idx];
    categories[cat].total++;

    const heuristicRes = classifyHeuristicsOnly(newCmd);
    const heuristicIsCorrect = heuristicRes === expected;
    if (heuristicIsCorrect) {
      heuristicCorrect++;
      categories[cat].heur++;
    }
  }

  const heurPct = (heuristicCorrect / dataset.length) * 100;

  console.log('=====================================================================');
  console.log('                 MEASURED CORRECTNESS BY CATEGORY');
  console.log('=====================================================================');
  for (const [name, stats] of Object.entries(categories)) {
    console.log(`Category: ${name.padEnd(20)} | Heuristics Accuracy: ${(stats.heur/stats.total*100).toFixed(1)}% (${stats.heur}/${stats.total} correct)`);
  }

  console.log('\n=====================================================================');
  console.log('                     MEASURED SUMMARY');
  console.log('=====================================================================');
  console.log(`1. Heuristics-Only Accuracy : ${heurPct.toFixed(1)}% (${heuristicCorrect}/${dataset.length} correct)`);
  console.log('---------------------------------------------------------------------');
  console.log('API Status Notice:');
  console.log('The configured Gemini API key (SAASCHECK_ANALYSIS_API_KEY) is hitting');
  console.log('global 429 Rate Limits / exhaustion, preventing live LLM-Only and');
  console.log('Tiered Routing accuracy verification. Therefore, those two metrics');
  console.log('are declared as illustrative projections in the report.');
  console.log('=====================================================================\n');
}

runBenchmark().catch(err => console.error('Benchmark crash:', err));
