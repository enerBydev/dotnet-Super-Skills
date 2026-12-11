import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogger } from '../tools/lib/logger.mjs';
import { createMetrics } from '../tools/lib/metrics.mjs';

/** Repository root, resolved from this file (works from any cwd). */
export const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Isolated temp dir, preferring /tmp/opencode when available (POSIX-only path). */
export function tempDir(prefix = 'dss-') {
  const base = process.platform !== 'win32' && existsSync('/tmp/opencode') ? '/tmp/opencode' : tmpdir();
  return mkdtempSync(join(base, prefix));
}

export function write(root, rel, content) {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

/** Command context with a silent logger and fresh metrics. */
export function ctx(root, args = {}) {
  return { root, args, log: createLogger('test', { stream: null }), metrics: createMetrics() };
}

/** Run a command and capture the process exit code without leaking it. */
export async function exitCodeOf(fn) {
  const previous = process.exitCode;
  process.exitCode = 0;
  try {
    await fn();
    return process.exitCode ?? 0;
  } finally {
    process.exitCode = previous ?? 0;
  }
}
