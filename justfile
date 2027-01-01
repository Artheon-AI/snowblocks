set dotenv-load

# Show available recipes.
default:
    @just --list

# Check prerequisites, prepare safe local defaults, and install locked dependencies.
setup:
    ./scripts/setup.sh

# Check a change while you build it, with all journeys that begin with the names you give. Takes about a minute.
[no-exit-message]
check *journeys:
    @exec bun run scripts/test-all.ts --check {{journeys}}

# Check everything once, when a change is complete, or only the suites and journeys you name.
[no-exit-message]
test-all *names:
    @exec bun run scripts/test-all.ts {{names}}

# Run one journey against an instance of its own. A wrong name gets you the list. Not beside a check of this checkout: it builds the web client anew, and pages that open meanwhile stay empty.
journey name: build-rust web-build
    node apps/web/test/instance.mts --only={{name}}

# Make a worktree beside the main checkout, on a new branch and with the dependencies compiled, from this commit or another one.
[no-exit-message]
worktree name commit="HEAD":
    @bun scripts/worktree.ts {{quote(name)}} {{quote(commit)}}

# Verify pinned or equivalent prerequisite tool versions.
check-tools:
    ./scripts/check-tools.sh

# Install the locked Bun dependencies, and refuse a lock file that is missing or does not fit.
check-locked:
    @test -s bun.lock || { echo "Missing or empty bun.lock. Restore the committed one." >&2; exit 1; }
    bun install --frozen-lockfile

# Verify committed OpenAPI schema and generated TypeScript types match the Rust server.
check-api:
    ./scripts/check-api-contract.sh

# Check CI triggers, read-only permissions, action pins and cache writes.
check-ci:
    bun run scripts/check-ci-workflows.ts

# Check what the compiler cannot see in the SQL: outer joins, who writes the history, and migrations.
check-sql:
    bun run scripts/check-sql.ts

# Check what the compiler cannot see in the Rust code: native blocks that use each other, records that know a kind, and files that are too long.
check-rust:
    bun run scripts/check-rust.ts

# Check that each ready-made app has its logo and an address, and that none that shipped is missing.
check-catalog:
    bun run scripts/check-catalog.ts

# Save what SQLx knows about each query, after a change to a query or a migration (needs PostgreSQL).
prepare-queries:
    exec bun run scripts/database.ts prepare

# Prove that the saved queries are current and none is left over (needs PostgreSQL).
check-queries:
    exec bun run scripts/database.ts check

# Start the standalone Rust server and shared Vite web client on loopback (Ctrl-C to stop).
dev:
    exec bun run scripts/dev.ts

# Start over: delete this checkout's development database and files, start Snowblocks and fill it with example companies. Asks nothing.
fresh:
    exec bun run scripts/dev.ts --fresh

# Stop what just fresh, just dev or just server started in this checkout, from any terminal.
stop:
    bun scripts/local.ts stop

# Start the standalone Rust server on loopback (press Ctrl-C to stop).
server:
    exec bun run scripts/dev.ts --server-only

# Delete the development database and files of this checkout, so that just dev starts from scratch.
[confirm("Delete every account, workspace and file in this development checkout? [y/N]")]
reset-db:
    bun scripts/local.ts reset

# Launch the thin Tauri desktop host against the running standalone Rust server.
desktop:
    exec ./scripts/desktop.sh

# Run the repeatable native check for the Tauri desktop host (macOS and Linux).
desktop-check: web-build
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
    CARGO_BUILD_WARNINGS=deny cargo clippy --locked --all-targets

# The same while you build: unused code is only a warning.
lint-rust-early:
    @bun scripts/lint-rust-early.ts

# Fast edit-time frontend lint (Oxlint without type-aware pass).
lint-web-fast:
    bun run lint

# Full type-aware frontend lint (Oxlint with React Hooks, promise rules, and scripts).
lint-web:
    bun run lint:type-aware

# The same while you build: unused code is only a warning.
lint-web-early:
    bunx oxlint --type-aware --warn no-unused-vars

# Check Rust dependency advisories, licenses, bans, and sources with cargo-deny, or only what you name.
deny-rust *what:
    cargo deny --locked check {{what}}

# Build the programs and tests in Rust (default workspace members).
build-rust:
    cargo build --locked --all-targets

# Run strict TypeScript typechecking across API client, web app, and scripts.
typecheck:
    bun run typecheck

# Run portable Rust unit/integration tests with cargo-nextest.
test-rust-nextest:
    cargo nextest run --locked --no-pager --no-tests=fail --no-fail-fast --status-level=fail --failure-output=final --show-progress=none

# Run Rust doctests on portable default workspace members.
test-rust-doc:
    cargo test --locked --doc

# Run portable Rust tests (nextest and doctests).
test-rust:
    just test-rust-nextest
    just test-rust-doc

# Run the tests of the web client that need no browser.
test-web:
    bun run --cwd apps/web test

# Run the API client against the server that was built.
test-api-client: build-rust
    bun run --cwd packages/api-client test

# Race writes against each other and against access that ends, in a disposable PostgreSQL. Takes test names.
test-database *names:
    exec bun run scripts/database.ts test {{names}}

