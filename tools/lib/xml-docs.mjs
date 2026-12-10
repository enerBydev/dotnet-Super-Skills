// .NET XML documentation parser.
//
// Input: the XML file the C# compiler emits next to an assembly (XML doc
// comments). That XML comes from a built ref assembly (`dotnet build` with
// `GenerateDocumentationFile=true`) or from a NuGet package
// (`lib/<tfm>/<Assembly>.xml`); it is never scraped from the rendered docs site.
// Output: plain members with markdown-ready text (entities decoded, tags
// stripped, <see cref>, <paramref>, <c> and <code> converted).

import { slugify } from './markdown.mjs';

const KIND_BY_PREFIX = { N: 'namespace', T: 'type', M: 'method', P: 'property', F: 'field', E: 'event' };
const NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const MEMBER_BLOCK = /<member\s+name="([^"]*)"\s*>([\s\S]*?)<\/member>/g;

/** Decode the XML entities that appear in doc comments (named + numeric). */
export function decodeXmlEntities(text) {
  return String(text ?? '').replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);/g, (full, body) => {
    if (body.startsWith('#')) {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return full;
      }
    }
    return NAMED_ENTITIES[body] ?? full;
  });
}

/** Kind of a member ID: namespace | type | method | constructor | property | field | event. */
export function memberKind(name) {
  const match = /^([A-Z]):/.exec(String(name));
  if (!match) return 'unknown';
  if (match[1] === 'M' && /(^|\.)#c?ctor\b/.test(String(name))) return 'constructor';
  return KIND_BY_PREFIX[match[1]] ?? 'unknown';
}

/** Member ID without its one-letter prefix, e.g. `M:Demo.Widget.Run` -> `Demo.Widget.Run`. */
export function displayName(name) {
  return /^[A-Z]:/.test(String(name)) ? String(name).slice(2) : String(name);
}

/** Deterministic file name for a member: `T:Demo.Widget` -> `t-demo-widget`. */
export function memberSlug(name) {
  return slugify(String(name));
}

/**
 * Parse a .NET XML documentation file into members:
 * [{ name, kind, summary, params, returns, remarks, example, seeAlso }].
 *
 * `name` keeps the canonical XML doc member ID (prefix included, e.g.
 * `M:Demo.Widget.Run(System.String)`); `kind` is derived from that prefix.
 * `params` is an ordered array of { name, description }; text fields are plain
 * markdown-ready strings and `seeAlso` holds display names or URLs.
 */
export function parseXmlDocs(xml) {
  const members = [];
  for (const match of String(xml ?? '').matchAll(MEMBER_BLOCK)) {
    const name = decodeXmlEntities(match[1]);
    const block = match[2];
    const params = [];
    for (const param of block.matchAll(/<param\s+name="([^"]*)"\s*>([\s\S]*?)<\/param>/g)) {
      params.push({ name: decodeXmlEntities(param[1]), description: renderXmlText(param[2]) });
    }
    members.push({
      name,
      kind: memberKind(name),
      summary: renderXmlText(section(block, 'summary')),
      params,
      returns: renderXmlText(section(block, 'returns')),
      remarks: renderXmlText(section(block, 'remarks')),
      example: renderXmlText(section(block, 'example')),
      seeAlso: seeAlsoOf(block),
    });
  }
  return members;
}

