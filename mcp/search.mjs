import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findRepoRoot } from '../tools/lib/repo.mjs';
import { tokenize } from './build-index.mjs';

export const DEFAULT_INDEX = join('.cache', 'search-index.json');

/** Path of the index file: DOTNET_SKILLS_INDEX wins over <root>/.cache/search-index.json. */
export function indexPath(root = findRepoRoot()) {
  return process.env.DOTNET_SKILLS_INDEX ?? join(root, DEFAULT_INDEX);
}

/** Load and minimally validate a previously built search index. */
export function loadIndex(path = indexPath()) {
  let index;
  try {
    index = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error(`search index not found at ${path}; run "npm run index" first`);
    throw new Error(`cannot read search index at ${path}: ${error.message}`);
  }
  if (!index || !Array.isArray(index.sections) || typeof index.terms !== 'object' || !index.totals) {
    throw new Error(`invalid search index at ${path}; rebuild it with "npm run index"`);
  }
  return index;
}

/**
 * BM25 ranked search over the index. Returns [{ path, section, score, snippet }]
 * sorted by score desc and then by path/section for determinism.
 */
export function search(query, { limit = 10, index } = {}) {
  if (typeof query !== 'string') throw new Error('query must be a string');
  const source = index ?? loadIndex();
  const { k1 = 1.2, b = 0.75, avgLength = 0, sections, terms } = source;
  const total = sections.length;
  const queryTerms = [...new Set(tokenize(query))];
  if (queryTerms.length === 0 || total === 0) return [];

  const scores = new Map();
  for (const term of queryTerms) {
    const postings = terms[term];
    if (!postings) continue;
    const df = postings.length;
    const idf = Math.log(1 + (total - df + 0.5) / (df + 0.5));
    for (const [id, tf] of postings) {
      const length = sections[id].length || 0;
      const norm = avgLength > 0 ? length / avgLength : 0;
      const score = idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + b * norm)));
      scores.set(id, (scores.get(id) ?? 0) + score);
    }
  }

  const querySet = new Set(queryTerms);
  return [...scores.entries()]
    .map(([id, score]) => {
      const { path, section, content } = sections[id];
      return { path, section, score: Number(score.toFixed(6)), snippet: snippet(content, querySet) };
    })
    .filter((result) => result.score > 0)
    .sort((x, y) => y.score - x.score || (x.path < y.path ? -1 : x.path > y.path ? 1 : 0) || x.section.localeCompare(y.section))
    .slice(0, Math.max(0, limit));
}

const WINDOW = 160;

/** Short plain-text excerpt around the first occurrence of a query term. */
export function snippet(content, querySet, width = WINDOW) {
  const flat = String(content).replace(/\s+/g, ' ').trim();
  if (flat === '') return '';
  let best = -1;
  for (const match of flat.matchAll(/[A-Za-z0-9]+/g)) {
    if (querySet.has(tokenize(match[0])[0])) {
      best = match.index;
      break;
    }
  }
  if (best < 0) return flat.length <= width ? flat : `${flat.slice(0, width).trimEnd()}…`;
  const start = Math.max(0, best - Math.floor(width / 3));
  const end = Math.min(flat.length, start + width);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}
