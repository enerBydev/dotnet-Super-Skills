import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/** Find the repo root by walking up until package.json + skills/ exist. */
export function findRepoRoot(start = process.cwd()) {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, 'package.json')) && existsSync(join(dir, 'skills'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`repo root not found from ${start}`);
    dir = parent;
  }
}

export function repoPaths(root) {
  const p = (...parts) => join(root, ...parts);
  return {
    root,
    skills: p('skills'),
    shared: p('shared'),
    evals: p('evals'),
    docs: p('docs'),
    publicDocs: p('docs', 'public'),
    internalDocs: p('docs', 'internal'),
    tools: p('tools'),
    tests: p('test'),
    cache: p('.cache'),
    raw: p('.cache', 'raw'),
    normalized: p('.cache', 'normalized'),
    sourceState: p('.cache', 'sources'),
    adapters: p('adapters'),
    reports: p('reports'),
    metrics: p('reports', 'metrics'),
    traces: p('reports', 'traces'),
    latest: p('reports', 'latest'),
  };
}
