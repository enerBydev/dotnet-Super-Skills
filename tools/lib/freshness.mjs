const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Strict YYYY-MM-DD parsing: zero-padded month/day and a real calendar date.
 * Returns a Date at UTC midnight, or null when the value is not a valid date.
 */
export function parseDate(value) {
  const match = DATE_PATTERN.exec(String(value ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

/** Calendar day in UTC milliseconds; a Date uses its local calendar day. */
function dayOf(value) {
  if (value instanceof Date) return Date.UTC(value.getFullYear(), value.getMonth(), value.getDate());
  const parsed = parseDate(value);
  if (!parsed) throw new Error(`invalid date (expected YYYY-MM-DD): ${value}`);
  return parsed.getTime();
}

/**
 * Classify a last_verified date against today.
 * level is ok up to warnAfterDays, warn up to errorAfterDays, error beyond.
 */
export function classifyFreshness(lastVerified, today = new Date(), { warnAfterDays = 90, errorAfterDays = 180 } = {}) {
  const verified = dayOf(lastVerified);
  const current = dayOf(today);
  const ageDays = Math.floor((current - verified) / DAY_MS);
  const level = ageDays > errorAfterDays ? 'error' : ageDays > warnAfterDays ? 'warn' : 'ok';
  return { ageDays, level };
}

/**
 * Summarize normalized source docs ({ path, msDate }) by ms_date:
 * counts undated/invalid docs, docs older than staleAfterDays and the oldest
 * ones (age descending, path ascending on ties).
 */
export function summarizeSourceFreshness(documents, today = new Date(), { staleAfterDays = 365, maxListed = 5 } = {}) {
  const current = dayOf(today);
  const dated = [];
  let undated = 0;
  let invalid = 0;
  for (const doc of documents ?? []) {
    const date = parseDate(doc?.msDate);
    if (!date) {
      if (doc?.msDate === null || doc?.msDate === undefined || doc?.msDate === '') undated++;
      else invalid++;
      continue;
    }
    dated.push({
      path: String(doc.path),
      msDate: String(doc.msDate),
      ageDays: Math.floor((current - date.getTime()) / DAY_MS),
    });
  }
  dated.sort((a, b) => b.ageDays - a.ageDays || a.path.localeCompare(b.path));
  return {
    total: (documents ?? []).length,
    dated: dated.length,
    undated,
    invalid,
    stale: dated.filter((doc) => doc.ageDays > staleAfterDays).length,
    oldest: dated.slice(0, maxListed),
  };
}
