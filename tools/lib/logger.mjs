import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Structured logger. Every run gets a runId and emits JSONL records so the
 * pipeline can be traced end to end. When the run was spawned by another one,
 * DOTNET_SKILLS_PARENT_RUN_ID links every record back to the parent trace.
 * Human lines go to stderr.
 */
export function createLogger(
  command,
  { stream = process.stderr, runId = process.env.DOTNET_SKILLS_RUN_ID, parentRunId = process.env.DOTNET_SKILLS_PARENT_RUN_ID } = {},
) {
  const id = runId || `${new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15)}-${randomUUID().slice(0, 8)}`;
  const parent = parentRunId || null;
  const startedAt = Date.now();
  const records = [];

  const emit = (level, event, data = {}) => {
    const record = { ts: new Date().toISOString(), runId: id, ...(parent ? { parentRunId: parent } : {}), command, level, event, ...data };
    records.push(record);
    if (stream && level !== 'debug') {
      const extra = data.msg ? ` - ${data.msg}` : '';
      stream.write(`[${command}] ${event}${extra}\n`);
    }
    return record;
  };

  return {
    runId: id,
    command,
    startedAt,
    records,
    debug: (event, data) => emit('debug', event, data),
    info: (event, data) => emit('info', event, data),
    warn: (event, data) => emit('warn', event, data),
    error: (event, data) => emit('error', event, data),
    summary(extra = {}) {
      return {
        command,
        runId: id,
        ...(parent ? { parentRunId: parent } : {}),
        startedAt: new Date(startedAt).toISOString(),
        durationMs: Date.now() - startedAt,
        ...extra,
      };
    },
    /**
     * Persist this run's records as JSONL. The file is deterministic per run
     * and command (`<runId>-<command>.jsonl`) and is truncated on every flush,
     * so reusing DOTNET_SKILLS_RUN_ID never appends duplicate records. Returns
     * the file path.
     */
    flush(traceDir) {
      if (!traceDir) return null;
      mkdirSync(traceDir, { recursive: true });
      const file = join(traceDir, `${id}-${command}.jsonl`);
      writeFileSync(file, records.map((record) => JSON.stringify(record)).join('\n') + '\n');
      return file;
    },
  };
}
