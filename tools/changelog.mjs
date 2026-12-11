#!/usr/bin/env node
// CHANGELOG draft from conventional commits. Standalone on purpose: it is a
// maintainer tool, not a cli.mjs command, and it never rewrites CHANGELOG.md
// unless --write is passed explicitly.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from './lib/cli-args.mjs';
import { defaultExec } from './lib/git-log.mjs';
import { findRepoRoot } from './lib/repo.mjs';

/** Conventional type -> Keep a Changelog group. Unlisted types are ignored. */
export const GROUPS = {
  feat: 'Added',
  fix: 'Fixed',
  perf: 'Performance',
  refactor: 'Changed',
  docs: 'Documentation',
  test: 'Testing',
  ci: 'Maintenance',
  build: 'Maintenance',
  chore: 'Maintenance',
};

/** Render order: breaking changes first, then the Keep a Changelog groups. */
export const GROUP_ORDER = ['Breaking', 'Added', 'Changed', 'Performance', 'Fixed', 'Documentation', 'Testing', 'Maintenance'];

export const START_MARKER = '<!-- changelog:start -->';
export const END_MARKER = '<!-- changelog:end -->';

const FIELD = '\u0000';
// %x00 is git's escape for NUL: the literal byte cannot be passed in argv.
const FORMAT = '%H%x00%s%x00%b%x00';

/** Parse `git log --pretty=%H%x00%s%x00%b%x00` (NUL-separated triples). */
export function parseCommits(raw) {
  const fields = String(raw).split(FIELD);
  const commits = [];
  for (let i = 0; i + 2 < fields.length; i += 3) {
    const hash = fields[i].trim();
    if (!hash) continue;
    commits.push({ hash, shortHash: hash.slice(0, 7), subject: fields[i + 1].trim(), body: fields[i + 2].trim() });
  }
  return commits;
}

