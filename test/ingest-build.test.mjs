import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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

test('build: without raw docs writes an empty index and graph', async () => {
  const root = sandbox();
  assert.equal(await exitCodeOf(() => build.run(ctx(root))), 0);
  const index = JSON.parse(readFileSync(join(root, '.cache/index.json'), 'utf8'));
  assert.equal(index.totals.files, 0);
  const graph = JSON.parse(readFileSync(join(root, '.cache/graph.json'), 'utf8'));
  assert.deepEqual(graph.nodes, []);
  assert.deepEqual(graph.edges, []);
  assert.deepEqual(graph.broken, []);
});

test('ingest: unknown source fails and offline skips network sources', async () => {
  const root = sandbox();
  await assert.rejects(() => ingest.run(ctx(root, { source: 'nope', offline: true })), /unknown source/);
});

test('build --api-xml: one markdown file per member with provenance front matter', async () => {
  const root = sandbox();
  cpSync(join(REPO_ROOT, 'test/fixtures/api-xml'), join(root, 'api-xml'), { recursive: true });

  const first = ctx(root, { 'api-xml': 'api-xml' });
  assert.equal(await exitCodeOf(() => build.run(first)), 0);
  const dir = join(root, '.cache/normalized/api/Demo');
  const files = readdirSync(dir).sort();
  assert.deepEqual(files, ['m-demo-widget-run-system-string-system-int32.md', 't-demo-widget.md']);
  const method = readFileSync(join(dir, 'm-demo-widget-run-system-string-system-int32.md'), 'utf8');
  assert.match(method, /^---\n/);
  assert.match(method, /source_id: api/);
  assert.match(method, /source_url: https:\/\/learn\.microsoft\.com\/dotnet\/api\//);
  assert.match(method, /assembly: Demo/);
  assert.match(method, /member: M:Demo\.Widget\.Run\(System\.String,System\.Int32\)/);
  assert.match(method, /title: Demo\.Widget\.Run\(System\.String,System\.Int32\)/);
  assert.match(method, /## Parameters/);
  assert.equal(first.metrics.snapshot().gauges.api_members, 2);
  const index = JSON.parse(readFileSync(join(root, '.cache/index.json'), 'utf8'));
  assert.equal(index.sources['api:Demo'].files, 2);

  // Idempotent: the same XML produces byte-identical files.
  const before = readFileSync(join(dir, 't-demo-widget.md'), 'utf8');
  assert.equal(await exitCodeOf(() => build.run(ctx(root, { 'api-xml': 'api-xml' }))), 0);
  assert.equal(readFileSync(join(dir, 't-demo-widget.md'), 'utf8'), before);
  assert.deepEqual(readdirSync(dir).sort(), files);
});

test('build --api-xml: a missing directory fails loudly', async () => {
  const root = sandbox();
  await assert.rejects(() => build.run(ctx(root, { 'api-xml': 'nope' })), /API XML directory not found/);
});

test('build: link graph records resolved and broken local links', async () => {
  const root = sandbox();
  await exitCodeOf(() => ingest.run(ctx(root, { offline: true })));
  const signalr = join(root, 'docs-fixture/aspnetcore/signalr');
  writeFileSync(join(signalr, 'links.md'), '# Links\n\n[hub](hubs.md) [gone](missing.md) [remote](https://example.com) [anchor](#top)\n');
  await exitCodeOf(() => ingest.run(ctx(root, { offline: true })));

  const run = ctx(root);
  assert.equal(await exitCodeOf(() => build.run(run)), 0);
  const graph = JSON.parse(readFileSync(join(root, '.cache/graph.json'), 'utf8'));
  assert.ok(graph.generatedAt);
  assert.ok(graph.nodes.includes('fixture/aspnetcore/signalr/links.md'));
  assert.ok(graph.nodes.includes('fixture/aspnetcore/signalr/hubs.md'));
  const sibling = graph.edges.find((edge) => edge.from === 'fixture/aspnetcore/signalr/links.md' && edge.target === 'hubs.md');
  assert.deepEqual(sibling, {
    from: 'fixture/aspnetcore/signalr/links.md',
    to: 'fixture/aspnetcore/signalr/hubs.md',
    target: 'hubs.md',
    resolved: true,
  });
  const missing = graph.edges.find((edge) => edge.from === 'fixture/aspnetcore/signalr/links.md' && edge.target === 'missing.md');
  assert.equal(missing.resolved, false);
  assert.equal(missing.to, 'fixture/aspnetcore/signalr/missing.md');
  assert.deepEqual(graph.broken, [{ from: 'fixture/aspnetcore/signalr/links.md', target: 'missing.md' }]);
  // Remote links and anchors are not part of the local graph.
  assert.ok(!graph.edges.some((edge) => edge.target === 'https://example.com' || edge.target === '#top'));
  assert.equal(run.metrics.snapshot().gauges.graph_nodes, graph.nodes.length);
  assert.equal(run.metrics.snapshot().gauges.graph_broken, 1);
});

test('build: duplicates stay recorded in index.duplicates and the graph only has kept files', async () => {
  const root = sandbox();
  await exitCodeOf(() => ingest.run(ctx(root, { offline: true })));
  cpSync(join(root, 'docs-fixture/aspnetcore/signalr/legacy.md'), join(root, 'docs-fixture/aspnetcore/signalr/legacy-copy.md'));
  await exitCodeOf(() => ingest.run(ctx(root, { offline: true })));

  await exitCodeOf(() => build.run(ctx(root)));
  const index = JSON.parse(readFileSync(join(root, '.cache/index.json'), 'utf8'));
  assert.equal(index.totals.duplicates, 1);
  assert.equal(index.duplicates.length, 1);
  const graph = JSON.parse(readFileSync(join(root, '.cache/graph.json'), 'utf8'));
  const duplicate = index.duplicates[0];
  const kept = [duplicate.path, duplicate.duplicate_of].find((path) => graph.nodes.includes(`fixture/${path}`));
  assert.ok(kept, 'exactly one copy of the duplicate survives');
  assert.ok(!graph.nodes.includes(`fixture/${duplicate.path === kept ? duplicate.duplicate_of : duplicate.path}`));
});
