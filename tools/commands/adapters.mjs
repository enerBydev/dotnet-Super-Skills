import { closeSync, mkdirSync, openSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringifyFrontmatter } from '../lib/frontmatter.mjs';
import { repoPaths } from '../lib/repo.mjs';
import { loadSkills } from '../lib/skills.mjs';

/** Package root, derived from this file (tools/commands/adapters.mjs), not from cwd. */
export const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Harness layouts, verified against each vendor's official docs (see
 * docs/public/HARNESSES.md). Every harness gets:
 *   - `rules`: one compact rule file per skill (harness-native format)
 *   - `entries`: shared entry-point documents (AGENTS.md, GEMINI.md, ...)
 *   - `skills`: the full skill tree (SKILL.md + references)
 *
 * Paths inside rules/entries are RELATIVE TO THE FILE THAT CONTAINS THEM, so
 * a link resolves after install.sh places each tree at its documented path.
 * The mapping used by install.sh:
 *
 *   rules/<name>.<ext>   -> <root>/rules/...          (see each entry)
 *   skills/<name>/       -> <root>/<skills.dir>/
 */
export const HARNESSES = [
  {
    id: 'opencode',
    skills: { dir: 'skills', frontmatter: (skill) => ({ id: skill.name, name: skill.name, description: descriptionOf(skill) }) },
  },
  {
    id: 'claude',
    skills: { dir: 'skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
  },
  {
    id: 'codex',
    skills: { dir: 'dotnet-skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    // .codex/dotnet-super-skills/AGENTS.md next to dotnet-skills/
    entries: [{ file: 'AGENTS.md', title: 'Codex adapter', link: (skill) => `dotnet-skills/${skill.name}/SKILL.md` }],
  },
  {
    id: 'cursor',
    skills: { dir: 'dotnet-skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    // .cursor/rules/*.mdc next to .cursor/dotnet-skills/
    rules: {
      dir: 'rules',
      ext: '.mdc',
      skillPath: (skill) => `../dotnet-skills/${skill.name}/SKILL.md`,
      raw: (skill) => `---\ndescription: ${JSON.stringify(descriptionOf(skill))}\nglobs:\nalwaysApply: false\n---\n\n${ruleBody(skill, `../dotnet-skills/${skill.name}/SKILL.md`)}`,
    },
  },
  {
    // https://docs.cline.bot/customization/cline-rules + .../features/skills
    // .cline/rules/ (or .clinerules/) next to .cline/skills/
    id: 'cline',
    skills: { dir: 'skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    rules: { dir: 'rules', ext: '.md', frontmatter: null, skillPath: (skill) => `../skills/${skill.name}/SKILL.md` },
  },
  {
    // https://docs.roocode.com/features/custom-instructions + .../features/skills
    // .roo/rules/ next to .roo/skills/
    id: 'roo',
    skills: { dir: 'skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    rules: { dir: 'rules', ext: '.md', frontmatter: null, skillPath: (skill) => `../skills/${skill.name}/SKILL.md` },
  },
  {
    // https://docs.continue.dev/customize/deep-dives/rules
    // .continue/rules/ next to .continue/skills/
    id: 'continue',
    skills: { dir: 'skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    rules: { dir: 'rules', ext: '.md', frontmatter: (skill) => ({ name: skill.name }), skillPath: (skill) => `../skills/${skill.name}/SKILL.md` },
  },
  {
    // https://docs.windsurf.com/windsurf/cascade/memories (+ AGENTS.md)
    // .windsurf/rules/ next to .windsurf/dotnet-skills/
    id: 'windsurf',
    skills: { dir: 'skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    rules: { dir: 'rules', ext: '.md', frontmatter: () => ({ trigger: 'model_decision' }), skillPath: (skill) => `../dotnet-skills/${skill.name}/SKILL.md` },
    entries: [
      { file: 'AGENTS.md', title: 'Windsurf adapter', link: (skill) => `dotnet-skills/${skill.name}/SKILL.md` },
      // Global rules are a single always-on file capped at 6,000 characters,
      // so this one is compact and lives in memories/ next to dotnet-skills/.
      { file: 'global_rules.md', title: 'Windsurf global rules', compact: true, link: (skill) => `../dotnet-skills/${skill.name}/SKILL.md` },
    ],
  },
  {
    // https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions
    // + https://code.visualstudio.com/docs/agents/reference/agent-skills-reference
    // .github/instructions/ next to .github/skills/
    id: 'copilot',
    skills: { dir: 'skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    rules: {
      dir: 'instructions',
      ext: '.instructions.md',
      frontmatter: () => ({ applyTo: '**' }),
      skillPath: (skill) => `../skills/${skill.name}/SKILL.md`,
    },
    entries: [{ file: 'copilot-instructions.md', title: 'GitHub Copilot adapter', link: (skill) => `skills/${skill.name}/SKILL.md` }],
  },
  {
    // https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/gemini-md.md
    // Project: GEMINI.md at the repo root, tree in .gemini/. Global: ~/.gemini.
    id: 'gemini',
    skills: { dir: 'skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    entries: [
      { file: 'GEMINI.md', title: 'Gemini CLI adapter', link: (skill) => `.gemini/dotnet-skills/${skill.name}/SKILL.md` },
      { file: 'GEMINI.global.md', title: 'Gemini CLI global context', link: (skill) => `dotnet-skills/${skill.name}/SKILL.md` },
      { file: 'context/GEMINI.md', title: 'Gemini CLI subdirectory context', link: (skill) => `../dotnet-skills/${skill.name}/SKILL.md` },
    ],
  },
  {
    // https://aider.chat/docs/usage/conventions.html + .../config/aider_conf.html
    // .aider/CONVENTIONS.md + dotnet-skills/, read-only via .aider.conf.yml.
    id: 'aider',
    skills: { dir: 'dotnet-skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    entries: [{ file: 'CONVENTIONS.md', title: 'Aider conventions', link: (skill) => `dotnet-skills/${skill.name}/SKILL.md` }],
    config: {
      file: '.aider.conf.yml',
      body: (skills) =>
        `# Generated by dotnet-super-skills (install.sh). Do not edit by hand.\nread:\n  - .aider/CONVENTIONS.md\n${skills
          .map((skill) => `  - .aider/dotnet-skills/${skill.name}/SKILL.md`)
          .join('\n')}\n`,
    },
  },
  {
    // https://www.jetbrains.com/help/ai-assistant/configure-project-rules.html
    // .aiassistant/rules/ next to .aiassistant/dotnet-skills/
    id: 'jetbrains',
    skills: { dir: 'skills', frontmatter: (skill) => ({ name: skill.name, description: descriptionOf(skill) }) },
    rules: { dir: 'rules', ext: '.md', frontmatter: null, skillPath: (skill) => `../dotnet-skills/${skill.name}/SKILL.md` },
  },
];

export const HARNESS_IDS = HARNESSES.map((harness) => harness.id);

/** Character caps documented by harnesses (Windsurf global rules: 6,000). */
export const WINDSURF_GLOBAL_RULES_LIMIT = 6000;

function descriptionOf(skill) {
  return String(skill.data.description ?? '').trim();
}

function ruleBody(skill, skillPath) {
  return `# ${skill.name}\n\nRead \`${skillPath}\` before acting, and only the references the task needs.\n`;
}

/**
 * Refuse to run outside this package. Comparison is by real path so a symlinked
 * checkout still works, but any other repository (even one with package.json
 * and skills/) is rejected before anything is deleted.
 */
export function assertPackageRoot(root) {
  const actual = realpathSync(resolve(root));
  const expected = realpathSync(PACKAGE_ROOT);
  if (actual !== expected) {
    throw new Error(
      `adapters: refusing to run on ${actual}: it is not the dotnet-super-skills package (${expected}). ` +
        'Adapters are generated only inside the package checkout.',
    );
  }
}

// Synchronous sleep without timers (Atomics.wait on a throwaway buffer).
function sleepSync(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const LOCK_TIMEOUT_MS = 30000;
const LOCK_STALE_MS = 60000;

/**
 * Serialize the adapters swap between concurrent runs with a lock file.
 * rmSync + renameSync is not atomic: two runs interleaving them fail with
 * ENOTEMPTY or lose a tree. Under the lock each run swaps its own complete
 * tree, and a crashed run's lock is reclaimed after LOCK_STALE_MS.
 */
function withLock(lockFile, fn) {
  const started = Date.now();
  for (;;) {
    try {
      const fd = openSync(lockFile, 'wx');
      writeFileSync(fd, String(process.pid));
      closeSync(fd);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      try {
        if (Date.now() - statSync(lockFile).mtimeMs > LOCK_STALE_MS) {
          rmSync(lockFile, { force: true });
          continue;
        }
      } catch {
        continue; // the holder released it between stat and rm
      }
      if (Date.now() - started > LOCK_TIMEOUT_MS) throw new Error(`adapters: could not acquire ${lockFile} after ${LOCK_TIMEOUT_MS}ms`);
      sleepSync(50);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lockFile, { force: true });
  }
}

/**
 * Generate harness-specific trees under adapters/ from the canonical skills/.
 * Output is gitignored and regenerated on every run: adapters are output, never input.
 */
export async function run(ctx) {
  const { root, log, metrics } = ctx;
  // The generator deletes and replaces adapters/, so it must only ever run
  // against this package. ctx.root can come from cwd (findRepoRoot), and a
  // user project that merely has package.json + skills/ would resolve there:
  // refuse instead of destroying its adapters/ tree.
  assertPackageRoot(root);
  const paths = repoPaths(root);
  const skills = loadSkills(root);
  if (skills.length === 0) throw new Error('no skills found');
  // Generate into a private temp dir and swap at the end: a crash never leaves
  // a half-written adapters/ tree. The swap itself is serialized (see withLock).
  const out = join(paths.cache, `adapters-${process.pid}-${Date.now()}`);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });

  const router = skills.find((skill) => skill.name === 'dotnet');
  for (const harness of HARNESSES) {
    const base = join(out, harness.id);
    for (const skill of skills) {
      writeSkill(join(base, harness.skills.dir, skill.name), skill, harness.skills.frontmatter(skill));
      if (harness.rules) {
        const rule = harness.rules;
        const content = rule.raw
          ? rule.raw(skill)
          : rule.frontmatter
            ? stringifyFrontmatter(rule.frontmatter(skill), ruleBody(skill, rule.skillPath(skill)))
            : ruleBody(skill, rule.skillPath(skill));
        mkdirSync(join(base, rule.dir), { recursive: true });
        writeFileSync(join(base, rule.dir, `${skill.name}${rule.ext}`), content);
      }
      metrics.inc('skills_adapted', 1);
    }
    for (const entry of harness.entries ?? []) {
      const file = join(base, entry.file);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, entryDoc(harness.id, entry.title, skills, router, entry.link, entry.compact === true));
    }
    if (harness.config) writeFileSync(join(base, harness.config.file), harness.config.body(skills));
  }

  withLock(join(paths.cache, 'adapters.lock'), () => {
    rmSync(paths.adapters, { recursive: true, force: true });
    renameSync(out, paths.adapters);
  });

  metrics.gauge('harnesses', HARNESSES.length);
  metrics.gauge('skills', skills.length);
  log.info('adapters.summary', { msg: `${skills.length} skills x ${HARNESSES.length} harnesses` });
}

function writeSkill(dir, skill, frontmatter) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'SKILL.md'), stringifyFrontmatter(frontmatter, skill.body));
  if (skill.references.length === 0) return;
  mkdirSync(join(dir, 'references'), { recursive: true });
  for (const reference of skill.references) {
    writeFileSync(join(dir, 'references', basename(reference.file)), reference.raw);
  }
}

function truncate(text, max) {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 3).trimEnd()}...`;
}

function header(harnessId, title) {
  return [
    `# .NET Super Skills - ${title}`,
    '',
    `Generated by \`node tools/cli.mjs adapters\` for ${harnessId}. Do not edit by hand.`,
    '',
    'Portable .NET knowledge skills. Read only the skill that matches the task, then the',
    'references it points to. Never load every skill at once.',
  ];
}

/**
 * Shared entry-point document (AGENTS.md, GEMINI.md, copilot-instructions.md...).
 * `compact` keeps it short enough for harnesses with a hard character cap.
 */
function entryDoc(harnessId, title, skills, router, link, compact) {
  const rows = skills.map((skill) => {
    const firstSentence = String(skill.data.description ?? '').split(/(?<=\.)\s/)[0].trim();
    return `| \`${skill.name}\` | ${compact ? truncate(firstSentence, 110) : firstSentence} | \`${link(skill)}\` |`;
  });
  return [
    ...header(harnessId, title),
    '',
    compact
      ? 'Load the skill that matches the task (open its SKILL.md), then only the references it points to.'
      : router
        ? router.body.trim()
        : '',
    '',
    '## Available skills',
    '',
    '| Skill | Load when | Entry point |',
    '| --- | --- | --- |',
    ...rows,
    '',
  ].join('\n');
}

/** Byte size of a generated document (UTF-8), used to enforce harness caps. */
export function byteLength(text) {
  return Buffer.byteLength(text, 'utf8');
}
