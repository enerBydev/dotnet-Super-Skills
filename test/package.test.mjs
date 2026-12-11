import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { assembleBundle, createTarball, pinnedMtime, readVersion, run } from '../tools/package.mjs';
import { sha256 } from '../tools/lib/manifest.mjs';
import { ctx, tempDir, write } from './helpers.mjs';

const TAR_VERSION = spawnSync('tar', ['--version'], { encoding: 'utf8' });
const HAS_GNU_TAR = TAR_VERSION.status === 0 && /GNU tar/.test(TAR_VERSION.stdout ?? '');

function ok(stdout = '') {
  return { status: 0, stdout, stderr: '' };
}

function fail(stderr = '') {
  return { status: 1, stdout: '', stderr };
}

/**
 * Fake exec: tar writes deterministic bytes, gpg answers by subcommand. Every
 * call is recorded so tests can assert what was invoked and how.
 */
function fakeExec({ gpg = true, key = false, signStatus = 0 } = {}) {
  const exec = (command, args) => {
    exec.calls.push([command, ...args]);
    if (command === 'tar') {
      exec.tarArgs = args;
      const listFile = args[args.indexOf('-T') + 1];
      exec.tarList = readFileSync(listFile, 'utf8').trim().split('\n');
      writeFileSync(args[args.indexOf('-czf') + 1], 'fake tarball bytes\n');
      return ok();
    }
    if (command === 'gpg') {
      if (args[0] === '--version') return gpg ? ok('gpg (GnuPG) 2.4.4\n') : fail('gpg: command not found');
      if (args[0] === '--list-secret-keys') return ok(key ? 'sec:u:3072:1:ABC:...:u:::escaESCA:::+:::23::0:\nuid:u:::::...::Maintainer <release@example.com>:\n' : '');
      if (args.includes('--detach-sign')) {
        if (signStatus !== 0) return fail('gpg: signing failed: No secret key');
        writeFileSync(args[args.indexOf('--output') + 1], '-----BEGIN PGP SIGNATURE-----\nfake\n-----END PGP SIGNATURE-----\n');
        return ok();
      }
    }
    return fail(`unexpected command: ${command} ${args.join(' ')}`);
  };
  exec.calls = [];
  return exec;
}

/** Minimal repo that satisfies what the bundle and adapters need. */
function sandbox(version = '9.9.9') {
  const root = tempDir('package-');
  write(root, 'package.json', JSON.stringify({ name: 'dotnet-super-skills', version }));
  write(root, 'install.sh', '#!/usr/bin/env bash\necho install\n');
  write(root, 'LICENSE', 'MIT\n');
  write(root, 'NOTICE', 'notice\n');
  write(root, 'shared/sources.yaml', 'sources: []\n');
  write(root, 'tools/cli.mjs', '// cli\n');
  for (const skill of ['dotnet', 'dotnet-core']) {
    write(root, `skills/${skill}/SKILL.md`, `---\nname: ${skill}\ndescription: demo skill for package tests\n---\n# ${skill}\n`);
  }
  write(root, 'skills/dotnet-core/references/async.md', '---\ntitle: async\nsources: [https://learn.microsoft.com/dotnet/]\nlast_verified: "2026-12-08"\nlicense: CC-BY-4.0\n---\nbody\n');
  return root;
}

test('package: bundle ships adapters, skills, shared, tools, install.sh, README, LICENSE and NOTICE', async () => {
  const root = sandbox('1.2.3');
  const { bundleDir, version, files } = await assembleBundle(ctx(root));

  assert.equal(version, '1.2.3');
  assert.equal(bundleDir, join(root, 'dist', 'offline', 'dotnet-super-skills-offline-1.2.3'));
  for (const rel of [
    'adapters/opencode/skills/dotnet-core/SKILL.md',
    'adapters/claude/skills/dotnet/SKILL.md',
    'adapters/codex/AGENTS.md',
    'adapters/cursor/rules/dotnet-core.mdc',
    'skills/dotnet/SKILL.md',
    'skills/dotnet-core/references/async.md',
    'shared/sources.yaml',
    'tools/cli.mjs',
    'install.sh',
    'README.md',
    'LICENSE',
    'NOTICE',
    'package.json',
  ]) {
    assert.ok(files.includes(rel), `bundle must include ${rel}`);
  }
  // FILE-MANIFEST.md inventories the repo (test/, evals/, docs/), not the bundle.
  assert.ok(!files.includes('FILE-MANIFEST.md'));

  const readme = readFileSync(join(bundleDir, 'README.md'), 'utf8');
  assert.match(readme, /sha256sum -c SHA256SUMS/);
  assert.match(readme, /gpg --verify SHA256SUMS\.asc SHA256SUMS/);
  assert.match(readme, /tar -xzf dotnet-super-skills-offline-1\.2\.3\.tar\.gz/);
  assert.match(readme, /\.\/install\.sh --harness all/);
  assert.match(readme, /Autocontenido: no necesita red/);

  if (process.platform !== 'win32') {
    assert.equal(statSync(join(bundleDir, 'install.sh')).mode & 0o777, 0o755, 'install.sh must stay executable');
    assert.equal(statSync(join(bundleDir, 'README.md')).mode & 0o777, 0o644, 'modes are normalized');
  }
});

