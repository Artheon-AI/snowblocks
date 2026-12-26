#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

checks=(
  check-tools check-locked check-ci check-sql check-kills check-versions check-catalog check-notes test-ports
  # What most often fails, and fails fastest, comes before what compiles or runs long.
  fmt-rust-check fmt-web-check typecheck lint-web lint-rust
  test-queue test-affected test-publish check-api deny-rust build-rust test-updates test-rust-nextest test-rust-doc test-web web-build
)
index=0
for check in "${checks[@]}"; do
  index=$((index + 1))
  echo "==> [$index/${#checks[@]}] just $check"
  just "$check" || {
    status=$?
    echo "Verification failed (exit $status). Reproduce with: just $check" >&2
    exit "$status"
  }
done
echo "All $index portable verification steps passed in ${SECONDS}s."
