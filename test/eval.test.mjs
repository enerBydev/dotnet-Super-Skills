import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as evaluate from '../tools/commands/eval.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir } from './helpers.mjs';

function sandbox() {
  const root = tempDir('eval-');
  cpSync(join(REPO_ROOT, 'skills'), join(root, 'skills'), { recursive: true });
  cpSync(join(REPO_ROOT, 'evals'), join(root, 'evals'), { recursive: true });
  return root;
}

test('eval: routing proxy and golden QA pass on the real content', async () => {
  const root = sandbox();
  assert.equal(await exitCodeOf(() => evaluate.run(ctx(root))), 0);
  const report = JSON.parse(readFileSync(join(root, 'reports/evals.json'), 'utf8'));
  assert.ok(report.routing.accuracy >= report.routing.minAccuracy);
  assert.ok(report.golden.every((item) => item.ok));
});

test('eval: optional LLM runner mode replaces the lexical proxy', async () => {
  const root = sandbox();
  const runner = `node "${join(REPO_ROOT, 'test/fixtures/fake-eval-runner.mjs')}"`;
  assert.equal(await exitCodeOf(() => evaluate.run(ctx(root, { runner }))), 0);
  const report = JSON.parse(readFileSync(join(root, 'reports/evals.json'), 'utf8'));
  assert.equal(report.routing.mode, 'llm-runner');
  assert.equal(report.routing.accuracy, 1);
});

test('eval: removing a fact from a reference breaks golden QA', async () => {
  const root = sandbox();
  const reference = join(root, 'skills/dotnet-testing/references/xunit.md');
  writeFileSync(reference, readFileSync(reference, 'utf8').replaceAll('ICollectionFixture<T>', 'collection fixture'));
  assert.equal(await exitCodeOf(() => evaluate.run(ctx(root))), 1);
  const report = JSON.parse(readFileSync(join(root, 'reports/evals.json'), 'utf8'));
  assert.ok(report.errors.some((error) => /missing facts/.test(error)));
});
