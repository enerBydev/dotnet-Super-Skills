import { spawnSync } from 'node:child_process';

/** Harnesses with an adapter in this repo, in preference order for `any`. */
export const HARNESSES = ['opencode', 'claude', 'codex'];

/**
 * How to ask each CLI to run one prompt non-interactively.
 *
 * Nothing here is trusted blindly: a subcommand is only used after
 * `<cli> <subcommand> --help` succeeds, and a flag is only passed when it
 * appears in that help text. If a CLI renames something, discovery drops the
 * flag (the run still happens) instead of inventing an argument the CLI would
 * reject. `flags` entries are alternatives: the first one present wins.
 */
const PROFILES = {
  opencode: { subcommand: 'run', flags: [['--auto']] },
  claude: { subcommand: null, flags: [['-p', '--print']] },
  codex: { subcommand: 'exec', flags: [['--skip-git-repo-check']] },
};

const HELP_TIMEOUT = 15000;

function isSafeName(name) {
  return typeof name === 'string' && /^[a-z0-9_-]+$/i.test(name);
}

/**
 * Resolve a harness CLI on PATH with `command -v`. Returns its path or null:
 * a missing CLI is a normal state, never an error.
 */
export function findHarnessCli(harness, { env = process.env } = {}) {
  if (!isSafeName(harness)) return null;
  const result = spawnSync('sh', ['-c', `command -v ${harness}`], { encoding: 'utf8', env, timeout: HELP_TIMEOUT });
  if (result.error || result.status !== 0) return null;
  const first = String(result.stdout ?? '')
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean);
  return first ?? null;
}

/** Run `<cli> [...args] --help`; null when the CLI is missing or rejects it. */
function readHelp(cli, args = [], { env = process.env, timeout = HELP_TIMEOUT } = {}) {
  const result = spawnSync(cli, [...args, '--help'], { encoding: 'utf8', env, timeout });
  if (result.error || result.status !== 0) return null;
  return `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
}

/** Word-boundary match so `-p` matches "-p, --print" but not "--profile". */
function mentionsFlag(help, flag) {
  const escaped = flag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[\\s,=(])${escaped}([\\s,=)]|$)`).test(help);
}

/**
 * Discover how to run one prompt for a harness by asking its own help.
 * Returns { harness, cli, args, reason }: args is null when it cannot run.
 */
export function discoverInvocation(harness, { cli, env = process.env, timeout = HELP_TIMEOUT } = {}) {
  const profile = PROFILES[harness];
  const command = cli ?? findHarnessCli(harness, { env });
  if (!command) return { harness, cli: null, args: null, reason: `${harness} CLI not found on PATH` };
  if (!profile) return { harness, cli: command, args: null, reason: `no non-interactive invocation known for ${harness}` };

  const topHelp = readHelp(command, [], { env, timeout });
  if (topHelp === null) return { harness, cli: command, args: null, reason: `${harness} --help failed` };

  const args = [];
  let help = topHelp;
  if (profile.subcommand) {
    const subHelp = readHelp(command, [profile.subcommand], { env, timeout });
    if (subHelp === null) return { harness, cli: command, args: null, reason: `${harness} ${profile.subcommand} --help failed` };
    args.push(profile.subcommand);
    help = subHelp;
  }
  for (const alternatives of profile.flags ?? []) {
    const found = alternatives.find((flag) => mentionsFlag(help, flag));
    if (found) args.push(found);
  }
  return { harness, cli: command, args, reason: null };
}

/**
 * Run a prompt with a harness in `cwd`.
 *
 * Returns { harness, stdout, stderr, status, skipped, timedOut, reason,
 * durationMs }. `skipped` is true only when no harness could be invoked
 * (missing CLI or no discoverable invocation); a crash or timeout is a real
 * result with a non-zero/null status, never a skip.
 */
export function runAgent({ harness = 'any', prompt, cwd, timeout = 180000, env = process.env } = {}) {
  if (typeof prompt !== 'string' || prompt.trim() === '') throw new Error('runAgent: prompt is required');
  const order = harness === 'any' ? HARNESSES : [harness];
  const tried = [];
  for (const name of order) {
    const discovery = discoverInvocation(name, { env });
    if (!discovery.args) {
      tried.push(`${name}: ${discovery.reason}`);
      continue;
    }
    const started = Date.now();
    const result = spawnSync(discovery.cli, [...discovery.args, prompt], {
      cwd,
      encoding: 'utf8',
      timeout,
      env,
      maxBuffer: 64 * 1024 * 1024,
    });
    const timedOut = result.error?.code === 'ETIMEDOUT';
    const error = result.error && !timedOut ? (result.error.code ?? 'ERROR') : null;
    return {
      harness: name,
      cli: discovery.cli,
      args: discovery.args,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      // A killed process reports 143/SIGTERM: a timeout is not an exit code.
      status: timedOut ? null : result.status,
      signal: result.signal ?? null,
      skipped: false,
      timedOut,
      error,
      reason: timedOut ? `timed out after ${timeout}ms` : error ? result.error.message : null,
      durationMs: Date.now() - started,
    };
  }
  return {
    harness: null,
    cli: null,
    args: null,
    stdout: '',
    stderr: '',
    status: null,
    signal: null,
    skipped: true,
    timedOut: false,
    error: null,
    reason: `no harness available (${tried.join('; ')})`,
    tried,
    durationMs: 0,
  };
}
