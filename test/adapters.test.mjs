import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as adapters from '../tools/commands/adapters.mjs';
import { splitFrontmatter } from '../tools/lib/frontmatter.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir } from './helpers.mjs';

test('adapters: every harness tree is generated from canonical skills', async () => {
  const root = tempDir('adapters-');
  cpSync(join(REPO_ROOT, 'skills'), join(root, 'skills'), { recursive: true });
  assert.equal(await exitCodeOf(() => adapters.run(ctx(root))), 0);

  assert.ok(existsSync(join(root, 'adapters/opencode/skills/dotnet-core/SKILL.md')));
  assert.ok(existsSync(join(root, 'adapters/claude/skills/dotnet-core/SKILL.md')));
  assert.ok(existsSync(join(root, 'adapters/codex/AGENTS.md')));
  assert.ok(existsSync(join(root, 'adapters/cursor/rules/dotnet-core.mdc')));

  const opencode = splitFrontmatter(readFileSync(join(root, 'adapters/opencode/skills/dotnet-core/SKILL.md'), 'utf8'));
  assert.equal(opencode.data.id, 'dotnet-core');
  assert.equal(opencode.data.name, 'dotnet-core');
  assert.ok(String(opencode.data.description).includes('async'));

  const claude = splitFrontmatter(readFileSync(join(root, 'adapters/claude/skills/dotnet-core/SKILL.md'), 'utf8'));
  assert.equal(claude.data.name, 'dotnet-core');
  assert.equal(claude.data.id, undefined);

  const agents = readFileSync(join(root, 'adapters/codex/AGENTS.md'), 'utf8');
  for (const name of ['dotnet', 'dotnet-core', 'dotnet-aspnetcore', 'dotnet-efcore', 'dotnet-testing']) {
    assert.ok(agents.includes(name), `AGENTS.md must mention ${name}`);
  }
});
