const TIMEOUT = Symbol('timeout');

/**
 * One HTTP attempt. Resolves to { url, ok, status, error } and never rejects:
 * thrown errors and timeouts become failed results.
 */
async function attemptFetch(url, { fetchImpl, timeoutMs }) {
  const controller = new AbortController();
  let timer = null;
  const abortAfter =
    timeoutMs > 0
      ? new Promise((resolve) => {
          timer = setTimeout(() => {
            controller.abort();
            resolve(TIMEOUT);
          }, timeoutMs);
        })
      : null;
  try {
    const request = Promise.resolve().then(() =>
      fetchImpl(url, { method: 'GET', redirect: 'follow', signal: controller.signal }),
    );
    const outcome = abortAfter ? await Promise.race([request, abortAfter]) : await request;
    if (outcome === TIMEOUT) return { url, ok: false, status: null, error: `timeout after ${timeoutMs}ms` };
    const status = Number(outcome?.status) || 0;
    const ok = typeof outcome?.ok === 'boolean' ? outcome.ok : status >= 200 && status < 300;
    return { url, ok, status: status || null, error: ok ? null : `HTTP ${status}` };
  } catch (error) {
    const timedOut = controller.signal.aborted;
    return { url, ok: false, status: null, error: timedOut ? `timeout after ${timeoutMs}ms` : (error?.message ?? String(error)) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Retry only transport failures (no response); an HTTP status is final. */
async function checkOne(url, options) {
  let result = { url, ok: false, status: null, error: 'not checked' };
  const attempts = Math.max(0, Number(options.retries) || 0) + 1;
  for (let attempt = 0; attempt < attempts; attempt++) {
    result = await attemptFetch(url, options);
    if (result.ok || result.status !== null) break;
  }
  return result;
}

/**
 * Check remote links with bounded concurrency, deduplicating URLs while
 * preserving first-seen order. A single failing URL never rejects the call:
 * it comes back as { url, ok: false, status, error }.
 */
export async function checkLinks(urls, { fetchImpl = globalThis.fetch, timeoutMs = 10000, concurrency = 8, retries = 1 } = {}) {
  const unique = [...new Set((urls ?? []).map(String))];
  if (unique.length === 0) return [];
  if (typeof fetchImpl !== 'function') throw new Error('checkLinks requires a fetch implementation');
  const limit = Math.max(1, Math.min(Math.floor(Number(concurrency)) || 1, unique.length));
  const results = new Array(unique.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < unique.length) {
      const index = cursor++;
      results[index] = await checkOne(unique[index], { fetchImpl, timeoutMs, retries });
    }
  };
  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}
