import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs } from '../tools/lib/cli-args.mjs';

test('cli-args: parses flags, values, equals form and positionals', () => {
  assert.deepEqual(parseArgs(['--source', 'x', '--offline', '--max-files=20', 'pos']), {
    _: ['pos'],
    source: 'x',
    offline: true,
    'max-files': '20',
  });
  assert.deepEqual(parseArgs([]), { _: [] });
});

test('cli-args: -- terminates option parsing', () => {
  assert.deepEqual(parseArgs(['--offline', '--', '--source', 'x']), {
    _: ['--source', 'x'],
    offline: true,
  });
});

test('cli-args: positionals after -- keep leading dashes', () => {
  assert.deepEqual(parseArgs(['--', '--offline', '-1', '--key=value']), {
    _: ['--offline', '-1', '--key=value'],
  });
});

test('cli-args: negative numbers are values of the preceding option', () => {
  assert.deepEqual(parseArgs(['--min-accuracy', '-1']), { _: [], 'min-accuracy': '-1' });
  assert.deepEqual(parseArgs(['--threshold', '-0.5', 'pos']), { _: ['pos'], threshold: '-0.5' });
});

test('cli-args: equals form keeps empty and dashed values', () => {
  assert.deepEqual(parseArgs(['--key=']), { _: [], key: '' });
  assert.deepEqual(parseArgs(['--key=--value']), { _: [], key: '--value' });
  assert.deepEqual(parseArgs(['--key=a=b']), { _: [], key: 'a=b' });
});

test('cli-args: boolean flags do not consume the next flag', () => {
  assert.deepEqual(parseArgs(['--offline', '--json']), { _: [], offline: true, json: true });
  assert.deepEqual(parseArgs(['--offline']), { _: [], offline: true });
});

test('cli-args: option-like tokens are not swallowed as values', () => {
  assert.deepEqual(parseArgs(['--key', '--other', 'x']), { _: [], key: true, other: 'x' });
  assert.deepEqual(parseArgs(['--key', '-x']), { _: ['-x'], key: true });
});
