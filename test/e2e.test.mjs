import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { REPO_ROOT } from './helpers.mjs';

function cli(...args) {
  return spawnSync(process.execPath, [join(REPO_ROOT, 'tools/cli.mjs'), ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
}

test('e2e: validate, eval and trace pass on the real repository', () => {
  for (const [command, args] of [
    ['validate', []],
    ['eval', []],
    ['trace', ['--verify']],
  ]) {
    const result = cli(command, ...args);
    assert.equal(result.status, 0, `${command} failed:\n${result.stderr}`);
  }
});
