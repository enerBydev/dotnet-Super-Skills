# AGENTS.md - instructions for AI agents working in this repository

## What this repo is

Portable .NET knowledge skills for AI agents plus the pipeline that verifies
them. Canonical content: `skills/`. Everything in `.cache/`, `reports/`,
`adapters/` and `dist/` is generated (gitignored): never edit or commit it.

## Commands

- `npm test` - full suite (must stay green).
- `node tools/cli.mjs validate` - schemas, budgets, provenance, local links.
- `node tools/cli.mjs eval` - routing proxy (>= 0.7) + golden QA coverage.
- `node tools/cli.mjs trace --verify` - every cited URL maps to a registered source.
- `node tools/cli.mjs audit` - docs/public/FILE-MANIFEST.md matches the repo.
- `node tools/cli.mjs pipeline` - everything in order.

## Conventions

- Skill bodies are English; `description` triggers are English + Spanish.
- Project docs are Spanish.
- One owner per topic: check the router table in `skills/dotnet/SKILL.md`.
- Budgets: SKILL.md <= 1500 tokens, reference <= 6000, skill <= 40000
  (estimated as chars / 4).
- Every reference needs `sources:` (starting with a registered `public_url`),
  `last_verified` and `license` in its front matter.
- No stubs: do not create a skill or reference without real content.
- When adding/removing files, update `docs/public/FILE-MANIFEST.md` (audit fails otherwise).

## Definition of done for any change

`npm test` + `node tools/cli.mjs pipeline` pass, and generated artifacts are
not committed.
