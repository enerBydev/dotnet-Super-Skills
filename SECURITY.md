# Security policy

## Supported versions

The skills follow the .NET support matrix in `shared/versions.yaml` (kept in
sync with https://dotnet.microsoft.com/platform/support/policy/dotnet-core).
Security fixes are applied to `main`; there are no long-lived branches.

## Reporting a vulnerability

Please **do not** open a public issue. Use GitHub's private vulnerability
reporting: **Security → Report a vulnerability** in
https://github.com/enerBydev/dotnet-Super-Skills.

Include: affected file/command, reproduction steps, impact and any suggested
fix. You can expect an acknowledgment within a few days and a status update
after triage. This is a volunteer-maintained project: no bounty is offered, but
credit is given in the release notes unless you prefer to stay anonymous.

## In scope

- Prompt injection or malicious instructions embedded in ingested
  documentation, skill content or adapters.
- Arbitrary code execution or path traversal in the tooling (`tools/`).
- Supply-chain issues: sources, workflows, generated packages.
- Leaks of secrets or private data (for example from `docs/internal`).

## Out of scope

- Incorrect technical advice in a skill: open a normal issue (it is a content
  bug, not a vulnerability).
- Vulnerabilities in the .NET runtimes or third-party documentation linked
  from the skills: report them to Microsoft or the upstream project.
- Findings from out-of-support .NET versions unless they affect the tooling.

## Practices

- No runtime dependencies (Node stdlib only), which keeps the supply chain small.
- CI runs tests, validation, evals and the manifest audit on every push.
- Secrets are never committed; configuration uses environment variables.
