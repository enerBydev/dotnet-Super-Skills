import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitLog } from '../lib/git-log.mjs';
import { parseGaps } from '../lib/gaps.mjs';
import { estimateTokens } from '../lib/markdown.mjs';
import { readMetrics } from '../lib/metrics.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { loadSkills } from '../lib/skills.mjs';

function readJson(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

/**
 * Weekly readable digest into reports/digest.md: pinned sources, commits that
 * moved the source lock, current gates, open knowledge gaps and a skill/token
 * summary. git is injected (ctx.exec) so tests never touch the real history.
 */
export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const paths = repoPaths(root);
  const since = args.since ? String(args.since) : '7 days ago';
  const skills = loadSkills(root);
  const lock = readJson(join(paths.shared, 'source-lock.json')) ?? { sources: {} };
  const validate = readJson(join(paths.latest, 'validate.json'));
  const audit = readJson(join(paths.latest, 'audit.json'));
  const evals = readJson(join(paths.reports, 'evals.json'));
  const metricsByCommand = readMetrics(paths.metrics);
  const gapsText = existsSync(join(root, 'gaps.md')) ? readFileSync(join(root, 'gaps.md'), 'utf8') : '';
  const gaps = parseGaps(gapsText);
  const commits = gitLog({ cwd: root, since, paths: ['shared/source-lock.json'], exec: ctx.exec });

  const rows = skills.map((skill) => ({
    name: skill.name,
    refs: skill.references.length,
    tokens: estimateTokens(skill.raw) + skill.references.reduce((sum, reference) => sum + estimateTokens(reference.raw), 0),
    lastSynced: skill.data.metadata?.last_synced ?? '-',
  }));
  const totalTokens = rows.reduce((sum, row) => sum + row.tokens, 0);

  const lines = ['# Weekly digest', '', `Since: ${since}`, `Generated: ${new Date(ctx.now ?? Date.now()).toISOString()}`, ''];

  lines.push('## Pinned sources', '', '| Source | Commit | Fetched |', '| --- | --- | --- |');
  const pinned = Object.entries(lock.sources ?? {}).sort(([a], [b]) => a.localeCompare(b));
  for (const [id, entry] of pinned) lines.push(`| \`${id}\` | \`${String(entry.commit ?? '?').slice(0, 12)}\` | ${entry.fetchedAt ?? '-'} |`);
  if (pinned.length === 0) lines.push('| - | - | - |');

  lines.push('', `## Source-lock changes (since ${since})`, '');
  if (commits.length === 0) lines.push('- No commits touched `shared/source-lock.json` in this window.');
  for (const commit of commits) lines.push(`- \`${commit.shortHash}\` ${commit.date} ${commit.subject} (${commit.author})`);

  lines.push('', '## Gates', '', '| Gate | Result |', '| --- | --- |');
  lines.push(`| validate | ${validate ? (validate.errors.length === 0 ? `PASS (${validate.warnings.length} warnings)` : `FAIL (${validate.errors.length} errors)`) : 'pending'} |`);
  lines.push(
    `| eval routing | ${evals ? `${(evals.routing.accuracy * 100).toFixed(0)}% (min ${(evals.routing.minAccuracy * 100).toFixed(0)}%)` : 'pending'} |`,
  );
  lines.push(`| eval golden QA | ${evals ? `${evals.golden.filter((item) => item.ok).length}/${evals.golden.length}` : 'pending'} |`);
  lines.push(
    `| audit | ${audit ? (audit.problems.length === 0 && audit.missingFromManifest.length === 0 && audit.extraInManifest.length === 0 ? 'PASS' : 'FAIL') : 'pending'} |`,
  );
  const baseline = readJson(join(paths.latest, 'baseline-check.json'));
  lines.push(`| baseline | ${baseline ? (baseline.ok ? 'PASS' : `FAIL (${baseline.violations.length} violations)`) : 'not run'} |`);
  lines.push(`| commands with metrics | ${Object.keys(metricsByCommand).sort().join(', ') || 'none'} |`);

  lines.push('', `## Open gaps (${gaps.open.length} open, ${gaps.closed.length} closed)`, '');
  if (gaps.open.length === 0) lines.push('- None.');
  gaps.open.forEach((entry, index) => {
    lines.push(`${index + 1}. (${entry.date ?? 'no date'}) ${entry.skill ? `[${entry.skill}] ` : ''}${entry.message}`);
  });

  lines.push('', '## Skills and tokens', '', '| Skill | References | Est. tokens | Last synced |', '| --- | --- | --- | --- |');
  for (const row of rows) lines.push(`| \`${row.name}\` | ${row.refs} | ${row.tokens} | ${row.lastSynced} |`);
  lines.push('', `Total: ${rows.length} skills, ${rows.reduce((sum, row) => sum + row.refs, 0)} references, ~${totalTokens} tokens.`);

  mkdirSync(paths.reports, { recursive: true });
  const out = args.out ? String(args.out) : join(paths.reports, 'digest.md');
  writeFileSync(out, lines.join('\n') + '\n');
  metrics.gauge('skills', rows.length);
  metrics.gauge('total_tokens', totalTokens);
  metrics.gauge('open_gaps', gaps.open.length);
  metrics.gauge('source_lock_commits', commits.length);
  log.info('digest.written', { msg: `${out} (${commits.length} source-lock commits since ${since})` });
}
