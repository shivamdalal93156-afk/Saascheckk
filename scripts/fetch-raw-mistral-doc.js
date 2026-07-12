import fs from 'fs';
import path from 'path';

async function main() {
  const url = 'https://docs.mistral.ai/admin/security-access/admin-api';
  console.log(`Performing native fetch to ${url}...`);

  const headers = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
  };

  try {
    const res = await fetch(url, { headers });
    console.log(`Response status: ${res.status} ${res.statusText}`);
    console.log('Response Headers:', Object.fromEntries(res.headers.entries()));

    const body = await res.text();
    const savePath = 'C:\\Users\\SHIVAM\\.gemini\\antigravity-ide\\brain\\270fcc71-702d-44fd-a15d-fa89f7ed68c8\\raw_mistral_doc.html';
    
    fs.writeFileSync(savePath, body, 'utf8');
    console.log(`Saved raw HTML response to: ${savePath}`);
    console.log(`Total body length: ${body.length} characters`);

    // Let's search for the specific phrases in the raw HTML string
    const targets = [
      'Enterprise-only',
      'Enterprise plans',
      'Preview',
      'backoffice.mistral.ai',
      'The Admin API provides programmatic access',
      'belongs to a user with the Admin role'
    ];

    console.log('\n--- Keyword search results in raw response HTML ---');
    for (const target of targets) {
      const index = body.indexOf(target);
      if (index !== -1) {
        console.log(`\nFound target "${target}" at character index ${index}:`);
        console.log('--- RAW CONTEXT START ---');
        console.log(body.substring(Math.max(0, index - 80), Math.min(body.length, index + 250)));
        console.log('--- RAW CONTEXT END ---');
      } else {
        console.log(`Target "${target}" NOT found in raw HTML.`);
      }
    }

  } catch (err) {
    console.error('Fetch error:', err);
  }
}

main();
