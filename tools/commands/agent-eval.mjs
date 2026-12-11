import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HARNESSES, discoverInvocation, runAgent } from '../lib/agent-runner.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { parseYaml } from '../lib/yaml.mjs';

/**
 * Real agent evals: install this repo's skills into a temp project for a
 * harness CLI, run a prompt there and score the answer. Costs money and needs
 * credentials, so it is opt-in (`node tools/cli.mjs agent-eval`) and capped by
 * --max-cases; it is never part of `npm test` or the deterministic pipeline.
 *
 * A case whose harness is unavailable is skipped, not failed: the suite must
 * work on a machine with no agent CLI installed.
 */

const DEFAULT_MAX_CASES = 3;
const DEFAULT_TIMEOUT = 180000;
const SKILLS_LOADED = /SKILLS_LOADED:\s*([a-z0-9_-]+(?:\s*,\s*[a-z0-9_-]+)*)/i;
/** Appended when a case declares expect_skill: the answer must name what it loaded. */
const SKILLS_PROTOCOL = '\n\nWhen you finish, print one final line exactly like `SKILLS_LOADED: <skill-id>` (comma-separated if several) naming the skill(s) you actually loaded.';

/** Load and normalize evals/agent/*.yaml cases. */
export function loadAgentCases(dir) {
  const cases = [];
  for (const name of existsSync(dir) ? readdirSync(dir).filter((entry) => entry.endsWith('.yaml')).sort() : []) {
    const doc = parseYaml(readFileSync(join(dir, name), 'utf8')) ?? {};
    (doc.cases ?? []).forEach((item, index) => {
      cases.push({
        id: item.id ?? `${name.replace(/\.yaml$/, '')}-${index + 1}`,
        harness: item.harness ?? 'any',
        prompt: item.prompt,
        expect_skill: item.expect_skill ?? null,
        must_include: [].concat(item.must_include ?? []).map(String),
        must_not_include: [].concat(item.must_not_include ?? []).map(String),
        file: `evals/agent/${name}`,
      });
    });
  }
  return cases;
}

/**
 * Score one answer. Deterministic on purpose:
 * - every must_include appears (case-insensitive),
 * - no must_not_include appears,
 * - when expect_skill is set, the answer's SKILLS_LOADED line names it.
 * A missing SKILLS_LOADED line with expect_skill set is a failure: the model
 * did not prove which skill it used.
 */
export function scoreAgentAnswer(agentCase, output) {
  const text = String(output ?? '');
  const lower = text.toLowerCase();
  const missing = (agentCase.must_include ?? []).filter((needle) => !lower.includes(String(needle).toLowerCase()));
  const forbidden = (agentCase.must_not_include ?? []).filter((needle) => lower.includes(String(needle).toLowerCase()));
  const match = SKILLS_LOADED.exec(text);
  const loaded = match ? match[1].split(',').map((name) => name.trim()) : [];
  const skillOk = !agentCase.expect_skill || loaded.includes(agentCase.expect_skill);
  return {
    ok: missing.length === 0 && forbidden.length === 0 && skillOk,
    missing,
    forbidden,
    skillsLoaded: loaded,
    skillOk,
  };
}

/**
 * Resolve the harness for one case, exactly once: an explicit --harness wins,
 * then the case's own harness, then the first harness of the `any` preference
 * order that is actually runnable. The same value installs the adapters and
 * runs the agent, so they can never diverge.
 * Returns { harness, reason }: harness is null when nothing is available.
 */
export function resolveHarness({ forced = null, caseHarness = 'any', env = process.env } = {}) {
  const preferred = forced ?? (caseHarness !== 'any' ? caseHarness : null);
  if (preferred) {
    const discovery = discoverInvocation(preferred, { env });
    return discovery.args ? { harness: preferred, reason: null } : { harness: null, reason: discovery.reason };
  }
  const tried = [];
  for (const name of HARNESSES) {
    const discovery = discoverInvocation(name, { env });
    if (discovery.args) return { harness: name, reason: null };
    tried.push(`${name}: ${discovery.reason}`);
  }
  return { harness: null, reason: `no harness available (${tried.join('; ')})` };
}

