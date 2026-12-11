import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { REPO_ROOT, tempDir } from './helpers.mjs';

// Generated or host-specific trees that must never leak into the sandbox.
const EXCLUDED = new Set(['.git', '.cache', 'reports', 'adapters', 'node_modules']);

/**
 * Copy the working tree to a temp dir so install.sh regenerates adapters/
 * inside the sandbox instead of the real checkout (e2e owns the real one).
 */
function sandboxRepo() {
  const sandbox = tempDir('install-repo-');
  cpSync(REPO_ROOT, sandbox, {
    recursive: true,
    filter(src) {
      const rel = relative(REPO_ROOT, src);
      if (rel === '' || rel === '.') return true;
      const [top, second] = rel.split(sep);
      if (EXCLUDED.has(top)) return false;
      if (top === 'docs' && second === 'internal') return false; // private submodule
      return true;
    },
  });
  return sandbox;
}

// bash is required by install.sh; Windows only has it when Git Bash/WSL is installed.
const HAS_BASH = spawnSync('bash', ['--version'], { encoding: 'utf8' }).status === 0;

test('install.sh: valid bash and installs the OpenCode adapter', { skip: HAS_BASH ? false : 'bash is not available on this platform (install.sh is a bash script)' }, () => {
  const sandbox = sandboxRepo();
  const script = join(sandbox, 'install.sh');
  const syntax = spawnSync('bash', ['-n', script], { encoding: 'utf8' });
  assert.equal(syntax.status, 0, syntax.stderr);

  const target = tempDir('install-');
  const install = spawnSync('bash', [script, '--harness', 'opencode', '--project', target, '--force'], {
    cwd: sandbox,
    encoding: 'utf8',
  });
  assert.equal(install.status, 0, install.stderr);
  // adapters/ was generated in the sandbox, and the adapter landed in the target.
  assert.ok(existsSync(join(sandbox, 'adapters/opencode/skills/dotnet/SKILL.md')));
  assert.ok(existsSync(join(target, '.opencode/skills/dotnet/SKILL.md')));
  assert.ok(existsSync(join(target, '.opencode/skills/dotnet-core/references/async-await.md')));
  assert.match(install.stdout, /installed:/);
});
