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
# Each harness keeps a manifest at <root>/.dotnet-super-skills.json. Uninstall
# deletes only files this tool created. A file that already existed is never
# deleted: it is skipped, or (with --force) backed up to <file>.backup and
# recorded as user-owned. Harnesses without a documented global location are
# project-only: --global is refused for them, never silently written to $PWD.
set -euo pipefail

COMMAND="install"
HARNESS="all"
SCOPE="project"
PROJECT_DIR="$(pwd)"
FORCE=0

usage() {
  sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'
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
GLOBAL_HARNESSES=(opencode claude cline roo windsurf copilot gemini aider)
INSTALLED=0
SKIPPED=0
BACKED_UP=0
REMOVED=0
REPORTED=()
TARGET_ROOT=""
BASE_DIR=""
ALLOWED=""
MANIFEST_ROOT=""
MANIFEST_OWNERS=""

# Generate adapters/ once, lazily, only when something is installed. Never for
# uninstall, and never from the caller's cwd (see the cd below).
ADAPTERS_READY=0
ensure_adapters() {
  [[ "$ADAPTERS_READY" -eq 1 ]] && return 0
  # Force the package root: the generator resolves the repo from cwd and
  # deletes/replaces adapters/, so running it from a user project must never
  # happen (it would fail, or worse, clobber the user's adapters/ tree).
  (cd "$ROOT" && node "$ROOT/tools/cli.mjs" adapters >/dev/null)
  ADAPTERS_READY=1
}

# --- manifest --------------------------------------------------------------
# Manifest JSON (read/written with node, the only runtime dependency):
#   { "tool": "dotnet-super-skills", "version": 2, "base": ".",
#     "files": ["path", ...],       # created here: removed on uninstall
#     "userFiles": ["path", ...] }  # pre-existed: backed up, never removed
# Paths are relative to BASE_DIR (usually the managed root itself).

# track <rel>: remember a file this tool created.
track() {
  printf '%s\n' "$1" >>"$PENDING"
}

# track_user <rel>: remember a pre-existing file.
track_user() {
  printf '%s\n' "$1" >>"$PENDING_USER"
}

# prepare_ownership <root>: parse the manifest once into OWNERS (kind<TAB>path
# lines). Runs in the main shell, so the result survives for every file.
prepare_ownership() {
  local manifest="$1/$MANIFEST_NAME"
  MANIFEST_ROOT="$1"
  MANIFEST_OWNERS="$1/.dss-owners.$$"
  : >"$MANIFEST_OWNERS"
  if [[ -f "$manifest" ]]; then
    node - "$manifest" >>"$MANIFEST_OWNERS" <<'NODE'
const { readFileSync } = require('node:fs');
const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
for (const path of data.files ?? []) console.log(`ours\t${path}`);
for (const path of data.userFiles ?? []) console.log(`user\t${path}`);
NODE
  fi
  OWNERS="$(<"$MANIFEST_OWNERS")"
}

# manifest_kind <rel>: prints ours | user | none. Pure bash: OWNERS was parsed
# once per root by prepare_ownership (a $(...) call would lose the cache).
manifest_kind() {
  local rel="$1" entry kind=""
  while IFS= read -r entry; do
    if [[ "${entry#*$'\t'}" == "$rel" ]]; then kind="${entry%%$'\t'*}"; break; fi
  done <<<"$OWNERS" || true
  if [[ -z "$kind" && -f "$PENDING" ]] && grep -Fxq -- "$rel" "$PENDING"; then kind=ours; fi
  if [[ -z "$kind" && -f "$PENDING_USER" ]] && grep -Fxq -- "$rel" "$PENDING_USER"; then kind=user; fi
  echo "${kind:-none}"
}

# flush_manifest <root>: merge pending entries into the root's manifest.
flush_manifest() {
  local root="$1" manifest="$1/$MANIFEST_NAME"
  [[ -f "$PENDING" || -f "$PENDING_USER" ]] || return 0
  node - "$manifest" "$PENDING" "$PENDING_USER" "$BASE_REL" <<'NODE'
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const [manifest, pending, pendingUser, base] = process.argv.slice(2);
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean) : []);
let data = { tool: 'dotnet-super-skills', version: 2, base, files: [], userFiles: [] };
if (existsSync(manifest)) {
  try {
    data = { ...data, ...JSON.parse(readFileSync(manifest, 'utf8')) };
  } catch (error) {
    console.error(`install.sh: corrupt manifest ${manifest}: ${error.message}`);
    process.exit(1);
  }
}
const user = new Set([...(data.userFiles ?? []), ...read(pendingUser)]);
const files = new Set([...(data.files ?? []), ...read(pending)]);
for (const path of user) files.delete(path); // pre-existing always wins: never claimed
writeFileSync(manifest, `${JSON.stringify({ tool: 'dotnet-super-skills', version: 2, base, files: [...files].sort(), userFiles: [...user].sort() }, null, 2)}\n`);
NODE
  rm -f "$PENDING" "$PENDING_USER"
}

