import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, monikerAllows, parseMonikerRange } from '../tools/lib/monikers.mjs';

test('monikers: parses DocFX ranges and evaluates versions', () => {
  assert.deepEqual(parseMonikerRange('>= aspnetcore-8.0'), [[{ op: '>=', version: '8.0' }]]);
  assert.equal(monikerAllows('>= aspnetcore-8.0', '10.0'), true);
  assert.equal(monikerAllows('< aspnetcore-9.0', '10.0'), false);
  assert.equal(monikerAllows('>= net-6.0 < net-9.0', '8.0'), true);
  assert.equal(monikerAllows('>= net-6.0 < net-9.0', '10.0'), false);
  assert.equal(monikerAllows(null, '10.0'), true);
  assert.equal(monikerAllows('efcore-8.0', '8.0'), true);
  assert.equal(monikerAllows('efcore-8.0', '10.0'), false);
  assert.equal(compareVersions('10.0', '9.0'), 1);
  assert.equal(compareVersions('8.0', '8.0'), 0);
  assert.throws(() => parseMonikerRange('nonsense'), /unsupported/);
});

test('monikers: OR semantics between groups', () => {
  // Repro: the second group must win even though the first does not match.
  assert.equal(monikerAllows('>= net-6.0 || >= net-9.0', '8.0'), true);
  assert.equal(monikerAllows('>= net-6.0 || >= net-9.0', '5.0'), false);
  assert.equal(monikerAllows('>= net-6.0 || >= net-9.0', '10.0'), true);
  assert.equal(monikerAllows('< net-6.0 || >= net-9.0', '8.0'), false);
  assert.deepEqual(parseMonikerRange('>= net-6.0 || >= net-9.0'), [
    [{ op: '>=', version: '6.0' }],
    [{ op: '>=', version: '9.0' }],
  ]);
});

test('monikers: AND binds tighter than OR', () => {
  assert.equal(monikerAllows('>= net-6.0 < net-9.0 || >= net-10.0', '8.0'), true);
  assert.equal(monikerAllows('>= net-6.0 < net-9.0 || >= net-10.0', '10.0'), true);
  assert.equal(monikerAllows('>= net-6.0 < net-9.0 || >= net-10.0', '9.5'), false);
  // Repro: 10.0 is inside neither [6.0, 9.0) nor [11.0, +inf).
  assert.equal(monikerAllows('>= net-6.0 < net-9.0 || >= net-11.0', '10.0'), false);
  assert.equal(monikerAllows('>= net-6.0 < net-9.0 || >= net-11.0', '11.0'), true);
  assert.deepEqual(parseMonikerRange('>= net-6.0 < net-9.0 || >= net-10.0'), [
    [{ op: '>=', version: '6.0' }, { op: '<', version: '9.0' }],
    [{ op: '>=', version: '10.0' }],
  ]);
});

test('monikers: equality operators and bare versions', () => {
  assert.equal(monikerAllows('= net-8.0', '8.0'), true);
  assert.equal(monikerAllows('== net-8.0', '8.0'), true);
  assert.equal(monikerAllows('net-8.0', '8.0'), true);
  assert.equal(monikerAllows('= net-8.0', '9.0'), false);
  assert.equal(monikerAllows('net-8.0 || net-9.0', '9.0'), true);
  assert.deepEqual(parseMonikerRange('= net-8.0'), [[{ op: '=', version: '8.0' }]]);
  assert.deepEqual(parseMonikerRange('net-8.0'), [[{ op: '=', version: '8.0' }]]);
});

test('monikers: empty ranges allow everything', () => {
  for (const range of [null, undefined, '', '   ']) {
    assert.deepEqual(parseMonikerRange(range), []);
    assert.equal(monikerAllows(range, '10.0'), true);
  }
});

test('monikers: unsupported tokens throw a clear error', () => {
  assert.throws(() => parseMonikerRange('nonsense'), /unsupported monikerRange clause: nonsense/);
  assert.throws(() => parseMonikerRange('>= net-6.0 || nonsense'), /unsupported monikerRange clause: nonsense/);
  assert.throws(() => parseMonikerRange('>= net-6.0 ||'), /unsupported monikerRange expression/);
  assert.throws(() => monikerAllows('>= net-6.0 garbage', '8.0'), /unsupported monikerRange clause: garbage/);
});
