import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as report from '../tools/commands/report.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

function sandbox() {
  const root = tempDir('report-');
  cpSync(join(REPO_ROOT, 'skills'), join(root, 'skills'), { recursive: true });
  cpSync(join(REPO_ROOT, 'shared'), join(root, 'shared'), { recursive: true });
  return root;
}

function writeMetrics(root, { validate = {}, evaluate = {}, trace = {} } = {}) {
  write(root, 'reports/metrics/validate.json', JSON.stringify({ command: 'validate', gauges: { errors: 0, warnings: 0, ...validate } }));
  write(root, 'reports/metrics/eval.json', JSON.stringify({ command: 'eval', gauges: { routing_accuracy: 1, golden_cases: 7, golden_passed: 7, ...evaluate } }));
  write(root, 'reports/metrics/trace.json', JSON.stringify({ command: 'trace', gauges: { unmatched_sources: 0, ...trace } }));
}

function readCheck(root) {
  return JSON.parse(readFileSync(join(root, 'reports/latest/baseline-check.json'), 'utf8'));
}

function writeHistory(root, records) {
  write(root, 'reports/metrics/history.jsonl', records.map((record) => JSON.stringify(record)).join('\n') + '\n');
}

test('report: aggregates validate, evals and audit into health.md', async () => {
  const root = sandbox();
  write(root, 'reports/latest/validate.json', JSON.stringify({ errors: [], warnings: [{ file: 'x', msg: 'w' }] }));
  write(root, 'reports/latest/audit.json', JSON.stringify({ problems: [], missingFromManifest: [], extraInManifest: [] }));
  write(
    root,
    'reports/evals.json',
    JSON.stringify({
      routing: { accuracy: 1, minAccuracy: 0.7 },
      golden: [{ ok: true }, { ok: true }],
    }),
  );

  assert.equal(await exitCodeOf(() => report.run(ctx(root))), 0);
  const health = readFileSync(join(root, 'reports/health.md'), 'utf8');
  assert.match(health, /validate \| PASS/);
  assert.match(health, /100%/);
  assert.match(health, /eval golden QA \| 2\/2/);
  assert.match(health, /audit manifest \| PASS/);
  assert.match(health, /nuget/); // registered source without a dedicated skill yet
});

