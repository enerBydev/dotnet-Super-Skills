import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseYaml } from '../tools/lib/yaml.mjs';
import { REPO_ROOT } from './helpers.mjs';

const WORKFLOWS_DIR = join(REPO_ROOT, '.github/workflows');

function workflowPath(name) {
  return join(WORKFLOWS_DIR, name);
}

function loadWorkflow(name) {
  return parseYaml(readFileSync(workflowPath(name), 'utf8'));
}

function workflowFiles() {
  return readdirSync(WORKFLOWS_DIR).filter((file) => file.endsWith('.yml') || file.endsWith('.yaml')).sort();
}

/** Visit every key/value pair of a parsed YAML document. */
function walk(node, visit) {
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit);
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      visit(key, value);
      walk(value, visit);
    }
  }
}

test('workflows: refresh serializes runs and never cancels one in progress', () => {
  const doc = loadWorkflow('refresh.yml');
  assert.ok(doc.concurrency, 'refresh.yml must declare concurrency');
  assert.equal(typeof doc.concurrency.group, 'string');
  assert.ok(doc.concurrency.group.trim().length > 0, 'concurrency.group must be a non-empty stable group');
  assert.equal(doc.concurrency['cancel-in-progress'], false, 'refresh must not cancel a run that may be pushing');
});

test('workflows: no workflow listens on pull_request_target', () => {
  for (const file of workflowFiles()) {
    const doc = loadWorkflow(file);
    const triggers = doc.on ?? {};
    assert.ok(!Object.hasOwn(triggers, 'pull_request_target'), `${file} must not use pull_request_target`);
  }
});

test('workflows: every uses action is pinned to a tag or commit SHA, never a branch', () => {
  let checked = 0;
  for (const file of workflowFiles()) {
    const doc = loadWorkflow(file);
    walk(doc, (key, value) => {
      if (key !== 'uses' || typeof value !== 'string') return;
      checked++;
      const match = /^[^@\s]+@(.+)$/.exec(value);
      assert.ok(match, `${file}: uses "${value}" must pin a ref with @`);
      const ref = match[1];
      const pinned = /^v\d/.test(ref) || /^[0-9a-f]{40}$/.test(ref);
      assert.ok(pinned, `${file}: uses "${value}" is not pinned to a version tag or SHA (ref: ${ref})`);
    });
  }
  assert.ok(checked > 0, 'expected at least one uses: action across the workflows');
});

test('workflows: codeql runs javascript-typescript on push/PR to main and weekly with least permissions', () => {
  const doc = loadWorkflow('codeql.yml');
  assert.deepEqual(doc.on.push.branches, ['main']);
  assert.deepEqual(doc.on.pull_request.branches, ['main']);
  assert.ok(Array.isArray(doc.on.schedule) && doc.on.schedule.length > 0, 'codeql must run on a schedule');
  assert.equal(typeof doc.on.schedule[0].cron, 'string');
  assert.equal(doc.permissions.contents, 'read', 'top-level permissions must be read-only');
  const job = doc.jobs.analyze;
  assert.equal(job.permissions['security-events'], 'write');
  assert.equal(job.permissions.contents, 'read');
  const init = job.steps.find((step) => step.uses?.startsWith('github/codeql-action/init@'));
  assert.ok(init, 'codeql must initialize the CodeQL database');
  assert.equal(init.with.languages, 'javascript-typescript');
});

test('workflows: scorecard publishes results on push to main and weekly', () => {
  const doc = loadWorkflow('scorecard.yml');
  assert.deepEqual(doc.on.push.branches, ['main']);
  assert.ok(Array.isArray(doc.on.schedule) && doc.on.schedule.length > 0, 'scorecard must run on a schedule');
  assert.equal(doc.permissions.contents, 'read', 'top-level permissions must be read-only');
  const job = doc.jobs.analysis;
  assert.equal(job.permissions['id-token'], 'write');
  assert.equal(job.permissions['security-events'], 'write');
  const run = job.steps.find((step) => step.uses?.startsWith('ossf/scorecard-action@'));
  assert.ok(run, 'scorecard action must be used');
  assert.equal(run.with.publish_results, true);
  assert.equal(run.with.results_format, 'sarif');
});

test('workflows: release generates a CycloneDX SBOM and attaches it to the GitHub release', () => {
  const doc = loadWorkflow('release.yml');
  const steps = doc.jobs.release.steps;
  const sbom = steps.find((step) => step.uses?.startsWith('anchore/sbom-action@'));
  assert.ok(sbom, 'release must generate an SBOM with anchore/sbom-action');
  assert.equal(sbom.with.format, 'cyclonedx-json');
  assert.ok(String(sbom.with['output-file']).startsWith('dist/'), 'SBOM must land in dist/ to be published');
  assert.equal(sbom.with['upload-release-assets'], false, 'release attachment is done by gh release create');
  const publish = steps.find((step) => step.name === 'Publish release');
  assert.ok(publish, 'release must publish');
  assert.match(publish.run, /dist\/\*\.cdx\.json/, 'gh release create must attach the SBOM');
});

