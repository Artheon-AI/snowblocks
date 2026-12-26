# Delivery and handoff procedure

Use this in the last ticket of a spec, once all others are integrated on the integration branch. A change without a spec, such as a bug fix, starts at step 2. The pull request is still a draft, so pushes use no hosted runner time.

## 1. Review and verify the integrated app

Run [`snowblocks-review`](../../.agents/skills/snowblocks-review/SKILL.md) to its end. Keep temporary rehearsals, such as a deliberate contract break to prove CI, on a separate pull request that is closed without merging.

## 2. Run final local verification, push, and mark ready

1. Run `just test-all` while the instance of this checkout runs (`just fresh`), which shows a suite that reaches outside its own ports and databases. Run it also when `just affected` passed while you built, because that runs only a part. It runs `just verify`, the desktop check and every suite except those on demand, builds once and runs side by side what fits, in a few minutes. It needs local PostgreSQL server tools, Docker and Playwright Chromium and WebKit, and includes the desktop suites on macOS. Suites that need PostgreSQL wait for their turn when other checkouts run theirs, and say what they wait for. The last line names the tested commit. Name suites to repeat only those, such as `just test-all test-remote`. A test that passes when run again alone is not explained by that, so name the failed assertion and its cause, or list the failure as open.
2. Confirm a clean checkout (`git status` shows no tracked modifications). Then check by hand what no suite covers:
   - How changed screens look and work, in your browser tools.
   - Behavior that exists only in the desktop app, with Computer Use through a Codex subagent, when it changed or the user asks. `just desktop-trial` opens the real app on synthetic data.
   - Phone sign-in behind your own HTTPS proxy, with `just remote-trial`, when addresses, origins, cookies or the proxy setup changed.
   - How the checks start, stop and clean up, with `just test-runner` and `just test-runner-desktop`, when `runner.mts`, `scripts/postgres.ts` or the start of a suite changed.
   - How fast changes arrive, with `just test-pace`, when the way they are told changed.
3. Add one sentence for the people who use Snowblocks to [releases/next](../../releases/next/README.md), and run `just check-notes BASE` with the base of the pull request. Then push the verified integration branch to the draft PR.
4. Now that everything is built, tested, verified and reviewed, write the text of the pull request with the `visual-pr` skill. It waits to be asked for by name, and this asks for it. The repository is public, so save the draft in `.scratch/` and leave out links to tickets and plans.
5. Mark the real PR ready for review as the final local step.

## 3. Wait for actual green CI on the latest revision

- Wait for GitHub Actions ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)) to finish with actual `success` on the latest ready head SHA.
- A skipped draft run never counts as passing verification.
- Confirm that `verify-linux` (`just verify` without desktop SDK) and `journeys-linux` (database, CLI and key browser journeys) and both `release-linux` (the released packages on clean servers) passed. CI runs only the key journeys, so `just test-all` in step 2 is what proves the others.
- `desktop-macos` (`just desktop-check`) runs after the merge, when the desktop app or something it is built from changed. After such a merge, confirm that it passed ([`desktop.yml`](../../.github/workflows/desktop.yml)), and fix a failure in a pull request of its own.
- No desktop journey runs in CI. It would need a macOS runner with PostgreSQL, a browser and an unlocked Keychain, to repeat what `just test-desktop` proves in under a minute as part of `just test-all` before the hand-off. The part that people would lose most by, which operations the host allows and to whom it gives a session, is tested in `apps/desktop/tests` and runs on `main` with `just desktop-check`. Reconsider this when someone without a Mac changes the desktop app.
- If any hosted check fails, reproduce it locally with the printed command, fix and re-verify locally, push the update, and wait for actual green CI on the new head SHA.

## 4. Report

- Hand off one concise summary containing:
  - PR URL and exact verified commit SHA.
  - Local checks, hosted CI runs (links and timings), and any manual verification performed.
  - What `snowblocks-review` reported.
- [AGENTS.md](../../AGENTS.md) says when to merge, and [issue-tracker.md](issue-tracker.md) when to close the issues.
- After a large spec and before a release, run `/maintain-verification-skill`. Its corrections get a pull request of their own.
