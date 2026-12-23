# Delivery and handoff procedure

Use this procedure once all implementation phases for a spec are integrated on the integration branch and before handing off or merging the pull request.

## 1. Keep iteration local on a draft PR

- Open the implementation PR as a draft and iterate locally. Draft opens and draft pushes consume no hosted GitHub Actions runner time.
- Keep temporary rehearsals (such as deliberate contract-break CI proofs) on a separate disposable PR and close that PR without merging. Never land a deliberately broken revision on the integration branch.

## 2. Run integrated review, fixes, retro, and correct

- Run [`snowblocks-review`](../../.agents/skills/snowblocks-review/SKILL.md) once on the integrated draft in place of the built-in review and fix step:
  1. Pin the base SHA, head SHA, full diff, originating spec, and repository standards.
  2. Run independent read-only cross-provider reviews in parallel and verify every finding against the code and spec.
  3. Hand confirmed, deduplicated fixes to one fresh implementer on the integration branch.
  4. Run `/retro` and then `/correct` sequentially in separate fresh subagents, passing session references privately (keep transcripts, exact model versions, personal account choices, credentials, and private tracker links out of Git).
  5. When `/correct` adds a prevention check for a recurring mistake, demonstrate that the check catches the original failure.

## 3. Run final local verification, push, and mark ready

1. Run `just verify` and confirm a clean checkout after it finishes (`git status` shows no tracked modifications).
2. Run affected targeted checks:
   - `just test-instance` and `just test-instance-browser` for instance, operator, account or workspace changes. These include the PostgreSQL launcher checks and require local server tools. For secure-cookie changes also run `just test-instance-webkit` with Playwright WebKit installed.
   - `just test-remote` and `just test-remote-webkit` for address, origin, cookie, proxy or phone sign-in changes. `just remote-trial` opens the same setup for a manual check.
   - `just test-browser` when web or browser behavior is affected.
   - `just desktop-check` on available native platforms when desktop, web, API client, workspace, toolchain, or CI files changed.
   - `just test-desktop` on macOS when desktop sign-in, stored credentials, links that leave the app or the native connection changed. Use `just desktop-trial` to exercise the real app on synthetic data.
   - Selective local browser or desktop UI checks when visual or native runtime behavior changed.
3. Push the verified integration branch to the draft PR.
4. Mark the real PR ready for review as the final local step.

## 4. Wait for actual green CI on the latest revision

- Wait for GitHub Actions ([`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)) to finish with actual `success` on the latest ready head SHA.
- A skipped draft run never counts as passing verification.
- Confirm that `verify-linux` (clean `just verify` without desktop SDK + `just test-instance-browser`, `just test-remote` and `just test-browser`) passed, and that `desktop-macos` (`just desktop-check`) passed whenever desktop-relevant files changed.
- If any hosted check fails, reproduce it locally with the printed command, fix and re-verify locally, push the update, and wait for actual green CI on the new head SHA.

## 5. Report and respect merge authority

- Hand off one concise summary containing:
  - PR URL and exact verified commit SHA.
  - Local checks, hosted CI runs (links and timings), and any manual verification performed.
  - Known gaps, platform limitations, or unavailable reviewers.
- **Default**: leave the green, merge-ready PR open for maintainer review.
- **Explicit merge request**: if merge was explicitly requested during implementation or later, verify the final revision and merge once green without asking again. An unchanged PR needs no second retrospective.
- **Issue tracker closure**: keep delivered phases and the parent spec open until the verified PR merges. After merge, record the delivery summary (change link, checks, deviations, limits) and close the delivered phases and spec per [issue-tracker.md](issue-tracker.md).
