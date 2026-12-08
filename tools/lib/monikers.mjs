// DocFX monikerRange support, e.g. ">= aspnetcore-8.0", ">= net-6.0 < net-9.0".
// Product prefixes (aspnetcore-, net-, efcore-, dotnet-) are ignored: the
// version number is what matters.

const CLAUSE = /^(>=|<=|>|<|==|=)?([a-z][a-z0-9.]*-)?(\d+\.\d+)$/i;

export function parseMonikerRange(range) {
  if (!range) return [];
  const normalized = String(range).replace(/(>=|<=|>|<|==|=)\s+/g, '$1').trim();
  const clauses = [];
  for (const token of normalized.split(/\s+/).filter((part) => part && part !== '||')) {
    const match = CLAUSE.exec(token);
    if (!match) throw new Error(`unsupported monikerRange clause: ${token}`);
    clauses.push({ op: match[1] ?? '=', version: match[3] });
  }
  return clauses;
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

/** Does a doc with this monikerRange apply to `version` (e.g. "10.0")? */
export function monikerAllows(range, version) {
  const clauses = parseMonikerRange(range);
  if (clauses.length === 0) return true;
  return clauses.every(({ op, version: bound }) => {
    const cmp = compareVersions(version, bound);
    switch (op) {
      case '>=': return cmp >= 0;
      case '>': return cmp > 0;
      case '<=': return cmp <= 0;
      case '<': return cmp < 0;
      default: return cmp === 0;
    }
  });
}