# --- install ---------------------------------------------------------------

# backup <file>: keep the user's original next to it before overwriting.
backup() {
  local file="$1" candidate="$1.backup" n=1
  while [[ -e "$candidate" ]]; do candidate="$1.backup.$n"; n=$((n + 1)); done
  cp -p "$file" "$candidate"
  echo "backed up: $file -> $candidate"
  BACKED_UP=$((BACKED_UP + 1))
}

# install_file <src> <rel>: copy src to BASE_DIR/rel, tracking ownership.
install_file() {
  local src="$1" rel="$2" dst kind
  dst="$BASE_DIR/$rel"
  if [[ -e "$dst" ]]; then
    kind="$(manifest_kind "$rel")"
    if [[ "$kind" == "user" ]]; then
      # Pre-existing user file: never overwritten silently. A backup is made
      # fresh on every --force run (the old one is never reused), and it stays
      # user-owned forever: uninstall will keep it.
      if [[ "$FORCE" -ne 1 ]]; then
        echo "skip (user file, use --force): $dst"
        SKIPPED=$((SKIPPED + 1))
        return 0
      fi
      backup "$dst"
    elif [[ -e "$dst" && "$FORCE" -ne 1 ]]; then
      echo "skip (exists, use --force): $dst"
      SKIPPED=$((SKIPPED + 1))
      return 0
    elif [[ "$kind" != "ours" ]]; then
      backup "$dst"
      track_user "$rel"
    fi
  else
    track "$rel"
  fi
  mkdir -p "$(dirname "$dst")"
  cp "$src" "$dst"
  INSTALLED=$((INSTALLED + 1))
}

# install_tree <src> <relbase>: install every file of src under BASE_DIR/relbase.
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
  echo "installed: $BASE_DIR/${base%/}"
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

# prune <rel>: remove now-empty directories of rel, never BASE_DIR itself.
prune() {
  local dir
  dir="$(dirname "$1")"
  while [[ "$dir" != "." && "$dir" != "/" ]]; do
    rmdir "$BASE_DIR/$dir" 2>/dev/null || return 0
    dir="$(dirname "$dir")"
  done
}

