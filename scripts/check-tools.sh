#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

if ! command -v bun >/dev/null; then
  echo "Missing Bun. Install the tools in mise.toml using the README setup instructions." >&2
  exit 1
fi

if ! printf 'int main(void) { return 0; }\n' | cc -x c - -o /dev/null; then
  echo "A working C compiler and linker (cc) are required. Install Xcode Command Line Tools on macOS or build-essential on Debian/Ubuntu." >&2
  exit 1
fi

exec bun scripts/check-tools.ts
