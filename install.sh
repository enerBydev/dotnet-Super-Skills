#!/usr/bin/env bash
# Install, upgrade or uninstall the .NET Super Skills in an agent harness.
#
# Usage:
#   ./install.sh [install|upgrade|uninstall]
#                [--harness opencode|claude|codex|cursor|cline|roo|continue|
#                          windsurf|copilot|gemini|aider|jetbrains|all]
#                [--project DIR | --global] [--force]
#
# install    copy the adapters (skips existing files unless --force)
# upgrade    reinstall with --force and print a summary
# uninstall  remove only what install.sh created (tracked in a manifest)
#
# Defaults: command install, --harness all, --project "$(pwd)"
# Each managed directory keeps a manifest at .dotnet-super-skills.json:
# uninstall deletes only the files it lists (never user files) and the
# directories that became empty. User files inside a target survive and are
# reported. Harnesses without a documented global path are project-only.
set -euo pipefail

COMMAND="install"
HARNESS="all"
SCOPE="project"
PROJECT_DIR="$(pwd)"
FORCE=0

usage() {
  sed -n '2,18p' "$0" | sed 's/^# \{0,1\}//'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    install|upgrade|uninstall) COMMAND="$1"; shift ;;
    --harness) HARNESS="${2:?missing value}"; shift 2 ;;
    --project) PROJECT_DIR="${2:?missing value}"; SCOPE="project"; shift 2 ;;
    --global) SCOPE="global"; shift ;;
    --force) FORCE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MANIFEST_NAME=".dotnet-super-skills.json"
MARKER_BEGIN="<!-- dotnet-super-skills:begin -->"
MARKER_END="<!-- dotnet-super-skills:end -->"
ALL_HARNESSES=(opencode claude codex cursor cline roo continue windsurf copilot gemini aider jetbrains)
INSTALLED=0
SKIPPED=0
REMOVED=0
REPORTED=()
TARGET_ROOT=""
PENDING=""

if [[ "$COMMAND" != "uninstall" ]]; then
  # Force the package root: the generator resolves the repo from cwd and
  # deletes/replaces adapters/, so running it from a user project must never
  # happen (it would fail, or worse, clobber the user's adapters/ tree).
  (cd "$ROOT" && node "$ROOT/tools/cli.mjs" adapters >/dev/null)
fi

# --- manifest --------------------------------------------------------------

json_escape() {
  local s="$1"
  s="${s//\\/\\\\}"
  s="${s//\"/\\\"}"
  printf '%s' "$s"
}

# track <rel>: remember a file this tool created under TARGET_ROOT.
track() {
  printf '%s\n' "$1" >>"$PENDING"
}

# Merge pending entries into <root>/.dotnet-super-skills.json (one path per
# line inside the JSON, so uninstall reads it with sed, no JSON parser).
flush_manifest() {
  local root="$1" manifest="$1/$MANIFEST_NAME" all="$1/.dss-all.$$" line total n=0
  [[ -f "$PENDING" ]] || return 0
  if [[ -f "$manifest" ]]; then sed -n 's/^    "\(.*\)",\{0,1\}$/\1/p' "$manifest" >"$all"; else : >"$all"; fi
  cat "$PENDING" >>"$all"
  awk '!seen[$0]++' "$all" >"$all.u" && mv "$all.u" "$all"
  {
    printf '{\n  "tool": "dotnet-super-skills",\n  "version": 1,\n  "files": [\n'
    total=$(wc -l <"$all" | tr -d ' ')
    while IFS= read -r line; do
      n=$((n + 1))
      if [[ "$n" -lt "$total" ]]; then printf '    "%s",\n' "$(json_escape "$line")"; else printf '    "%s"\n' "$(json_escape "$line")"; fi
    done <"$all"
    printf '  ]\n}\n'
  } >"$manifest"
  rm -f "$PENDING" "$all"
}

# --- install ---------------------------------------------------------------

# install_file <src> <rel>: copy src to TARGET_ROOT/rel (rel may start with ../).
install_file() {
  local src="$1" rel="$2" dst
  dst="$TARGET_ROOT/$2"
  if [[ -e "$dst" && "$FORCE" -ne 1 ]]; then
    echo "skip (exists, use --force): $dst"
    SKIPPED=$((SKIPPED + 1))
    return 0
  fi
  mkdir -p "$(dirname "$dst")"
  cp "$src" "$dst"
  track "$rel"
  INSTALLED=$((INSTALLED + 1))
}

# install_tree <src> <relbase>: install every file of src under TARGET_ROOT/relbase.
install_tree() {
  local src="$1" base="$2" file rel
  if [[ ! -d "$src" ]]; then
    echo "missing adapter: $src" >&2
    exit 1
  fi
  while IFS= read -r -d '' file; do
    rel="$base${file#"$src"/}"
    install_file "$file" "$rel"
  done < <(find "$src" -type f -print0 | sort -z)
  echo "installed: $TARGET_ROOT/${base%/}"
}

