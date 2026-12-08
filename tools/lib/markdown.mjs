import { dirname, resolve } from 'node:path';

const INCLUDE = /\[!INCLUDE\s*\[?[^\]]*\]?\(([^)]+)\)\]/g;

/** Remove HTML comments (docs boilerplate). */
export function stripHtmlComments(text) {
  return String(text).replace(/<!--[\s\S]*?-->/g, '');
}

/**
 * Resolve DocFX-style includes recursively: [!INCLUDE [name](relative/path.md)]
 * readFile is injected so the function stays testable and sandbox-friendly.
 */
export function resolveIncludes(body, { baseDir, readFile, maxDepth = 10, seen = new Set() } = {}) {
  if (!readFile) throw new Error('resolveIncludes requires readFile');
  if (maxDepth <= 0) throw new Error('maximum include depth exceeded');
  return String(body).replace(INCLUDE, (_full, target) => {
    const resolved = resolve(baseDir, target.trim());
    if (seen.has(resolved)) throw new Error(`circular include: ${resolved}`);
    const text = readFile(resolved).replace(/\r\n?/g, '\n');
    const nextSeen = new Set(seen).add(resolved);
    return resolveIncludes(text, { baseDir: dirname(resolved), readFile, maxDepth: maxDepth - 1, seen: nextSeen });
  });
}

/** Split markdown into H1/H2 sections, ignoring headings inside code fences. */
export function splitSections(body) {
  const sections = [];
  let current = { heading: null, level: 0, lines: [] };
  let fence = null;
  for (const line of String(body).split('\n')) {
    const fenceMatch = line.match(/^\s*(`{3,}|~{3,})/);
    if (fenceMatch) {
      const char = fenceMatch[1][0];
      if (!fence) fence = char;
      else if (fence === char) fence = null;
    }
    const heading = !fence && line.match(/^(#{1,2})\s+(.*)$/);
    if (heading) {
      sections.push(current);
      current = { heading: heading[2].trim(), level: heading[1].length, lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);
  return sections
    .map((section) => ({
      heading: section.heading,
      level: section.level,
      content: section.lines.join('\n').trim(),
    }))
    .filter((section) => section.heading !== null || section.content !== '');
}

/** Extract link targets from markdown (outside code fences). */
export function extractLinks(body) {
  const links = [];
  let fence = null;
  for (const line of String(body).split('\n')) {
    if (/^\s*(`{3,}|~{3,})/.test(line)) {
      fence = fence ? null : true;
      continue;
    }
    if (fence) continue;
    for (const match of line.matchAll(/\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) links.push(match[1]);
    for (const match of line.matchAll(/<(https?:\/\/[^>]+)>/g)) links.push(match[1]);
  }
  return links;
}

/** anchor | local | remote */
export function classifyLink(target) {
  if (target.startsWith('#')) return 'anchor';
  if (/^[a-z][a-z0-9+.-]*:/i.test(target)) return 'remote';
  return 'local';
}

export function estimateTokens(text) {
  return Math.ceil(String(text).length / 4);
}

export function slugify(text) {
  return String(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Collapse 3+ blank lines and trailing spaces. */
export function normalizeWhitespace(text) {
  return String(text)
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
