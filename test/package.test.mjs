import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT, tempDir } from './helpers.mjs';

function readJson(rel) {
  return JSON.parse(readFileSync(join(REPO_ROOT, rel), 'utf8'));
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

// bash is required by install.sh, which the bin delegates to; Windows only has it with Git Bash/WSL.
const HAS_BASH = spawnSync('bash', ['--version'], { encoding: 'utf8' }).status === 0;
const BIN = join(REPO_ROOT, 'bin', 'dotnet-super-skills.mjs');

test('package: metadata is installable (bin, files, prepack, public access)', () => {
  const pkg = readJson('package.json');
  assert.equal(pkg.name, 'dotnet-super-skills');
  assert.equal(pkg.private, undefined, 'the package must not be private to be publishable');
  assert.deepEqual(pkg.bin, { 'dotnet-super-skills': 'bin/dotnet-super-skills.mjs' });
  assert.deepEqual(pkg.publishConfig, { access: 'public' });
  assert.equal(pkg.scripts.prepack, 'node tools/cli.mjs adapters');
  assert.equal(pkg.scripts.test, 'node --test test/*.test.mjs');
  assert.equal(pkg.license, 'MIT');
});

test('package: files whitelist ships the skills, launcher and license material only', () => {
  const { files } = readJson('package.json');
  for (const entry of ['skills', 'shared', 'tools', 'mcp', 'adapters', 'install.sh', 'bin', 'LICENSE', 'NOTICE', 'README.md']) {
    assert.ok(files.includes(entry), `files must include ${entry}`);
  }
  // Generated output and dev-only trees never belong in the tarball.
  for (const entry of ['test', 'docs', 'reports', '.cache', 'evals', '.github']) {
    assert.ok(!files.includes(entry), `files must not include ${entry}`);
  }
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

test('package: npm pack --dry-run ships the expected files and no generated junk', () => {
  const sandbox = sandboxRepo();
  const pack = spawnSync('npm', ['pack', '--dry-run', '--json'], { cwd: sandbox, encoding: 'utf8' });
  assert.equal(pack.status, 0, pack.stderr);
  const report = JSON.parse(pack.stdout);
  const [manifest] = Object.values(report);
  const files = manifest.files.map((file) => file.path);

  assert.ok(files.includes('package.json'), 'package.json is always packed');
  assert.ok(files.includes('bin/dotnet-super-skills.mjs'), 'the launcher is packed');
  assert.ok(files.includes('install.sh'), 'install.sh is packed for the launcher');
  assert.ok(files.includes('LICENSE') && files.includes('NOTICE') && files.includes('README.md'));
  assert.ok(files.includes('skills/dotnet/SKILL.md'), 'canonical skills are packed');
  assert.ok(files.some((file) => file.startsWith('adapters/')), 'prepack generates the adapters into the tarball');
  assert.ok(files.includes('tools/cli.mjs'), 'the pipeline CLI is packed');
  assert.ok(files.includes('mcp/server.mjs'), 'the MCP server is packed');
  assert.ok(!files.some((file) => /^(reports|\.cache|test|evals)\//.test(file)), 'no generated or dev-only files');
  assert.ok(!files.some((file) => file.endsWith('.tgz')), 'no tarball inside the tarball');
});

test('bin: --help documents every command and never silently does nothing', () => {
  const help = spawnSync(process.execPath, [BIN, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0, help.stderr);
  for (const command of ['install', 'upgrade', 'uninstall', 'list']) assert.match(help.stdout, new RegExp(`\\b${command}\\b`));

  const unknown = spawnSync(process.execPath, [BIN, 'wat'], { encoding: 'utf8' });
  assert.equal(unknown.status, 2);
  assert.match(unknown.stderr, /unknown command: wat/);

  const badOption = spawnSync(process.execPath, [BIN, 'list', '--nope'], { encoding: 'utf8' });
  assert.equal(badOption.status, 2);
  assert.match(badOption.stderr, /unknown option: --nope/);
});

test('bin: list reports every harness target', () => {
  const result = spawnSync(process.execPath, [BIN, 'list', '--project', REPO_ROOT], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  for (const harness of ['opencode', 'claude', 'codex', 'cursor']) assert.match(result.stdout, new RegExp(`^${harness}`, 'm'));
});

test('bin: install and uninstall round-trip in a sandbox', { skip: HAS_BASH ? false : 'bash is not available on this platform (install.sh is a bash script)' }, () => {
  const sandbox = sandboxRepo();
  const bin = join(sandbox, 'bin', 'dotnet-super-skills.mjs');
  const target = join(sandbox, 'target');
  const run = (...args) => spawnSync(process.execPath, [bin, ...args], { cwd: sandbox, encoding: 'utf8' });

  const install = run('install', '--harness', 'opencode', '--project', target);
  assert.equal(install.status, 0, install.stderr);
  assert.match(run('list', '--harness', 'opencode', '--project', target).stdout, /opencode\s+\d+\/\d+ skills/);

  const uninstall = run('uninstall', '--harness', 'opencode', '--project', target);
  assert.equal(uninstall.status, 0, uninstall.stderr);
  assert.match(uninstall.stdout, /removed\s+opencode/);
  assert.match(run('uninstall', '--harness', 'opencode', '--project', target).stdout, /nothing to uninstall/);
});
