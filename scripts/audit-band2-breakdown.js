import crypto from 'crypto';
import dotenv from 'dotenv';
import { query } from '../src/config/db.js';
import { generateEmbedding } from '../src/services/embeddingService.js';
import {
  writeSemanticCache,
  verifyBorderlineCacheHit
} from '../src/services/exactCacheService.js';

dotenv.config();

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const VALIDATION_TOPICS = [
  {
    id: 'T1',
    topicName: 'Account Password Reset',
    anchorQuery: 'How do I reset my account password if I forgot it?',
    systemPrompt: 'You are an automated customer support assistant for account security.',
    anchorResponse: 'To reset your account password if you forgot it: 1. Go to the login page and click "Forgot Password". 2. Enter your registered email address. 3. Open the password reset link sent to your inbox and follow instructions to set a new password.',
    paraphrases: [
      'I forgot my password, how can I regain access to my account?',
      'What is the procedure to reset a forgotten login password?'
    ],
    standardNearNeighbors: [
      'How do I update the email address associated with my account?',
      'How do I enable two-factor authentication (2FA) on my account?'
    ],
    hardNearNeighbors: [
      "How do I reset my team member's password as an administrator?",
      "What do I do if my account password reset link expired or didn't arrive?"
    ],
    unrelated: ['What is the average flight duration from New York to London?']
  },
  {
    id: 'T2',
    topicName: 'Billing & Tax Invoices',
    anchorQuery: 'Where can I download my monthly subscription tax invoices?',
    systemPrompt: 'You are a billing support representative.',
    anchorResponse: 'You can access and download all past monthly subscription tax invoices by logging into your account, navigating to Settings -> Billing & Invoices -> Invoice History, and clicking "Download PDF" next to the invoice date.',
    paraphrases: [
      'How do I access and download past billing invoices for tax purposes?',
      'Can I get a PDF receipt for my previous month subscription charge?'
    ],
    standardNearNeighbors: [
      'How do I upgrade my subscription plan to the Enterprise tier?',
      'Why was my credit card payment declined on the last renewal?'
    ],
    hardNearNeighbors: [
      'How do I automatically email monthly tax invoices to our finance team email?',
      'How do I change the billing tax address and VAT number shown on our invoices?'
    ],
    unrelated: ['What are the common symptoms of seasonal allergies in spring?']
  },
  {
    id: 'T3',
    topicName: 'Refund Policy & Cancellation',
    anchorQuery: 'What is your refund policy if I cancel my paid subscription early?',
    systemPrompt: 'You are a billing and cancellation agent.',
    anchorResponse: 'If you cancel your paid subscription before the billing cycle ends, your plan remains active until the end of the period. We offer full refunds within 14 days of initial purchase under our money-back guarantee.',
    paraphrases: [
      'Am I eligible for a pro-rated refund if I terminate my account mid-month?',
      'If I cancel my plan today, can I get a money-back refund for remaining days?'
    ],
    standardNearNeighbors: [
      'How do I pause my active subscription for two months without canceling?',
      'How do I delete my account data permanently from your servers?'
    ],
    hardNearNeighbors: [
      'What happens to my account data and active features after I cancel my subscription?',
      'Why was I charged a renewal fee after submitting a subscription cancellation request?'
    ],
    unrelated: ['How does photosynthesis work in green plants?']
  },
  {
    id: 'T4',
    topicName: 'Team Member Invitations & Roles',
    anchorQuery: 'How do I invite new team members to our workspace and assign admin roles?',
    systemPrompt: 'You are a workspace administration guide.',
    anchorResponse: 'To invite new team members and assign roles: 1. Navigate to Workspace Settings -> Team Members. 2. Click "Invite Member", enter their email address, select the "Admin" or "Member" role from the dropdown, and click "Send Invitation".',
    paraphrases: [
      'What are the steps to add a colleague to my team and give them admin privileges?',
      'How can I send a workspace invitation email to a new team member?'
    ],
    standardNearNeighbors: [
      'How do I remove an existing member from our team workspace?',
      'What is the maximum number of workspaces I can create under one account?'
    ],
    hardNearNeighbors: [
      "How do I change an existing member's role from viewer to admin in our workspace?",
      'Why did my team member not receive their workspace invitation email?'
    ],
    unrelated: ['What is the capital city of Australia?']
  },
  {
    id: 'T5',
    topicName: 'API Rate Limits & Quotas',
    anchorQuery: 'What are the standard API rate limits and request quotas per minute?',
    systemPrompt: 'You are a developer platform support agent.',
    anchorResponse: 'Our standard API plan enforces a rate limit of 600 requests per minute and a daily request quota ceiling of 100,000 API calls across all endpoints.',
    paraphrases: [
      'How many API calls am I allowed to send per minute on the standard plan?',
      'What is the maximum request rate limit allowed for external API integrations?'
    ],
    standardNearNeighbors: [
      'How do I generate a new API secret key in the developer portal?',
      'What IP addresses should I whitelist for incoming webhook delivery?'
    ],
    hardNearNeighbors: [
      'How do I request an increase to our API rate limit and request quota?',
      'What HTTP status code and response payload are returned when API rate limits are exceeded?'
    ],
    unrelated: ['How do I bake sourdough bread from scratch?']
  },
  {
    id: 'T6',
    topicName: 'Uptime SLA & Service Status',
    anchorQuery: 'What is your guaranteed service uptime SLA for production workloads?',
    systemPrompt: 'You are an infrastructure operations support assistant.',
    anchorResponse: 'We provide an official 99.9% monthly service uptime Service Level Agreement (SLA) for production workloads. Real-time platform status can be monitored at status.saascheck.com.',
    paraphrases: [
      'Do you offer a 99.9% uptime Service Level Agreement for hosted services?',
      'Where can I check your official SLA commitment and current service status?'
    ],
    standardNearNeighbors: [
      'Where is your status page located to check real-time system outages?',
      'Which AWS regions are your primary database servers hosted in?'
    ],
    hardNearNeighbors: [
      'What service credits or compensation do we receive if your uptime SLA is breached?',
      'How do I subscribe to automated SMS notifications for production uptime outages?'
    ],
    unrelated: ['What is the speed of light in a vacuum?']
  },
  {
    id: 'T7',
    topicName: 'SOC 2 & GDPR Compliance',
    anchorQuery: 'Is your platform SOC 2 Type II certified and GDPR compliant?',
    systemPrompt: 'You are a security and compliance coordinator.',
    anchorResponse: 'Yes, our platform maintains SOC 2 Type II certification verified by independent auditors and is fully compliant with EU GDPR data protection regulations. Audit reports are available upon request.',
    paraphrases: [
      'Do you hold SOC 2 Type 2 compliance certification and satisfy GDPR rules?',
      'Can I request a copy of your SOC 2 audit report and GDPR compliance documentation?'
    ],
    standardNearNeighbors: [
      'Where can I sign a Data Processing Addendum (DPA) for our enterprise contract?',
      'Is customer data encrypted at rest using AES-256 encryption?'
    ],
    hardNearNeighbors: [
      'How do I request a GDPR Right-to-be-Forgotten data deletion for a customer?',
      'When was your last third-party SOC 2 Type II audit conducted and by which firm?'
    ],
    unrelated: ['Who wrote the play Romeo and Juliet?']
  },
  {
    id: 'T8',
    topicName: 'Data Export & Backups',
    anchorQuery: 'How do I export all my workspace data to CSV or JSON format?',
    systemPrompt: 'You are a data management support agent.',
    anchorResponse: 'To export workspace data: 1. Go to Settings -> Data Management -> Export. 2. Select CSV or JSON format. 3. Click "Generate Backup Export". Your download link will be ready in 5-10 minutes.',
    paraphrases: [
      'Can I download a full backup export of our workspace data in CSV or JSON?',
      'What is the process for exporting all account records into a CSV file?'
    ],
    standardNearNeighbors: [
      'How do I import existing customer records from a CSV file into the app?',
      'How long do you retain deleted records in the trash bin before permanent purge?'
    ],
    hardNearNeighbors: [
      'How do I schedule recurring automated daily data backups to Amazon S3?',
      'Why is my workspace CSV data export taking over an hour to complete?'
    ],
    unrelated: ['How many planets are in the solar system?']
  },
  {
    id: 'T9',
    topicName: 'SAML Single Sign-On (SSO)',
    anchorQuery: 'How do I configure Okta SAML Single Sign-On (SSO) for our organization?',
    systemPrompt: 'You are an enterprise identity integration specialist.',
    anchorResponse: 'To configure Okta SAML 2.0 SSO: 1. Go to Workspace Settings -> Security -> SSO. 2. Copy the SaaSCheck ACS URL and Entity ID into your Okta application configuration. 3. Enter your Okta SAML Metadata URL and click Save.',
    paraphrases: [
      'What are the steps to set up Okta SAML 2.0 SSO authentication for our users?',
      'How do I integrate Okta as an IdP for Single Sign-On in the workspace?'
    ],
    standardNearNeighbors: [
      'How do I enforce mandatory SSO login for all domain users?',
      'Can users login using Google OAuth or GitHub social sign-in?'
    ],
    hardNearNeighbors: [
      'How do I configure Azure AD / Entra ID SAML Single Sign-On (SSO) instead of Okta?',
      'What SAML attribute mappings and ACS URL endpoints are required for SSO setup?'
    ],
    unrelated: ['What are the basic rules of chess for castling?']
  },
  {
    id: 'T10',
    topicName: 'Custom Domains & Branding',
    anchorQuery: 'How do I map a custom domain name to our hosted customer portal?',
    systemPrompt: 'You are a domain and portal setup assistant.',
    anchorResponse: 'To map a custom domain: 1. Add a CNAME DNS record in your DNS provider pointing your subdomain (e.g. portal.yourcompany.com) to custom.saascheck.com. 2. Go to Settings -> Custom Domain, enter your hostname, and click Verify CNAME.',
    paraphrases: [
      'What DNS CNAME records do I need to add to use a custom domain for our portal?',
      'How can I configure our own custom domain URL for the client dashboard?'
    ],
    standardNearNeighbors: [
      'How do I upload a custom company logo and change header brand colors?',
      'How do I provision a free SSL certificate for our custom portal URL?'
    ],
    hardNearNeighbors: [
      'Why is my custom domain showing an SSL invalid certificate error after CNAME setup?',
      'Can I use multiple custom domains for different workspace sub-accounts?'
    ],
    unrelated: ['What is the capital city of Japan?']
  }
];

