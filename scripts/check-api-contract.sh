#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

tmp_dir="$(mktemp -d)"
cleanup() {
  rm -rf "$tmp_dir"
}
trap cleanup EXIT

openapi_committed="$repo_root/packages/api-client/openapi.json"
types_committed="$repo_root/packages/api-client/src/generated/openapi.d.ts"
openapi_fresh="$tmp_dir/openapi.json"
types_fresh="$tmp_dir/openapi.d.ts"

# Without naming the package, which would compile the server again with other features.
cargo run --locked --quiet --bin export-openapi -- "$openapi_fresh"
"$repo_root/node_modules/.bin/openapi-typescript" "$openapi_fresh" -o "$types_fresh" >/dev/null

stale=0

if ! diff -u "$openapi_committed" "$openapi_fresh"; then
  echo "" >&2
  echo "Stale generated OpenAPI schema detected: packages/api-client/openapi.json" >&2
  stale=1
fi

if ! diff -u "$types_committed" "$types_fresh"; then
  echo "" >&2
  echo "Stale generated TypeScript client types detected: packages/api-client/src/generated/openapi.d.ts" >&2
  stale=1
fi

if [ "$stale" -ne 0 ]; then
  echo "" >&2
  echo "Generated API contract artifacts are out of date with the Rust server definitions." >&2
  echo "Next action: run 'just generate-api', update any incompatible consumers, and rerun 'just verify'." >&2
  exit 1
fi

echo "API contract artifacts are up to date (openapi.json and openapi.d.ts match Rust definitions)."
