#!/usr/bin/env node
// Dashboard and retention for reports/. Standalone on purpose: it is a
// maintainer/CI tool, not a cli.mjs command, and it only ever deletes
// generated files inside reports/ (canonical artifacts are overwritten, never
// pruned).
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from './lib/cli-args.mjs';
import { readMetrics } from './lib/metrics.mjs';
import { findRepoRoot, repoPaths } from './lib/repo.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_PRUNE_DAYS = 30;
export const DEFAULT_KEEP = 200;
/** Timestamped snapshots (`dashboard-20261201T060000.html`) that retention may delete. */
const SNAPSHOT_PATTERN = /^[a-z][a-z0-9-]*-\d{8}T\d{6}\.(?:html|md|json)$/;
/** Section ids rendered by the dashboard, in order. */
export const SECTIONS = ['status-gates', 'skills', 'baseline', 'evals', 'fresh-sources', 'trend'];

// --- retention --------------------------------------------------------------

/** UTC milliseconds from a compact `YYYYMMDDTHHMMSS` stamp anywhere in a name, or null. */
export function timestampFromName(name) {
  const match = /(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})/.exec(String(name ?? ''));
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

/** Files directly under dir matching filter, with a deterministic retention time. */
function listFiles(dir, filter) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const name of readdirSync(dir).sort()) {
    if (!filter(name)) continue;
    const path = join(dir, name);
    const stats = statSync(path);
    if (!stats.isFile()) continue;
    files.push({ name, path, time: timestampFromName(name) ?? stats.mtimeMs });
  }
  return files;
}

/**
 * Retention decision for one directory: the newest `keep` files are always
 * kept, and of the rest only files strictly older than `pruneDays` are pruned.
 * Both limits are floors/caps in opposite directions: `keep` is a hard floor
 * (the last N survive whatever their age) and `pruneDays` decides how long the
 * older ones live.
 */
export function selectExpired(files, { now, pruneDays, keep }) {
  const sorted = [...files].sort((a, b) => b.time - a.time || b.name.localeCompare(a.name));
  const protectedPaths = new Set(sorted.slice(0, keep).map((file) => file.path));
  const cutoff = now.getTime() - pruneDays * DAY_MS;
  const pruned = sorted.filter((file) => !protectedPaths.has(file.path) && file.time < cutoff);
  const prunedPaths = new Set(pruned.map((file) => file.path));
  return { kept: sorted.filter((file) => !prunedPaths.has(file.path)), pruned };
}

/** Delete expired traces and timestamped snapshots; returns the removed paths. */
export function pruneReports(paths, { now, pruneDays, keep }) {
  const traces = selectExpired(listFiles(paths.traces, (name) => name.endsWith('.jsonl')), { now, pruneDays, keep });
  const snapshots = selectExpired(listFiles(paths.reports, (name) => SNAPSHOT_PATTERN.test(name)), { now, pruneDays, keep: 0 });
  const remove = (files) => {
    for (const file of files) rmSync(file.path);
    return files.map((file) => relative(paths.root, file.path).split(sep).join('/')).sort();
  };
  return { traces: remove(traces.pruned), artifacts: remove(snapshots.pruned) };
}

// --- inputs -----------------------------------------------------------------

function readJson(path) {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/** Split health.md into `## Heading` sections with their table rows and plain lines. */
export function parseHealthSections(markdown) {
  const sections = new Map();
  let current = null;
  for (const raw of String(markdown ?? '').split('\n')) {
    const heading = /^##\s+(.+?)\s*$/.exec(raw);
    if (heading) {
      current = { title: heading[1], header: null, rows: [], lines: [] };
      sections.set(current.title, current);
      continue;
    }
    if (!current) continue;
    const line = raw.trim();
    if (!line) continue;
    if (!line.startsWith('|')) {
      current.lines.push(line);
      continue;
    }
    const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
    if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) continue;
    if (current.header === null) current.header = cells;
    else current.rows.push(cells);
  }
  return sections;
}

/** `Generated: <iso>` line of health.md, or null. */
export function healthGeneratedAt(markdown) {
  const match = /^Generated:\s*(.+?)\s*$/m.exec(String(markdown ?? ''));
  return match ? match[1] : null;
}

function cellOf(row, header, pattern) {
  const index = (header ?? []).findIndex((title) => pattern.test(title));
  return index === -1 ? undefined : row[index];
}

