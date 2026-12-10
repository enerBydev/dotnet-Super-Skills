import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { REPO_ROOT } from './helpers.mjs';
import { decodeXmlEntities, displayName, memberKind, memberSlug, parseXmlDocs, renderMemberBody, renderXmlText } from '../tools/lib/xml-docs.mjs';

const FIXTURE = join(REPO_ROOT, 'test/fixtures/api-xml/Demo.xml');

test('xml-docs: entities decode named and numeric forms', () => {
  assert.equal(decodeXmlEntities('&lt;T&gt; &amp; &quot;x&quot; &#65;&#x42;'), '<T> & "x" AB');
});

test('xml-docs: member ids give kind, display name and slug', () => {
  assert.equal(memberKind('T:Demo.Widget'), 'type');
  assert.equal(memberKind('M:Demo.Widget.Run(System.String)'), 'method');
  assert.equal(memberKind('M:Demo.Widget.#ctor'), 'constructor');
  assert.equal(memberKind('P:Demo.Widget.Name'), 'property');
  assert.equal(memberKind('F:Demo.Widget.Count'), 'field');
  assert.equal(memberKind('E:Demo.Widget.Changed'), 'event');
  assert.equal(memberKind('N:Demo'), 'namespace');
  assert.equal(displayName('M:Demo.Widget.Run(System.String)'), 'Demo.Widget.Run(System.String)');
  assert.equal(memberSlug('T:Demo.Widget'), 't-demo-widget');
  assert.equal(memberSlug('M:Demo.Widget.Run(System.String,System.Int32)'), 'm-demo-widget-run-system-string-system-int32');
});

test('xml-docs: inline tags render to plain text', () => {
  assert.equal(renderXmlText('Use <see cref="T:Demo.Widget"/> and <paramref name="x"/>.'), 'Use Demo.Widget and `x`.');
  assert.equal(renderXmlText('Call <c>Run()</c> &amp; wait.'), 'Call `Run()` & wait.');
  assert.equal(renderXmlText('See <see href="https://example.com">the docs</see>.'), 'See [the docs](https://example.com).');
  assert.equal(renderXmlText('Literal &lt;T&gt; is kept.'), 'Literal <T> is kept.');
});

test('xml-docs: <code> becomes a fenced block and <para> a paragraph break', () => {
  assert.equal(renderXmlText('Intro<para>Second</para>'), 'Intro\n\nSecond');
  const code = renderXmlText('<code>\n  var x = 1;\n  x++;\n</code>');
  assert.match(code, /^```csharp\nvar x = 1;\nx\+\+;\n```$/);
});

test('xml-docs: the Demo.xml fixture parses every member with its sections', () => {
  const members = parseXmlDocs(readFileSync(FIXTURE, 'utf8'));
  assert.equal(members.length, 2);
  const [type, method] = members;
  assert.equal(type.name, 'T:Demo.Widget');
  assert.equal(type.kind, 'type');
  assert.equal(type.summary, 'A widget that does <useful> things & more.');
  assert.match(type.remarks, /Created with Demo\.Widget\.#ctor\./);

  assert.equal(method.name, 'M:Demo.Widget.Run(System.String,System.Int32)');
  assert.equal(method.kind, 'method');
  assert.match(method.summary, /`label`/);
  assert.deepEqual(method.params.map((param) => param.name), ['label', 'count']);
  assert.equal(method.params[0].description, 'The label shown by Demo.Widget.');
  assert.equal(method.params[1].description, 'How many `iterations` to run.');
  assert.equal(method.returns, 'True when the run finished.');
  assert.equal(method.remarks, 'The widget stays idle until it runs.');
  assert.match(method.example, /```csharp\nvar widget = new Widget\(\);\nwidget\.Run\("demo", 3\);\n```/);
  assert.deepEqual(method.seeAlso, ['Demo.Widget', 'https://learn.microsoft.com/dotnet/api/']);
});

test('xml-docs: member body is deterministic markdown', () => {
  const [type, method] = parseXmlDocs(readFileSync(FIXTURE, 'utf8'));
  const body = renderMemberBody(method);
  assert.match(body, /^# Demo\.Widget\.Run\(System\.String,System\.Int32\)/);
  assert.match(body, /## Summary/);
  assert.match(body, /## Parameters/);
  assert.match(body, /- `label`: The label/);
  assert.match(body, /## Returns/);
  assert.match(body, /## Remarks/);
  assert.match(body, /## Example/);
  assert.match(body, /## See also/);
  assert.equal(renderMemberBody(type), renderMemberBody(parseXmlDocs(readFileSync(FIXTURE, 'utf8'))[0]));
  assert.doesNotMatch(renderMemberBody(type), /## Parameters/);
});

test('xml-docs: empty or member-less XML yields no members', () => {
  assert.deepEqual(parseXmlDocs(''), []);
  assert.deepEqual(parseXmlDocs('<?xml version="1.0"?><doc><members></members></doc>'), []);
});
