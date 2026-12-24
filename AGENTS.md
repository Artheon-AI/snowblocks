# Snowblocks

See [README.md](README.md) for the product idea. Keep internal planning in Notion.

## Commands

- `just setup` — check prerequisites, install pinned dependencies and prepare safe local defaults.
- `just dev` — start the standalone Rust server and browser client.
- `just fresh` — start over with a new database, the app and two seeded companies, without a question. Run it in the background and wait with `just snowctl doctor --wait 120`.
- `just stop` — stop what runs in this checkout.
- `just reset-db` — delete the development database of this checkout (asks first, needs `just dev` stopped).
- `just desktop` — launch the Tauri desktop app against the server.
- `just snowctl` — run any operation as a person and read the answer as JSON. Start with `--help`.
- `just verify` — run the portable verification suite locally and in CI (requires no T3 credentials or provider subscriptions).
- `just affected` — while building, run the checks that your change affects and say why. Compares with `main`, or with `--base REF` on a branch of a larger change. `--list` runs nothing.
- `just test-all` — run every local check side by side, or only the suites you name. Always before a handoff.
- Run focused `cargo` and `bun` commands directly for fast feedback while editing.

## Delivery and review workflow

- Open implementation PRs as drafts and iterate locally.
- During `/implement-spec`, invoke [`snowblocks-review`](.agents/skills/snowblocks-review/SKILL.md) once on the integrated draft in place of the built-in `code-review` and fix step. It runs the parallel review, one agent that weighs all findings and then fixes, and sequential `/retro` then `/correct` subagents (with private session references).
- Run `just verify` and affected checks locally, push, mark the PR ready as the final local step and wait for actual green CI on the latest revision (a skipped draft run never counts). See [handoff.md](docs/agents/handoff.md) for the full handoff checklist.
- **Merge authority**: Leave a green PR open by default. Merge only when explicitly requested; if requested during implementation or later, verify the final revision and merge once green without asking again. An unchanged PR needs no second retrospective. Keep the spec open until merge.

## Agent skills

- **Repository-owned**: [`snowblocks-review`](.agents/skills/snowblocks-review/SKILL.md) and [`verify-snowblocks`](.agents/skills/verify-snowblocks/SKILL.md), to check a feature in the running app (also exposed at `.claude/skills`).
- **Design skills** (third-party, pinned in `skills-lock.json`): `shadcn`, `impeccable`, `frontend-design`. Use them for interface work. See [skills.md](docs/agents/skills.md).
- **Verification and correction skills** (third-party, pinned in `skills-lock.json`): `correct`, `create-verification-skill`, `maintain-verification-skill`.
- **External workflow skills** (installed in your harness): `implement-spec`, `tdd`, `retro`, `writing-for-agents`. Confirm the active harness can reach the required skills before starting.

### Issue tracker

Track work in Artheon’s Snowblocks project in Notion. See [issue-tracker.md](docs/agents/issue-tracker.md).

### Product research

Before designing a native block, study real user journeys in one to three relevant products. Follow [product-research.md](docs/agents/product-research.md).

### Engineering

- Start with a failing example of what a user or caller can observe. Use synthetic data and expected results independent of the implementation. Keep exact model versions, personal account choices, private plans and records, credentials and agent transcripts out of Git.
- Verify the affected behavior during development and report what you ran and what remains unverified.
- When a correction repeats, prevent it through the design, types or an automated check. Show that the check catches the original mistake. Reserve written rules for judgment calls.
- Before delegating, verify the repository, base commit, worktree state and required skills. Confirm integrated commits are preserved on the integration branch before removing a worktree.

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
| The feature map names every operation, and its commands work. | A test in `apps/snowctl/src/map.rs`, in `just verify` |
| Nothing is saved after access ended. | `just test-database` |
| Suites share one build. | `just test-all` |
| All checkouts together stay below the PostgreSQL limit of macOS. A suite takes its turn before it starts a database. | `scripts/queue.ts`, `Postgres.disposable()`, `just test-queue` |
| Every suite and journey belongs to a change that runs it. A path without a rule runs everything. | `scripts/affected.ts`, `just test-affected` |
| A failure keeps its log, and passing alone does not explain it. | `just test-all` for the log, review for the cause |
| The desktop app allows exactly the operations it needs. | `apps/desktop/tests/sign_in.rs` |
| Commits and pull requests carry no generated trailers. | `.claude/settings.json` for one agent program, otherwise review |
| Tests fail for the right reason. | Review, with [CODING_STANDARDS.md](CODING_STANDARDS.md) |
| One agent weighs all review findings together before it fixes any, and gives a reason for each decision. | Judgment, with [`snowblocks-review`](.agents/skills/snowblocks-review/SKILL.md) |

### UI checks

- When a visual or manual check would help, use your browser tools against the local app. Focus on layout, styling and key interactions. When asked to test a full journey, follow the main happy path.
- Have a Codex subagent use Computer Use only when the user requests it or the spec changes Tauri-specific behavior. Test that behavior in the running desktop app.

### Triage labels

Use the five default labels in [triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Use one glossary and one set of decision records. See [domain.md](docs/agents/domain.md).