# resolve_path <path> [links]: print path with symlinks resolved, like
# `realpath -m` (which is GNU-only: BSD/macOS realpath has no -m, and older
# macOS has no realpath at all). Pure bash, so it also works on macOS bash 3.2.
# Missing components are kept lexically (that is what -m means), and a symlink
# is followed before `..` is applied to the result, exactly like realpath.
# Symlink policy: every existing component is resolved; a loop is cut after
# 40 hops and the remaining path is kept as-is (realpath gives up the same way).
resolve_path() {
  local path="$1" links="${2:-0}" resolved todo part next target
  if [[ "$path" == /* ]]; then resolved="/"; else resolved="$(pwd -P)"; fi
  todo="${path#/}"
  while [[ -n "$todo" ]]; do
    part="${todo%%/*}"
    if [[ "$todo" == */* ]]; then todo="${todo#*/}"; else todo=""; fi
    if [[ -z "$part" || "$part" == "." ]]; then continue; fi
    if [[ "$part" == ".." ]]; then
      resolved="${resolved%/*}"
      [[ -n "$resolved" ]] || resolved="/"
      continue
    fi
    next="${resolved%/}/$part"
    if [[ -L "$next" && "$links" -lt 40 ]]; then
      target="$(readlink "$next")"
      if [[ "$target" != /* ]]; then target="${resolved%/}/$target"; fi
      resolved="$(resolve_path "$target${todo:+/$todo}" $((links + 1)))"
      todo=""
      continue
    fi
    resolved="$next"
  done
  printf '%s\n' "${resolved:-/}"
}

# remove_manifest <root>: delete only what the manifest lists as ours.
# Entries are validated first: relative, no `..`, resolving inside BASE_DIR
# (symlinks resolved), and inside an allowed prefix. A tampered manifest
# cannot make uninstall delete anything outside the managed locations.
# Never writes: it only removes the owner/pending scratch files of earlier runs
# and prunes the root when it ends empty.
remove_manifest() {
  local root="$1" manifest="$1/$MANIFEST_NAME" real_base entries entry file candidate real_file kept prefix ok
  if [[ ! -d "$root" || ! -f "$manifest" ]]; then
    REPORTED+=("not installed (no manifest): $root")
    if [[ -d "$root" ]]; then
      rm -f "$root"/.dss-owners.* "$root"/.dss-pending.*
      rmdir "$root" 2>/dev/null || true
    fi
    return 0
  fi
  real_base="$(resolve_path "$BASE_DIR")"
  entries="$(node - "$manifest" <<'NODE'
const { readFileSync } = require('node:fs');
const data = JSON.parse(readFileSync(process.argv[2], 'utf8'));
// Only the manifest format this version wrote is trusted: an old or foreign
// format is reported and nothing is deleted.
if (data.tool !== 'dotnet-super-skills' || data.version !== 2) {
  console.log(`unsupported\t${data.tool ?? '?'} v${data.version ?? '?'}`);
  process.exit(0);
}
const clean = (path) => typeof path === 'string' && path.length > 0 && !/[\n\r\t]/.test(path);
for (const [kind, list] of [['ours', data.files], ['user', data.userFiles]]) {
  for (const path of Array.isArray(list) ? list : []) {
    console.log(clean(path) ? `${kind}\t${path}` : `bad\t${JSON.stringify(path)}`);
  }
}
NODE
)"
  local unsupported=0
  while IFS=$'\t' read -r entry file; do
    [[ -n "$file" ]] || continue
    if [[ "$entry" == "unsupported" ]]; then
      REPORTED+=("unsupported manifest format $file, nothing removed: $manifest")
      unsupported=1
      continue
    fi
    if [[ "$entry" == "bad" ]]; then
      REPORTED+=("ignored invalid manifest entry: $file")
      continue
    fi
    candidate="$BASE_DIR/$file"
    if [[ "$file" == /* || "/$file/" == */../* ]]; then
      REPORTED+=("ignored unsafe manifest entry: $file")
      continue
    fi
    real_file="$(resolve_path "$candidate")"
    if [[ "$real_file" != "$real_base/"* ]]; then
      REPORTED+=("ignored unsafe manifest entry: $file")
      continue
    fi
    if [[ -n "$ALLOWED" ]]; then
      ok=0
      for prefix in $ALLOWED; do
        # Segment boundary: a directory prefix must be followed by more path,
        # a file prefix must match exactly (GEMINI.md.orig is not GEMINI.md).
        if [[ "$prefix" == */ ]]; then [[ "$file" == "$prefix"* ]] && ok=1
        else [[ "$file" == "$prefix" ]] && ok=1; fi
      done
      if [[ "$ok" -ne 1 ]]; then
        REPORTED+=("ignored out-of-scope manifest entry: $file")
        continue
      fi
    fi
    if [[ "$entry" == "user" ]]; then
      if [[ -e "$candidate" ]]; then
        local note="kept user file: $candidate"
        if [[ -d "$candidate" ]]; then :; elif compgen -G "$candidate.backup*" >/dev/null; then note="$note (backup: $(compgen -G "$candidate.backup*" | tail -n 1))"; fi
        REPORTED+=("$note")
      fi
      continue
    fi
    if [[ -f "$candidate" ]]; then
      rm -f "$candidate"
      REMOVED=$((REMOVED + 1))
      prune "$file"
    fi
  done <<<"$entries"
  rm -f "$root"/.dss-pending.* "$root"/.dss-owners.* "$MANIFEST_OWNERS"
  if [[ "$unsupported" -eq 1 ]]; then
    # Old/foreign format: keep the manifest for a human to inspect.
    echo "left in place: $root"
    return 0
  fi
  rm -f "$manifest"
  echo "uninstalled: $root"
  kept="$(find "$root" -type f 2>/dev/null | wc -l | tr -d ' ')"
  if [[ "$kept" -gt 0 ]]; then REPORTED+=("kept $kept file(s) not installed by this tool in $root"); fi
  # The managed root itself is pruned when empty (never the project/home dir).
  if [[ "$root" != "$PROJECT_DIR" && "$root" != "$HOME" ]]; then rmdir "$root" 2>/dev/null || true; fi
  # Prune empty parents of the root (e.g. .github/ after its managed files),
  # never the project or home directory themselves.
  local dir
  dir="$(dirname "$root")"
  while [[ "$dir" != "$BASE_DIR" && "$dir" != "$PROJECT_DIR" && "$dir" != "$HOME" && "$dir" != "/" && "$dir" != "." ]]; do
    rmdir "$dir" 2>/dev/null || break
    dir="$(dirname "$dir")"
  done
}

