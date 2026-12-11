import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync as readdir, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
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

// bash is required by install.sh; Windows only has it when Git Bash/WSL is installed.
const HAS_BASH = spawnSync('bash', ['--version'], { encoding: 'utf8' }).status === 0;
const skip = HAS_BASH ? false : 'bash is not available on this platform (install.sh is a bash script)';

function runInstall(script, args, cwd, env = {}) {
  return spawnSync('bash', [script, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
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

test('install.sh: install -> upgrade -> uninstall keeps user files', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const target = tempDir('install-lifecycle-');
  const env = { HOME: tempDir('install-home-') };

  // install
  const install = runInstall(script, ['--harness', 'cline', '--project', target], sandbox, env);
  assert.equal(install.status, 0, install.stderr);
  assert.ok(existsSync(join(target, '.cline/rules/dotnet-core.md')));
  assert.ok(existsSync(join(target, '.cline/skills/dotnet-core/references/async-await.md')));
  const manifest = join(target, '.cline/.dotnet-super-skills.json');
  assert.ok(existsSync(manifest));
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

test('install.sh: from a plain directory it succeeds and writes nothing in cwd', { skip }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const plain = tempDir('install-plain-'); // no package.json, no skills/
  const target = tempDir('install-target-');
  const install = runInstall(script, ['--harness', 'opencode', '--project', target], plain, { HOME: tempDir('install-home-') });
  assert.equal(install.status, 0, install.stderr);
  assert.ok(existsSync(join(target, '.opencode/skills/dotnet/SKILL.md')));
  // Adapter generation ran in the package sandbox, not in the caller's cwd.
  assert.deepEqual(readdir(plain), []);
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
  assert.deepEqual(readdir(victim).sort(), ['adapters', 'package.json', 'skills']);
  assert.deepEqual(readdir(join(victim, 'adapters')), ['precious-user-data']);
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
