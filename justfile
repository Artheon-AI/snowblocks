set dotenv-load

# Show available recipes.
default:
    @just --list

# Check prerequisites, prepare safe local defaults, and install locked dependencies.
setup:
    ./scripts/setup.sh

# Start the standalone Rust server and shared Vite web client on loopback (Ctrl-C to stop).
dev:
    exec bun run scripts/dev.ts

# Start the standalone Rust server on loopback (press Ctrl-C to stop).
server:
    cargo run --package snowblocks-server --bin snowblocks-server

# Call GET /api/health on the running server through the generated TypeScript client.
check-health:
    bun run --cwd packages/api-client check-health

# Build the shared web client for production (reused by Tauri).
web-build:
    bun run --cwd apps/web build

# Regenerate the OpenAPI schema from Rust and the derived TypeScript client types.
generate-api:
    cargo run --quiet --package snowblocks-server --bin export-openapi -- packages/api-client/openapi.json
    bun run --cwd packages/api-client generate

# Run Rust tests, strict TypeScript typechecking, and focused Vitest suites.
test:
    cargo test --workspace
    bun run --cwd packages/api-client typecheck
    bun run --cwd packages/api-client test
    bun run --cwd apps/web typecheck
    bun run --cwd apps/web test
