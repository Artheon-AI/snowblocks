# Snowblocks

A workspace for solo founders, small teams and go-to-market engineers. It puts the apps your team uses in one place, in the browser, on a phone, on the desktop and in the terminal, and lets your own agents work there too.

![A Snowblocks workspace with the apps of an example company](docs/images/workspace.png)

> **Early development.** There is no release to install yet, and things change without notice. You can try Snowblocks [from a checkout](#try-it) today.

## What works today

- **Blocks.** Each app your team uses is a block that everyone finds in the same place. Add ready-made ones or your own, for the team or only for yourself.
- **Teams.** Workspaces, invitations and four roles: Owner, Admin, Editor and Viewer.
- **Live changes.** What one person changes appears for the others, usually within a second.
- **Command line and agents.** `snowblocks` does in a terminal what people do in the app. Agents such as Claude Code and Codex connect through MCP and act as you.
- **Your own server.** Everything runs on a machine you choose, with your data in PostgreSQL.

Built-in blocks, automation and AI are planned.

## Try it

You need macOS or Linux, Git, a C compiler, [Rust](https://rustup.rs), [mise](https://mise.jdx.dev) and the PostgreSQL server tools. [What you need](docs/development.md#what-you-need) has the commands for each system.

```sh
git clone https://github.com/Artheon-AI/snowblocks.git
cd snowblocks
mise trust mise.toml && mise install
eval "$(mise env -s bash)"    # -s zsh for Zsh
just setup
just fresh
```

`just fresh` builds Snowblocks, which takes some minutes the first time, and starts it with two example companies. Once it says **Snowblocks dev is ready**, open the address beside **Web client** and sign in as `adam`. The password of all example people is `PASSWORD` in [people.rs](apps/cli-dev/src/seed/people.rs). Everybody can read it there, so keep nothing real in this Snowblocks. Ctrl-C stops it, `just dev` starts it again, and another `just fresh` begins with new data.

For the command line, open a second terminal in the same folder while it runs:

```sh
eval "$(mise env -s bash)"    # -s zsh for Zsh
just snowblocks block list -w Tidewell --as adam
```

To let your own agent in while it runs, give it the same address with `/mcp` at the end, and allow it in the browser. In Claude Code:

```sh
claude mcp add --transport http snowblocks http://127.0.0.1:5173/mcp
claude mcp login snowblocks
```

[Let an agent work for you](docs/accounts.md#let-an-agent-work-for-you) says what it may do.

## Learn more

- [Use Snowblocks](docs/using.md): workspaces, teams, blocks and what happens when the connection drops
- [Accounts, terminals and agents](docs/accounts.md)
- [Run a server](docs/server.md), [with Docker Compose](docs/compose.md), and [restore a copy](docs/restore.md), all from the first release on
- [Develop Snowblocks](docs/development.md) and [why it is built this way](docs/adr)
- [Research](research/README.md) on similar products and how they work

## License

[AGPL-3.0-only](LICENSE), © 2026 Artheon. If you run a changed version for others over a network, you share its source under the same license. Third-party material keeps its own license.
