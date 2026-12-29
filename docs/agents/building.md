# Build a spec

For whoever runs a spec, delegates a ticket or finishes a pull request.

## Start

Work in a checkout of your own with a clean `git status`, and note the base commit. Give an implementer pointers: the ticket, the part of the spec it belongs to and the commits it builds on. Tickets that do not block each other run side by side, each in its own worktree. `just worktree NAME` makes one from the current commit, on a Mac with the dependencies that this checkout has compiled. So build here first, with `just check`.

## Each ticket

It is done when, after merging the integration branch:

- `just test-all` passes, which takes about two minutes. The journeys that somebody names miss what the change broke elsewhere,
- the implementer used the change once, as [AGENTS.md](../../AGENTS.md#check-it) describes,
- a new action has its command, its agent tool and its page in the [feature map](../../.agents/skills/verify-snowblocks/features/README.md), or a written reason for having none.

Once the commits of a worktree are on the integration branch, run `just stop` in it and remove it.

## Finish

1. **Look at the whole.** Follow [`snowblocks-review`](../../.agents/skills/snowblocks-review/SKILL.md), in place of any other review step. It reads the code, uses the app and runs `just test-all`, all at the same time, then decides once and fixes once.
2. **Look back.** While the fixes are made, one fresh agent reads how the run went: where agents lost time and which mistakes came back. It changes a design, a check or an instruction when that clearly helps the next runs, and would rather remove something than add it. Often nothing needs to change. The method is in [correct](../../.agents/skills/correct/SKILL.md), without its table of rules, which we do not keep.
3. **Prove the last commit.** Merge both, run `just test-all`, then the suites it names. They count the whole branch, so a ticket runs only those for its own files. Meanwhile push, write the pull request with the `visual-pr` skill if you have it, and mark it ready. The Linux job starts then. Drafts of the text stay in `.scratch/`.
4. **Read the results yourself** on the newest commit. A skipped job proves nothing, and nobody may wake you when it is done. Reproduce a failure with the command it prints.
5. **Report** the pull request, the commit, what ran, what the review decided and what stays open. Merge if that was asked, then update the issues as [issue-tracker.md](issue-tracker.md) says.

A change without a spec needs only a review when it touches access or saved data, and steps 3 to 5.