# Do in the running instance of this checkout what a person can do, seed it and look at it. See just snowblocks --help.
[no-exit-message]
[positional-arguments]
@snowblocks *args:
    cargo run --locked --quiet --package snowblocks-cli-dev -- "$@"

# Measure lists and activity in a workspace of 100,000 contacts in Docker. With --activity only the big company, with --mentions the list before erasing, with --browser what a person sees in the table.
speed *args:
    exec bun run scripts/speed.ts {{args}}

# Check server discovery, operator commands and interrupted local startup.
test-launcher: build-rust
    bun scripts/test-postgres.ts

# Build what a release would publish into target/release-files/out, signed with a key for tests. Publishes nothing. Takes names of systems (needs Docker).
release-files *systems:
    exec bun scripts/release/build.ts {{systems}}

# Build only the packages for this computer and its containers, without imitating another processor (needs Docker).
release-files-here:
    exec bun scripts/release/build.ts --native

# The same, and the made-up version after it, which the suite updates to.
release-files-newer:
    exec bun scripts/release/build.ts --native --newer

# Say whether the files that were built may be published, and if not, why.
[no-exit-message]
check-publishable *options:
    @bun scripts/release/publishable.ts {{options}}

# Look through the notes for the next release. With a base, such as origin/main, ask for the one about your change.
[no-exit-message]
check-notes *base:
    @bun scripts/release/notes.ts check {{base}}

# Give the source the next version, such as 0.2.0, and join the notes that wait into its own. Changes files only.
[no-exit-message]
prepare-release version:
    @bun scripts/release/notes.ts prepare {{version}}

# Say whether PostgreSQL 17 or Caddy has a newer version than our packages.
[no-exit-message]
check-newer:
    @bun scripts/release/newer.ts

# Publish a small release to stand-ins: what may not go out, the order, and going on after an interruption.
test-publish:
    bun scripts/release/test-publish.ts

# Let the command line that was built here replace itself from small releases, refuse wrong ones and tell only people of a new one.
test-updates: build-rust
    bun scripts/release/test-updates.ts

# Let the desktop app that was built replace itself with the next version at its next start, and refuse wrong ones (macOS).
test-app-update: release-files-newer
    exec bun scripts/release/test-app-update.ts

# Install, update and remove the files that were built with the Homebrew of this Mac, from a tap that is only here. On demand, after `just release-files-newer`.
test-homebrew:
    exec bun scripts/release/homebrew.ts

# Install and run the released packages on clean Linux servers in containers, and on a Mac in a folder of its own. Takes names of machines (needs Docker).
test-release *machines: release-files-newer
    exec bun scripts/release/test.ts {{machines}}

# Follow a phone browser through a disposable HTTPS proxy to two instances in Chromium.
test-remote: build-rust web-build
    node apps/web/test/remote.mts

# Run the same remote journey, including sign-in, in Playwright WebKit.
test-remote-webkit: build-rust web-build
    node apps/web/test/remote.mts --webkit

# Try the remote setup on synthetic data. Pass --origin https://NAME to use your own HTTPS proxy.
remote-trial *args: build-rust web-build
    node apps/web/test/remote.mts --trial {{args}}

# Build the native host that the desktop checks drive (needs the desktop SDK).
build-desktop-host:
    cargo build --locked --package snowblocks-desktop --example host

# Prove desktop sign-in with the real system keychain and Chromium approval (macOS, needs the desktop SDK).
test-desktop: build-rust web-build build-desktop-host
    node apps/web/test/desktop.mts

# Let the desktop app set up a server on this machine, in a folder of its own, and remove it (macOS with Apple silicon).
test-machine-desktop: build-rust web-build build-desktop-host release-files-newer
    node apps/web/test/desktop.mts --machine

# Open the real desktop app on synthetic data in its own profile. Ctrl-C removes everything it created.
desktop-trial *args: build-rust web-build
    cargo build --locked --package snowblocks-desktop --bin snowblocks-desktop
    node apps/web/test/desktop.mts --app {{args}}

# Run Vitest Browser Mode checks in headless Chromium (requires `bun run --cwd apps/web playwright install --only-shell chromium`).
test-browser:
    bun run test:browser

# Issue a new private, short-lived code on the running instance's host.
setup-code:
    #!/usr/bin/env bash
    set -euo pipefail
    source scripts/operator-socket.sh
    dir="$(mktemp -d /tmp/snowblocks-setup.XXXXXXXX)"
    trap 'rm -f "$dir/code"; rmdir "$dir"' ERR
    cargo run --locked --quiet --bin snowblocks-server -- --issue-setup-code "$dir/code"
    echo "Open $dir/code privately. The code expires in 30 minutes. Delete the file after use."

# Reset an existing administrator and end all their sessions on this instance.
recover-admin:
    #!/usr/bin/env bash
    set -euo pipefail
    source scripts/operator-socket.sh
    read -r -p "Administrator username or email address: " username
    IFS= read -rs -p "New password: " password
    echo
    IFS= read -rs -p "Confirm password: " confirm
    echo
    [[ "$password" == "$confirm" ]] || { echo "Passwords differ." >&2; exit 1; }
    printf '%s\n' "$password" | cargo run --locked --quiet --bin snowblocks-server -- --recover-admin "$username"
    echo "Password reset. All sessions for this administrator have ended."
