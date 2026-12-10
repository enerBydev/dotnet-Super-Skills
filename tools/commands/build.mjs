import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, posix, relative, resolve, sep } from 'node:path';
import { walkFiles } from '../lib/files.mjs';
import { stringifyFrontmatter, splitFrontmatter } from '../lib/frontmatter.mjs';
import { sha256 } from '../lib/manifest.mjs';
import { classifyLink, extractLinks, normalizeWhitespace, resolveIncludes, stripHtmlComments } from '../lib/markdown.mjs';
import { monikerAllows } from '../lib/monikers.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { displayName, memberSlug, parseXmlDocs, renderMemberBody } from '../lib/xml-docs.mjs';
import { parseYaml } from '../lib/yaml.mjs';

/** Public API reference landing page used as source_url for XML doc members. */
const API_SOURCE_URL = 'https://learn.microsoft.com/dotnet/api/';

/**
 * Normalize raw docs into .cache/normalized/<source>/<path>.md:
 * resolves DocFX includes, strips boilerplate, keeps ms.date and monikerRange,
 * and adds provenance front matter. Also writes .cache/index.json and
 * .cache/graph.json (local link graph between normalized documents).
 *
 * With --api-xml <dir> it additionally ingests .NET XML documentation files
 * (the XML emitted next to a built ref assembly, or lib/<tfm>/*.xml from a
 * NuGet package) into .cache/normalized/api/<assembly>/<member-slug>.md.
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
  const apiXmlDir = args['api-xml'] ? resolve(root, String(args['api-xml'])) : null;
  if (apiXmlDir && !existsSync(apiXmlDir)) throw new Error(`API XML directory not found: ${apiXmlDir}`);
  if (!existsSync(paths.raw) && !apiXmlDir) {
    log.warn('build.no_raw', { msg: 'no ingested docs yet; run "node tools/cli.mjs ingest" first' });
  }

  for (const sourceId of existsSync(paths.raw) ? walkDirs(paths.raw) : []) {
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

  if (apiXmlDir) buildApiXml({ apiXmlDir, paths, index, log, metrics });
  writeFileSync(join(paths.cache, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  metrics.gauge('files_normalized', index.totals.files);
  metrics.gauge('bytes_normalized', index.totals.bytes);
  metrics.gauge('sources_normalized', Object.keys(index.sources).length);
  metrics.gauge('files_filtered', index.totals.filtered);
  metrics.gauge('files_deduplicated', index.totals.duplicates);
  log.info('build.summary', { msg: `${index.totals.files} files from ${Object.keys(index.sources).length} sources (${index.totals.filtered} filtered, ${index.totals.duplicates} duplicates)` });

  writeGraph({ paths, log, metrics });
}

/**
 * Ingest .NET XML documentation files into .cache/normalized/api/<assembly>/.
 * Each member becomes one markdown file with provenance front matter, so the
 * output is deterministic and a rerun with the same XML is idempotent.
 */
function buildApiXml({ apiXmlDir, paths, index, log, metrics }) {
  const xmlFiles = walkFiles(apiXmlDir, { filter: (name) => name.endsWith('.xml') });
  let membersTotal = 0;
  for (const abs of xmlFiles) {
    const assembly = basename(abs, '.xml');
    const members = parseXmlDocs(readFileSync(abs, 'utf8'));
    membersTotal += members.length;
    let files = 0;
    for (const member of members) {
      const front = {
        source_id: 'api',
        source_url: API_SOURCE_URL,
        assembly,
        member: member.name,
        title: displayName(member.name),
      };
      const rendered = stringifyFrontmatter(front, renderMemberBody(member));
      const outPath = join(paths.normalized, 'api', assembly, `${memberSlug(member.name)}.md`);
      mkdirSync(dirname(outPath), { recursive: true });
      writeFileSync(outPath, rendered);
      files++;
    }
    index.sources[`api:${assembly}`] = { files, candidates: members.length, tech: [], publicUrl: API_SOURCE_URL };
    index.totals.files += files;
    log.info('build.api', { msg: `${assembly}: ${files} members from ${basename(abs)}` });
  }
  metrics.gauge('api_members', membersTotal);
  log.info('build.api_summary', { msg: `${membersTotal} API members from ${xmlFiles.length} XML file(s)` });
}

/**
 * Extract local links from every normalized document, resolve them relative to
 * .cache/normalized and write .cache/graph.json. Remote links and anchors are
 * not part of the graph; a local target that does not exist lands in `broken`.
 */
function writeGraph({ paths, log, metrics }) {
  const nodes = walkFiles(paths.normalized, { filter: (name) => name.endsWith('.md') })
    .map((abs) => relative(paths.normalized, abs).split(sep).join('/'))
    .sort();
  const nodeSet = new Set(nodes);
  const edges = [];
  const broken = [];
  for (const node of nodes) {
    const body = splitFrontmatter(readFileSync(join(paths.normalized, node), 'utf8')).body;
    for (const target of extractLinks(body)) {
      if (classifyLink(target) !== 'local') continue;
      const clean = target.split('#')[0];
      if (!clean) continue;
      const to = posix.normalize(posix.join(posix.dirname(node), clean));
      const resolved = nodeSet.has(to);
      edges.push({ from: node, to, target, resolved });
      if (!resolved) broken.push({ from: node, target });
    }
  }
  const graph = { generatedAt: new Date().toISOString(), nodes, edges, broken };
  writeFileSync(join(paths.cache, 'graph.json'), JSON.stringify(graph, null, 2) + '\n');
  metrics.gauge('graph_nodes', nodes.length);
  metrics.gauge('graph_broken', broken.length);
  log.info('build.graph', { msg: `${nodes.length} nodes, ${edges.length} edges, ${broken.length} broken` });
}

function walkDirs(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}
