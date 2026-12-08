import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createLogger } from '../tools/lib/logger.mjs';
import { createMetrics } from '../tools/lib/metrics.mjs';
import { tempDir } from './helpers.mjs';

test('logger: emits a JSONL trace with runId and command', () => {
  const dir = tempDir('trace-');
  const log = createLogger('unit', { stream: null, runId: 'run-1' });
  log.info('step', { msg: 'hello' });
  const file = log.flush(dir);
  const lines = readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  assert.equal(lines[0].runId, 'run-1');
  assert.equal(lines[0].command, 'unit');
  assert.equal(lines[0].event, 'step');
  assert.equal(lines[0].level, 'info');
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
