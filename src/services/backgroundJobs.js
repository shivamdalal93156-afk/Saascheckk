import { processUnscoredLogsBatch } from './llmlinguaProcessor.js';
import { processWasteLedgerBatch } from './wasteLedgerService.js';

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

  // Start the first runs 5 and 10 seconds after server startup
  setTimeout(runLLMLinguaJob, 5000);
  setTimeout(runWasteLedgerJob, 10000);
}
