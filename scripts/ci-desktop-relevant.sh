#!/usr/bin/env bash
set -euo pipefail

# The merge commit's first parent is the base. Count both sides of moves,
# and skip native checks only when Git positively reports no relevant changes.
if git diff --quiet --no-renames HEAD^1 HEAD -- \
  apps/desktop apps/web packages crates blocks .cargo .github/workflows \
  Cargo.toml Cargo.lock rust-toolchain.toml clippy.toml deny.toml \
  mise.toml package.json bun.lock tsconfig.base.json justfile scripts; then
  echo false
else
  echo true
fi
