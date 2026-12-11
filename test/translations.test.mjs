import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { splitFrontmatter } from '../tools/lib/frontmatter.mjs';
import { loadSkills } from '../tools/lib/skills.mjs';
import { REPO_ROOT } from './helpers.mjs';

const skillsDir = join(REPO_ROOT, 'skills');
const skills = readdirSync(skillsDir, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const fenceCount = (text) => (String(text).match(/^```/gm) ?? []).length;

test('translations: every skill ships a SKILL.es.md (fails when one is missing)', () => {
  assert.ok(skills.length > 0, 'no skills found');
  const missing = skills.filter((name) => !existsSync(join(skillsDir, name, 'SKILL.es.md')));
  assert.deepEqual(missing, [], `missing SKILL.es.md for: ${missing.join(', ')}`);
});

test('translations: mirrors declare translation_of + language and mention their skill', () => {
  for (const name of skills) {
    const file = join(skillsDir, name, 'SKILL.es.md');
    const { data, body } = splitFrontmatter(readFileSync(file, 'utf8'));
    assert.equal(data.translation_of, 'SKILL.md', `${name}: translation_of`);
    assert.equal(data.language, 'es', `${name}: language`);
    assert.match(String(data.source_verified), /^\d{4}-\d{2}-\d{2}$/, `${name}: source_verified`);
    assert.ok(body.includes(name), `${name}: body must mention the skill name`);
    assert.match(body, /los agentes cargan `SKILL\.md`/, `${name}: missing the one-line mirror note`);
  }
});

test('translations: mirrors keep every fenced block of the canonical SKILL.md', () => {
  for (const name of skills) {
    const original = readFileSync(join(skillsDir, name, 'SKILL.md'), 'utf8');
    const mirror = readFileSync(join(skillsDir, name, 'SKILL.es.md'), 'utf8');
    assert.equal(fenceCount(mirror), fenceCount(original), `${name}: fence count differs from SKILL.md`);
  }
});

test('translations: no Spanish mirror is a harness entry point', () => {
  // Harnesses discover skills through SKILL.md only.
  const entries = loadSkills(REPO_ROOT);
  assert.equal(entries.length, skills.length);
  for (const skill of entries) {
    assert.ok(skill.path.endsWith('SKILL.md'), `${skill.name}: entry point must be SKILL.md`);
    assert.equal(skill.data.name, skill.name);
  }

  // A mirror without `name` can never be picked up by a harness.
  for (const name of skills) {
    const { data } = splitFrontmatter(readFileSync(join(skillsDir, name, 'SKILL.es.md'), 'utf8'));
    assert.equal(data.name, undefined, `${name}: SKILL.es.md must not declare a name`);
  }

  // Generated adapter trees copy SKILL.md + references, never the mirror.
  const adapters = join(REPO_ROOT, 'adapters');
  if (!existsSync(adapters)) return;
  const leaked = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, entry.name);
      if (entry.isDirectory()) walk(abs);
      else if (entry.name.endsWith('.es.md')) leaked.push(abs);
    }
  };
  walk(adapters);
  assert.deepEqual(leaked, [], 'adapters must not ship Spanish mirrors');
});
