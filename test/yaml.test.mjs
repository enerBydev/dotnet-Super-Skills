import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseYaml } from '../tools/lib/yaml.mjs';
import { REPO_ROOT } from './helpers.mjs';

test('yaml: mappings, sequences, scalars and flow lists', () => {
  const doc = parseYaml(`
# a comment
name: demo
enabled: true
count: 3
ratio: 1.5
nothing: null
tags: [a, b, "c d"]
items:
  - id: one
    tech:
      - dotnet-core
      - csharp
  - id: two
    nested:
      deep: yes
`);
  assert.equal(doc.name, 'demo');
  assert.equal(doc.enabled, true);
  assert.equal(doc.count, 3);
  assert.equal(doc.ratio, 1.5);
  assert.equal(doc.nothing, null);
  assert.deepEqual(doc.tags, ['a', 'b', 'c d']);
  assert.equal(doc.items[0].id, 'one');
  assert.deepEqual(doc.items[0].tech, ['dotnet-core', 'csharp']);
  assert.equal(doc.items[1].nested.deep, 'yes');
});

test('yaml: literal and folded block scalars', () => {
  const doc = parseYaml(`literal: |
  line one
  line two
folded: >
  hello
  world
`);
  assert.equal(doc.literal, 'line one\nline two\n');
  assert.equal(doc.folded, 'hello world\n');
});

test('yaml: empty document is null and quotes are unescaped', () => {
  assert.equal(parseYaml('# only comments\n'), null);
  const doc = parseYaml(`single: 'it''s fine'\ndouble: "a \\"b\\" c"`);
  assert.equal(doc.single, "it's fine");
  assert.equal(doc.double, 'a "b" c');
});

test('yaml: tabs are rejected for indentation', () => {
  assert.throws(() => parseYaml('a:\n\tb: 1'), /tabs/);
});

test('yaml: sources.yaml of this repo parses with unique ids', () => {
  const doc = parseYaml(readFileSync(join(REPO_ROOT, 'shared/sources.yaml'), 'utf8'));
  const ids = doc.sources.map((source) => source.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('aspnetcore-docs'));
});