test('package: version from package.json names the tarball and the checksum matches it', async () => {
  const root = sandbox('9.9.9');
  assert.equal(readVersion(root), '9.9.9');
  const exec = fakeExec();
  const result = await run({ ...ctx(root), exec });

  assert.equal(basename(result.tarPath), 'dotnet-super-skills-offline-9.9.9.tar.gz');
  const expected = sha256(readFileSync(result.tarPath));
  assert.equal(result.sha256, expected);
  assert.equal(readFileSync(result.sumsPath, 'utf8'), `${expected}  dotnet-super-skills-offline-9.9.9.tar.gz\n`);
  // sha256sum -c format: hash, two spaces, file name relative to the sums file.
  assert.match(readFileSync(result.sumsPath, 'utf8'), /^[0-9a-f]{64} {2}\S+\.tar\.gz\n$/);
});

test('package: tar gets a sorted file list and reproducible flags', () => {
  const root = tempDir('package-tar-');
  const offlineDir = join(root, 'offline');
  write(root, 'offline/bundle/b.txt', 'b');
  write(root, 'offline/bundle/a/z.txt', 'z');
  const exec = fakeExec();

  createTarball({ offlineDir, bundleName: 'bundle', tarPath: join(root, 'out.tar.gz'), exec, mtime: 12345 });

  assert.deepEqual(exec.tarList, ['bundle/a/z.txt', 'bundle/b.txt']);
  for (const flag of ['--mtime=@12345', '--owner=0', '--group=0', '--numeric-owner', '--format=gnu', '-czf']) {
    assert.ok(exec.tarArgs.includes(flag), `tar must receive ${flag}`);
  }
  assert.ok(!existsSync(join(offlineDir, '.bundle.files')), 'the file list is transient');
});

test('package: archive mtime is pinned and honors SOURCE_DATE_EPOCH', () => {
  assert.equal(pinnedMtime({}), 315532800);
  assert.equal(pinnedMtime({ SOURCE_DATE_EPOCH: '1700000000' }), 1700000000);
  assert.equal(pinnedMtime({ SOURCE_DATE_EPOCH: 'not-a-number' }), 315532800);
});

test('package: --sign prints SKIP and writes no .asc when gpg is unavailable', async () => {
  const root = sandbox();
  const context = ctx(root, { sign: true });
  const result = await run({ ...context, exec: fakeExec({ gpg: false }) });

  assert.equal(result.ascPath, null);
  assert.ok(!existsSync(join(root, 'dist', 'SHA256SUMS.asc')));
  const skip = context.log.records.find((record) => record.event === 'package.sign.skip');
  assert.ok(skip, 'the skip must be logged');
  assert.match(skip.msg, /gpg not installed/);
});

test('package: --sign prints SKIP when gpg has no secret key', async () => {
  const root = sandbox();
  const context = ctx(root, { sign: true });
  const result = await run({ ...context, exec: fakeExec({ key: false }) });

  assert.equal(result.ascPath, null);
  assert.ok(!existsSync(join(root, 'dist', 'SHA256SUMS.asc')));
  const skip = context.log.records.find((record) => record.event === 'package.sign.skip');
  assert.match(skip.msg, /no GPG secret key/);
});

test('package: --sign creates a detached armored signature when a key is available', async () => {
  const root = sandbox();
  const exec = fakeExec({ key: true });
  const result = await run({ ...ctx(root, { sign: true }), exec });

  assert.equal(result.ascPath, join(root, 'dist', 'SHA256SUMS.asc'));
  assert.match(readFileSync(result.ascPath, 'utf8'), /^-----BEGIN PGP SIGNATURE-----/);
  const signCall = exec.calls.find(([command, ...args]) => command === 'gpg' && args.includes('--detach-sign'));
  assert.ok(signCall, 'gpg must be asked to detach-sign');
  assert.ok(signCall.includes('--armor'), 'the signature must be armored for a release asset');
  assert.equal(signCall[signCall.indexOf('--output') + 1], result.ascPath);
  assert.ok(signCall.includes(result.sumsPath), 'the signature must cover SHA256SUMS');
});

test('package: a gpg failure with a key present fails instead of faking a signature', async () => {
  const root = sandbox();
  await assert.rejects(
    () => run({ ...ctx(root, { sign: true }), exec: fakeExec({ key: true, signStatus: 1 }) }),
    /gpg signing failed/,
  );
  assert.ok(!existsSync(join(root, 'dist', 'SHA256SUMS.asc')));
});

test('package: a stale .asc never survives an unsigned rebuild', async () => {
  const root = sandbox();
  write(root, 'dist/SHA256SUMS.asc', 'old signature for an old tarball\n');
  const result = await run({ ...ctx(root), exec: fakeExec() });

  assert.equal(result.ascPath, null);
  assert.ok(!existsSync(join(root, 'dist', 'SHA256SUMS.asc')));
});

test('package: real GNU tar archives are byte-identical across runs', { skip: HAS_GNU_TAR ? false : 'GNU tar is not available on this platform' }, async () => {
  const root = sandbox();
  const { bundleDir } = await assembleBundle(ctx(root));
  const offlineDir = join(root, 'dist', 'offline');
  const tarPath = join(root, 'dist', 'offline.tar.gz');

  createTarball({ offlineDir, bundleName: basename(bundleDir), tarPath, mtime: 315532800 });
  const first = sha256(readFileSync(tarPath));
  createTarball({ offlineDir, bundleName: basename(bundleDir), tarPath, mtime: 315532800 });
  const second = sha256(readFileSync(tarPath));

  assert.equal(first, second, 'pinned mtimes and a sorted list must make the archive reproducible');
  const listing = spawnSync('tar', ['-tzf', tarPath], { encoding: 'utf8' });
  assert.equal(listing.status, 0, listing.stderr);
  assert.match(listing.stdout, /install\.sh/);
  assert.match(listing.stdout, /adapters\/opencode\/skills\/dotnet-core\/SKILL\.md/);
});
