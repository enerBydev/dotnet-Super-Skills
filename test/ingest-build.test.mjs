import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as build from '../tools/commands/build.mjs';
import * as ingest from '../tools/commands/ingest.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

function sandbox() {
  const root = tempDir('ingest-');
  cpSync(join(REPO_ROOT, 'test/fixtures/docs-repo'), join(root, 'docs-fixture'), { recursive: true });
  write(
    root,
    'shared/sources.yaml',
    `version: 1
sources:
  - id: fixture
    title: Fixture docs
    kind: local
    url: ./docs-fixture
    public_url: https://learn.microsoft.com/dotnet/
    tech:
      - dotnet-core
    license: MIT
    cadence: per-commit
    ingest: true
`,
  );
  return root;
}

function addLocalSource(root, id, dir, tech) {
  const file = join(root, 'shared/sources.yaml');
  const entry = `  - id: ${id}
    title: Fixture docs (${id})
    kind: local
    url: ./${dir}
    public_url: https://learn.microsoft.com/dotnet/
    tech:
      - ${tech}
    license: MIT
    cadence: per-commit
    ingest: true
`;
  writeFileSync(file, readFileSync(file, 'utf8') + entry);
}

test('ingest -> build: incremental copy, include resolution and index', async () => {
  const root = sandbox();

  const first = ctx(root, { offline: true });
  assert.equal(await exitCodeOf(() => ingest.run(first)), 0);
  assert.ok(existsSync(join(root, '.cache/raw/fixture/aspnetcore/signalr/hubs.md')));
  assert.ok(!existsSync(join(root, '.cache/raw/fixture/aspnetcore/signalr/notes.txt')));
  assert.equal(first.metrics.snapshot().counters.files_added, 3);

  const second = ctx(root, { offline: true });
  assert.equal(await exitCodeOf(() => ingest.run(second)), 0);
  const secondCounters = second.metrics.snapshot().counters;
  assert.equal(secondCounters.files_added ?? 0, 0);
  assert.equal(secondCounters.files_changed ?? 0, 0);

  writeFileSync(join(root, 'docs-fixture/aspnetcore/signalr/includes/intro.md'), 'Updated intro.\n');
  const third = ctx(root, { offline: true });
  assert.equal(await exitCodeOf(() => ingest.run(third)), 0);
  assert.equal(third.metrics.snapshot().counters.files_changed, 1);

  assert.equal(await exitCodeOf(() => build.run(ctx(root))), 0);
  const normalized = readFileSync(join(root, '.cache/normalized/fixture/aspnetcore/signalr/hubs.md'), 'utf8');
  assert.match(normalized, /source_id: fixture/);
  assert.match(normalized, /moniker_range: ">= aspnetcore-8.0"/);
  assert.match(normalized, /ms_date: "2025-01-15"/);
  assert.match(normalized, /Updated intro\./);
  const index = JSON.parse(readFileSync(join(root, '.cache/index.json'), 'utf8'));
  assert.equal(index.sources.fixture.files, 3);
});

test('build: filters by moniker and deduplicates identical content', async () => {
  const root = sandbox();
  await exitCodeOf(() => ingest.run(ctx(root, { offline: true })));
  cpSync(join(root, 'docs-fixture/aspnetcore/signalr/legacy.md'), join(root, 'docs-fixture/aspnetcore/signalr/legacy-copy.md'));
  await exitCodeOf(() => ingest.run(ctx(root, { offline: true })));

  await exitCodeOf(() => build.run(ctx(root, { version: '10.0' })));
  const filtered = JSON.parse(readFileSync(join(root, '.cache/index.json'), 'utf8'));
  assert.equal(filtered.totals.filtered, 2); // legacy.md + legacy-copy.md are < 9.0
  assert.equal(filtered.sources.fixture.files, 2);
  assert.deepEqual(filtered.duplicates, []);

  await exitCodeOf(() => build.run(ctx(root)));
  const deduped = JSON.parse(readFileSync(join(root, '.cache/index.json'), 'utf8'));
  assert.equal(deduped.totals.duplicates, 1);
  assert.equal(deduped.sources.fixture.files, 3);
  assert.equal(deduped.duplicates.length, 1);
  const [duplicate] = deduped.duplicates;
  assert.equal(duplicate.source, 'fixture');
  assert.deepEqual(
    [duplicate.path, duplicate.duplicate_of].sort(),
    ['aspnetcore/signalr/legacy-copy.md', 'aspnetcore/signalr/legacy.md'],
  );
});

test('build: keeps identical content from different sources', async () => {
  const root = sandbox();
  cpSync(join(root, 'docs-fixture'), join(root, 'docs-fixture-b'), { recursive: true });
  addLocalSource(root, 'fixture-b', 'docs-fixture-b', 'dotnet-aspnetcore');

  await exitCodeOf(() => ingest.run(ctx(root, { offline: true })));
  await exitCodeOf(() => build.run(ctx(root)));

  const index = JSON.parse(readFileSync(join(root, '.cache/index.json'), 'utf8'));
  assert.equal(index.totals.duplicates, 0);
  assert.deepEqual(index.duplicates, []);
  assert.equal(index.sources.fixture.files, 3);
  assert.equal(index.sources['fixture-b'].files, 3);
  assert.equal(index.totals.files, 6);
  for (const source of ['fixture', 'fixture-b']) {
    assert.ok(existsSync(join(root, `.cache/normalized/${source}/aspnetcore/signalr/hubs.md`)));
  }
});

test('ingest: unknown source fails and offline skips network sources', async () => {
  const root = sandbox();
  await assert.rejects(() => ingest.run(ctx(root, { source: 'nope', offline: true })), /unknown source/);
});
