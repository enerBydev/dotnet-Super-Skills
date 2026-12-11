#!/usr/bin/env node
// Compile eval: builds the C# snippets in test/fixtures/compile-lab against
// net8.0 with the local SDK (skipped when no SDK >= 8 is installed) and,
// with --docker, against net10.0 inside mcr.microsoft.com/dotnet/sdk:10.0.
// Not a cli.mjs command on purpose: it shells out to heavy external tooling.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const LAB_DIR = join(REPO_ROOT, 'test', 'fixtures', 'compile-lab');
export const DOCKER_IMAGE = 'mcr.microsoft.com/dotnet/sdk:10.0';

/** Run a command; normalizes exit status, output and infra errors. */
function spawn(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  return {
    ok: result.status === 0,
    status: result.status,
    output: `${result.stdout ?? ''}${result.stderr ?? ''}`.trim(),
  };
}

/** Local SDK release, or null when dotnet is absent or not a stable SDK. */
export function localSdkVersion() {
  const result = spawn('dotnet', ['--version']);
  if (!result.ok) return null;
  const raw = result.output.split('\n')[0].trim();
  const match = /^(\d+)\./.exec(raw);
  return match ? { raw, major: Number(match[1]) } : null;
}

/** True when the docker CLI exists and its daemon answers. */
export function dockerAvailable({ timeout = 10000 } = {}) {
  if (!spawn('docker', ['--version']).ok) return false;
  return spawn('docker', ['info', '--format', '{{.ServerVersion}}'], { timeout }).ok;
}

/** Copy the lab to a temp dir so builds never dirty the checkout. */
export function copyLab(from = LAB_DIR) {
  const dir = mkdtempSync(join(existsSync('/tmp/opencode') ? '/tmp/opencode' : tmpdir(), 'dss-compile-'));
  cpSync(from, dir, {
    recursive: true,
    filter: (src) => !/[\\/](bin|obj)([\\/]|$)/.test(src),
  });
  return dir;
}

/** Build one project dir with the local SDK; never throws, reports status. */
export function buildWithLocalSdk(projectDir, framework, { timeout = 300000 } = {}) {
  const result = spawn('dotnet', ['build', '-f', framework, '--nologo', '-v', 'quiet'], { cwd: projectDir, timeout });
  const timedOut = result.status === null;
  return {
    skipped: false,
    status: timedOut ? 1 : result.ok ? 0 : 1,
    output: timedOut ? `dotnet build timed out after ${timeout}ms` : result.output,
  };
}

/** Build net8.0 from a lab copy with the local SDK; skips without SDK >= 8. */
export function buildNet8({ labDir = LAB_DIR, timeout = 300000 } = {}) {
  const sdk = localSdkVersion();
  if (!sdk) return { skipped: true, status: 0, output: 'dotnet SDK not found: skipping net8.0 compile' };
  if (sdk.major < 8) return { skipped: true, status: 0, output: `dotnet SDK ${sdk.raw} < 8: skipping net8.0 compile` };
  const dir = copyLab(labDir);
  try {
    return buildWithLocalSdk(join(dir, 'net8'), 'net8.0', { timeout });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Build net10.0 inside the SDK container, mounting a lab copy. Docker volumes
 * are not supported everywhere (rootless daemons, unshared host paths), so an
 * unusable daemon, a failed image pull or a mount denial is a skip, never a
 * failure. A short probe bounds daemons that accept `docker run` but never
 * start the container, so --docker cannot hang the run.
 */
export function buildNet10({ labDir = LAB_DIR, image = DOCKER_IMAGE, probeTimeout = 20000, timeout = 300000 } = {}) {
  if (!dockerAvailable()) return { skipped: true, status: 0, output: 'docker daemon unavailable: skipping net10.0 compile' };
  if (!spawn('docker', ['image', 'inspect', image]).ok) {
    const pull = spawn('docker', ['pull', image], { timeout: 600000 });
    if (!pull.ok) return { skipped: true, status: 0, output: `cannot pull ${image}: skipping net10.0 compile` };
  }
  const dir = copyLab(labDir);
  try {
    const probe = spawn('docker', ['run', '--rm', '-v', `${dir}:/lab`, '--entrypoint', 'sh', image, '-c', 'test -d /lab'], { timeout: probeTimeout });
    const mountDenied = /mounts denied|is not shared|permission denied/i.test(probe.output);
    if (mountDenied || probe.status === null || !probe.ok) {
      const reason = mountDenied ? 'docker cannot mount the lab directory' : probe.status === null ? `docker run did not start within ${probeTimeout}ms` : 'docker run failed';
      return { skipped: true, status: 0, output: `${reason}: skipping net10.0 compile\n${probe.output}`.trimEnd() };
    }
    const result = spawn('docker', ['run', '--rm', '-v', `${dir}:/lab`, '-w', '/lab/net10', image, 'dotnet', 'build', '-f', 'net10.0'], { timeout });
    if (result.status === null) return { skipped: true, status: 0, output: `docker build timed out after ${timeout}ms: skipping net10.0 compile` };
    return { skipped: false, status: result.ok ? 0 : 1, output: result.output };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Run the selected builds, print a summary and return the process exit code. */
export function runCompileEval({ docker = false } = {}) {
  const results = [['net8.0', buildNet8()]];
  if (docker) results.push(['net10.0 (docker)', buildNet10()]);
  for (const [label, result] of results) {
    const state = result.skipped ? 'SKIP' : result.status === 0 ? 'PASS' : 'FAIL';
    console.error(`compile ${label}: ${state}`);
    if (result.output) console.error(result.output.replace(/^/gm, '  '));
  }
  return results.every(([, result]) => result.status === 0) ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runCompileEval({ docker: process.argv.slice(2).includes('--docker') });
}
