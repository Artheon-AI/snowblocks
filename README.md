# Snowblocks

A workspace for solo founders, small teams and go-to-market engineers. It puts the apps your team uses in one place, in the browser, on a phone, on the desktop and in the terminal, and lets your own agents work there too.

![A Snowblocks workspace with the apps of an example company](docs/images/workspace.png)

> **Early development.** There is no release to install yet, and things change without notice. You can try Snowblocks [from a checkout](#try-it) today.

## What works today

- **Blocks.** Each app your team uses is a block that everyone finds in the same place. Add ready-made ones or your own, for the team or only for yourself.
- **Contacts, companies and deals.** Every workspace has a CRM: fast tables that a team edits at once, a page for each record, and a history that says who changed what and takes it back.
- **Tasks, notes and files.** Give a task a day and an owner, write a note together or attach a file to a record.
- **Teams.** Workspaces, invitations and four roles: Owner, Admin, Editor and Viewer.
- **Live changes.** What one person changes appears for the others, usually within a second.
- **Command line and agents.** `snowblocks` does in a terminal what people do in the app. Agents such as Claude Code and Codex connect through MCP and act as you.
- **Your own server.** Everything runs on a machine you choose, with your records in PostgreSQL and uploaded files in a folder beside it.

More built-in blocks, automation and AI are planned.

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

`just fresh` builds Snowblocks, which can take some minutes the first time, and starts it with two example companies. Once it says **Snowblocks dev is ready**, open the address beside **Web client** and sign in as `adam`. The password of all example people is `PASSWORD` in [people.rs](apps/cli-dev/src/seed/people.rs). It is public, so keep nothing real in there. Ctrl-C stops it, and `just dev` starts it again with its data.

For the command line, open a second terminal in the same folder while it runs:

```sh
eval "$(mise env -s bash)"    # -s zsh for Zsh
just snowblocks block list -w Tidewell --as adam
```

Your own agent needs the same address with `/mcp` at the end, and your yes in the browser. In Claude Code, use the port beside **Web client** in place of `5173` if yours differs:

```sh
claude mcp add --transport http snowblocks http://127.0.0.1:5173/mcp
claude mcp login snowblocks
```

## Learn more

- [Use Snowblocks](docs/using.md): workspaces, teams, blocks and what happens when the connection drops
- [Accounts, terminals and agents](docs/accounts.md), also what an agent may do
- [Run a server](docs/server.md), [with Docker Compose](docs/compose.md), and [restore a copy](docs/restore.md), all from the first release on
- [Develop Snowblocks](docs/development.md) and [why it is built this way](docs/adr)
- [Research](research/README.md) on similar products and how they work

## License

[AGPL-3.0-only](LICENSE), © 2026 Artheon. If you run a changed version for others over a network, you share its source under the same license. Third-party material keeps its own license.
