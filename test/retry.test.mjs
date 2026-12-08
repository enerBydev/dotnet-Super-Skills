import test from 'node:test';
import assert from 'node:assert/strict';
import { withRetry } from '../tools/lib/retry.mjs';

test('retry: succeeds after transient failures with exponential backoff', async () => {
  const delays = [];
  let calls = 0;
  const result = await withRetry(
    async () => {
      calls++;
      if (calls < 3) throw new Error('boom');
      return 'ok';
    },
    { attempts: 3, baseDelayMs: 100, sleep: async (ms) => delays.push(ms) },
  );
  assert.equal(result, 'ok');
  assert.equal(calls, 3);
  assert.deepEqual(delays, [100, 200]);
});

test('retry: throws the last error after exhausting attempts', async () => {
  await assert.rejects(
    () =>
      withRetry(
        async () => {
          throw new Error('always');
        },
        { attempts: 2, sleep: async () => {} },
      ),
    /always/,
  );
});
