import { query } from '../config/db.js';

/**
 * Dispatches weekly AI digest email to organization owner via Resend.
 * Safely catches sandbox unverified domain restrictions without crashing.
 *
 * @param {string} orgId
 * @param {object} digestRow
 */
export async function sendWeeklyDigestEmail(orgId, digestRow) {
  if (!process.env.RESEND_API_KEY) {
    console.log(`[Weekly Digest Email] RESEND_API_KEY not configured. Email dispatch skipped.`);
    return { sent: false, reason: 'RESEND_API_KEY not set' };
  }

  try {
    // Fetch org details
    const orgRes = await query(
      `SELECT name FROM public.organizations WHERE id = $1`,
      [orgId]
    );

    if (orgRes.rows.length === 0) {
      console.warn(`[Weekly Digest Email] Organization not found: ${orgId}.`);
      return { sent: false, reason: 'Organization not found' };
    }

    const orgName = orgRes.rows[0].name;
    const ownerEmail = process.env.RESEND_TO_EMAIL || 'founder@example.com';
    const claims = digestRow.grounded_claims_json || [];

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; padding: 20px; color: #333;">
        <h2>SaaSCheck Weekly AI Digest: ${orgName}</h2>
        <p><strong>Total Waste Analyzed:</strong> $${Number(digestRow.total_waste_analyzed_usd || 0).toFixed(4)}</p>
        <h3>Schema-Grounded AI Insights (${claims.length} Validated Claims):</h3>
        <ul>
          ${claims.map(c => `
            <li style="margin-bottom: 12px;">
              <strong>[${c.category_enum}]</strong> ${c.claim}
              <br/><small style="color: #666;">Cited Session(s): ${c.evidence_row_ids.join(', ')} (Grounding Ratio: ${(c.grounding_ratio * 100).toFixed(0)}%)</small>
            </li>
          `).join('')}
        </ul>
      </div>
    `;

    const resendRes = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${process.env.RESEND_API_KEY}`
      },
      body: JSON.stringify({
        from: process.env.RESEND_FROM_EMAIL || 'SaaSCheck AI <digest@saascheck.io>',
        to: [ownerEmail],
        subject: `Weekly AI Cost Digest - ${orgName}`,
        html: emailHtml
      })
    });

    if (resendRes.ok) {
      await query(`UPDATE public.weekly_digests SET email_sent = true WHERE id = $1`, [digestRow.id]);
      console.log(`[Weekly Digest Email] Successfully sent digest email to ${ownerEmail}`);
      return { sent: true };
    } else {
      const errText = await resendRes.text();
      console.warn(`[Weekly Digest Email] Resend sandbox restriction / API error for ${ownerEmail}:`, errText);
      return { sent: false, reason: errText };
    }
  } catch (err) {
    console.warn(`[Weekly Digest Email] Resend dispatch exception:`, err.message);
    return { sent: false, reason: err.message };
  }
}
