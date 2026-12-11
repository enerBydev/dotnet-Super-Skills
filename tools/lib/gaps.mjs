import { parseDate } from './freshness.mjs';

// Append-only knowledge-gap log (gaps.md at the repo root).
//
// Entries are never rewritten: `add` appends to "## Open" and `close` moves the
// nth open entry to "## Closed" changing only its checkbox. Parsing keeps the
// original lines so any prose around the entries survives untouched.

export const GAPS_FILE = 'gaps.md';

export const GAPS_TEMPLATE = `# Knowledge gaps

Feedback loop for missing or shallow knowledge. Entries are append-only:

- \`node tools/cli.mjs gaps add "missing fact" --skill dotnet-x\` opens one.
- \`node tools/cli.mjs gaps close <n>\` moves the nth open entry to Closed.

## Open

## Closed
`;

const ENTRY = /^- \[( |x)\]\s*(.*)$/;
const META = /^\((\d{4}-\d{2}-\d{2})\)\s*(?:\[([^\]]+)\]\s*)?(.*)$/;

/** Split gaps.md into its lines plus parsed open/closed entries (file order). */
export function parseGaps(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const open = [];
  const closed = [];
  let section = null;
  lines.forEach((line, index) => {
    const heading = /^##\s+(.*)$/.exec(line.trim());
    if (heading) {
      const name = heading[1].trim().toLowerCase();
      section = name === 'open' ? 'open' : name === 'closed' ? 'closed' : null;
      return;
    }
    const entry = ENTRY.exec(line);
    if (!entry || !section) return;
    const meta = META.exec(entry[2]);
    const parsed = {
      line: index,
      checked: entry[1] === 'x',
      raw: line,
      date: meta?.[1] ?? null,
      skill: meta?.[2] ?? null,
      message: meta?.[3] ?? entry[2],
    };
    (section === 'open' ? open : closed).push(parsed);
  });
  return { lines, open, closed };
}

/** Ensure both sections exist so mutations always have an anchor. */
function ensureSections(text) {
  let out = text && text.trim() ? String(text) : GAPS_TEMPLATE;
  if (!/^##\s+Open\b/m.test(out)) out = `${out.replace(/\s+$/, '')}\n\n## Open\n`;
  if (!/^##\s+Closed\b/m.test(out)) out = `${out.replace(/\s+$/, '')}\n\n## Closed\n`;
  return out.endsWith('\n') ? out : `${out}\n`;
}

/** Append an entry at the end of a section, keeping one blank line around it. */
function appendToSection(lines, heading, entry) {
  const start = lines.findIndex((line) => new RegExp(`^##\\s+${heading}\\b`).test(line.trim()));
  if (start === -1) return [...lines, '', `## ${heading}`, '', entry];
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##\s+/.test(lines[i].trim())) {
      end = i;
      break;
    }
  }
  const before = lines.slice(0, end);
  while (before.length && before[before.length - 1].trim() === '') before.pop();
  if (before[before.length - 1] === lines[start]) before.push('');
  before.push(entry, '');
  return [...before, ...lines.slice(end)];
}

/** Append `- [ ] (date) [skill] message` under "## Open". */
export function addGap(text, { message, skill = null, date }) {
  const clean = String(message ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('gap message is empty');
  if (!parseDate(date)) throw new Error(`invalid gap date: ${date}`);
  const lines = ensureSections(text).split('\n');
  const entry = `- [ ] (${date}) ${skill ? `[${skill}] ` : ''}${clean}`;
  return appendToSection(lines, 'Open', entry).join('\n');
}

/** Move the nth (1-based) open entry to "## Closed", preserving its text. */
export function closeGap(text, n) {
  const parsed = parseGaps(ensureSections(text));
  const index = Number(n);
  if (!Number.isInteger(index) || index < 1 || index > parsed.open.length) {
    throw new Error(`no open gap #${n} (open entries: ${parsed.open.length})`);
  }
  const entry = parsed.open[index - 1];
  const lines = [...parsed.lines];
  lines.splice(entry.line, 1);
  return appendToSection(lines, 'Closed', entry.raw.replace('- [ ]', '- [x]')).join('\n');
}
