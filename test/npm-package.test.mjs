import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT, tempDir } from './helpers.mjs';

function readJson(rel) {
  return JSON.parse(readFileSync(join(REPO_ROOT, rel), 'utf8'));
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Generated or host-specific trees that must never leak into a sandbox.
const EXCLUDED = new Set(['.git', '.cache', 'reports', 'adapters', 'node_modules']);

/** Copy the working tree to a temp dir so pack/install never mutate the real checkout. */
function sandboxRepo() {
  const sandbox = tempDir('package-repo-');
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

// The launcher delegates install/upgrade to install.sh, a POSIX bash script:
// the native Windows leg is not covered (Windows support is WSL or Git Bash).
const WIN32_SKIP =
  'install.sh is POSIX; Windows support is via WSL or Git Bash and is not covered by the native Windows CI leg';
const HAS_BASH = spawnSync('bash', ['--version'], { encoding: 'utf8' }).status === 0;
const BASH_SKIP =
  process.platform === 'win32'
    ? WIN32_SKIP
    : HAS_BASH
      ? false
      : 'bash is not available on this platform (install.sh is a bash script)';
const LAUNCHER = join(REPO_ROOT, 'scripts', 'dotnet-super-skills.mjs');

test('package: metadata is installable (bin, files, prepack, public access)', () => {
  const pkg = readJson('package.json');
  assert.equal(pkg.name, 'dotnet-super-skills');
  assert.equal(pkg.private, undefined, 'the package must not be private to be publishable');
  assert.deepEqual(pkg.bin, { 'dotnet-super-skills': 'scripts/dotnet-super-skills.mjs' });
  assert.deepEqual(pkg.publishConfig, { access: 'public' });
  assert.equal(pkg.scripts.prepack, 'node tools/cli.mjs adapters');
  assert.equal(pkg.scripts.test, 'node --test test/*.test.mjs');
  assert.equal(pkg.license, 'MIT');
});

test('package: files whitelist ships the skills, launcher and license material only', () => {
  const { files } = readJson('package.json');
  for (const entry of ['skills', 'shared', 'tools', 'mcp', 'adapters', 'install.sh', 'scripts', 'LICENSE', 'NOTICE', 'README.md']) {
    assert.ok(files.includes(entry), `files must include ${entry}`);
  }
  // Generated output and dev-only trees never belong in the tarball.
  for (const entry of ['test', 'docs', 'reports', '.cache', 'evals', '.github']) {
    assert.ok(!files.includes(entry), `files must not include ${entry}`);
  }
  // claude.ai refuses a plugin with files in bin/; keep the launcher elsewhere.
  assert.ok(!files.includes('bin'), 'the launcher must not live in bin/');
  assert.ok(!existsSync(join(REPO_ROOT, 'bin')), 'no bin/ directory in the repo');
});

test('package: Claude Code plugin manifests follow the official schema', () => {
  const plugin = readJson('.claude-plugin/plugin.json');
  // Only documented plugin.json fields (manifest-reference): name is the only required key.
  const allowed = new Set([
    'name', 'displayName', 'version', 'description', 'author', 'homepage', 'repository', 'license',
    'keywords', 'metadata', 'defaultEnabled', 'dependencies', 'skills', 'commands', 'agents', 'hooks',
    'mcpServers', 'outputStyles', 'experimental', 'userConfig',
  ]);
  assert.ok(typeof plugin.name === 'string' && plugin.name.length > 0);
  assert.match(plugin.name, /^[a-z0-9]+(-[a-z0-9]+)*$/, 'plugin name is kebab-case');
  assert.equal(plugin.license, readJson('package.json').license);
  assert.equal(plugin.version, readJson('package.json').version);
  for (const key of Object.keys(plugin)) assert.ok(allowed.has(key), `unknown plugin.json field: ${key}`);

  const marketplace = readJson('.claude-plugin/marketplace.json');
  assert.ok(typeof marketplace.name === 'string' && marketplace.name.length > 0);
  assert.ok(typeof marketplace.owner?.name === 'string' && marketplace.owner.name.length > 0);
  assert.ok(Array.isArray(marketplace.plugins) && marketplace.plugins.length > 0);
  const entry = marketplace.plugins.find((item) => item.name === plugin.name);
  assert.ok(entry, 'marketplace lists the plugin under the same name as plugin.json');
  assert.equal(entry.source, './', 'a plugin published from its own repository uses the root as source');
});

test('package: README documents how to install the plugin from the marketplace', () => {
  const readme = readFileSync(join(REPO_ROOT, 'README.md'), 'utf8');
  assert.match(readme, /\/plugin install dotnet-super-skills --marketplace enerBydev\/dotnet-Super-Skills/);
});

test('package: npm pack --dry-run ships the expected files and no generated junk', () => {
  const sandbox = sandboxRepo();
  // On Windows npm is a .cmd shim: spawnSync cannot resolve the bare name.
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const pack = spawnSync(npm, ['pack', '--dry-run', '--json'], { cwd: sandbox, encoding: 'utf8' });
  assert.equal(pack.status, 0, pack.stderr);
  const report = JSON.parse(pack.stdout);
  const [manifest] = Object.values(report);
  const files = manifest.files.map((file) => file.path);

  assert.ok(files.includes('package.json'), 'package.json is always packed');
  assert.ok(files.includes('scripts/dotnet-super-skills.mjs'), 'the launcher is packed');
  assert.ok(files.includes('install.sh'), 'install.sh is packed for the launcher');
  assert.ok(files.includes('LICENSE') && files.includes('NOTICE') && files.includes('README.md'));
  assert.ok(files.includes('skills/dotnet/SKILL.md'), 'canonical skills are packed');
  assert.ok(files.some((file) => file.startsWith('adapters/')), 'prepack generates the adapters into the tarball');
  assert.ok(files.includes('tools/cli.mjs'), 'the pipeline CLI is packed');
  assert.ok(files.includes('mcp/server.mjs'), 'the MCP server is packed');
  assert.ok(!files.some((file) => /^(reports|\.cache|test|evals|bin)\//.test(file)), 'no generated, dev-only or bin/ files');
  assert.ok(!files.some((file) => file.endsWith('.tgz')), 'no tarball inside the tarball');
});

test('launcher: --help documents every command and never silently does nothing', () => {
  const help = spawnSync(process.execPath, [LAUNCHER, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0, help.stderr);
  for (const command of ['install', 'upgrade', 'uninstall', 'list']) assert.match(help.stdout, new RegExp(`\\b${command}\\b`));

  const unknown = spawnSync(process.execPath, [LAUNCHER, 'wat'], { encoding: 'utf8' });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown command: wat/);

  const badOption = spawnSync(process.execPath, [LAUNCHER, 'list', '--nope'], { encoding: 'utf8' });
  assert.equal(badOption.status, 2);
  assert.match(badOption.stderr, /unknown option: --nope/);
});

test('launcher: list reports every harness target', () => {
  const result = spawnSync(process.execPath, [LAUNCHER, 'list', '--project', REPO_ROOT], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  for (const harness of ['opencode', 'claude', 'codex', 'cursor']) assert.match(result.stdout, new RegExp(`^${harness}`, 'm'));
});

/**
 * Environment with HOME and XDG_CONFIG_HOME pointed at a temp sandbox: a test
 * must never be able to read or delete the developer's real global installs.
 */
function sandboxEnv(prefix = 'package-home-') {
  const home = tempDir(prefix);
  return { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, '.config'), USERPROFILE: home };
}

test('launcher: --global says codex/cursor have no global target instead of ignoring it', () => {
  const env = sandboxEnv();
  const list = spawnSync(process.execPath, [LAUNCHER, 'list', '--global', '--project', REPO_ROOT], { encoding: 'utf8', env });
  assert.equal(list.status, 0, list.stderr);
  assert.match(list.stdout, new RegExp(`opencode\\s+.*${escapeRegExp(join(env.XDG_CONFIG_HOME, 'opencode', 'skills'))}`));
  assert.match(list.stdout, new RegExp(`claude\\s+.*${escapeRegExp(join(env.HOME, '.claude', 'skills'))}`));
  assert.match(list.stdout, /codex\s+no global target/);
  assert.match(list.stdout, /cursor\s+no global target/);

  const uninstall = spawnSync(process.execPath, [LAUNCHER, 'uninstall', '--global', '--project', REPO_ROOT], { encoding: 'utf8', env });
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.match(uninstall.stdout, /codex\s+no global target exists/);
  assert.match(uninstall.stdout, /cursor\s+no global target exists/);
});

test('launcher: install and uninstall round-trip in a sandbox', { skip: BASH_SKIP }, () => {
  const sandbox = sandboxRepo();
  const launcher = join(sandbox, 'scripts', 'dotnet-super-skills.mjs');
  const target = join(sandbox, 'target');
  const run = (...args) => spawnSync(process.execPath, [launcher, ...args], { cwd: sandbox, encoding: 'utf8' });

  const install = run('install', '--harness', 'opencode', '--project', target);
  assert.equal(install.status, 0, install.stderr);
  const skills = join(target, '.opencode', 'skills');
  assert.ok(existsSync(join(skills, '.dotnet-super-skills.json')), 'install records ownership');
  assert.match(run('list', '--harness', 'opencode', '--project', target).stdout, /opencode\s+\d+\/\d+ skills \(\d+ owned\)/);

  const uninstall = run('uninstall', '--harness', 'opencode', '--project', target);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.match(uninstall.stdout, /removed\s+opencode/);
  assert.match(run('uninstall', '--harness', 'opencode', '--project', target).stdout, /nothing to uninstall/);
});

test('launcher: uninstall keeps a user skill that shares a name with a packaged one', { skip: BASH_SKIP }, () => {
  const sandbox = sandboxRepo();
  const launcher = join(sandbox, 'scripts', 'dotnet-super-skills.mjs');
  const target = join(sandbox, 'target');
  const skills = join(target, '.opencode', 'skills');
  const run = (...args) => spawnSync(process.execPath, [launcher, ...args], { cwd: sandbox, encoding: 'utf8' });

  // The user already wrote a dotnet skill (same name as a packaged one) by hand.
  const userSkill = join(skills, 'dotnet');
  mkdirSync(userSkill, { recursive: true });
  writeFileSync(join(userSkill, 'SKILL.md'), '# my own dotnet skill\n');

  const install = run('install', '--harness', 'opencode', '--project', target);
  assert.equal(install.status, 0, install.stderr);
  // install.sh skips existing directories, so the user's file is untouched.
  assert.equal(readFileSync(join(userSkill, 'SKILL.md'), 'utf8'), '# my own dotnet skill\n');

  const uninstall = run('uninstall', '--harness', 'opencode', '--project', target);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.ok(existsSync(join(userSkill, 'SKILL.md')), 'the user skill survives');
  assert.equal(readFileSync(join(userSkill, 'SKILL.md'), 'utf8'), '# my own dotnet skill\n');
  assert.ok(!existsSync(join(skills, 'dotnet-core')), 'the packaged skills are removed');
  assert.ok(!existsSync(join(skills, '.dotnet-super-skills.json')), 'the ownership marker is removed');
});

test('launcher: uninstall refuses marker entries that escape the target directory', () => {
  const sandbox = sandboxRepo();
  const launcher = join(sandbox, 'scripts', 'dotnet-super-skills.mjs');
  const target = join(sandbox, 'target');
  const skills = join(target, '.opencode', 'skills');
  const victim = join(target, 'victim');
  mkdirSync(skills, { recursive: true });
  mkdirSync(victim, { recursive: true });
  writeFileSync(join(victim, 'keep.txt'), 'must survive\n');
  // A marker forged or corrupted by hand: both entries point outside skills/.
  writeFileSync(
    join(skills, '.dotnet-super-skills.json'),
    `${JSON.stringify({ package: 'dotnet-super-skills', version: 1, entries: ['../../victim', victim] }, null, 2)}\n`,
  );

  const uninstall = spawnSync(process.execPath, [launcher, 'uninstall', '--harness', 'opencode', '--project', target], { encoding: 'utf8' });
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.match(uninstall.stderr, /ignoring unsafe entry.*\.\.\/\.\.\/victim/);
  assert.match(uninstall.stderr, /ignoring unsafe entry.*victim/);
  assert.ok(existsSync(join(victim, 'keep.txt')), 'the escaped directory is never deleted');
  assert.equal(readFileSync(join(victim, 'keep.txt'), 'utf8'), 'must survive\n');
  assert.ok(!existsSync(join(skills, '.dotnet-super-skills.json')), 'the marker is dropped after the uninstall');
});
