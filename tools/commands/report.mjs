import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { walkFiles } from '../lib/files.mjs';
import { splitFrontmatter } from '../lib/frontmatter.mjs';
import { summarizeSourceFreshness } from '../lib/freshness.mjs';
import { estimateTokens } from '../lib/markdown.mjs';
import { readMetrics, readMetricsHistory, compactHistory } from '../lib/metrics.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { loadSkills, techOf } from '../lib/skills.mjs';
import { parseYaml } from '../lib/yaml.mjs';

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

/** ms_date per normalized source doc; empty when the cache has not been built. */
function readNormalizedDocs(normalizedDir) {
  if (!existsSync(normalizedDir)) return null;
  return walkFiles(normalizedDir, { filter: (name) => name.endsWith('.md') }).map((abs) => {
    const { data } = splitFrontmatter(readFileSync(abs, 'utf8'));
    const msDate = data.ms_date ?? data['ms.date'] ?? null;
    return { path: abs.slice(normalizedDir.length + 1).split('\\').join('/'), msDate: msDate === null ? null : String(msDate) };
  });
}

/** Metrics files the baseline depends on; the pipeline guarantees they run first. */
const BASELINE_SOURCES = ['validate', 'eval', 'trace'];

/**
 * Extract the values named by shared/metrics-baseline.json from a map of
 * command -> { gauges }. Used both for the latest metrics files and for each
 * history record.
 */
function baselineMetrics(metricsByCommand) {
  const validate = metricsByCommand.validate?.gauges ?? {};
  const evaluate = metricsByCommand.eval?.gauges ?? {};
  const trace = metricsByCommand.trace?.gauges ?? {};
  const golden =
    typeof evaluate.golden_cases === 'number' && typeof evaluate.golden_passed === 'number'
      ? evaluate.golden_cases - evaluate.golden_passed
      : undefined;
  return new Map([
    ['validate.errors', { value: validate.errors, source: 'validate' }],
    ['validate.warnings', { value: validate.warnings, source: 'validate' }],
    ['eval.routing_accuracy', { value: evaluate.routing_accuracy, source: 'eval' }],
    ['eval.golden_failures', { value: golden, source: 'eval' }],
    ['trace.unmatched_sources', { value: trace.unmatched_sources, source: 'trace' }],
  ]);
}

/** Baseline value of one metric inside a single history record (null when absent). */
function historyValue(metric, record) {
  const entry = baselineMetrics({ [record.command]: record }).get(metric);
  return typeof entry?.value === 'number' && Number.isFinite(entry.value) ? entry.value : null;
}

/**
 * Latest vs previous history value per baseline metric, with delta, direction
 * and threshold status. Pure data in, table rows out: no clock dependency.
 */
function computeTrend({ history, baseline }) {
  const sourceOf = (metric) => baselineMetrics({}).get(metric)?.source ?? metric.split('.')[0];
  const rows = Object.keys(baseline.thresholds).map((metric) => {
    const source = sourceOf(metric);
    const records = history.filter((record) => record.command === source);
    const latestRecord = records.at(-1);
    const previousRecord = records.at(-2);
    const latest = latestRecord ? historyValue(metric, latestRecord) : null;
    const previous = previousRecord ? historyValue(metric, previousRecord) : null;
    const delta = latest !== null && previous !== null ? Math.round((latest - previous) * 1e6) / 1e6 : null;
    const direction = delta === null ? '-' : delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
    const limit = baseline.thresholds[metric] ?? {};
    const reasons = [];
    if (latest !== null) {
      if (limit.max !== undefined && latest > Number(limit.max)) reasons.push(`above max ${limit.max}`);
      if (limit.min !== undefined && latest < Number(limit.min)) reasons.push(`below min ${limit.min}`);
    }
    return {
      metric,
      source,
      latest,
      previous,
      delta,
      direction,
      ts: latestRecord?.ts ?? null,
      status: latest === null ? 'missing' : reasons.length ? 'fail' : 'ok',
    };
  });
  return {
    records: history.length,
    rows,
  };
}

/** Compare measured metrics against the baseline; violations only count with --check. */
function checkBaseline({ metricsByCommand, baseline, check }) {
  const thresholds = baseline?.thresholds ?? {};
  const measured = baselineMetrics(metricsByCommand);
  const missingFiles = BASELINE_SOURCES.filter((command) => !metricsByCommand[command]).map((command) => `reports/metrics/${command}.json`);
  const metrics = {};
  const violations = [];
  if (check && !baseline) violations.push({ kind: 'missing-baseline', metric: 'shared/metrics-baseline.json', msg: 'missing baseline file: shared/metrics-baseline.json' });
  for (const [metric, limit] of Object.entries(thresholds)) {
    const entry = measured.get(metric) ?? {};
    const value = typeof entry.value === 'number' && Number.isFinite(entry.value) ? entry.value : null;
    const reasons = [];
    if (value !== null) {
      if (limit.max !== undefined && value > Number(limit.max)) reasons.push(`above max ${limit.max}`);
      if (limit.min !== undefined && value < Number(limit.min)) reasons.push(`below min ${limit.min}`);
    }
    metrics[metric] = { value, min: limit.min ?? null, max: limit.max ?? null, status: value === null ? 'missing' : reasons.length ? 'fail' : 'ok' };
    if (!check) continue;
    if (value === null) {
      if (!missingFiles.includes(`reports/metrics/${entry.source}.json`)) violations.push({ kind: 'missing-metric', metric, msg: `missing metric: ${metric}` });
    } else if (reasons.length) {
      violations.push({ kind: 'threshold', metric, value, min: limit.min ?? null, max: limit.max ?? null, msg: `${metric}=${value} ${reasons.join(', ')}` });
    }
  }
  if (check) {
    for (const file of missingFiles) violations.push({ kind: 'missing-file', metric: file, msg: `missing metrics file: ${file}` });
  }
  return {
    generatedAt: new Date().toISOString(),
    check: Boolean(check),
    ok: violations.length === 0,
    baseline: 'shared/metrics-baseline.json',
    thresholds,
    metrics,
    missingFiles,
    violations,
  };
}

