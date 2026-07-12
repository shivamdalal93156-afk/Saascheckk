import readline from 'readline';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const askQuestion = (q) => new Promise((resolve) => rl.question(q, resolve));

async function main() {
  console.log('=== GitHub Consolidated Billing API Sample Fetcher ===\n');

  let token = process.env.GITHUB_TOKEN;
  let org = process.env.GITHUB_ORG;

  if (!token) {
    token = await askQuestion('Enter GitHub Access Token (PAT): ');
  }
  if (!org) {
    org = await askQuestion('Enter GitHub Organization Name: ');
  }

  if (!token.trim() || !org.trim()) {
    console.error('Error: Token and Org Name are required.');
    rl.close();
    process.exit(1);
  }

  // We will test both the '2026-03-10' and fallback api version headers
  const apiVersions = ['2026-03-10', '2022-11-28'];
  // We will test both potential endpoint formats
  const urls = [
    { name: '/organizations/ format', url: `https://api.github.com/organizations/${org.trim()}/settings/billing/usage` },
    { name: '/orgs/ format', url: `https://api.github.com/orgs/${org.trim()}/settings/billing/usage` }
  ];

  for (const apiVersion of apiVersions) {
    console.log(`\n--- Testing API Version: ${apiVersion} ---`);
    
    const headers = {
      'Authorization': `Bearer ${token.trim()}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': apiVersion,
      'User-Agent': 'SaaSCheck-Agent'
    };

    for (const ep of urls) {
      console.log(`\nFetching ${ep.name} from: ${ep.url}...`);
      try {
        const res = await fetch(ep.url, { headers });
        console.log(`HTTP Status: ${res.status} ${res.statusText}`);
        const bodyText = await res.text();
        
        if (res.ok) {
          console.log('SUCCESS! Raw JSON response summary:');
          try {
            const data = JSON.parse(bodyText);
            console.log('Response Keys:', Object.keys(data));
            if (data.usageItems && data.usageItems.length > 0) {
              console.log(`Found ${data.usageItems.length} usage items.`);
              console.log('First usage item example:');
              console.log(JSON.stringify(data.usageItems[0], null, 2));
            } else if (Array.isArray(data)) {
              console.log('Response is an array. First item:');
              console.log(JSON.stringify(data[0], null, 2));
            } else {
              console.log('Parsed response:');
              console.log(JSON.stringify(data, null, 2));
            }
          } catch (e) {
            console.log('Could not parse response as JSON. Raw output:');
            console.log(bodyText.substring(0, 1000));
          }
        } else {
          console.log(`Error Response Body: ${bodyText}`);
        }
      } catch (err) {
        console.error(`Failed to fetch ${ep.name}:`, err.message);
      }
    }
  }

  rl.close();
}

main();
