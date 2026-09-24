import dotenv from 'dotenv';
import { Resend } from 'resend';

dotenv.config();

async function testResend() {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  console.log('RESEND_API_KEY present:', Boolean(apiKey));
  if (!apiKey) {
    console.log('No Resend API key found.');
    return;
  }

  const resend = new Resend(apiKey);
  const fromEmail = process.env.RESEND_FROM_EMAIL || 'SaaSCheck Alerts <alerts@saascheck.software>';
  console.log('Configured From Email:', fromEmail);

  try {
    const result = await resend.emails.send({
      from: fromEmail,
      to: ['shivamdalal93156@gmail.com'],
      subject: '[Test] SaaSCheck Spend Guard Resend Connectivity Test',
      html: '<p>This is a test of the Resend email connectivity.</p>'
    });
    console.log('Resend Send Result:', JSON.stringify(result, null, 2));
  } catch (err) {
    console.error('Resend Send Error:', err);
  }
}

testResend();
