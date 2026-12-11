#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { walkFiles } from '../tools/lib/files.mjs';
import { splitFrontmatter } from '../tools/lib/frontmatter.mjs';
import { normalizeWhitespace, splitSections } from '../tools/lib/markdown.mjs';

export const INDEX_VERSION = 1;
export const K1 = 1.2;
export const B = 0.75;

const STOPWORDS = new Set(
  `a about after again all also am an and any are as at be because been before being between both but by can
   could did do does doing down during each few for from further had has have having he her here hers him his
   how i if in into is it its itself just me more most my no nor not now of off on once only or other our out
   over own same she should so some such than that the their them then there these they this those through to
   too under until up very was we were what when where which while who whom why will with would you your`
    .split(/\s+/)
    .filter(Boolean),
);

/**
 * Tokenize prose for the index: lowercase words only, stopwords dropped and a
 * deliberately light suffix stem applied so "migrations" matches "migration".
 */
export function tokenize(text) {
  const tokens = [];
  for (const raw of String(text).toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (STOPWORDS.has(raw)) continue;
    tokens.push(stem(raw));
  }
  return tokens;
}

/** Light, deterministic stemmer (not Snowball): only common English suffixes. */
export function stem(word) {
  if (word.length <= 3 || /\d/.test(word)) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('sses')) return word.slice(0, -2);
  if (word.endsWith('ing') && word.length > 5) return undouble(word.slice(0, -3));
  if (word.endsWith('ed') && word.length > 4) return undouble(word.slice(0, -2));
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

/** running -> runn -> run; keeps ll/ss endings (fall, class) intact. */
function undouble(word) {
  const match = /([b-df-hj-km-np-rt-v-z])\1$/.exec(word);
  return match ? word.slice(0, -1) : word;
}

/**
 * Split a Markdown document into searchable H2 sections. The preamble and the
 * text under an H1 become the first section so nothing is silently dropped.
 */
export function documentSections(markdown) {
  const { body } = splitFrontmatter(markdown);
  const parts = splitSections(body);
  const out = [];
  let current = { section: '(intro)', lines: [] };
  const flush = () => {
    const content = normalizeWhitespace(current.lines.join('\n'));
    if (content) out.push({ section: current.section, content });
  };
  for (const part of parts) {
    if (part.level === 1 || part.level === 2) {
      flush();
      current = { section: part.heading, lines: [part.content] };
    } else {
      current.lines.push(part.content);
    }
  }
  flush();
  return out;
}

/**
 * Build a BM25 index from skills/**\/*.md and .cache/normalized/**\/*.md.
 * Documents are sorted by path and terms by name, so the JSON output is
 * byte-for-byte deterministic. Pass `out` to write .cache/search-index.json.
 */
export function buildIndex({ root, out } = {}) {
  if (!root) throw new Error('buildIndex requires root');
  const files = [];
  for (const dir of [join(root, '.cache', 'normalized'), join(root, 'skills')]) {
    for (const abs of walkFiles(dir, { filter: (name) => name.endsWith('.md') && !name.endsWith('.es.md') })) files.push(abs);
  }
  const docs = files
    .map((abs) => ({ abs, path: relative(root, abs).split(sep).join('/') }))
    .sort((x, y) => (x.path < y.path ? -1 : x.path > y.path ? 1 : 0));

  const sections = [];
  for (const doc of docs) {
    for (const part of documentSections(readFileSync(doc.abs, 'utf8'))) {
      const tokens = tokenize(`${part.section} ${part.content}`);
      if (tokens.length === 0) continue;
      sections.push({ path: doc.path, section: part.section, content: part.content, tokens });
    }
  }

  const postings = new Map();
  let totalLength = 0;
  sections.forEach((entry, id) => {
    totalLength += entry.tokens.length;
    const counts = new Map();
    for (const token of entry.tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
    for (const [term, tf] of counts) {
      if (!postings.has(term)) postings.set(term, []);
      postings.get(term).push([id, tf]);
    }
  });

  const terms = Object.fromEntries([...postings.keys()].sort().map((term) => [term, postings.get(term)]));
  const index = {
    version: INDEX_VERSION,
    k1: K1,
    b: B,
    totals: { documents: docs.length, sections: sections.length, terms: postings.size, tokens: totalLength },
    avgLength: sections.length === 0 ? 0 : Number((totalLength / sections.length).toFixed(6)),
    sections: sections.map((entry, id) => ({
      id,
      path: entry.path,
      section: entry.section,
      length: entry.tokens.length,
      content: entry.content,
    })),
    terms,
  };
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(index, null, 2)}\n`);
  }
  return index;
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const out = join(root, '.cache', 'search-index.json');
  const index = buildIndex({ root, out });
  console.log(
    `search index: ${index.totals.documents} documents, ${index.totals.sections} sections, ${index.totals.terms} terms -> ${relative(root, out)}`,
  );
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
