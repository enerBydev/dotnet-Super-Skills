import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFreshness, parseDate, summarizeSourceFreshness } from '../tools/lib/freshness.mjs';

test('freshness: strict YYYY-MM-DD parsing', () => {
  assert.equal(parseDate('2026-12-08').toISOString(), '2026-12-08T00:00:00.000Z');
  for (const bad of ['2026-13-01', '2026-02-30', '2026-1-01', '08-12-2026', '2026/12/08', '', null, undefined, 'today', '2026-12-08T10:00:00Z']) {
    assert.equal(parseDate(bad), null, `expected ${bad} to be rejected`);
  }
});

test('freshness: classify ok, warn and error at the boundaries', () => {
  const today = '2026-06-01';
  assert.deepEqual(classifyFreshness('2026-06-01', today), { ageDays: 0, level: 'ok' });
  assert.deepEqual(classifyFreshness('2026-03-03', today), { ageDays: 90, level: 'ok' });
  assert.deepEqual(classifyFreshness('2026-03-02', today), { ageDays: 91, level: 'warn' });
  assert.deepEqual(classifyFreshness('2025-12-03', today), { ageDays: 180, level: 'warn' });
  assert.deepEqual(classifyFreshness('2025-12-02', today), { ageDays: 181, level: 'error' });
  // Future dates are not stale.
  assert.deepEqual(classifyFreshness('2026-12-08', today), { ageDays: -190, level: 'ok' });
});

test('freshness: custom thresholds and Date inputs', () => {
  assert.deepEqual(classifyFreshness('2026-05-01', new Date(2026, 5, 1), { warnAfterDays: 10, errorAfterDays: 20 }), { ageDays: 31, level: 'error' });
  assert.deepEqual(classifyFreshness('2026-05-25', '2026-06-01', { warnAfterDays: 5, errorAfterDays: 10 }), { ageDays: 7, level: 'warn' });
  assert.throws(() => classifyFreshness('nope', '2026-06-01'), /invalid date/);
  assert.throws(() => classifyFreshness('2026-05-01', 'nope'), /invalid date/);
});

test('freshness: summarizes normalized source docs', () => {
  const docs = [
    { path: 'fixture/a.md', msDate: '2024-01-01' },
    { path: 'fixture/b.md', msDate: '2025-12-01' },
    { path: 'fixture/c.md', msDate: '2026-05-01' },
    { path: 'fixture/d.md', msDate: null },
    { path: 'fixture/e.md', msDate: 'not-a-date' },
  ];
  const summary = summarizeSourceFreshness(docs, '2026-06-01', { staleAfterDays: 365, maxListed: 2 });
  assert.equal(summary.total, 5);
  assert.equal(summary.dated, 3);
  assert.equal(summary.undated, 1);
  assert.equal(summary.invalid, 1);
  assert.equal(summary.stale, 1); // a.md (~882 days); b.md is ~182
  assert.deepEqual(summary.oldest.map((doc) => doc.path), ['fixture/a.md', 'fixture/b.md']);
  assert.equal(summary.oldest[0].ageDays, 882);
});
