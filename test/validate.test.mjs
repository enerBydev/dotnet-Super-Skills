import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as validate from '../tools/commands/validate.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir } from './helpers.mjs';

function sandbox() {
  const root = tempDir('validate-');
  cpSync(join(REPO_ROOT, 'skills'), join(root, 'skills'), { recursive: true });
  cpSync(join(REPO_ROOT, 'shared'), join(root, 'shared'), { recursive: true });
  return root;
}

function findings(root) {
  return JSON.parse(readFileSync(join(root, 'reports/latest/validate.json'), 'utf8'));
}

test('validate: the real skills pass with no errors', async () => {
  const root = sandbox();
  const code = await exitCodeOf(() => validate.run(ctx(root)));
  const result = findings(root);
  assert.equal(code, 0);
  assert.equal(result.errors.length, 0);
  assert.equal(result.checked.skills, 5);
});

test('validate: missing description and broken link fail', async () => {
  const root = sandbox();
  const skill = join(root, 'skills/dotnet-efcore/SKILL.md');
  const text = readFileSync(skill, 'utf8').replace(/description: >[\s\S]*?metadata:/, 'metadata:');
  writeFileSync(skill, `${text}\n[broken](references/nope.md)\n`);
  const code = await exitCodeOf(() => validate.run(ctx(root)));
  const result = findings(root);
  assert.equal(code, 1);
  assert.ok(result.errors.some((item) => /description/.test(item.msg)));
  assert.ok(result.errors.some((item) => /broken local link/.test(item.msg)));
});

test('validate: reference over the token budget fails', async () => {
  const root = sandbox();
  appendFileSync(join(root, 'skills/dotnet-core/references/async-await.md'), `\n${'x'.repeat(25000)}`);
  const code = await exitCodeOf(() => validate.run(ctx(root)));
  assert.equal(code, 1);
  assert.ok(findings(root).errors.some((item) => /token budget exceeded/.test(item.msg)));
});

test('validate: unknown version and router gap fail', async () => {
  const root = sandbox();
  const skill = join(root, 'skills/dotnet-core/SKILL.md');
  writeFileSync(skill, readFileSync(skill, 'utf8').replace('"11.0"', '"99.0"'));
  const router = join(root, 'skills/dotnet/SKILL.md');
  writeFileSync(router, readFileSync(router, 'utf8').replaceAll('dotnet-testing', 'testing-skill'));
  const code = await exitCodeOf(() => validate.run(ctx(root)));
  const result = findings(root);
  assert.equal(code, 1);
  assert.ok(result.errors.some((item) => /unknown .NET version 99.0/.test(item.msg)));
  assert.ok(result.errors.some((item) => /router does not reference skill dotnet-testing/.test(item.msg)));
});
