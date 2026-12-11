import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as adapters from '../tools/commands/adapters.mjs';
import { splitFrontmatter } from '../tools/lib/frontmatter.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir } from './helpers.mjs';

const SKILLS = ['dotnet', 'dotnet-core', 'dotnet-aspnetcore', 'dotnet-efcore', 'dotnet-testing'];

/** Run the adapter generator once into an isolated root with the real skills. */
async function generate() {
  const root = tempDir('adapters-');
  cpSync(join(REPO_ROOT, 'skills'), join(root, 'skills'), { recursive: true });
  assert.equal(await exitCodeOf(() => adapters.run(ctx(root))), 0);
  return root;
}

test('adapters: the twelve supported harnesses are declared', () => {
  assert.deepEqual(adapters.HARNESS_IDS, [
    'opencode',
    'claude',
    'codex',
    'cursor',
    'cline',
    'roo',
    'continue',
    'windsurf',
    'copilot',
    'gemini',
    'aider',
    'jetbrains',
  ]);
});

test('adapters: every harness tree is generated from canonical skills', async () => {
  const root = await generate();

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
  for (const name of SKILLS) {
    assert.ok(agents.includes(name), `AGENTS.md must mention ${name}`);
  }
});

test('adapters: every harness ships SKILL.md + references and its native rule file', async () => {
  const root = await generate();
  const base = join(root, 'adapters');

  // Each harness: full tree (SKILL.md + every reference) plus one compact rule.
  const trees = {
    opencode: 'skills',
    claude: 'skills',
    codex: 'dotnet-skills',
    cursor: 'dotnet-skills',
    cline: 'skills',
    roo: 'skills',
    continue: 'skills',
    windsurf: 'skills',
    copilot: 'skills',
    gemini: 'skills',
    aider: 'dotnet-skills',
    jetbrains: 'skills',
  };
  const rules = {
    cursor: 'rules/dotnet-core.mdc',
    cline: 'rules/dotnet-core.md',
    roo: 'rules/dotnet-core.md',
    continue: 'rules/dotnet-core.md',
    windsurf: 'rules/dotnet-core.md',
    copilot: 'instructions/dotnet-core.instructions.md',
    jetbrains: 'rules/dotnet-core.md',
  };
  for (const [harness, dir] of Object.entries(trees)) {
    const tree = join(base, harness, dir, 'dotnet-core');
    assert.ok(existsSync(join(tree, 'SKILL.md')), `${harness}: SKILL.md`);
    assert.ok(existsSync(join(tree, 'references/async-await.md')), `${harness}: references`);
    const parsed = splitFrontmatter(readFileSync(join(tree, 'SKILL.md'), 'utf8'));
    assert.equal(parsed.data.name, 'dotnet-core', `${harness}: frontmatter name`);
    assert.ok(String(parsed.data.description).length > 20, `${harness}: description`);
  }
  for (const [harness, file] of Object.entries(rules)) {
    assert.ok(existsSync(join(base, harness, file)), `${harness}: ${file}`);
  }

  // Rule frontmatter is harness-native, not a copy of the skill frontmatter.
  const cursor = splitFrontmatter(readFileSync(join(base, 'cursor/rules/dotnet-core.mdc'), 'utf8'));
  assert.equal(cursor.data.alwaysApply, false);
  assert.ok(String(cursor.data.description).includes('async'));
  const continueRule = splitFrontmatter(readFileSync(join(base, 'continue/rules/dotnet-core.md'), 'utf8'));
  assert.equal(continueRule.data.name, 'dotnet-core');
  const windsurf = splitFrontmatter(readFileSync(join(base, 'windsurf/rules/dotnet-core.md'), 'utf8'));
  assert.equal(windsurf.data.trigger, 'model_decision');
  const copilot = splitFrontmatter(readFileSync(join(base, 'copilot/instructions/dotnet-core.instructions.md'), 'utf8'));
  assert.equal(copilot.data.applyTo, '**');
});

test('adapters: harness entry points mention every skill', async () => {
  const root = await generate();
  const docs = [
    'codex/AGENTS.md',
    'windsurf/AGENTS.md',
    'copilot/copilot-instructions.md',
    'gemini/GEMINI.md',
    'gemini/context/GEMINI.md',
    'aider/CONVENTIONS.md',
  ];
  for (const file of docs) {
    const content = readFileSync(join(root, 'adapters', file), 'utf8');
    for (const name of SKILLS) assert.ok(content.includes(name), `${file} must mention ${name}`);
  }
  // Aider loads the conventions and every skill read-only through its config.
  const config = readFileSync(join(root, 'adapters/aider/.aider.conf.yml'), 'utf8');
  assert.match(config, /read:/);
  assert.ok(config.includes('CONVENTIONS.md'));
  assert.ok(config.includes('dotnet-skills/dotnet-core/SKILL.md'));
});
