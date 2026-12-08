import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sha256 } from '../lib/manifest.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { loadSkills } from '../lib/skills.mjs';
import { parseYaml } from '../lib/yaml.mjs';

/**
 * Provenance chain for every reference: file -> digest -> cited URLs ->
 * registered source (shared/sources.yaml public_url). `--verify` fails when a
 * cited URL is not mapped to any registered source.
 */
export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const paths = repoPaths(root);
  const skills = loadSkills(root);
  const sources = (parseYaml(readFileSync(join(paths.shared, 'sources.yaml'), 'utf8')) ?? {}).sources ?? [];

  const entries = [];
  for (const skill of skills) {
    if (args.skill && skill.name !== args.skill) continue;
    for (const reference of skill.references) {
      const urls = (reference.data.sources ?? []).map(String);
      entries.push({
        skill: skill.name,
        file: reference.file,
        sha256: sha256(readFileSync(reference.path)),
        lastVerified: reference.data.last_verified ?? null,
        versions: reference.data.versions ?? [],
        sources: urls.map((url) => ({
          url,
          matches: sources.filter((source) => source.public_url && url.startsWith(String(source.public_url))).map((source) => source.id),
        })),
      });
    }
  }
  if (args.skill && entries.length === 0) throw new Error(`no references found for skill: ${args.skill}`);

  const unmatched = entries.flatMap((entry) =>
    entry.sources.filter((source) => source.matches.length === 0).map((source) => ({ skill: entry.skill, file: entry.file, url: source.url })),
  );
  metrics.gauge('references', entries.length);
  metrics.gauge('unmatched_sources', unmatched.length);

  if (args.verify) {
    if (entries.length === 0) {
      log.error('trace.empty', { msg: 'no references found' });
      process.exitCode = 1;
    }
    for (const item of unmatched) log.error('trace.unmatched', { msg: `${item.file}: ${item.url}` });
    if (entries.length > 0 && unmatched.length === 0) {
      log.info('trace.verified', { msg: `${entries.length} references, all sources mapped to shared/sources.yaml` });
    }
    if (unmatched.length > 0) process.exitCode = 1;
  }

  if (args.json) {
    console.log(JSON.stringify({ generatedAt: new Date().toISOString(), entries, unmatched }, null, 2));
    return;
  }
  for (const entry of entries) {
    console.log(`${entry.file}  rev=${entry.lastVerified ?? '?'}  ${entry.sources.length} source(s)`);
    for (const source of entry.sources) {
      console.log(`  - ${source.url} -> ${source.matches.join(', ') || 'UNMAPPED'}`);
    }
  }
  if (!args.verify) log.info('trace.summary', { msg: `${entries.length} references, ${unmatched.length} unmapped` });
}