test('workflows: release builds the offline package after the SBOM and attaches tarball, checksums and signature', () => {
  const doc = loadWorkflow('release.yml');
  const steps = doc.jobs.release.steps;
  const index = (predicate) => steps.findIndex(predicate);
  const sbomAt = index((step) => step.uses?.startsWith('anchore/sbom-action@'));
  const offlineAt = index((step) => step.name === 'Package offline distribution');
  const publishAt = index((step) => step.name === 'Publish release');
  assert.ok(sbomAt !== -1 && offlineAt !== -1 && publishAt !== -1, 'SBOM, offline package and publish steps must exist');
  assert.ok(sbomAt < offlineAt && offlineAt < publishAt, 'order must be SBOM -> offline package -> publish');

  const offline = steps[offlineAt];
  assert.match(offline.run, /node tools\/package\.mjs/, 'offline packaging uses tools/package.mjs');
  assert.match(offline.run, /--sign/, 'signing is opt-in via --sign');
  assert.match(offline.run, /gpg --batch --import/, 'a configured key is imported');
  assert.match(String(offline.env?.GPG_PRIVATE_KEY ?? ''), /secrets\.GPG_PRIVATE_KEY/, 'the key comes from a secret, never the repo');

  const publish = steps[publishAt];
  assert.match(publish.run, /dist\/\*\.tar\.gz/, 'gh release create must attach the offline tarball');
  assert.match(publish.run, /dist\/SHA256SUMS/, 'gh release create must attach the checksums');
  assert.match(publish.run, /SHA256SUMS\.asc/, 'gh release create must attach the signature when present');
});

test('workflows: refresh opens a deduplicated ops issue when the job fails', () => {
  const doc = loadWorkflow('refresh.yml');
  assert.equal(doc.permissions.issues, 'write', 'refresh must be allowed to open issues');
  const steps = doc.jobs.refresh.steps;
  const alert = steps.find((step) => step.name === 'Open issue when refresh fails');
  assert.ok(alert, 'refresh must have a final failure alert step');
  assert.equal(alert.if, 'failure()', 'the alert only runs when a previous step failed');
  assert.equal(steps[steps.length - 1], alert, 'the alert must be the final step so it sees every failure');
  assert.match(String(alert.env?.GH_TOKEN), /github\.token/);
  assert.match(String(alert.env?.RUN_URL), /github\.run_id/, 'the title needs the failing run URL');
  assert.match(alert.run, /title="refresh failed: \$RUN_URL"/, 'issue title format is fixed');
  assert.match(alert.run, /gh issue list[^\n]*--state open/, 'dedupe must look at open issues');
  assert.match(alert.run, /grep -Fx -- "\$title"/, 'dedupe must compare the exact title');
  assert.match(alert.run, /if \[ -n "\$existing" \][\s\S]*exit 0/, 'an existing open issue stops the step');
  assert.match(alert.run, /gh issue create[\s\S]*--label ops/, 'the issue is created with the ops label');
});

test('workflows: validate builds the dashboard before uploading it as an artifact', () => {
  const doc = loadWorkflow('validate.yml');
  const steps = doc.jobs.verify.steps;
  const index = (predicate) => steps.findIndex(predicate);
  const reportAt = index((step) => step.name === 'Build health report');
  const buildAt = index((step) => step.name === 'Build dashboard');
  const uploadAt = index((step) => step.name === 'Upload dashboard');
  assert.ok(reportAt !== -1 && buildAt !== -1 && uploadAt !== -1, 'report, dashboard build and dashboard upload steps must exist');
  assert.ok(reportAt < buildAt && buildAt < uploadAt, 'order must be report -> dashboard -> upload');
  assert.match(steps[buildAt].run, /node tools\/dashboard\.mjs/);
  const upload = steps[uploadAt];
  assert.ok(upload.uses.startsWith('actions/upload-artifact@'), 'the dashboard is uploaded with upload-artifact');
  assert.equal(upload.with.path, 'reports/dashboard.html');
  assert.match(String(upload.with.name), /dashboard/);
});

test('dependabot: github-actions ecosystem is updated weekly', () => {
  const doc = parseYaml(readFileSync(join(REPO_ROOT, '.github/dependabot.yml'), 'utf8'));
  assert.equal(doc.version, 2);
  const update = doc.updates.find((entry) => entry['package-ecosystem'] === 'github-actions');
  assert.ok(update, 'dependabot must watch github-actions');
  assert.equal(update.schedule.interval, 'weekly');
});

