## What changed

<!-- One paragraph. Link the issue/skill. -->

## Type

- [ ] New skill or reference (knowledge)
- [ ] Source registry / ingest
- [ ] Tooling / pipeline
- [ ] Tests / CI
- [ ] Docs / governance
- [ ] Bug fix

## Checklist (from CONTRIBUTING.md)

- [ ] `npm test` is green.
- [ ] `node tools/cli.mjs validate` has no errors.
- [ ] `node tools/cli.mjs eval` is >= 0.7 and golden QA is 100%.
- [ ] `node tools/cli.mjs audit` passes (FILE-MANIFEST.md updated if files changed).
- [ ] No generated artifacts committed (`.cache/`, `reports/`, `adapters/`, `dist/`).
- [ ] Every new reference has `sources:`, `last_verified` and `license`.
- [ ] Docs updated if behavior changed.

## Evidence

<!-- Command output, metrics before/after, agent eval notes. -->
