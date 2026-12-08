const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Retry an async operation with exponential backoff.
 * `sleep` is injectable so tests stay fast and deterministic.
 */
export async function withRetry(fn, { attempts = 3, baseDelayMs = 500, maxDelayMs = 4000, sleep = defaultSleep, onRetry = () => {} } = {}) {
  if (attempts < 1) throw new Error('attempts must be >= 1');
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      const delayMs = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      onRetry({ attempt, delayMs, error });
      await sleep(delayMs);
    }
  }
  throw lastError;
}
