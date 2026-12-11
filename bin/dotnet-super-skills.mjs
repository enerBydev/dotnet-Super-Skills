#!/usr/bin/env node
// npm launcher for the .NET Super Skills.
//
// install/upgrade delegate to install.sh through bash: the bash script stays
// the single owner of the install logic. uninstall/list work on the same
// harness directories install.sh writes to, so keep targets() in sync with it.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const INSTALL_SH = join(ROOT, 'install.sh');
const SKILLS_DIR = join(ROOT, 'skills');
const HARNESSES = ['opencode', 'claude', 'codex', 'cursor'];
const AGENTS_BEGIN = '<!-- dotnet-super-skills:begin -->';
const AGENTS_END = '<!-- dotnet-super-skills:end -->';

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
  process.exit(child.status ?? 1);
}

function parseOptions(argv) {
  const options = { harness: 'all', project: process.cwd(), global: false };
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
    else throw new Error(`unknown option: ${arg}`);
  }
  if (options.harness !== 'all' && !HARNESSES.includes(options.harness)) throw new Error(`unknown harness: ${options.harness}`);
  options.project = resolve(options.project);
  return options;
}

/**
 * Directories install.sh writes to. opencode/claude share a skills directory
 * with other tools, so uninstall only removes this package's skill folders
 * there; codex/cursor targets belong entirely to the installer.
 */
function targets({ harness, project, global }) {
  const home = homedir();
  const config = process.env.XDG_CONFIG_HOME || join(home, '.config');
  const dirs = [];
  const add = (name, kind, dir) => {
    if (harness === 'all' || harness === name) dirs.push({ harness: name, kind, dir });
  };
  add('opencode', 'shared', global ? join(config, 'opencode', 'skills') : join(project, '.opencode', 'skills'));
  add('claude', 'shared', global ? join(home, '.claude', 'skills') : join(project, '.claude', 'skills'));
  add('codex', 'dedicated', join(project, '.codex', 'dotnet-super-skills'));
  add('cursor', 'rules', join(project, '.cursor', 'rules'));
  add('cursor', 'dedicated', join(project, '.cursor', 'dotnet-skills'));
  return dirs;
}

function packageSkills() {
  if (!existsSync(SKILLS_DIR)) return [];
  return readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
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

function summarize(kind, dir) {
  if (!existsSync(dir)) return 'not installed';
  if (kind === 'dedicated') return `${countSkillFiles(dir)} skills`;
  const skills = packageSkills();
  const present = skills.filter((skill) => existsSync(join(dir, kind === 'rules' ? `${skill}.mdc` : skill))).length;
  return `${present}/${skills.length} skills`;
}

function list(options) {
  for (const { harness, kind, dir } of targets(options)) {
    process.stdout.write(`${harness.padEnd(9)} ${summarize(kind, dir).padEnd(14)} ${dir}\n`);
  }
  if (options.harness === 'all' || options.harness === 'codex') {
    const agents = join(options.project, 'AGENTS.md');
    const linked = existsSync(agents) && readFileSync(agents, 'utf8').includes(AGENTS_BEGIN);
    process.stdout.write(`${'agents'.padEnd(9)} ${(linked ? 'linked' : 'not linked').padEnd(14)} ${agents}\n`);
  }
}

/** Remove only this package's files; returns how many entries were removed. */
function removeTarget(kind, dir) {
  let removed = 0;
  if (kind === 'dedicated') {
    rmSync(dir, { recursive: true, force: true });
    return 1;
  }
  for (const skill of packageSkills()) {
    const target = join(dir, kind === 'rules' ? `${skill}.mdc` : skill);
    if (!existsSync(target)) continue;
    rmSync(target, { recursive: true, force: true });
    removed++;
  }
  if (removed > 0 && readdirSync(dir).length === 0) rmSync(dir, { recursive: true, force: true });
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
  for (const { harness, kind, dir } of targets(options)) {
    if (!existsSync(dir)) {
      process.stdout.write(`skip     ${harness.padEnd(9)} ${dir} (not installed)\n`);
      continue;
    }
    const count = removeTarget(kind, dir);
    if (count === 0) {
      process.stdout.write(`skip     ${harness.padEnd(9)} ${dir} (no files from this package)\n`);
      continue;
    }
    removed += count;
    process.stdout.write(`removed  ${harness.padEnd(9)} ${dir} (${count} entr${count === 1 ? 'y' : 'ies'})\n`);
  }
  if ((options.harness === 'all' || options.harness === 'codex') && stripAgentsBlock(join(options.project, 'AGENTS.md'))) {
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
    delegate(rest, command === 'upgrade');
    return;
  }
  if (command === 'list' || command === 'uninstall') {
    let options;
    try {
      options = parseOptions(rest);
    } catch (error) {
      fail(`error: ${error.message}\n\nRun "dotnet-super-skills --help" for usage.`, 2);
    }
    if (command === 'list') list(options);
    else uninstall(options);
    return;
  }
  fail(`error: unknown command: ${command}\n\n${USAGE}`, 2);
}

main(process.argv.slice(2));
