import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as versions from '../tools/commands/versions.mjs';
import { POLICY_URL, compareVersions, diffVersions, parsePolicyDate, parseSupportPolicy, parseVersionLabel, serializeVersions, toVersionsConfig } from '../tools/lib/support-policy.mjs';
import { parseYaml } from '../tools/lib/yaml.mjs';
import { REPO_ROOT, ctx, exitCodeOf, tempDir, write } from './helpers.mjs';

const NOW = '2026-12-10T12:00:00.000Z';
const FIXTURE = readFileSync(join(REPO_ROOT, 'test/fixtures/support-policy.md'), 'utf8');

test('support-policy: date and version labels', () => {
  assert.equal(parsePolicyDate('November 14, 2028'), '2028-11-14');
  assert.equal(parsePolicyDate('not a date'), null);
  assert.equal(parseVersionLabel('.NET 11'), '11.0');
  assert.equal(parseVersionLabel('.NET Core 3\\.1'), '3.1');
  assert.equal(parseVersionLabel('.NET 10'), '10.0');
  assert.ok(compareVersions('10.0', '9.0') > 0);
  assert.equal(compareVersions('11.0', '11.0'), 0);
});

test('support-policy: parses the official page tables', () => {
  const policy = parseSupportPolicy(FIXTURE);
  assert.equal(policy.lastUpdated, '2026-12-08');
  assert.deepEqual(
    policy.supported.map((channel) => [channel.version, channel.release, channel.status, channel.eol]),
    [
      ['10.0', 'LTS', 'supported', '2028-11-14'],
      ['11.0', 'STS', 'supported', '2028-11-14'],
    ],
  );
  const eol = new Map(policy.eol.map((channel) => [channel.version, channel]));
  assert.equal(eol.get('9.0').eol, '2026-11-10');
  assert.equal(eol.get('8.0').release, 'LTS');
  assert.equal(eol.get('9.0').release, 'STS');
  assert.equal(eol.get('9.0').status, 'eol');
  assert.equal(eol.get('3.1').release, 'STS');
  assert.ok(policy.eol.every((channel) => channel.status === 'eol'));
});

test('support-policy: page without tables or supported rows', () => {
  const policy = parseSupportPolicy('# nothing here');
  assert.deepEqual(policy, { lastUpdated: null, supported: [], eol: [] });
});

test('support-policy: toVersionsConfig derives current/lts from the policy and keeps a 4-channel window', () => {
  const policy = parseSupportPolicy(FIXTURE);
  const config = toVersionsConfig(policy, { verifiedAt: '2026-12-10', previous: { current: '9.0', lts: '8.0', policy_last_updated: '2026-11-10' } });
  assert.equal(config.current, '11.0');
  assert.equal(config.lts, '10.0');
  assert.equal(config.verified_at, '2026-12-10');
  assert.equal(config.policy_last_updated, '2026-12-08');
  assert.equal(config.policy_url, POLICY_URL);
  assert.deepEqual(config.channels.map((channel) => channel.version), ['8.0', '9.0', '10.0', '11.0']);
  assert.deepEqual(config.channels.at(-1), { version: '11.0', release: 'STS', status: 'supported', eol: '2028-11-14' });
});

test('support-policy: the window always includes every supported version', () => {
  const policy = parseSupportPolicy(FIXTURE);
  const config = toVersionsConfig(policy, { verifiedAt: '2026-12-10', window: 1 });
  assert.ok(config.channels.some((channel) => channel.version === '10.0' && channel.status === 'supported'));
  assert.ok(config.channels.some((channel) => channel.version === '11.0' && channel.status === 'supported'));
});

test('support-policy: current/lts fall back to the previous file when the policy lacks them', () => {
  const policy = { lastUpdated: null, supported: [{ version: '12.0', release: 'STS', status: 'supported', eol: '2030-01-01' }], eol: [] };
  const config = toVersionsConfig(policy, { verifiedAt: '2026-12-10', previous: { current: '12.0', lts: '10.0', policy_last_updated: '2026-12-08' } });
  assert.equal(config.current, '12.0');
  assert.equal(config.lts, '10.0');
  assert.equal(config.policy_last_updated, '2026-12-08');
});

