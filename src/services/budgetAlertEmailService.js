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
      // 1. Atomic claim lock: only 1 concurrent request can successfully update the timestamp
      const claimRes = await query(
        `UPDATE public.user_roles 
         SET last_budget_alert_sent_at = NOW() 
         WHERE user_id = $1 
           AND workspace_id = $2 
           AND (last_budget_alert_sent_at IS NULL OR last_budget_alert_sent_at < NOW() - INTERVAL '24 hours')
         RETURNING budget_limit, enforcement_mode, last_budget_alert_sent_at`,
        [userId, orgId]
      );

      // If 0 rows updated, another concurrent process already acquired the lock or cooldown is active
      if (claimRes.rows.length === 0) {
        return;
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
      // 1. Atomic claim lock: only 1 concurrent request can successfully update the timestamp
      const claimRes = await query(
        `UPDATE public.organizations 
         SET last_budget_alert_sent_at = NOW() 
         WHERE id = $1 
           AND (last_budget_alert_sent_at IS NULL OR last_budget_alert_sent_at < NOW() - INTERVAL '24 hours')
         RETURNING name, owner_id, last_budget_alert_sent_at`,
        [orgId]
      );

      // If 0 rows updated, another concurrent process already acquired the lock or cooldown is active
      if (claimRes.rows.length === 0) {
        return;
      }

      const { name: workspaceName, owner_id: ownerId } = claimRes.rows[0];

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

    } catch (err) {
      console.error('[Org Budget Alert Email Error]:', err.message);
    }
  });
}

/**
 * Dispatches an informational alert email when a task's cumulative spend crosses its applicable cap.
 * Reuses existing Resend infrastructure with per-task atomic de-duplication (alert_sent_at).
 * Informational only: Explicitly notes that no requests were blocked or modified.
 *
 * @param {Object} params
 * @param {string} params.orgId
 * @param {string} [params.developerKeyId]
 * @param {string} params.taskId
 * @param {number} params.currentSpend
 * @param {number} params.applicableCap
 * @param {string} [params.capSource='flat_fallback']
 * @param {string} [params.rootGoal='']
 * @returns {Promise<Object|null>}
 */
