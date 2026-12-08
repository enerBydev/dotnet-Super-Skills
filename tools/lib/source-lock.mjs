/**
 * Merge one source entry into the lock without churn: the fetchedAt timestamp
 * only moves when the pinned commit actually changes (otherwise the weekly
 * refresh would open a docs-drift PR on every run).
 */
export function mergeSourceLock(lock, id, entry, now = new Date().toISOString()) {
  const sources = lock?.sources ?? {};
  const previous = sources[id];
  const commitChanged = !previous || previous.commit !== entry.commit;
  const keepTimestamp = !commitChanged && Boolean(previous?.fetchedAt);
  return {
    ...lock,
    sources: {
      ...sources,
      [id]: {
        commit: entry.commit,
        branch: entry.branch ?? previous?.branch ?? 'main',
        url: entry.url ?? previous?.url ?? '',
        fetchedAt: keepTimestamp ? previous.fetchedAt : now,
      },
    },
  };
}

/** Deterministic serialization (sorted sources) for clean diffs. */
export function serializeSourceLock(lock) {
  const sources = Object.fromEntries(Object.entries(lock?.sources ?? {}).sort(([a], [b]) => a.localeCompare(b)));
  return JSON.stringify({ sources }, null, 2) + '\n';
}