test('publish-npm: OIDC only, bound to the trusted-publisher workflow', () => {
  const doc = parseYaml(readFileSync(join(REPO_ROOT, '.github/workflows/publish-npm.yml'), 'utf8'));
  assert.equal(doc.name, 'publish-npm');
  assert.equal(doc.permissions['id-token'], 'write', 'Trusted Publishing needs id-token: write');
  assert.equal(doc.permissions.contents, 'read');
  const raw = readFileSync(join(REPO_ROOT, '.github/workflows/publish-npm.yml'), 'utf8');
  const configOnly = raw
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n');
  assert.ok(!/NODE_AUTH_TOKEN/.test(configOnly), 'a token would bypass Trusted Publishing');
  assert.ok(!/registry-url/.test(configOnly), 'setup-node registry-url writes a token auth line');
  const steps = doc.jobs.publish.steps;
  const publish = steps.find((step) => String(step.name).includes('Publish via OIDC'));
  assert.ok(publish, 'a publish step is required');
  assert.match(publish.run, /npm publish/);
  assert.match(publish.run, /npm stage publish/);
  assert.ok(doc.concurrency, 'publishes must be serialized');
});

test('workflows: agent-eval is manual/weekly, credential-gated and cost-capped', () => {
  const raw = readFileSync(workflowPath('agent-eval.yml'), 'utf8');
  const doc = loadWorkflow('agent-eval.yml');

  // Triggers: manual with a harness choice and a case cap, plus a weekly schedule.
  const dispatch = doc.on.workflow_dispatch;
  assert.ok(dispatch, 'agent-eval must be dispatchable');
  assert.deepEqual(dispatch.inputs.harness.options, ['claude', 'codex']);
  assert.equal(dispatch.inputs.harness.default, 'claude');
  assert.equal(String(dispatch.inputs.max_cases.default), '2', 'default run is capped at 2 cases');
  assert.ok(Array.isArray(doc.on.schedule) && doc.on.schedule.length > 0, 'agent-eval must run on a schedule');
  assert.equal(typeof doc.on.schedule[0].cron, 'string');

  // Least privilege: no write scope anywhere in the document.
  walk(doc, (key, value) => {
    if (key !== 'permissions' || !value || typeof value !== 'object') return;
    for (const [scope, level] of Object.entries(value)) {
      assert.notEqual(level, 'write', `agent-eval must not request ${scope}: write`);
    }
  });
  assert.equal(doc.permissions.contents, 'read');

  // One serialized run at a time, bounded duration.
  assert.equal(doc.concurrency.group, 'agent-eval');
  assert.equal(doc.concurrency['cancel-in-progress'], false, 'a paid run must not be silently cancelled');
  assert.equal(doc.jobs['agent-eval']['timeout-minutes'], 30);

  // Cost caps on the command itself.
  const steps = doc.jobs['agent-eval'].steps;
  const run = steps.find((step) => String(step.run ?? '').includes('tools/cli.mjs agent-eval'));
  assert.ok(run, 'a step must run the agent-eval command');
  assert.match(run.run, /--max-cases "\$MAX_CASES"/, 'the case cap comes from the input');
  assert.match(run.run, /--timeout 300000/, 'the per-case timeout must be raised for slow models');
  assert.match(run.run, /--json/, 'the summary is printed and uploaded');

  // Keys are wired from secrets at job level, never inside if: (GitHub forbids it).
  const env = doc.jobs['agent-eval'].env;
  assert.match(String(env.ANTHROPIC_API_KEY), /secrets\.ANTHROPIC_API_KEY/);
  assert.match(String(env.OPENAI_API_KEY), /secrets\.OPENAI_API_KEY/);
  for (const step of steps) {
    assert.ok(!String(step.if ?? '').includes('secrets.'), 'secrets are not allowed in if:');
  }

  // No hardcoded credential: every *_API_KEY assignment is a secret reference.
  const keyLines = raw.split('\n').filter((line) => /_API_KEY:/.test(line));
  assert.ok(keyLines.length > 0, 'the job must wire the keys from secrets');
  for (const line of keyLines) {
    assert.match(line, /_API_KEY:\s*\$\{\{\s*secrets\.[A-Z0-9_]+\s*\}\}$/, `hardcoded credential: ${line.trim()}`);
  }
  assert.ok(!/sk-[A-Za-z0-9]/.test(raw), 'no literal API key may appear in the workflow');

  // The harness packages installed are the real npm ones.
  const install = steps.find((step) => String(step.run ?? '').includes('npm install -g'));
  assert.ok(install, 'a step installs the harness');
  assert.match(install.run, /@anthropic-ai\/claude-code/);
  assert.match(install.run, /@openai\/codex/);

  // The report is uploaded even when the run fails.
  const upload = steps.find((step) => String(step.uses ?? '').startsWith('actions/upload-artifact@'));
  assert.ok(upload, 'the report must be uploaded');
  assert.equal(upload.if, 'always()');
  assert.equal(upload.with.path, 'reports/latest/agent-eval.json');
});