/** BREAKING CHANGE (or BREAKING-CHANGE) footer text, or '' when absent. */
export function breakingNote(body) {
  const lines = String(body ?? '').split('\n');
  const start = lines.findIndex((line) => /^BREAKING[ -]CHANGE:/.test(line));
  if (start === -1) return '';
  const note = [lines[start].replace(/^BREAKING[ -]CHANGE:\s*/, '')];
  for (const line of lines.slice(start + 1)) {
    // Footers end at the next token line (`Token: value` or `Token #value`).
    if (/^[A-Za-z][A-Za-z-]*: /.test(line) || /^[A-Za-z][A-Za-z-]* #/.test(line)) break;
    note.push(line);
  }
  return note.join('\n').trim();
}

/** Parse `type(scope)!: description`; null when the subject is not conventional. */
export function parseConventional(commit) {
  const match = /^([A-Za-z]+)(?:\(([^()]+)\))?(!)?:\s*(.+)$/.exec(commit.subject ?? '');
  if (!match) return null;
  const [, type, scope, bang, description] = match;
  if (!Object.hasOwn(GROUPS, type)) return null;
  const note = breakingNote(commit.body);
  return { type, scope: scope ?? '', description: description.trim(), breaking: Boolean(bang) || Boolean(note), breakingNote: note };
}

/** Bucket commits by Keep a Changelog group; non-conventional ones are counted. */
export function groupCommits(commits) {
  const groups = Object.fromEntries(GROUP_ORDER.map((name) => [name, []]));
  const ignored = [];
  for (const commit of commits) {
    const parsed = parseConventional(commit);
    if (!parsed) {
      ignored.push(commit);
      continue;
    }
    groups[parsed.breaking ? 'Breaking' : GROUPS[parsed.type]].push({ ...commit, ...parsed });
  }
  return { groups, ignored };
}

function renderEntry(entry) {
  const prefix = entry.scope ? `**${entry.scope}:** ` : '';
  const lines = [`- ${prefix}${entry.description} (\`${entry.shortHash}\`)`];
  if (entry.breakingNote) {
    lines.push(...entry.breakingNote.split('\n').map((line, index) => `${index === 0 ? '  - BREAKING CHANGE: ' : '    '}${line}`));
  }
  return lines;
}

/** Markdown draft: grouped entries plus a footer with totals and ignored commits. */
export function renderChangelog(commits, { range = 'HEAD', heading = true } = {}) {
  const { groups, ignored } = groupCommits(commits);
  const lines = heading ? ['## [Unreleased]', ''] : [];
  const present = GROUP_ORDER.filter((name) => groups[name].length > 0);
  if (present.length === 0) {
    lines.push('_No conventional commits in range._', '');
  } else {
    for (const name of present) {
      lines.push(`### ${name}`, '');
      for (const entry of groups[name]) lines.push(...renderEntry(entry));
      lines.push('');
    }
  }
  lines.push('---', '');
  lines.push(`_${commits.length} commit(s) in \`${range}\`; ${ignored.length} ignored (merge or non-conventional)._`);
  return lines.join('\n') + '\n';
}

/** Last tag..HEAD, or the whole history when the repo has no tags yet. */
export function defaultRange({ cwd, exec = defaultExec }) {
  const tag = exec('git', ['describe', '--tags', '--abbrev=0'], { cwd });
  const name = tag.status === 0 ? tag.stdout.trim() : '';
  return name ? `${name}..HEAD` : 'HEAD';
}

/** Commits in `range` with hash, subject and body; an empty range is []. */
export function gitLogCommits({ cwd, range, exec = defaultExec }) {
  const result = exec('git', ['log', range, `--pretty=${FORMAT}`], { cwd });
  if (result.status !== 0) {
    const lines = String(result.stderr ?? '').split('\n').map((line) => line.trim()).filter(Boolean);
    const detail = lines.find((line) => line.startsWith('fatal:')) ?? lines[0] ?? `exit ${result.status}`;
    throw new Error(`git log ${range} failed: ${detail}`);
  }
  return parseCommits(result.stdout);
}

/** Insert or replace the generated block in CHANGELOG.md, keeping manual notes. */
export function mergeIntoChangelog(text, block) {
  const wrapped = `${START_MARKER}\n${block.trimEnd()}\n${END_MARKER}`;
  const start = text.indexOf(START_MARKER);
  const end = text.indexOf(END_MARKER, start + 1);
  if (start !== -1 && end !== -1) return text.slice(0, start) + wrapped + text.slice(end + END_MARKER.length);
  const insert = (at, section) => {
    const after = text.slice(at).replace(/^\n+/, '');
    return `${text.slice(0, at)}\n\n${section}${after ? `\n\n${after}` : '\n'}`;
  };
  const unreleased = /^## \[Unreleased\][^\n]*$/m.exec(text);
  if (unreleased) return insert(unreleased.index + unreleased[0].length, wrapped);
  const title = /^# .*$/m.exec(text);
  return insert(title ? title.index + title[0].length : 0, `## [Unreleased]\n\n${wrapped}`);
}

/**
 * Orchestrates the draft: resolves the range, reads git, renders it and writes
 * only the files explicitly requested (--out, --write).
 */
export function runChangelog({ root = process.cwd(), args = {}, exec = defaultExec } = {}) {
  const requested = typeof args.range === 'string' ? args.range : Array.isArray(args._) ? args._[0] : undefined;
  const range = requested ?? defaultRange({ cwd: root, exec });
  const commits = gitLogCommits({ cwd: root, range, exec });
  const markdown = renderChangelog(commits, { range });
  const result = { markdown, range, commits: commits.length, outPath: null, changelogPath: null };
  if (args.out) {
    const out = args.out === true ? join(root, 'reports', 'changelog.md') : String(args.out);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, markdown);
    result.outPath = out;
  }
  if (args.write) {
    const file = join(root, 'CHANGELOG.md');
    const current = existsSync(file) ? readFileSync(file, 'utf8') : '# Changelog\n';
    writeFileSync(file, mergeIntoChangelog(current, renderChangelog(commits, { range, heading: false })));
    result.changelogPath = file;
  }
  return result;
}

function main() {
  const root = findRepoRoot();
  const args = parseArgs(process.argv.slice(2));
  let result;
  try {
    result = runChangelog({ root, args });
  } catch (error) {
    console.error(`changelog: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  if (!args.out && !args.write) process.stdout.write(result.markdown);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
