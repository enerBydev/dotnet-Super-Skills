import { parseYaml } from './yaml.mjs';

const FRONTMATTER = /^---\n([\s\S]*?)\n---(?:\n\n|\n|$)/;

/** Split a Markdown document into { data, body, raw } front matter parts. */
export function splitFrontmatter(text) {
  const normalized = String(text).replace(/\r\n?/g, '\n');
  const match = FRONTMATTER.exec(normalized);
  if (!match) return { data: {}, body: normalized, raw: '' };
  let data;
  try {
    data = parseYaml(match[1]) ?? {};
  } catch (error) {
    throw new Error(`invalid front matter: ${error.message}`);
  }
  return { data, body: normalized.slice(match[0].length), raw: match[1] };
}

/** Serialize front matter + body deterministically (used by adapters/build). */
export function stringifyFrontmatter(data, body = '') {
  const yaml = toYaml(data);
  const clean = String(body).replace(/^\n+/, '');
  return `---\n${yaml}${yaml.endsWith('\n') || yaml === '' ? '' : '\n'}---\n\n${clean}`;
}

export function toYaml(value, indent = 0) {
  const pad = ' '.repeat(indent);
  if (Array.isArray(value)) {
    if (value.length === 0) return `${pad}[]`;
    return value
      .map((item) => {
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const rendered = toYaml(item, indent + 2).split('\n');
          const first = rendered[0].trimStart();
          const rest = rendered.slice(1).join('\n');
          return `${pad}- ${first}${rest ? `\n${rest}` : ''}`;
        }
        return `${pad}- ${scalar(item)}`;
      })
      .join('\n');
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return `${pad}{}`;
    return entries
      .map(([key, item]) => {
        if (Array.isArray(item) && item.length === 0) return `${pad}${key}: []`;
        if (item && typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length === 0) {
          return `${pad}${key}: {}`;
        }
        if (Array.isArray(item) || (item && typeof item === 'object')) {
          return `${pad}${key}:\n${toYaml(item, indent + 2)}`;
        }
        return `${pad}${key}: ${scalar(item)}`;
      })
      .join('\n');
  }
  return `${pad}${scalar(value)}`;
}

function needsQuotes(s) {
  if (s === '') return true;
  if (/^(true|false|null|~|-?\d+(\.\d+)?)$/.test(s)) return true;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return true;
  if (/^[\s\-?:,[\]{}#&*!|>'"%@`]/.test(s)) return true;
  if (/:\s|:$|\s#/.test(s)) return true;
  return false;
}

function scalar(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  const s = String(value);
  return needsQuotes(s) ? JSON.stringify(s) : s;
}
