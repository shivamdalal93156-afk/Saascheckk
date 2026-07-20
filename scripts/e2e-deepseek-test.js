import dotenv from 'dotenv';

dotenv.config();

async function runTest() {
  const apiKey = process.env.SAASCHECK_ANALYSIS_API_KEY;
  console.log('=== DeepSeek E2E Live Test ===');
  console.log(`SAASCHECK_ANALYSIS_API_KEY value in .env: "${apiKey}"`);
  
  if (!apiKey || apiKey === 'sk-ds-mock-platform-key') {
    console.log('NOTICE: The key in .env is a mock value, not a real DeepSeek API key.');
  }

  const payload = {
    model: 'deepseek-chat',
    messages: [
      { role: 'system', content: 'You are a helpful assistant.' },
      { role: 'user', content: 'Say "Hello World" in exactly two words.' }
    ],
    max_tokens: 10,
    temperature: 0.1
  };

  console.log('\nSending live HTTP POST request to https://api.deepseek.com/chat/completions...');
  try {
    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify(payload)
    });

    console.log(`\nResponse Status: ${response.status} ${response.statusText}`);
    console.log('Response Headers:');
    response.headers.forEach((val, key) => {
      console.log(`  ${key}: ${val}`);
    });

    const rawBody = await response.text();
    console.log('\nRaw Response Body:');
    console.log(rawBody);

  } catch (error) {
    console.error('\nHTTP Request Failed:', error);
  }
}

runTest();
