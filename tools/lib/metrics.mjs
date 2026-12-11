import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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
 * Bounded retention for the history: keep the newest `maxPerCommand` records
 * per command and drop anything older than `maxAgeDays`. `now` is injected so
 * tests never depend on the real clock.
 */
export function pruneHistory(records, { now = Date.now(), maxPerCommand = HISTORY_MAX_PER_COMMAND, maxAgeDays = HISTORY_MAX_AGE_DAYS } = {}) {
  const cutoff = now - maxAgeDays * MS_PER_DAY;
  const counted = new Map();
  const keep = new Array(records.length).fill(false);
  for (let i = records.length - 1; i >= 0; i--) {
    const count = counted.get(records[i].command) ?? 0;
    if (count < maxPerCommand) {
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
     * Write the latest snapshot to `file` and append one compact JSONL record
     * to `history.jsonl` in the same directory, pruning the history with the
     * retention options (`now`, `maxPerCommand`, `maxAgeDays`).
     */
    save(file, meta = {}, options = {}) {
      mkdirSync(dirname(file), { recursive: true });
      const now = options.now ?? Date.now();
      const ts = new Date(now).toISOString();
      const snapshot = metrics.snapshot();
      const payload = { ...meta, generatedAt: ts, ...snapshot };
      writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
      const history = join(dirname(file), HISTORY_FILE);
      const record = {
        ts,
        command: String(meta.command ?? basename(file, '.json')),
        runId: meta.runId ?? null,
        gauges: snapshot.gauges,
        counters: snapshot.counters,
        timings: snapshot.timings,
      };
      const records = pruneHistory([...readHistoryFile(history), record], options);
      writeFileSync(history, records.map((entry) => JSON.stringify(entry)).join('\n') + (records.length ? '\n' : ''));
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

/** Read the JSONL history from a metrics directory (append order, oldest first). */
export function readMetricsHistory(dir) {
  return readHistoryFile(join(dir, HISTORY_FILE));
}
