import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseYaml } from '../lib/yaml.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { POLICY_URL, diffVersions, parseSupportPolicy, serializeVersions, toVersionsConfig } from '../lib/support-policy.mjs';

/** Default fetcher: plain Node fetch (tests inject their own). */
async function defaultFetch(url) {
  const response = await fetch(url, { headers: { 'user-agent': 'dotnet-super-skills versions sync' } });
  if (!response.ok) throw new Error(`versions: fetch ${url} failed: HTTP ${response.status}`);
  return response.text();
}

/**
 * Regenerate shared/versions.yaml from the official .NET support policy.
 * `--check` does not write: it exits 1 when the file would change.
 * The fetcher is injectable (ctx.fetchImpl or --policy <file>) for offline tests.
 */
export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const subcommand = args._?.[0];
  if (subcommand && subcommand !== 'sync') throw new Error(`unknown versions subcommand: ${subcommand} (usage: versions sync [--check] [--policy file])`);
  const paths = repoPaths(root);
  const file = join(paths.shared, 'versions.yaml');
  const previous = existsSync(file) ? parseYaml(readFileSync(file, 'utf8')) ?? {} : {};

  let markdown;
  if (args.policy) {
    const policyFile = String(args.policy);
    if (!existsSync(policyFile)) throw new Error(`versions: policy fixture not found: ${policyFile}`);
    markdown = readFileSync(policyFile, 'utf8');
  } else {
    const fetchImpl = ctx.fetchImpl ?? defaultFetch;
    markdown = await fetchImpl(POLICY_URL);
  }

  const policy = parseSupportPolicy(markdown);
  if (policy.supported.length === 0) throw new Error('versions: no supported versions parsed from the policy page (layout changed?)');
  const today = (ctx.now ? new Date(ctx.now) : new Date()).toISOString().slice(0, 10);
  const next = toVersionsConfig(policy, { verifiedAt: today, policyUrl: POLICY_URL, previous });
  const rendered = serializeVersions(next);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const changed = rendered !== current;
  const changes = diffVersions(previous, next);

  metrics.gauge('supported_versions', policy.supported.length);
  metrics.gauge('eol_versions', policy.eol.length);
  metrics.gauge('versions_changed', changed ? 1 : 0);

  if (args.check) {
    if (changed) {
      for (const change of changes) log.warn('versions.diff', { msg: change });
      log.error('versions.stale', { msg: 'shared/versions.yaml is out of date; run "node tools/cli.mjs versions sync"' });
      process.exitCode = 1;
    } else {
      log.info('versions.current', { msg: 'shared/versions.yaml matches the support policy' });
    }
    return;
  }

  writeFileSync(file, rendered);
  for (const change of changes) log.info('versions.diff', { msg: change });
  log.info('versions.synced', { msg: `shared/versions.yaml (current ${next.current}, lts ${next.lts}, ${next.channels.length} channels)` });
}
