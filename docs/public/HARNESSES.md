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

Entry-point links are relative to the file that contains them, so they resolve
after install (enforced by `test/install.test.mjs`). The full tree is the
[Agent Skills](https://agentskills.io) shape (`name` + `description`
frontmatter), except OpenCode, which also carries `id`.

## Matrix

Paths are relative to the project root unless marked global. `$HOME` is the
user home on the install machine. "project-only" means the vendor documents no
global location: `--global` is refused for that harness (never silently written
to the current directory).

| Harness | Project path | Global path | Format | Official source | Notes |
| --- | --- | --- | --- | --- | --- |
| OpenCode | `.opencode/skills/` | `${XDG_CONFIG_HOME:-$HOME/.config}/opencode/skills/` | `SKILL.md` (`id`, `name`, `description`) | this repo (existing adapter) | no separate rule file |
| Claude Code | `.claude/skills/` | `~/.claude/skills/` | `SKILL.md` (`name`, `description`) | this repo (existing adapter) | no separate rule file |
| Codex | `.codex/dotnet-super-skills/` + `AGENTS.md` block | project-only | `AGENTS.md` + skill tree | this repo (existing adapter) | marked block in `AGENTS.md` |
| Cursor | `.cursor/rules/` + `.cursor/dotnet-skills/` | project-only | `.mdc` (`description`, `globs`, `alwaysApply`) | <https://cursor.com/docs/context/rules> | rules are `.mdc`, plain `.md` is ignored |
| Cline | `.clinerules/` + `.cline/skills/` | `~/.cline/rules/` + `~/.cline/skills/` | rule `.md` + `SKILL.md` | <https://docs.cline.bot/customization/cline-rules>, <https://docs.cline.bot/features/skills> | Cline also reads `.cline/rules/` |
| Roo Code | `.roo/rules/` + `.roo/skills/` | `~/.roo/rules/` + `~/.roo/skills/` | rule `.md` + `SKILL.md` | <https://docs.roocode.com/features/custom-instructions>, <https://docs.roocode.com/features/skills> | project overrides global |
| Continue | `.continue/rules/` + `.continue/skills/` | project-only | rule `.md` (`name`) + `SKILL.md` | <https://docs.continue.dev/customize/deep-dives/rules>, <https://docs.continue.dev/reference> | rules support `globs`, `alwaysApply` |
| Windsurf | `.windsurf/rules/` + `.windsurf/AGENTS.md` + `.windsurf/dotnet-skills/` | `~/.codeium/windsurf/memories/global_rules.md` + `~/.codeium/windsurf/dotnet-skills/` | rule `.md` (`trigger`) + `AGENTS.md` + `SKILL.md` | <https://docs.windsurf.com/windsurf/cascade/memories> | global rules file capped at 6,000 chars, each rule at 12,000 |
| GitHub Copilot | `.github/instructions/` + `.github/skills/` + `.github/copilot-instructions.md` | `~/.copilot/instructions/` + `~/.copilot/skills/` + `~/.copilot/copilot-instructions.md` | `.instructions.md` (`applyTo`) + `SKILL.md` | <https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions>, <https://code.visualstudio.com/docs/agents/reference/agent-skills-reference> | repo-wide file is `copilot-instructions.md` |
| Gemini CLI | `GEMINI.md` + `.gemini/context/GEMINI.md` + `.gemini/dotnet-skills/` | `~/.gemini/GEMINI.md` + `~/.gemini/dotnet-skills/` | `GEMINI.md` (no frontmatter) + `SKILL.md` | <https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/gemini-md.md> | context files load by directory; `@file.md` imports |
| Aider | `.aider.conf.yml` + `.aider/CONVENTIONS.md` + `.aider/dotnet-skills/` | `$HOME/.aider.conf.yml` + `$HOME/.aider/` | `.aider.conf.yml` (`read:`) → `CONVENTIONS.md` + skills | <https://aider.chat/docs/usage/conventions.html>, <https://aider.chat/docs/config/aider_conf.html> | no rule discovery: files must be `read` |
| JetBrains AI Assistant | `.aiassistant/rules/` + `.aiassistant/dotnet-skills/` | project-only | rule `.md` + `SKILL.md` | <https://www.jetbrains.com/help/ai-assistant/configure-project-rules.html> | project rules are project-only |

## What each adapter contains

```
adapters/<harness>/
  AGENTS.md | GEMINI.md | GEMINI.global.md | copilot-instructions.md
  | CONVENTIONS.md | global_rules.md                          (as documented above)
  .aider.conf.yml                                            (aider only)
  rules/ | instructions/                                     (rule entry points)
  skills/                                                    (SKILL.md + references/)
  context/GEMINI.md                                          (gemini subdirectory context)
```

## Install examples

```bash
# every harness into the current project
./install.sh

# one harness, global (only harnesses with a documented global path)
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

- `install` copies the adapters. Existing files are skipped unless `--force`.
- `upgrade` is `install` with `--force` for every selected harness, then prints
  how many files were refreshed and backed up.
- `uninstall` reads the manifest of each managed directory and deletes only the
  files it lists as created by this tool. Directories left empty are pruned.
- Every managed root contains a manifest:

  ```json
  {
    "tool": "dotnet-super-skills",
    "version": 2,
    "base": ".",
    "files": ["skills/dotnet-core/SKILL.md", "..."],
    "userFiles": ["GEMINI.md", "..."]
  }
  ```

  `files` are removed on uninstall; `userFiles` pre-existed and are never
  removed. The manifest is the only record uninstall trusts: deleting it makes
  `uninstall` a no-op for that root (`not installed (no manifest)`).

### Pre-existing user files

A file that already exists is **never overwritten silently or deleted**:

- plain `install` skips it (`skip (exists, use --force)`, or
  `skip (user file, use --force)` once it is recorded as user-owned);
- `upgrade`/`--force` backs it up to a **new** `<file>.backup` (or `.backup.N`,
  never reusing an older backup) and records it as user-owned;
- `uninstall` keeps it and reports `kept user file: <path> (backup: <path>)`.

Uninstall never writes: it creates no directories or scratch files, removes
the leftovers of earlier runs and prunes a managed root that ends empty.

### Safety on uninstall

Manifest entries are validated before anything is deleted: no absolute path,
no `..` segment, the resolved path must stay inside the manifest base
(resolución de symlinks portable, sin `realpath -m`), and inside the locations the harness manages (matched on segment
boundaries, so `GEMINI.md.orig` is not `GEMINI.md`). Invalid entries are
reported and ignored, and a manifest with an unsupported `tool`/`version` is
left in place untouched. A marked `AGENTS.md` block is removed only when both
markers are present: a begin marker without its end leaves the file untouched.
