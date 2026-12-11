#!/usr/bin/env node
// Offline distribution: assemble a self-contained bundle (adapters + skills +
// shared + tools + install.sh) and produce a tarball, SHA256SUMS and an
// optional detached GPG signature of SHA256SUMS.
//
// Reproducibility: the file list is sorted, tar is invoked with a pinned mtime
// (SOURCE_DATE_EPOCH or 1980-01-01), owner/group 0, numeric ids and the GNU
// format, file modes are normalized (install.sh stays 0755) and tar pipes the
// archive through gzip, whose header mtime is zero for a pipe. Identical file
// contents therefore produce identical bytes with the same GNU tar/gzip.
// What makes it NON-reproducible: tar stores each entry's mtime unless
// --mtime pins it (we pin it), file contents that embed a version or are
// regenerated differently, and different tar/gzip implementations (bsdtar
// rejects --mtime/--owner; gzip versions may compress differently). Extract
// with any tar: only creation needs GNU tar.
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as adapters from './commands/adapters.mjs';
import { parseArgs } from './lib/cli-args.mjs';
import { walkFiles } from './lib/files.mjs';
import { defaultExec } from './lib/git-log.mjs';
import { createLogger } from './lib/logger.mjs';
import { sha256 } from './lib/manifest.mjs';
import { createMetrics } from './lib/metrics.mjs';
import { findRepoRoot } from './lib/repo.mjs';

/** This package checkout: adapters are only ever generated here (see adapters.assertPackageRoot). */
const PACKAGE_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Files copied from the repo root into the offline bundle. */
export const BUNDLE_FILES = ['install.sh', 'LICENSE', 'NOTICE', 'package.json'];
/**
 * Trees copied into the offline bundle. `tools/` and `package.json` are not
 * optional: install.sh runs `node tools/cli.mjs adapters`, and cli.mjs resolves
 * the repo root by finding package.json + skills/.
 */
export const BUNDLE_DIRS = ['adapters', 'skills', 'shared', 'tools'];
/** 1980-01-01T00:00:00Z: a tar-friendly floor used when SOURCE_DATE_EPOCH is unset. */
export const PINNED_MTIME = 315532800;

/** Version from package.json (the single source of the release version). */
export function readVersion(root) {
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (!pkg.version) throw new Error('package.json has no version');
  return String(pkg.version);
}

/** Archive mtime: SOURCE_DATE_EPOCH when it is a plain epoch, else PINNED_MTIME. */
export function pinnedMtime(env = process.env) {
  const raw = env.SOURCE_DATE_EPOCH;
  return raw && /^\d+$/.test(raw) ? Number(raw) : PINNED_MTIME;
}

/** Short offline instructions shipped as README.md inside the bundle. */
export function offlineReadme(version) {
  return [
    '# dotnet-Super-Skills - bundle offline',
    '',
    `Versión ${version}. Autocontenido: no necesita red.`,
    '',
    '## Verificar',
    '',
    'Desde el directorio que contiene el tarball:',
    '',
    '```bash',
    'sha256sum -c SHA256SUMS',
    'gpg --verify SHA256SUMS.asc SHA256SUMS   # solo si el release trae firma',
    '```',
    '',
    '## Instalar',
    '',
    '```bash',
    `tar -xzf dotnet-super-skills-offline-${version}.tar.gz`,
    `cd dotnet-super-skills-offline-${version}`,
    './install.sh --harness all --project /ruta/a/tu/proyecto',
    '```',
    '',
    'Harnesses: `opencode`, `claude`, `codex`, `cursor` o `all`. Usa',
    '`--global` (opencode/claude) o `--project DIR` para elegir el destino.',
    'Ejecuta `install.sh` desde dentro del directorio extraído.',
    '',
    'Requisitos: bash y Node.js >= 20. `install.sh` regenera los adaptadores',
    'en local con `tools/cli.mjs`; no descarga nada.',
    '',
    'Contenido: `adapters/`, `skills/`, `shared/`, `tools/`, `package.json`,',
    '`install.sh`, este README, `LICENSE` y `NOTICE`.',
    '',
    'Guía completa: `docs/public/OFFLINE-INSTALL.md` en el repositorio.',
    '',
  ].join('\n');
}

/**
 * Ensure adapters exist and assemble dist/offline/dotnet-super-skills-offline-<version>/.
 * Returns { bundleDir, version, files }. FILE-MANIFEST.md is deliberately not
 * shipped: it inventories the repository (test/, evals/, docs/) and `audit`
 * would fail inside the bundle.
 */
export async function assembleBundle(ctx) {
  const { root, log, metrics } = ctx;
  const version = readVersion(root);
  // The adapters generator refuses to run outside the package checkout, so
  // generate there even when bundling a copy, and source adapters/ from it.
  await adapters.run({ ...ctx, root: PACKAGE_ROOT });
  const adaptersDir = join(PACKAGE_ROOT, 'adapters');

  for (const dir of BUNDLE_DIRS) {
    const source = dir === 'adapters' ? adaptersDir : join(root, dir);
    if (!existsSync(source)) throw new Error(`offline bundle input missing: ${dir}/`);
  }
  for (const file of BUNDLE_FILES) {
    if (!existsSync(join(root, file))) throw new Error(`offline bundle input missing: ${file}`);
  }

  const bundleDir = join(root, 'dist', 'offline', `dotnet-super-skills-offline-${version}`);
  rmSync(bundleDir, { recursive: true, force: true });
  mkdirSync(bundleDir, { recursive: true });
  for (const dir of BUNDLE_DIRS) {
    cpSync(dir === 'adapters' ? adaptersDir : join(root, dir), join(bundleDir, dir), { recursive: true });
  }
  for (const file of BUNDLE_FILES) copyFileSync(join(root, file), join(bundleDir, file));
  writeFileSync(join(bundleDir, 'README.md'), offlineReadme(version));

  // Normalize modes so the archive does not depend on the caller's umask.
  const files = walkFiles(bundleDir)
    .map((abs) => relative(bundleDir, abs).split(sep).join('/'))
    .sort();
  for (const rel of files) chmodSync(join(bundleDir, rel), rel === 'install.sh' ? 0o755 : 0o644);

  metrics?.gauge('offline_files', files.length);
  log.info('package.bundle', { msg: `${bundleDir} (${files.length} files)` });
  return { bundleDir, version, files };
}

