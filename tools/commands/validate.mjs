import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { classifyFreshness, parseDate } from '../lib/freshness.mjs';
import { checkLinks } from '../lib/link-check.mjs';
import { classifyLink, estimateTokens, extractLinks } from '../lib/markdown.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { loadSkills } from '../lib/skills.mjs';
import { parseYaml } from '../lib/yaml.mjs';

const LIMITS = { skill: 1500, reference: 6000, total: 40000 };
const KINDS = new Set(['docs-repo', 'api-meta', 'samples', 'release-notes', 'spec', 'site', 'feed', 'local']);

/**
 * Static contract check over sources, versions and skills:
 * schema, budgets, provenance fields and local links.
 */
export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const paths = repoPaths(root);
  const errors = [];
  const warnings = [];
  const err = (file, msg) => errors.push({ file, msg });
  const warn = (file, msg) => warnings.push({ file, msg });

  // --- freshness window -----------------------------------------------------
  const todayArg = args.today === undefined ? null : String(args.today);
  const parsedToday = todayArg === null ? null : parseDate(todayArg);
  if (todayArg !== null && !parsedToday) err('--today', `invalid date (expected YYYY-MM-DD): ${todayArg}`);
  const today = parsedToday ?? new Date();
  let staleReferences = 0;
  const remoteLinks = new Map();

  // --- sources registry -----------------------------------------------------
  const sources = [];
  const sourcesPath = join(paths.shared, 'sources.yaml');
  if (!existsSync(sourcesPath)) {
    err('shared/sources.yaml', 'missing');
  } else {
    try {
      const config = parseYaml(readFileSync(sourcesPath, 'utf8')) ?? {};
      sources.push(...(config.sources ?? []));
      if (sources.length === 0) err('shared/sources.yaml', 'no sources defined');
      const ids = new Set();
      for (const source of sources) {
        const where = `shared/sources.yaml#${source?.id ?? '?'}`;
        if (!source?.id) { err(where, 'missing id'); continue; }
        if (ids.has(source.id)) err(where, 'duplicate id');
        ids.add(source.id);
        if (!KINDS.has(source.kind)) err(where, `invalid kind: ${source.kind}`);
        if (!/^https?:\/\//.test(String(source.url ?? ''))) err(where, 'url must be http(s)');
        if (source.public_url && !/^https?:\/\//.test(String(source.public_url))) err(where, 'public_url must be http(s)');
        if (!source.license) err(where, 'missing license');
        if (!Array.isArray(source.tech) || source.tech.length === 0) err(where, 'missing tech[]');
      }
    } catch (error) {
      err('shared/sources.yaml', error.message);
    }
  }

  // --- version matrix -------------------------------------------------------
  const channels = [];
  const versionsPath = join(paths.shared, 'versions.yaml');
  if (!existsSync(versionsPath)) {
    err('shared/versions.yaml', 'missing');
  } else {
    try {
      const config = parseYaml(readFileSync(versionsPath, 'utf8')) ?? {};
      channels.push(...(config.channels ?? []));
      for (const channel of channels) {
        if (!channel.version || !channel.status) err('shared/versions.yaml', `invalid channel: ${JSON.stringify(channel)}`);
      }
    } catch (error) {
      err('shared/versions.yaml', error.message);
    }
  }
  const knownVersions = new Set(channels.map((channel) => String(channel.version)));
  const eolVersions = new Set(channels.filter((channel) => channel.status === 'eol').map((channel) => String(channel.version)));

  // --- skills ---------------------------------------------------------------
  const skills = loadSkills(root);
  if (skills.length === 0) err('skills/', 'no skills found');
  const eolDeclarations = [];
  for (const skill of skills) {
    const rel = `skills/${skill.name}/SKILL.md`;
    if (skill.data.name !== skill.name) err(rel, `front matter name "${skill.data.name}" must match directory "${skill.name}"`);
    const description = String(skill.data.description ?? '').trim();
    if (description.length < 20) err(rel, 'description missing or too short (< 20 chars)');
    const tokens = estimateTokens(skill.raw);
    metrics.gauge(`tokens.${skill.name}.skill`, tokens);
    if (tokens > LIMITS.skill) err(rel, `token budget exceeded (${tokens} > ${LIMITS.skill})`);
    checkLocalLinks(rel, dirname(skill.path), skill.body, err);
    if (/\b(TODO|FIXME|TBD)\b/.test(skill.body)) warn(rel, 'contains TODO/FIXME/TBD marker');
    collectRemoteLinks(rel, skill.body, remoteLinks);
    for (const version of skill.data.metadata?.versions ?? []) {
      if (!knownVersions.has(String(version))) err(rel, `unknown .NET version ${version}`);
    }
    const eolDeclared = [].concat(skill.data.metadata?.versions ?? []).map(String).filter((version) => eolVersions.has(version));
    if (eolDeclared.length > 0) eolDeclarations.push({ skill: skill.name, versions: eolDeclared });
    let total = tokens;
    for (const reference of skill.references) {
      const rtokens = estimateTokens(reference.raw);
      total += rtokens;
      metrics.gauge(`tokens.${skill.name}.${reference.file.split('/').pop()}`, rtokens);
      if (rtokens > LIMITS.reference) err(reference.file, `token budget exceeded (${rtokens} > ${LIMITS.reference})`);
      if (!reference.data.title) err(reference.file, 'missing title');
      if (!Array.isArray(reference.data.sources) || reference.data.sources.length === 0) {
        err(reference.file, 'missing sources[]');
      } else {
        for (const url of reference.data.sources) {
          if (!/^https?:\/\//.test(String(url))) {
            err(reference.file, `invalid source url: ${url}`);
          } else {
            remoteLinks.set(String(url), remoteLinks.get(String(url)) ?? reference.file);
          }
        }
      }
      if (!reference.data.last_verified) {
        err(reference.file, 'missing last_verified');
      } else if (!parseDate(reference.data.last_verified)) {
        err(reference.file, `invalid last_verified: ${reference.data.last_verified} (expected YYYY-MM-DD)`);
      } else {
        const freshness = classifyFreshness(reference.data.last_verified, today);
        if (freshness.level !== 'ok') staleReferences++;
        if (freshness.level === 'error') {
          err(reference.file, `stale last_verified: ${reference.data.last_verified} (${freshness.ageDays} days old, > 180)`);
        } else if (freshness.level === 'warn') {
          warn(reference.file, `aging last_verified: ${reference.data.last_verified} (${freshness.ageDays} days old, > 90)`);
        }
      }
      if (!reference.data.license) err(reference.file, 'missing license');
      checkLocalLinks(reference.file, dirname(reference.path), reference.body, err);
      collectRemoteLinks(reference.file, reference.body, remoteLinks);
      if (/\b(TODO|FIXME|TBD)\b/.test(reference.body)) warn(reference.file, 'contains TODO/FIXME/TBD marker');
      if (!skill.body.includes(`references/${reference.file.split('/').pop()}`)) {
        warn(reference.file, 'not linked from SKILL.md');
      }
    }
    metrics.gauge(`tokens.${skill.name}.total`, total);
    if (total > LIMITS.total) err(rel, `skill total budget exceeded (${total} > ${LIMITS.total})`);
  }
  if (eolDeclarations.length > 0) {
    const detail = eolDeclarations.map((item) => `${item.skill} (${item.versions.join(', ')})`).join('; ');
    warn('skills/', `declares EOL .NET version(s): ${detail}; upgrade-first guidance, not support (see shared/versions.yaml)`);
  }

  // Router must point to every sibling skill.
  const router = skills.find((skill) => skill.name === 'dotnet');
  if (router) {
    for (const skill of skills) {
      if (skill.name !== 'dotnet' && !router.body.includes(skill.name)) {
        err('skills/dotnet/SKILL.md', `router does not reference skill ${skill.name}`);
      }
    }
  } else {
    err('skills/dotnet', 'router skill is required');
  }

  // --- online link check (opt-in) --------------------------------------------
  const online = Boolean(args.online || args['online-strict']);
  const onlineStrict = Boolean(args['online-strict']);
  let onlineLinks = [];
  if (online) {
    onlineLinks = await checkLinks([...remoteLinks.keys()]);
    for (const result of onlineLinks) {
      if (result.ok) continue;
      const where = remoteLinks.get(result.url) ?? 'links';
      const detail = `unreachable link: ${result.url} (${result.error ?? `HTTP ${result.status}`})`;
      if (onlineStrict) err(where, detail);
      else warn(where, detail);
    }
  }
  const onlineFailed = onlineLinks.filter((result) => !result.ok).length;

  // --- report ---------------------------------------------------------------
  mkdirSync(paths.latest, { recursive: true });
  writeFileSync(
    join(paths.latest, 'validate.json'),
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        errors,
        warnings,
        checked: { skills: skills.length, references: skills.reduce((n, s) => n + s.references.length, 0), sources: sources.length },
      },
      null,
      2,
    ) + '\n',
  );
  metrics.gauge('skills', skills.length);
  metrics.gauge('references', skills.reduce((n, s) => n + s.references.length, 0));
  metrics.gauge('stale_references', staleReferences);
  metrics.gauge('online_links_checked', online ? onlineLinks.length : 0);
  metrics.gauge('online_links_failed', onlineFailed);
  metrics.gauge('errors', errors.length);
  metrics.gauge('warnings', warnings.length);
  for (const item of errors) log.error('validate.error', { msg: `${item.file}: ${item.msg}` });
  for (const item of warnings) log.warn('validate.warn', { msg: `${item.file}: ${item.msg}` });
  log.info('validate.summary', { msg: `${errors.length} errors, ${warnings.length} warnings, ${skills.length} skills` });
  if (errors.length > 0) process.exitCode = 1;
}

function checkLocalLinks(display, baseDir, body, err) {
  for (const target of extractLinks(body)) {
    if (classifyLink(target) !== 'local') continue;
    const clean = target.split('#')[0];
    if (!clean) continue;
    if (!existsSync(resolve(baseDir, clean))) err(display, `broken local link: ${target}`);
  }
}

/** Collect http(s) links from a markdown body, keeping the first file that mentions each URL. */
function collectRemoteLinks(display, body, remoteLinks) {
  for (const target of extractLinks(body)) {
    if (classifyLink(target) !== 'remote' || !/^https?:\/\//.test(target)) continue;
    remoteLinks.set(target, remoteLinks.get(target) ?? display);
  }
}