test('support-policy: serialization is deterministic and round-trips through the YAML parser', () => {
  const config = toVersionsConfig(parseSupportPolicy(FIXTURE), { verifiedAt: '2026-12-10' });
  const yaml = serializeVersions(config);
  assert.equal(yaml, serializeVersions(config));
  assert.match(yaml, /^# Supported \.NET versions\./);
  assert.match(yaml, /policy_url: https:\/\/dotnet\.microsoft\.com\/platform\/support\/policy\/dotnet-core/);
  const parsed = parseYaml(yaml);
  assert.equal(parsed.current, '11.0');
  assert.equal(parsed.lts, '10.0');
  assert.equal(parsed.channels.length, config.channels.length);
  assert.deepEqual(parsed.channels.at(-1), { version: '11.0', release: 'STS', status: 'supported', eol: '2028-11-14' });
});

function sandbox() {
  const root = tempDir('versions-');
  write(root, 'shared/versions.yaml', serializeVersions(toVersionsConfig(parseSupportPolicy(FIXTURE), { verifiedAt: '2026-12-09', previous: { current: '11.0', lts: '10.0' } })));
  return root;
}

test('versions sync: rewrites versions.yaml from an injected fetcher (no network)', async () => {
  const root = sandbox();
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    return FIXTURE;
  };
  const context = ctx(root);
  context.fetchImpl = fetchImpl;
  context.now = NOW;
  assert.equal(await exitCodeOf(() => versions.run(context)), 0);
  assert.deepEqual(calls, [POLICY_URL]);
  const parsed = parseYaml(readFileSync(join(root, 'shared/versions.yaml'), 'utf8'));
  assert.equal(parsed.verified_at, '2026-12-10');
  assert.equal(parsed.current, '11.0');
  assert.equal(parsed.lts, '10.0');
});

test('versions sync --check: exits 1 when the file would change and 0 when current', async () => {
  const root = sandbox();
  const context = ctx(root, { check: true, policy: join(REPO_ROOT, 'test/fixtures/support-policy.md') });
  context.now = NOW;
  assert.equal(await exitCodeOf(() => versions.run(context)), 1);

  // Syncing first makes --check pass.
  const sync = ctx(root, { policy: join(REPO_ROOT, 'test/fixtures/support-policy.md') });
  sync.now = NOW;
  assert.equal(await exitCodeOf(() => versions.run(sync)), 0);
  const check = ctx(root, { check: true, policy: join(REPO_ROOT, 'test/fixtures/support-policy.md') });
  check.now = NOW;
  assert.equal(await exitCodeOf(() => versions.run(check)), 0);
});

test('versions sync: a policy without supported versions fails', async () => {
  const root = sandbox();
  const empty = join(root, 'empty-policy.md');
  write(root, 'empty-policy.md', '# nothing\n');
  await assert.rejects(() => versions.run(ctx(root, { policy: empty })), /no supported versions parsed/);
});

test('versions: unknown subcommand fails with usage', async () => {
  const root = sandbox();
  await assert.rejects(() => versions.run(ctx(root, { _: ['explode'] })), /unknown versions subcommand: explode/);
});

test('versions sync: missing policy fixture fails', async () => {
  const root = sandbox();
  await assert.rejects(() => versions.run(ctx(root, { policy: join(root, 'ghost.md') })), /policy fixture not found/);
});

test('versions diff: reports added, changed and removed channels', () => {
  const changes = diffVersions(
    { current: '10.0', channels: [{ version: '8.0', status: 'supported', release: 'LTS' }, { version: '9.0', status: 'eol', release: 'STS' }] },
    { current: '11.0', channels: [{ version: '9.0', status: 'supported', release: 'STS' }, { version: '10.0', status: 'supported', release: 'LTS' }] },
  );
  assert.ok(changes.includes('~ 9.0 eol -> supported (undefined)'));
  assert.ok(changes.includes('+ 10.0 LTS supported (undefined)'));
  assert.ok(changes.includes('- 8.0'));
  assert.ok(changes.includes('~ current: 10.0 -> 11.0'));
});
