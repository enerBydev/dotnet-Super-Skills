import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { childEnv, pipelineSteps } from '../tools/lib/run-context.mjs';
import { REPO_ROOT } from './helpers.mjs';

function readLines(file) {
  return readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
}

test('run-context: childEnv clones the env and sets the parent run id', () => {
  const base = { PATH: '/bin', DOTNET_SKILLS_RUN_ID: 'parent' };
  const env = childEnv(base, 'parent');
  assert.notEqual(env, base);
  assert.deepEqual(env, { PATH: '/bin', DOTNET_SKILLS_RUN_ID: 'parent', DOTNET_SKILLS_PARENT_RUN_ID: 'parent' });
  assert.deepEqual(base, { PATH: '/bin', DOTNET_SKILLS_RUN_ID: 'parent' }, 'base env must not be mutated');
});

test('run-context: childEnv drops a stale parent run id when there is no parent', () => {
  const base = { PATH: '/bin', DOTNET_SKILLS_PARENT_RUN_ID: 'stale' };
  assert.deepEqual(childEnv(base, null), { PATH: '/bin' });
  assert.deepEqual(base, { PATH: '/bin', DOTNET_SKILLS_PARENT_RUN_ID: 'stale' });
});

test('run-context: pipelineSteps parses --steps and defaults to all steps', () => {
  assert.deepEqual(pipelineSteps({}), ['build', 'validate', 'eval', 'trace', 'adapters', 'audit', 'report']);
  assert.deepEqual(pipelineSteps({ steps: 'validate' }), ['validate']);
  assert.deepEqual(pipelineSteps({ steps: ' build, validate ,,report ' }), ['build', 'validate', 'report']);
});

test('pipeline: writes its own trace and children carry parentRunId', () => {
  const runId = `pipeline-test-${process.pid}-${Date.now()}`;
  const env = childEnv(process.env, null);
  env.DOTNET_SKILLS_RUN_ID = runId;
  const result = spawnSync(process.execPath, [join(REPO_ROOT, 'tools/cli.mjs'), 'pipeline', '--steps', 'validate'], {
    cwd: REPO_ROOT,
    env,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, `pipeline failed:\n${result.stderr}`);

  const traces = join(REPO_ROOT, 'reports', 'traces');
  const pipelineRecords = readLines(join(traces, `${runId}-pipeline.jsonl`));
  for (const record of pipelineRecords) {
    assert.equal(record.runId, runId);
    assert.equal(record.command, 'pipeline');
    assert.equal(record.parentRunId, undefined, 'the pipeline run has no parent of its own');
  }
  const starts = pipelineRecords.filter((record) => record.event === 'step.start');
  const ends = pipelineRecords.filter((record) => record.event === 'step.end');
  assert.deepEqual(starts.map((record) => record.step), ['validate']);
  assert.equal(ends.length, 1);
  assert.equal(ends[0].step, 'validate');
  assert.equal(ends[0].exitCode, 0);
  assert.equal(typeof ends[0].durationMs, 'number');

  const validateFiles = readdirSync(traces).filter((name) => name.endsWith('-validate.jsonl'));
  const childRecords = validateFiles.flatMap((name) => readLines(join(traces, name))).filter((record) => record.parentRunId === runId);
  assert.ok(childRecords.length > 0, 'expected a validate trace linked to the pipeline run');
  assert.ok(childRecords.every((record) => record.command === 'validate'));

  const pipelineMetrics = JSON.parse(readFileSync(join(REPO_ROOT, 'reports', 'metrics', 'pipeline.json'), 'utf8'));
  assert.equal(pipelineMetrics.command, 'pipeline');
  assert.equal(pipelineMetrics.runId, runId);
  assert.equal(pipelineMetrics.timings.validate.count, 1);
  assert.equal(pipelineMetrics.gauges.failed_steps, 0);
});
