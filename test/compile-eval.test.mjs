import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildNet8, copyLab, localSdkVersion, runCompileEval } from '../tools/compile-eval.mjs';
import { REPO_ROOT, tempDir } from './helpers.mjs';

const LAB = join(REPO_ROOT, 'test', 'fixtures', 'compile-lab');
const sdk = localSdkVersion();
const skip = sdk ? false : 'dotnet SDK not installed';

test('compile-eval: the skill snippets compile against net8.0', { skip }, () => {
  const result = buildNet8();
  assert.equal(result.skipped, false);
  assert.equal(result.status, 0, result.output);
});

test('compile-eval: a broken snippet makes the net8.0 build fail', { skip }, () => {
  const lab = tempDir('compile-lab-');
  cpSync(LAB, lab, { recursive: true });
  appendFileSync(join(lab, 'Snippets.cs'), '\npublic static class DeliberatelyBroken\n{\n    public static int Value() => "not an int";\n}\n');
  try {
    const result = buildNet8({ labDir: lab });
    assert.equal(result.skipped, false);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, /error CS/);
  } finally {
    rmSync(lab, { recursive: true, force: true });
  }
});

test('compile-eval: the runner exits 0 when every selected build passes or skips', { skip }, () => {
  assert.equal(runCompileEval(), 0);
});

test('compile-eval: the lab copy leaves bin/ and obj/ behind', () => {
  const lab = tempDir('compile-lab-');
  writeFileSync(join(lab, 'Snippets.cs'), '// snippet\n');
  mkdirSync(join(lab, 'net8', 'bin', 'Debug'), { recursive: true });
  writeFileSync(join(lab, 'net8', 'CompileLab.csproj'), '<Project />\n');
  writeFileSync(join(lab, 'net8', 'bin', 'Debug', 'junk.dll'), 'junk');
  const copy = copyLab(lab);
  try {
    assert.ok(existsSync(join(copy, 'Snippets.cs')));
    assert.ok(existsSync(join(copy, 'net8', 'CompileLab.csproj')));
    assert.equal(existsSync(join(copy, 'net8', 'bin')), false);
  } finally {
    rmSync(lab, { recursive: true, force: true });
    rmSync(copy, { recursive: true, force: true });
  }
});
