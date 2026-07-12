import readline from 'readline';

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const askQuestion = (q) => new Promise((resolve) => rl.question(q, resolve));

async function main() {
  console.log('=== Vercel Billing Charges Sample Fetcher ===\n');

  let token = process.env.VERCEL_TOKEN;
  let teamId = process.env.VERCEL_TEAM_ID;

  if (!token) {
    token = await askQuestion('Enter Vercel Token (Bearer token): ');
  }
  if (!teamId) {
    teamId = await askQuestion('Enter Vercel Team ID: ');
  }

  if (!token.trim() || !teamId.trim()) {
    console.error('Error: Token and Team ID are required.');
    rl.close();
    process.exit(1);
  }

  const now = new Date();
  const toDate = now.toISOString();
  // Query last 7 days for a compact sample
  const fromDate = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const url = `https://api.vercel.com/v1/billing/charges?teamId=${teamId.trim()}&from=${fromDate}&to=${toDate}`;
  console.log(`\nFetching from: ${url}`);

  try {
    const res = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${token.trim()}`
      }
    });

    if (!res.ok) {
      const errText = await res.text();
      console.error(`Error: HTTP ${res.status} ${res.statusText}\n${errText}`);
      rl.close();
      process.exit(1);
    }

    const body = await res.text();
    console.log('\n=== RAW VERCEL JSONL RESPONSE ===');
    console.log(body);
    console.log('=================================');

    const lines = body.split('\n').filter(l => l.trim() !== '');
    if (lines.length > 0) {
      console.log(`Parsed ${lines.length} lines of JSONL successfully.`);
      console.log('First line object structure:');
      try {
        console.log(JSON.stringify(JSON.parse(lines[0]), null, 2));
      } catch (e) {
        console.error('Failed to parse first line as JSON:', e.message);
      }
    } else {
      console.log('Response is empty or contains no records.');
    }

  } catch (err) {
    console.error('Fetch failed:', err.message);
  } finally {
    rl.close();
  }
}

main();
