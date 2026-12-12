import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { REPO_ROOT, tempDir } from './helpers.mjs';

// Generated or host-specific trees that must never leak into the sandbox.
const EXCLUDED = new Set(['.git', '.cache', 'reports', 'adapters', 'node_modules']);

/**
 * Copy the working tree to a temp dir so install.sh regenerates adapters/
 * inside the sandbox instead of the real checkout (e2e owns the real one).
 */
function sandboxRepo() {
  const sandbox = tempDir('install-repo-');
  cpSync(REPO_ROOT, sandbox, {
    recursive: true,
    filter(src) {
      const rel = relative(REPO_ROOT, src);
      if (rel === '' || rel === '.') return true;
      const [top, second] = rel.split(sep);
      if (EXCLUDED.has(top)) return false;
      if (top === 'docs' && second === 'internal') return false; // private submodule
      return true;
    },
  });
  return sandbox;
}

// install.sh is a POSIX bash script: the native Windows leg runs without it.
const WIN32_SKIP =
  'install.sh is POSIX; Windows support is via WSL or Git Bash and is not covered by the native Windows CI leg';
const HAS_BASH = spawnSync('bash', ['--version'], { encoding: 'utf8' }).status === 0;
const skip =
  process.platform === 'win32'
    ? WIN32_SKIP
    : HAS_BASH
      ? false
      : 'bash is not available on this platform (install.sh is a bash script)';

function runInstall(script, args, cwd, env = {}) {
  const merged = { ...process.env, ...env };
  // A sandboxed HOME must be complete: CI exports XDG_CONFIG_HOME and the
  // global install would otherwise ignore the fake HOME.
  if (env.HOME && env.XDG_CONFIG_HOME === undefined) merged.XDG_CONFIG_HOME = join(env.HOME, '.config');
  return spawnSync('bash', [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: merged,
  });
}

