---
name: snowblocks-review
description: Use during implement-spec in place of its built-in review and fix step, or to review a Snowblocks branch against a base revision.
---

# Snowblocks review

Run once on the integrated draft before readiness. Only the cross-provider review needs T3. Local builds and `just verify` work independently.

1. **Pin the inputs.** Even for standalone reviews, follow the [delegation and skill checks in AGENTS.md](../../../AGENTS.md). Resolve `git rev-parse <base> HEAD`, confirm a nonempty `git diff <base>...HEAD`, and collect the commit list, originating spec (or note its absence), glossary, relevant decisions and repository standards.
2. **Review in parallel.** Check T3 `orchestrator_capabilities` and use the operator’s provider settings. Launch one fresh read-only `delegate_task` with role `review` per provider, OpenAI, Anthropic and Google. Give each the same pinned SHAs, commit list, full diff command, spec and standards. Ask for concrete behavior, scope, safety, design and test findings with file, line and requirement evidence. Reviewers leave files and Git untouched and start no subagents. Report unavailable providers or T3 immediately and continue with available reviewers.
3. **Resolve every finding.** Check the code and reproduce the behavior. Combine duplicates, explain each dismissal with evidence and accept a substantiated finding even if only one reviewer raised it.
4. **Fix and verify.** Give all confirmed findings to one fresh implementer. Integrate their commits, then rerun affected checks and `just verify`. Include `just desktop-check` for native changes. Request at most one fresh read-only follow-up for material changes or unresolved uncertainty. Report outstanding disagreements.
5. **For an integrated spec**, run `/retro` then `/correct` sequentially in separate fresh subagents. Pass relevant implementation and review session references privately to `/retro`. Give `/correct` only agreed recurring mistakes in scope. Prefer a small design, type or automated check and demonstrate it catches the original failure. A clean retrospective needs no edits. Reverify any changes.
6. **Hand off** the reviewed and final SHAs, reviewers, fixes, dismissals, verification evidence and gaps. For an integrated draft, resume the [readiness checklist](../../../docs/agents/handoff.md). Leave the PR open unless explicitly asked to merge.
