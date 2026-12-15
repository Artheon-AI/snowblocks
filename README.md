# Snowblocks

Snowblocks is a planned AI workspace for solo founders and small teams to run their business in one place. Combine built-in apps called blocks, connect tools you already use, or build your own.

The goal is a free, open-source workspace you can run on your computer or self-host on a server.

## Getting started (macOS and Linux)

Browser and server development do not require native desktop (Tauri) SDKs, a database, release credentials, or an agent account.

### Prerequisites

- **Rust toolchain**: [`rustup`](https://rustup.rs/) installs the pinned Rust compiler (`1.100.1`), `rustfmt`, and `clippy` declared in [rust-toolchain.toml](rust-toolchain.toml).
- **Development tools**: [Mise](https://mise.jdx.dev/) is recommended and installs the pinned `bun`, `cargo-deny`, `cargo-nextest`, `just`, and `node` versions from [mise.toml](mise.toml). Equivalent preinstalled versions (same major and `>=` pin for `bun`, `just`, and `node`; same `0.minor` and `>=` patch for `cargo-deny` and `cargo-nextest`; same `1.100.x >= 1.100.1` for Rust) also work without Mise.

#### Native desktop prerequisites (Tauri only — optional)

Server and browser development (`just setup`, `just verify`, `just dev`, `just server`, `just test`, `just web-build`) do **not** require native desktop SDKs. Install these only when building or running the Tauri desktop app (`just desktop` / `just desktop-check`):

- **macOS**: Xcode Command Line Tools (`xcode-select --install`).
- **Linux (Debian/Ubuntu)**:
  ```sh
  sudo apt-get update && sudo apt-get install -y \
    build-essential curl wget file libxdo-dev libssl-dev \
    libayatana-appindicator3-dev librsvg2-dev libwebkit2gtk-4.1-dev libgtk-3-dev pkg-config
  ```
- **Linux (Fedora / Arch)**: install the equivalent WebKitGTK 4.1, GTK 3, `librsvg`, `libappindicator-gtk3`, OpenSSL, and `pkg-config` development packages (see [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)).

### First-time setup (clean shell)

If `just` is not installed yet on a clean machine, bootstrap directly with `./scripts/setup.sh` (or install Mise first):

```sh
./scripts/setup.sh
```

Setup makes no global shell edits. On a clean shell without Mise shell hooks enabled, activate the repository's pinned tools for the current shell (or prefix individual commands with `mise exec --`):

```sh
eval "$(mise env -s bash)"   # or: eval "$(mise env -s zsh)"
just verify
```

Once `just` and the pinned (or equivalent) tools are on `PATH`, you can rerun `just setup` safely at any time. To test or run with equivalent preinstalled tools instead of Mise, set `SNOWBLOCKS_SKIP_MISE=1`:

```sh
SNOWBLOCKS_SKIP_MISE=1 ./scripts/setup.sh
```

`just setup` prints your platform, verifies all prerequisite tools and versions (failing with clear next actions if any tool is missing or incompatible), copies [.env.example](.env.example) to `.env` if `.env` does not already exist (repeating setup preserves local `.env` edits), and installs locked Cargo and Bun dependencies.

### Run the server and browser client together

Start both the standalone Rust server and the shared Vite web client on loopback:

```sh
just dev
```

By default, `just dev` serves the browser client at `http://127.0.0.1:5173` and the Rust server at `http://127.0.0.1:3001`, prints both addresses and process IDs, and stops both cleanly on **Ctrl-C** (or `SIGTERM`).

To test a server-only outage and recovery while the browser stays open, stop only the printed Rust server PID (`kill <server_pid>`). `just dev` keeps Vite running so you can click **Retry** in the browser to confirm the unavailable state, restart the server with `just server` in another terminal, and click **Retry** again to recover.

### Run the standalone server and CLI health check

Start only the Rust server on loopback:

```sh
just server
```

By default it listens on `http://127.0.0.1:3001` and logs the bound address (`base_url=http://127.0.0.1:3001`). Press **Ctrl-C** (or send `SIGTERM`) to stop it.

In another terminal, call `GET /api/health` through the shared generated TypeScript client:

```sh
just check-health
```

While the server is running, this prints `{"baseUrl":"http://127.0.0.1:3001","status":"ok"}`. If the server is stopped, hangs, returns an HTTP error, or another service answers with an invalid payload, it reports the failure and exits non-zero.

### Launch the thin Tauri desktop app

With the standalone Rust server running (`just dev` or `just server`), open the Tauri desktop host in another terminal:

```sh
just desktop
```

`just desktop` builds the shared production web bundle (`apps/web/dist`), embeds it in `snowblocks-desktop`, restricts webview CSP and navigation to the app origin plus the configured loopback server, and calls `GET /api/health` directly through the shared generated TypeScript client.

- Closing the desktop window stops only the desktop app; the standalone Rust server and browser client keep running.
- Run `just desktop` again to reconnect to the same running server without starting another server.
- To target a non-default server port or host, pass the same variables used by `just dev` or `just server`:
  ```sh
  SNOWBLOCKS_PORT=3101 just desktop
  ```

### Run the repeatable native desktop check

```sh
just desktop-check
```

`just desktop-check` verifies native prerequisites for macOS or Linux, builds `apps/web/dist`, checks formatting, runs Clippy and `snowblocks-desktop` tests, and compiles the native `snowblocks-desktop` binary.

### Choosing alternate ports (multiple checkouts or occupied ports)

If either the Rust server port or the web dev server port is already in use, `just dev` and `just server` exit with a clear error naming the occupied address and how to pick another port. Override ports per command or in your local `.env` to run a second checkout side by side:

```sh
SNOWBLOCKS_PORT=3101 SNOWBLOCKS_WEB_PORT=5183 just dev
SNOWBLOCKS_PORT=3101 just check-health
SNOWBLOCKS_PORT=3101 just desktop
```

Only loopback addresses (`127.0.0.1`, `::1`) are accepted by `SNOWBLOCKS_HOST`. Allowed browser and future Tauri origins default to `http://127.0.0.1:$SNOWBLOCKS_WEB_PORT`, `http://localhost:$SNOWBLOCKS_WEB_PORT`, `tauri://localhost`, and `http://tauri.localhost`, and can be overridden with `SNOWBLOCKS_ALLOWED_ORIGINS`.

### Build the production web client

```sh
just web-build
```

This builds `apps/web/dist`, which is the shared SPA bundle reused by the desktop host.

### Regenerate the OpenAPI schema and TypeScript client

```sh
just generate-api
```

This exports [packages/api-client/openapi.json](packages/api-client/openapi.json) from the Rust API definitions and derives [packages/api-client/src/generated/openapi.d.ts](packages/api-client/src/generated/openapi.d.ts). Running `just generate-api` a second time leaves a clean checkout unchanged.

### Verification and focused checks

Run the complete portable verification suite (the same command used by developers, agents, and CI; requires no Tauri SDK, private services, or model credentials):

```sh
just verify
```

`just verify` validates prerequisites, locked Bun and Cargo dependencies, workspace lint inheritance across all Cargo manifests, GitHub Actions workflow safety and action pinning, API contract freshness (without modifying tracked files), `rustfmt`, strict Clippy and Cargo lints (`missing_lints_inheritance`, `unused_dependencies`, tuned `clippy::pedantic`, `unsafe_code = "forbid"`, production panic/unwrap/debug/async checks), `cargo-deny`, Rust builds, `cargo nextest`, Rust doctests, Oxfmt, strict TypeScript (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, including `scripts/`), type-aware Oxlint (including React Hook and promise checks), Vitest, and the production Vite web build. On any failure, it prints the failing step, nonzero exit status, and local reproduction command.

Fast edit-time and targeted checks remain directly runnable:

```sh
just lint              # fast edit-time Clippy (warnings visible) + fast Oxlint
just fmt               # format Rust and frontend files
just typecheck         # strict TypeScript across api-client, web, and scripts
just test              # focused portable Rust (nextest + doctests), typecheck, and Vitest
just test-browser      # Vitest Browser Mode in headless Chromium (after `bun run --cwd apps/web playwright install --only-shell chromium`)
just check-api         # check OpenAPI and generated TypeScript types without editing files
just check-ci          # validate GitHub Actions workflows, action pinning, and desktop path relevance
just deny-rust         # cargo-deny advisories, licenses, bans, and sources
just desktop-check     # native Tauri desktop build, Clippy, and tests (requires desktop SDK)

# Direct ecosystem commands:
cargo clippy --all-targets
cargo nextest run --no-pager
cargo test --doc
bun run lint
bun run lint:type-aware
bun run --cwd packages/api-client test
bun run --cwd apps/web test
bun run --cwd apps/web build
```

#### Engineering and dependency policy

- **Rust lints**: Shared defaults live in `[workspace.lints]` in [Cargo.toml](Cargo.toml) (`unsafe_code = "forbid"`, `clippy::all` + tuned `clippy::pedantic`, targeted restriction/async lints, and Cargo `missing_lints_inheritance` + `unused_dependencies`). Every workspace member inherits them with `[lints] workspace = true`. Test targets allow `unwrap`/`expect`/`panic`/`dbg`/`print` via [clippy.toml](clippy.toml); narrow production or helper exceptions use `#[expect(..., reason = "...")]`.
- **Dependencies**: [.cargo/config.toml](.cargo/config.toml) sets `registry.global-min-publish-age = "3 days"` for ordinary new Cargo resolutions, and [deny.toml](deny.toml) rejects known advisories, yanked crates, wildcard versions, and unapproved licenses or sources. Document any narrow exception (including urgent security fixes) with a reason and review date (`YYYY-MM-DD`).
- **Frontend**: [tsconfig.base.json](tsconfig.base.json) enables `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes` using the pinned workspace TypeScript. [.oxfmtrc.json](.oxfmtrc.json) and [.oxlintrc.json](.oxlintrc.json) enforce formatting, React Hook rules, and type-aware promise safety across `apps/web`, `packages/*`, and `scripts/`.

### Continuous integration (GitHub Actions)

Snowblocks runs verification on standard GitHub-hosted runners with read-only permissions (`contents: read`), no repository secrets, no deployment environments, and third-party actions pinned to full commit SHAs:

- **PR verification** ([.github/workflows/ci.yml](.github/workflows/ci.yml)):
  - Skips ordinary branch pushes and draft PR updates (draft runs consume zero hosted runner time, and a skipped draft run never satisfies verification).
  - Triggers on `opened`, `reopened`, `ready_for_review`, and `synchronize` for non-draft PRs, canceling superseded runs for the same PR (`cancel-in-progress: true`).
  - **`verify-linux`** (`ubuntu-latest`): runs `just verify` on a clean runner without desktop SDKs, then installs headless Chromium (`bun run --cwd apps/web playwright install --with-deps --only-shell chromium`) and runs explicit Vitest Browser Mode (`just test-browser`).
  - **`desktop-macos`** (`macos-latest`, conditional): runs `bun install --frozen-lockfile` and `just desktop-check` whenever a PR touches desktop, web, API client, workspace, toolchain, or CI files ([scripts/ci-desktop-relevant.sh](scripts/ci-desktop-relevant.sh)).
- **Trusted dependency cache refresh** ([.github/workflows/cache-refresh.yml](.github/workflows/cache-refresh.yml)):
  - Runs only on pushes to `main` when Rust/Cargo, toolchain, or Mise inputs change, avoiding full CI reruns on every merge.
  - Warms Cargo registry/git dependencies (`cargo fetch --locked` via `Swatinem/rust-cache` with `cache-targets: "false"` and `cache-bin: "false"` — never `target/` build trees) and Mise tools on `ubuntu-latest` and `macos-latest`. PR jobs restore from this trusted `main` cache read-only (`save-if: "false"`, `cache_save: false`).
- **Reproduce CI locally**:
  ```sh
  just verify
  bun run --cwd apps/web playwright install --only-shell chromium && just test-browser
  just desktop-check
  ```
- Release builds, code signing, installer packaging, and deployment are intentionally outside PR verification workflows.

## Repository layout

Snowblocks uses a virtual Cargo workspace ([Cargo.toml](Cargo.toml), Rust 2024, resolver 3) and a Bun workspace ([package.json](package.json)) in one repository:

- `apps/server` — standalone Rust HTTP server (`snowblocks-server`) and OpenAPI exporter (`export-openapi`).
- `apps/web` — shared React 19 + Vite browser SPA (TanStack Router file routes, TanStack Query, Tailwind CSS v4, shadcn/ui with Base UI, Lucide).
- `apps/desktop` — thin Tauri desktop host (`snowblocks-desktop`) bundling `apps/web/dist`. Excluded from Cargo `default-members` and portable checks so server and browser workflows need no desktop SDK.
- `packages/api-client` — OpenAPI contract and shared typed TypeScript client (`@snowblocks/api-client`).
- `crates/<name>` *(added when needed)* — shared Rust infrastructure independent of individual blocks.
- `blocks/<name>/core` and `blocks/<name>/web` *(added with each official block)* — each future official block keeps its Rust crate (`core`) and React/TypeScript package (`web`) together as sibling packages, independent of sibling block implementations. Add Cargo and Bun workspace members when the first matching package is created.

## Research

[Market landscape](research/001-market-landscape/README.md) compares how existing products handle work across apps, agents and machines. [All studies](research/README.md)

## License

Snowblocks is licensed under the GNU Affero General Public License, version 3 only (`AGPL-3.0-only`). You can use, modify and redistribute Snowblocks under its terms; if you run a modified version for users over a network, you must make its corresponding source available under the same license. See [LICENSE](LICENSE) for the full text. Any separate third-party material remains under its own license and notices.

```text
Snowblocks — AI workspace for solo founders and small teams
Copyright (C) 2026 Artheon
SPDX-License-Identifier: AGPL-3.0-only

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published
by the Free Software Foundation, version 3 of the License.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
```