# append_block <file> <block>: add a marked block to a shared file.
append_block() {
  local file="$1" block="$2"
  if [[ -f "$file" ]] && grep -qF "$MARKER_BEGIN" "$file"; then
    echo "already points to the skills: $file"
    return 0
  fi
  mkdir -p "$(dirname "$file")"
  {
    if [[ -s "$file" ]]; then echo ""; fi
    printf '%s\n' "$MARKER_BEGIN"
    printf '%s\n' "$block"
    printf '%s\n' "$MARKER_END"
  } >>"$file"
  echo "updated: $file"
}

# --- uninstall -------------------------------------------------------------

# prune <rel>: remove the directories of rel that became empty.
prune() {
  local dir
  dir="$(dirname "$1")"
  while [[ "$dir" != "." && "$dir" != "/" && "$dir" != ..* ]]; do
    rmdir "$TARGET_ROOT/$dir" 2>/dev/null || return 0
    dir="$(dirname "$dir")"
  done
}

# remove_manifest <root>: delete only what the manifest lists.
remove_manifest() {
  local root="$1" manifest="$1/$MANIFEST_NAME" rel file kept
  if [[ ! -f "$manifest" ]]; then
    REPORTED+=("not installed (no manifest): $root")
    return 0
  fi
  TARGET_ROOT="$root"
  while IFS= read -r rel; do
    [[ -n "$rel" ]] || continue
    file="$root/$rel"
    if [[ -f "$file" ]]; then
      rm -f "$file"
      REMOVED=$((REMOVED + 1))
      prune "$rel"
    fi
  done < <(sed -n 's/^    "\(.*\)",\{0,1\}$/\1/p' "$manifest")
  rm -f "$manifest"
  echo "uninstalled: $root"
  kept="$(find "$root" -type f 2>/dev/null | wc -l | tr -d ' ')"
  if [[ "$kept" -gt 0 ]]; then
    REPORTED+=("kept $kept file(s) not installed by this tool in $root")
  fi
}

# remove_block <file>: strip only the marked block.
remove_block() {
  local file="$1" tmp
  [[ -f "$file" ]] || return 0
  grep -qF "$MARKER_BEGIN" "$file" || return 0
  tmp="$file.dss-tmp"
  awk -v begin="$MARKER_BEGIN" -v end="$MARKER_END" '
    $0 == begin { skip = 1; next }
    $0 == end { skip = 0; next }
    !skip { print }
  ' "$file" >"$tmp"
  mv "$tmp" "$file"
  # A file that only held our block is ours to delete.
  if [[ ! "$(tr -d '[:space:]' <"$file")" ]]; then
    rm -f "$file"
    echo "removed: $file"
  else
    echo "cleaned: $file"
  fi
}

# --- target roots ----------------------------------------------------------
# Official paths per harness, see docs/public/HARNESSES.md.

root_for() {
  local harness="$1" global=0
  [[ "$SCOPE" == "global" ]] && global=1
  case "$harness" in
    opencode) if [[ "$global" -eq 1 ]]; then TARGET_ROOT="${XDG_CONFIG_HOME:-$HOME/.config}/opencode"; else TARGET_ROOT="$PROJECT_DIR/.opencode"; fi ;;
    claude) if [[ "$global" -eq 1 ]]; then TARGET_ROOT="$HOME/.claude"; else TARGET_ROOT="$PROJECT_DIR/.claude"; fi ;;
    codex) TARGET_ROOT="$PROJECT_DIR/.codex" ;;
    cursor) TARGET_ROOT="$PROJECT_DIR/.cursor" ;;
    cline) if [[ "$global" -eq 1 ]]; then TARGET_ROOT="$HOME/.cline"; else TARGET_ROOT="$PROJECT_DIR/.cline"; fi ;;
    roo) if [[ "$global" -eq 1 ]]; then TARGET_ROOT="$HOME/.roo"; else TARGET_ROOT="$PROJECT_DIR/.roo"; fi ;;
    continue) TARGET_ROOT="$PROJECT_DIR/.continue" ;;
    windsurf) if [[ "$global" -eq 1 ]]; then TARGET_ROOT="$HOME/.codeium/windsurf"; else TARGET_ROOT="$PROJECT_DIR/.windsurf"; fi ;;
    copilot) if [[ "$global" -eq 1 ]]; then TARGET_ROOT="$HOME/.copilot"; else TARGET_ROOT="$PROJECT_DIR/.github"; fi ;;
    gemini) if [[ "$global" -eq 1 ]]; then TARGET_ROOT="$HOME/.gemini"; else TARGET_ROOT="$PROJECT_DIR/.gemini"; fi ;;
    aider) if [[ "$global" -eq 1 ]]; then TARGET_ROOT="$HOME/.aider"; else TARGET_ROOT="$PROJECT_DIR/.aider"; fi ;;
    jetbrains) TARGET_ROOT="$PROJECT_DIR/.aiassistant" ;;
  esac
  PENDING="$TARGET_ROOT/.dss-pending.$$"
}

# --- per-harness install ---------------------------------------------------