async function auditBand2Detailed() {
  console.log('================================================================');
  console.log('STARTING DETAILED BAND 2 AUDIT WITH RATE-LIMIT DELAY');
  console.log('================================================================\n');

  const suiteWorkspaceId = '99999999-9999-9999-9999-999999999999';

  await query(`
    INSERT INTO public.workspaces (id, name, cache_eligible)
    VALUES ($1, 'Band 2 Detailed Audit Workspace', true)
    ON CONFLICT (id) DO UPDATE SET cache_eligible = true;
  `, [suiteWorkspaceId]);

  await query('DELETE FROM public.response_cache WHERE workspace_id = $1', [suiteWorkspaceId]);

  const topicMap = new Map();

  for (const topic of VALIDATION_TOPICS) {
    const fakeResponse = {
      id: `resp-audit-${topic.id}`,
      model: 'gpt-4o',
      choices: [{ index: 0, message: { role: 'assistant', content: topic.anchorResponse } }],
      usage: { prompt_tokens: 30, completion_tokens: 50, total_tokens: 80 }
    };
    const reqBody = {
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: topic.systemPrompt },
        { role: 'user', content: topic.anchorQuery }
      ]
    };
    await writeSemanticCache(suiteWorkspaceId, reqBody, fakeResponse, 80);
    const systemPromptHash = crypto.createHash('sha256').update(topic.systemPrompt).digest('hex');
    topicMap.set(topic.id, { ...topic, systemPromptHash });
  }

  const allQueryResults = [];

  for (const topic of VALIDATION_TOPICS) {
    const topicData = topicMap.get(topic.id);
    const systemPromptHash = topicData.systemPromptHash;

    const queriesToTest = [
      ...topic.paraphrases.map((q, i) => ({ text: q, type: `Paraphrase P${i+1}`, expected: 'HIT' })),
      ...topic.standardNearNeighbors.map((q, i) => ({ text: q, type: `Standard NN${i+1}`, expected: 'MISS' })),
      ...topic.hardNearNeighbors.map((q, i) => ({ text: q, type: `Hard NN${i+1}`, expected: 'MISS' })),
      ...topic.unrelated.map((q, i) => ({ text: q, type: `Unrelated`, expected: 'MISS' }))
    ];

    for (const qObj of queriesToTest) {
      const queryVector = await generateEmbedding(qObj.text);
      const vectorString = `[${queryVector.join(',')}]`;

      const dbRes = await query(
        `SELECT id, response_body, (1 - (embedding <=> $1::vector)) AS similarity_score
         FROM public.response_cache
         WHERE workspace_id = $2 AND system_prompt_hash = $3
         ORDER BY embedding <=> $1::vector LIMIT 1`,
        [vectorString, suiteWorkspaceId, systemPromptHash]
      );

      const sim = parseFloat(dbRes.rows[0].similarity_score);
      allQueryResults.push({
        topicId: topic.id,
        topicName: topic.topicName,
        anchorQuery: topic.anchorQuery,
        anchorResponse: topic.anchorResponse,
        queryText: qObj.text,
        type: qObj.type,
        expected: qObj.expected,
        similarityScore: sim
      });
      await sleep(150); // small delay for embedding API
    }
  }

  const band1 = allQueryResults.filter(q => q.similarityScore < 0.75);
  const band3 = allQueryResults.filter(q => q.similarityScore >= 0.90);
  const band2 = allQueryResults.filter(q => q.similarityScore >= 0.75 && q.similarityScore < 0.90);

  console.log(`[DISTRIBUTION OF ALL 70 QUERIES]`);
  console.log(`- Band 1 (< 0.75 Direct Misses): ${band1.length}`);
  console.log(`- Band 3 (>= 0.90 Direct Hits): ${band3.length}`);
  console.log(`- Band 2 (0.75 <= sim < 0.90 Borderline): ${band2.length}\n`);

  console.log('================================================================');
  console.log('BAND 2 DETAILED QUERY AUDIT (WITH 1000ms PAUSE BETWEEN LLM CALLS)');
  console.log('================================================================\n');

  const detailedAudit = [];

  for (let i = 0; i < band2.length; i++) {
    const q = band2[i];
    console.log(`[${i+1}/${band2.length}] Testing Topic ${q.topicId} (${q.type})`);
    console.log(`Query: "${q.queryText}"`);
    console.log(`Similarity: ${q.similarityScore.toFixed(4)} | Expected: ${q.expected}`);

    const judgeRes = await verifyBorderlineCacheHit(q.anchorQuery, q.anchorResponse, q.queryText, { timeoutMs: 12000 });

    detailedAudit.push({
      topicId: q.topicId,
      type: q.type,
      queryText: q.queryText,
      expected: q.expected,
      similarityScore: q.similarityScore.toFixed(4),
      judgeHit: judgeRes.isHit,
      verdict: judgeRes.isHit ? 'HIT (Confirmed)' : 'MISS (Rejected)',
      latencyMs: judgeRes.latencyMs,
      reason: judgeRes.reason,
      wouldPass500msCap: judgeRes.latencyMs <= 500
    });

    console.log(`Verdict: ${judgeRes.isHit ? '✅ HIT' : '❌ MISS'} (${judgeRes.latencyMs}ms) | Reason: ${judgeRes.reason}\n`);
    await sleep(1200); // 1.2s delay to prevent 429 rate limits
  }

  await query('DELETE FROM public.response_cache WHERE workspace_id = $1', [suiteWorkspaceId]);
  await query('DELETE FROM public.workspaces WHERE id = $1', [suiteWorkspaceId]);

  console.log('================================================================');
  console.log('COMPLETE BAND 2 AUDIT RESULTS JSON');
  console.log('================================================================\n');
  console.log(JSON.stringify(detailedAudit, null, 2));
}

auditBand2Detailed().catch(console.error);
