# Who is still waiting? Long-running human, event and agent work

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

A support agent drafts a €400 refund on Monday. A manager must approve it. The manager is away until Thursday. On Wednesday an engineer deploys new workflow code. On Thursday the manager clicks Approve twice, and the payment API times out on the first call.

That one case touches six separate questions. Does the run survive a crash or a restart? What does it do while nobody answers? Can the refund go out twice? Which code resumes on Thursday? Can anyone see why it is stuck? What does the wait cost? Durable workflow products answer each question differently, and their answers sit in different parts of their documentation.

This chapter compares Temporal, Inngest, Trigger.dev, Windmill and Dagu, with n8n, Zapier, Camunda, Restate and AWS Lambda durable functions as adjacent examples. All facts were checked on 16 December 2026 unless another date is given. Each claim is labelled as documented (vendor docs, pricing or changelog), demonstrated (a public example or reproduction), operator-reported (a practitioner account), or inference.

## How each product holds a run while a person decides

Every product in this set can suspend a run until an outside signal arrives. They differ in the default deadline, in who can send the signal and in whether the run holds a machine meanwhile.

| Product | Waiting primitive | Default deadline | Compute while waiting (documented) |
| --- | --- | --- | --- |
| Temporal | Signal or Update, awaited with a timer | None set by default | [Timers are "resource-light"](https://docs.temporal.io/develop/typescript/timers) and do not tie up the worker process |
| Inngest | [`step.waitForEvent()`](https://www.inngest.com/docs/durable-execution/durable-agents/human-in-the-loop) matched on a field such as `approvalId` | Set per call | "No compute cost while waiting" |
| Trigger.dev | [Waitpoint token](https://trigger.dev/docs/wait-for-token) (`wait.createToken`, `wait.forToken`) | "If omitted, the token has no timeout" | Checkpointed on Cloud. [Self-hosted runs cannot checkpoint](https://trigger.dev/docs/self-hosting/overview) and hold the machine |
| Windmill | [Suspend step](https://www.windmill.dev/docs/flows/flow_approval) or [`waitForApproval()`](https://www.windmill.dev/docs/core_concepts/workflows_as_code) | 1,800 seconds for `waitForApproval()`. A flow step without a timeout "stays suspended indefinitely" | "The worker is fully released while waiting" |
| Dagu | [Approval gate or `human.task` step](https://docs.dagu.sh/writing-workflows/human-in-the-loop) | "A waiting step has no timeout" | Not stated |
| Restate | [Awakeable](https://docs.restate.dev/ai/patterns/human-in-the-loop) resolved over HTTP | Set with `orTimeout` | "The agent suspends, freeing compute resources" |
| AWS Lambda durable functions | `create_callback` | Set per call | [No duration charges](https://aws.amazon.com/lambda/pricing/) until execution resumes |

Three defaults deserve attention because they produce runs that wait forever. Trigger.dev tokens, Dagu waiting steps and Windmill flow steps without a timeout all wait indefinitely unless the author sets a deadline. Windmill's `waitForApproval()` goes the other way with a 30-minute default, which fails an overnight approval. Windmill also added a [flow-level timeout in v1.861.0](https://www.windmill.dev/changelog) (November 2026) that counts time spent waiting at an approval and abandons a pending approval when it expires. Perun Engineering's [July 2026 account of Windmill in production](https://perun.au/insights/windmill-production/) lists "an approval step with no flow timeout" among five failure patterns it saw (operator-reported).

Low-code tools expose the same decision as a form field. Zapier's [Human in the Loop step](https://help.zapier.com/hc/en-us/articles/38731463206029) (help page updated 1 December 2026) requires a timeout with a minimum of one minute and offers "Skip and continue" or "End run" when it expires. n8n's [Wait node](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.wait/) resumes on a webhook or form and has an optional "Limit Wait Time". It writes the paused execution to the database for waits of 65 seconds or more.

**Handoff to the reviewer.** Every timeout needs a named outcome. Inngest returns no event on timeout and its docs ask authors to handle approved, rejected and no-response separately. Trigger.dev returns `ok: false`. Zapier's "End run" is the safe choice for payments and deletions. The escalation path, such as a second reviewer or a reminder, has to be written as its own branch in every product checked.

## Who may resume a run

The approval signal is a credential. Products differ in how much they check the person behind it.

- **Windmill** returns three links from `getResumeUrls()`. Only `approvalPage` enforces the step's permissions. The `resume` and `cancel` URLs work for whoever holds them, and the docs say "possession of the URL is the authorization". Restricting approvers to logged-in users, groups or anyone except the requester is a Cloud and Enterprise feature (documented).
- Two Windmill advisories published on OpenCVE on 23 November 2026 show where this breaks. [CVE-2026-135159](https://app.opencve.io/cve/CVE-2026-135159) let any workspace member mint signed resume URLs that bypassed the self-approval and group rules in versions 1.664.0 to 1.818.x. [CVE-2026-135158](https://app.opencve.io/cve/CVE-2026-135158) let a member resume or cancel flows in other workspaces. Both are fixed in 1.819.0.
- **Trigger.dev** expects the reviewer's own backend to check permissions before calling `wait.completeToken`. Its [human-in-the-loop page](https://trigger.dev/human-in-the-loop-ai-agents) (updated 9 December 2026) states that its built-in Slack and Linear approve buttons do not check who clicked. The token's callback URL accepts a POST without CORS headers and is meant for server-to-server use.
- **Zapier** lets an author send reviews to specific account members or to anyone. Only one person can complete a review. Professional accounts can send requests only to themselves.
- **Dagu** accepts decisions through the web UI, REST API and MCP. Human tasks also accept the local CLI. Approval gates support "push back", which reruns the step with the reviewer's feedback. Human tasks gained the same push-back and rewind behaviour in [issue #2802](https://github.com/dagucloud/dagu/issues/2802), closed on 23 September 2026.

Inference: a reviewer click that arrives as a bare URL or webhook carries no identity unless the workflow author adds one. Products that record the approver, such as Windmill's `approver` field, make the audit trail easier.

## Retries count differently across products

Retry semantics look similar until a team migrates. Temporal's [default activity retry policy](https://docs.temporal.io/encyclopedia/retry-policies) has unlimited attempts with exponential backoff capped at 100 seconds. Workflow executions themselves do not retry by default.

Monk's [migration of more than 100 workflows from Inngest to Temporal](https://temporal.io/blog/how-monk-migrated-100-workflows-inngest-to-temporal) (Temporal blog, guest post, 16 June 2026) found that Inngest's `retries: N` counts retries after the first attempt and Temporal's `maximumAttempts` includes it. A literal port loses one attempt (operator-reported, vendor-hosted).

Inngest saves every finished step, yet a run still has a retry budget at the function level. Mitchell Alderson's [Inngest post of 2 November 2026](https://www.inngest.com/blog/building-a-durable-goal-agent-loop-that-survives-crashes) killed a worker mid-turn and saw the run continue on another worker about 15 seconds later without rerunning finished turns. He also notes that a worker down longer than the retry window fails the run, and raised retries to 20 to stretch that window to hours (demonstrated by a vendor employee).

Dagu separates step retries from run retries. A step's `retry_policy` reruns that step. A [root retry](https://docs.dagu.sh/writing-workflows/durable-execution) of a failed run "runs every step again under the same run ID", is off by default, and shares the work directory with earlier attempts. Dagu v2.28.0 (29 November 2026) added [run ownership and terminal-state retry safeguards](https://github.com/dagucloud/dagu/releases), and v2.28.1 fails runs whose worker has disappeared.

A failure Perun describes in Windmill shows the opposite gap. A pod restart mid-job left the job marked `running` with no worker behind it (operator-reported).

## The refund can still go out twice

Every engine checked here runs side effects at least once. AWS states it most plainly: ["Steps have at-least-once execution semantics by default."](https://docs.aws.amazon.com/lambda/latest/dg/durable-execution-idempotency.html) Inngest's [idempotency guide](https://www.inngest.com/docs/guides/handling-idempotency) uses a refund as its example. The payment can succeed before the step result is saved, so the retry sends it again. Temporal's retry page says activities "will need to re-execute upon failure".

The products deduplicate at different layers and for different lengths of time.

| Layer | Mechanism | Window |
| --- | --- | --- |
| Starting a run | Inngest event `id` | 24 hours |
| Starting a run | Inngest function `idempotency` expression | 24 hours |
| Starting a run | [Trigger.dev idempotency key](https://trigger.dev/docs/idempotency) (scopes `run`, `attempt`, `global`) | 30 days by default. Cleared when a run fails |
| Starting a run | Temporal workflow ID with a reuse policy | Retention period of the namespace |
| Starting a run | AWS durable execution name | Unique per account and region |
| Waiting for a person | Trigger.dev token `idempotencyKey` | No expiry unless `idempotencyKeyTTL` is set |
| Receiving the decision | Trigger.dev `completeToken` | First completion wins, later calls "do nothing" |
| Calling the outside world | Caller-supplied operation key sent to the payment or email API | Depends on that API |

None of the run-level mechanisms protect the payment call itself. Inngest says this directly and advises a stable operation key per business action, never a retry attempt ID. Monk reported that deterministic Temporal workflow IDs "replaced an entire class of 'did we already do this?' checks", which covers duplicate starts only.

Two further traps are operator-reported. A [DEV Community post from March 2026](https://dev.to/nareshipme/inngest-retries-and-the-stale-event-payload-trap-33ce) found that Inngest retries reread the event payload as it was at trigger time, so a field that was empty then stays empty. The author's rule is to pass IDs in events and read everything else from the database inside each step. Inngest's own docs note that function-level idempotency is ignored for events received while a function is [paused](https://www.inngest.com/docs/guides/pause-functions), and that those events need a manual replay.

**Exception path for the double click.** Trigger.dev and Inngest both keep the first decision. Inngest's wait resolves on the first matching event, so a second event should find no open pause (inference from the docs). Windmill, Dagu and Zapier docs do not state what a second click does on an already-resumed step. That needs a test on a live account.

## New code arrives while a run is waiting

Runs that wait days will meet a deploy. The products take three distinct positions.

**Pin the run to its starting code.** Trigger.dev [locks each run](https://trigger.dev/docs/versioning) to the version it started on, and retries stay on that version. The wait-for-token page repeats that a waiting run "resumes on that code even if you deploy in the meantime". Temporal offers the same as an option. A [pinned workflow](https://docs.temporal.io/production-deployment/worker-deployments/worker-versioning) "is guaranteed to complete on a single Worker Deployment Version". The cost is that old worker versions must keep running until their last run finishes.

**Resume on current code.** Inngest [runs the current code](https://www.inngest.com/docs/learn/versioning) on resume and reuses saved results for steps whose IDs still match. A changed step with an unchanged ID returns its old result. A new step ID runs as a new step. For major rewrites Inngest recommends a new function ID and keeping the old function until its runs drain. Temporal's auto-upgrade mode also moves runs to new code, and the author must keep it replay-safe with patching.

**Migrate explicitly.** Camunda 8.9 (released 14 April 2026) added [process instance migration for ad-hoc subprocesses](https://camunda.com/blog/2026/02/camunda-8-9-alpha3-release/), the element its AI agents run inside. The alpha notes say some advanced AI agent scenarios "remain version-specific". Temporal's upgrade-on-continue-as-new lets long runs that already restart themselves switch versions at that boundary without patching.

Temporal's determinism rule is the most cited friction. Akhil Madineni's [HackerNoon article of 29 September 2026](https://hackernoon.com/when-old-workflows-meet-new-code-preventing-temporal-replay-failures-in-production) walks through inserting a fraud check between inventory reservation and payment, which makes replay of in-flight runs expect the wrong command (illustrative example). In a [Hacker News thread](https://news.ycombinator.com/item?id=48327121) dated about six months ago, one commenter wrote "Determinism sucks, you do have to work hard and make everything idempotent in activities", another "100% would adopt again", and others disagreed about whether self-hosting is easy (operator-reported). Temporal's [own argument](https://temporal.io/blog/of-course-you-can-build-dynamic-ai-agents-with-temporal) (November 2025) is that only orchestration code must be deterministic, so model and tool calls run freely inside activities.

Inference: pinning protects in-flight approvals from code changes but delays bug fixes for them. Resume-on-current-code applies fixes but can silently reuse stale step results. Teams need a way to see which runs sit on which version before deciding.

## Seeing why a run is stuck

A waiting run is only useful if someone can find it. Several products keep a run longer than they keep its detailed history.

| Product | Longest run (documented) | Detailed history kept |
| --- | --- | --- |
| Inngest Free / Pro / Business ([pricing](https://www.inngest.com/pricing)) | 30 / 90 / 366 days | 24 hours / 7 days / 14 days of traces |
| Trigger.dev Free / Hobby / Pro ([pricing](https://trigger.dev/pricing)) | No limit on token waits | 1 / 7 / 30 days of logs |
| Temporal Cloud ([limits](https://docs.temporal.io/cloud/limits)) | Unlimited by default | Full history while open. 1 to 90 days after close. Capped at 51,200 events or 50 MB per run |
| Windmill Free / Enterprise ([pricing](https://www.windmill.dev/pricing)) | Not stated | Job runs up to 30 days on Free, unlimited on Enterprise |
| n8n ([execution data](https://docs.n8n.io/hosting/scaling/execution-data/)) | Not stated | Finished executions pruned after 14 days or 10,000 runs. Waiting executions are exempt |

Inference from the Inngest table: on Pro, a 30-day approval wait can outlive the seven days of trace history for its first steps. The run resumes correctly, but the operator may no longer see what the agent proposed. AWS Lambda durable functions keep data for [1 to 90 days, 14 by default](https://aws.amazon.com/lambda/pricing/).

Search across waiting runs also differs. Monk reported that Inngest's run search was "slow and limited" and that Temporal's search attributes gave each run a queryable status. Windmill shows suspended runs on its Runs page. A [release listing for Dagu v2.2.0](https://newreleases.io/project/github/dagucloud/dagu/release/v2.2.0) (March 2026) describes a "Review" column for runs awaiting approval on its kanban board. This was not checked in the current UI. Inngest's reference warns that a losing `waitForEvent` inside `group.parallel()` is not cancelled and keeps the run `Running` until its timeout, which can make a finished case look open (documented).

## What waiting costs

Waiting is cheap in compute across the hosted products. The bill comes from what surrounds the wait.

- **Temporal Cloud** bills per action. Its [pricing page](https://temporal.io/pricing) counts every timer started, including implicit ones from `condition` with a timeout, and every signal sent. An approval with a reminder timer, an escalation timer and an approval signal is several actions before any work runs. Usage is billed at $50 per million actions for the first 5 million, falling in tiers to $25 per million. Since the [December 2026 product edition](https://temporal.io/blog/december-2026-temporal-product-edition) (14 December) pay-as-you-go accounts get $5 of monthly usage credit, which Temporal says covers about 100,000 actions. Open runs also accrue active storage at $0.042 per GB-hour.
- **Inngest** bills each run and each step as one execution. A function with five steps uses six. Pro is $99 a month for 1 million executions, then $50 per million.
- **Trigger.dev** charges per second of compute plus $0.25 per 10,000 runs. Its pricing page says waits longer than five seconds are free. Its [how-it-works page](https://trigger.dev/docs/how-it-works) (updated 30 November 2026) says waits under 60 seconds do not checkpoint. Those two thresholds were not reconciled in the public docs. Self-hosted waits hold the machine.
- **AWS Lambda durable functions** charge per durable operation. The pricing example implies $8 per million operations, $0.25 per GB written and $0.15 per GB-month retained.
- **Windmill** charges per seat and per compute unit, where one unit is two worker-GB per month, with unlimited executions on both plans.
- **n8n** prices by workflow execution "regardless of complexity", with a maximum execution duration of 5 minutes on Starter and 40 on Pro. The pricing page does not say how a paused execution counts against that duration.
- **Zapier** counts only successful Human in the Loop actions as tasks. The step is unavailable on the Free plan.

Inference: for chatty agent loops, per-step billing (Inngest) and per-action billing (Temporal) grow with every model call and timer, while per-second billing (Trigger.dev) grows with how long each call runs. None of the vendors publish a worked cost for a multi-day approval with reminders.

## Mixing deterministic steps with agents

All five main products shipped agent-specific approval features in 2026. Each places the human check on a tool call.

- **Windmill** (October 2026, v1.850.0) added [Require approval on AI agent tools](https://www.windmill.dev/changelog). A rejected call, or one unanswered for 30 minutes, reaches the model as not run. The agent releases its worker while it waits.
- **Trigger.dev** offers `needsApproval` on `chat.agent` tools. v4.9.0 (1 December 2026) let its MCP server list and complete waitpoint tokens. Its [remote MCP server](https://trigger.dev/changelog/remote-mcp) (7 December 2026) asks the user to confirm most changing operations by default.
- **Inngest** documents approval gates inside a tool loop and chained reviews. Alderson's post distinguishes `step.ai.infer`, which runs the model call from Inngest's side, from `step.ai.wrap`, which repeats the turn if the worker dies mid-call.
- **Temporal** launched Temporal Labs on 14 December 2026. Its experimental Agent Kit promises "durable approvals, tool policies, and a full event stream" with no SLA. The TypeScript OpenAI Agents SDK integration reached 2.0.0 GA.
- **Dagu** v2.28.0 and v2.29.1 (29 November to 14 December 2026) added agent-to-agent calls, model connections and publishing workflows as A2A agents. v2.28.0 also made outbound A2A message IDs deterministic and configurable, which supports deduplication.
- **n8n** lets an AI Agent node require [human review per tool](https://docs.n8n.io/advanced-ai/human-in-the-loop-tools/) through chat, Slack, Teams, email and other channels. The docs state no approval timeout.
- **Camunda** runs agents inside ad-hoc subprocesses and routes review to [human tasks](https://docs.camunda.io/docs/components/agentic-orchestration/). Version 8.9 added cluster-wide user task listeners and a central audit log.

The pattern across vendors is consistent: deterministic steps around the agent, an approval at each consequential tool call, and a timeout that becomes a "not run" result the model can see. Whether the model then retries the same action with slightly different arguments, which would defeat an idempotency key, is not addressed in any vendor doc found.

## Adoption signals and their limits

Public adoption numbers for these features do not exist in the sources checked. GitHub stars on 16 December 2026 measure prominence among developers: Temporal 25,104, Windmill 19,124, Trigger.dev 16,960, Inngest 6,133, Dagu 4,838 and Restate 4,832. All repositories had commits that day. Monk's migration is the only named production move found in the period, and it is published by the receiving vendor. Comparison articles from 2026, such as [llms.blog](https://www.llms.blog/posts/durable-execution-engines-for-ai-agents-in-production-comparing-temporal-inngest-hatchet-and-restate) (27 August), mostly restate vendor claims and contain internal inconsistencies, so they are not relied on here.

## Evidence limits

- Most product pages carry no visible date. Dates in this chapter come from changelogs, page metadata or "last updated" fields where present. Windmill's changelog dates entries by month only.
- Trigger.dev's changelog before 18 November 2026 and Dagu releases before 29 November 2026 were not read in full.
- The AWS blog post introducing durable functions did not load its body, so the one-year maximum wait reported in secondary sources is unverified.
- Hacker News dates are relative ("6 months ago"). The OpenCVE analysis sections are AI-generated and were used only for affected versions.
- No product was run. Statements about double clicks, timeouts and redeploys rest on documentation unless marked demonstrated.

## What account access would settle

- **Inngest Pro:** whether a 30-day waiting run still shows its early steps after seven days, and what a second approval event does to a resumed run.
- **Trigger.dev Cloud and self-hosted:** the actual billed seconds for a 30-second and a 10-minute token wait, and whether a self-hosted wait survives a worker restart.
- **Temporal Cloud:** the action count of one approval with a reminder timer, an escalation timer and a signal, read from the usage dashboard.
- **Windmill Enterprise:** whether approver identity and rejected self-approvals appear in the audit log, and what a second resume URL call returns.
- **n8n Cloud:** whether a resumed execution counts once or twice and whether the wait counts toward the 5- or 40-minute duration cap.
- **Zapier Professional or Team:** what happens when two reviewers act on the same request, and how the run log shows a timed-out "End run".