/** Install the adapters for one harness into a sandbox via install.sh. */
function installSkills(root, harness, sandbox) {
  const result = spawnSync('bash', [join(root, 'install.sh'), '--harness', harness, '--project', sandbox, '--force'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120000,
  });
  if (result.error) throw new Error(`install.sh failed for ${harness}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`install.sh exited ${result.status} for ${harness}: ${(result.stderr || result.stdout || '').trim()}`);
}

export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const paths = repoPaths(root);

  // Flag contract first: a bare value option (`--timeout` with nothing after
  // it) arrives as `true`, and Number(true) would silently become 1.
  for (const name of ['harness', 'case', 'max-cases', 'timeout']) {
    if (args[name] === true) throw new Error(`--${name} needs a value`);
  }
  const harnessFilter = args.harness !== undefined ? String(args.harness) : null;
  if (harnessFilter && !HARNESSES.includes(harnessFilter)) throw new Error(`unknown harness: ${harnessFilter} (use ${HARNESSES.join(', ')})`);
  const caseFilter = args.case !== undefined ? String(args.case) : null;
  const maxCases = args['max-cases'] !== undefined ? Number(args['max-cases']) : DEFAULT_MAX_CASES;
  const timeout = args.timeout !== undefined ? Number(args.timeout) : DEFAULT_TIMEOUT;
  if (!Number.isInteger(maxCases) || maxCases < 1) throw new Error(`--max-cases must be a positive integer, got ${args['max-cases']}`);
  if (!Number.isFinite(timeout) || timeout < 1) throw new Error(`--timeout must be a positive number of ms, got ${args.timeout}`);

  const allCases = loadAgentCases(join(paths.evals, 'agent'));
  if (allCases.length === 0) throw new Error('evals/agent/*.yaml has no cases');

  const selected = allCases.filter((item) => (!harnessFilter || item.harness === harnessFilter || item.harness === 'any') && (!caseFilter || item.id === caseFilter)).slice(0, maxCases);
  if (selected.length === 0) throw new Error(`no cases match ${caseFilter ?? harnessFilter ?? '(none)'}`);

  const base = existsSync('/tmp/opencode') ? '/tmp/opencode' : tmpdir();
  const started = Date.now();
  const results = [];
  for (const item of selected) {
    // One harness per case: the same one installs the adapters and runs the agent.
    const selection = resolveHarness({ forced: harnessFilter, caseHarness: item.harness });
    const harness = selection.harness;
    if (!harness) {
      results.push({ ...item, harnessResolved: null, skipped: true, reason: selection.reason, ok: null });
      log.warn('agent-eval.skip', { msg: `${item.id}: ${selection.reason}` });
      continue;
    }
    const sandbox = mkdtempSync(join(base, 'agent-eval-'));
    try {
      installSkills(root, harness, sandbox);
      const prompt = item.expect_skill ? `${item.prompt}${SKILLS_PROTOCOL}` : item.prompt;
      const runResult = runAgent({ harness, prompt, cwd: sandbox, timeout });
      if (runResult.skipped) {
        results.push({ ...item, harnessResolved: harness, skipped: true, reason: runResult.reason, ok: null });
        log.warn('agent-eval.skip', { msg: `${item.id}: ${runResult.reason}` });
        continue;
      }
      const output = `${runResult.stdout}\n${runResult.stderr}`.trim();
      const score = scoreAgentAnswer(item, output);
      const ok = runResult.status === 0 && !runResult.timedOut && score.ok;
      results.push({
        ...item,
        harnessResolved: harness,
        skipped: false,
        ok,
        harnessUsed: runResult.harness,
        status: runResult.status,
        timedOut: runResult.timedOut,
        durationMs: runResult.durationMs,
        ...score,
        output: output.length > 4000 ? `${output.slice(0, 4000)}…` : output,
      });
      log.info('agent-eval.case', { msg: `${item.id} [${runResult.harness}] ${ok ? 'PASS' : 'FAIL'}${score.missing.length ? ` missing: ${score.missing.join(', ')}` : ''}${score.forbidden.length ? ` forbidden: ${score.forbidden.join(', ')}` : ''}${!score.skillOk ? ` expected skill ${item.expect_skill}, loaded ${score.skillsLoaded.join(',') || 'none'}` : ''}` });
    } finally {
      rmSync(sandbox, { recursive: true, force: true });
    }
  }

  const passed = results.filter((item) => item.ok === true).length;
  const skipped = results.filter((item) => item.skipped).length;
  const failed = results.length - passed - skipped;
  const report = {
    generatedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    harness: harnessFilter ?? 'any',
    maxCases,
    timeout,
    cases: results.length,
    passed,
    failed,
    skipped,
    results,
  };
  mkdirSync(paths.latest, { recursive: true });
  const file = join(paths.latest, 'agent-eval.json');
  writeFileSync(file, JSON.stringify(report, null, 2) + '\n');
  metrics.gauge('agent_cases', results.length);
  metrics.gauge('agent_passed', passed);
  metrics.gauge('agent_skipped', skipped);
  log.info('agent-eval.summary', { msg: `${passed}/${results.length} passed, ${skipped} skipped, ${failed} failed` });
  if (args.json) console.log(JSON.stringify(report, null, 2));
  if (failed > 0) process.exitCode = 1;
}
