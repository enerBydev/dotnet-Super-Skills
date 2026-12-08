import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const DEFAULT_EXCLUDES = [
  '.git',
  'node_modules',
  '.cache',
  'reports',
  'adapters',
  'dist',
  'coverage',
  'docs/internal',
  '.opencode',
  '.claude',
  '.cursor',
];

/** List tracked-worthy files (sorted POSIX paths) excluding generated output. */
export function listFiles(root, { exclude = DEFAULT_EXCLUDES } = {}) {
  const out = [];
  const walk = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const abs = join(dir, entry.name);
      const rel = relative(root, abs).split(sep).join('/');
      if (exclude.some((ex) => rel === ex || rel.startsWith(`${ex}/`))) continue;
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) out.push(rel);
    }
  };
  walk(root);
  return out.sort();
}

export function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function buildManifest(root, options) {
  const manifest = {};
  for (const rel of listFiles(root, options)) {
    const buffer = readFileSync(join(root, rel));
    manifest[rel] = { sha256: sha256(buffer), bytes: buffer.length };
  }
  return manifest;
}

/** Compare two manifests: { added, changed, removed } (sorted paths). */
export function diffManifests(prev = {}, next = {}) {
  const added = Object.keys(next).filter((key) => !(key in prev));
  const removed = Object.keys(prev).filter((key) => !(key in next));
  const changed = Object.keys(next).filter((key) => key in prev && prev[key].sha256 !== next[key].sha256);
  return { added: added.sort(), changed: changed.sort(), removed: removed.sort() };
}
