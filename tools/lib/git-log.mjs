import { spawnSync } from 'node:child_process';

// Thin, injectable wrapper around `git log` for the weekly digest.
// exec has spawnSync's shape: ({ status, stdout, stderr }) => ...
// Tests pass a fake exec; production uses spawnSync.

export function defaultExec(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

const FIELD = '\u0000';
// %x00 is git's escape for NUL: the literal byte cannot be passed in argv.
const FORMAT = ['%H', '%ad', '%an', '%s'].join('%x00');

/** Parse `git log --format=%H%x00%ad%x00%an%x00%s --date=short` output. */
export function parseGitLog(raw) {
  return String(raw)
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => {
      const [hash, date, author, subject] = line.split(FIELD);
      return { hash, shortHash: hash?.slice(0, 7) ?? '', date, author, subject };
    });
}

/**
 * Commits touching `paths` since a date (git accepts `--since=7 days ago` or an
 * ISO date). Returns [] when the path has no history or git fails.
 */
export function gitLog({ cwd, since, paths = [], exec = defaultExec, limit = 50 }) {
  const args = ['log', `--since=${since}`, `--date=short`, `--format=${FORMAT}`, `-n`, String(limit)];
  if (paths.length) args.push('--', ...paths);
  const result = exec('git', args, { cwd });
  if (result.status !== 0) return [];
  return parseGitLog(result.stdout);
}
