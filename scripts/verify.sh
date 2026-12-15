#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

checks=(
  check-tools check-locked check-ci check-api
  fmt-rust-check lint-rust deny-rust build-rust test-rust-nextest test-rust-doc
  fmt-web-check typecheck lint-web test-web web-build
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
