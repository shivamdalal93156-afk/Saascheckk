// Diagnostics script to test which Bedrock Claude Model IDs are active and enabled in the user's account
import { decrypt } from '../src/config/encrypt.js';

const apiKeyEnv = process.env.AWS_BEDROCK_API_KEY;
const regionEnv = process.env.AWS_BEDROCK_REGION || 'us-east-1';

if (!apiKeyEnv) {
  console.error('❌ Error: AWS_BEDROCK_API_KEY environment variable is not set.');
  process.exit(1);
}

const candidateModels = [
  'anthropic.claude-3-5-sonnet-20241022-v2:0',
  'us.anthropic.claude-3-5-sonnet-20241022-v2:0',
  'anthropic.claude-3-5-sonnet-20240620-v1:0',
  'us.anthropic.claude-3-5-sonnet-20240620-v1:0',
  'anthropic.claude-3-5-haiku-20241022-v1:0',
  'us.anthropic.claude-3-5-haiku-20241022-v1:0',
  'anthropic.claude-3-haiku-20240307-v1:0',
  'us.anthropic.claude-3-haiku-20240307-v1:0',
  'anthropic.claude-haiku-4-5-20251001-v1:0',
  'us.anthropic.claude-haiku-4-5-20251001-v1:0',
  'anthropic.claude-sonnet-4-5-20250929-v1:0',
  'us.anthropic.claude-sonnet-4-5-20250929-v1:0'
];

async function diagnose() {
  console.log('=====================================================================');
  console.log('            AWS BEDROCK CLAUDE MODEL ID DIAGNOSTICS');
  console.log('=====================================================================\n');
  console.log(`Region: ${regionEnv}`);
  console.log(`Key: ${apiKeyEnv.slice(0, 8)}...\n`);

  for (const modelId of candidateModels) {
    const url = `https://bedrock-runtime.${regionEnv}.amazonaws.com/model/${modelId}/invoke`;
    
    // Tiny hello world payload
    const payload = {
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: 10,
      messages: [{ role: 'user', content: 'Hi' }]
    };

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKeyEnv.trim()}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      const status = res.status;
      let info = '';

      if (status === 200) {
        const body = await res.json();
        const text = body.content?.[0]?.text || '';
        info = `✅ ACTIVE (Response: "${text.trim()}")`;
      } else {
        const errText = await res.text();
        let parsedErr = errText;
        try {
          const parsed = JSON.parse(errText);
          parsedErr = parsed.message || parsed.messageCode || errText;
        } catch (_) {}
        info = `❌ FAILED (HTTP ${status}: ${parsedErr})`;
      }

      console.log(`* Model: ${modelId.padEnd(50)} -> ${info}`);
    } catch (err) {
      console.log(`* Model: ${modelId.padEnd(50)} -> 💥 ERROR: ${err.message}`);
    }
  }
}

diagnose();