/** Render one member as a markdown document body (front matter is added by build). */
export function renderMemberBody(member) {
  const title = displayName(member.name).replace(/`/g, '\\`');
  const lines = [`# ${title}`];
  const add = (heading, content) => {
    if (content) lines.push('', `## ${heading}`, '', content);
  };
  add('Summary', member.summary);
  if (member.params?.length) {
    lines.push('', '## Parameters', '');
    for (const param of member.params) {
      lines.push(param.description ? `- \`${param.name}\`: ${param.description}` : `- \`${param.name}\``);
    }
  }
  add('Returns', member.returns);
  add('Remarks', member.remarks);
  add('Example', member.example);
  if (member.seeAlso?.length) {
    lines.push('', '## See also', '');
    for (const item of member.seeAlso) lines.push(`- ${/^https?:\/\//.test(item) ? `<${item}>` : item}`);
  }
  return lines.join('\n') + '\n';
}

/** Convert an XML doc comment fragment to plain markdown-ready text. */
export function renderXmlText(fragment) {
  const codeBlocks = [];
  let text = String(fragment ?? '');
  text = text.replace(/<code>([\s\S]*?)<\/code>/g, (_full, code) => {
    codeBlocks.push(dedent(decodeXmlEntities(code)));
    return `\u0000CODE${codeBlocks.length - 1}\u0000`;
  });
  text = text
    .replace(/<para\s*\/>/g, '\n\n')
    .replace(/<\/?para>/g, '\n\n')
    .replace(/<list[^>]*>/g, '')
    .replace(/<\/list>/g, '\n')
    .replace(/<item>/g, '- ')
    .replace(/<\/item>/g, '\n')
    .replace(/<term>/g, '**')
    .replace(/<\/term>/g, '** ')
    .replace(/<\/?description>/g, '');
  text = text.replace(/<see\b([^>]*?)\/>/g, (_full, attrs) => renderSee(parseAttrs(attrs), ''));
  text = text.replace(/<see\b([^>]*?)>([\s\S]*?)<\/see>/g, (_full, attrs, inner) => renderSee(parseAttrs(attrs), inner));
  text = text
    .replace(/<paramref\s+name="([^"]*)"\s*\/>/g, (_full, name) => `\`${plainInline(name)}\``)
    .replace(/<typeparamref\s+name="([^"]*)"\s*\/>/g, (_full, name) => `\`${plainInline(name)}\``)
    .replace(/<br\s*\/?>/g, '\n')
    .replace(/<c>([\s\S]*?)<\/c>/g, (_full, inner) => `\`${plainInline(inner)}\``);
  // Tags are removed before decoding so literal `&lt;T&gt;` survives as `<T>`.
  text = decodeXmlEntities(text.replace(/<[^>]+>/g, ''));
  text = normalizeText(text);
  return text.replace(/\u0000CODE(\d+)\u0000/g, (_full, i) => codeFence(codeBlocks[Number(i)]));
}

function section(block, tag) {
  const match = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`).exec(block);
  return match ? match[1] : '';
}

function seeAlsoOf(block) {
  const out = [];
  for (const match of block.matchAll(/<seealso\b([^>]*?)(?:\/>|>([\s\S]*?)<\/seealso>)/g)) {
    const attrs = parseAttrs(match[1]);
    const label = match[2] ? plainInline(match[2]) : '';
    if (attrs.href) out.push(label ? `[${label}](${attrs.href})` : attrs.href);
    else if (attrs.cref) out.push(label || displayName(attrs.cref));
    else if (label) out.push(label);
  }
  return out;
}

function parseAttrs(text) {
  const attrs = {};
  for (const match of String(text ?? '').matchAll(/([A-Za-z_:][\w:.-]*)="([^"]*)"/g)) {
    attrs[match[1]] = decodeXmlEntities(match[2]);
  }
  return attrs;
}

function renderSee(attrs, inner) {
  const label = plainInline(inner);
  if (attrs.href) return label ? `[${label}](${attrs.href})` : `<${attrs.href}>`;
  if (attrs.langword) return attrs.langword;
  if (attrs.cref) return label || displayName(attrs.cref);
  return label;
}

function plainInline(text) {
  return decodeXmlEntities(String(text ?? '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

function normalizeText(text) {
  return String(text)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function dedent(code) {
  const lines = String(code).replace(/\r\n?/g, '\n').split('\n');
  while (lines.length > 0 && lines[0].trim() === '') lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === '') lines.pop();
  const indents = lines.filter((line) => line.trim() !== '').map((line) => line.match(/^[ \t]*/)[0].length);
  const min = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(min)).join('\n');
}

function codeFence(code) {
  const longest = Math.max(0, ...(String(code).match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(Math.max(3, longest + 1));
  return `${fence}csharp\n${code}\n${fence}`;
}
