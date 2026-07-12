/**
 * Helper delay function
 * @param {number} ms - Milliseconds to sleep
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Executes a function with exponential backoff retry logic.
 * Retries on HTTP 429 (Rate Limit) and 5xx (Server Error) up to 5 times.
 * Delays: 1s, 2s, 4s, 8s, 16s.
 * 
 * @param {Function} fn - Async function returning a fetch Response or throwing an error with a `status` property
 * @param {number} maxAttempts - Maximum execution attempts (default 5)
 * @param {number} delay - Current retry delay in milliseconds (default 1000)
 */
export async function executeWithRetry(fn, maxAttempts = 5, delay = 1000) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const status = error.status || (error.response && error.response.status);
      
      // Determine if the error is retryable (429 or 5xx)
      const isRetryable = status === 429 || (status >= 500 && status < 600);
      
      if (isRetryable && attempt < maxAttempts) {
        console.warn(`[Retry] Attempt ${attempt} failed with status ${status}. Retrying in ${delay}ms...`);
        await sleep(delay);
        delay *= 2; // Double the delay
      } else {
        // If not retryable or max attempts reached, bubble up the error
        console.error(`[Retry] Permanent failure on attempt ${attempt}. Status: ${status}. Error: ${error.message}`);
        throw error;
      }
    }
  }
}
