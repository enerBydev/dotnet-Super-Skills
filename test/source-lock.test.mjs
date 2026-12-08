import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSourceLock, serializeSourceLock } from '../tools/lib/source-lock.mjs';

const T1 = '2026-12-08T10:00:00.000Z';
const T2 = '2026-12-09T10:00:00.000Z';

test('source-lock: timestamp only moves when the commit changes', () => {
  let lock = mergeSourceLock({ sources: {} }, 'docs', { commit: 'abc', branch: 'main', url: 'https://x' }, T1);
  assert.equal(lock.sources.docs.fetchedAt, T1);

  lock = mergeSourceLock(lock, 'docs', { commit: 'abc', branch: 'main', url: 'https://x' }, T2);
  assert.equal(lock.sources.docs.fetchedAt, T1, 'same commit must not churn the lock');

  lock = mergeSourceLock(lock, 'docs', { commit: 'def', branch: 'main', url: 'https://x' }, T2);
  assert.equal(lock.sources.docs.fetchedAt, T2);
  assert.equal(lock.sources.docs.commit, 'def');
});

test('source-lock: serialization is sorted and stable', () => {
  const a = serializeSourceLock({ sources: { b: { commit: '2' }, a: { commit: '1' } } });
  const b = serializeSourceLock({ sources: { a: { commit: '1' }, b: { commit: '2' } } });
  assert.equal(a, b);
  assert.ok(a.indexOf('"a"') < a.indexOf('"b"'));
});
