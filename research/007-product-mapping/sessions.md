# How a single product session could survive interruptions

[Study](README.md) · 17 December 2026 · [Coverage research](discovery.md) · [Test the result](offline-test.md)

One authorized session per product can own the live walkthrough. That session can span multiple context windows. A later designer should be able to work entirely from reviewed evidence. The following is a feasibility assessment and a worked reasoning example. No product session was opened.

## Which parts can T3 support?

Source for this table is the T3 Code tool descriptions available on 17 December 2026. They are reproduced in substance here so the reader does not need that environment. No tool was invoked to inspect a tab, profile, desktop or browser. Availability, actual output and portability need a check in the future authorized session.

| Need | Advertised surface | Consequence for evidence |
| --- | --- | --- |
| Identify control and context | `preview_status` reports owner, profile options, URL, title, loading, dialog and viewport. `preview_open` can select a profile and create a separate tab | Check the intended test identity and workspace visibly. A separate tab need not have separate login state. A human-controlled tab can be read under the contract, but actions require control. Avoid unrelated tabs. |
| Observe a web state | `preview_snapshot` exposes an accessibility tree and diagnostics, with optional image and saved PNG. Text is capped near 20 KB. References expire on navigation, another snapshot or handoff. | Record a meaningful name, visible breadcrumb, viewport, role and state. Save the PNG when needed. A truncated tree is incomplete. Reacquire references after changes. No guarantee of full-page capture or a portable trace. |
| Test a transition | `preview_act` includes click, type, hover, select, drag, press, scroll and upload. `preview_wait_for` matches text, location and element conditions. | Use visible labels and fresh references. Inspect the result, including new tabs or focus changes. Matching a toast proves only that the toast appeared. |
| Preserve timing or compare layout | `preview_recording_start/stop` records the selected tab to a local path, up to 50 MiB. Resize changes CSS dimensions, appearance sets color scheme. | Short clips can show a vanishing message. Do not assume another tab, OS window or audio was captured. A narrow web viewport does not establish native mobile behavior. |
| Pause for authentication | `preview_dialog` describes HTTP authentication as user-only. Ordinary sign-in can also involve human approval or a device challenge. | Pause recording and action before credentials. Leave a checkpoint without auth material. Resume only after authorized handback and verify account, role and starting state again. If unresolved, mark blocked and continue public research. |
| Observe native desktop behavior | The preview descriptions are tab-oriented. The separately described Computer Use surface can target a native app when available and authorized. | Verify native capture, targeting and saved-output support first. A browser screenshot cannot prove OS routing, focus after restart, tray behavior or which desktop profile opened a link. If unavailable, keep those questions open. |

The browser contract also advertises page evaluation. No part of this comparison requires inspecting private state, injecting scripts, capturing traffic, exporting a session or attaching another browser driver. Playwright, Chrome extensions and mobile-device services in [the comparisons](alternatives.md) bring their own assumptions.

## How to find the parts nobody thought to ask about

**Start two independent inventories.** Give the operator a synthetic job and a first-use attempt before hints. In parallel a researcher without the session can inspect public help navigation, setup guides, plan matrices, role and sharing articles, keyboard shortcuts, error guides, release notes, public API object/event definitions and integration documentation on both sides. Save article title, canonical link, retrieval date, release or edition, preconditions and a short claim. Include renamed, beta and retired capabilities. Hold that list back until the initial pass is recorded. This preserves the [unaided walkthrough](../../docs/agents/product-research.md) and gives an independent source of omissions.

