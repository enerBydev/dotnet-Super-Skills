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
  write(root, 'reports/metrics/validate.json', JSON.stringify({ command: 'validate', gauges: { errors: 0, warnings: 0, 'tokens.dotnet.total': 1000, 'tokens.dotnet-core.total': 2000, ...validate } }));
  write(root, 'reports/metrics/eval.json', JSON.stringify({ command: 'eval', gauges: { routing_accuracy: 1, golden_cases: 7, golden_passed: 7, ...evaluate } }));
  write(root, 'reports/metrics/trace.json', JSON.stringify({ command: 'trace', gauges: { unmatched_sources: 0, ...trace } }));
}

function readCheck(root) {
  return JSON.parse(readFileSync(join(root, 'reports/latest/baseline-check.json'), 'utf8'));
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
  assert.match(health, /blazor/); // registered source without a dedicated skill yet
});

test('report --check: metrics within the baseline pass', async () => {
  const root = sandbox();
  writeMetrics(root);

  assert.equal(await exitCodeOf(() => report.run(ctx(root, { check: true }))), 0);
  const check = readCheck(root);
  assert.equal(check.check, true);
  assert.equal(check.ok, true);
  assert.deepEqual(check.violations, []);
  assert.equal(check.metrics['tokens.total'].value, 3000);
  assert.equal(check.metrics['eval.golden_failures'].value, 0);
  assert.equal(check.metrics['trace.unmatched_sources'].status, 'ok');
  const health = readFileSync(join(root, 'reports/health.md'), 'utf8');
  assert.match(health, /## Baseline/);
  assert.match(health, /Gate: PASS/);
});

test('report --check: metrics over the baseline fail with one violation each', async () => {
  const root = sandbox();
  writeMetrics(root, {
    validate: { errors: 1, warnings: 2, 'tokens.dotnet.total': 12000, 'tokens.dotnet-core.total': 7000 },
    evaluate: { routing_accuracy: 0.5, golden_cases: 7, golden_passed: 5 },
    trace: { unmatched_sources: 2 },
  });

  assert.equal(await exitCodeOf(() => report.run(ctx(root, { check: true }))), 1);
  const check = readCheck(root);
  assert.equal(check.ok, false);
  const violated = check.violations.filter((item) => item.kind === 'threshold').map((item) => item.metric);
  for (const metric of ['validate.errors', 'validate.warnings', 'eval.routing_accuracy', 'eval.golden_failures', 'trace.unmatched_sources', 'tokens.total']) {
    assert.ok(violated.includes(metric), `expected a violation for ${metric}`);
  }
  assert.equal(check.metrics['tokens.total'].value, 19000);
  assert.equal(check.metrics['eval.golden_failures'].value, 2);
  const health = readFileSync(join(root, 'reports/health.md'), 'utf8');
  assert.match(health, /Gate: FAIL \(6 violation\(s\)\)/);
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
