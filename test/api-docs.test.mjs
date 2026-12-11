import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { REPO_ROOT } from './helpers.mjs';

const API_DOC = join(REPO_ROOT, 'docs', 'public', 'API.md');

/** Command names registered in the COMMANDS object of tools/cli.mjs. */
function registeredCommands() {
  const cli = readFileSync(join(REPO_ROOT, 'tools', 'cli.mjs'), 'utf8');
  const block = /const COMMANDS = \{([\s\S]*?)\};/.exec(cli)?.[1] ?? '';
  return [...block.matchAll(/^\s*'?([a-z][a-z-]*)'?\s*:/gm)].map((match) => match[1]);
}

/** Every .mjs file under a directory (relative to REPO_ROOT). */
function mjsFiles(rel) {
  const out = [];
  const walk = (current) => {
    for (const entry of readdirSync(join(REPO_ROOT, current), { withFileTypes: true })) {
      const path = `${current}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && entry.name.endsWith('.mjs')) out.push(path);
    }
  };
  walk(rel);
  return out.sort();
}

/** DOTNET_SKILLS_* env vars actually read from tools/. */
function envVars() {
  const found = new Set();
  for (const file of mjsFiles('tools')) {
    const text = readFileSync(join(REPO_ROOT, file), 'utf8');
    for (const match of text.matchAll(/DOTNET_SKILLS_[A-Z0-9_]+/g)) found.add(match[0]);
  }
  return [...found].sort();
}

test('API.md documents every command registered in tools/cli.mjs', () => {
  const doc = readFileSync(API_DOC, 'utf8');
  const commands = registeredCommands();
  assert.ok(commands.length > 0, 'could not parse COMMANDS from tools/cli.mjs');
  const missing = commands.filter((command) => !doc.includes(`\`${command}\``));
  assert.deepEqual(missing, [], `commands missing from docs/public/API.md: ${missing.join(', ')}`);
});

test('API.md documents every DOTNET_SKILLS_* env var read from tools/', () => {
  const doc = readFileSync(API_DOC, 'utf8');
  const vars = envVars();
  assert.ok(vars.length > 0, 'could not find any DOTNET_SKILLS_* env var under tools/');
  const missing = vars.filter((name) => !doc.includes(name));
  assert.deepEqual(missing, [], `env vars missing from docs/public/API.md: ${missing.join(', ')}`);
});
