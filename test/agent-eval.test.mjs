import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as agentEval from '../tools/commands/agent-eval.mjs';
import { discoverInvocation, findHarnessCli, runAgent } from '../tools/lib/agent-runner.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

const FAKE = join(REPO_ROOT, 'test/fixtures/fake-agent-harness.mjs');

/**
 * A temp bin dir with fake CLIs (wrappers around the fixture) named after the
 * harnesses: put first in PATH so a test can never reach the real CLI.
 */
function fakePath(names = ['opencode']) {
  const bin = tempDir('fake-bin-');
  for (const name of names) {
    write(bin, name, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
    chmodSync(join(bin, name), 0o755);
  }
  return bin;
}

// The fake harness CLIs are POSIX shell scripts with a shebang (`#!/bin/sh`):
// Windows cannot spawn them and PATH resolution returns mismatched paths.
const POSIX_FAKE = process.platform === 'win32' ? 'fake harnesses are POSIX shell scripts' : false;

/** Sandbox repo with the pieces install.sh and the command need. */
function sandboxRepo() {
  const root = tempDir('agent-eval-');
  cpSync(join(REPO_ROOT, 'skills'), join(root, 'skills'), { recursive: true });
  cpSync(join(REPO_ROOT, 'tools'), join(root, 'tools'), { recursive: true });
  cpSync(join(REPO_ROOT, 'install.sh'), join(root, 'install.sh'));
  cpSync(join(REPO_ROOT, 'package.json'), join(root, 'package.json'));
  return root;
}

test('agent-runner: a missing CLI is skipped, never an error', () => {
  const env = { PATH: tempDir('empty-path-') };
  assert.equal(findHarnessCli('definitely-not-installed', { env }), null);
  const result = runAgent({ harness: 'definitely-not-installed', prompt: 'hi', cwd: tempDir(), env });
  assert.equal(result.skipped, true);
  assert.match(result.reason, /not found|no harness/);
  assert.equal(result.status, null);
});

test('agent-runner: discovery reads real --help output instead of assuming flags', { skip: POSIX_FAKE }, () => {
  const bin = fakePath();
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const found = discoverInvocation('opencode', { env });
  assert.equal(found.cli, join(bin, 'opencode'));
  assert.deepEqual(found.args, ['run', '--auto']);
  assert.equal(found.reason, null);
});

test('agent-runner: a flag absent from --help is not passed', { skip: POSIX_FAKE }, () => {
  const bin = fakePath();
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_HARNESS_HELP: 'DESCRIPTION\n  Run without auto approval\n' };
  const found = discoverInvocation('opencode', { env });
  assert.deepEqual(found.args, ['run']);
});

test('agent-runner: runs a prompt in cwd and returns output and status', { skip: POSIX_FAKE }, () => {
  const bin = fakePath();
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const cwd = tempDir('fake-cwd-');
  const result = runAgent({ harness: 'opencode', prompt: 'IOptionsMonitor lifetime?', cwd, env, timeout: 30000 });
  assert.equal(result.skipped, false);
  assert.equal(result.harness, 'opencode');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /SKILLS_LOADED: dotnet-core/);
  assert.equal(readFileSync(join(cwd, 'fake-harness-ran.txt'), 'utf8'), 'run IOptionsMonitor lifetime?');
});

test('agent-runner: a failing harness exits non-zero, it is not skipped', { skip: POSIX_FAKE }, () => {
  const bin = fakePath();
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const result = runAgent({ harness: 'opencode', prompt: 'FAIL_EXIT please', cwd: tempDir(), env, timeout: 30000 });
  assert.equal(result.skipped, false);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /intentional failure/);
});

test('agent-runner: timeout is reported, not crashed', { skip: POSIX_FAKE }, () => {
  const bin = fakePath();
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, FAKE_HARNESS_SLEEP: '5000' };
  const result = runAgent({ harness: 'opencode', prompt: 'slow', cwd: tempDir(), env, timeout: 300 });
  assert.equal(result.skipped, false);
  assert.equal(result.timedOut, true);
  assert.equal(result.status, null);
});

