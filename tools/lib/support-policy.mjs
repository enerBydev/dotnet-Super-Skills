import { toYaml } from './frontmatter.mjs';

// Parser for https://dotnet.microsoft.com/platform/support/policy/dotnet-core
//
// The page renders two markdown tables: supported versions (with release type
// and support phase) and out-of-support versions. Everything here is pure and
// network-free so tests run against test/fixtures/support-policy.md.

export const POLICY_URL = 'https://dotnet.microsoft.com/platform/support/policy/dotnet-core';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

/** "November 14, 2028" -> "2028-11-14" (string math: no locale or timezone). */
export function parsePolicyDate(text) {
  const match = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec(String(text).trim());
  if (!match) return null;
  const month = MONTHS.indexOf(match[1].toLowerCase());
  if (month === -1) return null;
  return `${match[3]}-${String(month + 1).padStart(2, '0')}-${match[2].padStart(2, '0')}`;
}

/** ".NET 11" -> "11.0", ".NET Core 3\\.1" -> "3.1". */
export function parseVersionLabel(text) {
  const clean = String(text).replace(/\\/g, '').trim();
  const match = /(\d+)(?:\.(\d+))?/.exec(clean);
  if (!match) return null;
  return `${match[1]}.${match[2] ?? '0'}`;
}

function splitRow(line) {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isSeparator(cells) {
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

/** Group consecutive markdown table lines into { header, rows }. */
function extractTables(markdown) {
  const tables = [];
  let current = null;
  for (const line of String(markdown).split('\n')) {
    if (line.trim().startsWith('|')) {
      if (!current) {
        current = { header: splitRow(line), rows: [] };
        tables.push(current);
      } else {
        const cells = splitRow(line);
        if (!isSeparator(cells)) current.rows.push(cells);
      }
    } else {
      current = null;
    }
  }
  return tables.filter((table) => table.rows.length > 0);
}

function columnIndex(header, pattern) {
  return header.findIndex((cell) => pattern.test(cell));
}

/**
 * Parse the support policy page into { lastUpdated, supported[], eol[] }.
 * Each channel is { version, release, status, eol }.
 *
 * Out-of-support rows carry no release type on the page; it is inferred from
 * the major version parity (even = LTS, odd = STS) used by the annual cadence.
 */
export function parseSupportPolicy(markdown) {
  const text = String(markdown);
  const lastUpdated = parsePolicyDate(/Last updated:\s*([A-Za-z]+ \d{1,2}, \d{4})/.exec(text)?.[1] ?? '');
  const supported = [];
  const eol = [];
  for (const table of extractTables(text)) {
    const versionCol = columnIndex(table.header, /^version$/i);
    const endCol = columnIndex(table.header, /end of (support|life)/i);
    if (versionCol === -1 || endCol === -1) continue;
    const releaseCol = columnIndex(table.header, /release type/i);
    for (const cells of table.rows) {
      const version = parseVersionLabel(cells[versionCol] ?? '');
      const end = parsePolicyDate(cells[endCol] ?? '');
      if (!version || !end) continue;
      const declared = releaseCol === -1 ? null : String(cells[releaseCol] ?? '').toUpperCase();
      const release = declared === 'LTS' || declared === 'STS' ? declared : Number(version.split('.')[0]) % 2 === 0 ? 'LTS' : 'STS';
      const channel = { version, release, status: releaseCol === -1 ? 'eol' : 'supported', eol: end };
      (channel.status === 'supported' ? supported : eol).push(channel);
    }
  }
  const order = (a, b) => compareVersions(a.version, b.version);
  supported.sort(order);
  eol.sort(order);
  return { lastUpdated, supported, eol };
}

/** Numeric major.minor comparison ("10.0" > "9.0"). */
export function compareVersions(a, b) {
  const [am, an = 0] = String(a).split('.').map(Number);
  const [bm, bn = 0] = String(b).split('.').map(Number);
  return am - bm || an - bn;
}

/**
 * Turn the parsed policy into the shared/versions.yaml shape.
 * Only the policy's newest channels are kept (`window`, default 4): the skills
 * target the current releases, and a full 2016-onward history would bloat the
 * file without changing any answer. `current`/`lts` follow the policy.
 */
export function toVersionsConfig(policy, { verifiedAt, policyUrl = POLICY_URL, previous = {}, window = 4 } = {}) {
  const byVersion = new Map();
  for (const channel of [...policy.supported, ...policy.eol]) {
    if (!byVersion.has(channel.version)) byVersion.set(channel.version, channel);
  }
  const all = [...byVersion.values()].sort((a, b) => compareVersions(a.version, b.version));
  const channels = all.slice(-Math.max(window, policy.supported.length));
  const supported = policy.supported;
  const newest = supported[supported.length - 1]?.version;
  const newestLts = [...supported].reverse().find((channel) => channel.release === 'LTS')?.version;
  return {
    verified_at: verifiedAt,
    policy_last_updated: policy.lastUpdated ?? previous.policy_last_updated ?? null,
    policy_url: policyUrl,
    current: newest ?? (previous.current ? String(previous.current) : null),
    lts: newestLts ?? (previous.lts ? String(previous.lts) : null),
    channels,
  };
}

/** Deterministic YAML with the same header comments as shared/versions.yaml. */
export function serializeVersions(config) {
  const { channels, ...rest } = config;
  const header = [
    '# Supported .NET versions.',
    `# Source of truth: ${config.policy_url}`,
    '# verified_at = when a human/agent last checked the official policy page.',
    '# policy_last_updated = "Last updated" date shown on that page.',
    '# Regenerate with `node tools/cli.mjs versions sync`; do not edit channels by hand.',
    '',
  ].join('\n');
  return `${header}${toYaml({ ...rest, channels })}\n`;
}

/** Human-readable diff between two configs (for `versions sync --check`). */
export function diffVersions(previous = {}, next = {}) {
  const changes = [];
  const prevChannels = new Map((previous.channels ?? []).map((channel) => [String(channel.version), channel]));
  for (const channel of next.channels ?? []) {
    const before = prevChannels.get(String(channel.version));
    prevChannels.delete(String(channel.version));
    if (!before) changes.push(`+ ${channel.version} ${channel.release} ${channel.status} (${channel.eol})`);
    else if (String(before.status) !== channel.status) changes.push(`~ ${channel.version} ${before.status} -> ${channel.status} (${channel.eol})`);
  }
  for (const version of prevChannels.keys()) changes.push(`- ${version}`);
  for (const key of ['verified_at', 'policy_last_updated', 'current', 'lts']) {
    if (previous[key] !== undefined && String(previous[key]) !== String(next[key])) changes.push(`~ ${key}: ${previous[key]} -> ${next[key]}`);
  }
  return changes;
}
