import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { splitFrontmatter } from './frontmatter.mjs';
import { estimateTokens } from './markdown.mjs';

/** Load every skill directory (sorted) with its references parsed. */
export function loadSkills(root) {
  const dir = join(root, 'skills');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .sort()
    .map((name) => loadSkill(root, name))
    .filter(Boolean);
}

export function loadSkill(root, name) {
  const dir = join(root, 'skills', name);
  const file = join(dir, 'SKILL.md');
  if (!existsSync(file)) return null;
  const raw = readFileSync(file, 'utf8');
  const { data, body } = splitFrontmatter(raw);
  const refsDir = join(dir, 'references');
  const references = existsSync(refsDir)
    ? readdirSync(refsDir)
        .filter((entry) => entry.endsWith('.md'))
        .sort()
        .map((entry) => {
          const path = join(refsDir, entry);
          const refRaw = readFileSync(path, 'utf8');
          const parsed = splitFrontmatter(refRaw);
          return { file: `skills/${name}/references/${entry}`, path, raw: refRaw, data: parsed.data, body: parsed.body };
        })
    : [];
  return { name, dir, file, path: file, raw, data, body, references };
}

/** Total estimated tokens of a skill (entry point + references). */
export function skillTokens(skill) {
  return estimateTokens(skill.raw) + skill.references.reduce((sum, ref) => sum + estimateTokens(ref.raw), 0);
}

/** Normalize metadata.tech (string or array) into a string array. */
export function techOf(skill) {
  return [].concat(skill.data.metadata?.tech ?? []).map(String);
}
