# Snowblocks

A self-hosted workspace for small go-to-market teams: a Rust server, a React client, a Tauri desktop app, and a command line that people and their agents use. It is in early development and has no release yet.

## What matters now

- **Quick steps.** Build for one instance, one workspace and one company, everything on the latest version, unless the issue asks for more.
- **People and agents.** What someone can do in the app, the command line and the agent tools can do too, from one table in `crates/actions` ([ADR 10](docs/adr/0010-one-table-of-actions.md)).
- **A public repository.** Plans, client names, credentials, transcripts, exact model versions and account choices stay out of Git. Plans live in Notion.

## Run it

Run `just setup` once in each new checkout or worktree. Then run `just stop`, `just fresh` in the background, and `just snowblocks dev doctor --wait 120`. `just fresh` replaces the database of this checkout, which is disposable. `just snowblocks --help` shows how to act as any seeded person, and `just --list` has everything else.

## Check it

- **While you build,** run `just check`, with the journeys that cover your change, such as `just check rename login`.
- **Then use what you built,** as the person it is for. The command line is the quickest way. Open a browser when people see the change, and stay until it looks right. When the desktop app's own code changed, run `just desktop-check` and try it with `just desktop-trial`. That and computer use need the screen of a Mac. On Linux, push your branch and start an agent on the Mac mini through T3 Code, in a worktree of that branch. It runs `just setup`, uses the app and reports what it saw. If you cannot reach that Mac, say what is left to try there.
- **At the end of a ticket or a fix,** run `just test-all` once.

Test the main flow, the edge cases that the issue names, and what would cost someone their work, their access or a true answer. The full suite looks after the rest of the product. A small fix may need no new test. Name rarer cases as known gaps.

After changing the API, run `just generate-api`, and `just desktop-check`, which finds a request that the desktop app does not allow yet. After changing a query or adding a migration, run `just prepare-queries`. A migration that was merged stays as it is, and a change is a new file.

Report what you ran and what stays unchecked.

## What no check catches

- End only processes and delete only branches that you made, by the ID or name you noted, never by a pattern. Other agents work on the same machine and in the same repository. Leave Docker Desktop open, also when you started it.
- Before you wait, see that the push or command you wait for went through. Let the wait end when it ends or fails, and look into it once it takes twice its usual time.
- A test that fails and then passes still has a cause. Find it, then repair the test, move it to a lower level or delete it.
- Pull requests open as drafts. Merge when the user asks, once the checks of the last commit pass. An earlier "merge when green" counts.
- Commits and pull requests carry no generated trailers.

## Read first

| Before you | Read |
| --- | --- |
| run a spec, delegate a ticket or finish a pull request | [building.md](docs/agents/building.md) |
| read or change an issue | [issue-tracker.md](docs/agents/issue-tracker.md) |
| name something or change a decision | [GLOSSARY.md](GLOSSARY.md) and the matching record in `docs/adr`, as [domain.md](docs/agents/domain.md) says |
| read, write or migrate saved data | [shared-data.md](docs/shared-data.md) |
| write a test, change what a screen shows or review code | [CODING_STANDARDS.md](CODING_STANDARDS.md) |
| drive the running app | the [`verify-snowblocks`](.agents/skills/verify-snowblocks/SKILL.md) skill |
| design a screen | the `impeccable` and `shadcn` skills, in [`.agents/skills`](docs/agents/skills.md) |
| design a native block | [product-research.md](docs/agents/product-research.md) |
| touch packages, signing or publishing | [release.md](docs/release.md) |
