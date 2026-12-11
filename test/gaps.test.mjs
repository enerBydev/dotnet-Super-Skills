import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as gaps from '../tools/commands/gaps.mjs';
import { GAPS_TEMPLATE, addGap, closeGap, parseGaps } from '../tools/lib/gaps.mjs';
import { ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

const NOW = '2026-12-10T09:00:00.000Z';

function sandboxCtx(args) {
  const root = tempDir('gaps-');
  return { root, context: ctx(root, args), now: NOW };
}

test('gaps add: creates gaps.md with header and an open entry', async () => {
  const { root, context } = sandboxCtx({ _: ['add', 'Missing', 'trimming', 'notes'], skill: 'dotnet-maui' });
  context.now = NOW;
  assert.equal(await exitCodeOf(() => gaps.run(context)), 0);
  const text = readFileSync(join(root, 'gaps.md'), 'utf8');
  assert.match(text, /^# Knowledge gaps/);
  assert.match(text, /## Open\n\n- \[ \] \(2026-12-10\) \[dotnet-maui\] Missing trimming notes\n\n## Closed/);
});

test('gaps add: appends in order and appends to an existing file', async () => {
  const { root, context } = sandboxCtx({ _: ['add', 'first'] });
  context.now = NOW;
  await gaps.run(context);
  await gaps.run(ctx(root, { _: ['add', 'second'], skill: 'dotnet-core' }));
  const parsed = parseGaps(readFileSync(join(root, 'gaps.md'), 'utf8'));
  assert.deepEqual(parsed.open.map((entry) => entry.message), ['first', 'second']);
  assert.equal(parsed.open[1].skill, 'dotnet-core');
  assert.equal(parsed.closed.length, 0);
});

test('gaps add: an empty message fails without touching the file', async () => {
  const { root, context } = sandboxCtx({ _: ['add', '   '] });
  write(root, 'gaps.md', GAPS_TEMPLATE);
  await assert.rejects(() => gaps.run(context), /gap message is empty/);
  assert.equal(readFileSync(join(root, 'gaps.md'), 'utf8'), GAPS_TEMPLATE);
});

test('gaps close: moves the nth open entry to Closed preserving its text', async () => {
  const { root, context } = sandboxCtx({ _: ['add', 'keep me'] });
  context.now = NOW;
  await gaps.run(context);
  const second = ctx(root, { _: ['add', 'close me'], skill: 'dotnet-efcore' });
  second.now = NOW; // fixed clock: the expectation below assumes both entries share a date
  await gaps.run(second);
  await gaps.run(ctx(root, { _: ['close', '2'] }));
  const parsed = parseGaps(readFileSync(join(root, 'gaps.md'), 'utf8'));
  assert.deepEqual(parsed.open.map((entry) => entry.message), ['keep me']);
  assert.equal(parsed.closed.length, 1);
  assert.equal(parsed.closed[0].checked, true);
  assert.equal(parsed.closed[0].skill, 'dotnet-efcore');
  assert.match(parsed.closed[0].raw, /^- \[x\] \(2026-12-10\) \[dotnet-efcore\] close me$/);
});

test('gaps close: out-of-range and non-numeric indices fail', async () => {
  const { context } = sandboxCtx({ _: ['add', 'only one'] });
  context.now = NOW;
  await gaps.run(context);
  await assert.rejects(() => gaps.run(ctx(context.root, { _: ['close', '2'] })), /no open gap #2 \(open entries: 1\)/);
  await assert.rejects(() => gaps.run(ctx(context.root, { _: ['close', 'x'] })), /no open gap #x/);
});

test('gaps list: prints counts and open entries only', async () => {
  const { root, context } = sandboxCtx({ _: ['add', 'open item'] });
  context.now = NOW;
  await gaps.run(context);
  await gaps.run(ctx(root, { _: ['add', 'closed item'] }));
  await gaps.run(ctx(root, { _: ['close', '2'] }));
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    await gaps.run(ctx(root, { _: ['list'] }));
  } finally {
    console.log = original;
  }
  assert.equal(lines[0], 'gaps.md: 1 open, 1 closed');
  assert.match(lines[1], /1\. \(2026-12-10\) open item/);
  assert.equal(lines.length, 2);
});

test('gaps list: missing file reports zero', async () => {
  const { context } = sandboxCtx({ _: ['list'] });
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    await gaps.run(context);
  } finally {
    console.log = original;
  }
  assert.equal(lines[0], 'gaps.md: 0 open, 0 closed');
});

test('gaps: unknown subcommand fails with usage', async () => {
  const { context } = sandboxCtx({ _: ['explode'] });
  await assert.rejects(() => gaps.run(context), /unknown gaps subcommand: explode/);
});

test('gaps lib: preserves prose outside the entries', () => {
  const text = '# Gaps\n\nIntro prose.\n\n## Open\n\n- [ ] (2026-01-02) [dotnet-core] a\n\n## Closed\n\n- [x] (2026-01-01) b\n';
  const next = addGap(text, { message: 'c', date: '2026-01-03' });
  assert.match(next, /Intro prose\./);
  const closed = closeGap(next, 1);
  assert.match(closed, /## Closed\n\n- \[x\] \(2026-01-01\) b\n- \[x\] \(2026-01-02\) \[dotnet-core\] a/);
  assert.match(closed, /## Open\n\n- \[ \] \(2026-01-03\) c/);
});

test('gaps lib: missing sections are created on demand', () => {
  const next = addGap('## Open\n', { message: 'x', date: '2026-01-01' });
  const parsed = parseGaps(next);
  assert.equal(parsed.open.length, 1);
  assert.ok(next.includes('## Closed'));
  assert.equal(GAPS_TEMPLATE.includes('## Closed'), true);
});
