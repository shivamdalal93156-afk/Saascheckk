import fs from 'fs';
import path from 'path';
import { getEmbedding, cosineSimilarity } from '../src/services/contextMemoryService.js';

// Manually parse and load .env variables
const envPath = path.join(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, 'utf8');
  for (const line of envContent.split('\n')) {
    const parts = line.split('=');
    if (parts.length >= 2) {
      const key = parts[0].trim();
      const val = parts.slice(1).join('=').trim();
      process.env[key] = val;
    }
  }
}

async function runLiveEmbeddingTests() {
  console.log('=====================================================================');
  console.log('            LIVE GEMINI EMBEDDING API VALIDATION TEST');
  console.log('=====================================================================');
  console.log(`API Key loaded: ${process.env.SAASCHECK_ANALYSIS_API_KEY ? 'Yes (starts with ' + process.env.SAASCHECK_ANALYSIS_API_KEY.slice(0, 7) + ')' : 'No'}`);
  console.log(`Provider:       ${process.env.ANALYSIS_PROVIDER}`);

  if (!process.env.SAASCHECK_ANALYSIS_API_KEY) {
    console.error('Error: No API key found in .env');
    process.exit(1);
  }

  // Define test cases using full structured context strings
  const textPostgreSQL = "database - provider: postgresql";
  const textMySQL = "database_primary - provider: postgresql";
  const textPostgresDB = "frontend - styling: style tag";

  console.log('\n--- Fetching Real Embeddings from Gemini API ---');
  
  console.log(`Embedding for: "${textPostgreSQL}"...`);
  const embedPostgreSQL = await getEmbedding(textPostgreSQL);
  console.log(`-> Retrieved vector. Dimension: ${embedPostgreSQL.length} elements. First 5 elements:`, embedPostgreSQL.slice(0, 5));

  console.log(`Embedding for: "${textMySQL}"...`);
  const embedMySQL = await getEmbedding(textMySQL);
  console.log(`-> Retrieved vector. Dimension: ${embedMySQL.length} elements. First 5 elements:`, embedMySQL.slice(0, 5));

  console.log(`Embedding for: "${textPostgresDB}"...`);
  const embedPostgresDB = await getEmbedding(textPostgresDB);
  console.log(`-> Retrieved vector. Dimension: ${embedPostgresDB.length} elements. First 5 elements:`, embedPostgresDB.slice(0, 5));

  console.log('\n--- Calculating Cosine Similarities ---');

  // Compute similarities
  const simDiff = cosineSimilarity(embedPostgreSQL, embedPostgresDB);
  const simSim = cosineSimilarity(embedPostgreSQL, embedMySQL);

  console.log(`Cosine Similarity ("database - provider: postgresql" vs "frontend - styling: style tag"): ${simDiff.toFixed(4)}`);
  console.log(`Cosine Similarity ("database - provider: postgresql" vs "database_primary - provider: postgresql"): ${simSim.toFixed(4)}`);

  console.log('\n=====================================================================');
  if (simSim > simDiff && simSim > 0.8) {
    console.log('SUCCESS: Real Gemini Embedding API is fully functional and semantic checks align.');
  } else {
    console.log('WARNING: Unexpected similarity values, please review.');
  }
  console.log('=====================================================================');
}

runLiveEmbeddingTests().catch(err => {
  console.error('Live embedding test failed:', err);
});
