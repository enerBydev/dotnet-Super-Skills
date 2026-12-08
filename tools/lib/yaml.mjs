// Minimal YAML subset parser used by the pipeline.
//
// Supported: block mappings and sequences, plain/quoted scalars, booleans,
// numbers, null, flow sequences of scalars ([a, b]), literal/folded block
// scalars (|, >, with optional chomping) and full-line comments.
//
// Unsupported by design (fail loudly or document): anchors, aliases, tags,
// multi-document streams, flow mappings, complex keys, trailing comments.
// Blank lines inside block scalars are preserved by reading raw lines.

const MAP_KEY = /^([A-Za-z0-9_.-]+):(\s|$)/;

export function parseYaml(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n');
  const tokens = [];
  lines.forEach((raw, line) => {
    const stripped = raw.replace(/\s+$/, '');
    if (!stripped.trim() || stripped.trimStart().startsWith('#')) return;
    const indent = stripped.length - stripped.trimStart().length;
    if (stripped.slice(0, indent).includes('\t')) {
      throw new Error(`yaml: tabs are not allowed for indentation (line ${line + 1})`);
    }
    tokens.push({ indent, content: stripped.slice(indent), line });
  });
  if (tokens.length === 0) return null;
  const [value, next] = parseBlock(tokens, 0, tokens[0].indent, lines);
  if (next !== tokens.length) {
    throw new Error(`yaml: unexpected content: "${tokens[next].content}"`);
  }
  return value;
}

function isSeqStart(content) {
  return content === '-' || content.startsWith('- ');
}

function isMapStart(content) {
  return MAP_KEY.test(content);
}

function parseBlock(tokens, i, indent, lines) {
  if (i >= tokens.length) return [null, i];
  if (tokens[i].indent < indent) return [null, i];
  if (tokens[i].indent > indent) {
    throw new Error(`yaml: bad indentation at "${tokens[i].content}"`);
  }
  return isSeqStart(tokens[i].content)
    ? parseSequence(tokens, i, indent, lines)
    : parseMapping(tokens, i, indent, lines);
}

function parseMapping(tokens, i, indent, lines) {
  const map = {};
  while (i < tokens.length && tokens[i].indent === indent && !isSeqStart(tokens[i].content)) {
    const match = MAP_KEY.exec(tokens[i].content);
    if (!match) throw new Error(`yaml: expected "key: value" at "${tokens[i].content}"`);
    const key = match[1];
    const rest = tokens[i].content.slice(match[0].length).trim();
    i++;
    if (rest === '') {
      if (i < tokens.length && tokens[i].indent > indent) {
        const [value, next] = parseBlock(tokens, i, tokens[i].indent, lines);
        map[key] = value;
        i = next;
      } else {
        map[key] = null;
      }
    } else if (/^[|>][+-]?$/.test(rest)) {
      const [value, next] = parseBlockScalar(tokens, i, indent, rest, lines);
      map[key] = value;
      i = next;
    } else {
      map[key] = parseScalar(rest);
    }
  }
  return [map, i];
}

function parseSequence(tokens, i, indent, lines) {
  const list = [];
  while (i < tokens.length && tokens[i].indent === indent && isSeqStart(tokens[i].content)) {
    const rest = tokens[i].content.slice(1).trim();
    i++;
    if (rest === '') {
      if (i < tokens.length && tokens[i].indent > indent) {
        const [value, next] = parseBlock(tokens, i, tokens[i].indent, lines);
        list.push(value);
        i = next;
      } else {
        list.push(null);
      }
    } else if (isMapStart(rest)) {
      const item = {};
      const match = MAP_KEY.exec(rest);
      const key = match[1];
      const value = rest.slice(match[0].length).trim();
      if (value === '') {
        if (i < tokens.length && tokens[i].indent > indent + 1) {
          const [nested, next] = parseBlock(tokens, i, tokens[i].indent, lines);
          item[key] = nested;
          i = next;
        } else {
          item[key] = null;
        }
      } else {
        item[key] = parseScalar(value);
      }
      if (i < tokens.length && tokens[i].indent > indent && !isSeqStart(tokens[i].content)) {
        const [continuation, next] = parseBlock(tokens, i, tokens[i].indent, lines);
        if (!continuation || typeof continuation !== 'object' || Array.isArray(continuation)) {
          throw new Error('yaml: invalid sequence item continuation');
        }
        Object.assign(item, continuation);
        i = next;
      }
      list.push(item);
    } else {
      list.push(parseScalar(rest));
    }
  }
  return [list, i];
}

function parseBlockScalar(tokens, i, parentIndent, style, lines) {
  let end = i;
  while (end < tokens.length && tokens[end].indent > parentIndent) end++;
  const lastLine = end > i ? tokens[end - 1].line : tokens[i].line;
  const raw = lines.slice(tokens[i].line, lastLine + 1);
  const nonBlank = raw.filter((line) => line.trim() !== '');
  const minIndent = Math.min(...nonBlank.map((line) => line.match(/^ */)[0].length));
  const content = raw.map((line) => line.slice(minIndent).replace(/\s+$/, ''));
  let text = '';
  if (style.startsWith('|')) {
    text = content.join('\n');
  } else {
    content.forEach((line, k) => {
      if (line === '') {
        text += '\n';
        return;
      }
      const prev = k > 0 ? content[k - 1] : null;
      if (prev !== null && prev !== '' && !text.endsWith('\n')) text += ' ';
      text += line;
    });
  }
  if (style.endsWith('-')) text = text.replace(/\n+$/, '');
  else if (!style.endsWith('+')) text = text.replace(/\n+$/, '') + '\n';
  return [text, end];
}

export function parseScalar(raw) {
  const s = raw.trim();
  if (s === '') return null;
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")))) {
    const inner = s.slice(1, -1);
    if (s[0] === "'") return inner.replace(/''/g, "'");
    return inner
      .replace(/\\"/g, '"')
      .replace(/\\n/g, '\n')
      .replace(/\\\\/g, '\\');
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (inner === '') return [];
    return splitFlow(inner).map(parseScalar);
  }
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (s === 'null' || s === '~') return null;
  if (/^-?\d+$/.test(s)) return Number(s);
  if (/^-?\d+\.\d+$/.test(s)) return Number(s);
  return s;
}

function splitFlow(inner) {
  const parts = [];
  let current = '';
  let depth = 0;
  let quote = null;
  for (const ch of inner) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }
    if (ch === '[' || ch === '{') depth++;
    if (ch === ']' || ch === '}') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}
