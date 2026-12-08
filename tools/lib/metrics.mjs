import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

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
    save(file, meta = {}) {
      mkdirSync(dirname(file), { recursive: true });
      const payload = { ...meta, generatedAt: new Date().toISOString(), ...metrics.snapshot() };
      writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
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
