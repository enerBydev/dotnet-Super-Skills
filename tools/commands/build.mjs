import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { walkFiles } from '../lib/files.mjs';
import { stringifyFrontmatter, splitFrontmatter } from '../lib/frontmatter.mjs';
import { normalizeWhitespace, resolveIncludes, stripHtmlComments } from '../lib/markdown.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { parseYaml } from '../lib/yaml.mjs';

/**
 * Normalize raw docs into .cache/normalized/<source>/<path>.md:
 * resolves DocFX includes, strips boilerplate, keeps ms.date and monikerRange,
 * and adds provenance front matter. Also writes .cache/index.json.
 */
export async function run(ctx) {
  const { root, log, metrics } = ctx;
  const paths = repoPaths(root);
  const sourcesConfig = existsSync(join(paths.shared, 'sources.yaml'))
    ? parseYaml(readFileSync(join(paths.shared, 'sources.yaml'), 'utf8')) ?? {}
    : {};
  const sourcesById = new Map((sourcesConfig.sources ?? []).map((source) => [source.id, source]));

  rmSync(paths.normalized, { recursive: true, force: true });
  mkdirSync(paths.normalized, { recursive: true });

  const index = { generatedAt: new Date().toISOString(), sources: {}, totals: { files: 0, bytes: 0 } };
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
    for (const abs of files) {
      const rel = relative(sourceRoot, abs).split(sep).join('/');
      const raw = readFileSync(abs, 'utf8');
      const { data, body } = splitFrontmatter(raw);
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
      if (data.monikerRange) front.moniker_range = String(data.monikerRange);
      const rendered = stringifyFrontmatter(front, clean);
      const outPath = join(paths.normalized, sourceId, rel);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, rendered);
      bytes += Buffer.byteLength(rendered);
    }
    index.sources[sourceId] = { files: files.length, tech: meta.tech ?? [], publicUrl: meta.public_url ?? meta.url ?? '' };
    index.totals.files += files.length;
    index.totals.bytes += bytes;
    log.info('build.source', { msg: `${sourceId}: ${files.length} files normalized` });
  }

  writeFileSync(join(paths.cache, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  metrics.gauge('files_normalized', index.totals.files);
  metrics.gauge('bytes_normalized', index.totals.bytes);
  metrics.gauge('sources_normalized', Object.keys(index.sources).length);
  log.info('build.summary', { msg: `${index.totals.files} files from ${Object.keys(index.sources).length} sources` });
}

function walkDirs(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}
