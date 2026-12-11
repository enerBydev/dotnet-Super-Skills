import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SECTIONS, escapeHtml, parseHealthSections, parseMetricsHistory, runDashboard, selectExpired, skillsFromHealth } from '../tools/dashboard.mjs';
import { tempDir, write } from './helpers.mjs';

const NOW = '2026-12-11T12:00:00.000Z';

function sandbox() {
  const root = tempDir('dashboard-');
  write(root, 'reports/health.md', '# Health report\n\nGenerated: 2026-12-11T10:00:00.000Z\n\n## Status\n\n| Check | Result | Artifact |\n| --- | --- | --- |\n| validate | PASS (0 errors, 0 warnings) | `reports/latest/validate.json` |\n\n## Measured skills\n\n| Skill | .NET versions | References | Est. tokens | Last synced |\n| --- | --- | --- | --- | --- |\n| `dotnet-core` | 10.0 | 2 | 1234 | 2026-12-08 |\n\n## Source freshness\n\n- Normalized source docs: 3 (dated: 3, undated: 0, invalid ms_date: 0)\n- Older than 365 days: 1\n\n| Oldest source docs | ms_date | Age (days) |\n| --- | --- | --- |\n| `fixture/old.md` | 2000-01-01 | 9000 |\n');
  write(root, 'reports/latest/validate.json', JSON.stringify({ errors: [], warnings: [] }));
  write(root, 'reports/latest/audit.json', JSON.stringify({ problems: [], missingFromManifest: [], extraInManifest: [] }));
  write(root, 'reports/latest/baseline-check.json', JSON.stringify({ check: true, ok: false, violations: [{ msg: 'eval.routing_accuracy=0.5 below min 0.7' }], metrics: { 'eval.routing_accuracy': { value: 0.5, min: 0.7, max: null, status: 'fail' } } }));
  write(root, 'reports/evals.json', JSON.stringify({ routing: { mode: 'lexical-proxy', cases: 4, correct: 3, accuracy: 0.75, minAccuracy: 0.7 }, golden: [{ skill: 'dotnet-core', question: 'q1', ok: true, missing: [] }, { skill: 'dotnet-core', question: 'q2', ok: false, missing: ['span'] }], errors: [] }));
  write(root, 'reports/metrics/trace.json', JSON.stringify({ command: 'trace', gauges: { unmatched_sources: 0 } }));
  write(root, 'reports/metrics/validate.json', JSON.stringify({ command: 'validate', gauges: { stale_references: 2 } }));
  return root;
}

