#!/usr/bin/env node
// npm launcher for the .NET Super Skills.
//
// install/upgrade delegate to install.sh through bash: the bash script stays
// the single owner of the install logic. uninstall/list work on the same
// harness directories install.sh writes to, so keep targets() in sync with it.
//
// It lives in scripts/ and not in bin/: Claude's plugin directory refuses a
// plugin with files in bin/ (claude.ai would not accept it). npm "bin" may
// point anywhere, so scripts/ works for the npm package too.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const INSTALL_SH = join(ROOT, 'install.sh');
const SKILLS_DIR = join(ROOT, 'skills');
const HARNESSES = ['opencode', 'claude', 'codex', 'cursor'];
const AGENTS_BEGIN = '<!-- dotnet-super-skills:begin -->';
const AGENTS_END = '<!-- dotnet-super-skills:end -->';
// Ownership record kept inside each shared target: uninstall only removes what
// this tool installed, never a same-named skill the user already had.
const MARKER = '.dotnet-super-skills.json';

const USAGE = `dotnet-super-skills: install .NET knowledge skills into AI agent harnesses

Usage: dotnet-super-skills <command> [options]

Commands:
  install     Install the skills (delegates to install.sh)
  upgrade     Reinstall and overwrite existing copies (install.sh --force)
  uninstall   Remove the copies this package installed
  list        Show which harness directories hold installed skills
  help        Show this help

Options:
  --harness opencode|claude|codex|cursor|all   Harness to target (default: all)
  --project DIR                               Project directory (default: cwd)
  --global                                    Use the user config directories
  --force                                     Overwrite existing copies (install/upgrade)
  -h, --help                                  Show this help

codex and cursor have no global target: install.sh always writes them into
the project, even with --global.

Examples:
  npx dotnet-super-skills install --harness claude --global
  npx dotnet-super-skills upgrade --harness all --project .
  npx dotnet-super-skills list --project .
  npx dotnet-super-skills uninstall --harness cursor --project .
`;

const BASH_REQUIRED = `error: bash was not found on PATH, so the skills cannot be installed.

install.sh is a bash script. Run this command from a shell that provides bash:
  - Windows: WSL (https://learn.microsoft.com/windows/wsl/install) or Git Bash
    (https://gitforwindows.org/)
  - macOS/Linux: bash ships with the system; make sure it is on PATH

Nothing was installed.`;

function fail(message, code) {
  process.stderr.write(`${String(message).trimEnd()}\n`);
  process.exit(code);
}

function bashAvailable() {
  return spawnSync('bash', ['--version'], { stdio: 'ignore' }).status === 0;
}

/** install/upgrade: forward to install.sh, which owns the option parsing. */
function delegate(args, force) {
  if (!existsSync(INSTALL_SH)) fail(`error: install.sh not found at ${INSTALL_SH}: the package is incomplete, reinstall it.`, 1);
  if (!bashAvailable()) fail(BASH_REQUIRED, 1);
  const child = spawnSync('bash', [INSTALL_SH, ...(force ? ['--force'] : []), ...args], { stdio: 'inherit' });
  if (child.error) fail(`error: could not run bash: ${child.error.message}`, 1);
  return child.status ?? 1;
}

function parseOptions(argv, { install = false } = {}) {
  const options = { harness: 'all', project: process.cwd(), global: false, force: false, help: false };
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    const value = () => {
      const next = argv[++index];
      if (next === undefined) throw new Error(`missing value for ${arg}`);
      return next;
    };
    if (arg === '--harness') options.harness = value();
    else if (arg === '--project') options.project = value();
    else if (arg === '--global') options.global = true;
    else if (arg === '--force' && install) options.force = true;
    else if (arg === '-h' || arg === '--help') options.help = true;
    else throw new Error(`unknown option: ${arg}`);
  }
  if (options.harness !== 'all' && !HARNESSES.includes(options.harness)) throw new Error(`unknown harness: ${options.harness}`);
  options.project = resolve(options.project);
  return options;
}

/**
 * Directories install.sh writes to. opencode/claude share a skills directory
 * with other tools, so uninstall only removes what the ownership marker in
 * there says this package installed; codex/cursor targets are wholly ours.
 * codex/cursor are always project-scoped, even with --global.
 */
