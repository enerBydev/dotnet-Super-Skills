import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as digest from '../tools/commands/digest.mjs';
import { gitLog, parseGitLog } from '../tools/lib/git-log.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

const NOW = '2026-12-10T12:00:00.000Z';

const LOG_OUTPUT = [
  'abc1234567890\u00002026-12-09\u0000Ada\u0000chore(sources): refresh dotnet-docs lock',
  'def4567890123\u00002026-12-08\u0000Linus\u0000fix: pin core-release-notes',
].join('\n');

/** Fake exec: records calls and answers by command prefix. */
function fakeExec(output = LOG_OUTPUT, status = 0) {
  const calls = [];
  const exec = (command, args) => {
    calls.push([command, ...args]);
    return { status, stdout: output, stderr: '' };
  };
  exec.calls = calls;
  return exec;
}

function sandbox() {
  const root = tempDir('digest-');
  write(root, 'shared/source-lock.json', JSON.stringify({ sources: { 'core-release-notes': { commit: '3e3ae8f925f839e60c74295b871de8b95b5b5baf', fetchedAt: '2026-12-09T02:28:54.484Z' } } }));
  write(root, 'gaps.md', '# Knowledge gaps\n\n## Open\n\n- [ ] (2026-12-01) [dotnet-core] missing span notes\n\n## Closed\n\n- [x] (2026-11-01) old\n');
  write(root, 'reports/latest/validate.json', JSON.stringify({ errors: [], warnings: [] }));
  write(root, 'reports/latest/audit.json', JSON.stringify({ problems: [], missingFromManifest: [], extraInManifest: [] }));
  write(root, 'reports/evals.json', JSON.stringify({ routing: { accuracy: 1, minAccuracy: 0.7 }, golden: [{ ok: true }, { ok: false }] }));
  write(root, 'reports/latest/baseline-check.json', JSON.stringify({ ok: false, violations: [{ msg: 'eval.routing_accuracy=0.5 below min 0.7' }] }));
  write(root, 'reports/metrics/validate.json', JSON.stringify({ command: 'validate', gauges: { errors: 0 } }));
  for (const skill of ['dotnet', 'dotnet-core']) {
    write(root, `skills/${skill}/SKILL.md`, `---\nname: ${skill}\ndescription: demo skill for digest tests\nmetadata:\n  last_synced: "2026-12-08"\n---\n# ${skill}\n`);
  }
  write(root, 'skills/dotnet-core/references/async.md', '---\ntitle: async\nsources: [https://learn.microsoft.com/dotnet/]\nlast_verified: "2026-12-08"\nlicense: CC-BY-4.0\n---\nbody\n');
  return root;
}

test('git-log: parses the NUL-separated log format', () => {
  assert.deepEqual(parseGitLog(LOG_OUTPUT), [
    { hash: 'abc1234567890', shortHash: 'abc1234', date: '2026-12-09', author: 'Ada', subject: 'chore(sources): refresh dotnet-docs lock' },
    { hash: 'def4567890123', shortHash: 'def4567', date: '2026-12-08', author: 'Linus', subject: 'fix: pin core-release-notes' },
  ]);
  assert.deepEqual(parseGitLog(''), []);
});

test('git-log: injected exec receives the since window and the locked path', () => {
  const exec = fakeExec();
  const commits = gitLog({ cwd: '/repo', since: '7 days ago', paths: ['shared/source-lock.json'], exec });
  assert.equal(commits.length, 2);
  const [, ...args] = exec.calls[0];
  assert.deepEqual(args.slice(0, 4), ['log', '--since=7 days ago', '--date=short', '--format=%H%x00%ad%x00%an%x00%s']);
  assert.deepEqual(args.slice(-2), ['--', 'shared/source-lock.json']);
});

test('git-log: failures and empty history return no commits', () => {
  assert.deepEqual(gitLog({ cwd: '/repo', since: '7 days ago', exec: fakeExec('', 128) }), []);
  assert.deepEqual(gitLog({ cwd: '/repo', since: '7 days ago', exec: fakeExec('') }), []);
});

test('digest: writes reports/digest.md with sources, commits, gates, gaps and tokens', async () => {
  const root = sandbox();
  const context = ctx(root, {});
  context.exec = fakeExec();
  context.now = NOW;
  assert.equal(await exitCodeOf(() => digest.run(context)), 0);
  const text = readFileSync(join(root, 'reports/digest.md'), 'utf8');
  assert.match(text, /# Weekly digest/);
  assert.match(text, /Since: 7 days ago/);
  assert.match(text, /\| `core-release-notes` \| `3e3ae8f925f8` \| 2026-12-09T02:28:54\.484Z \|/);
  assert.match(text, /`abc1234` 2026-12-09 chore\(sources\): refresh dotnet-docs lock \(Ada\)/);
  assert.match(text, /`def4567` 2026-12-08 fix: pin core-release-notes \(Linus\)/);
  assert.match(text, /\| validate \| PASS \(0 warnings\) \|/);
  assert.match(text, /\| eval routing \| 100% \(min 70%\) \|/);
  assert.match(text, /\| eval golden QA \| 1\/2 \|/);
  assert.match(text, /\| audit \| PASS \|/);
  assert.match(text, /\| baseline \| FAIL \(1 violations\) \|/);
  assert.match(text, /## Open gaps \(1 open, 1 closed\)/);
  assert.match(text, /1\. \(2026-12-01\) \[dotnet-core\] missing span notes/);
  assert.match(text, /\| `dotnet-core` \| 1 \| \d+ \| 2026-12-08 \|/);
  assert.match(text, /Total: 2 skills, 1 references/);
});

test('digest: respects --since and --out and survives empty history', async () => {
  const root = sandbox();
  const context = ctx(root, { since: '2026-12-01', out: join(root, 'custom.md') });
  context.exec = fakeExec('', 128);
  assert.equal(await exitCodeOf(() => digest.run(context)), 0);
  const text = readFileSync(join(root, 'custom.md'), 'utf8');
  assert.match(text, /Since: 2026-12-01/);
  assert.match(text, /No commits touched `shared\/source-lock\.json`/);
  assert.match(text, /\| baseline \| FAIL \(1 violations\) \|/);
  assert.match(text, /## Open gaps \(1 open, 1 closed\)/);
});

test('digest: pending gates are reported when reports do not exist', async () => {
  const root = tempDir('digest-');
  const context = ctx(root, {});
  context.exec = fakeExec();
  context.now = NOW;
  await digest.run(context);
  const text = readFileSync(join(root, 'reports/digest.md'), 'utf8');
  assert.match(text, /\| validate \| pending \|/);
  assert.match(text, /\| audit \| pending \|/);
  assert.match(text, /\| commands with metrics \| none \|/);
});

test('digest: real repository fixture sanity (source-lock is listed)', () => {
  const lock = JSON.parse(readFileSync(join(REPO_ROOT, 'shared/source-lock.json'), 'utf8'));
  assert.ok(Object.keys(lock.sources).length >= 1);
});