# remove_block <file>: strip only a complete marked block. A begin marker
# without its end marker is left untouched: the user's text after it is safe.
remove_block() {
  local file="$1" tmp="$1.dss-tmp"
  [[ -f "$file" ]] || return 0
  grep -qF "$MARKER_BEGIN" "$file" || return 0
  if ! awk -v begin="$MARKER_BEGIN" -v end="$MARKER_END" '
    $0 == begin { inside = 1; next }
    $0 == end { inside = 0; closed = 1; next }
    !inside { print }
    END { exit closed ? 0 : 3 }
  ' "$file" >"$tmp"; then
    rm -f "$tmp"
    echo "malformed block (begin without end), left untouched: $file" >&2
    REPORTED+=("left malformed block untouched: $file")
    return 0
  fi
  mv "$tmp" "$file"
  if [[ ! "$(tr -d '[:space:]' <"$file")" ]]; then
    rm -f "$file"
    echo "removed: $file"
  else
    echo "cleaned: $file"
  fi
}

# --- target roots ----------------------------------------------------------
# Official paths per harness, see docs/public/HARNESSES.md. BASE_DIR is where
# the manifest paths are relative to (usually the managed root); ALLOWED
# restricts uninstall to the paths this tool may own.

root_for() {
  local harness="$1" global=0
  [[ "$SCOPE" == "global" ]] && global=1
  TARGET_ROOT=""
  BASE_DIR=""
  BASE_REL="."
  ALLOWED=""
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
    gemini)
      if [[ "$global" -eq 1 ]]; then TARGET_ROOT="$HOME/.gemini"; BASE_DIR="$HOME"; BASE_REL=".."; ALLOWED="GEMINI.md .gemini/"
      else TARGET_ROOT="$PROJECT_DIR/.gemini"; BASE_DIR="$PROJECT_DIR"; BASE_REL=".."; ALLOWED="GEMINI.md .gemini/"; fi ;;
    aider)
      if [[ "$global" -eq 1 ]]; then TARGET_ROOT="$HOME/.aider"; BASE_DIR="$HOME"; BASE_REL=".."; ALLOWED=".aider.conf.yml .aider/"
      else TARGET_ROOT="$PROJECT_DIR/.aider"; BASE_DIR="$PROJECT_DIR"; BASE_REL=".."; ALLOWED=".aider.conf.yml .aider/"; fi ;;
    jetbrains) TARGET_ROOT="$PROJECT_DIR/.aiassistant" ;;
  esac
  if [[ -z "$BASE_DIR" || "$BASE_DIR" == "$TARGET_ROOT" ]]; then BASE_DIR="$TARGET_ROOT"; fi
  # Guard against a stale BASE_DIR from another harness.
  case "$harness" in
    gemini|aider) ;;
    *) BASE_DIR="$TARGET_ROOT" ;;
  esac
  PENDING="$TARGET_ROOT/.dss-pending.$$"
  PENDING_USER="$TARGET_ROOT/.dss-pending-user.$$"
  if [[ "$COMMAND" == "uninstall" ]]; then
    # Uninstall must not create anything: no root, no owner index. It still
    # loads the existing manifest so remove_manifest can validate its base.
    MANIFEST_ROOT=""
    OWNERS=""
    MANIFEST_OWNERS="$TARGET_ROOT/.dss-owners.$$"
  else
    mkdir -p "$TARGET_ROOT"
    prepare_ownership "$TARGET_ROOT"
  fi
}

# --- per-harness install ---------------------------------------------------

