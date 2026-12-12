import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { splitFrontmatter, stringifyFrontmatter } from '../tools/lib/frontmatter.mjs';
import { classifyLink, estimateTokens, extractLinks, resolveIncludes, slugify, splitSections } from '../tools/lib/markdown.mjs';
import { tempDir } from './helpers.mjs';

test('frontmatter: split and roundtrip', () => {
  const doc = `---\nname: demo\nmetadata:\n  versions:\n    - "8.0"\n    - "10.0"\n---\n\n# Body\n`;
  const { data, body } = splitFrontmatter(doc);
  assert.equal(data.name, 'demo');
  assert.deepEqual(data.metadata.versions, ['8.0', '10.0']);
  assert.match(body, /^# Body/);
  const round = splitFrontmatter(stringifyFrontmatter(data, body));
  assert.deepEqual(round.data, data);
  assert.match(round.body, /^# Body/);
});

test('markdown: includes resolve recursively and detect cycles', () => {
  // Keys must match what path.resolve returns on this platform (on Windows
  // '/docs/a.md' resolves to 'C:\\docs\\a.md'), so build them from a real dir.
  const base = tempDir('markdown-includes-');
  const files = {
    [join(base, 'docs', 'a.md')]: 'A\n[!INCLUDE [b](includes/b.md)]',
    [join(base, 'docs', 'includes', 'b.md')]: 'B\n[!INCLUDE [c](c.md)]',
    [join(base, 'docs', 'includes', 'c.md')]: 'C',
    [join(base, 'docs', 'x.md')]: '[!INCLUDE [y](y.md)]',
    [join(base, 'docs', 'y.md')]: '[!INCLUDE [x](x.md)]',
  };
  const readFile = (path) => files[path];
  const baseDir = join(base, 'docs');
  assert.equal(resolveIncludes('[!INCLUDE [a](a.md)]', { baseDir, readFile }), 'A\nB\nC');
  assert.throws(() => resolveIncludes('[!INCLUDE [x](x.md)]', { baseDir, readFile }), /circular/);
});

test('markdown: sections ignore headings inside code fences', () => {
  const body = '# Top\nintro\n## One\n```md\n## not a heading\n```\n## Two\nend';
  const sections = splitSections(body);
  assert.deepEqual(sections.map((section) => section.heading), ['Top', 'One', 'Two']);
});

test('markdown: links, classification and helpers', () => {
  const body = '[a](./local.md) [b](https://example.com) [c](#anchor)\n```\n[ignored](x.md)\n```\n<https://auto.example>';
  assert.deepEqual(extractLinks(body), ['./local.md', 'https://example.com', '#anchor', 'https://auto.example']);
  assert.equal(classifyLink('./local.md'), 'local');
  assert.equal(classifyLink('https://example.com'), 'remote');
  assert.equal(classifyLink('#x'), 'anchor');
  assert.equal(slugify('Hola, Mundo!'), 'hola-mundo');
  assert.equal(estimateTokens('abcd'), 1);
});