export async function triggerTaskSpendAlertAsync({
  orgId,
  developerKeyId,
  taskId,
  currentSpend,
  applicableCap,
  capSource = 'flat_fallback',
  rootGoal = ''
}) {
  if (!orgId || !taskId) return null;

  // Run in next tick so caller is completely unblocked
  return new Promise((resolve) => {
    setImmediate(async () => {
      try {
        // 1. Atomic claim lock: only 1 concurrent request can set alert_sent_at for this task
        const claimRes = await query(
          `UPDATE public.task_spend_ledger
           SET alert_sent_at = NOW()
           WHERE org_id = $1 AND task_id = $2 AND alert_sent_at IS NULL
           RETURNING id, task_id, root_user_signature, alert_sent_at`,
          [orgId, taskId]
        );

        // If 0 rows updated, an alert for this task was ALREADY sent or is currently being sent
        if (claimRes.rows.length === 0) {
          resolve({ dispatched: false, reason: 'already_alerted' });
          return;
        }

        // 2. Fetch workspace details & owner
        const orgRes = await query(
          `SELECT o.name, o.owner_id, u.email as owner_email,
                  COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)) as owner_name
           FROM public.organizations o
           LEFT JOIN auth.users u ON u.id = o.owner_id
           WHERE o.id = $1`,
          [orgId]
        );

        if (orgRes.rows.length === 0) {
          resolve({ dispatched: false, reason: 'org_not_found' });
          return;
        }

        const workspaceName = orgRes.rows[0].name || 'Workspace';
        const ownerEmail = orgRes.rows[0].owner_email;
        const ownerName = orgRes.rows[0].owner_name || 'Administrator';

        // 3. Resolve recipient (developer key user with fallback to org owner)
        let recipientEmail = ownerEmail;
        let recipientName = ownerName;
        let recipientType = 'organization_owner';

        if (developerKeyId) {
          const devKeyRes = await query(
            `SELECT dk.user_id, u.email,
                    COALESCE(u.raw_user_meta_data->>'full_name', u.raw_user_meta_data->>'name', split_part(u.email, '@', 1)) as dev_name
             FROM public.developer_keys dk
             LEFT JOIN auth.users u ON u.id = dk.user_id
             WHERE dk.id = $1`,
            [developerKeyId]
          );

          if (devKeyRes.rows.length > 0 && devKeyRes.rows[0].email) {
            recipientEmail = devKeyRes.rows[0].email;
            recipientName = devKeyRes.rows[0].dev_name || recipientEmail.split('@')[0];
            recipientType = 'developer_key_user';
          }
        }

        const formattedSpend = `$${Number(currentSpend).toFixed(4)}`;
        const formattedCap = `$${Number(applicableCap).toFixed(2)}`;
        const capLabel = capSource === 'derived_from_p95' ? 'P95 Dynamic Task Cap' : 'Default Safety Cap ($25.00)';
        const displayGoal = rootGoal || claimRes.rows[0]?.root_user_signature || 'Agentic Multi-Turn Session';

        // 4. Build HTML Template (Informational Only)
        const emailHtml = `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px 24px; background-color: #0B0F17; color: #E2E8F0; border-radius: 12px; border: 1px solid #1E293B;">
            <div style="margin-bottom: 24px;">
              <span style="font-size: 20px; font-weight: bold; letter-spacing: -0.5px; color: #FFFFFF;">SaaSCheck</span>
              <span style="margin-left: 8px; font-size: 11px; padding: 2px 8px; border-radius: 9999px; background-color: rgba(245, 158, 11, 0.15); color: #FBBF24; border: 1px solid rgba(245, 158, 11, 0.3); font-weight: 600; text-transform: uppercase;">Spend Guard (Shadow Mode)</span>
            </div>

            <div style="background-color: rgba(245, 158, 11, 0.08); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 8px; padding: 18px; margin-bottom: 24px;">
              <h2 style="margin: 0 0 8px 0; font-size: 17px; color: #FBBF24; font-weight: 600;">
                ⚡ Task Spend Cap Exceeded (Informational Only)
              </h2>
              <p style="margin: 0; font-size: 14px; line-height: 1.5; color: #CBD5E1;">
                Hello ${recipientName}, task <strong>${taskId}</strong> in <strong>${workspaceName}</strong> has accumulated <strong>${formattedSpend}</strong>, crossing its ${capLabel} of <strong>${formattedCap}</strong>.
              </p>
            </div>

            <div style="background-color: #131B2A; border-radius: 8px; padding: 20px; margin-bottom: 24px; border: 1px solid #1E293B;">
              <table style="width: 100%; border-collapse: collapse; font-size: 14px;">
                <tr>
                  <td style="padding: 7px 0; color: #94A3B8;">Task Identifier:</td>
                  <td style="padding: 7px 0; text-align: right; font-family: monospace; font-size: 13px; color: #F1F5F9;">${taskId}</td>
                </tr>
                <tr>
                  <td style="padding: 7px 0; color: #94A3B8;">Root Task Goal:</td>
                  <td style="padding: 7px 0; text-align: right; font-size: 13px; color: #CBD5E1; max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;">${displayGoal}</td>
                </tr>
                <tr>
                  <td style="padding: 7px 0; color: #94A3B8;">Applicable Cap:</td>
                  <td style="padding: 7px 0; text-align: right; font-weight: 600; color: #F1F5F9;">${formattedCap} <span style="font-size: 11px; color: #94A3B8;">(${capSource})</span></td>
                </tr>
                <tr>
                  <td style="padding: 7px 0; color: #94A3B8;">Current Task Spend:</td>
                  <td style="padding: 7px 0; text-align: right; font-weight: 700; color: #F59E0B;">${formattedSpend}</td>
                </tr>
                <tr>
                  <td style="padding: 7px 0; color: #94A3B8;">Execution Impact:</td>
                  <td style="padding: 7px 0; text-align: right; font-weight: 600; color: #34D399;">
                    ✓ 0 Requests Blocked (Shadow Mode)
                  </td>
                </tr>
              </table>
            </div>

            <div style="background-color: rgba(59, 130, 246, 0.08); border-left: 3px solid #3B82F6; padding: 12px 16px; margin-bottom: 24px; border-radius: 0 6px 6px 0;">
              <p style="margin: 0; font-size: 13px; line-height: 1.5; color: #93C5FD;">
                <strong>Notice:</strong> This notification is purely informational. In accordance with SaaSCheck's non-disruptive rollout, no API requests were paused, throttled, or rejected.
              </p>
            </div>

            <div style="border-top: 1px solid #1E293B; padding-top: 16px; font-size: 12px; color: #64748B;">
              This is an automated Runaway Spend Guard notification from SaaSCheck. Only one notification is dispatched per task crossing its cap.
            </div>
          </div>
        `;

        // 5. Send via Resend or Mock Fallback
        if (!process.env.RESEND_API_KEY || !process.env.RESEND_API_KEY.trim()) {
          console.log(`[Task Spend Alert Email Mock]: Alert email would be sent to ${recipientEmail} (${recipientType}) for task ${taskId} (Spend: ${formattedSpend} / Cap: ${formattedCap})`);
          resolve({
            dispatched: true,
            mode: 'mock',
            recipientEmail,
            recipientType,
            taskId,
            currentSpend,
            applicableCap
          });
        } else {
          const resend = new Resend(process.env.RESEND_API_KEY.trim());
          const fromEmail = process.env.RESEND_FROM_EMAIL || 'SaaSCheck Alerts <alerts@saascheck.software>';

          const sendResult = await resend.emails.send({
            from: fromEmail,
            to: [recipientEmail],
            subject: `[Informational Alert] Task Spend Cap Exceeded (${taskId}) - ${workspaceName}`,
            html: emailHtml
          });

          const emailId = sendResult?.data?.id || null;
          console.log(`[Task Spend Alert Email]: Successfully dispatched email to ${recipientEmail} (${recipientType}) for task ${taskId} (Email ID: ${emailId})`);
          resolve({
            dispatched: true,
            mode: 'live_resend',
            emailId,
            recipientEmail,
            recipientType,
            taskId,
            currentSpend,
            applicableCap
          });
        }
      } catch (err) {
        console.error('[Task Spend Alert Email Error]:', err.message);
        resolve({ dispatched: false, error: err.message });
      }
    });
  });
}

