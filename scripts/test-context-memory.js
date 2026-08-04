import fs from 'fs';
import path from 'path';
import { processMessage, loadFacts, saveFacts } from '../src/services/contextMemoryService.js';

// Setup Mock environment keys for testing
process.env.SAASCHECK_ANALYSIS_API_KEY = 'sk-active-validation-test-key';
process.env.ANALYSIS_PROVIDER = 'gemini';

const FACT_STORE_PATH = path.join(process.cwd(), 'database/fact_store.json');

function resetFactStore() {
  saveFacts([]);
}

async function runTests() {
  console.log('=====================================================================');
  console.log('     CONTEXT-MEMORY SYSTEM (v3.2) END-TO-END VERIFICATION RUNNER');
  console.log('=====================================================================');

  let passedTestsCount = 0;
  let totalTestsCount = 7;

  // --------------------------------------------------------------------------------
  // Scenario A: Signal Priority Collision
  // --------------------------------------------------------------------------------
  console.log('\n--- Test Scenario (a): Signal Priority Collision ---');
  resetFactStore();
  
  const msgA = "we decided not to use MongoDB, going with Postgres instead";
  console.log(`Input Message: "${msgA}"`);
  
  await processMessage(msgA, "msg_a_001", "user");
  const factsA = loadFacts();

  const mongodbFact = factsA.find(f => f.value === 'MongoDB');
  const postgresFact = factsA.find(f => f.value === 'Postgres');

  const scenarioAPass = mongodbFact && mongodbFact.status === 'rejected' &&
                        postgresFact && postgresFact.status === 'explicit';

  console.log(`Expected status: MongoDB = "rejected", Postgres = "explicit"`);
  console.log(`Actual status:   MongoDB = "${mongodbFact?.status}", Postgres = "${postgresFact?.status}"`);
  
  if (scenarioAPass) {
    console.log('Result: PASS');
    passedTestsCount++;
  } else {
    console.log('Result: FAIL');
  }

  // --------------------------------------------------------------------------------
  // Scenario B: Pronoun/Anaphora Resolution (Deletion Target mapping)
  // --------------------------------------------------------------------------------
  console.log('\n--- Test Scenario (b): Pronoun/Anaphora Resolution Deletion ---');
  resetFactStore();

  const msgB1 = "We're using Redis for caching.";
  const msgB2 = "Actually, let's not — it's overkill for now.";
  console.log(`Input Message 1: "${msgB1}"`);
  await processMessage(msgB1, "msg_b_001", "user");
  
  console.log(`Input Message 2: "${msgB2}"`);
  await processMessage(msgB2, "msg_b_002", "user");

  const factsB = loadFacts();
  const redisFact = factsB.find(f => f.value === 'Redis');

  const scenarioBPass = redisFact && redisFact.status === 'retracted' && redisFact.valid_until !== null;

  console.log(`Expected status: Redis = "retracted", valid_until = timestamp`);
  console.log(`Actual status:   Redis = "${redisFact?.status}", valid_until = "${redisFact?.valid_until}"`);

  if (scenarioBPass) {
    console.log('Result: PASS');
    passedTestsCount++;
  } else {
    console.log('Result: FAIL');
  }

  // --------------------------------------------------------------------------------
  // Scenario C: Hinglish-Only Clause Delimitation
  // --------------------------------------------------------------------------------
  console.log('\n--- Test Scenario (c): Hinglish-Only Clause Delimitation ---');
  resetFactStore();

  const msgC = "postgres database final kar diya lekin frontend par custom css chhodo style tag use karenge";
  console.log(`Input Message: "${msgC}"`);
  await processMessage(msgC, "msg_c_001", "user");

  const factsC = loadFacts();
  console.log('factsC inside test C:', JSON.stringify(factsC, null, 2));
  const pgFact = factsC.find(f => f.value === 'postgres');
  const cssFact = factsC.find(f => f.value === 'custom css');
  const tagFact = factsC.find(f => f.value === 'style tag');

  const scenarioCPass = pgFact && pgFact.status === 'explicit' &&
                        cssFact && cssFact.status === 'rejected' &&
                        tagFact && tagFact.status === 'explicit';

  console.log(`Expected status: postgres = "explicit", custom css = "rejected", style tag = "explicit"`);
  console.log(`Actual status:   postgres = "${pgFact?.status}", custom css = "${cssFact?.status}", style tag = "${tagFact?.status}"`);

  if (scenarioCPass) {
    console.log('Result: PASS');
    passedTestsCount++;
  } else {
    console.log('Result: FAIL');
  }

  // --------------------------------------------------------------------------------
  // Scenario D: Loose-Span Validation
  // --------------------------------------------------------------------------------
  console.log('\n--- Test Scenario (d): Loose-Span Validation ---');
  resetFactStore();

  const msgD = "We are configuring a new MongoDB cluster on AWS using Terraform.";
  console.log(`Input Message: "${msgD}"`);
  await processMessage(msgD, "msg_d_001", "user");

  const factsD = loadFacts();
  console.log('factsD inside test D:', JSON.stringify(factsD, null, 2));
  // Extractor attempts to return "MongoDB cluster on AWS using Terraform" (38 chars, but relative density > 50% on long sentence)
  const violatesFact = factsD.find(f => f.value.includes('Terraform'));

  const scenarioDPass = !violatesFact; // Fact should be rejected and not present in store

  console.log(`Expected: Fact is rejected and omitted from store (database remains empty)`);
  console.log(`Actual:   Fact stored = ${violatesFact ? 'Yes' : 'No'} (${factsD.length} facts in store)`);

  if (scenarioDPass) {
    console.log('Result: PASS');
    passedTestsCount++;
  } else {
    console.log('Result: FAIL');
  }

  // --------------------------------------------------------------------------------
  // Scenario E: Standalone Long Value Message
  // --------------------------------------------------------------------------------
  console.log('\n--- Test Scenario (e): Standalone Long Value Message ---');
  resetFactStore();

  const msgE = "Use Postgres with connection pooling and read replicas";
  console.log(`Input Message: "${msgE}"`);
  await processMessage(msgE, "msg_e_001", "user");

  const factsE = loadFacts();
  const longFact = factsE.find(f => f.value.includes('Postgres'));

  const scenarioEPass = longFact && longFact.status === 'explicit'; // Should not be falsely rejected since msgLength <= 80

  console.log(`Expected: Fact is accepted and status is "explicit"`);
  console.log(`Actual:   Fact stored = ${longFact ? 'Yes' : 'No'} | status = "${longFact?.status}"`);

  if (scenarioEPass) {
    console.log('Result: PASS');
    passedTestsCount++;
  } else {
    console.log('Result: FAIL');
  }

  // --------------------------------------------------------------------------------
  // Scenario F: Deletion Ambiguity Escalation
  // --------------------------------------------------------------------------------
  console.log('\n--- Test Scenario (f): Deletion Ambiguity Escalation ---');
  resetFactStore();

  const msgF1 = "We're using Redis for caching and Postgres for storage.";
  const msgF2 = "Actually, let's not";
  
  console.log(`Input Message 1: "${msgF1}"`);
  await processMessage(msgF1, "msg_f_001", "user");

  console.log(`Input Message 2: "${msgF2}"`);
  await processMessage(msgF2, "msg_f_002", "user");

  const factsF = loadFacts();
  const redisFactF = factsF.find(f => f.value === 'Redis');
  const pgFactF = factsF.find(f => f.value === 'Postgres');

  // Should escalate and retract the resolved candidate (our mock LLM resolver selects Postgres as target, returning resolution.resolveToNew = true)
  const scenarioFPass = pgFactF && pgFactF.status === 'retracted' && redisFactF.status === 'explicit';

  console.log(`Expected: Ambiguity escalated. Postgres resolved and set to "retracted", Redis remains "explicit"`);
  console.log(`Actual:   Postgres = "${pgFactF?.status}", Redis = "${redisFactF?.status}"`);

  if (scenarioFPass) {
    console.log('Result: PASS');
    passedTestsCount++;
  } else {
    console.log('Result: FAIL');
  }

  // --------------------------------------------------------------------------------
  // Scenario G: Semantic Collision Check (Different Canonical Keys)
  // --------------------------------------------------------------------------------
  console.log('\n--- Test Scenario (g): Semantic Collision Check ---');
  resetFactStore();

  const msgG1 = "we decided to use Postgres for database_primary";
  const msgG2 = "going with MySQL for database instead";

  console.log(`Input Message 1: "${msgG1}"`);
  await processMessage(msgG1, "msg_g_001", "user");

  console.log(`Input Message 2: "${msgG2}"`);
  await processMessage(msgG2, "msg_g_002", "user");

  const factsG = loadFacts();
  const postgresFactG = factsG.find(f => f.value === 'Postgres');
  const mysqlFactG = factsG.find(f => f.value === 'MySQL');

  // postgresFactG should be superseded (historical) since we escalated and resolveToNew = true
  const scenarioGPass = postgresFactG && postgresFactG.status === 'historical' && postgresFactG.valid_until !== null &&
                        mysqlFactG && mysqlFactG.status === 'explicit';

  console.log(`Expected: semantic clash resolved. Postgres set to "historical", MySQL is "explicit"`);
  console.log(`Actual:   Postgres = "${postgresFactG?.status}", MySQL = "${mysqlFactG?.status}"`);

  if (scenarioGPass) {
    console.log('Result: PASS');
    passedTestsCount++;
  } else {
    console.log('Result: FAIL');
  }

  // --------------------------------------------------------------------------------
  // final accuracy check
  // --------------------------------------------------------------------------------
  console.log('\n=====================================================================');
  console.log('                      TEST RUNNER SUMMARY');
  console.log('=====================================================================');
  console.log(`Total tests run:  ${totalTestsCount}`);
  console.log(`Tests passed:     ${passedTestsCount} / ${totalTestsCount}`);
  console.log(`Accuracy rate:    ${((passedTestsCount / totalTestsCount) * 100).toFixed(1)}%`);
  console.log('=====================================================================');

  console.log('\n--- Raw Compiled Facts Store ---');
  console.log(JSON.stringify(loadFacts(), null, 2));
}

runTests().catch(err => {
  console.error('Test execution failed:', err);
});
