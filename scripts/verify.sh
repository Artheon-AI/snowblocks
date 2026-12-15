#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

total_steps=15
step_index=0
overall_start="$SECONDS"

run_step() {
  local label="$1"
  local repro_cmd="$2"
  shift 2

  step_index=$((step_index + 1))
  local step_start="$SECONDS"
  echo ""
  echo "==> [$step_index/$total_steps] $label"
  echo "    reproduce: $repro_cmd"

  local status=0
  "$@" || status=$?

  local elapsed=$((SECONDS - step_start))
  if [ "$status" -ne 0 ]; then
    echo "" >&2
    echo "============================================================" >&2
    echo "VERIFY FAILED" >&2
    echo "  Failing step : [$step_index/$total_steps] $label" >&2
    echo "  Exit status  : $status" >&2
    echo "  Elapsed      : ${elapsed}s" >&2
    echo "  Reproduce    : $repro_cmd" >&2
    echo "============================================================" >&2
    exit "$status"
  fi

  echo "<-- [$step_index/$total_steps] $label passed (${elapsed}s)"
}

run_step "Prerequisites and pinned tool versions" "just check-tools" \
  "$repo_root/scripts/check-tools.sh"

run_step "Locked dependencies and Cargo manifests" "just check-locked" \
  bash -c 'bun install --frozen-lockfile && bun run scripts/check-workspace-manifests.ts'

run_step "GitHub Actions workflows and safety policy" "just check-ci" \
  bun run scripts/check-ci-workflows.ts

run_step "API contract freshness (OpenAPI and TypeScript types)" "just check-api" \
  "$repo_root/scripts/check-api-contract.sh"

run_step "Rust formatting (rustfmt)" "just fmt-rust-check" \
  cargo fmt --all -- --check

run_step "Rust Clippy and Cargo lints (default members)" "just lint-rust" \
  env CARGO_BUILD_WARNINGS=deny cargo clippy --locked --all-targets -- -D warnings

run_step "Rust dependency policy (cargo-deny)" "just deny-rust" \
  cargo deny --locked check

run_step "Rust binaries build (default members)" "just build-rust" \
  env CARGO_BUILD_WARNINGS=deny cargo build --locked

run_step "Rust tests (cargo-nextest, default members)" "just test-rust-nextest" \
  env CARGO_BUILD_WARNINGS=deny cargo nextest run --locked --no-pager --no-tests=fail --status-level=pass --show-progress=none

run_step "Rust doctests (default members)" "just test-rust-doc" \
  env CARGO_BUILD_WARNINGS=deny cargo test --locked --doc

run_step "Frontend formatting (Oxfmt)" "just fmt-web-check" \
  bun run fmt:check

run_step "TypeScript typecheck (strict, including scripts)" "just typecheck" \
  bun run typecheck

run_step "Type-aware Oxlint (including React Hooks, promises, and scripts)" "just lint-web" \
  bun run lint:type-aware

run_step "Frontend and API client tests (Vitest)" "just test-web" \
  bun run test

run_step "Web production build (Vite)" "just web-build" \
  bun run --cwd apps/web build

total_elapsed=$((SECONDS - overall_start))
echo ""
echo "All $total_steps portable verification steps passed in ${total_elapsed}s."
