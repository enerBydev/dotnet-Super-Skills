import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** JSONL history file written next to the per-command metrics JSON. */
export const HISTORY_FILE = 'history.jsonl';
export const HISTORY_MAX_PER_COMMAND = 100;
export const HISTORY_MAX_AGE_DAYS = 90;

function readHistoryFile(file) {
  if (!existsSync(file)) return [];
  const records = [];
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line);
      if (record && typeof record.command === 'string') records.push(record);
    } catch {
      // A malformed line cannot be attributed to a command: drop it.
    }
  }
  return records;
}

function timestampOf(record) {
  const ts = Date.parse(record.ts);
  return Number.isFinite(ts) ? ts : -Infinity;
}

/**
 * Bounded retention for the history: keep the newest `keepPerCommand` records
 * per command and drop anything older than `maxAgeDays`. `now` is injected so
 * tests never depend on the real clock.
 */
export function pruneHistory(records, { now = Date.now(), keepPerCommand = HISTORY_MAX_PER_COMMAND, maxAgeDays = HISTORY_MAX_AGE_DAYS } = {}) {
  const cutoff = now - maxAgeDays * MS_PER_DAY;
  const counted = new Map();
  const keep = new Array(records.length).fill(false);
  for (let i = records.length - 1; i >= 0; i--) {
    const count = counted.get(records[i].command) ?? 0;
    if (count < keepPerCommand) {
      keep[i] = true;
      counted.set(records[i].command, count + 1);
    }
  }
  return records.filter((record, index) => keep[index] && timestampOf(record) >= cutoff);
}

/** Tiny metrics collector: counters, gauges and aggregated timings. */
export function createMetrics() {
  const counters = {};
  const gauges = {};
  const timings = {};

  const metrics = {
    inc(name, amount = 1) {
      counters[name] = (counters[name] ?? 0) + amount;
    },
    gauge(name, value) {
      gauges[name] = value;
    },
    observe(name, ms) {
      (timings[name] ??= []).push(ms);
    },
    async time(name, fn) {
      const t0 = performance.now();
      try {
        return await fn();
      } finally {
        metrics.observe(name, Math.round(performance.now() - t0));
      }
    },
    snapshot() {
      return {
        counters: { ...counters },
        gauges: { ...gauges },
        timings: Object.fromEntries(
          Object.entries(timings).map(([name, values]) => [
            name,
            {
              count: values.length,
              totalMs: values.reduce((a, b) => a + b, 0),
              maxMs: Math.max(...values),
            },
          ]),
        ),
      };
    },
    /**
     * Write the latest snapshot to `file` and append exactly one compact JSONL
     * record to `history.jsonl` in the same directory. The append is
     * O_APPEND-only: the history is never read, rewritten or pruned here, so
     * concurrent CLI runs cannot lose each other's records. Retention happens
     * at read time (`readMetricsHistory`) or via explicit compaction
     * (`compactHistory`). `now` is injectable for deterministic timestamps.
     */
    save(file, meta = {}, options = {}) {
      mkdirSync(dirname(file), { recursive: true });
      const now = options.now ?? Date.now();
      const ts = new Date(now).toISOString();
      const snapshot = metrics.snapshot();
      const payload = { ...meta, generatedAt: ts, ...snapshot };
      writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
      const record = {
        ts,
        command: String(meta.command ?? basename(file, '.json')),
        runId: meta.runId ?? null,
        gauges: snapshot.gauges,
        counters: snapshot.counters,
        timings: snapshot.timings,
      };
      appendFileSync(join(dirname(file), HISTORY_FILE), JSON.stringify(record) + '\n');
      return payload;
    },
  };
  return metrics;
}

/** Read every metrics JSON file from a directory (for the report command). */
export function readMetrics(dir) {
  const out = {};
  let entries;
  try {
    entries = readdirSync(dir).filter((name) => name.endsWith('.json')).sort();
  } catch {
    return out;
  }
  for (const name of entries) {
    out[name.replace(/\.json$/, '')] = JSON.parse(readFileSync(join(dir, name), 'utf8'));
  }
  return out;
}

/**
 * Read the JSONL history (append order, oldest first) and apply bounded
 * retention at read time: newest `keepPerCommand` per command within
 * `maxAgeDays`. Pass `retain: false` for the raw records. `now` is injectable.
 */
export function readMetricsHistory(dir, { retain = true, ...options } = {}) {
  const records = readHistoryFile(join(dir, HISTORY_FILE));
  return retain ? pruneHistory(records, options) : records;
}

/**
 * Explicit compaction: rewrite `history.jsonl` keeping only the retained
 * records. Writes a temp file in the same directory and renames it over the
 * original, so readers never observe a partially written file. Runs only when
 * the caller asks for it (`report --compact-history`).
 */
export function compactHistory(dir, options = {}) {
  const file = join(dir, HISTORY_FILE);
  if (!existsSync(file)) return { before: 0, after: 0 };
  const records = readHistoryFile(file);
  const kept = pruneHistory(records, options);
  const temp = join(dir, `${HISTORY_FILE}.${process.pid}.tmp`);
  writeFileSync(temp, kept.map((record) => JSON.stringify(record)).join('\n') + (kept.length ? '\n' : ''));
  renameSync(temp, file);
  return { before: records.length, after: kept.length };
}
