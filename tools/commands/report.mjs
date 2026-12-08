import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { estimateTokens } from '../lib/markdown.mjs';
import { readMetrics } from '../lib/metrics.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { loadSkills, techOf } from '../lib/skills.mjs';
import { parseYaml } from '../lib/yaml.mjs';

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

/** Aggregate metrics, validation, evals and audit into reports/health.md. */
export async function run(ctx) {
  const { root, log, metrics } = ctx;
  const paths = repoPaths(root);
  const skills = loadSkills(root);
  const metricsByCommand = readMetrics(paths.metrics);
  const validate = readJson(join(paths.latest, 'validate.json'));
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

  const lines = ['# Health report', '', `Generated: ${new Date().toISOString()}`, '', '## Status', '', '| Check | Result | Artifact |', '| --- | --- | --- |'];
  lines.push(validate ? `| validate | ${validate.errors.length === 0 ? 'PASS' : 'FAIL'} (${validate.errors.length} errors, ${validate.warnings.length} warnings) | \`reports/latest/validate.json\` |` : '| validate | pending | `reports/latest/validate.json` |');
  lines.push(evals ? `| eval routing (proxy) | ${(evals.routing.accuracy * 100).toFixed(0)}% (min ${(evals.routing.minAccuracy * 100).toFixed(0)}%) | \`reports/evals.json\` |` : '| eval | pending | `reports/evals.json` |');
  if (evals) lines.push(`| eval golden QA | ${evals.golden.filter((item) => item.ok).length}/${evals.golden.length} | \`reports/evals.json\` |`);
  lines.push(
    audit
      ? `| audit manifest | ${audit.problems.length === 0 && audit.missingFromManifest.length === 0 && audit.extraInManifest.length === 0 ? 'PASS' : 'FAIL'} | \`reports/latest/audit.json\` |`
      : '| audit | pending | `reports/latest/audit.json` |',
  );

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

  lines.push('', '## Pillars', '', '| Pillar | Command | Artifact |', '| --- | --- | --- |');
  lines.push('| Test | `npm test` | `test/` |');
  lines.push('| Measure | `node tools/cli.mjs report` | `reports/metrics/*.json` |');
  lines.push('| Trace | `node tools/cli.mjs trace --verify` | `reports/traces/*.jsonl` |');
  lines.push('| Observe | `node tools/cli.mjs report` | `reports/health.md` |');
  lines.push('| Monitor | `node tools/cli.mjs pipeline` + CI | `reports/latest/*.json` |');
  lines.push('', `Commands with metrics in this window: ${Object.keys(metricsByCommand).sort().join(', ') || 'none'}`, '');

  mkdirSync(paths.reports, { recursive: true });
  writeFileSync(join(paths.reports, 'health.md'), lines.join('\n'));
  metrics.gauge('skills', skills.length);
  metrics.gauge('references', allRefs.length);
  metrics.gauge('pending_tech', pendingTech.length);
  log.info('report.written', { msg: 'reports/health.md' });
}
