import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT, tempDir } from './helpers.mjs';

test('install.sh: valid bash and installs the OpenCode adapter', () => {
  const script = join(REPO_ROOT, 'install.sh');
  const syntax = spawnSync('bash', ['-n', script], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, syntax.stderr);

  const target = tempDir('install-');
  const install = spawnSync('bash', [script, '--harness', 'opencode', '--project', target, '--force'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  });
  assert.equal(install.status, 0, install.stderr);
  assert.ok(existsSync(join(target, '.opencode/skills/dotnet/SKILL.md')));
  assert.ok(existsSync(join(target, '.opencode/skills/dotnet-core/references/async-await.md')));
  assert.match(install.stdout, /installed:/);
});