/** Aggregate metrics, validation, evals and audit into reports/health.md. */
export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const paths = repoPaths(root);
  const skills = loadSkills(root);
  const metricsByCommand = readMetrics(paths.metrics);
  const baseline = checkBaseline({
    metricsByCommand,
    baseline: readJson(join(paths.shared, 'metrics-baseline.json')),
    check: Boolean(args.check),
  });
  const trend = computeTrend({ history: readMetricsHistory(paths.metrics), baseline });
  // Explicit, opt-in compaction: save() is append-only, so retention only
  // rewrites history.jsonl when the caller asks for it.
  const compaction = args['compact-history'] ? compactHistory(paths.metrics, { now: ctx.now ?? Date.now() }) : null;  const validate = readJson(join(paths.latest, 'validate.json'));
  const audit = readJson(join(paths.latest, 'audit.json'));
  const evals = readJson(join(paths.reports, 'evals.json'));
  const versionsConfig = parseYaml(readFileSync(join(paths.shared, 'versions.yaml'), 'utf8')) ?? {};
  const sources = (parseYaml(readFileSync(join(paths.shared, 'sources.yaml'), 'utf8')) ?? {}).sources ?? [];
  const eol = new Set((versionsConfig.channels ?? []).filter((channel) => channel.status === 'eol').map((channel) => String(channel.version)));
  const techFromSources = new Set(sources.flatMap((source) => source.tech ?? []).map(String));
  const techFromSkills = new Set(skills.flatMap((skill) => techOf(skill)));
  const pendingTech = [...techFromSources].filter((tech) => !techFromSkills.has(tech)).sort();

  const skillRows = skills.map((skill) => {
    const declared = [].concat(skill.data.metadata?.versions ?? []).map(String);
    const tokens = estimateTokens(skill.raw) + skill.references.reduce((sum, reference) => sum + estimateTokens(reference.raw), 0);
    return {
      name: skill.name,
      versions: declared.join(', ') || '-',
      refs: skill.references.length,
      tokens,
      lastSynced: skill.data.metadata?.last_synced ?? '-',
      eolUsed: declared.filter((version) => eol.has(version)),
    };
  });

  const allRefs = skills.flatMap((skill) => skill.references);
  const withSources = allRefs.filter((reference) => Array.isArray(reference.data.sources) && reference.data.sources.length > 0).length;
  const oldest = allRefs
    .map((reference) => ({ file: reference.file, date: reference.data.last_verified }))
    .filter((item) => item.date)
    .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];

  // Freshness of normalized source docs (only when the cache exists).
  const normalizedDocs = readNormalizedDocs(paths.normalized);
  const sourceFreshness = normalizedDocs === null ? null : summarizeSourceFreshness(normalizedDocs, new Date());

  const lines = ['# Health report', '', `Generated: ${new Date().toISOString()}`, '', '## Status', '', '| Check | Result | Artifact |', '| --- | --- | --- |'];
  lines.push(validate ? `| validate | ${validate.errors.length === 0 ? 'PASS' : 'FAIL'} (${validate.errors.length} errors, ${validate.warnings.length} warnings) | \`reports/latest/validate.json\` |` : '| validate | pending | `reports/latest/validate.json` |');
  lines.push(evals ? `| eval routing (proxy) | ${(evals.routing.accuracy * 100).toFixed(0)}% (min ${(evals.routing.minAccuracy * 100).toFixed(0)}%) | \`reports/evals.json\` |` : '| eval | pending | `reports/evals.json` |');
  if (evals) lines.push(`| eval golden QA | ${evals.golden.filter((item) => item.ok).length}/${evals.golden.length} | \`reports/evals.json\` |`);
  lines.push(
    audit
      ? `| audit manifest | ${audit.problems.length === 0 && audit.missingFromManifest.length === 0 && audit.extraInManifest.length === 0 ? 'PASS' : 'FAIL'} | \`reports/latest/audit.json\` |`
      : '| audit | pending | `reports/latest/audit.json` |',
  );

  lines.push('', '## Baseline', '', '| Metric | Value | Threshold | Result |', '| --- | --- | --- | --- |');
  for (const [metric, entry] of Object.entries(baseline.metrics)) {
    const threshold = [entry.min !== null ? `>= ${entry.min}` : '', entry.max !== null ? `<= ${entry.max}` : ''].filter(Boolean).join(' and ') || '-';
    lines.push(`| \`${metric}\` | ${entry.value ?? '-'} | ${threshold} | ${entry.status.toUpperCase()} |`);
  }
  lines.push('');
  lines.push(`- Gate: ${baseline.check ? (baseline.ok ? 'PASS' : `FAIL (${baseline.violations.length} violation(s))`) : 'not enforced (run with --check)'}`);
  for (const violation of baseline.violations) lines.push(`- Violation: ${violation.msg}`);

  lines.push('', '## Trend', '');
  if (trend.records === 0) {
    lines.push('- No metrics history yet (`reports/metrics/history.jsonl` is written on every command run).');
  } else {
    lines.push(`${trend.records} history record(s) in \`reports/metrics/history.jsonl\`.`, '');
    lines.push('| Metric | Latest | Previous | Delta | Direction | Baseline |', '| --- | --- | --- | --- | --- | --- |');
    for (const row of trend.rows) {
      const delta = row.delta === null ? '-' : `${row.delta > 0 ? '+' : ''}${row.delta}`;
      lines.push(`| \`${row.metric}\` | ${row.latest ?? '-'} | ${row.previous ?? '-'} | ${delta} | ${row.direction} | ${row.status.toUpperCase()} |`);
    }
  }
  if (compaction) lines.push('', `- Compacted \`reports/metrics/history.jsonl\`: ${compaction.before} -> ${compaction.after} record(s).`);

  lines.push('', '## Measured skills', '', '| Skill | .NET versions | References | Est. tokens | Last synced |', '| --- | --- | --- | --- | --- |');
  for (const row of skillRows) lines.push(`| \`${row.name}\` | ${row.versions} | ${row.refs} | ${row.tokens} | ${row.lastSynced} |`);

  lines.push('', '## Technology coverage', '');
  lines.push(`- Covered by skills: ${[...techFromSkills].sort().join(', ') || '-'}`);
  lines.push(`- Registered sources without a dedicated skill yet: ${pendingTech.join(', ') || '-'}`);

  lines.push('', '## Traceability', '');
  lines.push(`- References with \`sources:\`: ${withSources}/${allRefs.length}`);
  lines.push(`- Oldest verified reference: ${oldest ? `${oldest.file} (${oldest.date})` : '-'}`);
  const eolSkills = skillRows.filter((row) => row.eolUsed.length > 0);
  if (eolSkills.length) lines.push(`- Skills declaring EOL versions: ${eolSkills.map((row) => `${row.name} (${row.eolUsed.join(', ')})`).join('; ')}`);

  if (sourceFreshness) {
    lines.push('', '## Source freshness', '');
    lines.push(`- Normalized source docs: ${sourceFreshness.total} (dated: ${sourceFreshness.dated}, undated: ${sourceFreshness.undated}, invalid ms_date: ${sourceFreshness.invalid})`);
    lines.push(`- Older than 365 days: ${sourceFreshness.stale}`);
    if (sourceFreshness.oldest.length) {
      lines.push('', '| Oldest source docs | ms_date | Age (days) |', '| --- | --- | --- |');
      for (const doc of sourceFreshness.oldest) lines.push(`| \`${doc.path}\` | ${doc.msDate} | ${doc.ageDays} |`);
    }
  }

  lines.push('', '## Pillars', '', '| Pillar | Command | Artifact |', '| --- | --- | --- |');
  lines.push('| Test | `npm test` | `test/` |');
  lines.push('| Measure | `node tools/cli.mjs report` | `reports/metrics/*.json` |');
  lines.push('| Trace | `node tools/cli.mjs trace --verify` | `reports/traces/*.jsonl` |');
  lines.push('| Observe | `node tools/cli.mjs report` | `reports/health.md` |');
  lines.push('| Monitor | `node tools/cli.mjs pipeline` + CI | `reports/latest/*.json` |');
  lines.push('', `Commands with metrics in this window: ${Object.keys(metricsByCommand).sort().join(', ') || 'none'}`, '');

  mkdirSync(paths.reports, { recursive: true });
  mkdirSync(paths.latest, { recursive: true });
  writeFileSync(join(paths.reports, 'health.md'), lines.join('\n'));
  writeFileSync(join(paths.latest, 'baseline-check.json'), JSON.stringify(baseline, null, 2) + '\n');
  metrics.gauge('skills', skills.length);
  metrics.gauge('references', allRefs.length);
  metrics.gauge('pending_tech', pendingTech.length);
  metrics.gauge('stale_sources', sourceFreshness?.stale ?? 0);
  metrics.gauge('baseline_violations', baseline.violations.length);
  for (const violation of baseline.violations) log.error('baseline.violation', { msg: violation.msg });
  log.info('report.written', { msg: 'reports/health.md' });
  if (baseline.check && !baseline.ok) process.exitCode = 1;
}
