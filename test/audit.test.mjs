import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as audit from '../tools/commands/audit.mjs';
import { ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

const HEADER = ['# File manifest', '', '| Archivo | Propósito | Razón | Validación |', '| --- | --- | --- | --- |'];

test('audit: manifest and repository must match exactly', async () => {
  const root = tempDir('audit-');
  write(root, 'a.md', 'a');
  write(root, 'b/c.txt', 'c');
  mkdirSync(join(root, 'docs/internal'), { recursive: true });
  write(
    root,
    'docs/public/FILE-MANIFEST.md',
    [
      ...HEADER,
      '| `a.md` | demo | demo | manual |',
      '| `b/c.txt` | demo | demo | manual |',
      '| `docs/public/FILE-MANIFEST.md` | self | self | audit |',
      '| `docs/internal/` | submodule | internal docs | `git submodule status` |',
    ].join('\n'),
  );

  assert.equal(await exitCodeOf(() => audit.run(ctx(root))), 0);

  write(root, 'd.md', 'unlisted');
  assert.equal(await exitCodeOf(() => audit.run(ctx(root))), 1);
  const result = JSON.parse(readFileSync(join(root, 'reports/latest/audit.json'), 'utf8'));
  assert.deepEqual(result.missingFromManifest, ['d.md']);
});

test('audit: rows without validation or with missing files fail', async () => {
  const root = tempDir('audit-');
  write(root, 'a.md', 'a');
  write(
    root,
    'docs/public/FILE-MANIFEST.md',
    [...HEADER, '| `a.md` | demo | demo |', '| `ghost.md` | demo | demo | manual |', '| `docs/public/FILE-MANIFEST.md` | self | self | audit |'].join('\n'),
  );
  assert.equal(await exitCodeOf(() => audit.run(ctx(root))), 1);
  const result = JSON.parse(readFileSync(join(root, 'reports/latest/audit.json'), 'utf8'));
  assert.ok(result.problems.some((problem) => /without purpose\/reason\/validation/.test(problem)));
  assert.ok(result.extraInManifest.includes('ghost.md'));
});
