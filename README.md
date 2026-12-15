# Snowblocks

Snowblocks is a planned AI workspace for solo founders and small teams to run their business in one place. Combine built-in apps called blocks, connect tools you already use, or build your own.

The goal is a free, open-source workspace you can run on your computer or self-host on a server.

## Getting started (macOS and Linux)

Browser and server development do not require native desktop (Tauri) SDKs, a database, release credentials, or an agent account.

### Prerequisites

- **Rust toolchain**: [`rustup`](https://rustup.rs/) installs the pinned Rust compiler (`1.100.1`), `rustfmt`, and `clippy` declared in [rust-toolchain.toml](rust-toolchain.toml).
- **Development tools**: [Mise](https://mise.jdx.dev/) is recommended and installs the pinned `bun`, `just`, and `node` versions from [mise.toml](mise.toml). Equivalent installed versions of `bun`, `just`, and `node` also work without Mise.
- **Native desktop SDKs (later phases only)**: Tauri system libraries (Xcode Command Line Tools on macOS; WebKitGTK/GTK development packages on Linux) are not needed for server or browser development.

### First-time setup

```sh
just setup
```

`just setup` prints your platform, verifies prerequisites (with actionable instructions if anything is missing), copies [.env.example](.env.example) to `.env` if `.env` does not already exist (repeating `just setup` preserves local `.env` edits), and installs locked Cargo and Bun dependencies.

### Run the standalone server and call it from TypeScript

Start the Rust server on loopback:

```sh
just server
```

By default it listens on `http://127.0.0.1:3001` and logs the bound address (`base_url=http://127.0.0.1:3001`). Press **Ctrl-C** (or send `SIGTERM`) to stop it.

In another terminal, call `GET /api/health` through the generated TypeScript client:

```sh
just check-health
```

While the server is running, this prints `{"baseUrl":"http://127.0.0.1:3001","status":"ok"}`. After stopping the server, running the same command reports the connection failure and exits non-zero.

### Choosing alternate ports (multiple checkouts or occupied ports)

If the configured port is already in use, the server exits with a clear error naming the occupied address and how to pick another port. Override the port per command or in your local `.env`:

```sh
SNOWBLOCKS_PORT=3101 just server
SNOWBLOCKS_PORT=3101 just check-health
```

Only loopback addresses (`127.0.0.1`, `::1`) are accepted by `SNOWBLOCKS_HOST`. Allowed browser and future Tauri origins default to `http://127.0.0.1:$SNOWBLOCKS_WEB_PORT`, `http://localhost:$SNOWBLOCKS_WEB_PORT`, `tauri://localhost`, and `http://tauri.localhost`, and can be overridden with `SNOWBLOCKS_ALLOWED_ORIGINS`.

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
cargo test --workspace
bun run --cwd packages/api-client typecheck
bun run --cwd packages/api-client test
```

## Repository layout

Snowblocks uses a virtual Cargo workspace ([Cargo.toml](Cargo.toml), Rust 2024, resolver 3) and a Bun workspace ([package.json](package.json)) in one repository:

- `apps/server` — standalone Rust HTTP server (`snowblocks-server`) and OpenAPI exporter (`export-openapi`).
- `packages/api-client` — OpenAPI contract and shared typed TypeScript client (`@snowblocks/api-client`).
- `apps/web` *(planned)* — shared React browser SPA.
- `apps/desktop` *(planned)* — thin Tauri desktop host bundling the shared web client.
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
