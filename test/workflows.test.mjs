import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseYaml } from '../tools/lib/yaml.mjs';
import { REPO_ROOT } from './helpers.mjs';

test('workflows: refresh serializes runs and never cancels one in progress', () => {
  const doc = parseYaml(readFileSync(join(REPO_ROOT, '.github/workflows/refresh.yml'), 'utf8'));
  assert.ok(doc.concurrency, 'refresh.yml must declare concurrency');
  assert.equal(typeof doc.concurrency.group, 'string');
  assert.ok(doc.concurrency.group.trim().length > 0, 'concurrency.group must be a non-empty stable group');
  assert.equal(doc.concurrency['cancel-in-progress'], false, 'refresh must not cancel a run that may be pushing');
});