test('agent-runner: an explicit harness forces execution instead of falling back', { skip: POSIX_FAKE }, () => {
  const bin = fakePath(['opencode', 'claude']);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}` };
  const forced = runAgent({ harness: 'claude', prompt: 'hi', cwd: tempDir(), env, timeout: 30000 });
  assert.equal(forced.harness, 'claude');
  assert.equal(forced.cli, join(bin, 'claude'));
  // opencode is first in the `any` order, but an explicit harness must win.
  const any = runAgent({ harness: 'any', prompt: 'hi', cwd: tempDir(), env, timeout: 30000 });
  assert.equal(any.harness, 'opencode');
});

test('agent-eval: harness resolution is one decision per case', { skip: POSIX_FAKE }, () => {
  // Only the fake CLIs are visible: a real claude/codex installed on the
  // machine must not leak into the test.
  const bin = fakePath(['opencode', 'codex']);
  chmodSync(join(bin, 'opencode'), 0o755);
  const sh = tempDir('sh-only-');
  write(sh, 'sh', '#!/bin/sh\nexec /bin/sh "$@"\n');
  chmodSync(join(sh, 'sh'), 0o755);
  const env = { PATH: `${bin}:${sh}` };
  // Explicit --harness wins over the case harness.
  assert.equal(agentEval.resolveHarness({ forced: 'codex', caseHarness: 'opencode', env }).harness, 'codex');
  // The case harness is used when nothing is forced.
  assert.equal(agentEval.resolveHarness({ caseHarness: 'codex', env }).harness, 'codex');
  // `any` takes the first available in preference order (claude is not on this PATH).
  assert.equal(agentEval.resolveHarness({ caseHarness: 'any', env }).harness, 'opencode');
  // A forced harness that is not runnable is a skip with a reason, not a fallback.
  const missing = agentEval.resolveHarness({ forced: 'claude', env });
  assert.equal(missing.harness, null);
  assert.match(missing.reason, /claude/);
});

test('agent-eval: bare value flags are rejected instead of becoming 1', async () => {
  const root = sandboxRepo();
  for (const args of [{ timeout: true }, { 'max-cases': true }, { harness: true }, { case: true }]) {
    await assert.rejects(() => agentEval.run(ctx(root, args)), /needs a value/);
  }
});

test('agent-eval: dataset parsing normalizes defaults and fields', () => {
  const root = tempDir('agent-cases-');
  write(
    root,
    'evals/agent/demo.yaml',
    [
      'cases:',
      '  - id: a',
      '    prompt: "one"',
      '  - harness: claude',
      '    prompt: "two"',
      '    expect_skill: dotnet-core',
      '    must_include: [x, y]',
      '    must_not_include:',
      '      - z',
    ].join('\n'),
  );
  const cases = agentEval.loadAgentCases(join(root, 'evals/agent'));
  assert.equal(cases.length, 2);
  assert.equal(cases[0].id, 'a');
  assert.equal(cases[0].harness, 'any');
  assert.deepEqual(cases[0].must_include, []);
  assert.equal(cases[1].id, 'demo-2');
  assert.equal(cases[1].harness, 'claude');
  assert.equal(cases[1].expect_skill, 'dotnet-core');
  assert.deepEqual(cases[1].must_include, ['x', 'y']);
  assert.deepEqual(cases[1].must_not_include, ['z']);
});

test('agent-eval: scoring is case-insensitive and checks skill and forbidden text', () => {
  const item = { expect_skill: 'dotnet-core', must_include: ['IOptionsMonitor', 'Singleton'], must_not_include: ['scoped is correct'] };
  const pass = agentEval.scoreAgentAnswer(item, 'skills_loaded: dotnet-core, dotnet\nuse ioptionsmonitor; it is a singleton');
  assert.equal(pass.ok, true);
  assert.deepEqual(pass.missing, []);
  assert.deepEqual(pass.skillsLoaded, ['dotnet-core', 'dotnet']);

  const wrongSkill = agentEval.scoreAgentAnswer(item, 'SKILLS_LOADED: dotnet-efcore\nIOptionsMonitor singleton');
  assert.equal(wrongSkill.ok, false);
  assert.equal(wrongSkill.skillOk, false);

  const noSkillLine = agentEval.scoreAgentAnswer(item, 'IOptionsMonitor singleton');
  assert.equal(noSkillLine.ok, false);
  assert.deepEqual(noSkillLine.skillsLoaded, []);

  const forbidden = agentEval.scoreAgentAnswer(item, 'SKILLS_LOADED: dotnet-core\nIOptionsMonitor singleton; scoped is correct');
  assert.equal(forbidden.ok, false);
  assert.deepEqual(forbidden.forbidden, ['scoped is correct']);
});

test('agent-eval: end to end with a fake harness writes the report and metrics', { skip: POSIX_FAKE }, async () => {
  const root = sandboxRepo();
  write(
    root,
    'evals/agent/fake.yaml',
    [
      'cases:',
      '  - id: passes',
      '    harness: opencode',
      '    prompt: "IOptionsMonitor lifetime"',
      '    expect_skill: dotnet-core',
      '    must_include: [singleton, "ConfigureAwait(false)"]',
      '    must_not_include: ["scoped is correct"]',
      '  - id: fails',
      '    harness: opencode',
      '    prompt: "FAIL_EXIT"',
      '    must_include: [singleton]',
    ].join('\n'),
  );
  const bin = fakePath();
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}:${previousPath}`;
  try {
    const run = ctx(root, { 'max-cases': '2', timeout: '30000' });
    assert.equal(await exitCodeOf(() => agentEval.run(run)), 1); // the failing case exits non-zero
    const report = JSON.parse(readFileSync(join(root, 'reports/latest/agent-eval.json'), 'utf8'));
    assert.equal(report.cases, 2);
    assert.equal(report.passed, 1);
    assert.equal(report.failed, 1);
    assert.equal(report.skipped, 0);
    assert.equal(report.results[0].ok, true);
    assert.equal(report.results[1].ok, false);
    assert.equal(report.results[1].status, 1);
    assert.equal(run.metrics.snapshot().gauges.agent_cases, 2);
    assert.equal(run.metrics.snapshot().gauges.agent_passed, 1);
    assert.equal(run.metrics.snapshot().gauges.agent_skipped, 0);
  } finally {
    process.env.PATH = previousPath;
  }
});

