#!/usr/bin/env bash
# Install the .NET Super Skills into an agent harness.
#
# Usage:
#   ./install.sh [--harness opencode|claude|codex|cursor|all]
#                [--project DIR | --global] [--force]
#
# Defaults: --harness all --project "$(pwd)"
set -euo pipefail

HARNESS="all"
SCOPE="project"
PROJECT_DIR="$(pwd)"
FORCE=0

usage() {
  sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --harness) HARNESS="${2:?missing value}"; shift 2 ;;
    --project) PROJECT_DIR="${2:?missing value}"; SCOPE="project"; shift 2 ;;
    --global) SCOPE="global"; shift ;;
    --force) FORCE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown option: $1" >&2; usage; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
node "$ROOT/tools/cli.mjs" adapters >/dev/null

copy() {
  local src="$1" dst="$2"
  if [[ -e "$dst" && "$FORCE" -ne 1 ]]; then
    echo "skip (exists, use --force): $dst"
    return 0
  fi
  mkdir -p "$dst"
  cp -R "$src/." "$dst/"
  echo "installed: $dst"
}

install_opencode() {
  local base
  if [[ "$SCOPE" == "global" ]]; then base="${XDG_CONFIG_HOME:-$HOME/.config}/opencode/skills"
  else base="$PROJECT_DIR/.opencode/skills"; fi
  copy "$ROOT/adapters/opencode/skills" "$base"
}

install_claude() {
  local base
  if [[ "$SCOPE" == "global" ]]; then base="$HOME/.claude/skills"
  else base="$PROJECT_DIR/.claude/skills"; fi
  copy "$ROOT/adapters/claude/skills" "$base"
}

install_codex() {
  local base="$PROJECT_DIR/.codex/dotnet-super-skills"
  copy "$ROOT/adapters/codex" "$base"
  local agents="$PROJECT_DIR/AGENTS.md"
  local marker="<!-- dotnet-super-skills:begin -->"
  if [[ -f "$agents" ]] && grep -q "$marker" "$agents"; then
    echo "AGENTS.md already points to the skills"
    return 0
  fi
  {
    echo ""
    echo "$marker"
    echo "## .NET Super Skills"
    echo ""
    echo "For .NET tasks read \`.codex/dotnet-super-skills/AGENTS.md\` first, then only the matching skill."
    echo "<!-- dotnet-super-skills:end -->"
  } >> "$agents"
  echo "updated: $agents"
}

install_cursor() {
  copy "$ROOT/adapters/cursor/rules" "$PROJECT_DIR/.cursor/rules"
  copy "$ROOT/adapters/cursor/dotnet-skills" "$PROJECT_DIR/.cursor/dotnet-skills"
}

case "$HARNESS" in
  all)
    install_opencode
    install_claude
    install_codex
    install_cursor
    ;;
  opencode) install_opencode ;;
  claude) install_claude ;;
  codex) install_codex ;;
  cursor) install_cursor ;;
  *) echo "unknown harness: $HARNESS" >&2; exit 2 ;;
esac

echo "done ($HARNESS, $SCOPE)"
