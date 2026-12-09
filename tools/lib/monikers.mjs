// DocFX monikerRange support, e.g. ">= aspnetcore-8.0", ">= net-6.0 < net-9.0".
// An expression is an OR of groups separated by "||"; each group is an AND of
// clauses separated by whitespace. Product prefixes (aspnetcore-, net-,
// efcore-, dotnet-) are ignored: the version number is what matters.

const CLAUSE = /^(>=|<=|>|<|==|=)?([a-z][a-z0-9.]*-)?(\d+\.\d+)$/i;

/**
 * Parse a monikerRange into OR groups of AND clauses:
 * `[[{ op, version }, ...], ...]`. An empty/null range yields `[]`.
 */
export function parseMonikerRange(range) {
  if (!range) return [];
  const text = String(range).trim();
  if (!text) return [];
  const groups = [];
  for (const part of text.split('||')) {
    const normalized = part.trim().replace(/(>=|<=|>|<|==|=)\s+/g, '$1');
    if (!normalized) throw new Error(`unsupported monikerRange expression: empty OR group in "${range}"`);
    const clauses = [];
    for (const token of normalized.split(/\s+/)) {
      const match = CLAUSE.exec(token);
      if (!match) throw new Error(`unsupported monikerRange clause: ${token}`);
      clauses.push({ op: match[1] ?? '=', version: match[3] });
    }
    groups.push(clauses);
  }
  return groups;
}

export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return 0;
}

function clauseMatches({ op, version: bound }, version) {
  const cmp = compareVersions(version, bound);
  switch (op) {
    case '>=': return cmp >= 0;
    case '>': return cmp > 0;
    case '<=': return cmp <= 0;
    case '<': return cmp < 0;
    default: return cmp === 0;
  }
}

/** Does a doc with this monikerRange apply to `version` (e.g. "10.0")? */
export function monikerAllows(range, version) {
  const groups = parseMonikerRange(range);
  if (groups.length === 0) return true;
  return groups.some((clauses) => clauses.every((clause) => clauseMatches(clause, version)));
}