install_opencode() {
  root_for opencode
  ensure_adapters
  install_tree "$ROOT/adapters/opencode/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_claude() {
  root_for claude
  ensure_adapters
  install_tree "$ROOT/adapters/claude/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_codex() {
  root_for codex
  ensure_adapters
  install_tree "$ROOT/adapters/codex/dotnet-skills" "dotnet-super-skills/dotnet-skills/"
  install_file "$ROOT/adapters/codex/AGENTS.md" "dotnet-super-skills/AGENTS.md"
  flush_manifest "$TARGET_ROOT"
  append_block "$PROJECT_DIR/AGENTS.md" "## .NET Super Skills

For .NET tasks read \`.codex/dotnet-super-skills/AGENTS.md\` first, then only the matching skill."
}

install_cursor() {
  root_for cursor
  ensure_adapters
  install_tree "$ROOT/adapters/cursor/rules" "rules/"
  install_tree "$ROOT/adapters/cursor/dotnet-skills" "dotnet-skills/"
  flush_manifest "$TARGET_ROOT"
}

install_cline() {
  root_for cline
  ensure_adapters
  install_tree "$ROOT/adapters/cline/rules" "rules/"
  install_tree "$ROOT/adapters/cline/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_roo() {
  root_for roo
  ensure_adapters
  install_tree "$ROOT/adapters/roo/rules" "rules/"
  install_tree "$ROOT/adapters/roo/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_continue() {
  root_for continue
  ensure_adapters
  install_tree "$ROOT/adapters/continue/rules" "rules/"
  install_tree "$ROOT/adapters/continue/skills" "skills/"
  flush_manifest "$TARGET_ROOT"
}

install_windsurf() {
  root_for windsurf
  ensure_adapters
  if [[ "$SCOPE" == "global" ]]; then
    install_file "$ROOT/adapters/windsurf/global_rules.md" "memories/global_rules.md"
  else
    install_tree "$ROOT/adapters/windsurf/rules" "rules/"
    install_file "$ROOT/adapters/windsurf/AGENTS.md" "AGENTS.md"
  fi
  install_tree "$ROOT/adapters/windsurf/skills" "dotnet-skills/"
  flush_manifest "$TARGET_ROOT"
}

install_copilot() {
  root_for copilot
  ensure_adapters
  install_tree "$ROOT/adapters/copilot/instructions" "instructions/"
  install_tree "$ROOT/adapters/copilot/skills" "skills/"
  install_file "$ROOT/adapters/copilot/copilot-instructions.md" "copilot-instructions.md"
  flush_manifest "$TARGET_ROOT"
}

install_gemini() {
  root_for gemini
  ensure_adapters
  if [[ "$SCOPE" == "global" ]]; then
    install_file "$ROOT/adapters/gemini/GEMINI.global.md" ".gemini/GEMINI.md"
    install_tree "$ROOT/adapters/gemini/skills" ".gemini/dotnet-skills/"
    install_tree "$ROOT/adapters/gemini/context" ".gemini/context/"
  else
    install_file "$ROOT/adapters/gemini/GEMINI.md" "GEMINI.md"
    install_tree "$ROOT/adapters/gemini/skills" ".gemini/dotnet-skills/"
    install_tree "$ROOT/adapters/gemini/context" ".gemini/context/"
  fi
  flush_manifest "$TARGET_ROOT"
}

install_aider() {
  root_for aider
  ensure_adapters
  install_tree "$ROOT/adapters/aider/dotnet-skills" ".aider/dotnet-skills/"
  install_file "$ROOT/adapters/aider/CONVENTIONS.md" ".aider/CONVENTIONS.md"
  install_file "$ROOT/adapters/aider/.aider.conf.yml" ".aider.conf.yml"
  flush_manifest "$TARGET_ROOT"
}

install_jetbrains() {
  root_for jetbrains
  ensure_adapters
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

SELECTED="$(harnesses)"

# --global must not silently write into $PWD for project-only harnesses.
if [[ "$SCOPE" == "global" ]]; then
  for harness in $SELECTED; do
    supported=0
    for global_harness in "${GLOBAL_HARNESSES[@]}"; do [[ "$global_harness" == "$harness" ]] && supported=1; done
    if [[ "$supported" -ne 1 ]]; then
      if [[ "$HARNESS" == "all" ]]; then
        echo "warning: $harness has no documented global location, skipped (use --project DIR)" >&2
        SELECTED="$(printf '%s\n' $SELECTED | grep -vx "$harness" || true)"
      else
        echo "harness $harness has no documented global location (project-only): use --project DIR" >&2
        exit 2
      fi
    fi
  done
fi

for harness in $SELECTED; do
  if [[ "$COMMAND" == "uninstall" ]]; then
    root_for "$harness"
    remove_manifest "$TARGET_ROOT"
    if [[ "$harness" == "codex" ]]; then remove_block "$PROJECT_DIR/AGENTS.md"; fi
  else
    [[ "$COMMAND" == "upgrade" ]] && FORCE=1
    "install_$harness"
  fi
done

case "$COMMAND" in
  install) echo "done ($HARNESS, $SCOPE): $INSTALLED installed, $SKIPPED skipped" ;;
  upgrade) echo "upgraded ($HARNESS, $SCOPE): $INSTALLED file(s) refreshed, $BACKED_UP backed up, $SKIPPED skipped" ;;
  uninstall)
    echo "uninstalled ($HARNESS, $SCOPE): $REMOVED file(s) removed"
    # Bash 3.2 (macOS) treats an empty array expansion as unbound under
    # set -u (fixed in bash 4.4): only expand it when it has elements.
    for line in ${REPORTED[@]+"${REPORTED[@]}"}; do echo "  $line"; done
    ;;
esac
