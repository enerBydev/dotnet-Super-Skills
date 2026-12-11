#!/usr/bin/env node
// Deterministic fake agent CLI used by the agent-eval tests. It imitates the
// shape of a real harness: a top-level `--help`, a `run --help` subcommand and
// a non-interactive `run --auto <prompt>` mode. It never calls a model.
//
// Behavior is driven by the prompt so each test case is reproducible:
// - FAKE_HARNESS_HELP=<text>   replaces the `run --help` output (flag discovery)
// - FAKE_HARNESS_SLEEP=<ms>    sleeps before answering (timeout tests)
// - a prompt containing "FAIL_EXIT" exits with status 1
// - otherwise it echoes a canned answer that mentions SKILLS_LOADED
import { existsSync, writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const help = argv.includes('--help') || argv.includes('-h');

if (help) {
  if (argv[0] === 'run') {
    process.stdout.write(
      process.env.FAKE_HARNESS_HELP ??
        'DESCRIPTION\n  Run the fake harness with a message\n\nFLAGS\n  --auto    Auto-approve permissions\n  --format  Output format\n',
    );
  } else {
    process.stdout.write('DESCRIPTION\n  Fake agent CLI\n\nSUBCOMMANDS\n  run    Run with a message\n');
  }
  process.exit(0);
}

const prompt = argv.filter((arg) => !arg.startsWith('-')).join(' ');
writeFileSync('fake-harness-ran.txt', prompt);

// Optional marker outside the (deleted) sandbox: proves which adapter tree was
// installed and which harness actually ran, end to end.
if (process.env.FAKE_HARNESS_MARKER) {
  writeFileSync(
    process.env.FAKE_HARNESS_MARKER,
    JSON.stringify({
      cwd: process.cwd(),
      args: argv.filter((arg) => arg.startsWith('-')),
      opencode: existsSync('.opencode/skills/dotnet/SKILL.md'),
      claude: existsSync('.claude/skills/dotnet/SKILL.md'),
      codex: existsSync('.codex/dotnet-super-skills'),
    }),
  );
}

const sleepMs = Number(process.env.FAKE_HARNESS_SLEEP ?? 0);
if (sleepMs > 0) await new Promise((resolve) => setTimeout(resolve, sleepMs));

if (/FAIL_EXIT/.test(prompt)) {
  process.stderr.write('fake harness: intentional failure\n');
  process.exit(1);
}

const answer = [
  'SKILLS_LOADED: dotnet-core',
  'IOptionsMonitor<T> is a singleton with change notifications;',
  'IOptionsSnapshot<T> is the scoped one. ConfigureAwait(false) is for libraries,',
  'async void is only for event handlers: use async Task.',
].join('\n');
process.stdout.write(`${answer}\n`);
