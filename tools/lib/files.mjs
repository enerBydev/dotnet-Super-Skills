import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** Recursively list files under dir (sorted, deterministic), optionally filtered. */
export function walkFiles(dir, { filter = () => true } = {}) {
  if (!existsSync(dir)) return [];
  const out = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const abs = join(current, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile() && filter(entry.name)) out.push(abs);
    }
  };
  walk(dir);
  return out;
}