/** Every managed path referenced in backticks must exist relative to the doc. */
function assertResolves(file) {
  const content = readFileSync(file, 'utf8');
  const dir = dirname(file);
  const paths = [...content.matchAll(/`([^`\n]+)`/g)]
    .map((match) => match[1])
    .filter((path) => /\.(md|mdc|yml)$/.test(path));
  assert.ok(paths.length > 0, `${file}: no path references`);
  for (const path of paths) {
    assert.ok(existsSync(resolve(dir, path)), `${file} references ${path}, which does not exist after install`);
  }
}

function filesUnder(dir) {
  const out = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else out.push(relative(dir, path));
    }
  };
  if (existsSync(dir)) walk(dir);
  return out.sort();
}

test('install.sh: valid bash and installs the OpenCode adapter', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const syntax = spawnSync('bash', ['-n', script], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, syntax.stderr);

  const target = tempDir('install-');
  const install = runInstall(script, ['--harness', 'opencode', '--project', target, '--force'], sandbox);
  assert.equal(install.status, 0, install.stderr);
  // adapters/ was generated in the sandbox, and the adapter landed in the target.
  assert.ok(existsSync(join(sandbox, 'adapters/opencode/skills/dotnet/SKILL.md')));
  assert.ok(existsSync(join(target, '.opencode/skills/dotnet/SKILL.md')));
  assert.ok(existsSync(join(target, '.opencode/skills/dotnet-core/references/async-await.md')));
  assert.match(install.stdout, /installed:/);
});

test('install.sh: every documented path resolves after a real install', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-resolve-');
  const install = runInstall(script, ['--harness', 'all', '--project', target], sandbox, { HOME: tempDir('install-home-') });
  assert.equal(install.status, 0, install.stderr);

  for (const file of ['GEMINI.md', '.github/copilot-instructions.md', 'AGENTS.md']) {
    assertResolves(join(target, file));
  }
  // Every entry point / rule file of every harness.
  for (const file of filesUnder(target)) {
    if (!/\.(md|mdc|instructions\.md|yml)$/.test(file)) continue;
    if (/\/skills\/|\/dotnet-skills\//.test(file)) continue; // skill bodies are canonical content
    if (/\/references\//.test(file)) continue;
    if (file.endsWith('AGENTS.md') && file.includes('dotnet-super-skills')) assertResolves(join(target, file));
    if (file === 'AGENTS.md' || file === 'GEMINI.md' || file === '.aider.conf.yml') continue; // checked above / config
    assertResolves(join(target, file));
  }
  // Aider config entries are relative to the project root.
  const config = readFileSync(join(target, '.aider.conf.yml'), 'utf8');
  for (const line of config.split('\n').filter((row) => row.trim().startsWith('- '))) {
    const path = line.replace(/^\s*- /, '').trim();
    assert.ok(existsSync(join(target, path)), `aider config: ${path} does not exist`);
  }
});

test('install.sh: install -> upgrade -> uninstall keeps user files', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-lifecycle-');
  const env = { HOME: tempDir('install-home-') };

  const install = runInstall(script, ['--harness', 'cline', '--project', target], sandbox, env);
  assert.equal(install.status, 0, install.stderr);
  assert.ok(existsSync(join(target, '.cline/rules/dotnet-core.md')));
  assert.ok(existsSync(join(target, '.cline/skills/dotnet-core/references/async-await.md')));
  const manifest = join(target, '.cline/.dotnet-super-skills.json');
  const installed = JSON.parse(readFileSync(manifest, 'utf8'));
  assert.equal(installed.tool, 'dotnet-super-skills');
  assert.ok(installed.files.includes('skills/dotnet-core/SKILL.md'));

  // a second plain install skips instead of overwriting
  const again = runInstall(script, ['--harness', 'cline', '--project', target], sandbox, env);
  assert.equal(again.status, 0, again.stderr);
  assert.match(again.stdout, /skip \(exists, use --force\)/);

  // a user file inside a managed directory
  const userFile = join(target, '.cline/skills/my-notes.md');
  writeFileSync(userFile, 'mine\n');

  // upgrade refreshes the managed files and leaves the user file alone
  writeFileSync(join(target, '.cline/skills/dotnet-core/SKILL.md'), 'stale\n');
  const upgrade = runInstall(script, ['upgrade', '--harness', 'cline', '--project', target], sandbox, env);
  assert.equal(upgrade.status, 0, upgrade.stderr);
  assert.match(upgrade.stdout, /upgraded/);
  assert.notEqual(readFileSync(join(target, '.cline/skills/dotnet-core/SKILL.md'), 'utf8'), 'stale\n');
  assert.ok(existsSync(userFile));

  // uninstall removes only what the tool created and reports the user file
  const uninstall = runInstall(script, ['uninstall', '--harness', 'cline', '--project', target], sandbox, env);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.match(uninstall.stdout, /uninstalled/);
  assert.match(uninstall.stdout, /kept 1 file\(s\)/);
  assert.ok(existsSync(userFile), 'user file must survive');
  assert.ok(!existsSync(join(target, '.cline/rules')), 'managed rules dir is pruned');
  assert.ok(!existsSync(join(target, '.cline/skills/dotnet-core')), 'managed skill dir is pruned');
  assert.ok(!existsSync(manifest), 'manifest is removed');

  // a second uninstall is a no-op, not an error
  const second = runInstall(script, ['uninstall', '--harness', 'cline', '--project', target], sandbox, env);
  assert.equal(second.status, 0, second.stderr);
});

test('install.sh: pre-existing GEMINI.md, copilot-instructions.md and .aider.conf.yml survive', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-preexisting-');
  const env = { HOME: tempDir('install-home-') };
  const userFiles = {
    'GEMINI.md': 'my gemini notes\n',
    '.github/copilot-instructions.md': 'my copilot notes\n',
    '.aider.conf.yml': 'my aider config\n',
  };
  for (const [file, content] of Object.entries(userFiles)) {
    mkdirSync(dirname(join(target, file)), { recursive: true });
    writeFileSync(join(target, file), content);
  }

  // plain install must skip them
  const install = runInstall(script, ['--harness', 'all', '--project', target], sandbox, env);
  assert.equal(install.status, 0, install.stderr);
  for (const [file, content] of Object.entries(userFiles)) assert.equal(readFileSync(join(target, file), 'utf8'), content, `install must not overwrite ${file}`);

  // upgrade (--force) must back them up, not lose them
  const upgrade = runInstall(script, ['upgrade', '--harness', 'all', '--project', target], sandbox, env);
  assert.equal(upgrade.status, 0, upgrade.stderr);
  assert.match(upgrade.stdout, /backed up/);
  for (const [file, content] of Object.entries(userFiles)) {
    assert.equal(readFileSync(`${join(target, file)}.backup`, 'utf8'), content, `upgrade must back up ${file}`);
  }

  // uninstall must keep them (and their backups); upgrade may have refreshed
  // the content, but the backup still holds the user's original.
  const uninstall = runInstall(script, ['uninstall', '--harness', 'all', '--project', target], sandbox, env);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.match(uninstall.stdout, /kept user file/);
  for (const [file, content] of Object.entries(userFiles)) {
    assert.ok(existsSync(join(target, file)), `uninstall must keep ${file}`);
    assert.equal(readFileSync(`${join(target, file)}.backup`, 'utf8'), content);
  }
});

test('install.sh: a malformed AGENTS.md block never deletes the text after it', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-malformed-');
  const agents = join(target, 'AGENTS.md');
  writeFileSync(agents, '# mine\n<!-- dotnet-super-skills:begin -->\nuser text after a broken marker\n');
  const uninstall = runInstall(script, ['uninstall', '--harness', 'codex', '--project', target], sandbox, { HOME: tempDir('install-home-') });
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.match(readFileSync(agents, 'utf8'), /user text after a broken marker/);
  assert.match(readFileSync(agents, 'utf8'), /# mine/);
});

test('install.sh: uninstall rejects manifest entries escaping the root', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-traversal-');
  const outside = join(target, 'outside.txt');
  writeFileSync(outside, 'keep me\n');
  const root = join(target, '.opencode');
  mkdirSync(root, { recursive: true });
  // A tampered manifest: absolute path, parent escape and a valid one.
  const inside = join(root, 'ok.txt');
  writeFileSync(inside, 'mine\n');
  writeFileSync(
    join(root, '.dotnet-super-skills.json'),
    JSON.stringify({ tool: 'dotnet-super-skills', version: 2, base: '.', files: ['ok.txt', '../outside.txt', outside], userFiles: [] }, null, 2),
  );
  const uninstall = runInstall(script, ['uninstall', '--harness', 'opencode', '--project', target], sandbox, { HOME: tempDir('install-home-') });
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.match(uninstall.stdout, /ignored unsafe manifest entry/);
  assert.ok(existsSync(outside), 'a path escaping the root must never be deleted');
  assert.ok(!existsSync(inside), 'valid entries are still removed');
});

test('install.sh: --global is refused (or skipped) for project-only harnesses', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const cwd = tempDir('install-global-cwd-');
  const env = { HOME: tempDir('install-home-') };
  for (const harness of ['codex', 'cursor', 'continue', 'jetbrains']) {
    const refused = runInstall(script, ['--harness', harness, '--global'], cwd, env);
    assert.equal(refused.status, 2, `${harness} --global must be refused`);
    assert.match(refused.stderr, /project-only/);
  }
  // nothing was written into the caller's cwd
  assert.deepEqual(readdirSync(cwd), []);

  // --harness all --global skips them with a warning instead of writing to $PWD
  const all = runInstall(script, ['--harness', 'all', '--global'], cwd, env);
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stderr, /codex has no documented global location/);
  assert.deepEqual(readdirSync(cwd), []);
  assert.ok(existsSync(join(env.HOME, '.config/opencode/skills/dotnet/SKILL.md')));
});

test('install.sh: a user-owned file is never overwritten silently', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-usercfile-');
  const env = { HOME: tempDir('install-home-') };
  const file = join(target, 'GEMINI.md');
  writeFileSync(file, 'original\n');

  // First forced install backs it up and records it as user-owned.
  const forced = runInstall(script, ['--harness', 'gemini', '--project', target, '--force'], sandbox, env);
  assert.equal(forced.status, 0, forced.stderr);
  assert.match(forced.stdout, /backed up: .*GEMINI\.md/);
  assert.equal(readFileSync(`${file}.backup`, 'utf8'), 'original\n');

  // The user edits it; a plain install must not touch it.
  writeFileSync(file, 'edited by user\n');
  const plain = runInstall(script, ['--harness', 'gemini', '--project', target], sandbox, env);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, /skip \(user file, use --force\)/);
  assert.equal(readFileSync(file, 'utf8'), 'edited by user\n', 'a user file must survive a plain install');

  // Upgrade makes a NEW backup; the old one is never reused.
  const upgrade = runInstall(script, ['upgrade', '--harness', 'gemini', '--project', target], sandbox, env);
  assert.equal(upgrade.status, 0, upgrade.stderr);
  assert.match(upgrade.stdout, /GEMINI\.md -> .*GEMINI\.md\.backup\.1/);
  assert.equal(readFileSync(`${file}.backup`, 'utf8'), 'original\n');
  assert.equal(readFileSync(`${file}.backup.1`, 'utf8'), 'edited by user\n');

  // Uninstall keeps it.
  const uninstall = runInstall(script, ['uninstall', '--harness', 'gemini', '--project', target], sandbox, env);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.ok(existsSync(file), 'uninstall must keep a user file');
});

test('install.sh: uninstall writes nothing', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-nowrite-');
  const home = tempDir('install-home-');

  const project = runInstall(script, ['uninstall', '--harness', 'all', '--project', target], sandbox, { HOME: home });
  assert.equal(project.status, 0, project.stderr);
  assert.deepEqual(readdirSync(target), [], 'a no-op uninstall must not create directories or files');

  const global = runInstall(script, ['uninstall', '--harness', 'all', '--global'], sandbox, { HOME: home });
  assert.equal(global.status, 0, global.stderr);
  assert.deepEqual(readdirSync(home), [], 'a no-op global uninstall must not create anything in HOME');

  // A stale scratch file from a crashed run is cleaned and its root pruned.
  mkdirSync(join(target, '.opencode'), { recursive: true });
  writeFileSync(join(target, '.opencode/.dss-owners.999'), '');
  const stale = runInstall(script, ['uninstall', '--harness', 'opencode', '--project', target], sandbox, { HOME: home });
  assert.equal(stale.status, 0, stale.stderr);
  assert.ok(!existsSync(join(target, '.opencode')), 'an empty managed root is pruned');
});

test('install.sh: manifest entries are matched on segment boundaries and by version', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-segments-');
  const home = tempDir('install-home-');
  // GEMINI.md.orig shares the `GEMINI.md` prefix but is not a managed path.
  writeFileSync(join(target, 'GEMINI.md.orig'), 'mine\n');
  mkdirSync(join(target, '.gemini'), { recursive: true });
  writeFileSync(
    join(target, '.gemini/.dotnet-super-skills.json'),
    JSON.stringify({ tool: 'dotnet-super-skills', version: 2, base: '..', files: ['GEMINI.md.orig'], userFiles: [] }, null, 2),
  );
  const run = runInstall(script, ['uninstall', '--harness', 'gemini', '--project', target], sandbox, { HOME: home });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /ignored out-of-scope manifest entry: GEMINI\.md\.orig/);
  assert.ok(existsSync(join(target, 'GEMINI.md.orig')), 'a prefix lookalike must not be deleted');

  // An old manifest format is reported and left in place.
  mkdirSync(join(target, '.roo'), { recursive: true });
  const oldManifest = join(target, '.roo/.dotnet-super-skills.json');
  writeFileSync(oldManifest, JSON.stringify({ tool: 'dotnet-super-skills', version: 1, files: ['rules/x.md'] }, null, 2));
  const old = runInstall(script, ['uninstall', '--harness', 'roo', '--project', target], sandbox, { HOME: home });
  assert.equal(old.status, 0, old.stderr);
  assert.match(old.stdout, /unsupported manifest format/);
  assert.ok(existsSync(oldManifest), 'an unsupported manifest is kept for inspection');
});

test('install.sh: --harness all manages every harness and --global uses HOME', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-all-');
  const home = tempDir('install-home-');
  const env = { HOME: home };

  const install = runInstall(script, ['--harness', 'all', '--project', target], sandbox, env);
  assert.equal(install.status, 0, install.stderr);
  for (const dir of ['.opencode', '.claude', '.codex', '.cursor', '.cline', '.roo', '.continue', '.windsurf', '.github', '.gemini', '.aider', '.aiassistant']) {
    assert.ok(existsSync(join(target, dir)), `all: ${dir} installed`);
  }

  const global = runInstall(script, ['--harness', 'opencode', '--global'], sandbox, env);
  assert.equal(global.status, 0, global.stderr);
  assert.ok(existsSync(join(home, '.config/opencode/skills/dotnet/SKILL.md')));

  const uninstall = runInstall(script, ['uninstall', '--harness', 'all', '--project', target], sandbox, env);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  const left = spawnSync('find', [target, '-type', 'f'], { encoding: 'utf8' }).stdout.trim();
  assert.equal(left, '', `no file may survive: ${left}`);

  const globalUninstall = runInstall(script, ['uninstall', '--harness', 'opencode', '--global'], sandbox, env);
  assert.equal(globalUninstall.status, 0, globalUninstall.stderr);
  assert.ok(!existsSync(join(home, '.config/opencode/skills/dotnet/SKILL.md')));
});

test('install.sh: AGENTS.md block is added and removed without touching user text', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-agents-');
  const agents = join(target, 'AGENTS.md');
  mkdirSync(target, { recursive: true });
  writeFileSync(agents, '# my agents\nkeep me\n');

  const install = runInstall(script, ['--harness', 'codex', '--project', target], sandbox, { HOME: tempDir('install-home-') });
  assert.equal(install.status, 0, install.stderr);
  assert.match(readFileSync(agents, 'utf8'), /dotnet-super-skills:begin/);
  assert.match(readFileSync(agents, 'utf8'), /keep me/);

  const uninstall = runInstall(script, ['uninstall', '--harness', 'codex', '--project', target], sandbox, { HOME: tempDir('install-home-') });
  assert.equal(uninstall.status, 0, uninstall.stderr);
  const after = readFileSync(agents, 'utf8');
  assert.doesNotMatch(after, /dotnet-super-skills:begin/);
  assert.match(after, /keep me/);
});

test('install.sh: from a plain directory it succeeds and writes nothing in cwd', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const plain = tempDir('install-plain-'); // no package.json, no skills/
  const target = tempDir('install-target-');
  const install = runInstall(script, ['--harness', 'opencode', '--project', target], plain, { HOME: tempDir('install-home-') });
  assert.equal(install.status, 0, install.stderr);
  assert.ok(existsSync(join(target, '.opencode/skills/dotnet/SKILL.md')));
  // Adapter generation ran in the package sandbox, not in the caller's cwd.
  assert.deepEqual(readdirSync(plain), []);
});

test('install.sh: a lookalike repo in cwd keeps its adapters/ tree untouched', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  // A user project that merely has package.json + skills/: findRepoRoot would
  // resolve here and the old generator would delete adapters/.
  const victim = tempDir('install-victim-');
  mkdirSync(join(victim, 'skills/dotnet'), { recursive: true });
  writeFileSync(join(victim, 'package.json'), '{}\n');
  writeFileSync(join(victim, 'skills/dotnet/SKILL.md'), '---\nname: dotnet\ndescription: x\n---\n\n# dotnet\n');
  const precious = join(victim, 'adapters/precious-user-data/file.txt');
  mkdirSync(join(victim, 'adapters/precious-user-data'), { recursive: true });
  writeFileSync(precious, 'do not delete\n');

  const target = tempDir('install-target-');
  const install = runInstall(script, ['--harness', 'opencode', '--project', target], victim, { HOME: tempDir('install-home-') });
  assert.equal(install.status, 0, install.stderr);
  assert.ok(existsSync(join(target, '.opencode/skills/dotnet/SKILL.md')));
  assert.equal(readFileSync(precious, 'utf8'), 'do not delete\n');
  // Nothing else appeared in the user's directory.
  assert.deepEqual(readdirSync(victim).sort(), ['adapters', 'package.json', 'skills']);
  assert.deepEqual(readdirSync(join(victim, 'adapters')), ['precious-user-data']);
});
