# Harnesses

How the .NET Super Skills are delivered to each supported agent harness, with
the official documentation every path was verified against (verified
2026-12-10). `node tools/cli.mjs adapters` generates one tree per harness under
`adapters/` and `install.sh` copies it to the harness path.

`adapters` only runs inside this package: the package root comes from
`import.meta.url` (not the cwd) and the command refuses any other root, so a
user project is never written to or cleaned. `install.sh` always runs it with
the package root as cwd.

Every harness gets two things:

- **A compact rule entry point** in the harness-native format (one file per
  skill, or a single `AGENTS.md`/`GEMINI.md` when the harness has no rules
  directory). It routes to the skill by description.
- **The full skill tree** (`SKILL.md` + `references/`) in a directory the
  harness can read on demand, so references load progressively.

Format of the full tree is the same everywhere: `SKILL.md` with
`name` + `description` frontmatter (the [Agent Skills](https://agentskills.io)
shape), except OpenCode, which also carries `id`.

## Matrix

Paths are relative to the project root unless marked global. `$HOME` is the
user home on the install machine.

| Harness | Project path | Global path | Format | Official source | Notes |
| --- | --- | --- | --- | --- | --- |
| OpenCode | `.opencode/skills/` | `~/.config/opencode/skills/` (`$XDG_CONFIG_HOME`) | `SKILL.md` (`id`, `name`, `description`) | this repo (existing adapter) | no separate rule file |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` | `SKILL.md` (`name`, `description`) | this repo (existing adapter) | no separate rule file |
| Codex | `.codex/dotnet-super-skills/` + `AGENTS.md` block | project-only | `AGENTS.md` + skill tree | this repo (existing adapter) | marked block in `AGENTS.md` |
| Cursor | `.cursor/rules/` + `.cursor/dotnet-skills/` | project-only | `.mdc` (`description`, `globs`, `alwaysApply`) | <https://cursor.com/docs/context/rules> | rules are `.mdc`, plain `.md` is ignored |
| Cline | `.clinerules/` + `.cline/skills/` | `~/Documents/Cline/Rules/` + `~/.cline/skills/` | rule `.md` + `SKILL.md` | <https://docs.cline.bot/customization/cline-rules>, <https://docs.cline.bot/features/skills> | also reads `.cline/rules/` |
| Roo Code | `.roo/rules/` + `.roo/skills/` | `~/.roo/rules/` + `~/.roo/skills/` | rule `.md` + `SKILL.md` | <https://docs.roocode.com/features/custom-instructions>, <https://docs.roocode.com/features/skills> | project overrides global |
| Continue | `.continue/rules/` + `.continue/skills/` | project-only (`.continue` config lives in `$HOME`) | rule `.md` (`name`) + `SKILL.md` | <https://docs.continue.dev/customize/deep-dives/rules>, <https://docs.continue.dev/reference> | rules support `globs`, `alwaysApply` |
| Windsurf | `.windsurf/rules/` + `.windsurf/AGENTS.md` + `.windsurf/dotnet-skills/` | `~/.codeium/windsurf/` (`global_rules.md`, `rules/`) | rule `.md` (`trigger`) + `AGENTS.md` + `SKILL.md` | <https://docs.windsurf.com/windsurf/cascade/memories> | global rules file is capped at 6k chars, each rule at 12k |
| GitHub Copilot | `.github/instructions/` + `.github/skills/` + `.github/copilot-instructions.md` | `~/.copilot/instructions/` + `~/.copilot/skills/` | `.instructions.md` (`applyTo`) + `SKILL.md` | <https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions>, <https://code.visualstudio.com/docs/agents/reference/agent-skills-reference> | repo-wide file is `copilot-instructions.md` |
| Gemini CLI | `.gemini/context/GEMINI.md` + `.gemini/dotnet-skills/` + root `GEMINI.md` | `~/.gemini/GEMINI.md` + `~/.gemini/` | `GEMINI.md` (no frontmatter) + `SKILL.md` | <https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/gemini-md.md> | context files load by directory; `@file.md` imports |
| Aider | `.aider.conf.yml` + `.aider/CONVENTIONS.md` + `.aider/dotnet-skills/` | `$HOME/.aider.conf.yml` + `$HOME/.aider/` | `.aider.conf.yml` (`read:`) → `CONVENTIONS.md` + skills | <https://aider.chat/docs/usage/conventions.html>, <https://aider.chat/docs/config/aider_conf.html> | no rule discovery: files must be `read` |
| JetBrains AI Assistant | `.aiassistant/rules/` + `.aiassistant/dotnet-skills/` | project-only | rule `.md` + `SKILL.md` | <https://www.jetbrains.com/help/ai-assistant/configure-project-rules.html> | global install ships the skills only |

## What each adapter contains

```
adapters/<harness>/
  AGENTS.md | GEMINI.md | copilot-instructions.md | CONVENTIONS.md   (as documented above)
  .aider.conf.yml                                                   (aider only)
  rules/ | instructions/                                            (rule entry points)
  skills/ | dotnet-skills/                                           (SKILL.md + references/)
  context/GEMINI.md                                                 (gemini subdirectory context)
```

## Install examples

```bash
# every harness into the current project
./install.sh

# one harness, global
./install.sh --harness claude --global
./install.sh --harness opencode --global

# one harness into another project
./install.sh --harness copilot --project ~/src/my-api

# refresh after updating the skills
./install.sh upgrade --harness all

# remove only what install.sh created
./install.sh uninstall --harness all
```

## Install, upgrade, uninstall

- `install` copies the adapters; an existing file is skipped unless `--force`.
- `upgrade` is `install` with `--force` for every selected harness, then prints
  how many files were refreshed.
- `uninstall` reads the manifest of each managed directory and deletes only the
  files it lists. Directories left empty are pruned. User files inside a target
  are never deleted: they survive and are reported.
- Each managed directory contains a manifest:

  ```json
  {
    "tool": "dotnet-super-skills",
    "version": 1,
    "files": ["skills/dotnet-core/SKILL.md", "..."]
  }
  ```

  The manifest is the only record uninstall trusts: deleting it first makes
  `uninstall` a no-op for that directory (`not installed (no manifest)`).

For Codex and Windsurf the adapter also appends a marked block
(`<!-- dotnet-super-skills:begin -->` ... `:end -->`) to `AGENTS.md`;
uninstall removes just that block.
