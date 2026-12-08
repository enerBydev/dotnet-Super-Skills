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
