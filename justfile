set dotenv-load

# Show available recipes.
default:
    @just --list

# Check prerequisites, prepare safe local defaults, and install locked dependencies.
setup:
    ./scripts/setup.sh

# Run the complete portable verification suite (no Tauri SDK, private services, or credentials).
verify:
    ./scripts/verify.sh

# Verify pinned or equivalent prerequisite tool versions.
check-tools:
    ./scripts/check-tools.sh

# Verify locked Bun and Cargo dependencies and workspace lint inheritance across all manifests.
check-locked:
    bun run scripts/check-workspace-manifests.ts
    bun install --frozen-lockfile

# Verify committed OpenAPI schema and generated TypeScript types match the Rust server.
check-api:
    ./scripts/check-api-contract.sh

# Check CI triggers, read-only permissions, action pins and cache writes.
check-ci:
    bun run scripts/check-ci-workflows.ts

# Start the standalone Rust server and shared Vite web client on loopback (Ctrl-C to stop).
dev:
    exec bun run scripts/dev.ts

# PROTOTYPE: start only the web client and print the shell prototype's address.
prototype:
    @echo "Shell prototype: http://127.0.0.1:${SNOWBLOCKS_WEB_PORT:-5173}/prototype"
    @echo "Design system:   http://127.0.0.1:${SNOWBLOCKS_WEB_PORT:-5173}/design"
    bun run --cwd apps/web dev

# Start the standalone Rust server on loopback (press Ctrl-C to stop).
server:
    cargo run --locked --package snowblocks-server --bin snowblocks-server

# PROTOTYPE: open the shell prototype in the desktop window. Needs `just prototype` running.
prototype-desktop:
    SNOWBLOCKS_PROTOTYPE_URL="http://127.0.0.1:${SNOWBLOCKS_WEB_PORT:-5173}/prototype?host=app" cargo run --locked --package snowblocks-desktop --bin snowblocks-desktop

# Launch the thin Tauri desktop host against the running standalone Rust server.
desktop:
    exec ./scripts/desktop.sh

# Run the repeatable native check for the Tauri desktop host (macOS and Linux).
desktop-check:
    ./scripts/desktop-check.sh

# Call GET /api/health on the running server through the generated TypeScript client.
check-health:
    bun run --cwd packages/api-client check-health

# Build the shared web client for production (reused by Tauri).
web-build:
    bun run --cwd apps/web build

# Regenerate the OpenAPI schema from Rust and the derived TypeScript client types.
generate-api:
    cargo run --locked --quiet --package snowblocks-server --bin export-openapi -- packages/api-client/openapi.json
    bun run --cwd packages/api-client generate

# Format Rust and frontend workspace files.
fmt:
    cargo fmt --all
    bun run fmt

# Check Rust and frontend formatting without modifying files.
fmt-check:
    cargo fmt --all -- --check
    bun run fmt:check

# Check stable rustfmt across all workspace crates.
fmt-rust-check:
    cargo fmt --all -- --check

# Check frontend formatting with Oxfmt.
fmt-web-check:
    bun run fmt:check

# Fast edit-time lints (shows Rust Clippy warnings without failing; runs fast Oxlint).
lint:
    cargo clippy --all-targets
    bun run lint

# Strict Rust Clippy and Cargo lints on portable default workspace members.
lint-rust:
    CARGO_BUILD_WARNINGS=deny cargo clippy --locked --all-targets -- -D warnings

# Fast edit-time frontend lint (Oxlint without type-aware pass).
lint-web-fast:
    bun run lint

# Full type-aware frontend lint (Oxlint with React Hooks, promise rules, and scripts).
lint-web:
    bun run lint:type-aware

# Check Rust dependency advisories, licenses, bans, and sources with cargo-deny.
deny-rust:
    cargo deny --locked check

# Build portable Rust binaries (default workspace members).
build-rust:
    CARGO_BUILD_WARNINGS=deny cargo build --locked

# Run strict TypeScript typechecking across API client, web app, and scripts.
typecheck:
    bun run typecheck

# Run portable Rust unit/integration tests with cargo-nextest.
test-rust-nextest:
    CARGO_BUILD_WARNINGS=deny cargo nextest run --locked --no-pager --no-tests=fail --status-level=pass --show-progress=none

# Run Rust doctests on portable default workspace members.
test-rust-doc:
    CARGO_BUILD_WARNINGS=deny cargo test --locked --doc

# Run portable Rust tests (nextest and doctests).
test-rust:
    just test-rust-nextest
    just test-rust-doc

# Run portable Vitest suites (API client and web client).
test-web:
    bun run test

# Run Vitest Browser Mode checks in headless Chromium (requires `bun run --cwd apps/web playwright install --only-shell chromium`).
test-browser:
    bun run test:browser

# Run portable Rust tests (excluding desktop SDK), strict TypeScript typechecking, and focused Vitest suites.
test:
    just test-rust
    just typecheck
    just test-web