/** Create the tar.gz from the sorted bundle file list. tar is injectable (ctx.exec). */
export function createTarball({ offlineDir, bundleName, tarPath, exec = defaultExec, mtime = pinnedMtime() }) {
  const list = walkFiles(join(offlineDir, bundleName))
    .map((abs) => relative(offlineDir, abs).split(sep).join('/'))
    .sort();
  const listFile = join(offlineDir, `.${bundleName}.files`);
  writeFileSync(listFile, list.join('\n') + '\n');
  try {
    const result = exec(
      'tar',
      ['-czf', tarPath, '-C', offlineDir, `--mtime=@${mtime}`, '--owner=0', '--group=0', '--numeric-owner', '--format=gnu', '-T', listFile],
      { cwd: offlineDir },
    );
    if (result.status !== 0) throw new Error(`tar failed (${result.status}): ${String(result.stderr ?? '').trim()}`);
  } finally {
    rmSync(listFile, { force: true });
  }
  return { tarPath, files: list.length };
}

/** Write `<sha256>  <tar name>` (sha256sum -c compatible) and return the hash. */
export function writeChecksums({ tarPath, sumsPath }) {
  const hash = sha256(readFileSync(tarPath));
  writeFileSync(sumsPath, `${hash}  ${basename(tarPath)}\n`);
  return hash;
}

/**
 * Detached armored signature of SHA256SUMS when --sign was passed AND gpg plus
 * a secret key are available. Otherwise prints SKIP with the reason and
 * returns null: a signature is never faked. A gpg failure with a key present
 * is a real error and throws.
 */
export function signChecksums({ sumsPath, ascPath, exec = defaultExec, log, enabled = false }) {
  if (!enabled) return null;
  const skip = (reason) => {
    log?.info('package.sign.skip', { msg: `SKIP GPG signature: ${reason}` });
    return null;
  };
  const version = exec('gpg', ['--version']);
  if (version.status !== 0) return skip('gpg not installed');
  const keys = exec('gpg', ['--list-secret-keys', '--with-colons']);
  if (keys.status !== 0) return skip('gpg cannot list secret keys');
  const hasKey = String(keys.stdout ?? '')
    .split('\n')
    .some((line) => line.startsWith('sec:'));
  if (!hasKey) return skip('no GPG secret key in the keyring');

  const sign = exec('gpg', ['--batch', '--yes', '--armor', '--detach-sign', '--output', ascPath, sumsPath]);
  if (sign.status !== 0) throw new Error(`gpg signing failed (${sign.status}): ${String(sign.stderr ?? '').trim()}`);
  if (!existsSync(ascPath)) throw new Error('gpg reported success but wrote no signature');  log?.info('package.sign', { msg: basename(ascPath) });
  return ascPath;
}

/** Full command: bundle, tarball, checksums, optional signature. */
export async function run(ctx) {
  const { root, args = {}, log, metrics } = ctx;
  const exec = ctx.exec ?? defaultExec;
  const { bundleDir, version } = await assembleBundle(ctx);

  const dist = join(root, 'dist');
  const tarPath = join(dist, `dotnet-super-skills-offline-${version}.tar.gz`);
  const sumsPath = join(dist, 'SHA256SUMS');
  const ascPath = `${sumsPath}.asc`;
  // Never leave a stale signature next to fresh checksums: it would be
  // attached to the release as if it signed this tarball.
  rmSync(tarPath, { force: true });
  rmSync(sumsPath, { force: true });
  rmSync(ascPath, { force: true });

  createTarball({ offlineDir: dirname(bundleDir), bundleName: basename(bundleDir), tarPath, exec });
  const hash = writeChecksums({ tarPath, sumsPath });
  const signature = signChecksums({ sumsPath, ascPath, exec, log, enabled: Boolean(args.sign) });

  metrics?.gauge('offline_tarball_bytes', readFileSync(tarPath).length);
  metrics?.gauge('offline_signed', signature ? 1 : 0);
  log.info('package.written', { msg: `${tarPath} (sha256 ${hash.slice(0, 12)}..., ${signature ? 'signed' : 'unsigned'})` });
  return { bundleDir, version, tarPath, sumsPath, ascPath: signature, sha256: hash };
}

async function main() {
  const root = findRepoRoot();
  const args = parseArgs(process.argv.slice(2));
  const log = createLogger('package');
  try {
    const result = await run({ root, args, log, metrics: createMetrics() });
    console.log(`offline package: ${relative(root, result.tarPath)}`);
    console.log(`checksums: ${relative(root, result.sumsPath)}`);
    console.log(result.ascPath ? `signature: ${relative(root, result.ascPath)}` : 'signature: SKIP');
  } catch (error) {
    log.error('package.failed', { msg: error.message });
    if (process.env.DOTNET_SKILLS_DEBUG) console.error(error.stack);
    process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