test('report --check: metrics within the baseline pass', async () => {
  const root = sandbox();
  writeMetrics(root);

  assert.equal(await exitCodeOf(() => report.run(ctx(root, { check: true }))), 0);
  const check = readCheck(root);
  assert.equal(check.check, true);
  assert.equal(check.ok, true);
  assert.deepEqual(check.violations, []);
  assert.equal(check.metrics['eval.golden_failures'].value, 0);
  assert.equal(check.metrics['trace.unmatched_sources'].status, 'ok');
  const health = readFileSync(join(root, 'reports/health.md'), 'utf8');
  assert.match(health, /## Baseline/);
  assert.match(health, /Gate: PASS/);
});

test('report --check: metrics over the baseline fail with one violation each', async () => {
  const root = sandbox();
  writeMetrics(root, {
    validate: { errors: 1, warnings: 2 },
    evaluate: { routing_accuracy: 0.5, golden_cases: 7, golden_passed: 5 },
    trace: { unmatched_sources: 2 },
  });

  assert.equal(await exitCodeOf(() => report.run(ctx(root, { check: true }))), 1);
  const check = readCheck(root);
  assert.equal(check.ok, false);
  const violated = check.violations.filter((item) => item.kind === 'threshold').map((item) => item.metric);
  for (const metric of ['validate.errors', 'validate.warnings', 'eval.routing_accuracy', 'eval.golden_failures', 'trace.unmatched_sources']) {
    assert.ok(violated.includes(metric), `expected a violation for ${metric}`);
  }
  assert.equal(check.metrics['eval.golden_failures'].value, 2);
  const health = readFileSync(join(root, 'reports/health.md'), 'utf8');
  assert.match(health, /Gate: FAIL \(5 violation\(s\)\)/);
});

test('report --check: missing metrics files are violations', async () => {
  const root = sandbox();
  write(root, 'reports/metrics/validate.json', JSON.stringify({ command: 'validate', gauges: { errors: 0, warnings: 0, 'tokens.dotnet.total': 100 } }));

  assert.equal(await exitCodeOf(() => report.run(ctx(root, { check: true }))), 1);
  const check = readCheck(root);
  assert.deepEqual(check.missingFiles, ['reports/metrics/eval.json', 'reports/metrics/trace.json']);
  assert.ok(check.violations.some((item) => item.kind === 'missing-file' && item.metric === 'reports/metrics/eval.json'));
  assert.ok(check.violations.some((item) => item.kind === 'missing-file' && item.metric === 'reports/metrics/trace.json'));
  // Metrics whose file is missing are not reported twice.
  assert.ok(!check.violations.some((item) => item.kind === 'missing-metric' && item.metric === 'eval.routing_accuracy'));
});

test('report: without --check missing metrics do not fail', async () => {
  const root = sandbox();

  assert.equal(await exitCodeOf(() => report.run(ctx(root))), 0);
  const check = readCheck(root);
  assert.equal(check.check, false);
  assert.deepEqual(check.violations, []);
});

test('report: freshness section for normalized source docs', async () => {
  const root = sandbox();
  const today = new Date().toISOString().slice(0, 10);
  write(root, '.cache/normalized/fixture/old.md', `---\nsource_id: fixture\nms_date: "2000-01-01"\n---\n\n# Old\n`);
  write(root, '.cache/normalized/fixture/ancient.md', `---\nsource_id: fixture\nms_date: "1999-01-01"\n---\n\n# Ancient\n`);
  write(root, '.cache/normalized/fixture/fresh.md', `---\nsource_id: fixture\nms_date: "${today}"\n---\n\n# Fresh\n`);
  write(root, '.cache/normalized/fixture/undated.md', `---\nsource_id: fixture\n---\n\n# Undated\n`);

  const run = ctx(root);
  assert.equal(await exitCodeOf(() => report.run(run)), 0);
  const health = readFileSync(join(root, 'reports/health.md'), 'utf8');
  assert.match(health, /## Source freshness/);
  assert.match(health, /Normalized source docs: 4 \(dated: 3, undated: 1, invalid ms_date: 0\)/);
  assert.match(health, /Older than 365 days: 2/);
  // Oldest first: 1999 before 2000.
  assert.ok(health.indexOf('fixture/ancient.md') < health.indexOf('fixture/old.md'));
  assert.equal(run.metrics.snapshot().gauges.stale_sources, 2);
});

test('report: no freshness section without a normalized cache', async () => {
  const root = sandbox();
  assert.equal(await exitCodeOf(() => report.run(ctx(root))), 0);
  assert.doesNotMatch(readFileSync(join(root, 'reports/health.md'), 'utf8'), /## Source freshness/);
});

test('report: trend section compares the last two history values with the baseline', async () => {
  const root = sandbox();
  writeMetrics(root, { evaluate: { routing_accuracy: 0.6 } });
  writeHistory(root, [
    { ts: '2026-12-09T00:00:00.000Z', command: 'validate', runId: 'r1', gauges: { errors: 0, warnings: 2 }, counters: {}, timings: {} },
    { ts: '2026-12-09T00:00:00.000Z', command: 'eval', runId: 'r1', gauges: { routing_accuracy: 0.8, golden_cases: 7, golden_passed: 7 }, counters: {}, timings: {} },
    { ts: '2026-12-10T00:00:00.000Z', command: 'validate', runId: 'r2', gauges: { errors: 1, warnings: 2 }, counters: {}, timings: {} },
    { ts: '2026-12-10T00:00:00.000Z', command: 'eval', runId: 'r2', gauges: { routing_accuracy: 0.6, golden_cases: 7, golden_passed: 6 }, counters: {}, timings: {} },
  ]);

  assert.equal(await exitCodeOf(() => report.run(ctx(root))), 0);
  const health = readFileSync(join(root, 'reports/health.md'), 'utf8');
  assert.match(health, /## Trend/);
  assert.match(health, /4 history record\(s\)/);
  // errors 0 -> 1: up, over the max 0 threshold.
  assert.match(health, /\| `validate\.errors` \| 1 \| 0 \| \+1 \| up \| FAIL \|/);
  // warnings 2 -> 2: flat, over threshold.
  assert.match(health, /\| `validate\.warnings` \| 2 \| 2 \| 0 \| flat \| FAIL \|/);
  // routing 0.8 -> 0.6: down, under the min 0.7 floor.
  assert.match(health, /\| `eval\.routing_accuracy` \| 0\.6 \| 0\.8 \| -0\.2 \| down \| FAIL \|/);
  // golden failures 0 -> 1: up.
  assert.match(health, /\| `eval\.golden_failures` \| 1 \| 0 \| \+1 \| up \| FAIL \|/);
  // No trace history: missing, not a crash.
  assert.match(health, /\| `trace\.unmatched_sources` \| - \| - \| - \| - \| MISSING \|/);
  // The trend does not change the --check verdict.
  assert.equal(readCheck(root).check, false);
});

test('report: trend section is graceful without history', async () => {
  const root = sandbox();
  writeMetrics(root);

  assert.equal(await exitCodeOf(() => report.run(ctx(root, { check: true }))), 0);
  const health = readFileSync(join(root, 'reports/health.md'), 'utf8');
  assert.match(health, /## Trend/);
  assert.match(health, /No metrics history yet/);
  assert.doesNotMatch(health, /\| Metric \| Latest \|/);
  assert.equal(readCheck(root).ok, true);
});

test('report --compact-history: rewrites history only when asked, keeping the trend', async () => {
  const root = sandbox();
  writeMetrics(root);
  const now = Date.parse('2026-12-10T00:00:00Z');
  const record = (runId, gauges) => ({ ts: new Date(now).toISOString(), command: 'validate', runId, gauges, counters: {}, timings: {} });
  writeHistory(root, Array.from({ length: 120 }, (_, i) => record(`run-${i}`, { errors: 0, warnings: 0 })));

  // Without the flag the file is untouched.
  assert.equal(await exitCodeOf(() => report.run(ctx(root, { check: true }))), 0);
  assert.equal(readFileSync(join(root, 'reports/metrics/history.jsonl'), 'utf8').trim().split('\n').length, 120);
  assert.doesNotMatch(readFileSync(join(root, 'reports/health.md'), 'utf8'), /Compacted/);

  const run = ctx(root, { check: true, 'compact-history': true });
  run.now = now;
  assert.equal(await exitCodeOf(() => report.run(run)), 0);
  const lines = readFileSync(join(root, 'reports/metrics/history.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 100);
  assert.equal(JSON.parse(lines.at(-1)).runId, 'run-119');
  assert.match(readFileSync(join(root, 'reports/health.md'), 'utf8'), /Compacted `reports\/metrics\/history\.jsonl`: 120 -> 100 record\(s\)/);
  assert.equal(readCheck(root).ok, true);
});