/** Measured skills table from health.md. */
export function skillsFromHealth(sections) {
  const table = sections.get('Measured skills');
  if (!table) return [];
  return table.rows.map((row) => ({
    name: String(cellOf(row, table.header, /^skill$/i) ?? '').replace(/`/g, ''),
    versions: String(cellOf(row, table.header, /versions/i) ?? '-'),
    references: Number(cellOf(row, table.header, /references/i) ?? 0) || 0,
    tokens: Number(cellOf(row, table.header, /tokens/i) ?? 0) || 0,
    lastSynced: String(cellOf(row, table.header, /synced/i) ?? '-'),
  }));
}

/** Source freshness summary and oldest-docs table from health.md, or null. */
export function freshnessFromHealth(sections) {
  const section = sections.get('Source freshness');
  if (!section) return null;
  return {
    summary: section.lines.filter((line) => line.startsWith('- ')).map((line) => line.slice(2)),
    oldest: section.rows.map((row) => ({
      path: String(row[0] ?? '').replace(/`/g, ''),
      msDate: String(row[1] ?? '-'),
      ageDays: Number(row[2]) || 0,
    })),
  };
}

/**
 * Tolerant JSONL history: one sample per line with `ts` (or `generatedAt`) and
 * either `gauges`/`metrics` or flat numeric fields. Junk lines are skipped.
 */
export function parseMetricsHistory(text) {
  const entries = [];
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
    const source = record.gauges && typeof record.gauges === 'object' ? record.gauges : record.metrics && typeof record.metrics === 'object' ? record.metrics : record;
    const gauges = {};
    for (const [key, value] of Object.entries(source)) {
      if (typeof value === 'number' && Number.isFinite(value)) gauges[key] = value;
    }
    entries.push({ ts: record.ts ?? record.generatedAt ?? record.timestamp ?? null, command: record.command ?? null, gauges });
  }
  return entries.sort((a, b) => String(a.ts ?? '').localeCompare(String(b.ts ?? '')));
}

function pct(value) {
  const number = Number(value);
  return Number.isFinite(number) ? `${(number * 100).toFixed(0)}%` : '-';
}

function gate(name, status, detail, artifact) {
  return { name, status, detail, artifact };
}

/** One row per gate, derived from the structured artifacts (pending when absent). */
export function buildGates({ validate, audit, baseline, evals, metricsByCommand }) {
  const gates = [];
  gates.push(
    validate
      ? gate('validate', (validate.errors ?? []).length === 0 ? 'PASS' : 'FAIL', `${(validate.errors ?? []).length} errors, ${(validate.warnings ?? []).length} warnings`, 'reports/latest/validate.json')
      : gate('validate', 'pending', 'not run', 'reports/latest/validate.json'),
  );
  const routing = evals?.routing;
  gates.push(
    routing
      ? gate('eval routing', Number(routing.accuracy) >= Number(routing.minAccuracy) ? 'PASS' : 'FAIL', `${pct(routing.accuracy)} (min ${pct(routing.minAccuracy)}), ${routing.correct ?? 0}/${routing.cases ?? 0} cases`, 'reports/evals.json')
      : gate('eval routing', 'pending', 'not run', 'reports/evals.json'),
  );
  const golden = evals?.golden ?? [];
  gates.push(
    evals
      ? gate('eval golden QA', golden.every((item) => item.ok) ? 'PASS' : 'FAIL', `${golden.filter((item) => item.ok).length}/${golden.length}`, 'reports/evals.json')
      : gate('eval golden QA', 'pending', 'not run', 'reports/evals.json'),
  );
  gates.push(
    audit
      ? gate(
          'audit manifest',
          (audit.problems ?? []).length === 0 && (audit.missingFromManifest ?? []).length === 0 && (audit.extraInManifest ?? []).length === 0 ? 'PASS' : 'FAIL',
          `${(audit.problems ?? []).length} problems, ${(audit.missingFromManifest ?? []).length} missing, ${(audit.extraInManifest ?? []).length} extra`,
          'reports/latest/audit.json',
        )
      : gate('audit manifest', 'pending', 'not run', 'reports/latest/audit.json'),
  );
  gates.push(
    baseline
      ? gate('baseline', baseline.check ? (baseline.ok ? 'PASS' : 'FAIL') : 'not enforced', baseline.check ? `${(baseline.violations ?? []).length} violation(s)` : 'run report --check', 'reports/latest/baseline-check.json')
      : gate('baseline', 'pending', 'not run', 'reports/latest/baseline-check.json'),
  );
  const unmatched = metricsByCommand.trace?.gauges?.unmatched_sources;
  gates.push(
    typeof unmatched === 'number'
      ? gate('trace provenance', unmatched === 0 ? 'PASS' : 'FAIL', `${unmatched} unmatched source(s)`, 'reports/metrics/trace.json')
      : gate('trace provenance', 'pending', 'not run', 'reports/metrics/trace.json'),
  );
  return gates;
}

