import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createLogger } from '../tools/lib/logger.mjs';
import { createMetrics } from '../tools/lib/metrics.mjs';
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

test('logger: records and summary carry parentRunId only when set', () => {
  const dir = tempDir('trace-');
  const previous = process.env.DOTNET_SKILLS_PARENT_RUN_ID;
  try {
    delete process.env.DOTNET_SKILLS_PARENT_RUN_ID;
    const orphan = createLogger('unit', { stream: null, runId: 'run-orphan' });
    orphan.info('step');
    const orphanFile = orphan.flush(dir);
    assert.equal('parentRunId' in readLines(orphanFile)[0], false);
    assert.equal('parentRunId' in orphan.summary(), false);

    process.env.DOTNET_SKILLS_PARENT_RUN_ID = 'parent-from-env';
    const fromEnv = createLogger('unit', { stream: null, runId: 'run-child' });
    fromEnv.info('step');
    const fromEnvFile = fromEnv.flush(dir);
    assert.equal(readLines(fromEnvFile)[0].parentRunId, 'parent-from-env');
    assert.equal(fromEnv.summary().parentRunId, 'parent-from-env');

    const explicit = createLogger('unit', { stream: null, runId: 'run-explicit', parentRunId: 'parent-explicit' });
    explicit.info('step');
    const explicitFile = explicit.flush(dir);
    assert.equal(readLines(explicitFile)[0].parentRunId, 'parent-explicit');
    assert.equal(explicit.summary().parentRunId, 'parent-explicit');
  } finally {
    if (previous === undefined) delete process.env.DOTNET_SKILLS_PARENT_RUN_ID;
    else process.env.DOTNET_SKILLS_PARENT_RUN_ID = previous;
  }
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