function targets({ harness, project, global }) {
  const home = homedir();
  const config = process.env.XDG_CONFIG_HOME || join(home, '.config');
  const dirs = [];
  const add = (name, kind, dir, projectOnly = false) => {
    if (harness === 'all' || harness === name) dirs.push({ harness: name, kind, dir, projectOnly });
  };
  add('opencode', 'skills', global ? join(config, 'opencode', 'skills') : join(project, '.opencode', 'skills'));
  add('claude', 'skills', global ? join(home, '.claude', 'skills') : join(project, '.claude', 'skills'));
  add('codex', 'dedicated', join(project, '.codex', 'dotnet-super-skills'), true);
  add('cursor', 'rules', join(project, '.cursor', 'rules'), true);
  add('cursor', 'dedicated', join(project, '.cursor', 'dotnet-skills'), true);
  return dirs;
}

/** Harnesses selected by --global that have no global target. */
function projectOnlyHarnesses(options) {
  if (!options.global) return [];
  return [...new Set(targets(options).filter((target) => target.projectOnly).map((target) => target.harness))];
}

function noteProjectOnly(options) {
  for (const harness of projectOnlyHarnesses(options)) {
    process.stderr.write(`note: ${harness} has no global target; install.sh always installs it into the project (${options.project}).\n`);
  }
}

function packageSkills() {
  if (!existsSync(SKILLS_DIR)) return [];
  return readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** Entries in a shared target that a full install would write. */
function candidates(kind) {
  return packageSkills().map((skill) => (kind === 'rules' ? `${skill}.mdc` : skill));
}

function readOwned(dir) {
  try {
    const data = JSON.parse(readFileSync(join(dir, MARKER), 'utf8'));
    return Array.isArray(data.entries) ? data.entries : [];
  } catch {
    return [];
  }
}

function writeOwned(dir, entries) {
  if (entries.length === 0) {
    rmSync(join(dir, MARKER), { force: true });
    return;
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, MARKER), `${JSON.stringify({ package: 'dotnet-super-skills', version: 1, entries: [...entries].sort() }, null, 2)}\n`);
}

/** What existed in each shared target before the install ran. */
function snapshot(options) {
  return targets(options).map((target) => ({
    ...target,
    before: new Set(existsSync(target.dir) ? candidates(target.kind).filter((entry) => existsSync(join(target.dir, entry))) : []),
  }));
}

/**
 * Record ownership after a successful install: an entry is ours when it
 * appeared with this install, or when a previous marker already claimed it.
 * A same-named skill that existed before is the user's and stays unclaimed.
 */
function recordOwnership(snapshots) {
  for (const { kind, dir, before } of snapshots) {
    if (kind === 'dedicated' || !existsSync(dir)) continue; // dedicated dirs are removed whole
    const previous = new Set(readOwned(dir));
    const owned = candidates(kind).filter((entry) => existsSync(join(dir, entry)) && (!before.has(entry) || previous.has(entry)));
    writeOwned(dir, owned);
  }
}

function countSkillFiles(dir) {
  let count = 0;
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === 'SKILL.md') count++;
    }
  };
  walk(dir);
  return count;
}

/**
 * Resolve a marker entry against its target root. The marker is data on disk
 * and can be edited: an absolute path or any `..` escape would let uninstall
 * delete files outside the target, so those entries are rejected.
 */
function containedEntry(dir, entry) {
  if (typeof entry !== 'string' || entry === '' || isAbsolute(entry)) return null;
  const root = resolve(dir);
  const path = resolve(root, entry);
  const rel = relative(root, path);
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return null;
  return path;
}

/** Valid marker entries, plus the invalid ones for the caller to report. */
function ownedEntries(dir) {
  const valid = [];
  const invalid = [];
  for (const entry of readOwned(dir)) {
    if (containedEntry(dir, entry)) valid.push(entry);
    else invalid.push(entry);
  }
  return { valid, invalid };
}

function summarize(kind, dir) {
  if (!existsSync(dir)) return 'not installed';
  if (kind === 'dedicated') return `${countSkillFiles(dir)} skills`;
  const { valid: owned } = ownedEntries(dir);
  const skills = candidates(kind);
  const present = skills.filter((entry) => existsSync(join(dir, entry))).length;
  const mine = skills.filter((entry) => owned.includes(entry)).length;
  return `${present}/${skills.length} skills (${mine} owned)`;
}