install_opencode() {
  root_for opencode
  install_tree "$ROOT/adapters/opencode/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_claude() {
  root_for claude
  install_tree "$ROOT/adapters/claude/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_codex() {
  root_for codex
  install_tree "$ROOT/adapters/codex/dotnet-skills" "dotnet-super-skills/dotnet-skills/"
  install_file "$ROOT/adapters/codex/AGENTS.md" "dotnet-super-skills/AGENTS.md"
  flush_manifest "$TARGET_ROOT"
  append_block "$PROJECT_DIR/AGENTS.md" "## .NET Super Skills

For .NET tasks read \`.codex/dotnet-super-skills/AGENTS.md\` first, then only the matching skill."
}

install_cursor() {
  root_for cursor
  install_tree "$ROOT/adapters/cursor/rules" "rules/"
  install_tree "$ROOT/adapters/cursor/dotnet-skills" "dotnet-skills/"
  flush_manifest "$TARGET_ROOT"
}

install_cline() {
  root_for cline
  install_tree "$ROOT/adapters/cline/rules" "rules/"
  install_tree "$ROOT/adapters/cline/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_roo() {
  root_for roo
  install_tree "$ROOT/adapters/roo/rules" "rules/"
  install_tree "$ROOT/adapters/roo/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_continue() {
  root_for continue
  install_tree "$ROOT/adapters/continue/rules" "rules/"
  install_tree "$ROOT/adapters/continue/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_windsurf() {
  root_for windsurf
  if [[ "$SCOPE" == "global" ]]; then
    # Global rules are one always-on file, capped at 6k chars by Windsurf.
    install_file "$ROOT/adapters/windsurf/AGENTS.md" "memories/global_rules.md"
  else
    install_tree "$ROOT/adapters/windsurf/rules" "rules/"
    install_file "$ROOT/adapters/windsurf/AGENTS.md" "AGENTS.md"
  fi
  install_tree "$ROOT/adapters/windsurf/skills" "dotnet-skills/"
  flush_manifest "$TARGET_ROOT"
}

install_copilot() {
  root_for copilot
  install_tree "$ROOT/adapters/copilot/instructions" "instructions/"
  install_tree "$ROOT/adapters/copilot/skills" "skills/"
  install_file "$ROOT/adapters/copilot/copilot-instructions.md" "copilot-instructions.md"
  flush_manifest "$TARGET_ROOT"
}

install_gemini() {
  root_for gemini
  if [[ "$SCOPE" == "global" ]]; then install_file "$ROOT/adapters/gemini/GEMINI.md" "GEMINI.md"
  else install_file "$ROOT/adapters/gemini/GEMINI.md" "../GEMINI.md"; fi
  install_tree "$ROOT/adapters/gemini/context" "context/"
  install_tree "$ROOT/adapters/gemini/skills" "dotnet-skills/"
  flush_manifest "$TARGET_ROOT"
}

install_aider() {
  root_for aider
  install_tree "$ROOT/adapters/aider/dotnet-skills" "dotnet-skills/"
  install_file "$ROOT/adapters/aider/CONVENTIONS.md" "CONVENTIONS.md"
  install_file "$ROOT/adapters/aider/.aider.conf.yml" "../.aider.conf.yml"
  flush_manifest "$TARGET_ROOT"
}

install_jetbrains() {
  root_for jetbrains
  install_tree "$ROOT/adapters/jetbrains/rules" "rules/"
  install_tree "$ROOT/adapters/jetbrains/skills" "dotnet-skills/"
  flush_manifest "$TARGET_ROOT"
}

# --- dispatch --------------------------------------------------------------

harnesses() {
  if [[ "$HARNESS" == "all" ]]; then
    printf '%s\n' "${ALL_HARNESSES[@]}"
    return
  fi
  local known=0 harness
  for harness in "${ALL_HARNESSES[@]}"; do [[ "$harness" == "$HARNESS" ]] && known=1; done
  if [[ "$known" -ne 1 ]]; then echo "unknown harness: $HARNESS" >&2; exit 2; fi
  printf '%s\n' "$HARNESS"
}

for harness in $(harnesses); do
  if [[ "$COMMAND" == "uninstall" ]]; then
    root_for "$harness"
    remove_manifest "$TARGET_ROOT"
    [[ "$harness" == "codex" ]] && remove_block "$PROJECT_DIR/AGENTS.md"
  else
    [[ "$COMMAND" == "upgrade" ]] && FORCE=1
    "install_$harness"
  fi
done

case "$COMMAND" in
  install) echo "done ($HARNESS, $SCOPE): $INSTALLED installed, $SKIPPED skipped" ;;
  upgrade) echo "upgraded ($HARNESS, $SCOPE): $INSTALLED file(s) refreshed, $SKIPPED skipped" ;;
  uninstall)
    echo "uninstalled ($HARNESS, $SCOPE): $REMOVED file(s) removed"
    for line in "${REPORTED[@]}"; do echo "  $line"; done
    ;;
esac