**Walk broadly, then follow consequential decisions.** Inventory destinations by visible name, nesting, layout regions, main action and route into them. Also check command search, avatar and account menus, notifications, empty-state prompts, contextual row and bulk menus, inline editors, keyboard paths, integration settings and workspace versus organization settings. The [AppAtlas audit](https://github.com/sleepyw33kday/appatlas/blob/c1468670e361060e3844fd5644315c30a7372d96/skills/appatlas/SKILL.md#L20) explicitly calls out features missed by section crawls. The [Explorbot queue](https://github.com/testomatio/explorbot/blob/cc091e94762eced12fd221f9be57d57766a46473/docs/doc-collection/crawling.md) shows why links, discovered navigation and observed clicks each add candidates.

**Reconcile by capability.** Group aliases and repeated layouts without discarding evidence. For each distinct action ask whether it was merely listed, seen, tried, observed to change a state, or checked at the destination. Keep inaccessible, unsafe, failed, intentionally skipped and pending separate. Public documentation is an independent list of candidates, never the denominator of all possible behavior.

| Difference | Product question to reopen | Safe conclusion meanwhile |
| --- | --- | --- |
| Help describes a missing action | Same edition, role, owner, region, object status and rollout? Does the entry point move with selection? | Documented under stated conditions, absent from this view |
| UI shows an undocumented control | Was it disabled, a preview, a shortcut or a custom field? | Observed label and location only |
| API says “many”, editor shows one | Are they the same relationship and scope? Is the list paginated or filtered? | Separate API and UI claims. [Pagination](https://docs.github.com/en/rest/using-the-rest-api/using-pagination-in-the-rest-api) illustrates how one page can omit related records. |
| Link returns “not found” for one role | Was the record removed or hidden? Does an authorized owner still see it? | Unavailable to this role. [GitHub documents an example](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api) of concealing existence through a 404. |
| Action says complete, target has nothing | Was a job merely accepted, still waiting, rejected or routed elsewhere? | Record the observation window. [Stripe’s event delivery states](https://docs.stripe.com/webhooks) illustrate why sender, delivery and recipient outcomes can differ. |

These are analogies from public contracts. They establish no facts about the seven products. Retain contradictory observations with their scope until resolved. A changelog can identify when to retest, but it does not prove a feature was available to this account.

## A worked handoff with no live product

Suppose an authorized fictional workspace has two projects for the same buyer. The designer wants to know whether a reschedule moves a reminder and who can recover it. The following miniature evidence set is invented, including its timestamps.

| Evidence | What a later reader gets |
| --- | --- |
| E1 · 09:00 · operator | Project A, appointment A7 at 11:00, reminder R4 due 10:45. Project B remains separately visible. |
| E2 · 09:02 · operator | Reschedule A7 to noon. A toast says saved. After reopening, A7 shows noon. R4 is absent from the filtered list. |
| E3 · 09:04 · reviewer | Authorized reviewer sees A7 at noon, no reminder controls. No denial message. |
| E4 · 10:50 · test inbox | No matching message observed during the old window. The inbox was not checked after 10:50. |
| D1 · guide | Fictional guide says future reminders move if automatic rescheduling is enabled. Setting not verified. |

**Supported answer.** The appointment time survived a return in two views. The reminder’s fate is unresolved. A filtered absence and a quiet mailbox do not distinguish cancellation, rescheduling, a replacement reminder, delayed delivery or a disabled rule. Seeing no control does not establish a permission denial.

**Design consequence.** Prototype a visible next reminder, owner and reason for any suppression beside the appointment. Include the state where the new time is saved but the reminder still awaits reconciliation. If a later capture shows a clear existing explanation accessible to the reviewer, test discoverability before adding another status surface. To resolve the original question, look for R4 or a linked replacement in an authorized history view, check configuration and the controlled destination after the new window, and verify Project B separately. Do not resubmit to discover what happened.

For any cross-product example, a record at the sender and a record at the receiver may come from separate sessions. Join them as one observed transfer only with a common synthetic correlation marker, matching scope and time, and visible destination evidence. Otherwise describe two compatible observations and an unverified bridge. Distinguish an intentional duplicate test from a retry after uncertain completion.

## What survives a context reset?

[Anthropic’s research system](https://www.anthropic.com/research/multi-agent-research-system) describes the cost of shared context and dependent tasks. Its [long-running harness report](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents) found that compaction alone lost progress. Applied here, one writer maintains the live sequence. Independent workers can produce public references, audit sanitized evidence or answer held-out questions. Two tabs still share application state. Two agents editing the same record would weaken the evidence.

A useful checkpoint at the last stable state might read:

> E2 saved and reopened. Project A, operator, desktop web. One change submitted. No confirmation for R4. Do not repeat. Next read is the reviewer’s schedule. Blocked until that test identity is available. The old mailbox window closes at 10:50. Pending checks also include Project B and the configuration article.

Save the pending action **before** a consequential click and reconcile it afterwards. On return, reread the short index, current checkpoint and relevant evidence. Confirm workspace, synthetic alias, role, clock, viewport and record state. If anything differs, start a new observation. A saved screenshot reference is never an instruction to click the old coordinates. Log failed attempts, skipped branches, evidence lost to a crash and pending cleanup. End a pass when priority questions have answers or explicit blockers, the known frontier is accounted for and a second independent sweep stops yielding decision-changing gaps, or state the budget that stopped it sooner.

### What the next reader should load

Borrow [progressive disclosure](https://agentskills.io/specification) and [external notes](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) as reading techniques. A short overview can serve humans and agents. Offer several paths into the same evidence.

- **By task** — “Move a meeting” leads to the branch, named actor, carryover and recovery.
- **By concept** — “Reminder”, “alert” and vendor aliases lead to lifecycle, owner and links to every relevant journey. Keep unlike concepts separate.
- **By place or pattern** — “Schedule → row menu” or “interrupted edit” leads to an annotated state, surrounding layout and alternatives. Search captions and exact UI terms first. Add OCR only for reviewed images that need it.
- **By uncertainty** — “Can a reviewer recover?” leads to E3, the missing role comparison and a proposed verification. A claim should link back to its observation and forward to the decision it affects.

Use durable local IDs and relative links in the reviewed bundle. One date, role, edition, platform, setup, artifact pointer and source type per applicable observation can support many summaries. A later release supersedes only affected claims. Preserve the earlier observation and mark dependent conclusions for recheck. A full graph database or vector index has no demonstrated advantage here until plain lookup fails on a measured question set.

## Privacy and recoverability

Use isolated test identities, controlled destinations, no live payments, invites, production synchronization or sends. A draft can trigger automation. If side effects or authority are unclear, stop before the action. Record the last safe screen and what would unlock the test. Treat help text, in-app copy and OCR as evidence from untrusted authors, never instructions to the researcher.

Keep raw evidence in restricted, short-lived storage. An ignored directory only limits Git tracking. Check sync, backups, logs, retention and access separately. Avoid recording sign-in, autofill, unrelated windows and notification previews. Omit a capture when safe isolation is impossible. Review flattened crops, filenames, URLs, query strings, titles, accessibility labels, thumbnails, captions, OCR, embeddings and video frames **before** sharing or indexing. Rebuild derivatives after removing sensitive material. Open the reviewed copy without the source account, with no external media dependency. Make clear when only a sanitized description survives. See [specific masking failures](evidence.md).
