# Snowblocks

See [README.md](README.md) for the product idea. Keep internal planning in Notion.

## Commands

- `just setup` — check prerequisites, install pinned dependencies and prepare safe local defaults.
- `just dev` — start the standalone Rust server and browser client.
- `just fresh` — start over with a new database, the app and two seeded companies, without a question. Run `just stop` first, then this in the background, and wait with `just snowblocks dev doctor --wait 120`.
- `just stop` — stop what runs in this checkout.
- `just desktop` — launch the Tauri desktop app against the server.
- `just snowblocks` — the CLI that people and their agents use, here also as any seeded person, and to seed and check the instance. Start with `--help`.
- `just verify` — run the portable verification suite locally and in CI (requires no T3 credentials or provider subscriptions).
- `just affected` — while building, run the checks that your change affects and say why. Compares with `main`. On a ticket branch, pass `--base` with the integration branch. `--list` runs nothing.
- `just test-all` — run every local check side by side, or only the suites you name.
- Run focused `cargo` and `bun` commands directly for fast feedback while editing.

## From start to handoff

- **Start** in a checkout of your own with a fresh, seeded instance: `just setup` once, then `just fresh`.
- **In each ticket**, use what you changed with `just snowblocks` as the people it affects and run `just affected`. [`verify-snowblocks`](.agents/skills/verify-snowblocks/SKILL.md) explains how to drive the app. The CLI and the tools of agents are part of the product. So a feature is finished when its command and its tool exist or have a written reason, the command reads well in text and JSON, and both are on its page in the feature map. Extend its seed data if the seed does not show it yet. Report what you ran and what remains unverified.
- **The second-to-last ticket of a spec** reaches its goals as a stranger would, with the CLI and with the tools of agents, and fixes what makes someone guess. [issue-tracker.md](docs/agents/issue-tracker.md#from-decision-to-delivery) says how.
- **The last ticket of a spec** verifies the integrated app. Run [`snowblocks-review`](.agents/skills/snowblocks-review/SKILL.md) in place of the built-in `code-review` and fix step of `/implement-spec`, then follow [handoff.md](docs/agents/handoff.md) to a green pull request.
- **Pull requests** open as drafts. Leave a green one open by default. Merge only when explicitly requested. If requested during implementation or later, verify the final revision and merge once green without asking again. A PR unchanged since its review needs no second retrospective.

## Agent skills

Repository skills live in `.agents/skills`, also exposed at `.claude/skills`. [skills.md](docs/agents/skills.md) says what each is for and how third-party ones are pinned. Use `shadcn`, `impeccable` and `frontend-design` for interface work.

`implement-spec`, `tdd`, `retro`, `visual-pr` and `writing-for-agents` are installed in your harness. Confirm it can reach the required skills before starting.

### Issue tracker

Track work in Artheon’s Snowblocks project in Notion. See [issue-tracker.md](docs/agents/issue-tracker.md).

### Product research

Before designing a native block, study real user journeys in one to three relevant products. Follow [product-research.md](docs/agents/product-research.md).

### Engineering

- Start with a failing example of what a user or caller can observe. Use synthetic data and expected results independent of the implementation. Keep exact model versions, personal account choices, private plans and records, credentials and agent transcripts out of Git.
- When a correction repeats, prevent it through the design, types or an automated check. Show that the check catches the original mistake. Reserve written rules for judgment calls.
- Before delegating, verify the repository, base commit, worktree state and required skills. Confirm integrated commits are preserved on the integration branch before removing a worktree.
- Stop only processes you started, by the ID you recorded.

### Rules and what enforces them

When a correction repeats, add its rule here with a check. Drop a rule once its mistake cannot happen.

| Rule | Enforced by |
| --- | --- |
| Only a reason from the instance is a refusal. Any other failed change has an unknown outcome. | `knownRefusal()` and a lint rule in `scripts/lint-rules.ts` |
| Web code is grouped by feature. Imports go `routes`, `app`, `features`, `sync`, `components`, `lib`, never in a circle and never from the shell. | `import/no-cycle` and `imports-go-down` in `.oxlintrc.json` |
| A web file has at most 500 lines. | `max-lines` in `.oxlintrc.json` |
| A link leads to a page that exists. | The router type in `apps/web/src/app.tsx` |
| Test databases never outlive their run for long. The next run removes those of a killed one. | `scripts/postgres.ts`, `just test-runner` on demand |
| Every write takes a turn, every query is checked, and only the turn writes the history. | Clippy with `clippy.toml`, `just check-sql` |
| The saved queries fit the migrations. | `just check-queries`, also in CI |
| The feature map shows every command with its tool or the reason for none, and every operation, and the CLI takes what it shows. | A test in `apps/cli-dev/src/map.rs`, in `just verify` |
| Whatever the command line suggests or asks names the instance and workspace it is about. | `apps/web/test/suggestions.mts`, in `just test-snowblocks` |
| The program that people install holds nothing for development. | `apps/cli/tests/released.rs`, in `just verify` |
| Whatever we pass on has its license in the package, starts on the systems we promise and names no folder of who built it. | `just release-files` stops otherwise |
| Nothing that trusts the key for tests is published. | `just check-publishable`, tried in `just test-release` and `just test-publish` |
| Only one step can read the release key, it runs none of our code, and no pull request reaches it. | `just check-ci` |
| What is public never changes, and publishing can go on after an interruption. | `scripts/release/publish.ts`, tried in `just test-publish` |
| A change that people get says so in one sentence for them. | `just check-notes`, in CI with the base of the pull request |
| Nothing is saved after access ended. | `just test-database` |
| Suites share one build. | `just test-all` |
| All checkouts together stay below the PostgreSQL limit of macOS. A suite takes its turn before it starts a database. | `scripts/queue.ts`, `Postgres.disposable()`, `just test-queue` |
| Suites pass beside a running instance and touch nothing of it. | `just test-all` while it runs, see [handoff.md](docs/agents/handoff.md) |
| Every suite and journey belongs to a change that runs it. A path without a rule runs everything. | `scripts/affected.ts`, `just test-affected` |
| No check expects our version as text, which the next release would break. | `just check-versions` for the journeys and scripts, `Versions::of` for the server |
| A ready-made app that shipped never loses its ID or its logo. | `just check-catalog` |
| Nothing is killed by name or pattern, which also ends the user's own programs. | `just check-kills` for files, a hook in `.claude/settings.json` for the shell of one agent program, otherwise review |
| A failure keeps its log, and passing alone does not explain it. | `just test-all` for the log, review for the cause |
| Every operation of the API has an action or a written reason, every action a command, and one that is no tool for agents says why. | The table in `crates/actions`, checked by `just verify` |
| What only an administrator of a Mac can do is tried before each release, and never on a Mac that somebody keeps. | `whole-mac` in `.github/workflows/release.yml`, `just test-publish` for the refusal |
| The desktop app allows exactly the operations it needs. | `apps/desktop/tests/sign_in.rs` |
| Commits and pull requests carry no generated trailers. | `.claude/settings.json` for one agent program, otherwise review |
| Tests fail for the right reason, not because the computer is busy. | Review, with [CODING_STANDARDS.md](CODING_STANDARDS.md) |

### Triage labels

Use the five default labels in [triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Use one glossary and one set of decision records. See [domain.md](docs/agents/domain.md).
