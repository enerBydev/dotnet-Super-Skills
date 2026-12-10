import test from 'node:test';
import assert from 'node:assert/strict';
import { checkLinks } from '../tools/lib/link-check.mjs';

/** Fake Response: only ok/status matter to the checker. */
const response = (status) => ({ ok: status >= 200 && status < 300, status });

test('link-check: dedupes URLs, preserves order and never throws', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.endsWith('/missing')) return response(404);
    if (url.endsWith('/boom')) throw new Error('ECONNRESET');
    return response(200);
  };
  const results = await checkLinks(['https://x.test/ok', 'https://x.test/missing', 'https://x.test/ok', 'https://x.test/boom'], {
    fetchImpl,
    retries: 0,
  });
  assert.deepEqual(results.map((result) => result.url), ['https://x.test/ok', 'https://x.test/missing', 'https://x.test/boom']);
  assert.deepEqual(results.map((result) => result.ok), [true, false, false]);
  assert.equal(results[1].status, 404);
  assert.match(results[1].error, /404/);
  assert.match(results[2].error, /ECONNRESET/);
  assert.equal(calls.length, 3);
});

test('link-check: a hanging fetch times out instead of blocking', async () => {
  const results = await checkLinks(['https://x.test/slow'], {
    fetchImpl: () => new Promise(() => {}),
    timeoutMs: 20,
    retries: 0,
  });
  assert.equal(results.length, 1);
  assert.equal(results[0].ok, false);
  assert.match(results[0].error, /timeout after 20ms/);
});

test('link-check: retries transport failures but not HTTP statuses', async () => {
  const attempts = new Map();
  const fetchImpl = async (url) => {
    const count = (attempts.get(url) ?? 0) + 1;
    attempts.set(url, count);
    if (url.endsWith('/flaky') && count === 1) throw new Error('temporary');
    if (url.endsWith('/gone')) return response(410);
    return response(200);
  };
  const results = await checkLinks(['https://x.test/flaky', 'https://x.test/gone'], { fetchImpl, retries: 1 });
  assert.deepEqual(results.map((result) => result.ok), [true, false]);
  assert.equal(attempts.get('https://x.test/flaky'), 2);
  assert.equal(attempts.get('https://x.test/gone'), 1);
});

test('link-check: bounded concurrency', async () => {
  let inFlight = 0;
  let peak = 0;
  const fetchImpl = async () => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5));
    inFlight--;
    return response(200);
  };
  const urls = Array.from({ length: 10 }, (_, i) => `https://x.test/${i}`);
  const results = await checkLinks(urls, { fetchImpl, concurrency: 3 });
  assert.equal(results.length, 10);
  assert.ok(peak <= 3, `peak concurrency was ${peak}`);
  assert.ok(peak >= 2, `expected some parallelism, peak was ${peak}`);
});

test('link-check: empty input and missing fetch', async () => {
  assert.deepEqual(await checkLinks([]), []);
  await assert.rejects(() => checkLinks(['https://x.test'], { fetchImpl: null }), /fetch implementation/);
});
