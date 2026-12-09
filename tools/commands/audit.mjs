import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { listFiles } from '../lib/manifest.mjs';
import { repoPaths } from '../lib/repo.mjs';

/** Submodule paths declared in .gitmodules: their directories may be absent until initialized. */
function declaredSubmodules(root) {
  const gitmodules = join(root, '.gitmodules');
  if (!existsSync(gitmodules)) return new Set();
  const paths = new Set();
  for (const line of readFileSync(gitmodules, 'utf8').split('\n')) {
    const match = /^\s*path\s*=\s*(.+?)\s*$/.exec(line);
    if (match) paths.add(match[1].replace(/\/+$/, ''));
  }
  return paths;
}

/**
 * Enforce that docs/public/FILE-MANIFEST.md and the repository cannot lie to
 * each other: every tracked file is listed and every listed path exists.
 */
export async function run(ctx) {
  const { root, log, metrics } = ctx;
  const paths = repoPaths(root);
  const manifestPath = join(paths.publicDocs, 'FILE-MANIFEST.md');
  if (!existsSync(manifestPath)) throw new Error('docs/public/FILE-MANIFEST.md missing');
  const submodules = declaredSubmodules(root);

  const rows = [];
  for (const line of readFileSync(manifestPath, 'utf8').split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const parts = line.split('|').map((cell) => cell.trim());
    const match = /^`([^`]+)`$/.exec(parts[1] ?? '');
    if (!match) continue;
    rows.push({ file: match[1], cells: parts.slice(2, -1) });
  }

  const problems = [];
  const listed = new Set();
  for (const row of rows) {
    if (listed.has(row.file)) problems.push(`duplicate entry: ${row.file}`);
    listed.add(row.file);
    if (row.cells.filter(Boolean).length < 3) problems.push(`row without purpose/reason/validation: ${row.file}`);
    if (row.file.endsWith('/')) {
      const dir = row.file.replace(/\/+$/, '');
      if (!existsSync(join(root, dir)) && !submodules.has(dir)) problems.push(`directory does not exist: ${row.file}`);
      continue;
    }
    if (!existsSync(join(root, row.file))) problems.push(`listed file does not exist: ${row.file}`);
    for (const testMatch of row.cells.join(' ').matchAll(/`(test\/[^`]+)`/g)) {
      if (!existsSync(join(root, testMatch[1]))) problems.push(`row ${row.file} references missing test: ${testMatch[1]}`);
    }
  }

  const files = listFiles(root);
  const actual = new Set(files);
  const missingFromManifest = files.filter((file) => !listed.has(file));
  const extraInManifest = [...listed].filter((file) => !file.endsWith('/') && !actual.has(file));

  mkdirSync(paths.latest, { recursive: true });
  writeFileSync(
    join(paths.latest, 'audit.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), rows: rows.length, files: files.length, missingFromManifest, extraInManifest, problems }, null, 2) + '\n',
  );
  metrics.gauge('manifest_rows', rows.length);
  metrics.gauge('repo_files', files.length);
  metrics.gauge('missing_from_manifest', missingFromManifest.length);
  metrics.gauge('extra_in_manifest', extraInManifest.length);
  metrics.gauge('problems', problems.length);

  for (const file of missingFromManifest) log.error('audit.missing', { msg: file });
  for (const file of extraInManifest) log.error('audit.extra', { msg: file });
  for (const problem of problems) log.error('audit.problem', { msg: problem });
  const failed = missingFromManifest.length + extraInManifest.length + problems.length;
  log.info('audit.summary', { msg: `${rows.length} rows vs ${files.length} files, ${failed} problems` });
  if (failed > 0) process.exitCode = 1;
}
