import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as validate from '../tools/commands/validate.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir } from './helpers.mjs';

/** Fixed clock so freshness never depends on the machine date (content is verified 2026-12-08). */
const TODAY = '2026-12-15';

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
  const code = await exitCodeOf(() => validate.run(ctx(root, { today: TODAY })));
  const result = findings(root);
  assert.equal(code, 0);
  assert.equal(result.errors.length, 0);
  assert.equal(result.warnings.length, 0);
  const expectedSkills = readdirSync(join(REPO_ROOT, 'skills'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(REPO_ROOT, 'skills', entry.name, 'SKILL.md'))).length;
  assert.equal(result.checked.skills, expectedSkills);
});

test('validate: missing description and broken link fail', async () => {
  const root = sandbox();
  const skill = join(root, 'skills/dotnet-efcore/SKILL.md');
  const text = readFileSync(skill, 'utf8').replace(/description: >[\s\S]*?metadata:/, 'metadata:');
  writeFileSync(skill, `${text}\n[broken](references/nope.md)\n`);
  const code = await exitCodeOf(() => validate.run(ctx(root, { today: TODAY })));
  const result = findings(root);
  assert.equal(code, 1);
  assert.ok(result.errors.some((item) => /description/.test(item.msg)));
  assert.ok(result.errors.some((item) => /broken local link/.test(item.msg)));
});

test('validate: reference over the token budget fails', async () => {
  const root = sandbox();
  appendFileSync(join(root, 'skills/dotnet-core/references/async-await.md'), `\n${'x'.repeat(25000)}`);
  const code = await exitCodeOf(() => validate.run(ctx(root, { today: TODAY })));
  assert.equal(code, 1);
  assert.ok(findings(root).errors.some((item) => /token budget exceeded/.test(item.msg)));
});

test('validate: EOL versions yield exactly one aggregated warning', async () => {
  const root = sandbox();
  for (const name of ['dotnet-core', 'dotnet-efcore']) {
    const skill = join(root, `skills/${name}/SKILL.md`);
    writeFileSync(skill, readFileSync(skill, 'utf8').replace('    - "10.0"', '    - "8.0"\n    - "10.0"'));
  }
  const code = await exitCodeOf(() => validate.run(ctx(root, { today: TODAY })));
  const result = findings(root);
  assert.equal(code, 0);
  assert.equal(result.errors.length, 0);
  const eolWarnings = result.warnings.filter((item) => /EOL/.test(item.msg));
  assert.equal(eolWarnings.length, 1);
  assert.match(eolWarnings[0].msg, /dotnet-core \(8\.0\)/);
  assert.match(eolWarnings[0].msg, /dotnet-efcore \(8\.0\)/);
});

test('validate: unknown version and router gap fail', async () => {
  const root = sandbox();
  const skill = join(root, 'skills/dotnet-core/SKILL.md');
  writeFileSync(skill, readFileSync(skill, 'utf8').replace('"11.0"', '"99.0"'));
  const router = join(root, 'skills/dotnet/SKILL.md');
  writeFileSync(router, readFileSync(router, 'utf8').replaceAll('dotnet-testing', 'testing-skill'));
  const code = await exitCodeOf(() => validate.run(ctx(root, { today: TODAY })));
  const result = findings(root);
  assert.equal(code, 1);
  assert.ok(result.errors.some((item) => /unknown .NET version 99.0/.test(item.msg)));
  assert.ok(result.errors.some((item) => /router does not reference skill dotnet-testing/.test(item.msg)));
});

function setLastVerified(root, rel, date) {
  const file = join(root, rel);
  writeFileSync(file, readFileSync(file, 'utf8').replace(/last_verified: "[^"]*"/, `last_verified: "${date}"`));
}

test('validate --today: aging references warn after 90 days and stale ones fail after 180', async () => {
  const root = sandbox();
  setLastVerified(root, 'skills/dotnet-core/references/async-await.md', '2026-08-01'); // 136 days
  setLastVerified(root, 'skills/dotnet-efcore/references/migrations.md', '2026-01-01'); // 348 days
  const run = ctx(root, { today: TODAY });
  const code = await exitCodeOf(() => validate.run(run));
  const result = findings(root);
  assert.equal(code, 1);
  assert.ok(result.errors.some((item) => item.file === 'skills/dotnet-efcore/references/migrations.md' && /stale last_verified/.test(item.msg)));
  assert.ok(result.warnings.some((item) => item.file === 'skills/dotnet-core/references/async-await.md' && /aging last_verified/.test(item.msg)));
  assert.equal(run.metrics.snapshot().gauges.stale_references, 2);
});

test('validate --today: invalid dates are errors and a bad flag value is reported', async () => {
  const root = sandbox();
  setLastVerified(root, 'skills/dotnet-core/references/async-await.md', '08/12/2026');
  const badFlag = await exitCodeOf(() => validate.run(ctx(root, { today: '2026-13-01' })));
  const result = findings(root);
  assert.equal(badFlag, 1);
  assert.ok(result.errors.some((item) => item.file === '--today' && /invalid date/.test(item.msg)));
  assert.ok(result.errors.some((item) => /invalid last_verified/.test(item.msg)));
});

test('validate: freshness is silent for fresh references', async () => {
  const root = sandbox();
  const run = ctx(root, { today: TODAY });
  assert.equal(await exitCodeOf(() => validate.run(run)), 0);
  assert.equal(run.metrics.snapshot().gauges.stale_references, 0);
});

test('validate --online: link failures are warnings, --online-strict makes them errors', async () => {
  const root = sandbox();
  const original = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    const broken = String(url) === 'https://learn.microsoft.com/dotnet/csharp/asynchronous-programming/';
    return { ok: !broken, status: broken ? 404 : 200 };
  };
  try {
    const lenient = ctx(root, { today: TODAY, online: true });
    assert.equal(await exitCodeOf(() => validate.run(lenient)), 0);
    const result = findings(root);
    assert.equal(result.errors.length, 0);
    assert.ok(result.warnings.some((item) => /unreachable link: https:\/\/learn\.microsoft\.com\/dotnet\/csharp\/asynchronous-programming\//.test(item.msg)));
    const gauges = lenient.metrics.snapshot().gauges;
    assert.ok(gauges.online_links_checked > 0);
    assert.equal(gauges.online_links_failed, 1);
    assert.equal(new Set(requested).size, requested.length); // deduplicated

    const strict = ctx(root, { today: TODAY, 'online-strict': true });
    assert.equal(await exitCodeOf(() => validate.run(strict)), 1);
    assert.ok(findings(root).errors.some((item) => /unreachable link/.test(item.msg)));
  } finally {
    globalThis.fetch = original;
  }
});

test('validate: stays offline by default', async () => {
  const root = sandbox();
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return { ok: true, status: 200 };
  };
  try {
    const run = ctx(root, { today: TODAY });
    assert.equal(await exitCodeOf(() => validate.run(run)), 0);
    assert.equal(calls, 0);
    assert.equal(run.metrics.snapshot().gauges.online_links_checked, 0);
  } finally {
    globalThis.fetch = original;
  }
});

