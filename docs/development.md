# Develop Snowblocks

For whoever changes the code. [Try it](../README.md#try-it) has the first start. Agents begin with [AGENTS.md](../AGENTS.md).

## What you need

| | macOS | Debian or Ubuntu |
| --- | --- | --- |
| Compiler and Git | `xcode-select --install` | `sudo apt-get install build-essential git curl ca-certificates libssl-dev pkg-config` |
| PostgreSQL | `brew install postgresql@17` | `sudo apt-get install postgresql` |
| Rust | [rustup](https://rustup.rs), which reads the version from [rust-toolchain.toml](../rust-toolchain.toml) | The same |
| Everything else | [mise](https://mise.jdx.dev), which reads [mise.toml](../mise.toml) | The same |

PostgreSQL has to include `initdb` and `pg_ctl`, which the client library alone lacks. Run Snowblocks as a normal user, never as root.

`eval "$(mise env -s bash)"` works for one terminal, so repeat it in each new one. If you manage the tools yourself, run `SNOWBLOCKS_SKIP_MISE=1 just setup`, which says what does not fit.

Journeys in a browser need `bun run --cwd apps/web playwright install chromium firefox webkit`. On Linux, add `--with-deps` if system libraries are missing.

The desktop app needs nothing more on macOS. On Debian or Ubuntu:

```sh
sudo apt-get install wget file libxdo-dev libssl-dev libayatana-appindicator3-dev \
  libdbus-1-dev librsvg2-dev libwebkit2gtk-4.1-dev libgtk-3-dev pkg-config
```

## Run it

| Command | What it does |
| --- | --- |
| `just fresh` | Deletes the database and files of this checkout and starts with two example companies |
| `just dev` | Starts with the data that is there |
| `just stop` | Ends whatever still runs in this checkout, from any terminal |
| `just snowblocks` | The command line for this checkout. `--as NAME` acts as an example person, and `dev` seeds and checks the instance |
| `just desktop` | Opens the desktop app on the server that runs |

`just --list` has all others. `just snowblocks dev people` says who works where in the example companies. Their password is in [people.rs](../apps/cli-dev/src/seed/people.rs), and it is public. `just snowblocks dev doctor` says whether the instance is ready and runs your current code.

`just fresh` and `just reset-db` refuse a database that was ever started with a public address, because it may belong to a real instance.

To try the first setup, run `just stop`, `just reset-db` and `just dev`, then `just setup-code` in another terminal. If you lose the password of an administrator there, `just recover-admin` sets a new one.

### Several checkouts

Each checkout has its own database, and its ports are in its `.env`. In a Git worktree `just setup` chooses two free ports. `just worktree NAME` makes a worktree beside the main checkout, on a new branch and set up. On a Mac it starts with the dependencies this checkout has compiled, so build here first. When you no longer need it, run `just stop` in it and then `git worktree remove`. Its branch stays. A second clone gets the usual 3001 and 5173, so change `SNOWBLOCKS_PORT` and `SNOWBLOCKS_WEB_PORT` in its `.env` by hand if both should run. A variable in front of a command counts more than `.env`. [.env.example](../.env.example) explains the settings.

### PostgreSQL

For a [move](restore.md#make-a-copy-or-move-to-another-machine), include the hidden `.snowblocks` mark. If `just snowblocks dev doctor` warns about files, [check the disk and backup](restore.md#if-the-folder-of-files-is-wrong). In a disposable checkout `just fresh` starts both the database and files over.

It starts and stops with Snowblocks, keeps its data in `.data/postgres` and listens only on a private socket. Uploaded files live in `.data/files`. For a [backup or move](restore.md), run `just stop`, copy `.data/postgres` first and then `.data/files`. Each copy needs its own folder. Both go with `just fresh` or `just reset-db`. There is no service or password to set up.

- **Several versions are installed.** `SNOWBLOCKS_PG_BIN=/usr/lib/postgresql/16/bin just dev` chooses one. A database keeps the major version that made it.
- **It says that the database is running after the computer crashed.** Then `.data/postgres/postmaster.pid` can name a process that is another program by now. Look with `ps -p` and the number in its first line. If that is not `postgres`, delete the file.
- **You have a PostgreSQL of your own.** Put the folder of its socket into `SNOWBLOCKS_DATABASE_SOCKET`. Port 5432 and a role and database called `snowblocks` are expected. Set `SNOWBLOCKS_FILES` to an existing private folder for that instance. Without it, records work but uploads do not.

### Open a checkout from another device

A checkout answers only on its own machine. To open it on a phone, build the client with `just web-build`. Then put this into `.env`, start `just server` and lead an HTTPS proxy to its port:

```sh
SNOWBLOCKS_WEB_DIR=apps/web/dist
SNOWBLOCKS_PUBLIC_ORIGIN=https://crm.example.com
```

The proxy [has to do the same](server.md#behind-your-own-proxy) as on a server. `just remote-trial` does it with throwaway data, and `just remote-trial --origin https://NAME` with an address in your private network.

## Check a change

```sh
just check rename      # while you build
just test-all          # once, when the change is complete
```

- **`just check`** takes half a minute to a minute once everything is built. It always runs format, lints, types, the checks of SQL and of the API, Rust tests, database tests, web tests and the sign-in journeys. Name the journeys of your change. A name also matches all that begin with it. An unknown one gets you the list. Unused code is only a warning here.
- **`just test-all`** runs all journeys as well, and refuses code that nothing uses. Name suites or journeys to run only those, with what they need built first. On Linux and on a Mac with less than 24 GB of memory it does less at once.
- **By name only** run the suites for the desktop app, the long sync test (`converge-browser`), the launcher, releases and setup. Both commands say when your change needs one, but do not start it.

One run at a time uses a checkout, and another one waits. A run goes on after a failure and reports all of them, each with its log and the command that repeats only that, such as `just journey rename`. While you edit, `cargo nextest run -p PACKAGE NAME` and `bun run --cwd apps/web test FILE` are faster still.

Suites use databases and ports of their own, so an instance can go on running. [CODING_STANDARDS.md](../CODING_STANDARDS.md) says what makes a good test here.

`just desktop-trial` opens the real desktop app on example data, apart from your own.

## After you change

| What | Do this |
| --- | --- |
| The API | `just generate-api`, and commit the result |
| A query or a migration | `just prepare-queries`, and commit `apps/server/.sqlx` |
| The database schema | Add the next numbered file in `apps/server/migrations`. Never change one that was applied, not even a comment |
| A page or its address | `just dev` writes the list of routes anew while it runs |
| What people can do | Follow [how to add an action](adr/0010-one-table-of-actions.md#how-to-add-an-action), which gives it a command and an agent tool |
| Data that everyone sees | Read [Shared data](shared-data.md) first |
| What the server and older apps say to each other | The comments in [levels.rs](../crates/local/src/levels.rs) say which number to raise |
| A dependency | A new version waits three days, and [deny.toml](../deny.toml) refuses known holes and other licenses. An exception needs a reason and a date |

## Where things are

| Folder | What is in it |
| --- | --- |
| `apps/server` | The server in Rust. Each feature has a folder with its routes in `http.rs`, and `platform` has what all of them need |
| `apps/web` | The React client for the browser and the desktop app |
| `apps/desktop` | The Tauri app around it, which keeps the session and sends every request |
| `apps/cli` | `snowblocks`, for people and their agents |
| `apps/cli-dev` | The same with `--as` and `dev`, only for development. The example companies are in `src/seed` |
| `packages/api-client` | The description of the API and the TypeScript client made from it |
| `crates/actions` | What someone can do, once for the command line and the agent tools |
| `crates/local` | What the programs share, such as levels and addresses |
| `crates/setup`, `crates/release` | Setting up a server, and getting signed files |
| `catalog` | The [ready-made apps](../catalog/README.md) |
| `scripts` | What `just` runs. `scripts/release` makes [a release](release.md) |

[GLOSSARY.md](../GLOSSARY.md) has our words, and [adr](adr) the decisions with their reasons.