test('dashboard: html has every section, is self-contained and renders the data', () => {
  const root = sandbox();
  const summary = runDashboard({ root, args: {}, now: NOW });
  assert.equal(summary.dashboard, 'reports/dashboard.html');
  const html = readFileSync(join(root, 'reports/dashboard.html'), 'utf8');
  for (const id of SECTIONS) assert.match(html, new RegExp(`<section id="${id}">`), `missing section ${id}`);
  assert.match(html, /<!doctype html>/);
  assert.match(html, /<style>[\s\S]*<\/style>/);
  assert.doesNotMatch(html, /<script/i, 'dashboard must not ship JavaScript');
  // No external asset: no http(s) URL in any src/href attribute.
  assert.doesNotMatch(html, /(?:src|href)\s*=\s*["']https?:/i);
  assert.doesNotMatch(html, /@import|url\(\s*["']?https?:/i);
  assert.match(html, /Generated <time datetime="2026-12-11T12:00:00\.000Z">/);
  assert.match(html, /health report: 2026-12-11T10:00:00\.000Z/);
  assert.match(html, /validate<\/td><td><span class="badge pass">PASS/);
  assert.match(html, /eval routing<\/td><td><span class="badge pass">PASS/);
  assert.match(html, /75% \(min 70%\), 3\/4 cases/);
  assert.match(html, /eval golden QA<\/td><td><span class="badge fail">FAIL<\/span><\/td><td>1\/2/);
  assert.match(html, /baseline<\/td><td><span class="badge fail">FAIL<\/span><\/td><td>1 violation\(s\)/);
  assert.match(html, /eval\.routing_accuracy=0\.5 below min 0\.7/);
  assert.match(html, /<code>dotnet-core<\/code><\/td><td>10\.0<\/td><td>2<\/td><td>1234<\/td><td>2026-12-08/);
  assert.match(html, /fixture\/old\.md/);
  assert.match(html, /Older than 365 days: 1/);
  assert.match(html, /stale_references/);
  assert.match(html, /No reports\/metrics\/history\.jsonl yet/);
});

test('dashboard: missing artifacts render as pending instead of failing', () => {
  const root = tempDir('dashboard-');
  const summary = runDashboard({ root, args: {}, now: NOW });
  assert.deepEqual(summary.pruned, { traces: [], artifacts: [] });
  const html = readFileSync(join(root, 'reports/dashboard.html'), 'utf8');
  for (const id of SECTIONS) assert.match(html, new RegExp(`<section id="${id}">`));
  assert.match(html, /validate<\/td><td><span class="badge pending">pending/);
  assert.match(html, /No skills table yet/);
  assert.match(html, /No source freshness in reports\/health\.md/);
});

test('dashboard: trend table appears when reports/metrics/history.jsonl exists', () => {
  const root = sandbox();
  const history = [
    JSON.stringify({ ts: '2026-12-01T00:00:00.000Z', command: 'validate', gauges: { errors: 0, routing_accuracy: 0.8 } }),
    'not json at all',
    JSON.stringify({ ts: '2026-12-02T00:00:00.000Z', command: 'eval', metrics: { routing_accuracy: 0.9, golden_passed: 5 } }),
    JSON.stringify({ ts: '2026-12-03T00:00:00.000Z', command: 'report', errors: 1 }),
  ].join('\n');
  write(root, 'reports/metrics/history.jsonl', `${history}\n`);
  assert.deepEqual(parseMetricsHistory(history).map((entry) => entry.command), ['validate', 'eval', 'report']);
  assert.deepEqual(parseMetricsHistory(history)[1].gauges, { routing_accuracy: 0.9, golden_passed: 5 });
  const summary = runDashboard({ root, args: {}, now: NOW });
  assert.equal(summary.trendRows, 3);
  const html = readFileSync(join(root, 'reports/dashboard.html'), 'utf8');
  assert.match(html, /<section id="trend">\n<h2>Trend<\/h2>\n<table>/);
  assert.match(html, /2026-12-02T00:00:00\.000Z<\/td><td>eval/);
  assert.doesNotMatch(html, /No reports\/metrics\/history\.jsonl yet/);
});

test('dashboard: --json prints the summary', () => {
  const root = sandbox();
  const summary = runDashboard({ root, args: { json: true }, now: NOW });
  assert.deepEqual(Object.keys(summary).sort(), ['dashboard', 'generatedAt', 'pruned', 'sections', 'trendRows']);
});

test('dashboard: prune removes only old traces and keeps the last N', () => {
  const root = sandbox();
  const now = new Date(NOW);
  const day = 24 * 60 * 60 * 1000;
  const stamp = (offsetDays) => {
    const date = new Date(now.getTime() - offsetDays * day);
    return date.toISOString().replace(/[-:]/g, '').slice(0, 15);
  };
  const traces = [1, 2, 3, 40, 41, 60].map((days) => `${stamp(days)}-abc-validate.jsonl`);
  for (const name of traces) write(root, `reports/traces/${name}`, '{}\n');
  write(root, 'reports/traces/notes.txt', 'not a trace');
  write(root, `reports/dashboard-${stamp(45).replace('-', '')}.html`, 'old snapshot');
  write(root, `reports/dashboard-${stamp(2).replace('-', '')}.html`, 'recent snapshot');
  write(root, 'reports/health.md', 'recent canonical artifact');

  // --keep 0: only the 30-day window decides, so the 40, 41 and 60 day old traces go.
  const summary = runDashboard({ root, args: { keep: '0' }, now: NOW });
  assert.deepEqual(summary.pruned.traces, [`reports/traces/${traces[3]}`, `reports/traces/${traces[4]}`, `reports/traces/${traces[5]}`].sort());
  assert.deepEqual(readdirSync(join(root, 'reports/traces')).sort(), [traces[0], traces[1], traces[2], 'notes.txt'].sort());
  assert.equal(existsSync(join(root, 'reports/health.md')), true);
  assert.equal(existsSync(join(root, 'reports/dashboard.html')), true);
  assert.equal(readdirSync(join(root, 'reports')).filter((name) => /^dashboard-\d{8}T\d{6}\.html$/.test(name)).length, 1);

  // keep 2 protects the newest two; the third trace is 3 days old, still inside
  // the 30-day window, so nothing new is pruned.
  const second = runDashboard({ root, args: { 'prune-days': '30', keep: '2' }, now: NOW });
  assert.deepEqual(second.pruned.traces, []);
  assert.deepEqual(readdirSync(join(root, 'reports/traces')).sort(), [traces[0], traces[1], traces[2], 'notes.txt'].sort());

  // prune-days 0 prunes everything outside the keep window.
  const third = runDashboard({ root, args: { 'prune-days': '0', keep: '1' }, now: NOW });
  assert.deepEqual(third.pruned.traces, [`reports/traces/${traces[1]}`, `reports/traces/${traces[2]}`].sort());
  assert.deepEqual(readdirSync(join(root, 'reports/traces')).sort(), [traces[0], 'notes.txt'].sort());
});

test('dashboard: prune is deterministic with --now and never touches sources', () => {
  const root = sandbox();
  write(root, 'reports/traces/20260101T000000-aaa-validate.jsonl', '{}\n');
  write(root, 'skills/x/SKILL.md', '---\nname: x\ndescription: demo\n---\n# x\n');
  const first = runDashboard({ root, args: { keep: '0' }, now: NOW });
  assert.deepEqual(first.pruned.traces, ['reports/traces/20260101T000000-aaa-validate.jsonl']);
  assert.equal(existsSync(join(root, 'skills/x/SKILL.md')), true);
  const second = runDashboard({ root, args: { keep: '0' }, now: NOW });
  assert.deepEqual(second.pruned.traces, [], 'nothing left to prune');
});

test('dashboard: invalid --now, --prune-days or --keep fail', () => {
  const root = sandbox();
  assert.throws(() => runDashboard({ root, args: {}, now: 'not-a-date' }), /invalid --now/);
  assert.throws(() => runDashboard({ root, args: { 'prune-days': '-1' }, now: NOW }), /--prune-days expects a non-negative integer/);
  assert.throws(() => runDashboard({ root, args: { keep: 'lots' }, now: NOW }), /--keep expects a non-negative integer/);
});

test('dashboard: selectExpired keeps the newest N by name timestamp, not mtime', () => {
  const files = [
    { name: '20260101T000000-a.jsonl', path: 'a', time: Date.UTC(2026, 0, 1) },
    { name: '20261201T000000-b.jsonl', path: 'b', time: Date.UTC(2026, 11, 1) },
    { name: '20261001T000000-c.jsonl', path: 'c', time: Date.UTC(2026, 9, 1) },
  ];
  const { kept, pruned } = selectExpired(files, { now: new Date(NOW), pruneDays: 0, keep: 1 });
  assert.deepEqual(kept.map((file) => file.name), ['20261201T000000-b.jsonl']);
  assert.deepEqual(pruned.map((file) => file.name).sort(), ['20260101T000000-a.jsonl', '20261001T000000-c.jsonl']);
});

test('dashboard: escapeHtml neutralizes markup from report data', () => {
  assert.equal(escapeHtml('<img src=x onerror="alert(1)">'), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
  assert.equal(escapeHtml("it's"), 'it&#39;s');
});

test('dashboard: parses health.md sections without depending on formatting noise', () => {
  const sections = parseHealthSections('intro\n\n## Measured skills\n\n| Skill | References |\n| :--- | ---: |\n| `a` | 3 |\n\n- note\n\n## Baseline\n\n- Gate: PASS\n');
  assert.equal([...sections.keys()].join(','), 'Measured skills,Baseline');
  assert.deepEqual(sections.get('Baseline').lines, ['- Gate: PASS']);
  assert.deepEqual(skillsFromHealth(sections), [{ name: 'a', versions: '-', references: 3, tokens: 0, lastSynced: '-' }]);
});
