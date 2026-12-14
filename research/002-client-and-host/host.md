# What has to keep running?

[Study overview](README.md) · 13 December 2026

A founder closes the desktop window after approving a batch of CRM updates. Their agent checks progress through MCP. Next week they move the workspace from a Mac to a Linux VPS so the updates can run overnight.

**Moving to a server can leave the database and the client software unchanged.** [SQLite explicitly describes an application server](https://www.sqlite.org/whentouse.html) that keeps the database on its own disk and talks to remote clients. The harder part of the move is preventing the old laptop from submitting the same batch when it wakes.

This comparison assumes one running copy of the Snowblocks service owns a workspace. A browser, a desktop client and an external agent can all reach it. It could also run scheduled work. This study predates the [stack decision](README.md) and includes no performance measurements of this scenario. Editing disconnected copies and reconciling them later is a [different problem](../001-market-landscape/systems/local-first.md).

## Closing the window, logging out and sleeping

A service launched separately from the desktop window can keep running after the window closes. On macOS, [Apple distinguishes a per-user launch agent from a system daemon](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html). The former runs only while that user is logged in. On Linux with systemd, [lingering](https://www.freedesktop.org/software/systemd/man/latest/loginctl.html) lets a user service manager start at boot and survive logout.

Neither arrangement guarantees an on-time job while the machine sleeps. If the promise is “run when I return,” the service needs a policy for missed runs. If it is “done before I return,” test the whole job on a host that stays awake, including [access to the connected account](agents.md). A desktop app starting a second scheduler alongside the VPS would break the one-owner assumption.

## Three ways to ship the service

All three languages have a [Tier 1 MCP SDK](https://modelcontextprotocol.io/docs/2026-07-28/sdk). More useful differences appear when packaging the web app, upgrading an existing database and granting another client access.

### TypeScript with Better-T-Stack

The [Better-T-Stack quick start](https://better-t-stack.dev/docs) pairs TanStack Router, Hono, SQLite, Drizzle and Better Auth in one example. The generator offers Node.js or Bun and a choice of API libraries. Its [web and server directories](https://better-t-stack.dev/docs/project-structure) describe a development layout. Hono can serve the built web assets from the API service on [Node](https://hono.dev/docs/getting-started/nodejs) or [Bun](https://hono.dev/docs/getting-started/bun). [oRPC](https://orpc.dev/docs/openapi/specification) can produce an OpenAPI document from the same procedures for independently released clients.

[Drizzle infers query result types](https://orm.drizzle.team/docs/select) from the TypeScript schema. It can also [generate SQL for review and apply migrations at runtime](https://orm.drizzle.team/docs/migrations). Include the [Better Auth tables](https://better-auth.com/docs/adapters/drizzle) in that upgrade path. The adapter illustrates a portability cost even for a login date. Its generated schemas use milliseconds in an integer on SQLite and a timestamp on PostgreSQL.

[Bun can ship an executable](https://bun.com/docs/compiler) to a machine without Bun installed. File reads and dynamic imports need [packaging checks](https://bun.com/docs/compiler/compatibility), especially for migrations and web assets. If using [Drizzle's Bun SQLite driver](https://orm.drizzle.team/docs/sqlite/connect-bun-sqlite), [Bun documents](https://bun.com/docs/runtime/sqlite) synchronous calls and Apple's system SQLite on macOS, including persistent WAL files and restrictions on extensions. Measure whether an import delays live requests. Verify the SQLite build on both machines. These caveats depend on the driver selected.

### Go

[Go's embed package](https://pkg.go.dev/embed) and [net/http](https://pkg.go.dev/net/http#FileServerFS) can serve built web assets from the executable. [Goose](https://github.com/pressly/goose#embedded-sql-migrations) can ship SQL migrations the same way. [oapi-codegen](https://github.com/oapi-codegen/oapi-codegen) works in the other direction from oRPC, generating Go handlers and clients from an OpenAPI contract.

[modernc.org/sqlite](https://pkg.go.dev/modernc.org/sqlite) lists macOS and Linux on Arm and x86-64 without cgo. For PostgreSQL, [pgx](https://pkg.go.dev/github.com/jackc/pgx/v5/stdlib) also works through Go's database/sql. [sqlc](https://docs.sqlc.dev/en/latest/tutorials/getting-started-sqlite.html) generates typed Go from SQL. Its [support matrix](https://docs.sqlc.dev/en/latest/reference/language-support.html) rates Go generation for PostgreSQL stable and SQLite beta. Try the batch update and job claim queries before relying on generation. Handwritten database/sql queries remain an option.

[PocketBase](https://pocketbase.io/docs/) illustrates another option for Go. It combines SQLite, authentication, realtime subscriptions and an API in a standalone app or Go framework. Its authors warn that upgrades before 1.0 can require manual migrations. That matters if founders should be able to update unattended.

### Rust

[Axum on Tokio](https://docs.rs/axum/latest/axum/) can serve an HTTP API alongside [embedded assets](https://docs.rs/rust-embed/latest/rust_embed/). [utoipa-axum](https://docs.rs/utoipa-axum/latest/utoipa_axum/) generates OpenAPI from annotated handlers. [SQLx](https://github.com/transact-rs/sqlx) offers bundled or system SQLite and a PostgreSQL driver. Its [migration macro](https://docs.rs/sqlx/latest/sqlx/macro.migrate.html) embeds SQL in the binary.

[SQLx's checked queries](https://docs.rs/sqlx/latest/sqlx/macro.query.html) flag mismatches between SQL and schema at build time. The build needs a matching schema or prepared metadata. A checked query targets a particular database engine. Supporting both would require checking each path. Also test a release that adds only a migration. SQLx documents how to make Cargo notice the new file.

## Who grants access?

Signing into a browser, authorizing a desktop app and letting an agent act later involve different checks. A native public client using OAuth should open the system browser and use an authorization code with PKCE under [RFC 8252](https://datatracker.ietf.org/doc/html/rfc8252). For MCP over stdio, the [July 2026 specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) recommends credentials supplied through the environment. A small local adapter could use that grant to call the running service.

For protected HTTP MCP following that specification, the service advertises its authorization server and verifies that tokens are intended for this resource. The issuer can live in the app or elsewhere. [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) requires Origin validation and recommends binding local servers to loopback. For a VPS, test discovery and sign-in at the public HTTPS address or over the chosen private network. If the service URL changes, check whether clients need a new grant for that resource.

| Path | Browser and team accounts | What the HTTP MCP integration still needs |
| --- | --- | --- |
| TypeScript | Better Auth documents [Hono sessions](https://better-auth.com/docs/integrations/hono) and [organization roles](https://better-auth.com/docs/plugins/organization). | Its [MCP plugin](https://better-auth.com/docs/plugins/mcp) combines token issuance and resource metadata. Configure the client registration profile, consent and allowed operations. Test the actual clients against that profile. |
| Go | [Authboss](https://github.com/aarondl/authboss) takes application implementations for storage and sessions. | The [Go SDK](https://github.com/modelcontextprotocol/go-sdk/blob/main/docs/protocol.md) wraps HTTP requests with bearer checks and calls a supplied token verifier. Choose an issuer. [ZITADEL's Go library](https://github.com/zitadel/oidc) provides an OpenID Connect provider implementation. MCP compatibility still needs testing. |
| Rust | [axum-login](https://docs.rs/axum-login/latest/axum_login/) supplies middleware around application-defined users and authentication. | The [official SDK example](https://github.com/modelcontextprotocol/rust-sdk/blob/main/examples/servers/src/simple_auth_streamhttp.rs) checks demo tokens. [oauth-provider-axum](https://docs.rs/oauth-provider-axum/latest/oauth_provider_axum/) offers issuer and bearer routes, leaving sign-in, consent UI and request protections to the app. Its maturity needs evaluation. |

Of these options, Better Auth documents the most complete path from a team sign-in to an MCP grant. The advantage shrinks if only a local agent needs access, or if operators already supply a compatible issuer. On every path, [check permissions on each request](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html). Test whether removing a teammate's access also stops an old approval or scheduled run that depended on it.

## When PostgreSQL changes the answer

[SQLite in write-ahead logging (WAL) mode](https://www.sqlite.org/wal.html) allows concurrent readers and one writer at a time. Keep the files on the host's local disk. A batch that holds a write transaction open while calling the CRM can stall everyone else's edits. Try claiming work in a short transaction, doing the network call outside it and recording the outcome separately.

[PostgreSQL](https://www.postgresql.org/docs/current/tutorial-arch.html) adds a database server to operate. It becomes worth testing when independent writers contend or multiple workers need to claim different rows. Its [SKIP LOCKED documentation](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE) specifically describes competing consumers of a queue. Team size alone gives no useful threshold.

Queue choices can pull the database decision forward. [River for Go](https://riverqueue.com/docs/sqlite) calls SQLite support experimental. [Apalis for Rust](https://docs.rs/apalis/latest/apalis/) lists SQLite and PostgreSQL. TypeScript candidates include [Liteque](https://github.com/karakeep-app/liteque) for SQLite and [pg-boss](https://github.com/timgit/pg-boss) for Node and PostgreSQL. For each, check whether the approval and job can commit together on the chosen driver. No queue can infer from a local crash alone whether the CRM accepted the last request. [Study 001 follows that failure](../001-market-landscape/systems/durable-work.md#4-journey-b-crash-after-an-external-side-effect).

## A move worth rehearsing

1. **Start on the Mac.** Import leads while another client edits a record. Measure edit latency and job delays. Close the window, log out and sleep through a scheduled run in separate trials. Record which runs appear on return.
2. **Interrupt the batch.** Stop the host after the CRM accepts one update but before success is recorded. Keep the old scheduler disabled. Preserve the request identifier and make uncertain outcomes visible before retrying.
3. **Restore on Linux.** SQLite's [online backup API](https://www.sqlite.org/backup.html) produces a [portable snapshot](https://www.sqlite.org/onefile.html). Copying the live main file alone can [lose committed WAL data](https://www.sqlite.org/wal.html). For PostgreSQL, rehearse a [dump and restore](https://www.postgresql.org/docs/current/backup-dump.html) and account for [cluster roles outside the database dump](https://www.postgresql.org/docs/current/app-pgdump.html). In either case include external attachments, configuration and a recovery or reconnection path for secrets.
4. **Resume once.** Open a saved record from the browser and an older desktop client, check the attachment, reconnect the agent and verify who may resume the batch. Wake the Mac. Confirm that only the VPS runs the next occurrence.

This rehearsal uses the same database engine on both hosts. Moving from SQLite to PostgreSQL adds data conversion and a second set of migration tests. The evidence for taking on that work would be measured delays or a recovery requirement the first engine cannot meet.
