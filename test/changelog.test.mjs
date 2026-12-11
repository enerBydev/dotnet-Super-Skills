import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  GROUP_ORDER,
  defaultRange,
  gitLogCommits,
  groupCommits,
  mergeIntoChangelog,
  parseCommits,
  parseConventional,
  renderChangelog,
  runChangelog,
} from '../tools/changelog.mjs';
import { tempDir, write } from './helpers.mjs';

const NUL = '\u0000';

/** One commit in git's `%H%x00%s%x00%b%x00` shape. */
function commit(hash, subject, body = '') {
  return [hash, subject, body].join(NUL) + NUL;
}

const LOG_OUTPUT = [
  commit('1111111aaaa', 'feat(core): add spans guide', 'Longer explanation.\n\nRefs: #12'),
  commit('2222222bbbb', 'fix: deadlock in async helper'),
  commit('3333333cccc', 'perf(efcore): cache query plans'),
  commit('4444444dddd', 'refactor!: drop legacy API', 'BREAKING CHANGE: `oldApi` was removed.\nUse `newApi` instead.\nReviewed-by: Ada'),
  commit('5555555eeee', 'feat(api)!: rename endpoint'),
  commit('6666666ffff', 'docs: document workers'),
  commit('7777777gggg', 'test: cover retries'),
  commit('8888888hhhh', 'ci: add Node 24'),
  commit('9999999iiii', 'build: bump SDK'),
  commit('aaaaaaaaajjj', 'chore: housekeeping'),
  commit('dddddddddmmm', 'refactor: split helpers'),
  commit('bbbbbbbbbkkk', 'Merge branch main into feature'),
  commit('ccccccccclll', 'just a plain message'),
].join('\n');

/** Fake exec: records calls and answers `git describe` and `git log`. */
function fakeExec({ log = LOG_OUTPUT, tag = 'v0.1.0', logStatus = 0 } = {}) {
  const calls = [];
  const exec = (command, args) => {
    calls.push([command, ...args]);
    if (args[0] === 'describe') return tag ? { status: 0, stdout: `${tag}\n`, stderr: '' } : { status: 128, stdout: '', stderr: 'fatal: No names found' };
    if (args[0] === 'log') return { status: logStatus, stdout: logStatus === 0 ? log : '', stderr: logStatus === 0 ? '' : "fatal: ambiguous argument 'typo..HEAD'\nUse -- to separate paths" };
    return { status: 1, stdout: '', stderr: `unexpected: ${args.join(' ')}` };
  };
  exec.calls = calls;
  return exec;
}