test('agent-eval: --harness forces both the installed adapter and the harness that runs', { skip: POSIX_FAKE }, async () => {
  const root = sandboxRepo();
  // harness: any so the explicit --harness decides; a pinned case stays pinned.
  write(root, 'evals/agent/fake.yaml', ['cases:', '  - id: forced', '    harness: any', '    prompt: "hello"', '    must_include: [singleton]'].join('\n'));
  const bin = fakePath(['opencode', 'claude']);
  const marker = join(tempDir('marker-'), 'marker.json');
  const previous = { PATH: process.env.PATH, MARKER: process.env.FAKE_HARNESS_MARKER };
  process.env.PATH = `${bin}:${previous.PATH}`;
  process.env.FAKE_HARNESS_MARKER = marker;
  try {
    const run = ctx(root, { harness: 'claude', 'max-cases': '1', timeout: '30000' });
    assert.equal(await exitCodeOf(() => agentEval.run(run)), 0);
    const report = JSON.parse(readFileSync(join(root, 'reports/latest/agent-eval.json'), 'utf8'));
    assert.equal(report.results[0].harnessResolved, 'claude');
    assert.equal(report.results[0].harnessUsed, 'claude');
    const seen = JSON.parse(readFileSync(marker, 'utf8'));
    // The adapters were installed for the SAME harness that ran: claude, not opencode.
    assert.equal(seen.claude, true);
    assert.equal(seen.opencode, false);
  } finally {
    process.env.PATH = previous.PATH;
    if (previous.MARKER === undefined) delete process.env.FAKE_HARNESS_MARKER;
    else process.env.FAKE_HARNESS_MARKER = previous.MARKER;
  }
});

test('agent-eval: unavailable harness skips the case and does not fail', { skip: POSIX_FAKE }, async () => {
  const root = sandboxRepo();
  write(root, 'evals/agent/skip.yaml', ['cases:', '  - id: skipped', '    harness: claude', '    prompt: "hello"', '    must_include: [x]'].join('\n'));
  // A `claude` that cannot even print --help: resolution must skip, not guess.
  const bin = tempDir('broken-bin-');
  write(bin, 'claude', '#!/bin/sh\nexit 1\n');
  chmodSync(join(bin, 'claude'), 0o755);
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}:${previousPath}`;
  try {
    const run = ctx(root, { 'max-cases': '1' });
    assert.equal(await exitCodeOf(() => agentEval.run(run)), 0);
    const report = JSON.parse(readFileSync(join(root, 'reports/latest/agent-eval.json'), 'utf8'));
    assert.equal(report.skipped, 1);
    assert.equal(report.passed, 0);
    assert.equal(report.failed, 0);
    assert.match(report.results[0].reason, /--help failed/);
    assert.equal(run.metrics.snapshot().gauges.agent_skipped, 1);
  } finally {
    process.env.PATH = previousPath;
  }
});
