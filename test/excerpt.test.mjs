import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as excerpt from '../tools/commands/excerpt.mjs';
import { ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

const DOC = ['---', 'source_id: aspnetcore-docs', '---', '', '# Hubs', '', 'Intro paragraph.', '', '## Create a hub', '', '```csharp', '## not a heading', '```', '', 'Hub code here.', '', '## Clients', '', 'Client notes.', ''].join('\n');

function sandbox() {
  const root = tempDir('excerpt-');
  write(root, '.cache/normalized/aspnetcore-docs/aspnetcore/signalr/hubs.md', DOC);
  return root;
}

function capture(fn) {
  const chunks = [];
  const original = process.stdout.write;
  process.stdout.write = (chunk) => {
    chunks.push(String(chunk));
    return true;
  };
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      process.stdout.write = original;
    })
    .then(() => chunks.join(''));
}

test('excerpt: prints the whole document by source and path', async () => {
  const root = sandbox();
  const out = await capture(() => excerpt.run(ctx(root, { source: 'aspnetcore-docs', path: 'aspnetcore/signalr/hubs.md' })));
  assert.equal(out, DOC);
});

test('excerpt: --section prints one H2 section and ignores headings in code fences', async () => {
  const root = sandbox();
  const out = await capture(() => excerpt.run(ctx(root, { source: 'aspnetcore-docs', path: 'aspnetcore/signalr/hubs.md', section: 'Create a hub' })));
  assert.match(out, /^## Create a hub/);
  assert.match(out, /Hub code here\./);
  assert.doesNotMatch(out, /Client notes/);
  assert.doesNotMatch(out, /Intro paragraph/);
});

test('excerpt: --out writes the excerpt to a file instead of stdout', async () => {
  const root = sandbox();
  const out = await capture(() =>
    excerpt.run(ctx(root, { source: 'aspnetcore-docs', path: 'aspnetcore/signalr/hubs.md', section: 'Clients', out: 'tmp/clients.md' })),
  );
  assert.equal(out, '');
  assert.match(readFileSync(join(root, 'tmp/clients.md'), 'utf8'), /^## Clients/);
});

test('excerpt: missing file, missing section and missing args fail clearly', async () => {
  const root = sandbox();
  await assert.rejects(() => excerpt.run(ctx(root, { source: 'aspnetcore-docs', path: 'nope.md' })), /file not found: \.cache\/normalized\/aspnetcore-docs\/nope\.md/);
  await assert.rejects(() => excerpt.run(ctx(root, { source: 'ghost', path: 'a.md' })), /no normalized docs for source "ghost"/);
  await assert.rejects(
    () => excerpt.run(ctx(root, { source: 'aspnetcore-docs', path: 'aspnetcore/signalr/hubs.md', section: 'Missing' })),
    /section not found: "Missing" \(available H2: "Create a hub", "Clients"\)/,
  );
  await assert.rejects(() => excerpt.run(ctx(root, {})), /--source <id> and --path/);
  await assert.rejects(() => excerpt.run(ctx(root, { source: 'aspnetcore-docs', path: '../shared/sources.yaml' })), /escapes the source directory/);
});

test('excerpt: source directory without files points to build', async () => {
  const root = sandbox();
  write(root, '.cache/normalized/other/x.md', '# x\n');
  await assert.rejects(() => excerpt.run(ctx(root, { source: 'other', path: 'missing.md' })), /file not found/);
});

test('excerpt: exit code stays 0 on success', async () => {
  const root = sandbox();
  assert.equal(await exitCodeOf(() => capture(() => excerpt.run(ctx(root, { source: 'aspnetcore-docs', path: 'aspnetcore/signalr/hubs.md' })))), 0);
});
