import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as gaps from '../tools/commands/gaps.mjs';
import { GAPS_TEMPLATE, addGap, closeGap, parseGaps } from '../tools/lib/gaps.mjs';
import { ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

const NOW = '2026-12-10T09:00:00.000Z';

/** `ctx` plus the injected clock the gaps command reads. */
function withNow(context, now = NOW) {
  context.now = now;
  return context;
}

function sandboxCtx(args) {
  const root = tempDir('gaps-');
  return { root, context: withNow(ctx(root, args)) };
}

test('gaps add: creates gaps.md with header and an open entry', async () => {
  const { root, context } = sandboxCtx({ _: ['add', 'Missing', 'trimming', 'notes'], skill: 'dotnet-maui' });
  assert.equal(await exitCodeOf(() => gaps.run(context)), 0);
  const text = readFileSync(join(root, 'gaps.md'), 'utf8');
  assert.match(text, /^# Knowledge gaps/);
  assert.match(text, /## Open\n\n- \[ \] \(2026-12-10\) \[dotnet-maui\] Missing trimming notes\n\n## Closed/);
});

test('gaps add: appends in order and appends to an existing file', async () => {
  const { root, context } = sandboxCtx({ _: ['add', 'first'] });
  await gaps.run(context);
  await gaps.run(withNow(ctx(root, { _: ['add', 'second'], skill: 'dotnet-core' })));
  const parsed = parseGaps(readFileSync(join(root, 'gaps.md'), 'utf8'));
  assert.deepEqual(parsed.open.map((entry) => entry.message), ['first', 'second']);
  assert.equal(parsed.open[1].skill, 'dotnet-core');
  assert.equal(parsed.closed.length, 0);
});

test('gaps add: an --date flag overrides the clock', async () => {
  const { root, context } = sandboxCtx({ _: ['add', 'pinned'], date: '2026-01-02' });
  await gaps.run(context);
  const parsed = parseGaps(readFileSync(join(root, 'gaps.md'), 'utf8'));
  assert.equal(parsed.open[0].date, '2026-01-02');
});

test('gaps add: an empty message fails without touching the file', async () => {
  const { root, context } = sandboxCtx({ _: ['add', '   '] });
  write(root, 'gaps.md', GAPS_TEMPLATE);
  await assert.rejects(() => gaps.run(context), /gap message is empty/);
  assert.equal(readFileSync(join(root, 'gaps.md'), 'utf8'), GAPS_TEMPLATE);
});

test('gaps close: moves the nth open entry to Closed preserving its text', async () => {
  const { root, context } = sandboxCtx({ _: ['add', 'keep me'] });
  await gaps.run(context);
  await gaps.run(withNow(ctx(root, { _: ['add', 'close me'], skill: 'dotnet-efcore' })));
  await gaps.run(withNow(ctx(root, { _: ['close', '2'] })));
  const parsed = parseGaps(readFileSync(join(root, 'gaps.md'), 'utf8'));
  assert.deepEqual(parsed.open.map((entry) => entry.message), ['keep me']);
  assert.equal(parsed.closed.length, 1);
  assert.equal(parsed.closed[0].checked, true);
  assert.equal(parsed.closed[0].skill, 'dotnet-efcore');
  assert.match(parsed.closed[0].raw, /^- \[x\] \(2026-12-10\) \[dotnet-efcore\] close me$/);
});

test('gaps close: out-of-range and non-numeric indices fail', async () => {
  const { context } = sandboxCtx({ _: ['add', 'only one'] });
  await gaps.run(context);
  await assert.rejects(() => gaps.run(withNow(ctx(context.root, { _: ['close', '2'] }))), /no open gap #2 \(open entries: 1\)/);
  await assert.rejects(() => gaps.run(withNow(ctx(context.root, { _: ['close', 'x'] }))), /no open gap #x/);
});

test('gaps list: prints counts and open entries only', async () => {
  const { root, context } = sandboxCtx({ _: ['add', 'open item'] });
  await gaps.run(context);
  await gaps.run(withNow(ctx(root, { _: ['add', 'closed item'] })));
  await gaps.run(withNow(ctx(root, { _: ['close', '2'] })));
  const lines = [];
  const original = console.log;
  console.log = (line) => lines.push(String(line));
  try {
    await gaps.run(withNow(ctx(root, { _: ['list'] })));
  } finally {
    console.log = original;
  }
  assert.equal(lines[0], 'gaps.md: 1 open, 1 closed');
  assert.match(lines[1], /1\. \(2026-12-10\) open item/);
  assert.equal(lines.length, 2);
});

test('gaps: the stamped date is the UTC date at the day boundary', async () => {
  // 02:00 UTC on Dec 11 is still Dec 10 in America/Chicago: the stamp must be UTC.
  const boundary = '2026-12-11T02:00:00.000Z';
  const instant = new Date(boundary);
  const local = `${instant.getFullYear()}-${String(instant.getMonth() + 1).padStart(2, '0')}-${String(instant.getDate()).padStart(2, '0')}`;
  assert.equal(gaps.today(instant), '2026-12-11');
  if (local !== '2026-12-11') assert.notEqual(gaps.today(instant), local);
  const { root, context } = sandboxCtx({ _: ['add', 'boundary entry'] });
  context.now = boundary;
  await gaps.run(context);
  const parsed = parseGaps(readFileSync(join(root, 'gaps.md'), 'utf8'));
  assert.equal(parsed.open[0].date, '2026-12-11');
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

test('gaps add: rejects impossible calendar dates', () => {
  assert.throws(() => addGap(GAPS_TEMPLATE, { message: 'x', date: '2026-13-40' }), /invalid gap date/);
});
