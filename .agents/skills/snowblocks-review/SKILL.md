---
name: snowblocks-review
description: Integrated cross-provider review for Snowblocks. Use during implement-spec in place of the built-in code-review and fix step, or to review a Snowblocks branch against a base revision.
---

# Snowblocks Review

Run one integrated review pass on a pinned revision before marking a draft PR ready. Local builds and `just verify` require no T3 credentials; T3 is used only for the cross-provider review step below. Leave the PR open unless the user explicitly requested a merge, and keep the pass bounded to one review cycle.

## Steps

### 1. Pin revision and inputs

Resolve the base ref and `HEAD` (`git rev-parse <base> HEAD`), confirm `git diff <base>...HEAD` is non-empty, and verify the working tree has no unintended edits. Collect:

- Commit list (`git log <base>..HEAD --oneline`) and full diff command (`git diff <base>...HEAD`).
- Originating spec (issue pointer or path; state explicitly if none exists).
- Repository standards: `AGENTS.md`, `GLOSSARY.md`, relevant files in `docs/adr/`, and any coding-standards docs present in the repo.

**Done when:** base SHA, head SHA, non-empty diff, spec source (or explicit absence), and standards list are pinned before dispatching any reviewer.

### 2. Run three independent read-only reviewers in parallel via T3

Inspect available providers with T3 `orchestrator_capabilities` and apply the operator's personal harness/model settings. Keep exact model names and personal account choices out of Git.

Launch three fresh, read-only `review` delegates in parallel through T3 (`delegate_task` with `role: "review"`) — one each from **OpenAI**, **Anthropic**, and **Google** — giving all three the exact same brief:

- Pinned base and head SHAs, commit list, and `git diff <base>...HEAD`.
- Originating spec and repository standards list.
- Scope: inspect only (leave files, git state, and subagents untouched); report concrete findings across **spec fidelity** (missing requirements, wrong behavior, scope creep) and **standards/design** (repo conventions, safety, error handling, tests, maintainability), skipping issues tooling already enforces. Require file/line evidence and the violated spec line or standard for each finding.

Surface unavailable providers immediately. If one or two providers are unavailable, run the remaining independent reviewers and record the missing provider(s). If T3 is unavailable, report the limitation clearly rather than fabricating a multi-provider review; ordinary local verification still runs without T3.

**Done when:** every available provider has returned a review for the same pinned head SHA, and every unavailable provider is recorded.

### 3. Verify evidence and triage

Verify every reported finding directly against the code, diff, and spec.

- Consolidate duplicate findings across reviewers into one item.
- Treat a single substantiated finding from one reviewer as actionable; skip scoring and voting.
- Record a brief code- or spec-backed explanation for every dismissed finding.

**Done when:** every finding from every reviewer is accounted for as either a deduplicated confirmed item or an explained dismissal.

### 4. Fix confirmed findings with one fresh implementer

When confirmed findings exist, hand the full deduplicated list to **one fresh implementer** on the integration branch so reviewers never make competing edits.

Rerun affected checks and `just verify` (plus native desktop checks when Tauri-specific behavior changed) and confirm they pass.

**Done when:** confirmed fixes are committed on the integration branch (or remaining disagreements are isolated) and affected checks pass on the updated head SHA.

### 5. Bounded follow-up (conditional)

Request **at most one** fresh read-only follow-up review, and **only** when fixes materially changed behavior or left unresolved uncertainty. Report remaining disagreements or unresolved findings directly to the user rather than starting a second review loop.

**Done when:** either no follow-up was needed, or one follow-up completed and any unresolved disagreement is documented.

### 6. Run `/retro` then `/correct` sequentially (integrated spec pass)

For an integrated spec pass before marking the draft PR ready, run the external `/retro` and `/correct` skills **sequentially in separate fresh subagents** after review fixes pass:

1. Invoke `/retro` with relevant implementation and review session references, findings, and corrections passed privately (keep transcripts, session IDs, and private links out of Git).
2. Invoke `/correct` with only the agreed, directly relevant recurring mistakes. Apply the smallest effective remedy — preferring design, types, or an automated check over prose — and demonstrate that the check catches the original failure. A clean retrospective may produce no edits; keep unrelated improvements separate.
3. If `/correct` edits the repo, rerun affected checks and `just verify` (and request a single fresh check only if behavior changed materially).

**Done when:** `/retro` and `/correct` have run in order, any new check is demonstrated against the original mistake, and affected checks pass.

### 7. Report and hand off

Report in one summary:

- Reviewed head SHA and final head SHA.
- Reviewers run and any unavailable providers or T3 limitations.
- Confirmed fixes, explained dismissals, and any unresolved findings or disagreements.
- Verification commands run and any remaining gaps.

Hand back to the draft PR readiness flow (`just verify`, push, mark ready, wait for green CI). Merge only when the user explicitly requests it.
