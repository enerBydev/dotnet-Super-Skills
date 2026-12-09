import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseYaml } from '../tools/lib/yaml.mjs';
import { REPO_ROOT } from './helpers.mjs';

/** Canonical public location of the project. */
const PROJECT_URL = 'https://github.com/enerBydev/dotnet-Super-Skills';

function read(rel) {
  return readFileSync(join(REPO_ROOT, rel), 'utf8');
}

function citation() {
  return parseYaml(read('CITATION.cff'));
}

test('citation: version matches package.json', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(citation().version, pkg.version);
});

test('citation: required CFF fields are present', () => {
  const cff = citation();
  assert.ok(cff['cff-version'], 'cff-version is required');
  assert.ok(cff.type, 'type is required');
  assert.ok(cff.license, 'license is required');
});

test('citation: repository-code points to the project URL', () => {
  assert.equal(citation()['repository-code'], PROJECT_URL);
});