test('changelog: parses NUL-separated hash/subject/body triples', () => {
  const commits = parseCommits(LOG_OUTPUT);
  assert.equal(commits.length, 13);
  assert.equal(commits[0].hash, '1111111aaaa');
  assert.equal(commits[0].shortHash, '1111111');
  assert.equal(commits[0].subject, 'feat(core): add spans guide');
  assert.match(commits[0].body, /Refs: #12/);
  assert.equal(commits[1].body, '');
  assert.deepEqual(parseCommits(''), []);
});

test('changelog: maps conventional types to Keep a Changelog groups', () => {
  const { groups } = groupCommits(parseCommits(LOG_OUTPUT));
  assert.deepEqual(
    groups.Added.map((entry) => entry.description),
    ['add spans guide'],
  );
  assert.deepEqual(
    groups.Fixed.map((entry) => entry.shortHash),
    ['2222222'],
  );
  assert.deepEqual(
    groups.Performance.map((entry) => entry.scope),
    ['efcore'],
  );
  assert.deepEqual(
    groups.Changed.map((entry) => entry.shortHash),
    ['ddddddd'],
  );
  assert.deepEqual(
    groups.Documentation.map((entry) => entry.description),
    ['document workers'],
  );
  assert.deepEqual(
    groups.Testing.map((entry) => entry.description),
    ['cover retries'],
  );
  assert.deepEqual(
    groups.Maintenance.map((entry) => entry.shortHash),
    ['8888888', '9999999', 'aaaaaaa'],
  );
});

test('changelog: breaking ! and BREAKING CHANGE footer both go to Breaking', () => {
  const { groups } = groupCommits(parseCommits(LOG_OUTPUT));
  assert.deepEqual(
    groups.Breaking.map((entry) => entry.shortHash),
    ['4444444', '5555555'],
  );
  const footer = groups.Breaking.find((entry) => entry.shortHash === '4444444');
  assert.equal(footer.breakingNote, '`oldApi` was removed.\nUse `newApi` instead.');
  const bang = groups.Breaking.find((entry) => entry.shortHash === '5555555');
  assert.equal(bang.breakingNote, '');
  // A breaking commit is listed once, in Breaking, not again in its type group.
  assert.ok(!groups.Changed.some((entry) => entry.shortHash === '4444444'));
});

test('changelog: inherited Object keys like constructor/toString are not conventional', () => {
  const commits = parseCommits([commit('aaaaaaa1111', 'constructor: validate null args'), commit('bbbbbbb2222', 'toString: fix rendering'), commit('ccccccc3333', 'hasOwnProperty: nope')].join('\n'));
  for (const entry of commits) assert.equal(parseConventional(entry), null);
  const { groups, ignored } = groupCommits(commits);
  assert.equal(ignored.length, 3);
  assert.ok(GROUP_ORDER.every((name) => groups[name].length === 0));
  assert.match(renderChangelog(commits), /3 commit\(s\).*; 3 ignored/);
});

test('changelog: non-conventional commits are ignored and counted', () => {
  const { ignored } = groupCommits(parseCommits(LOG_OUTPUT));
  assert.deepEqual(
    ignored.map((entry) => entry.subject),
    ['Merge branch main into feature', 'just a plain message'],
  );
  assert.equal(parseConventional({ subject: 'Merge pull request #1', body: '' }), null);
  assert.equal(parseConventional({ subject: 'unknown: type', body: '' }), null);
});

test('changelog: renders groups, scopes, breaking notes and the ignored footer', () => {
  const markdown = renderChangelog(parseCommits(LOG_OUTPUT), { range: 'v0.1.0..HEAD' });
  assert.match(markdown, /^## \[Unreleased\]/);
  assert.match(markdown, /### Breaking\n\n- drop legacy API \(`4444444`\)\n  - BREAKING CHANGE: `oldApi` was removed\.\n    Use `newApi` instead\.\n- \*\*api:\*\* rename endpoint \(`5555555`\)/);
  assert.match(markdown, /- \*\*core:\*\* add spans guide \(`1111111`\)/);
  assert.match(markdown, /- deadlock in async helper \(`2222222`\)/);
  assert.match(markdown, /  - BREAKING CHANGE: `oldApi` was removed\.\n    Use `newApi` instead\./);
  assert.match(markdown, /13 commit\(s\) in `v0\.1\.0\.\.HEAD`; 2 ignored/);
});

test('changelog: empty range renders a placeholder and zero counts', () => {
  const markdown = renderChangelog([], { range: 'HEAD' });
  assert.match(markdown, /_No conventional commits in range\._/);
  assert.match(markdown, /0 commit\(s\) in `HEAD`; 0 ignored/);
  assert.doesNotMatch(markdown, /### /);
});

test('changelog: default range is last tag..HEAD, or HEAD without tags', () => {
  assert.equal(defaultRange({ cwd: '/repo', exec: fakeExec() }), 'v0.1.0..HEAD');
  assert.equal(defaultRange({ cwd: '/repo', exec: fakeExec({ tag: null }) }), 'HEAD');
});

test('changelog: git log receives the range and a failing git throws', () => {
  const exec = fakeExec();
  assert.equal(gitLogCommits({ cwd: '/repo', range: 'v1.0.0..HEAD', exec }).length, 13);
  const [, ...args] = exec.calls.find((call) => call[1] === 'log');
  assert.deepEqual(args, ['log', 'v1.0.0..HEAD', '--pretty=%H%x00%s%x00%b%x00']);
  assert.throws(() => gitLogCommits({ cwd: '/repo', range: 'typo..HEAD', exec: fakeExec({ logStatus: 128 }) }), /git log typo\.\.HEAD failed: fatal: ambiguous argument/);
  assert.throws(() => runChangelog({ root: '/repo', args: { _: ['typo..HEAD'] }, exec: fakeExec({ logStatus: 128 }) }), /git log typo\.\.HEAD failed/);
  // An empty range is not a failure: git exits 0 with no output.
  assert.deepEqual(gitLogCommits({ cwd: '/repo', range: 'HEAD..HEAD', exec: fakeExec({ log: '' }) }), []);
});

test('changelog: runChangelog prints by default and only writes --out when asked', () => {
  const root = tempDir('changelog-');
  const exec = fakeExec();
  const result = runChangelog({ root, args: {}, exec });
  assert.equal(result.range, 'v0.1.0..HEAD');
  assert.equal(result.outPath, null);
  assert.equal(result.changelogPath, null);
  assert.equal(existsSync(join(root, 'reports/changelog.md')), false);
  assert.equal(existsSync(join(root, 'CHANGELOG.md')), false);
  assert.match(result.markdown, /13 commit\(s\) in `v0\.1\.0\.\.HEAD`/);
});

test('changelog: --out writes the report (default path when no value)', () => {
  const root = tempDir('changelog-');
  const exec = fakeExec();
  const custom = join(root, 'nested', 'draft.md');
  assert.equal(runChangelog({ root, args: { out: custom }, exec }).outPath, custom);
  assert.match(readFileSync(custom, 'utf8'), /### Added/);
  runChangelog({ root, args: { out: true }, exec });
  assert.match(readFileSync(join(root, 'reports/changelog.md'), 'utf8'), /### Breaking/);
});

test('changelog: --write updates CHANGELOG.md under Unreleased and is idempotent', () => {
  const root = tempDir('changelog-');
  write(root, 'CHANGELOG.md', '# Changelog\n\n## [Unreleased]\n\n- manual note kept by hand\n\n## [0.1.0] - 2026-12-08\n\n- old release\n');
  const exec = fakeExec();
  const result = runChangelog({ root, args: { write: true }, exec });
  assert.equal(result.changelogPath, join(root, 'CHANGELOG.md'));
  const text = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  assert.match(text, /## \[Unreleased\]\n\n<!-- changelog:start -->/);
  assert.match(text, /### Added/);
  assert.match(text, /- manual note kept by hand/);
  assert.match(text, /## \[0\.1\.0\] - 2026-12-08\n\n- old release/);
  // A second run replaces the generated block instead of appending a duplicate.
  runChangelog({ root, args: { write: true }, exec });
  const again = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
  assert.equal(again.match(/<!-- changelog:start -->/g).length, 1);
  assert.equal(again, text);
});

test('changelog: --write creates CHANGELOG.md when missing and keeps a manual block', () => {
  const root = tempDir('changelog-');
  runChangelog({ root, args: { write: true }, exec: fakeExec() });
  assert.match(readFileSync(join(root, 'CHANGELOG.md'), 'utf8'), /^# Changelog\n\n## \[Unreleased\]/);

  const block = '<!-- changelog:start -->\n### Fixed\n\n- x (`abc1234`)\n<!-- changelog:end -->';
  const merged = mergeIntoChangelog(`# Changelog\n\n## [Unreleased]\n\nkeep me\n\n${block}\n\n## [0.1.0]\n`, '### Fixed\n\n- y (`def5678`)');
  assert.match(merged, /keep me/);
  assert.match(merged, /- y \(`def5678`\)/);
  assert.doesNotMatch(merged, /- x \(`abc1234`\)/);
  assert.equal(merged.match(/changelog:start/g).length, 1);
});

test('changelog: explicit positional range is forwarded to git log', () => {
  const root = tempDir('changelog-');
  const exec = fakeExec({ tag: null });
  const result = runChangelog({ root, args: { _: ['v1.2.3..HEAD'] }, exec });
  assert.equal(result.range, 'v1.2.3..HEAD');
  assert.deepEqual(exec.calls.find((call) => call[1] === 'log').slice(1, 3), ['log', 'v1.2.3..HEAD']);
});
