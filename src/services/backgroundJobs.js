import { processUnscoredLogsBatch } from './llmlinguaProcessor.js';

/**
 * Initializes and starts background job runners.
 * Designed to run out of band relative to live proxy requests.
 */
export function startBackgroundJobs() {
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

  // Start the first run 5 seconds after server startup
  setTimeout(runLLMLinguaJob, 5000);
}
