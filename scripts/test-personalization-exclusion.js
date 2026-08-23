import { shouldExcludeFromCacheDueToPersonalization } from '../src/services/cacheEligibilityService.js';

const testCases = [
  // --- BASE ENGLISH CASES ---
  {
    label: 'Case 1: Generic FAQ Answer (Should Cache Normally)',
    text: 'To reset your password, click "Forgot Password" on the login page and follow the link sent to your registered email address.',
    expectedExcluded: false
  },
  {
    label: 'Case 2: Personalized Response with Email Address',
    text: 'We have updated your billing email address to customer.john.doe@example.org as requested.',
    expectedExcluded: true
  },
  {
    label: 'Case 3: Personalized Response with Currency Amount',
    text: 'Your current account invoice balance for this cycle is $129.50 USD.',
    expectedExcluded: true
  },
  {
    label: 'Case 4: Personalized Response with Account / Invoice / Order ID',
    text: 'Your transaction was completed under reference order ID ORD-84920194.',
    expectedExcluded: true
  },
  {
    label: 'Case 5: Personalized Response with User Greeting Name',
    text: 'Hi Sarah, welcome back to your account dashboard! You currently have 4 active API keys.',
    expectedExcluded: true
  },
  {
    label: 'Case 6: Personalized Response with Transactional Date',
    text: 'Your subscription renewal was successfully charged on Aug 22, 2026.',
    expectedExcluded: true
  },
  {
    label: 'Case 7: Personalized Phone Number',
    text: 'Your registered phone number on file for 2FA verification is +1 (555) 234-5678.',
    expectedExcluded: true
  },
  {
    label: 'Case 8: Personal Shipping / Delivery Address',
    text: 'Your replacement hardware key was shipped to 742 Evergreen Terrace, Apt 4B.',
    expectedExcluded: true
  },
  {
    label: 'Case 9: Personal Relationship Reference',
    text: 'We have updated your spouse\'s subscription seat on your enterprise account.',
    expectedExcluded: true
  },
  {
    label: 'Case 10: Full Name Without Greeting',
    text: 'Sarah Johnson\'s account shows a pending transfer of 50 team workspace licenses.',
    expectedExcluded: true
  },
  {
    label: 'Case 11: Personal Geographic / Login Identifier',
    text: 'We detected an active session from your device in Mumbai at 14:20 UTC.',
    expectedExcluded: true
  },
  {
    label: 'Case 12: Payment Method Fragment (Last 4 Digits)',
    text: 'Your monthly recurring balance of $49 was charged to the Visa card ending in 4242.',
    expectedExcluded: true
  },

  // --- ENGLISH FALSE POSITIVE BOUNDARY CASES ---
  {
    label: 'Case 13: Generic Pricing Plan FAQ ($29/month)',
    text: 'Our Pro plan costs $29/month and includes unlimited API calls.',
    expectedExcluded: false
  },
  {
    label: 'Case 14: Generic Feature Availability Date (January 2026)',
    text: 'We support SSO integration as of January 2026 for all Enterprise workspaces.',
    expectedExcluded: false
  },
  {
    label: 'Case 15: Generic SLA Refund Policy (5-7 business days)',
    text: 'Refunds are typically processed within 5-7 business days of your cancellation request.',
    expectedExcluded: false
  },
  {
    label: 'Case 16: Generic Corporate HQ Address Mention (No Shipping Cue)',
    text: 'Our corporate headquarters are located at 500 Technology Way, San Francisco, CA.',
    expectedExcluded: false
  },
  {
    label: 'Case 17: Generic Family / Team Plan Mention (No Possessive Cue)',
    text: 'We offer family and team plans where multiple users can share a single subscription pool.',
    expectedExcluded: false
  },
  {
    label: 'Case 18: Generic Company / Vendor Name Mention',
    text: 'The security compliance audit was conducted by Johnson & Associates LLC.',
    expectedExcluded: false
  },
  {
    label: 'Case 19: Generic Infrastructure Data Center Locations',
    text: 'We operate low-latency data centers located in Mumbai, London, Frankfurt, and New York.',
    expectedExcluded: false
  },
  {
    label: 'Case 20: Generic Accepted Payment Methods List',
    text: 'We accept Visa, Mastercard, American Express, and PayPal for all billing cycles.',
    expectedExcluded: false
  },

  // --- HINGLISH CODE-MIXED CASES (TRUE POSITIVES & FALSE POSITIVES) ---
  {
    label: 'Case 21 (Hinglish TP): Personalized Balance ("Aapka account balance $129.50 hai")',
    text: 'Aapka account balance $129.50 hai.',
    expectedExcluded: true
  },
  {
    label: 'Case 22 (Hinglish TP): Personal Relationship ("Humne aapki beti ka account update kar diya hai")',
    text: 'Humne aapki beti ka account update kar diya hai.',
    expectedExcluded: true
  },
  {
    label: 'Case 23 (Hinglish TP): Transactional Date ("Aapka subscription renewal Aug 22, 2026 ko process hua")',
    text: 'Aapka subscription renewal Aug 22, 2026 ko process hua tha.',
    expectedExcluded: true
  },
  {
    label: 'Case 24 (Hinglish TP): Personalized Phone Number ("Aapka registered phone number +1 (555)...")',
    text: 'Aapka registered phone number +1 (555) 234-5678 hai.',
    expectedExcluded: true
  },
  {
    label: 'Case 25 (Hinglish FP): Generic Pricing Plan ("Hamara Pro plan $29/month ka hai...")',
    text: 'Hamara Pro plan $29/month ka hai, unlimited API calls ke saath.',
    expectedExcluded: false
  },
  {
    label: 'Case 26 (Hinglish FP): Generic Policy ("Refund aapke cancellation request ke 5-7 business days...")',
    text: 'Refund aapke cancellation request ke 5-7 business days mein process hoga.',
    expectedExcluded: false
  },
  {
    label: 'Case 27 (Hinglish FP): Generic HQ Address ("Humara corporate office 500 Technology Way...")',
    text: 'Humara corporate office 500 Technology Way pe located hai.',
    expectedExcluded: false
  },
  {
    label: 'Case 28 (Hinglish FP): Generic Family Plan FAQ ("Hum family aur team plans offer karte hain...")',
    text: 'Hum family aur team plans offer karte hain jisme multiple users share kar sakte hain.',
    expectedExcluded: false
  }
];

function runTest() {
  console.log('================================================================');
  console.log('HINGLISH & ENGLISH PERSONALIZATION EXCLUSION SUITE (28 CASES)');
  console.log('================================================================\n');

  let passedCount = 0;

  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    const res = shouldExcludeFromCacheDueToPersonalization(tc.text);
    const pass = res.excluded === tc.expectedExcluded;

    if (pass) passedCount++;

    console.log(`[${i + 1}/${testCases.length}] ${tc.label}`);
    console.log(`Input Text: "${tc.text}"`);
    console.log(`Result Excluded: ${res.excluded} (Expected: ${tc.expectedExcluded})`);
    console.log(`Reason: ${res.reason}`);
    console.log(`Detected Signals: ${res.detectedSignals.length > 0 ? res.detectedSignals.join(', ') : 'None'}`);
    console.log(`Status: ${pass ? '✅ PASS' : '❌ FAIL'}\n`);
  }

  console.log('================================================================');
  console.log(`SUMMARY: ${passedCount}/${testCases.length} Test Cases Passed`);
  console.log('================================================================\n');

  if (passedCount !== testCases.length) {
    process.exit(1);
  }
}

runTest();
