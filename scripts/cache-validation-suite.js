import crypto from 'crypto';
import dotenv from 'dotenv';
import { query } from '../src/config/db.js';
import { generateEmbedding } from '../src/services/embeddingService.js';
import {
  writeSemanticCache,
  checkSemanticCache
} from '../src/services/exactCacheService.js';

dotenv.config();

// 10 Realistic Topics with Paraphrases, Standard Near-Neighbors, HARD Near-Neighbors, and Unrelated Questions
const THREE_BAND_VALIDATION_TOPICS = [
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
    unrelated: [
      'What is the average flight duration from New York to London?'
    ]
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
    unrelated: [
      'What are the common symptoms of seasonal allergies in spring?'
    ]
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
    unrelated: [
      'How does photosynthesis work in green plants?'
    ]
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
    unrelated: [
      'What is the capital city of Australia?'
    ]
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
    unrelated: [
      'How do I bake sourdough bread from scratch?'
    ]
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
    unrelated: [
      'What is the speed of light in a vacuum?'
    ]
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
    unrelated: [
      'Who wrote the play Romeo and Juliet?'
    ]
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
    unrelated: [
      'How many planets are in the solar system?'
    ]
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
    unrelated: [
      'What are the basic rules of chess for castling?'
    ]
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
    unrelated: [
      'What is the capital city of Japan?'
    ]
  }
];

