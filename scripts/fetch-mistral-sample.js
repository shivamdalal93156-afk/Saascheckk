import readline from 'readline';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const askQuestion = (q) => new Promise((resolve) => rl.question(q, resolve));

async function fetchFromMistral(path, apiKey, params = {}) {
  const url = new URL(`https://console.mistral.ai/api/admin${path}`);
  Object.keys(params).forEach(key => {
    if (params[key] !== undefined && params[key] !== null) {
      url.searchParams.append(key, params[key]);
    }
  });

  const headers = {
    'x-api-key': apiKey,
    'Accept': 'application/json',
    'User-Agent': 'SaaSCheck-Agent'
  };

  try {
    const res = await fetch(url.toString(), { method: 'GET', headers });
    const text = await res.text();
    return {
      status: res.status,
      statusText: res.statusText,
      ok: res.ok,
      body: text
    };
  } catch (err) {
    return {
      ok: false,
      error: err.message
    };
  }
}

async function main() {
  console.log('=== Mistral AI Admin API Research Checker ===\n');

  let adminKey = process.env.MISTRAL_ADMIN_KEY;
  let regularKey = process.env.MISTRAL_REGULAR_KEY;
  let workspaceId = process.env.MISTRAL_WORKSPACE_ID;

  if (!adminKey) {
    adminKey = await askQuestion('Enter Mistral organization_admin Admin API Key: ');
  }
  if (!regularKey) {
    regularKey = await askQuestion('Enter regular (non-admin) Mistral API Key (for rejection test): ');
  }
  if (!workspaceId) {
    workspaceId = await askQuestion('Enter a Mistral Workspace ID (optional): ');
  }

  console.log('\n--- 1. Testing Key Rejection Constraints ---');
  if (regularKey.trim()) {
    console.log('Querying with regular API key (should fail/reject)...');
    const rejCheck = await fetchFromMistral('/workspaces', regularKey.trim());
    console.log(`Regular Key Response: Status ${rejCheck.status} ${rejCheck.statusText}`);
    console.log(`Body (first 200 chars): ${rejCheck.body.substring(0, 200)}`);
  } else {
    console.log('No regular key provided, skipping rejection check.');
  }

  if (adminKey.trim()) {
    console.log('\nQuerying /workspaces with Admin API key (should succeed)...');
    const adminCheck = await fetchFromMistral('/workspaces', adminKey.trim());
    console.log(`Admin Key Response: Status ${adminCheck.status} ${adminCheck.statusText}`);
    
    if (adminCheck.ok) {
      try {
        const workspaceData = JSON.parse(adminCheck.body);
        console.log('Workspaces list response keys:', Object.keys(workspaceData));
        console.log(JSON.stringify(workspaceData, null, 2));
      } catch {
        console.log(adminCheck.body.substring(0, 500));
      }
    } else {
      console.log(`Admin key validation failed: ${adminCheck.body}`);
      rl.close();
      process.exit(1);
    }
  } else {
    console.log('Error: Admin API key is required to test usage endpoints.');
    rl.close();
    process.exit(1);
  }

  // 2. Query Usage Metrics
  console.log('\n--- 2. Querying Usage Metrics ---');
  
  // We'll try some candidate query formats for the usage path
  // E.g., GET /usage, or GET /usage with date parameters (month/year/workspace_id)
  const currentDate = new Date();
  const currentMonth = currentDate.getMonth() + 1; // 1-indexed
  const currentYear = currentDate.getFullYear();

  const usageQueries = [
    { name: 'Base Usage (No query params)', path: '/usage', params: {} },
    { name: 'Usage for current month', path: '/usage', params: { month: currentMonth, year: currentYear } },
    { name: 'Usage for current month + workspace', path: '/usage', params: { month: currentMonth, year: currentYear, workspace_id: workspaceId.trim() || undefined } }
  ];

  for (const q of usageQueries) {
    console.log(`\nQuerying ${q.name} on path: ${q.path} with params:`, q.params);
    const result = await fetchFromMistral(q.path, adminKey.trim(), q.params);
    console.log(`Response Status: ${result.status} ${result.statusText}`);
    
    if (result.ok) {
      console.log('SUCCESS! Raw JSON response:');
      try {
        const payload = JSON.parse(result.body);
        console.log(JSON.stringify(payload, null, 2));
      } catch {
        console.log(result.body.substring(0, 1000));
      }
    } else {
      console.log(`Error Response Body: ${result.body}`);
    }
  }

  rl.close();
}

main();
