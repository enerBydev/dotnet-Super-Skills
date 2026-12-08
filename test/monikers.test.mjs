import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions, monikerAllows, parseMonikerRange } from '../tools/lib/monikers.mjs';

test('monikers: parses DocFX ranges and evaluates versions', () => {
  assert.deepEqual(parseMonikerRange('>= aspnetcore-8.0'), [{ op: '>=', version: '8.0' }]);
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
