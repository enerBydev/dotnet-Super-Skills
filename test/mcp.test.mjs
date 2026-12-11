import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildIndex, documentSections, tokenize } from '../mcp/build-index.mjs';
import { search } from '../mcp/search.mjs';
import { SERVER_INFO, handleMessage } from '../mcp/server.mjs';
import { REPO_ROOT, tempDir, write } from './helpers.mjs';

function sandbox() {
  const root = tempDir('mcp-');
  write(
    root,
    'skills/dotnet-efcore/references/migrations.md',
    [
      '---',
      'title: Migrations',
      '---',
      '',
      '# Migrations',
      '',
      '## Applying migrations',
      '',
      'Apply migrations to production with a bundle and `dotnet ef database update`.',
      '',
      '## Concurrency tokens',
      '',
      'Optimistic concurrency uses rowversion tokens and a DbUpdateConcurrencyException.',
      '',
    ].join('\n'),
  );
  write(
    root,
    'skills/dotnet-core/references/async-await.md',
    [
      '# Async',
      '',
      '## Await and deadlocks',
      '',
      'Blocking on a Task with .Result in an async context causes thread pool starvation.',
      '',
    ].join('\n'),
  );
  return root;
}

/** Spawn the real server and exchange newline-delimited JSON-RPC frames. */
function RpcServer({ index }) {
  const child = spawn(process.execPath, [join(REPO_ROOT, 'mcp/server.mjs')], {
    cwd: REPO_ROOT,
    env: { ...process.env, DOTNET_SKILLS_INDEX: index },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buffer = '';
  const responses = [];
  const waiters = [];
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (line.trim() === '') continue;
      const message = JSON.parse(line);
      const waiter = waiters.shift();
      if (waiter) waiter(message);
      else responses.push(message);
    }
  });
  const next = () =>
    responses.length > 0
      ? Promise.resolve(responses.shift())
      : new Promise((resolvePromise, reject) => {
          waiters.push(resolvePromise);
          child.once('exit', (code) => reject(new Error(`server exited with ${code}`)));
        });
  return {
    child,
    next,
    send(message) {
      child.stdin.write(`${JSON.stringify(message)}\n`);
    },
    close() {
      child.stdin.end();
      return new Promise((resolvePromise) => child.once('exit', resolvePromise));
    },
  };
}

test('mcp: tokenizer drops stopwords, stems and splits sections', () => {
  assert.deepEqual(tokenize('The migrations are running'), ['migration', 'run']);
  assert.deepEqual(tokenize('EF10 and LINQ'), ['ef10', 'linq']);
  const sections = documentSections('intro\n# Title\nunder title\n## One\ntext one\n### deep\nmore\n## Two\ntwo');
  assert.deepEqual(sections.map((s) => s.section), ['(intro)', 'Title', 'One', 'Two']);
  assert.match(sections[2].content, /text one\n### deep\nmore/);
  assert.deepEqual(documentSections('# Empty\n## Only\nbody\n# Again').map((s) => s.section), ['Only']);
});

test('mcp: index is deterministic and search ranks the expected top result', () => {
  const root = sandbox();
  const index = buildIndex({ root });
  assert.deepEqual(index.totals, { documents: 2, sections: 3, terms: index.totals.terms, tokens: index.totals.tokens });
  assert.deepEqual(index.sections.map((s) => s.path), [
    'skills/dotnet-core/references/async-await.md',
    'skills/dotnet-efcore/references/migrations.md',
    'skills/dotnet-efcore/references/migrations.md',
  ]);
  assert.deepEqual(buildIndex({ root }), index, 'same input must produce the same index');

  const results = search('concurrency rowversion', { index });
  assert.equal(results[0].path, 'skills/dotnet-efcore/references/migrations.md');
  assert.equal(results[0].section, 'Concurrency tokens');
  assert.ok(results[0].score > 0);
  assert.match(results[0].snippet, /concurrency/i);

  assert.equal(search('thread pool starvation', { index, limit: 1 })[0].section, 'Await and deadlocks');
  assert.deepEqual(search('kubernetes', { index }), []);
  assert.throws(() => search(42, { index }), /query must be a string/);
});

test('mcp: server advertises the package.json version', () => {
  const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
  assert.equal(SERVER_INFO.version, pkg.version, 'MCP serverInfo.version must track package.json');
  assert.equal(SERVER_INFO.name, 'dotnet-super-skills');
});

test('mcp: server speaks JSON-RPC over stdio', async () => {
  const root = sandbox();
  const index = join(root, '.cache/search-index.json');
  buildIndex({ root, out: index });
  const server = RpcServer({ index });
  try {
    server.send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } } });
    const init = await server.next();
    assert.equal(init.id, 1);
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.deepEqual(init.result.capabilities, { tools: {} });
    assert.equal(init.result.serverInfo.name, 'dotnet-super-skills');

    server.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    server.send({ jsonrpc: '2.0', id: 2, method: 'ping' });
    assert.deepEqual((await server.next()).result, {});

    server.send({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    const list = await server.next();
    assert.equal(list.result.tools.length, 1);
    assert.equal(list.result.tools[0].name, 'search_dotnet_docs');
    assert.deepEqual(list.result.tools[0].inputSchema.required, ['query']);

    server.send({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'search_dotnet_docs', arguments: { query: 'migrations production', limit: 2 } } });
    const call = await server.next();
    const results = JSON.parse(call.result.content[0].text);
    assert.equal(results.length, 1);
    assert.equal(results[0].path, 'skills/dotnet-efcore/references/migrations.md');
    assert.equal(results[0].section, 'Applying migrations');
    assert.ok(results.every((r) => r.score > 0 && typeof r.snippet === 'string'));

    server.send({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'search_dotnet_docs', arguments: { limit: 1 } } });
    const invalid = await server.next();
    assert.equal(invalid.error.code, -32602);

    server.send({ jsonrpc: '2.0', id: 6, method: 'nope/nope' });
    assert.equal((await server.next()).error.code, -32601);
  } finally {
    await server.close();
  }
});

test('mcp: server module handles messages without a transport', async () => {
  const initialized = await handleMessage({ jsonrpc: '2.0', id: 'x', method: 'initialize', params: { protocolVersion: '2024-11-05' } });
  assert.equal(initialized.result.protocolVersion, '2024-11-05');
  assert.equal(await handleMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const bad = await handleMessage({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'other', arguments: {} } });
  assert.equal(bad.error.code, -32602);
  const invalid = await handleMessage({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: 7 } });
  assert.equal(invalid.error.code, -32602);
});

test('mcp: repo index build writes a stable artifact under .cache', () => {
  const out = join(tempDir('mcp-index-'), 'search-index.json');
  const index = buildIndex({ root: REPO_ROOT, out });
  assert.ok(index.totals.documents > 0);
  assert.ok(index.totals.sections > 0);
  const again = buildIndex({ root: REPO_ROOT });
  assert.equal(readFileSync(out, 'utf8'), `${JSON.stringify(again, null, 2)}\n`);
  const top = search('EF Core migrations', { index, limit: 1 })[0];
  assert.match(top.path, /^skills\//);
});

test('mcp: Spanish mirrors are not indexed', () => {
  const root = sandbox();
  write(root, 'skills/dotnet-efcore/SKILL.es.md', '# Espejo\n\n## Seccion\n\ncontenido espanol unico\n');
  const index = buildIndex({ root });
  assert.ok(index.sections.every((section) => !section.path.endsWith('.es.md')));
  assert.ok(!JSON.stringify(index.sections).includes('contenido espanol unico'));
});