/** Freshness-relevant gauges across every metrics file, sorted. */
export function freshnessSignals(metricsByCommand) {
  const signals = [];
  for (const command of Object.keys(metricsByCommand).sort()) {
    const gauges = metricsByCommand[command]?.gauges ?? {};
    for (const metric of Object.keys(gauges).sort()) {
      if (!/stale|fresh|online_links|unmatched/i.test(metric)) continue;
      signals.push({ command, metric, value: gauges[metric] });
    }
  }
  return signals;
}

function baselineView(baseline) {
  if (!baseline) return null;
  return {
    check: Boolean(baseline.check),
    ok: Boolean(baseline.ok),
    rows: Object.entries(baseline.metrics ?? {}).map(([metric, entry]) => ({
      metric,
      value: entry?.value ?? '-',
      threshold: [entry?.min !== null && entry?.min !== undefined ? `>= ${entry.min}` : '', entry?.max !== null && entry?.max !== undefined ? `<= ${entry.max}` : ''].filter(Boolean).join(' and ') || '-',
      status: entry?.status ?? 'missing',
    })),
    violations: (baseline.violations ?? []).map((violation) => violation.msg ?? String(violation)),
  };
}

// --- HTML -------------------------------------------------------------------

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Escape untrusted text for HTML text nodes and attributes. */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ENTITIES[character]);
}

function code(value) {
  return `<code>${escapeHtml(value)}</code>`;
}

function badge(status) {
  const text = String(status ?? 'pending');
  const kind = /^pass$/i.test(text) || /^ok$/i.test(text) ? 'pass' : /^fail$/i.test(text) ? 'fail' : 'pending';
  return `<span class="badge ${kind}">${escapeHtml(text)}</span>`;
}

/** Markup that a table cell must render verbatim instead of escaping. */
function html(markup) {
  return { html: markup };
}

function cellHtml(cell) {
  return cell && typeof cell === 'object' && 'html' in cell ? cell.html : escapeHtml(cell);
}

function table(headers, rows, { empty = 'No data.' } = {}) {
  if (!rows || rows.length === 0) return `<p class="empty">${escapeHtml(empty)}</p>`;
  return [
    '<table>',
    `<thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join('')}</tr></thead>`,
    '<tbody>',
    ...rows.map((row) => `<tr>${row.map((cell) => `<td>${cellHtml(cell)}</td>`).join('')}</tr>`),
    '</tbody>',
    '</table>',
  ].join('\n');
}

function section(id, title, body) {
  return `<section id="${id}">\n<h2>${escapeHtml(title)}</h2>\n${body}\n</section>`;
}

const STYLE = `
:root {
  color-scheme: light dark;
  --bg: #f6f8fa;
  --card: #ffffff;
  --text: #1f2328;
  --muted: #59636e;
  --border: #d1d9e0;
  --ok: #1a7f37;
  --fail: #cf222e;
  --pending: #9a6700;
}
@media (prefers-color-scheme: dark) {
  :root { --bg: #0d1117; --card: #151b23; --text: #e6edf3; --muted: #9198a1; --border: #3d444d; --ok: #3fb950; --fail: #f85149; --pending: #d29922; }
}
* { box-sizing: border-box; }
body { margin: 0; padding: 2rem 1.25rem 4rem; background: var(--bg); color: var(--text); font: 15px/1.55 system-ui, -apple-system, "Segoe UI", sans-serif; }
header, main { max-width: 1100px; margin-left: auto; margin-right: auto; }
header { margin-bottom: 1.25rem; }
h1 { margin: 0 0 .25rem; font-size: 1.55rem; }
h2 { margin: 0 0 .75rem; font-size: 1.05rem; }
.meta { margin: 0; color: var(--muted); font-size: 13px; }
section { margin: 0 0 1rem; padding: 1rem 1.25rem; overflow-x: auto; background: var(--card); border: 1px solid var(--border); border-radius: 8px; }
table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
th, td { padding: .4rem .6rem; text-align: left; vertical-align: top; border-bottom: 1px solid var(--border); }
th { color: var(--muted); font-weight: 600; white-space: nowrap; }
tbody tr:last-child td { border-bottom: 0; }
code { font: 12.5px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.badge { display: inline-block; padding: 0 .45rem; border: 1px solid currentColor; border-radius: 999px; font-size: 11.5px; font-weight: 600; line-height: 1.5; }
.badge.pass { color: var(--ok); }
.badge.fail { color: var(--fail); }
.badge.pending { color: var(--pending); }
.empty { margin: 0; color: var(--muted); }
p { margin: 0 0 .6rem; }
ul { margin: 0 0 .6rem; padding-left: 1.2rem; }
`;

