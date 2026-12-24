# What can a designer still learn after product access ends?

17 December 2026 · Public-source study · [Start with the evidence test](offline-test.md)

**Combine existing methods for the first study. Defer a custom skill until repeated work shows where it would help.** The best examples solve different problems. [AppAtlas](capture-skills.md) makes hundreds of screens browsable. [Explorbot](discovery.md) records skipped pages and distinguishes visible capabilities from guesses. [Revyl Atlas](alternatives.md) ties screen variants to individual observations and transition clips. None of the inspected examples demonstrated a portable, independently validated account of roles, record history and cross-product outcomes through an existing shared browser or desktop.

The decisive distinction is between **where someone could go, what someone actually did and what changed afterwards**. Keep those claims separate and a partial map can still support a design decision.

## Why this matters

We [checked two published artifacts](offline-test.md). The [AppAtlas example](https://github.com/sleepyw33kday/appatlas/blob/c1468670e361060e3844fd5644315c30a7372d96/docs/example/index.html#L146) had 350 screen records and 344 links. Every target resolved, yet 76 links meant “related” and no link carried a run ID. In a separate [Revyl App Explorer sample](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/reports/exploration-report.md), eight user paths came from [graph traversal](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/app_explorer/report.py#L34-L66). Back on the same detail screen led to two possible places. The report could not establish which applied after a particular entry. None of its 13 referenced screenshots was in the published tree.

A fresh agent recovered all six intended distinctions from the latter report, including the absence of payment evidence. It also overstated two conclusions, including treating a missing record as proof a journey never ran. This small test shows why a reviewer should inspect qualifiers as well as citations. It says nothing about the live products’ correctness.

## What is worth preserving?

1. **A broad inventory with visible gaps.** Organize destinations by names, layout, primary actions and entry points. Compare an unaided walk with an independent public-docs inventory. Count destinations, actions tried, outcomes verified and roles sampled separately. “Whole product” means accounting for known scope at a stated date, edition and access level. Unknown areas remain possible.
2. **A small number of deep journeys.** Follow the same synthetic record through creation, interruption, return, error and handoff. Preserve actor, conditions, action, immediate feedback, later result and evidence at the destination. A possible route can guide exploration. Require evidence from the same run before describing an executed sequence.
3. **A model that helps someone design.** Index the same evidence by task, location, object, lifecycle, permission and pattern. Distinguish observed, documented, inferred and untested claims. Translate an unresolved decision into a prototype branch. A visible relationship cannot establish a database schema, and an agent walkthrough cannot establish user preference.

## Adopt, compose or build?

| Choice | Where it earns its cost | What would change the decision |
| --- | --- | --- |
| Adopt one existing skill or service | A known path needs a storyboard, a designer needs a gallery, or an owner already has instrumented runs | Prefer it for broader use if a reviewed export answers held-out questions offline, under the authorized access and reuse terms |
| **Compose methods now** | One operator, independent public research and a reviewer can share a compact index, a transition log and selected evidence. No additional driver is assumed. | If reconciliation or finding evidence repeatedly fails, measure which step consumes time or introduces errors |
| Build a custom skill later | Repeated omissions in role, scope, handoff, redaction or resume checks persist across studies | Require better supported answers or less review time on the same fixtures. Missing authority or missing destination evidence will still limit any skill |

[Journey Capture and Rea](capture-skills.md) are useful references for ordered steps and explicit gaps in capture respectively. Both start from a declared sequence. Their runtimes and evidence choices do not transfer automatically to T3. Composing methods here means borrowing practices, with no installation or code reuse assumed.

## Questions that would distinguish a useful map

These are possible tests, not findings about any product.

| Example | What a fresh reader should be able to answer or explicitly leave open |
| --- | --- |
| HighLevel | After a reschedule, what proves a pending reminder moved, stopped or was replaced? |
| HubSpot | Does the evidence distinguish booking with the enrolling rep from booking with someone else? |
| Leadspicker | What proves the intended campaign stopped and a reply reached its destination? |
| Attio | Is a relationship attached to a person, a list entry or a deal? What happens with two concurrent deals? |
| n8n | After an interrupted run, which results arrived, which are waiting and what could duplicate on retry? |
| Linear | What changed on the work item, the recurrence and the notification separately? |
| Wavebox | Which desktop identity opened the redirected link, and did selection and draft survive the return? |

## Where to go next

- **Compare tools** in [capture skills](capture-skills.md), [autonomous discovery](discovery.md) and [alternatives and practitioner reports](alternatives.md).
- **Plan a future walkthrough** using [session constraints and the handoff example](sessions.md) and [capture formats and privacy failures](evidence.md).
- **Shape a prototype** from [concepts, journeys and exceptions](product-models.md). [Check completeness and retrieval](offline-test.md) before relying on a conclusion.

**Scope and open questions.** Four parallel public-web investigations, independent repository and artifact checks, a bounded native X search and one blind reading test. We prioritized June–December 2026 activity and retained foundational research and uniquely inspectable older examples. Source, fixtures and documentation describe claimed or implemented behavior. We did not run these products or third-party tools. T3 feasibility comes from tool descriptions alone. The unanswered questions are how much a single authorized session can cover, which exports remain usable after access expires, and whether a second reader can recover the same answers after a release changes the UI.
