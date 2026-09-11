import { query } from '../config/db.js';
import { Resend } from 'resend';

/**
 * Budget Alert Email Service
 * Handles asynchronous notification dispatch via Resend when employee or workspace budget thresholds are breached.
 * Includes a 24-hour debounce cooldown to prevent spamming users during high-throughput workloads.
 */

const COOLDOWN_HOURS = 24;

/**
 * Dispatches an alert email to an employee whose personal budget has been exceeded.
 * Asynchronous, non-blocking, safe failover.
 */
export async function triggerEmployeeBudgetAlertAsync({ orgId, userId, currentSpend, budgetLimit, enforcementMode }) {
  if (!orgId || !userId) return;

  // Run in next tick so caller is completely unblocked
  setImmediate(async () => {
    try {
      // 1. Check if alert was sent in the last 24 hours
      const roleRes = await query(
        `SELECT budget_limit, enforcement_mode, last_budget_alert_sent_at 
         FROM public.user_roles 
         WHERE user_id = $1 AND workspace_id = $2`,
        [userId, orgId]
      );

      if (roleRes.rows.length === 0) return;

      const { last_budget_alert_sent_at } = roleRes.rows[0];
      if (last_budget_alert_sent_at) {
        const lastSent = new Date(last_budget_alert_sent_at).getTime();
        const cooldownMs = COOLDOWN_HOURS * 60 * 60 * 1000;
        if (Date.now() - lastSent < cooldownMs) {
          // Cooldown active, skip dispatch
          return;
        }
      }

      // 2. Fetch employee email and workspace details
      const userRes = await query(
        `SELECT email, raw_user_meta_data FROM auth.users WHERE id = $1`,
        [userId]
      );
      if (userRes.rows.length === 0 || !userRes.rows[0].email) return;

      const userEmail = userRes.rows[0].email;
      const userName = userRes.rows[0].raw_user_meta_data?.full_name || userRes.rows[0].raw_user_meta_data?.name || userEmail.split('@')[0];

      const orgRes = await query(
        `SELECT name FROM public.organizations WHERE id = $1`,
        [orgId]
      );
      const workspaceName = orgRes.rows[0]?.name || 'Workspace';

      const isBlocked = enforcementMode === 'block';
      const formattedSpend = `$${Number(currentSpend).toFixed(2)}`;
      const formattedLimit = `$${Number(budgetLimit).toFixed(2)}`;

      // 3. Build HTML Template
      const emailHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px 24px; background-color: #0B0F17; color: #E2E8F0; border-radius: 12px; border: 1px solid #1E293B;">
          <div style="margin-bottom: 24px;">
            <span style="font-size: 20px; font-weight: bold; letter-spacing: -0.5px; color: #FFFFFF;">SaaSCheck</span>
          </div>

          <div style="background-color: ${isBlocked ? 'rgba(239, 68, 68, 0.1)' : 'rgba(234, 179, 8, 0.1)'}; border: 1px solid ${isBlocked ? '#EF4444' : '#EAB308'}; border-radius: 8px; padding: 16px; margin-bottom: 24px;">
            <h2 style="margin: 0 0 8px 0; font-size: 18px; color: ${isBlocked ? '#F87171' : '#FDE047'}; font-weight: 600;">
              ${isBlocked ? '🛑 AI Budget Limit Reached (Blocked)' : '⚠️ AI Budget Limit Exceeded'}
            </h2>
            <p style="margin: 0; font-size: 14px; line-height: 1.5; color: #CBD5E1;">
              Hello ${userName}, your LLM token usage in <strong>${workspaceName}</strong> has exceeded your allocated budget threshold.
            </p>
          </div>

          <div style="background-color: #131B2A; border-radius: 8px; padding: 20px; margin-bottom: 24px; border: 1px solid #1E293B;">
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
              <tr>
                <td style="padding: 6px 0; color: #94A3B8;">Allocated Budget:</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600; color: #F1F5F9;">${formattedLimit}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #94A3B8;">Current Total Spend:</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600; color: #EF4444;">${formattedSpend}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #94A3B8;">Access Status:</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600; color: ${isBlocked ? '#EF4444' : '#EAB308'};">
                  ${isBlocked ? 'API Calls Blocked' : 'Warning Only (Active)'}
                </td>
              </tr>
            </table>
          </div>

          <p style="font-size: 14px; line-height: 1.6; color: #94A3B8; margin-bottom: 24px;">
            ${isBlocked 
              ? 'Further LLM proxy requests using your developer keys are currently paused to prevent overspending. Please contact your workspace administrator to request a budget increase.' 
              : 'Your workspace administrator has set an advisory threshold. Please monitor your prompt volume and context size to avoid unnecessary waste.'}
          </p>

          <div style="border-top: 1px solid #1E293B; padding-top: 16px; font-size: 12px; color: #64748B;">
            This is an automated notification from SaaSCheck. You will not receive another email alert for this budget limit within the next 24 hours.
          </div>
        </div>
      `;

      // 4. Send via Resend
      if (!process.env.RESEND_API_KEY || !process.env.RESEND_API_KEY.trim()) {
        console.log(`[Budget Alert Email Mock]: Alert email would be sent to ${userEmail} (Spend: ${formattedSpend} / Limit: ${formattedLimit})`);
      } else {
        const resend = new Resend(process.env.RESEND_API_KEY.trim());
        const fromEmail = process.env.RESEND_FROM_EMAIL || 'SaaSCheck Alerts <alerts@saascheck.software>';
        
        await resend.emails.send({
          from: fromEmail,
          to: [userEmail],
          subject: `${isBlocked ? '[Action Required] AI Budget Limit Reached' : '[Alert] AI Budget Exceeded'} - ${workspaceName}`,
          html: emailHtml
        });
        console.log(`[Budget Alert Email]: Successfully dispatched budget exceed email to ${userEmail}`);
      }

      // 5. Update last_budget_alert_sent_at timestamp
      await query(
        `UPDATE public.user_roles 
         SET last_budget_alert_sent_at = NOW() 
         WHERE user_id = $1 AND workspace_id = $2`,
        [userId, orgId]
      );

    } catch (err) {
      console.error('[Employee Budget Alert Email Error]:', err.message);
    }
  });
}

/**
 * Dispatches an alert email to the organization owner when the entire workspace budget is exceeded.
 */
export async function triggerOrgBudgetAlertAsync({ orgId, currentSpend, budgetThreshold, enforcementMode }) {
  if (!orgId) return;

  setImmediate(async () => {
    try {
      // 1. Check cooldown
      const orgRes = await query(
        `SELECT name, owner_id, last_budget_alert_sent_at 
         FROM public.organizations 
         WHERE id = $1`,
        [orgId]
      );

      if (orgRes.rows.length === 0) return;

      const { name: workspaceName, owner_id: ownerId, last_budget_alert_sent_at } = orgRes.rows[0];
      if (last_budget_alert_sent_at) {
        const lastSent = new Date(last_budget_alert_sent_at).getTime();
        const cooldownMs = COOLDOWN_HOURS * 60 * 60 * 1000;
        if (Date.now() - lastSent < cooldownMs) {
          return;
        }
      }

      // 2. Fetch owner email
      const ownerRes = await query(
        `SELECT email, raw_user_meta_data FROM auth.users WHERE id = $1`,
        [ownerId]
      );
      if (ownerRes.rows.length === 0 || !ownerRes.rows[0].email) return;

      const ownerEmail = ownerRes.rows[0].email;
      const ownerName = ownerRes.rows[0].raw_user_meta_data?.full_name || ownerRes.rows[0].raw_user_meta_data?.name || ownerEmail.split('@')[0];

      const isBlocked = enforcementMode === 'block';
      const formattedSpend = `$${Number(currentSpend).toFixed(2)}`;
      const formattedLimit = `$${Number(budgetThreshold).toFixed(2)}`;

      // 3. Build HTML Template
      const emailHtml = `
        <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px 24px; background-color: #0B0F17; color: #E2E8F0; border-radius: 12px; border: 1px solid #1E293B;">
          <div style="margin-bottom: 24px;">
            <span style="font-size: 20px; font-weight: bold; letter-spacing: -0.5px; color: #FFFFFF;">SaaSCheck</span>
          </div>

          <div style="background-color: ${isBlocked ? 'rgba(239, 68, 68, 0.1)' : 'rgba(234, 179, 8, 0.1)'}; border: 1px solid ${isBlocked ? '#EF4444' : '#EAB308'}; border-radius: 8px; padding: 16px; margin-bottom: 24px;">
            <h2 style="margin: 0 0 8px 0; font-size: 18px; color: ${isBlocked ? '#F87171' : '#FDE047'}; font-weight: 600;">
              ${isBlocked ? '🛑 Workspace Budget Reached (All Requests Blocked)' : '⚠️ Workspace Budget Limit Exceeded'}
            </h2>
            <p style="margin: 0; font-size: 14px; line-height: 1.5; color: #CBD5E1;">
              Hello ${ownerName}, the total cumulative LLM spend in <strong>${workspaceName}</strong> has exceeded your workspace budget threshold.
            </p>
          </div>

          <div style="background-color: #131B2A; border-radius: 8px; padding: 20px; margin-bottom: 24px; border: 1px solid #1E293B;">
            <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
              <tr>
                <td style="padding: 6px 0; color: #94A3B8;">Workspace Budget:</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600; color: #F1F5F9;">${formattedLimit}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #94A3B8;">Current Workspace Spend:</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600; color: #EF4444;">${formattedSpend}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #94A3B8;">Enforcement Mode:</td>
                <td style="padding: 6px 0; text-align: right; font-weight: 600; color: ${isBlocked ? '#EF4444' : '#EAB308'};">
                  ${isBlocked ? 'Blocked (429 Returned)' : 'Alert Only'}
                </td>
              </tr>
            </table>
          </div>

          <p style="font-size: 14px; line-height: 1.6; color: #94A3B8; margin-bottom: 24px;">
            You can adjust your budget threshold or enforcement mode in your SaaSCheck Workspace Settings dashboard.
          </p>

          <div style="border-top: 1px solid #1E293B; padding-top: 16px; font-size: 12px; color: #64748B;">
            This is an automated notification from SaaSCheck. Cooldown period: 24 hours.
          </div>
        </div>
      `;

      if (!process.env.RESEND_API_KEY || !process.env.RESEND_API_KEY.trim()) {
        console.log(`[Org Budget Alert Email Mock]: Alert email would be sent to owner ${ownerEmail} (Spend: ${formattedSpend} / Limit: ${formattedLimit})`);
      } else {
        const resend = new Resend(process.env.RESEND_API_KEY.trim());
        const fromEmail = process.env.RESEND_FROM_EMAIL || 'SaaSCheck Alerts <alerts@saascheck.software>';
        
        await resend.emails.send({
          from: fromEmail,
          to: [ownerEmail],
          subject: `${isBlocked ? '[Critical] Workspace AI Budget Reached' : '[Alert] Workspace AI Budget Exceeded'} - ${workspaceName}`,
          html: emailHtml
        });
        console.log(`[Org Budget Alert Email]: Successfully dispatched workspace budget exceed email to ${ownerEmail}`);
      }

      await query(
        `UPDATE public.organizations 
         SET last_budget_alert_sent_at = NOW() 
         WHERE id = $1`,
        [orgId]
      );

    } catch (err) {
      console.error('[Org Budget Alert Email Error]:', err.message);
    }
  });
}