function page({ title, generatedAt, subtitle, sections }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
<h1>${escapeHtml(title)}</h1>
<p class="meta">Generated <time datetime="${escapeHtml(generatedAt)}">${escapeHtml(generatedAt)}</time>${subtitle ? ` · ${escapeHtml(subtitle)}` : ''}</p>
</header>
<main>
${sections.join('\n')}
</main>
</body>
</html>
`;
}

function renderGates(gates) {
  return section(
    'status-gates',
    'Status gates',
    table(
      ['Gate', 'Result', 'Detail', 'Artifact'],
      gates.map((entry) => [escapeHtml(entry.name), html(badge(entry.status)), escapeHtml(entry.detail), html(code(entry.artifact))]),
      { empty: 'No gates yet. Run `node tools/cli.mjs pipeline`.' },
    ),
  );
}

function renderSkills(skills) {
  return section(
    'skills',
    'Skills',
    table(
      ['Skill', '.NET versions', 'References', 'Est. tokens', 'Last synced'],
      skills.map((skill) => [html(code(skill.name)), escapeHtml(skill.versions), String(skill.references), String(skill.tokens), escapeHtml(skill.lastSynced)]),
      { empty: 'No skills table yet. Run `node tools/cli.mjs report` first.' },
    ),
  );
}

function renderBaseline(view) {
  if (!view) return section('baseline', 'Baseline', '<p class="empty">No reports/latest/baseline-check.json yet. Run <code>report --check</code>.</p>');
  const rows = view.rows.map((row) => [html(code(row.metric)), escapeHtml(row.value), escapeHtml(row.threshold), html(badge(row.status))]);
  const violations = view.violations.length ? `<ul>${view.violations.map((message) => `<li>${escapeHtml(message)}</li>`).join('')}</ul>` : '';
  return section('baseline', 'Baseline', `<p>Gate: ${badge(view.check ? (view.ok ? 'PASS' : 'FAIL') : 'not enforced')}</p>${table(['Metric', 'Value', 'Threshold', 'Result'], rows, { empty: 'No baseline metrics.' })}${violations}`);
}

function renderEvals(evals) {
  if (!evals) return section('evals', 'Evals', '<p class="empty">No reports/evals.json yet. Run <code>node tools/cli.mjs eval</code>.</p>');
  const routing = evals.routing ?? {};
  const accuracy = Number(routing.accuracy ?? 0);
  const min = Number(routing.minAccuracy ?? 0);
  const summary = `<p>Routing ${badge(accuracy >= min ? 'PASS' : 'FAIL')} ${escapeHtml(routing.mode ?? 'unknown')}: ${escapeHtml(`${routing.correct ?? 0}/${routing.cases ?? 0}`)} cases, accuracy ${escapeHtml(pct(accuracy))} (min ${escapeHtml(pct(min))}).</p>`;
  const golden = evals.golden ?? [];
  const rows = golden.map((item) => [html(code(item.skill ?? '-')), escapeHtml(item.question ?? '-'), html(badge(item.ok ? 'PASS' : 'FAIL')), escapeHtml((item.missing ?? []).join(', ') || '-')]);
  const errors = (evals.errors ?? []).length ? `<ul>${evals.errors.map((message) => `<li>${escapeHtml(message)}</li>`).join('')}</ul>` : '';
  return section('evals', 'Evals', `${summary}${table(['Skill', 'Question', 'Result', 'Missing facts'], rows, { empty: 'No golden QA cases.' })}${errors}`);
}

function renderFreshness(freshness, signals) {
  const parts = [];
  if (freshness) {
    parts.push(`<ul>${freshness.summary.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}</ul>`);
    parts.push(
      table(
        ['Oldest source docs', 'ms_date', 'Age (days)'],
        freshness.oldest.map((doc) => [html(code(doc.path)), escapeHtml(doc.msDate), String(doc.ageDays)]),
        { empty: 'No dated source docs.' },
      ),
    );
  } else {
    parts.push('<p class="empty">No source freshness in reports/health.md (normalized cache absent). Run <code>build</code> and <code>report</code>.</p>');
  }
  parts.push(
    table(
      ['Command', 'Signal', 'Value'],
      signals.map((signal) => [html(code(signal.command)), html(code(signal.metric)), escapeHtml(signal.value)]),
      { empty: 'No freshness metrics yet.' },
    ),
  );
  return section('fresh-sources', 'Fresh sources', parts.join('\n'));
}

function renderTrend(entries) {
  if (entries.length === 0) {
    return section('trend', 'Trend', '<p class="empty">No reports/metrics/history.jsonl yet; the trend appears once metrics history is appended.</p>');
  }
  const recent = entries.slice(-30);
  const columns = [...new Set(recent.flatMap((entry) => Object.keys(entry.gauges)))].sort();
  const rows = recent.map((entry) => [escapeHtml(entry.ts ?? '-'), escapeHtml(entry.command ?? '-'), ...columns.map((column) => escapeHtml(entry.gauges[column] ?? '·'))]);
  return section('trend', 'Trend', table(['Time', 'Command', ...columns], rows));
}

/** Self-contained dashboard: inline CSS, no external JS, CDN or asset. */
export function renderDashboard({ generatedAt, healthGeneratedAt: healthAt = null, gates = [], skills = [], baseline = null, evals = null, freshness = null, signals = [], trend = [] }) {
  return page({
    title: 'dotnet-Super-Skills dashboard',
    generatedAt,
    subtitle: `health report: ${healthAt ?? 'pending'}`,
    sections: [renderGates(gates), renderSkills(skills), renderBaseline(baseline), renderEvals(evals), renderFreshness(freshness, signals), renderTrend(trend)],
  });
}

// --- command ----------------------------------------------------------------

function intArg(value, fallback, flag) {
  if (value === undefined) return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0) throw new Error(`${flag} expects a non-negative integer, got: ${value}`);
  return number;
}

function resolveNow(value) {
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) throw new Error(`invalid --now: ${value} (expected an ISO timestamp)`);
  return date;
}

/**
 * Render reports/dashboard.html from the existing report artifacts and apply
 * the retention policy. Every input is optional: missing artifacts render as
 * pending instead of failing.
 */
export function runDashboard({ root = process.cwd(), args = {}, now } = {}) {
  const paths = repoPaths(root);
  const at = resolveNow(now ?? args.now ?? new Date());
  const pruneDays = intArg(args['prune-days'], DEFAULT_PRUNE_DAYS, '--prune-days');
  const keep = intArg(args.keep, DEFAULT_KEEP, '--keep');

  const pruned = pruneReports(paths, { now: at, pruneDays, keep });

  const healthPath = join(paths.reports, 'health.md');
  const health = existsSync(healthPath) ? readFileSync(healthPath, 'utf8') : '';
  const sections = parseHealthSections(health);
  const metricsByCommand = readMetrics(paths.metrics);
  const evals = readJson(join(paths.reports, 'evals.json'));
  const baseline = readJson(join(paths.latest, 'baseline-check.json'));
  const historyPath = join(paths.metrics, 'history.jsonl');
  const trend = existsSync(historyPath) ? parseMetricsHistory(readFileSync(historyPath, 'utf8')) : [];

  const htmlText = renderDashboard({
    generatedAt: at.toISOString(),
    healthGeneratedAt: healthGeneratedAt(health),
    gates: buildGates({ validate: readJson(join(paths.latest, 'validate.json')), audit: readJson(join(paths.latest, 'audit.json')), baseline, evals, metricsByCommand }),
    skills: skillsFromHealth(sections),
    baseline: baselineView(baseline),
    evals,
    freshness: freshnessFromHealth(sections),
    signals: freshnessSignals(metricsByCommand),
    trend,
  });

  mkdirSync(paths.reports, { recursive: true });
  const out = join(paths.reports, 'dashboard.html');
  writeFileSync(out, htmlText);
  return {
    generatedAt: at.toISOString(),
    dashboard: relative(root, out).split(sep).join('/'),
    sections: SECTIONS,
    pruned,
    trendRows: trend.length,
  };
}

function main() {
  const root = findRepoRoot();
  const args = parseArgs(process.argv.slice(2));
  let summary;
  try {
    summary = runDashboard({ root, args });
  } catch (error) {
    console.error(`dashboard: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (args.json) {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
    return;
  }
  const pruned = summary.pruned.traces.length + summary.pruned.artifacts.length;
  console.log(`dashboard: ${summary.dashboard} (${summary.sections.length} sections, ${summary.trendRows} trend row(s), ${pruned} pruned)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
