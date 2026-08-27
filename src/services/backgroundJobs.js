import { processUnscoredLogsBatch } from './llmlinguaProcessor.js';
import { processWasteLedgerBatch } from './wasteLedgerService.js';
import { query } from '../config/db.js';
import { runIntegrationPoll } from './integrationSync.js';

/**
 * Initializes and starts background job runners.
 * Designed to run out of band relative to live proxy requests.
 */
export function startBackgroundJobs() {
  if (process.env.VERCEL || process.env.DISABLE_BACKGROUND_JOBS === 'true') {
    console.log('[Background Jobs] Serverless environment detected (Vercel). Skipping background setTimeout timer loops.');
    return;
  }

  console.log('[Background Jobs] Initializing background task runners...');

  // 1. LLMLingua-2 Compression Batch Job
  async function runLLMLinguaJob() {
    try {
      console.log('[Background Job] Running LLMLingua batch processing...');
      const result = await processUnscoredLogsBatch(20);
      console.log(`[Background Job] LLMLingua batch finished. Processed: ${result.processedCount}, Skipped: ${result.skippedCount}`);
    } catch (err) {
      console.error('[Background Job] LLMLingua job error:', err.message);
    } finally {
      // Schedule next run: default to 5 minutes (300000ms) for dev/testing, configurable in prod
      const interval = parseInt(process.env.LLMLINGUA_JOB_INTERVAL_MS, 10) || 300000;
      setTimeout(runLLMLinguaJob, interval);
    }
  }

  // 2. Waste Ledger Batch Recomputation Job
  async function runWasteLedgerJob() {
    try {
      console.log('[Background Job] Running Waste Ledger batch recomputation...');
      const result = await processWasteLedgerBatch();
      console.log(`[Background Job] Waste Ledger batch finished. Recomputed sessions: ${result.processedSessions}`);
    } catch (err) {
      console.error('[Background Job] Waste Ledger job error:', err.message);
    } finally {
      // Default to 5 minutes (300000ms) in dev/testing, configurable to 1-2h in prod
      const interval = parseInt(process.env.WASTE_LEDGER_JOB_INTERVAL_MS, 10) || 300000;
      setTimeout(runWasteLedgerJob, interval);
    }
  }

  // 3. Integration Sync Job (gated to 'vercel', 'github', 'twilio', 'datadog')
  async function runIntegrationSyncJob() {
    try {
      console.log('[Background Job] Running integrations periodic sync...');
      const integrationsRes = await query(
        `SELECT id, org_id, provider, encrypted_api_key 
         FROM integrations 
         WHERE provider IN ('vercel', 'github', 'twilio', 'datadog')`
      );
      const integrations = integrationsRes.rows;
      console.log(`[Background Job] Found ${integrations.length} infrastructure integrations to sync.`);

      const end = new Date();
      const start = new Date();
      start.setDate(end.getDate() - 30);
      const startDate = start.toISOString().split('T')[0];
      const endDate = end.toISOString().split('T')[0];

      for (const integration of integrations) {
        try {
          console.log(`[Background Job] Syncing integration ${integration.id} (${integration.provider}) for org ${integration.org_id}...`);
          const count = await runIntegrationPoll(integration, startDate, endDate);
          console.log(`[Background Job] Sync complete for integration ${integration.id}. Upserted: ${count} rows.`);
        } catch (err) {
          console.error(`[Background Job] Failed syncing integration ${integration.id}:`, err.message);
        }
      }
    } catch (err) {
      console.error('[Background Job] Integration Sync job error:', err.message);
    } finally {
      // Default to 6 hours (21600000ms), configurable via environment variable
      const interval = parseInt(process.env.INTEGRATION_SYNC_INTERVAL_MS, 10) || 21600000;
      setTimeout(runIntegrationSyncJob, interval);
    }
  }

  // Start the first runs 5 and 15 seconds after server startup
  // setTimeout(runLLMLinguaJob, 5000); // Commented out: LLMLingua-2 background compression job disabled (cost cut)
  // setTimeout(runWasteLedgerJob, 10000); // Commented out: Waste Ledger background recomputation disabled
  setTimeout(runIntegrationSyncJob, 15000);
}
