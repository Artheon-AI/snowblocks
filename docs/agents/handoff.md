# Delivery and handoff procedure

Use this procedure once all implementation phases for a spec are integrated on the integration branch and before handing off or merging the pull request.

## 1. Keep iteration local on a draft PR

- Open the implementation PR as a draft and iterate locally. Draft opens and draft pushes consume no hosted GitHub Actions runner time.
- Keep temporary rehearsals (such as deliberate contract-break CI proofs) on a separate disposable PR and close that PR without merging. Never land a deliberately broken revision on the integration branch.

## 2. Run integrated review, fixes, retro, and correct

- Run [`snowblocks-review`](../../.agents/skills/snowblocks-review/SKILL.md) once on the integrated draft in place of the built-in review and fix step:
  1. Pin the base SHA, head SHA, full diff, originating spec, and repository standards.
  2. Run independent read-only cross-provider reviews in parallel. Reviewers report every real problem they can show.
  3. Give one fresh agent the spec, the code and all reviews. It decides per cause, with a reason, and then fixes on the integration branch.
  4. Run `/retro` and then `/correct` sequentially in separate fresh subagents, passing session references privately (keep transcripts, exact model versions, personal account choices, credentials, and private tracker links out of Git).
  5. When `/correct` adds a prevention check for a recurring mistake, demonstrate that the check catches the original failure.

## 3. Run final local verification, push, and mark ready

1. Run `just test-all`, also when `just affected` passed while you built, because that runs only a part. It runs `just verify`, the desktop check and every suite except those on demand, builds once and runs side by side what fits, in a few minutes. It needs local PostgreSQL server tools and Playwright Chromium and WebKit, and includes the desktop suites on macOS. Suites that need PostgreSQL wait for their turn when other checkouts run theirs, and say what they wait for. The last line names the tested commit. Name suites to repeat only those, such as `just test-all test-remote`. A test that passes when run again alone is not explained by that, so name the failed assertion and its cause, or list the failure as open.
2. Confirm a clean checkout (`git status` shows no tracked modifications). Then check by hand what no suite covers:
   - Visual or native runtime behavior that changed, in the browser or the desktop app. `just desktop-trial` opens the real app on synthetic data.
   - Phone sign-in behind your own HTTPS proxy, with `just remote-trial`, when addresses, origins, cookies or the proxy setup changed.
   - How the checks start, stop and clean up, with `just test-runner` and `just test-runner-desktop`, when `runner.mts`, `scripts/postgres.ts` or the start of a suite changed.
   - How fast changes arrive, with `just test-pace`, when the way they are told changed.
3. Push the verified integration branch to the draft PR.
4. Mark the real PR ready for review as the final local step.

## 4. Wait for actual green CI on the latest revision

- Wait for GitHub Actions ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)) to finish with actual `success` on the latest ready head SHA.
- A skipped draft run never counts as passing verification.
- Confirm that `verify-linux` (clean `just verify` without desktop SDK + `just check-queries`, `just test-database`, `just test-snowctl`, `just test-instance-browser`, `just test-remote` and `just test-browser`) passed, and that `desktop-macos` (`just desktop-check`) passed whenever desktop-relevant files changed.
- No desktop journey runs in CI. It would need a macOS runner with PostgreSQL, a browser and an unlocked Keychain for each pull request, to repeat what `just test-desktop` proves in under a minute as part of `just test-all` before the hand-off. The part that people would lose most by, which operations the host allows and to whom it gives a session, is tested in `apps/desktop/tests` and runs in CI with `just desktop-check`. Reconsider this when someone without a Mac changes the desktop app.
- If any hosted check fails, reproduce it locally with the printed command, fix and re-verify locally, push the update, and wait for actual green CI on the new head SHA.

## 5. Report and respect merge authority

- Hand off one concise summary containing:
  - PR URL and exact verified commit SHA.
  - Local checks, hosted CI runs (links and timings), and any manual verification performed.
  - Known gaps and dismissed findings with their reasons, questions for the owner, platform limitations, or unavailable reviewers.
- **Default**: leave the green, merge-ready PR open for maintainer review.
- **Explicit merge request**: if merge was explicitly requested during implementation or later, verify the final revision and merge once green without asking again. An unchanged PR needs no second retrospective.
- **Issue tracker closure**: keep delivered phases and the parent spec open until the verified PR merges. After merge, record the delivery summary (change link, checks, deviations, limits) and close the delivered phases and spec per [issue-tracker.md](issue-tracker.md).
