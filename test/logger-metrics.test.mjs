import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createLogger } from '../tools/lib/logger.mjs';
import { createMetrics, pruneHistory, readMetricsHistory } from '../tools/lib/metrics.mjs';
import { tempDir } from './helpers.mjs';

function readLines(file) {
  return readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
}

test('logger: emits a JSONL trace with runId and command', () => {
  const dir = tempDir('trace-');
  const log = createLogger('unit', { stream: null, runId: 'run-1' });
  log.info('step', { msg: 'hello' });
  const file = log.flush(dir);
  const lines = readLines(file);
  assert.equal(lines[0].runId, 'run-1');
  assert.equal(lines[0].command, 'unit');
  assert.equal(lines[0].event, 'step');
  assert.equal(lines[0].level, 'info');
});

test('logger: reusing a runId for the same command does not append duplicates', () => {
  const dir = tempDir('trace-');
  const first = createLogger('unit', { stream: null, runId: 'run-dup' });
  first.info('step.one');
  first.flush(dir);
  const second = createLogger('unit', { stream: null, runId: 'run-dup' });
  second.info('step.two');
  const file = second.flush(dir);
  const lines = readLines(file);
  assert.equal(lines.length, 1);
  assert.equal(lines[0].event, 'step.two');
});

test('logger: the same runId across commands writes one file per command', () => {
  const dir = tempDir('trace-');
  const validate = createLogger('validate', { stream: null, runId: 'run-shared' });
  validate.info('validate.done');
  const validateFile = validate.flush(dir);
  const evaluate = createLogger('eval', { stream: null, runId: 'run-shared' });
  evaluate.info('eval.done');
  const evaluateFile = evaluate.flush(dir);
  assert.notEqual(validateFile, evaluateFile);
  assert.equal(basename(validateFile), 'run-shared-validate.jsonl');
  assert.equal(basename(evaluateFile), 'run-shared-eval.jsonl');
  const validateLines = readLines(validateFile);
  const evaluateLines = readLines(evaluateFile);
  assert.equal(validateLines[0].command, 'validate');
  assert.equal(evaluateLines[0].command, 'eval');
  assert.equal(validateLines[0].runId, evaluateLines[0].runId);
});

test('logger: generates a runId when none is provided', () => {
  const dir = tempDir('trace-');
  const log = createLogger('unit', { stream: null });
  log.info('step');
  const file = log.flush(dir);
  assert.ok(log.runId.length > 0);
  assert.equal(basename(file), `${log.runId}-unit.jsonl`);
  assert.equal(readLines(file)[0].runId, log.runId);
});

test('metrics: counters, gauges, aggregated timings and save', () => {
  const metrics = createMetrics();
  metrics.inc('a', 2);
  metrics.gauge('g', 3);
  metrics.observe('t', 5);
  metrics.observe('t', 7);
  const saved = metrics.save(join(tempDir('metrics-'), 'unit.json'), { command: 'unit' });
  assert.equal(saved.counters.a, 2);
  assert.equal(saved.gauges.g, 3);
  assert.deepEqual(saved.timings.t, { count: 2, totalMs: 12, maxMs: 7 });
  assert.equal(saved.command, 'unit');
});

test('metrics: two saves append two compact history records and keep the latest JSON', () => {
  const dir = tempDir('metrics-');
  const file = join(dir, 'unit.json');
  const first = createMetrics();
  first.inc('runs');
  first.gauge('skills', 5);
  first.observe('command', 10);
  const firstPayload = first.save(file, { command: 'unit', runId: 'run-1' }, { now: Date.parse('2026-12-01T00:00:00Z') });
  const second = createMetrics();
  second.gauge('skills', 6);
  second.save(file, { command: 'unit', runId: 'run-2' }, { now: Date.parse('2026-12-02T00:00:00Z') });

  const lines = readFileSync(join(dir, 'history.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  const [one, two] = lines.map((line) => JSON.parse(line));
  assert.deepEqual(Object.keys(one).sort(), ['command', 'counters', 'gauges', 'runId', 'timings', 'ts']);
  assert.equal(one.command, 'unit');
  assert.equal(one.runId, 'run-1');
  assert.equal(one.ts, '2026-12-01T00:00:00.000Z');
  assert.equal(one.gauges.skills, 5);
  assert.equal(one.counters.runs, 1);
  assert.deepEqual(one.timings.command, { count: 1, totalMs: 10, maxMs: 10 });
  assert.equal(two.runId, 'run-2');
  assert.equal(two.gauges.skills, 6);
  // reports/metrics/<command>.json stays the latest snapshot.
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).gauges.skills, 6);
  assert.equal(firstPayload.runId, 'run-1');
  assert.deepEqual(readMetricsHistory(dir).map((record) => record.runId), ['run-1', 'run-2']);
});

test('metrics: history retention keeps the newest N records per command', () => {
  const dir = tempDir('metrics-');
  const file = join(dir, 'unit.json');
  const now = Date.parse('2026-12-10T00:00:00Z');
  for (let i = 1; i <= 5; i++) {
    const metrics = createMetrics();
    metrics.gauge('i', i);
    metrics.save(file, { command: i % 2 ? 'validate' : 'eval', runId: `run-${i}` }, { now: now + i * 1000, maxPerCommand: 2 });
  }
  const records = readMetricsHistory(dir);
  assert.equal(records.length, 4);
  assert.deepEqual(records.filter((record) => record.command === 'validate').map((record) => record.gauges.i), [3, 5]);
  assert.deepEqual(records.filter((record) => record.command === 'eval').map((record) => record.gauges.i), [2, 4]);
});

test('metrics: history retention drops records older than the age window', () => {
  const day = 24 * 60 * 60 * 1000;
  const now = Date.parse('2026-12-10T00:00:00Z');
  const record = (runId, daysAgo) => ({ ts: new Date(now - daysAgo * day).toISOString(), command: 'unit', runId, gauges: {}, counters: {}, timings: {} });
  const records = [record('old', 100), record('edge', 90), record('fresh', 10)];
  assert.deepEqual(
    pruneHistory(records, { now, maxAgeDays: 90 }).map((entry) => entry.runId),
    ['edge', 'fresh'],
  );
  // The age window and the per-command cap combine.
  assert.deepEqual(
    pruneHistory(records, { now, maxAgeDays: 90, maxPerCommand: 1 }).map((entry) => entry.runId),
    ['fresh'],
  );
  assert.deepEqual(pruneHistory(records, { now, maxAgeDays: 0 }).map((entry) => entry.runId), []);
});

