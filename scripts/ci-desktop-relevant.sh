#!/usr/bin/env bash
set -euo pipefail

# Decide whether a set of changed repository paths affects the native Tauri
# desktop check (`just desktop-check`).
#
# Usage:
#   scripts/ci-desktop-relevant.sh [--stdin-z | --from-git-merge-head] [--github-output FILE]
#
# Prints "true" or "false" to stdout. When --github-output is provided, also
# writes `desktop=<true|false>` to that file.

mode="stdin-lines"
github_output=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --stdin-z)
      mode="stdin-z"
      shift
      ;;
    --from-git-merge-head)
      mode="git-merge-head"
      shift
      ;;
    --github-output)
      if [ "$#" -lt 2 ]; then
        echo "Missing path argument for --github-output" >&2
        exit 2
      fi
      github_output="$2"
      shift 2
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 2
      ;;
  esac
done

is_desktop_relevant_path() {
  local p="$1"
  case "$p" in
    apps/desktop/* | apps/web/* | packages/api-client/* | crates/* | blocks/* | .cargo/* | .github/workflows/*)
      return 0
      ;;
    Cargo.toml | Cargo.lock | rust-toolchain.toml | clippy.toml | deny.toml | mise.toml | package.json | bun.lock | tsconfig.base.json | justfile)
      return 0
      ;;
    scripts/desktop-check.sh | scripts/desktop-prereqs.sh | scripts/desktop.sh | scripts/ci-desktop-relevant.sh)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

emit_result() {
  local value="$1"
  printf '%s\n' "$value"
  if [ -n "$github_output" ]; then
    printf 'desktop=%s\n' "$value" >> "$github_output"
  fi
}

matched="false"

case "$mode" in
  stdin-z)
    while IFS= read -r -d '' changed_path; do
      if [ "$matched" = "false" ] && is_desktop_relevant_path "$changed_path"; then
        matched="true"
      fi
    done
    ;;
  stdin-lines)
    while IFS= read -r changed_path; do
      if [ -z "$changed_path" ]; then
        continue
      fi
      if [ "$matched" = "false" ] && is_desktop_relevant_path "$changed_path"; then
        matched="true"
      fi
    done
    ;;
  git-merge-head)
    if ! git rev-parse --verify -q HEAD^1 >/dev/null 2>&1; then
      echo "Warning: HEAD^1 is unavailable; defaulting desktop=true so native checks are not skipped." >&2
      emit_result "true"
      exit 0
    fi

    while IFS= read -r -d '' changed_path; do
      if [ "$matched" = "false" ] && is_desktop_relevant_path "$changed_path"; then
        matched="true"
      fi
    done < <(git diff --name-only -z HEAD^1 HEAD)
    ;;
esac

emit_result "$matched"
