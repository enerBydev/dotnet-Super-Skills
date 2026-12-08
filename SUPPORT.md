# Support

## Questions and help

- **Usage / how to install**: see `README.md` and `docs/public/`.
- **Bugs and wrong content**: open an issue with the matching template
  (bug, skill request or source drift).
- **Security**: follow `SECURITY.md` (private reporting, never a public issue).
- **Submodule access**: `docs/internal` points to a private repository. Public
  users should clone without `--recurse-submodules`; maintainers need access to
  `enerBydev/dotnet-Super-Skills-docs`.

## What is supported

- Tooling: Node.js >= 20 on Linux/macOS/Windows (bash for `install.sh`).
- Skills: the .NET versions listed in `shared/versions.yaml`; out-of-support
  versions are answered with a warning and an upgrade path.
- Harnesses: adapters are generated for OpenCode, Claude Code, Codex and
  Cursor. Other harnesses can consume the Markdown directly.

## What is not supported

- Forked pipelines with modified generated artifacts (`.cache/`, `reports/`,
  `adapters/` are reproducible from source).
- Commercial .NET products or private Azure environments: use Microsoft support.

## Service expectations

This is a volunteer project with no SLA. Issues are triaged as time allows;
security reports take priority.
