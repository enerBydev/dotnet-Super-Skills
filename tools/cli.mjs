#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import * as adapters from './commands/adapters.mjs';
import * as agentEval from './commands/agent-eval.mjs';
import * as audit from './commands/audit.mjs';
import * as build from './commands/build.mjs';
import * as digest from './commands/digest.mjs';
import * as evaluate from './commands/eval.mjs';
import * as excerpt from './commands/excerpt.mjs';
import * as gaps from './commands/gaps.mjs';
import * as ingest from './commands/ingest.mjs';
import * as report from './commands/report.mjs';
import * as trace from './commands/trace.mjs';
import * as validate from './commands/validate.mjs';
import * as versions from './commands/versions.mjs';
import { createLogger } from './lib/logger.mjs';
import { createMetrics } from './lib/metrics.mjs';
import { findRepoRoot, repoPaths } from './lib/repo.mjs';
import { parseArgs } from './lib/cli-args.mjs';
import { childEnv, pipelineSteps } from './lib/run-context.mjs';

const COMMANDS = {
  ingest: ingest.run,
  build: build.run,
  adapters: adapters.run,
  validate: validate.run,
  eval: evaluate.run,
  'agent-eval': agentEval.run,
  report: report.run,
  trace: trace.run,
  audit: audit.run,
  excerpt: excerpt.run,
  gaps: gaps.run,
  versions: versions.run,
  digest: digest.run,
};

const USAGE = `dotnet-Super-Skills CLI

Usage: node tools/cli.mjs <command> [options]

Commands:
  ingest      Download/refresh documentation sources (--source id, --offline, --max-files N, --config path)
  build       Normalize raw docs into .cache/normalized and .cache/index.json
  adapters    Generate harness adapters (12 harnesses, see docs/public/HARNESSES.md) under adapters/
  validate    Schema, budgets, provenance and link checks for sources and skills
  eval        Routing proxy + golden QA coverage evals
  agent-eval  Real agent evals through a harness CLI (--harness h, --case id, --max-cases N, --timeout ms, --json; needs credentials, costs money)
  trace       Provenance chain per reference (--skill name, --json, --verify)
  audit       Verify docs/public/FILE-MANIFEST.md against the repository
  report      Aggregate everything into reports/health.md (--check enforces shared/metrics-baseline.json)
  excerpt     Print one normalized doc or H2 section (--source id, --path rel, --section heading, --out file)
  gaps        Knowledge-gap feedback loop in gaps.md: add "message" [--skill name] | list | close <n>
  versions    Regenerate shared/versions.yaml from the support policy (sync, --check, --policy file)
  digest      Weekly digest into reports/digest.md (--since date, --out file)
  pipeline    Run build,validate,eval,trace,adapters,audit,report sequentially (--steps a,b,c; report runs with --check)
  help        Show this help
`;

/**
 * Sequential pipeline with its own trace: each child command inherits
 * DOTNET_SKILLS_PARENT_RUN_ID=<pipeline runId>, so a step's JSONL records point
 * back at `<runId>-pipeline.jsonl` (one step.start/step.end pair per step).
 */
function runPipeline(root, args) {
  const paths = repoPaths(root);
  const steps = pipelineSteps(args);
  const log = createLogger('pipeline');
  const metrics = createMetrics();
  const started = performance.now();
  const env = childEnv(process.env, log.runId);
  let failed = null;
  let executed = 0;
  log.info('pipeline.start', { msg: steps.join(',') });
  for (const step of steps) {
    log.info('step.start', { step, msg: step });
    const stepStarted = performance.now();
    const extra = step === 'report' ? ['--check'] : [];
    const child = spawnSync(process.execPath, [join(root, 'tools', 'cli.mjs'), step, ...extra], { stdio: 'inherit', cwd: root, env });
    executed++;
    const durationMs = Math.round(performance.now() - stepStarted);
    const exitCode = child.status ?? 1;
    metrics.observe(step, durationMs);
    if (exitCode !== 0) {
      failed = step;
      log.error('step.end', { step, exitCode, durationMs, msg: child.error ? child.error.message : `step "${step}" failed` });
      break;
    }
    log.info('step.end', { step, exitCode, durationMs, msg: `${step} ok (${durationMs}ms)` });
  }
  const durationMs = Math.round(performance.now() - started);
  metrics.gauge('steps', executed);
  metrics.gauge('failed_steps', failed ? 1 : 0);
  metrics.observe('command', durationMs);
  metrics.save(join(paths.metrics, 'pipeline.json'), { command: 'pipeline', runId: log.runId });
  log.info('pipeline.end', { msg: failed ? `failed at ${failed}` : `${steps.length} steps ok`, durationMs });
  log.flush(paths.traces);
  if (failed) process.exitCode = 1;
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
