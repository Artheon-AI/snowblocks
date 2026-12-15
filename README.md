# Snowblocks

Snowblocks is a planned AI workspace for solo founders and small teams to run their business in one place. Combine built-in apps called blocks, connect tools you already use, or build your own.

The goal is a free, open-source workspace you can run on your computer or self-host on a server.

## Getting started (macOS and Linux)

Browser and server development do not require native desktop (Tauri) SDKs, a database, release credentials, or an agent account.

### Prerequisites

- **Rust toolchain**: [`rustup`](https://rustup.rs/) installs the pinned Rust compiler (`1.100.1`), `rustfmt`, and `clippy` declared in [rust-toolchain.toml](rust-toolchain.toml).
- **Development tools**: [Mise](https://mise.jdx.dev/) is recommended and installs the pinned `bun`, `just`, and `node` versions from [mise.toml](mise.toml). Equivalent installed versions of `bun`, `just`, and `node` also work without Mise.

#### Native desktop prerequisites (Tauri only — optional)

Server and browser development (`just setup`, `just dev`, `just server`, `just test`, `just web-build`) do **not** require native desktop SDKs. Install these only when building or running the Tauri desktop app (`just desktop` / `just desktop-check`):

- **macOS**: Xcode Command Line Tools (`xcode-select --install`).
- **Linux (Debian/Ubuntu)**:
  ```sh
  sudo apt-get update && sudo apt-get install -y \
    build-essential curl wget file libxdo-dev libssl-dev \
    libayatana-appindicator3-dev librsvg2-dev libwebkit2gtk-4.1-dev libgtk-3-dev pkg-config
  ```
- **Linux (Fedora / Arch)**: install the equivalent WebKitGTK 4.1, GTK 3, `librsvg`, `libappindicator-gtk3`, OpenSSL, and `pkg-config` development packages (see [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)).

### First-time setup

```sh
just setup
```

`just setup` prints your platform, verifies prerequisites (with actionable instructions if anything is missing), copies [.env.example](.env.example) to `.env` if `.env` does not already exist (repeating `just setup` preserves local `.env` edits), and installs locked Cargo and Bun dependencies.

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

### Run tests

```sh
just test
```

Focused ecosystem commands also work directly:

```sh
cargo test
cargo test --workspace --exclude snowblocks-desktop
bun run --cwd packages/api-client typecheck
bun run --cwd packages/api-client test
bun run --cwd apps/web typecheck
bun run --cwd apps/web test
bun run --cwd apps/web build
```

For native desktop verification (requires macOS Xcode CLT or Linux WebKitGTK/GTK packages):

```sh
just desktop-check
```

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
