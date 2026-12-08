import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as report from '../tools/commands/report.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

test('report: aggregates validate, evals and audit into health.md', async () => {
  const root = tempDir('report-');
  cpSync(join(REPO_ROOT, 'skills'), join(root, 'skills'), { recursive: true });
  cpSync(join(REPO_ROOT, 'shared'), join(root, 'shared'), { recursive: true });
  write(root, 'reports/latest/validate.json', JSON.stringify({ errors: [], warnings: [{ file: 'x', msg: 'w' }] }));
  write(root, 'reports/latest/audit.json', JSON.stringify({ problems: [], missingFromManifest: [], extraInManifest: [] }));
  write(
    root,
    'reports/evals.json',
    JSON.stringify({
      routing: { accuracy: 1, minAccuracy: 0.7 },
      golden: [{ ok: true }, { ok: true }],
    }),
  );

  assert.equal(await exitCodeOf(() => report.run(ctx(root))), 0);
  const health = readFileSync(join(root, 'reports/health.md'), 'utf8');
  assert.match(health, /validate \| PASS/);
  assert.match(health, /100%/);
  assert.match(health, /eval golden QA \| 2\/2/);
  assert.match(health, /audit manifest \| PASS/);
  assert.match(health, /blazor/); // registered source without a dedicated skill yet
});
