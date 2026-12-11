import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import * as adapters from '../tools/commands/adapters.mjs';
import { splitFrontmatter } from '../tools/lib/frontmatter.mjs';
import { REPO_ROOT, ctx, tempDir } from './helpers.mjs';

const SKILLS = ['dotnet', 'dotnet-core', 'dotnet-aspnetcore', 'dotnet-efcore', 'dotnet-testing'];
const EXCLUDED = new Set(['.git', '.cache', 'reports', 'adapters', 'node_modules']);

/** Full checkout copy: the generator only runs inside the package it belongs to. */
function sandboxRepo() {
  const sandbox = tempDir('adapters-repo-');
  cpSync(REPO_ROOT, sandbox, {
    recursive: true,
    filter(src) {
      const rel = relative(REPO_ROOT, src);
      if (rel === '' || rel === '.') return true;
      const [top, second] = rel.split(sep);
      if (EXCLUDED.has(top)) return false;
      if (top === 'docs' && second === 'internal') return false;
      return true;
    },
  });
  return sandbox;
}

/** Run `cli.mjs adapters` inside a sandbox checkout. */
function generate(sandbox = sandboxRepo()) {
  const run = spawnSync(process.execPath, [join(sandbox, 'tools/cli.mjs'), 'adapters'], { cwd: sandbox, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  return sandbox;
}

function generateAsync(sandbox) {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [join(sandbox, 'tools/cli.mjs'), 'adapters'], { cwd: sandbox });
    let stderr = '';
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', fail);
    child.on('close', (code) => (code === 0 ? done() : fail(new Error(`adapters exited ${code}: ${stderr}`))));
  });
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

test('adapters: package root is derived from the module, not the cwd', () => {
  assert.doesNotThrow(() => adapters.assertPackageRoot(REPO_ROOT));
  const lookalike = tempDir('adapters-lookalike-');
  mkdirSync(join(lookalike, 'skills'), { recursive: true });
  writeFileSync(join(lookalike, 'package.json'), '{}\n');
  assert.throws(() => adapters.assertPackageRoot(lookalike), /not the dotnet-super-skills package/);
});

test('adapters: refuses a foreign root and never deletes its adapters tree', async () => {
  // The destructive repro: a cwd that merely looks like a repo.
  const lookalike = tempDir('adapters-victim-');
  mkdirSync(join(lookalike, 'skills/dotnet'), { recursive: true });
  writeFileSync(join(lookalike, 'package.json'), '{}\n');
  writeFileSync(join(lookalike, 'skills/dotnet/SKILL.md'), '---\nname: dotnet\ndescription: x\n---\n\n# dotnet\n');
  const precious = join(lookalike, 'adapters/precious-user-data/file.txt');
  mkdirSync(join(lookalike, 'adapters/precious-user-data'), { recursive: true });
  writeFileSync(precious, 'do not delete\n');

  // Same call the CLI makes: the generator rejects before any rmSync.
  await assert.rejects(() => adapters.run(ctx(lookalike)), /not the dotnet-super-skills package/);
  assert.ok(existsSync(precious), 'a foreign adapters/ tree must never be touched');
  assert.equal(readFileSync(precious, 'utf8'), 'do not delete\n');
});

test('adapters: concurrent runs are serialized and both succeed', async () => {
  const sandbox = sandboxRepo();
  await Promise.all([generateAsync(sandbox), generateAsync(sandbox)]);
  assert.ok(existsSync(join(sandbox, 'adapters/opencode/skills/dotnet/SKILL.md')));
});

test('adapters: every harness tree is generated from canonical skills', () => {
  const root = generate();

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

test('adapters: every harness ships SKILL.md + references and its native rule file', () => {
  const root = generate();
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

test('adapters: the Windsurf global rules file stays under the documented cap', () => {
  const root = generate();
  const file = join(root, 'adapters/windsurf/global_rules.md');
  const size = adapters.byteLength(readFileSync(file, 'utf8'));
  assert.ok(size <= adapters.WINDSURF_GLOBAL_RULES_LIMIT, `global_rules.md is ${size} bytes, over ${adapters.WINDSURF_GLOBAL_RULES_LIMIT}`);
});
