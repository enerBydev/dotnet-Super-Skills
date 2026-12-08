import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runLlmRouter } from '../lib/llm-runner.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { routePrompt } from '../lib/router.mjs';
import { loadSkills } from '../lib/skills.mjs';
import { parseYaml } from '../lib/yaml.mjs';

/**
 * Two deterministic evals (no LLM required):
 * 1. routing proxy: lexical match prompt <-> skill description, proves the
 *    descriptions carry the vocabulary of their prompts (regression signal).
 * 2. golden QA coverage: every required fact/source of a question must exist
 *    in the skill's references, proving the skill can answer it.
 */
export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const paths = repoPaths(root);
  const skills = loadSkills(root);
  const byName = new Map(skills.map((skill) => [skill.name, skill]));
  const errors = [];

  // --- routing --------------------------------------------------------------
  const routingPath = join(paths.evals, 'routing.yaml');
  if (!existsSync(routingPath)) throw new Error('evals/routing.yaml missing');
  const routing = parseYaml(readFileSync(routingPath, 'utf8')) ?? {};
  const cases = routing.cases ?? [];
  const minAccuracy = args['min-accuracy'] !== undefined ? Number(args['min-accuracy']) : Number(routing.min_accuracy ?? 0.6);
  const runner = args.runner ?? process.env.EVAL_RUNNER ?? null;
  const mode = runner ? 'llm-runner' : 'lexical-proxy';
  const covered = new Set();
  let correct = 0;
  const routingDetails = [];
  for (const item of cases) {
    if (!byName.has(item.expect)) errors.push(`routing: unknown expected skill ${item.expect}`);
    covered.add(item.expect);
    let got;
    if (runner) {
      got = runLlmRouter(item.prompt, skills, { command: runner, cwd: root });
      if (!byName.has(got)) errors.push(`routing: runner returned unknown skill "${got}"`);
    } else {
      got = routePrompt(item.prompt, skills).skill;
    }
    const ok = got === item.expect;
    if (ok) correct++;
    routingDetails.push({ prompt: item.prompt, expect: item.expect, got, ok });
  }
  for (const skill of skills) {
    if (skill.name !== 'dotnet' && !covered.has(skill.name)) errors.push(`routing: no case covers ${skill.name}`);
  }
  const accuracy = cases.length ? correct / cases.length : 0;
  if (accuracy < minAccuracy) errors.push(`routing proxy accuracy ${accuracy.toFixed(2)} < ${minAccuracy}`);

  // --- golden QA (content coverage, not answer quality) ---------------------
  const goldenDir = join(paths.evals, 'golden-qa');
  const goldenCases = [];
  for (const name of existsSync(goldenDir) ? readdirSync(goldenDir).filter((entry) => entry.endsWith('.yaml')).sort() : []) {
    const doc = parseYaml(readFileSync(join(goldenDir, name), 'utf8')) ?? {};
    for (const item of doc.cases ?? []) goldenCases.push({ ...item, file: `evals/golden-qa/${name}` });
  }
  const goldenResults = [];
  for (const item of goldenCases) {
    const skill = byName.get(item.skill);
    if (!skill) {
      errors.push(`${item.file}: unknown skill ${item.skill}`);
      continue;
    }
    const corpus = [skill.body, ...skill.references.map((reference) => reference.body)].join('\n').toLowerCase();
    const cited = skill.references.flatMap((reference) => reference.data.sources ?? []).map(String);
    const missing = (item.must_include ?? []).filter((needle) => !corpus.includes(String(needle).toLowerCase()));
    const missingSources = (item.sources ?? []).filter((source) => !cited.includes(String(source)));
    if (missing.length) errors.push(`${item.file}: "${item.question}" missing facts: ${missing.join(', ')}`);
    if (missingSources.length) errors.push(`${item.file}: sources not cited: ${missingSources.join(', ')}`);
    goldenResults.push({ ...item, ok: missing.length === 0 && missingSources.length === 0, missing, missingSources });
  }

  mkdirSync(paths.reports, { recursive: true });
  writeFileSync(
    join(paths.reports, 'evals.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        routing: { mode, cases: cases.length, correct, accuracy, minAccuracy, details: routingDetails },
        golden: goldenResults,
        errors,
      },
      null,
      2,
    ) + '\n',
  );
  metrics.gauge('routing_accuracy', accuracy);
  metrics.gauge('routing_min_accuracy', minAccuracy);
  metrics.gauge('routing_llm_runner', runner ? 1 : 0);
  metrics.gauge('golden_cases', goldenResults.length);
  metrics.gauge('golden_passed', goldenResults.filter((item) => item.ok).length);
  metrics.gauge('errors', errors.length);
  for (const error of errors) log.error('eval.error', { msg: error });
  log.info('eval.summary', {
    msg: `[${mode}] routing ${(accuracy * 100).toFixed(0)}% (min ${(minAccuracy * 100).toFixed(0)}%), golden ${goldenResults.filter((item) => item.ok).length}/${goldenResults.length}`,
  });
  if (errors.length > 0) process.exitCode = 1;
}
