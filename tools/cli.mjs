#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import * as adapters from './commands/adapters.mjs';
import * as audit from './commands/audit.mjs';
import * as build from './commands/build.mjs';
import * as evaluate from './commands/eval.mjs';
import * as ingest from './commands/ingest.mjs';
import * as report from './commands/report.mjs';
import * as trace from './commands/trace.mjs';
import * as validate from './commands/validate.mjs';
import { createLogger } from './lib/logger.mjs';
import { createMetrics } from './lib/metrics.mjs';
import { findRepoRoot, repoPaths } from './lib/repo.mjs';

const COMMANDS = {
  ingest: ingest.run,
  build: build.run,
  adapters: adapters.run,
  validate: validate.run,
  eval: evaluate.run,
  report: report.run,
  trace: trace.run,
  audit: audit.run,
};

const USAGE = `dotnet-Super-Skills CLI

Usage: node tools/cli.mjs <command> [options]

Commands:
  ingest      Download/refresh documentation sources (--source id, --offline, --max-files N, --config path)
  build       Normalize raw docs into .cache/normalized and .cache/index.json
  adapters    Generate harness adapters (opencode, claude, codex, cursor) under adapters/
  validate    Schema, budgets, provenance and link checks for sources and skills
  eval        Routing proxy + golden QA coverage evals
  trace       Provenance chain per reference (--skill name, --json, --verify)
  audit       Verify docs/public/FILE-MANIFEST.md against the repository
  report      Aggregate everything into reports/health.md
  pipeline    Run build,validate,eval,adapters,audit,report sequentially (--steps a,b,c)
  help        Show this help
`;

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) out[arg.slice(2, eq)] = arg.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) out[arg.slice(2)] = argv[++i];
      else out[arg.slice(2)] = true;
    } else {
      out._.push(arg);
    }
  }
  return out;
}

function runPipeline(root, args) {
  const steps = String(args.steps ?? 'build,validate,eval,adapters,audit,report')
    .split(',')
    .map((step) => step.trim())
    .filter(Boolean);
  for (const step of steps) {
    console.error(`\n==> pipeline: ${step}`);
    const child = spawnSync(process.execPath, [join(root, 'tools', 'cli.mjs'), step], { stdio: 'inherit', cwd: root, env: process.env });
    if (child.status !== 0) {
      console.error(`pipeline: step "${step}" failed`);
      process.exitCode = 1;
      return;
    }
  }
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === 'help' || command === '--help' || command === '-h') {
    console.log(USAGE);
    return;
  }
  const root = findRepoRoot();
  const args = parseArgs(rest);
  if (command === 'pipeline') {
    runPipeline(root, args);
    return;
  }
  const handler = COMMANDS[command];
  if (!handler) {
    console.error(`Unknown command: ${command}\n\n${USAGE}`);
    process.exitCode = 2;
    return;
  }
  const paths = repoPaths(root);
  const log = createLogger(command);
  const metrics = createMetrics();
  const started = performance.now();
  try {
    await handler({ root, args, log, metrics });
    metrics.observe('command', Math.round(performance.now() - started));
    log.info('command.done', { msg: `${Math.round(performance.now() - started)}ms` });
  } catch (error) {
    log.error('command.failed', { msg: error.message });
    if (process.env.DOTNET_SKILLS_DEBUG) console.error(error.stack);
    process.exitCode = 1;
  } finally {
    metrics.save(join(paths.metrics, `${command}.json`), { command, runId: log.runId });
    const traceFile = log.flush(paths.traces);
    if (process.env.DOTNET_SKILLS_VERBOSE) console.error(`trace: ${traceFile}`);
  }
}

main();