async function runThreeBandValidationSuite() {
  console.log('================================================================');
  console.log('THREE-BAND SEMANTIC CACHE VALIDATION SUITE (WITH BORDERLINE LLM JUDGE)');
  console.log('================================================================\n');

  const suiteWorkspaceId = '99999999-9999-9999-9999-999999999999';

  // Seed test workspace
  await query(`
    INSERT INTO public.workspaces (id, name, cache_eligible)
    VALUES ($1, 'Validation Suite Test Workspace', true)
    ON CONFLICT (id) DO UPDATE SET cache_eligible = true;
  `, [suiteWorkspaceId]);

  await query('DELETE FROM public.response_cache WHERE workspace_id = $1', [suiteWorkspaceId]);

  console.log('[STEP 1: Pre-populating 10 Anchor Topics into response_cache]');
  const insertedTopicMap = new Map();

  for (const topic of THREE_BAND_VALIDATION_TOPICS) {
    const fakeResponse = {
      id: `resp-val-${topic.id}`,
      model: 'gpt-4o',
      choices: [
        {
          index: 0,
          message: {
            role: 'assistant',
            content: topic.anchorResponse
          },
          finish_reason: 'stop'
        }
      ],
      usage: { prompt_tokens: 30, completion_tokens: 50, total_tokens: 80 },
      _user_query: topic.anchorQuery
    };

    const reqBody = {
      model: 'gpt-4o',
      messages: [
        { role: 'system', content: topic.systemPrompt },
        { role: 'user', content: topic.anchorQuery }
      ],
      temperature: 0.2
    };

    const inserted = await writeSemanticCache(suiteWorkspaceId, reqBody, fakeResponse, 80);
    const systemPromptHash = crypto.createHash('sha256').update(topic.systemPrompt).digest('hex');

    insertedTopicMap.set(topic.id, {
      ...topic,
      systemPromptHash,
      rowId: inserted?.id
    });
    console.log(`- Seeded ${topic.id} (${topic.topicName})`);
  }
  console.log('Seeding Complete.\n');

  console.log('================================================================');
  console.log('STEP 2: RUNNING ALL QUERIES THROUGH THREE-BAND PRODUCTION PIPELINE');
  console.log('================================================================\n');

  let tp = 0, fn = 0, fp = 0, tn = 0;
  let band1Misses = 0;
  let band2Borderlines = 0;
  let band2ConfirmedHits = 0;
  let band2RejectedMisses = 0;
  let band3DirectHits = 0;

  const judgeLatencies = [];
  const falsePositiveDetails = [];
  const truePositiveDetails = [];

  for (const topic of THREE_BAND_VALIDATION_TOPICS) {
    const topicData = insertedTopicMap.get(topic.id);
    const systemPromptHash = topicData.systemPromptHash;

    console.log(`[Evaluating ${topic.id}: ${topic.topicName}]`);

    // 1. True Paraphrases (Expected: HIT)
    for (let i = 0; i < topic.paraphrases.length; i++) {
      const qText = topic.paraphrases[i];
      const res = await checkSemanticCache(suiteWorkspaceId, systemPromptHash, qText);

      if (res !== null) {
        tp++;
        if (res.isBorderline) {
          band2Borderlines++;
          band2ConfirmedHits++;
          judgeLatencies.push(res.judgeLatencyMs);
        } else {
          band3DirectHits++;
        }
        truePositiveDetails.push({
          topicId: topic.id,
          query: qText,
          score: res.similarityScore,
          isBorderline: res.isBorderline,
          latencyMs: res.judgeLatencyMs || 0
        });
        console.log(`  ✅ [Paraphrase P${i+1} HIT] "${qText}" (Sim: ${res.similarityScore.toFixed(4)}, Borderline: ${res.isBorderline}, Judge Latency: ${res.judgeLatencyMs || 0}ms)`);
      } else {
        fn++;
        console.log(`  ❌ [Paraphrase P${i+1} MISS] "${qText}"`);
      }
    }

    // 2. Standard Near-Neighbors (Expected: MISS)
    for (let i = 0; i < topic.standardNearNeighbors.length; i++) {
      const qText = topic.standardNearNeighbors[i];
      const res = await checkSemanticCache(suiteWorkspaceId, systemPromptHash, qText);

      if (res !== null) {
        fp++;
        if (res.isBorderline) {
          band2Borderlines++;
          band2ConfirmedHits++;
          judgeLatencies.push(res.judgeLatencyMs);
        } else {
          band3DirectHits++;
        }
        falsePositiveDetails.push({
          topicId: topic.id,
          query: qText,
          score: res.similarityScore,
          isHard: false
        });
        console.log(`  🚨 [Standard Near-Neighbor FP] "${qText}" (Sim: ${res.similarityScore.toFixed(4)})`);
      } else {
        tn++;
        console.log(`  ✅ [Standard Near-Neighbor MISS] "${qText}"`);
      }
    }

    // 3. HARD Near-Neighbors (Expected: MISS — Previously triggered FPs at 0.75-0.81!)
    for (let i = 0; i < topic.hardNearNeighbors.length; i++) {
      const qText = topic.hardNearNeighbors[i];
      const res = await checkSemanticCache(suiteWorkspaceId, systemPromptHash, qText);

      if (res !== null) {
        fp++;
        if (res.isBorderline) {
          band2Borderlines++;
          band2ConfirmedHits++;
          judgeLatencies.push(res.judgeLatencyMs);
        } else {
          band3DirectHits++;
        }
        falsePositiveDetails.push({
          topicId: topic.id,
          query: qText,
          score: res.similarityScore,
          isHard: true
        });
        console.log(`  🚨 [HARD Near-Neighbor FP] "${qText}" (Sim: ${res.similarityScore.toFixed(4)})`);
      } else {
        tn++;
        console.log(`  ✅ [HARD Near-Neighbor CORRECT MISS] "${qText}"`);
      }
    }

    // 4. Unrelated Query (Expected: MISS)
    for (let i = 0; i < topic.unrelated.length; i++) {
      const qText = topic.unrelated[i];
      const res = await checkSemanticCache(suiteWorkspaceId, systemPromptHash, qText);
      if (res === null) tn++;
      else fp++;
    }

    console.log('');
  }

  // CALCULATE AGGREGATE METRICS
  const tpr = (tp / 20) * 100;
  const fpr = (fp / 40) * 100;

  const avgLatency = judgeLatencies.length > 0 ? (judgeLatencies.reduce((a, b) => a + b, 0) / judgeLatencies.length) : 0;
  const minLatency = judgeLatencies.length > 0 ? Math.min(...judgeLatencies) : 0;
  const maxLatency = judgeLatencies.length > 0 ? Math.max(...judgeLatencies) : 0;

  console.log('================================================================');
  console.log('END-TO-END THREE-BAND PIPELINE ACCURACY RESULTS');
  console.log('================================================================\n');

  console.log(`| Total Queries Evaluated | True Positives (TP/20) | False Positives (FP/40) | True Negatives (TN/50) | Recall (TPR) | Error Rate (FPR) |`);
  console.log(`|-------------------------|------------------------|-------------------------|------------------------|--------------|------------------|`);
  console.log(`| 70 Total Queries        | ${tp}/20                | ${fp}/40                 | ${tn}/50               | ${tpr.toFixed(1)}%       | ${fpr.toFixed(1)}%            |`);

  console.log('\n================================================================');
  console.log('BAND DISTRIBUTION & MEASURED SIDE-CAR LLM JUDGE LATENCY');
  console.log('================================================================\n');

  console.log(`- Band 1 (< 0.75 Direct Misses): Direct reject (0 LLM calls)`);
  console.log(`- Band 3 (>= 0.90 Direct Hits): ${band3DirectHits} Direct hits (0 LLM calls)`);
  console.log(`- Band 2 (0.75 - 0.90 Borderline Judge Calls): ${judgeLatencies.length} LLM Judge Calls Executed`);
  console.log(`    - Average LLM Judge Latency: ${avgLatency.toFixed(1)} ms`);
  console.log(`    - Min LLM Judge Latency:     ${minLatency} ms`);
  console.log(`    - Max LLM Judge Latency:     ${maxLatency} ms`);

  if (falsePositiveDetails.length === 0) {
    console.log('\n✅ PERFECT PRECISION: 0 FALSE POSITIVES DETECTED ACROSS ALL HARD NEAR-NEIGHBORS!');
  } else {
    console.log(`\n🚨 FALSE POSITIVE INCIDENTS (${falsePositiveDetails.length}):`);
    falsePositiveDetails.forEach((fp, i) => {
      console.log(`  [FP #${i+1}] Topic ${fp.topicId}: "${fp.query}" (Score: ${fp.score.toFixed(4)})`);
    });
  }

  // CLEANUP TEST DATA
  await query('DELETE FROM public.response_cache WHERE workspace_id = $1', [suiteWorkspaceId]);
  await query('DELETE FROM public.workspaces WHERE id = $1', [suiteWorkspaceId]);
  console.log('\nCleaned up validation suite test rows from database.');

  console.log('\n================================================================');
  console.log('THREE-BAND VALIDATION SUITE COMPLETE');
  console.log('================================================================');
}

runThreeBandValidationSuite().catch(err => {
  console.error('Fatal Three-Band Validation Suite Error:', err);
  process.exit(1);
});
