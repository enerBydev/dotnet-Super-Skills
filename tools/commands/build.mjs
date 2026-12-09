import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { walkFiles } from '../lib/files.mjs';
import { stringifyFrontmatter, splitFrontmatter } from '../lib/frontmatter.mjs';
import { sha256 } from '../lib/manifest.mjs';
import { normalizeWhitespace, resolveIncludes, stripHtmlComments } from '../lib/markdown.mjs';
import { monikerAllows } from '../lib/monikers.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { parseYaml } from '../lib/yaml.mjs';

/**
 * Normalize raw docs into .cache/normalized/<source>/<path>.md:
 * resolves DocFX includes, strips boilerplate, keeps ms.date and monikerRange,
 * and adds provenance front matter. Also writes .cache/index.json.
 */
export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const paths = repoPaths(root);
  const sourcesConfig = existsSync(join(paths.shared, 'sources.yaml'))
    ? parseYaml(readFileSync(join(paths.shared, 'sources.yaml'), 'utf8')) ?? {}
    : {};
  const sourcesById = new Map((sourcesConfig.sources ?? []).map((source) => [source.id, source]));

  rmSync(paths.normalized, { recursive: true, force: true });
  mkdirSync(paths.normalized, { recursive: true });

  const index = {
    generatedAt: new Date().toISOString(),
    sources: {},
    duplicates: [],
    totals: { files: 0, bytes: 0, filtered: 0, duplicates: 0 },
  };
  const targetVersion = args.version ? String(args.version) : null;
  // Dedupe is only safe within one source and one moniker range: identical
  // bodies from different sources/tech must all be kept.
  const seenDigests = new Map();
  if (!existsSync(paths.raw)) {
    log.warn('build.no_raw', { msg: 'no ingested docs yet; run "node tools/cli.mjs ingest" first' });
    writeFileSync(join(paths.cache, 'index.json'), JSON.stringify(index, null, 2) + '\n');
    metrics.gauge('files_normalized', 0);
    return;
  }

  for (const sourceId of walkDirs(paths.raw)) {
    const sourceRoot = join(paths.raw, sourceId);
    const meta = sourcesById.get(sourceId) ?? {};
    const files = walkFiles(sourceRoot, { filter: (name) => name.endsWith('.md') });
    let bytes = 0;
    let written = 0;
    for (const abs of files) {
      const rel = relative(sourceRoot, abs).split(sep).join('/');
      const raw = readFileSync(abs, 'utf8');
      const { data, body } = splitFrontmatter(raw);
      const monikerRange = data.monikerRange ? String(data.monikerRange) : null;
      if (targetVersion && monikerRange) {
        try {
          if (!monikerAllows(monikerRange, targetVersion)) {
            index.totals.filtered++;
            continue;
          }
        } catch (error) {
          log.warn('build.moniker_unsupported', { msg: `${sourceId}/${rel}: ${error.message}` });
        }
      }
      const resolved = resolveIncludes(body, {
        baseDir: dirname(abs),
        readFile: (file) => readFileSync(file, 'utf8'),
      });
      const clean = normalizeWhitespace(stripHtmlComments(resolved));
      const front = {
        source_id: sourceId,
        source_url: meta.public_url ?? meta.url ?? '',
        repo_path: rel,
        title: data.title ?? rel,
        tech: meta.tech ?? [],
      };
      if (data.ms_date || data['ms.date']) front.ms_date = String(data.ms_date ?? data['ms.date']);
      if (monikerRange) front.moniker_range = monikerRange;
      const rendered = stringifyFrontmatter(front, clean);
      const digest = sha256(clean);
      const dedupeKey = `${sourceId}\u0000${monikerRange ?? ''}\u0000${digest}`;
      const duplicateOf = seenDigests.get(dedupeKey);
      if (duplicateOf) {
        index.totals.duplicates++;
        index.duplicates.push({ source: sourceId, path: rel, duplicate_of: duplicateOf });
        log.info('build.duplicate', { msg: `${sourceId}/${rel}: duplicate of ${duplicateOf}` });
        continue;
      }
      seenDigests.set(dedupeKey, rel);
      const outPath = join(paths.normalized, sourceId, rel);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, rendered);
      bytes += Buffer.byteLength(rendered);
      written++;
    }
    index.sources[sourceId] = { files: written, candidates: files.length, tech: meta.tech ?? [], publicUrl: meta.public_url ?? meta.url ?? '' };
    index.totals.files += written;
    index.totals.bytes += bytes;
    log.info('build.source', { msg: `${sourceId}: ${written}/${files.length} files normalized` });
  }

  writeFileSync(join(paths.cache, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  metrics.gauge('files_normalized', index.totals.files);
  metrics.gauge('bytes_normalized', index.totals.bytes);
  metrics.gauge('sources_normalized', Object.keys(index.sources).length);
  metrics.gauge('files_filtered', index.totals.filtered);
  metrics.gauge('files_deduplicated', index.totals.duplicates);
  log.info('build.summary', { msg: `${index.totals.files} files from ${Object.keys(index.sources).length} sources (${index.totals.filtered} filtered, ${index.totals.duplicates} duplicates)` });
}

function walkDirs(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}
