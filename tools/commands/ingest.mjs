import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { walkFiles } from '../lib/files.mjs';
import { sha256 } from '../lib/manifest.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { withRetry } from '../lib/retry.mjs';
import { mergeSourceLock, serializeSourceLock } from '../lib/source-lock.mjs';
import { parseYaml } from '../lib/yaml.mjs';

const walkMarkdown = (dir) => walkFiles(dir, { filter: (name) => name.endsWith('.md') });

function runGit(args, { cwd, timeout = 180000 } = {}) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', timeout });
  if (result.error) throw new Error(`git ${args[0]} failed: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${(result.stderr || result.stdout || '').trim()}`);
  }
  return (result.stdout || '').trim();
}

async function fetchRepo(source, paths, args, log) {
  const dir = join(paths.cache, 'src', source.id);
  const branch = source.branch ?? 'main';
  const timeout = args.timeout ? Number(args.timeout) : 180000;
  const retry = (label, fn) =>
    withRetry(fn, {
      attempts: 3,
      baseDelayMs: 500,
      onRetry: ({ attempt, delayMs, error }) =>
        log.warn('ingest.retry', { msg: `${source.id} ${label} attempt ${attempt} failed (${error.message}); retrying in ${delayMs}ms` }),
    });
  if (!existsSync(dir)) {
    mkdirSync(dirname(dir), { recursive: true });
    log.info('ingest.clone', { msg: `${source.id} (${branch})` });
    await retry('clone', () => {
      rmSync(dir, { recursive: true, force: true });
      return runGit(
        ['clone', '--depth', '1', '--filter=blob:none', '--sparse', '--branch', branch, source.url, dir],
        { timeout },
      );
    });
  } else {
    log.info('ingest.fetch', { msg: source.id });
    await retry('fetch', () => runGit(['fetch', '--depth', '1', 'origin', branch], { cwd: dir, timeout }));
    await retry('reset', () => runGit(['reset', '--hard', 'FETCH_HEAD'], { cwd: dir, timeout }));
  }
  if (source.paths?.length) {
    await retry('sparse', () => runGit(['sparse-checkout', 'set', ...source.paths], { cwd: dir, timeout }));
  } else {
    try {
      runGit(['sparse-checkout', 'disable'], { cwd: dir, timeout });
    } catch (error) {
      log.warn('ingest.sparse_fallback', { msg: `${source.id}: ${error.message}` });
    }
  }
  return { dir, commit: runGit(['rev-parse', 'HEAD'], { cwd: dir }) };
}

export async function run(ctx) {
  const { root, args, log, metrics } = ctx;
  const paths = repoPaths(root);
  const configPath = args.config ? resolve(root, args.config) : join(paths.shared, 'sources.yaml');
  if (!existsSync(configPath)) throw new Error(`sources config not found: ${configPath}`);
  const config = parseYaml(readFileSync(configPath, 'utf8')) ?? {};
  const all = config.sources ?? [];
  const selected = args.source ? all.filter((source) => source.id === args.source) : all.filter((source) => source.ingest === true);
  if (args.source && selected.length === 0) throw new Error(`unknown source: ${args.source}`);
  const offline = Boolean(args.offline);
  const maxFiles = args['max-files'] ? Number(args['max-files']) : 500;
  const lockPath = join(paths.shared, 'source-lock.json');
  let lock = existsSync(lockPath) ? JSON.parse(readFileSync(lockPath, 'utf8')) : { sources: {} };
  lock.sources ??= {};
  let changedTotal = 0;
  let addedTotal = 0;
  let removedTotal = 0;

  for (const source of selected) {
    if (source.kind !== 'local' && source.kind !== 'docs-repo' && source.kind !== 'release-notes') {
      log.debug('ingest.skip', { msg: `${source.id}: kind ${source.kind}` });
      continue;
    }
    let originDir;
    if (source.kind === 'local') {
      originDir = resolve(root, source.url);
      if (!existsSync(originDir)) throw new Error(`local source not found: ${originDir}`);
    } else if (offline) {
      log.warn('ingest.offline', { msg: `${source.id}: skipped (offline)` });
      continue;
    } else {
      const fetched = await fetchRepo(source, paths, args, log);
      originDir = fetched.dir;
      lock = mergeSourceLock(lock, source.id, { commit: fetched.commit, branch: source.branch ?? 'main', url: source.url });
    }

    const scopes = source.paths?.length ? source.paths : ['.'];
    const files = scopes.flatMap((scope) => walkMarkdown(join(originDir, scope))).sort();
    const limited = files.slice(0, maxFiles);
    if (files.length > maxFiles) {
      log.warn('ingest.truncated', { msg: `${source.id}: ${files.length} files, limited to ${maxFiles}` });
    }

    const targetRoot = join(paths.raw, source.id);
    const previous = {};
    for (const abs of walkMarkdown(targetRoot)) {
      const rel = relative(targetRoot, abs).split(sep).join('/');
      previous[rel] = { sha256: sha256(readFileSync(abs)) };
    }
    const next = {};
    for (const abs of limited) {
      const rel = relative(originDir, abs).split(sep).join('/');
      next[rel] = { sha256: sha256(readFileSync(abs)), origin: abs };
    }
    const added = Object.keys(next).filter((rel) => !(rel in previous));
    const changed = Object.keys(next).filter((rel) => rel in previous && previous[rel].sha256 !== next[rel].sha256);
    const removed = Object.keys(previous).filter((rel) => !(rel in next));
    for (const rel of [...added, ...changed]) {
      const target = join(targetRoot, rel);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(next[rel].origin, target);
    }
    for (const rel of removed) rmSync(join(targetRoot, rel), { force: true });

    mkdirSync(paths.sourceState, { recursive: true });
    const state = Object.fromEntries(Object.entries(next).map(([rel, meta]) => [rel, { sha256: meta.sha256 }]));
    writeFileSync(join(paths.sourceState, `${source.id}.json`), JSON.stringify(state, null, 2) + '\n');

    addedTotal += added.length;
    changedTotal += changed.length;
    removedTotal += removed.length;
    metrics.inc('files_added', added.length);
    metrics.inc('files_changed', changed.length);
    metrics.inc('files_removed', removed.length);
    metrics.gauge(`source.${source.id}.files`, Object.keys(next).length);
    log.info('ingest.source', {
      msg: `${source.id}: +${added.length} ~${changed.length} -${removed.length} (${Object.keys(next).length} files)`,
    });
  }

  const rendered = serializeSourceLock(lock);
  if (!existsSync(lockPath) || readFileSync(lockPath, 'utf8') !== rendered) {
    writeFileSync(lockPath, rendered);
    log.info('ingest.lock', { msg: 'shared/source-lock.json updated' });
  }
  metrics.inc('sources_processed', selected.length);
  log.info('ingest.summary', { msg: `+${addedTotal} ~${changedTotal} -${removedTotal}` });
}
