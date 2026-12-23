---
name: snowblocks-review
description: Use during implement-spec in place of its built-in review and fix step, or to review a Snowblocks branch against a base revision.
---

# Snowblocks review

Run once on the integrated draft before readiness. Only the cross-provider review needs T3. Local builds and `just verify` work independently.

1. **Pin the inputs.** Even for standalone reviews, follow the [delegation and skill checks in AGENTS.md](../../../AGENTS.md). Resolve `git rev-parse <base> HEAD`, confirm a nonempty `git diff <base>...HEAD`, and collect the commit list, originating spec (or note its absence), glossary, relevant decisions and [repository standards](../../../CODING_STANDARDS.md).
2. **Review in parallel.** Check T3 `orchestrator_capabilities` and use the operator’s provider settings. Launch one fresh read-only `delegate_task` with role `review` per provider, OpenAI, Anthropic and Google. Give each the same pinned SHAs, commit list, full diff command, spec and standards. Ask for concrete findings with file, line and requirement evidence, and put the bar below into each brief. Reviewers leave files and Git untouched and start no subagents. Report unavailable providers or T3 immediately and continue with available reviewers.
3. **Resolve every finding.** Check the code and reproduce the behavior. Combine duplicates and explain each dismissal with evidence. A true finding, even from one reviewer, is fixed if it meets the bar and otherwise listed as a known gap.
4. **Fix and verify.** Give the findings that meet the bar to one fresh implementer. When a fix adds a wait, limit or lock, check who else is held up once a stranger or a crowd uses it up. Integrate their commits, then rerun affected checks and `just verify`. Include `just desktop-check` for native changes. Request at most one fresh read-only follow-up for material changes or unresolved uncertainty. Report outstanding disagreements.
5. **For an integrated spec**, run `/retro` then `/correct` sequentially in separate fresh subagents. Pass relevant implementation and review session references privately to `/retro`. Give `/correct` only agreed recurring mistakes in scope. Prefer a small design, type or automated check and demonstrate it catches the original failure. A clean retrospective needs no edits. Reverify any changes.
6. **Hand off** the reviewed and final SHAs, reviewers, fixes, known gaps, dismissals and verification evidence. For an integrated draft, resume the [readiness checklist](../../../docs/agents/handoff.md). Leave the PR open unless explicitly asked to merge.

## The bar

A finding is worth a fix when at least one of these is true:

- An ordinary user, teammate or operator meets it in normal use, including a lost connection, a late reply or a restart.
- Someone loses work, or is told that it was saved or lost when it was not.
- Someone reaches or changes what is not theirs, or a stranger can stop the service for others.
- The spec or the documentation promises otherwise, and a person would notice.

A rare order of events, invented input or a cleaner design is a known gap unless it leads to one of these.
