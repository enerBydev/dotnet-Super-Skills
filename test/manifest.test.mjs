import test from 'node:test';
import assert from 'node:assert/strict';
import { buildManifest, diffManifests, listFiles } from '../tools/lib/manifest.mjs';
import { tempDir, write } from './helpers.mjs';

test('manifest: hashes are stable, generated dirs excluded, diffs detected', () => {
  const root = tempDir('manifest-');
  write(root, 'a.md', 'one');
  write(root, 'nested/b.txt', 'two');
  write(root, 'reports/ignored.json', '{}');
  write(root, '.git/config', 'x');

  assert.deepEqual(listFiles(root), ['a.md', 'nested/b.txt']);

  const first = buildManifest(root);
  const second = buildManifest(root);
  assert.deepEqual(first, second);
  assert.equal(first['a.md'].sha256.length, 64);

  write(root, 'a.md', 'changed');
  write(root, 'nested/c.txt', 'new');
  const diff = diffManifests(first, buildManifest(root));
  assert.deepEqual(diff.changed, ['a.md']);
  assert.deepEqual(diff.added, ['nested/c.txt']);
  assert.deepEqual(diff.removed, []);
});