function list(options) {
  for (const { harness, kind, dir, projectOnly } of targets(options)) {
    if (options.global && projectOnly) continue; // reported once below
    process.stdout.write(`${harness.padEnd(9)} ${summarize(kind, dir).padEnd(28)} ${dir}\n`);
  }
  for (const harness of projectOnlyHarnesses(options)) {
    process.stdout.write(`${harness.padEnd(9)} ${'no global target'.padEnd(28)} only project installs exist (--project DIR)\n`);
  }
  if ((options.harness === 'all' || options.harness === 'codex') && !options.global) {
    const agents = join(options.project, 'AGENTS.md');
    const linked = existsSync(agents) && readFileSync(agents, 'utf8').includes(AGENTS_BEGIN);
    process.stdout.write(`${'agents'.padEnd(9)} ${(linked ? 'linked' : 'not linked').padEnd(28)} ${agents}\n`);
  }
}

function removeShared(dir, kind) {
  const { valid, invalid } = ownedEntries(dir);
  for (const entry of invalid) {
    process.stderr.write(`warn: ignoring unsafe entry in ${join(dir, MARKER)}: ${JSON.stringify(entry)}\n`);
  }
  if (valid.length === 0 && invalid.length === 0) return 0;
  let removed = 0;
  for (const entry of valid) {
    const path = containedEntry(dir, entry);
    if (!path || !existsSync(path)) continue;
    rmSync(path, { recursive: true, force: true });
    removed++;
  }
  rmSync(join(dir, MARKER), { force: true });
  if (existsSync(dir) && readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true });
  return removed;
}

function stripAgentsBlock(file) {
  if (!existsSync(file)) return false;
  const text = readFileSync(file, 'utf8');
  const start = text.indexOf(AGENTS_BEGIN);
  const end = text.indexOf(AGENTS_END);
  if (start < 0 || end < start) return false;
  const before = text.slice(0, start).replace(/\n+$/, '');
  const after = text.slice(end + AGENTS_END.length).replace(/^\n+/, '');
  const parts = [before, after].filter(Boolean);
  writeFileSync(file, parts.length ? `${parts.join('\n\n')}\n` : '');
  return true;
}

function uninstall(options) {
  let removed = 0;
  for (const { harness, kind, dir, projectOnly } of targets(options)) {
    if (options.global && projectOnly) continue; // reported once below
    if (!existsSync(dir)) {
      process.stdout.write(`skip     ${harness.padEnd(9)} ${dir} (not installed)\n`);
      continue;
    }
    const count = kind === 'dedicated' ? (rmSync(dir, { recursive: true, force: true }), 1) : removeShared(dir, kind);
    if (count === 0) {
      process.stdout.write(`skip     ${harness.padEnd(9)} ${dir} (no files from this package)\n`);
      continue;
    }
    removed += count;
    process.stdout.write(`removed  ${harness.padEnd(9)} ${dir} (${count} entr${count === 1 ? 'y' : 'ies'})\n`);
  }
  for (const harness of projectOnlyHarnesses(options)) {
    process.stdout.write(`skip     ${harness.padEnd(9)} no global target exists (only project installs)\n`);
  }
  if ((options.harness === 'all' || options.harness === 'codex') && !options.global && stripAgentsBlock(join(options.project, 'AGENTS.md'))) {
    process.stdout.write(`updated  agents    ${join(options.project, 'AGENTS.md')}\n`);
  }
  if (removed === 0) process.stdout.write('nothing to uninstall\n');
}

function main(argv) {
  const [command, ...rest] = argv;
  if (command === undefined || command === 'help' || command === '--help' || command === '-h') {
    process.stdout.write(USAGE);
    return;
  }
  if (command === 'install' || command === 'upgrade') {
    let options;
    try {
      options = parseOptions(rest, { install: true });
    } catch (error) {
      fail(`error: ${error.message}\n\nRun "dotnet-super-skills --help" for usage.`, 2);
    }
    if (options.help) {
      process.exit(delegate(rest, command === 'upgrade'));
    }
    noteProjectOnly(options);
    const snapshots = snapshot(options);
    const status = delegate(rest, command === 'upgrade');
    if (status === 0) recordOwnership(snapshots);
    process.exit(status);
    return;
  }
  if (command === 'list' || command === 'uninstall') {
    let options;
    try {
      options = parseOptions(rest);
    } catch (error) {
      fail(`error: ${error.message}\n\nRun "dotnet-super-skills --help" for usage.`, 2);
    }
    if (options.help) {
      process.stdout.write(USAGE);
      return;
    }
    if (command === 'list') list(options);
    else uninstall(options);
    return;
  }
  fail(`error: unknown command: ${command}\n\n${USAGE}`, 2);
}

main(process.argv.slice(2));
