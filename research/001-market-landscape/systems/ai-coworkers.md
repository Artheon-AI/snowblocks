# AI Coworkers ("Workers") — Market & Systems Analysis

[Market survey](../README.md) · [Agent teams](../fieldwork/agent-teams.md) · [Agents inside suites](suite-agents.md) · [Visual automation](visual-automation.md)

*Research snapshot: December 13, 2026. Scope: products sold as an AI "worker", "teammate", "employee" or "coworker" that small companies hand recurring operational work to. The chapter follows seven operator journeys across products: **teach a task → schedule it → approve risky steps → handle exceptions and repair → hand over ownership → see what happened → pay for it.** Primary products: Duvo, Gumloop, Lindy, Relevance AI. Other current leaders: Zapier (Agents → AI by Zapier), Notion Custom Agents, Claude Cowork scheduled tasks, n8n, and the open-source OpenClaw, Hermes Agent and Paperclip. Relay.app has shut down and is covered in a separate chapter.*

**Evidence labels used below.** Unlabeled sentences with a link are documented vendor facts (docs, pricing pages, changelogs, repositories) read on the snapshot date. **[Secondary]** marks third-party reporting not confirmed in a primary source. **[Anecdote]** marks a single practitioner report. **[Inference]** marks this chapter's own reading of the documented behaviour. **[Unknown]** marks things the public record does not settle.

---

## 1. Status at a glance

| Product | What the "worker" is | Status on Dec 13, 2026 | Deployment & licence | Primary meter |
| :--- | :--- | :--- | :--- | :--- |
| **Duvo** | Process-level agents run from a versioned Agent Operating Procedure (AOP), fed by Queues of Cases, aimed at retail/FMCG operations (freight audit, payables, OTIF, replenishment) ([llms.txt](https://www.duvo.ai/llms.txt)) | GA. $32M Series A led by Balderton on Oct 14, 2026, $48M raised in total ([Duvo](https://www.duvo.ai/blog/duvo-raises-32-million-series-a-balderton-capital)), after a $15M seed led by Index ([Index](https://www.indexventures.com/perspectives/duvo-raises-15m-to-give-retail-teams-an-ai-workforce-that-goes-live-in-weeks-cutting-manual-work-by-40/)). Self-serve Business plan added Oct 9, 2026 ([changelog](https://docs.duvo.ai/changelog.md)) | Proprietary SaaS. Private deployment is priced per proposal ([pricing](https://www.duvo.ai/pricing.md)) | **DPU** (Duvo Processing Unit): $1,000 list, sized at ~100 hours of human work |
| **Gumloop** | Chat-built agents with connectors, skills, triggers and subagents. Also "Gumball", a personal agent with an hourly "Pulse" ([docs](https://docs.gumloop.com/core-concepts/gumball.md)) | GA. $50M Series B led by Benchmark on Mar 12, 2026 ([Gumloop](https://www.gumloop.com/blog/series-b.md); [TechCrunch](https://techcrunch.com/2026/03/12/gumloop-lands-50m-from-benchmark-to-turn-every-employee-into-an-ai-agent-builder/)). Permanent Free plan removed in late July 2026 **[Secondary]** ([tracker](https://www.usagepricing.com/blueprint/activity/gumloop-2026-07-30-free-plan-discontinued)). Docs now offer a 14-day Pro trial that requires a card ([docs](https://docs.gumloop.com/core-concepts/credits.md)) | Proprietary SaaS. Enterprise VPC option ([docs](https://docs.gumloop.com/core-concepts/credits.md)) | **Credits**: 1 credit = $0.005 |
| **Lindy** | A Slack-, email- and text-native "AI employee": a private Lindy in each person's DMs plus a shared one in channels ([docs](https://docs.lindy.ai/start-here/team-setup.md)) | GA, after a pivot. The no-code agent builder was replaced by "Lindy Teammate" around Aug 10, 2026 **[Secondary]** ([The Agent Log](https://theagentlog.com/updates/2026-08-lindy-teammate-pivot/)). The docs were repositioned from "AI teammate" to "AI employee" on Sep 13, 2026 ([docs PR #342](https://github.com/lindy-ai/docs/pull/342)). The engine was rewritten ("Raptor") in autumn 2026 ([engineering, Nov 17, 2026](https://www.lindy.ai/engineering/raptor)) | Proprietary SaaS. BAA on Enterprise ([docs](https://docs.lindy.ai/teammate/lindy-teammate-billing.md)) | **Credits**, pooled per seat |
| **Relevance AI** | Agents, Tools and multi-agent "Workforces" on a canvas, increasingly built by "Invent", a builder agent ([docs](https://relevanceai.com/docs/build/invent/invent.md)) | GA. The Free plan is retired for new signups and existing accounts ([pricing docs](https://relevanceai.com/docs/get-started/pricing.md)). Knowledge tables on inactive accounts were deleted once, on May 4, 2026 ([docs index](https://relevanceai.com/docs/llms.txt)) | Proprietary SaaS | **Actions** plus **Vendor Credits** |
| **Zapier Agents → AI by Zapier** | Prompted agents with triggers and tools | In transition. "Zapier is moving Agents to AI by Zapier" (help article, updated Oct 1, 2026, [Zapier](https://help.zapier.com/hc/en-us/articles/26559132765325)). No shutdown date set yet ([migration guide](https://help.zapier.com/hc/en-us/articles/47402591569805-Migrating-from-Agents-to-AI-by-Zapier)) | Proprietary SaaS | **Activities** (Agents), Zap tasks (AI by Zapier) |
| **Notion Custom Agents** | Background agents inside a Notion workspace, started by schedules, Notion events or Slack ([help](https://www.notion.com/help/custom-agents)) | GA. Notion credits billed since May 4, 2026 **[Secondary for date]** ([Notion blog](https://www.notion.com/blog/introducing-custom-agents)) | Proprietary SaaS | **Notion credits**, $10 per 1,000 ([help](https://www.notion.com/help/buy-and-track-notion-credits-for-custom-agents)) |
| **Claude Cowork scheduled tasks** | Recurring Claude sessions with connectors, skills and plugins, run in the cloud or on the user's computer ([docs](https://claude.com/docs/cowork/scheduled-tasks.md)) | GA on all paid Claude plans. Dispatch-era local tasks are being retired (same page) | Proprietary SaaS plus a desktop app | Plan usage |
| **n8n** | An AI Agent node inside workflows, with per-tool human review ([docs](https://docs.n8n.io/advanced-ai/human-in-the-loop-tools/)) | Active. Tool-call human review shipped in n8n 2.6 on 2026-01-26 **[Secondary for date]**. Repo: ~214k stars, `stable` release Dec 10, 2026 ([GitHub](https://github.com/n8n-io/n8n)) | Source-available (Sustainable Use License, with Enterprise-licensed portions), self-host or cloud | Executions (cloud) |
| **OpenClaw** | A personal agent behind a "Gateway", reached through chat apps, with cron automations | Very active. MIT licence, ~396k stars, `v2026.12.10` released Dec 12, 2026 ([GitHub](https://github.com/openclaw/openclaw)) | OSS, self-host | Your model/API bill |
| **Hermes Agent** (Nous Research) | A self-improving terminal and messaging agent with agent-written skills and cron | Very active. MIT licence, ~271k stars, `v1.0.3` released Dec 12, 2026 ([GitHub](https://github.com/NousResearch/hermes-agent)) | OSS, self-host | Your model/API bill |
| **Paperclip** | A control plane that runs *other* agents as a "company": org chart, tickets, heartbeats, budgets, approvals ([README](https://raw.githubusercontent.com/paperclipai/paperclip/master/README.md)) | Very active. MIT licence, repo created Mar 2, 2026, ~121k stars, `v2026.1207.0` released Dec 8, 2026 ([GitHub](https://github.com/paperclipai/paperclip)). Cloud offering is waitlist-only | OSS, self-host | Tracked provider spend against budgets |

Star counts come from the GitHub API on Dec 13, 2026. They indicate attention, not production use.

---

## 2. Cross-system matrix: the seven journeys

| | Teach | Schedule / trigger | Approvals | Exceptions & repair | Handover | Visibility | Metering |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Duvo** | Clarity interviews (voice, screen share, meeting notetaker) → process map → AOP. Recorded browser **Routines**. Four knowledge layers: AOP, Skills, Files, Memory | Manual, Schedule, Event trigger, Queue, API. Overlapping ticks are skipped; missed ticks are never backfilled | **Only where the AOP asks.** Sent to the Run's author. No timeout, no escalation | Per-Run LLM **Evaluations** (completed Runs only). Revisions with draft → **Make active** → rollback. Cases can be **Held** | Runs execute **as their creator**. A leaver's schedules and triggers are turned off and must be recreated | Runs List, Live View, screenshot replay, Case timeline, Pulse dashboards | DPU allowance + concurrency limits |
| **Gumloop** | Chat → `SKILL.md` skills. The agent may edit skills if **AI Skill Editing** is on. Version history in **Edits** | Natural language → cron (1-minute minimum), one-time, app, webhook, AI-written polling triggers | Per-connector modes (default **Always allow**), per-tool Custom, conditional **Guardrails**, **Ask Question** | Rejected tool call → agent adapts. Trigger auto-off reasons. Flag/Notify evaluations | Triggers run on the **creator's** credentials. Documented offboarding runbook. **Claim Ownership**. Browser handoff for 2FA/CAPTCHA | Inbox, Tasks filtered by **Approval Required**, Performance tab, Workforce Atlas (Enterprise) | Credits: model at cost + 1/tool call + 5/minute compute + 8% fee |
| **Lindy** | **Teach a task**: screen recording with narration, or an uploaded SOP → skill → routine. Versioned Memory file system | Routines: schedule or event + Smart Filter. Dry run. **Run this as a script** | Integration guardrails in shared Slack threads (**Always allow / Require approval / Don't offer**). "Ask me before sending" is a user setting | Usage warning (**Continue/Stop**). Script crash wakes Lindy to repair the script. Expired runs need a manual check | Personal vs Team connections. An admin can share a personal connection to everyone. Ownership transfer | Home cards, Threads, Memory history, Usage by agent/member/model | Pooled credits per seat. Per-member caps enforced after overrun |
| **Relevance AI** | **Invent** interviews you about the process, builds Agents/Tools/Workforces, defines pre-launch checks, samples live runs | Scheduled, integration, webhook and API triggers, bulk scheduling. Work Hour Controls (Enterprise) | Per-edge **Auto run** (with **Max auto runs**) / **Approval required** / **Let agent decide**. Escalations to email or Slack | **Tasks** page: Approvals / Escalated / Errors tabs. Bulk **Rerun** from the failing step | Drafts vs published versions. Build Users vs End Users. Workforces shareable as clone templates | Workforce Task View timeline, Analytics (Team), Evals monitoring | Actions (failed tool runs still count) + Vendor Credits or BYOK |
| **AI by Zapier** | Prompt plus tools in a Zap step | Native Zap triggers | Per-tool approval, off by default **[Secondary]** | Per-run activity cap asks for input (old Agents) | Migration converts each agent into a Zap | Zap history | Activities → Zap tasks |
| **Notion Custom Agents** | Instructions drafted with Notion AI | Schedules, Notion events, Slack | **[Unknown]**: no approval control found in help docs | **Activity** tab lists errors. Version history restore | Access levels **Full Access / Can Edit** | Activity log (Full Access only), audit log (Enterprise) | Notion credits. Agents pause at zero |
| **Claude Cowork** | Prompt, skills, plugins | Hourly to weekly, cloud or "Require this computer" | **Manual / Auto / Skip all approvals**. Claude-created tasks start in Auto | Each run is its own session. Pause/resume | Per-user tasks | **Scheduled** page, past runs | Plan usage |
| **n8n** | Workflow + system prompt | Any n8n trigger | Human review node per tool via Slack, Gmail, Teams, Telegram and others | Workflow error paths | Workflow ownership | Executions, records who approved and when | Executions |
| **OpenClaw** | Skills, `MEMORY.md` | SQLite-backed cron with catch-up | **Exec approvals** bound to the exact command, cwd, environment hash and file operands | Failed delivery keeps the job disabled for inspection | Single operator | Cron run history | Your API spend |
| **Hermes** | Agent-created skills + **Curator** | `hermes cron`, gateway ticks every 60 s | `approvals.mode: smart` (auxiliary LLM, the default) / `manual` / `off`. Cron defaults to deny | `failure_streak` nudge after 3 failures. Curator ledger rollback | Approver allowlists | Logs, chat delivery | Your API spend |
| **Paperclip** | Agents bring their own skills. Plans can require approval | Routines (cron, webhook). Heartbeats off by default | Board approvals, execution-policy review stages, **Decisions** inbox | Budget hard stops, **Request revision** | Decision owners, **Transfer to…** | Activity, Runs, Costs, Timeline | Company/agent/project budgets |

---

## 3. Duvo: the "process owner" model

Duvo is the most enterprise-shaped product in this set. Its docs are also the most candid about failure semantics. They describe defaults that are quieter or stricter than most teams assume, and design around them in writing.

### 3.1 Teach
1. **Capture the process.** *Clarity* runs AI-led interviews with the people who do the work. During a voice interview a person can share their screen to show what they mean. A meeting notetaker can join or be scheduled for Zoom, Teams, Meet and GoTo calls. Maps export to SVG, BPMN and Visio and show data objects and supplier/customer "pools" ([changelog, Oct 16 & Oct 23, 2026](https://docs.duvo.ai/changelog.md)). The output is a *Current Process* and an *Automation Proposal* ([docs index](https://docs.duvo.ai/llms.txt)). On Enterprise, every automation is sized in DPUs before signature ([pricing](https://www.duvo.ai/pricing.md)).
2. **Write the AOP.** The AOP is the versioned procedure every Run follows: steps, decisions, limits, escalations. The docs route knowledge into four layers: **AOP** (team rules, versioned), **Skills** (packaged know-how plus scripts shared across Agents), **Files** (reference tables and templates), and **Memory** (personal preferences, applied only to that user's Runs) ([where knowledge lives](https://docs.duvo.ai/best-practices/where-knowledge-lives.md)). The same page reports one production Agent that had built up ~90 Memory notes, about ten of them the *same* rediscovered edge-case rule. The docs present this as a "promotion loop" problem: a lesson stays trapped in per-user memory until someone moves it into the AOP. Since Nov 20, 2026, Memory is **off by default** for new Agents ([changelog](https://docs.duvo.ai/changelog.md)).
3. **Record deterministic browser work.** A *Routine* replays a recorded browser flow step by step. Each step stores a **ladder of selectors** and replays only when a selector matches *exactly one* element. "Judgment steps", such as picking which product to act on, are handed back to the model. OTPs are regenerated from the saved Login's authenticator rather than replayed, and recordings contain no secrets. The Run page shows how many steps were replayed versus handed to the Agent ([browsing](https://docs.duvo.ai/best-practices/browsing-that-survives-ui-changes.md)).
4. Since Dec 4, 2026, **Duvo chooses the model** for every Agent. The builder no longer has a model picker, and the API and CLI can no longer change it ([changelog](https://docs.duvo.ai/changelog.md)).

### 3.2 Schedule and start
Five start mechanisms: Manual **Start Work**, Schedule, Event trigger, Queue and API ([choosing how runs start](https://docs.duvo.ai/best-practices/choosing-how-runs-start.md)). Documented edge semantics:
- **Schedules skip, they don't stack.** If the previous Run is still going, the next tick is skipped. Missed ticks are not backfilled. The docs recommend a "since the last successful Run" design that keeps its state in Agent Memory.
- **Triggers are personal.** They watch the creator's account. Enabling a trigger marks the existing backlog as seen without processing it.
- **Queues** allow exactly one consuming Agent. If two Agents have triggers on the same Queue, the conflicted Cases do not run at all.
- **API** callers own retries and deduplication. Failed Runs are never retried automatically.
- **Circuit breaker:** a schedule or trigger that keeps skipping because a Connection is missing is **auto-paused** after 5 missed Runs over 5+ days, or 20 missed Runs. The owner gets an email. Resuming is manual ([auditable runs](https://docs.duvo.ai/best-practices/auditable-runs.md)).

### 3.3 Approvals
- **Contract:** "Approval gates fire only where the AOP asks for them." The Agent is told *not* to ask for approval on its own judgment. An ungated risky step will run ([when to ask](https://docs.duvo.ai/best-practices/when-to-ask-a-human.md)). Human-in-the-Loop is a built-in Connection with three request types: **Approval**, **Question** and **Login** ([HITL](https://docs.duvo.ai/user-guide/assignment-features/human-in-the-loop.md)).
- **Routing:** requests always go to the **Run's author**. A scheduled Run belongs to whoever created the schedule. A Case-triggered Run belongs to the owner of the previous Run on that Case. The Requests inbox is per user, not team-wide. Interactive cards go to Slack or Microsoft Teams, and there is **no email per request**, only an opt-in daily digest.
- **Waiting:** a gated Run enters **Needs Input** and waits indefinitely: "no platform timeout, no automatic escalation, and no fallback recipient." A waiting Run holds a Queue concurrency slot. An answer within hours resumes the Run in place. After a long wait the Run continues in a fresh session and re-derives its context.
- **Answers:** **Approve**, **Decline**, or free text, which counts as a decline with guidance. Since Oct 30, 2026, a **note** can ask a question without deciding, and the request stays open ([changelog](https://docs.duvo.ai/changelog.md)).
- **Guardrail patterns** (risk tiers by dollar impact, irreversibility, external visibility, regulatory exposure and system criticality) are expressed as **AOP text**: hard caps ("Send at most 20 external emails per hour"), allow-lists, idempotency checks, a "SHADOW MODE — DO NOT WRITE" preamble, time windows, and two-person review for Critical agents ([guardrails](https://docs.duvo.ai/user-guide/security/high-risk-guardrails.md)). **[Inference]** Apart from platform-level controls such as the team's browsing domain blocklist, these guardrails are enforced by the model following instructions, not by a policy engine.

### 3.4 Exceptions and repair
- **Record:** every Run permanently keeps its full transcript and tool calls, one of nine statuses, a screenshot replay for browser work, a Case timeline, and an automatic **Evaluation**. An LLM judge, separate from the working model, scores each completed Run on platform checks (*Agent Misbehavior, AOP Gap, Platform Issue, User Access Gap*) and up to five Pass/Fail questions derived from the AOP. Evaluations are editable through `duvo agents eval-rubrics` ([auditable runs](https://docs.duvo.ai/best-practices/auditable-runs.md)).
- **Quiet defaults.** "Failed and stopped Runs are not evaluated." "Scheduled and API Runs fail silently by default." Evaluation-failure emails are opt-in per Agent. Webhooks (`run_completed`, `run_failed`, `run_interrupted`) must be registered when a Run is started through the API. Sandbox files are reclaimed **~12 hours** after a Run. The docs' rule: "a deliverable is not delivered until it's in a system of record."
- **Soft versus hard access failures.** A missing **Connection** aborts the Run with `Could not resolve Connection: [name]`. A missing **Login** lets the Run continue without credentials, "which can mean improvising around the missing system", so the Run may look successful while doing the wrong thing ([connections](https://docs.duvo.ai/best-practices/reliable-connections.md)).
- **Mid-run browser crash:** the session is replaced, and the Agent is told to check whether its last action already took effect before repeating it.
- **Revisions:** exactly one **Active** revision, plus drafts and inactive history. Typing into the Active revision changes production immediately. **Make active** is instant. Runs in flight stay pinned to their revision, but pending Cases are **not** pinned, so a backlog becomes "a test set you didn't choose." A rollback does not re-enable a Case trigger that an earlier activation switched off ([iterating](https://docs.duvo.ai/best-practices/iterating-on-a-live-agent.md)).
- **Bulk recovery:** a Queue's failed Cases can be re-run from the failure notification on a chosen Agent (Oct 16, 2026).

### 3.5 Handover
- "A Run uses the access of the person it runs as." The Run resolves Connections, Logins and Secrets for that person, not for the builder or the team.
- **Leavers:** when a member leaves a team, Duvo turns off their personal schedules and triggers on its Agents. Switching them back on doesn't help, because they "still run as the person who left". They must be recreated under an active member (shipped Oct 30, 2026; [connections](https://docs.duvo.ai/best-practices/reliable-connections.md)).
- **Two gates** decide whether a Run can use a Login or Secret: it must be *attached to the revision* and *visible to the run-as person*. Attaching your Personal Login to a shared Agent "looks successful in the builder — and silently resolves to nothing for everyone else." **Share with team** requires the Manager role. **Make personal** transfers ownership to whoever un-shares. Only Owners and Admins can open other people's Runs ([one builder, many users](https://docs.duvo.ai/best-practices/sharing-access-across-a-team.md)). Since Nov 6, 2026, each Login or Secret shows how many Agents depend on it ([changelog](https://docs.duvo.ai/changelog.md)).

### 3.6 Visibility and metering
- **Pulse** dashboards can be shared with individual members, with comments and Run controls. The **Audit Log** covers actor, builder and Run events (SSO and audit logs are Enterprise) ([changelog](https://docs.duvo.ai/changelog.md); [pricing](https://www.duvo.ai/pricing.md)).
- **Pricing** ([pricing](https://www.duvo.ai/pricing.md)): Free $0 (2 Clarity interviews, 0.05 DPU once, 1 concurrent run). Pro $199/mo (0.2 DPU/mo, 20 concurrent runs). Business $699/mo (0.7 DPU/mo, 50 concurrent runs, multiple teams). Enterprise agreements start at $50k plus Clarity from $30k/yr, with a forward-deployed engineer. "There is no separate sandbox or test mode… Runs act on the systems you connect" ([llms.txt](https://www.duvo.ai/llms.txt)). **[Inference]** At list price, Pro's 0.2 DPU is $200 of capacity, about 20 nominal human-hours a month. The DPU is sized against human labour rather than tokens or runs, so the relation between one Run and its DPU draw is not published. **[Unknown]**

---

## 4. Gumloop: the "agent builder for every employee" model

### 4.1 Teach
- A **skill** is a `SKILL.md` folder with optional templates and scripts. It is loaded when the agent decides it is relevant. If **AI Skill Editing** is on, a read-only system `skill-creator` lets the agent write or edit skills during a conversation, and changes save automatically. "Learning from experience" turns repeated corrections into skills, such as a `weekly-support-summary`. Every version appears in the **Edits** tab with a file-level diff and the agent that made it, and can be restored ([skills](https://docs.gumloop.com/core-concepts/skills.md)). Organization skills can sync from a GitHub repository ([docs index](https://docs.gumloop.com/llms.txt)).
- *Skills vs guardrails*: the docs treat "how to do it" (skill) and "what it may do" (guardrail) as separate controls ([docs index](https://docs.gumloop.com/llms.txt)).

### 4.2 Schedule and triggers
- **Scheduled Trigger**: type "Every weekday at 9 AM" → **Generate** → cron. Minimum interval 1 minute. Timezone defaults to the browser's. One-time triggers delete themselves after running. The agent can create, list and pause its own schedules from chat, but "Agents can only manage their own schedules" ([triggers](https://docs.gumloop.com/core-concepts/agent_triggers.md)).
- **Webhook** triggers return `200 {"success": true}` immediately and never return the agent's answer. The limit is 100 requests per minute per trigger, rejected requests included.
- **Credentials:** "Triggers use the credentials of the person who created the trigger, not whoever is chatting with the agent." Team credentials or *agent-owned credentials* are the alternative.
- **Shared trigger templates:** each subscriber turns on their own copy with their own account and timezone, and the prompt stays read-only. **Stop sharing** pauses everyone's copies, and sharing again does not restart them. Custom triggers that call a model while polling can't be shared, "because each person must explicitly approve recurring model charges."
- **Trigger Details** shows why a trigger is off: *Too many failed runs*, *Monthly run limit reached*, *Account needs reconnecting*. A reconnect notification goes out in-app, by email and by Slack DM, with reminders after 1, 3 and 7 days. The API exposes `max_failures` ([API](https://docs.gumloop.com/api-reference/agents/update-agent-trigger.md)).

### 4.3 Approvals
Gumloop separates approvals into several documented layers ([HITL](https://docs.gumloop.com/core-concepts/human_in_the_loop.md)):
1. **Per-connector mode:** **Always allow** (the default), **Ask each time**, **Ask for writes/deletes**, **Never allow**, **Custom**. Every connector's tools, including custom MCP servers, are sorted into read-only and write when the connector is added.
2. **Per-tool Custom:** e.g. allow "Add Comment To Issue", ask on "Create Repository", block "Delete Repository".
3. **Guardrails:** natural-language conditions ("Ask before emailing someone outside my company") with **Ask for approval / Block / Tag / Run without approval**. "Block wins over ask, and ask wins over allow." Organization-wide rules live under **Settings → Agents → Guardrails**.
4. **Ask Question:** an ability that lets the agent pose structured choice cards.

Approval cards show the tool, its intent and the key fields, plus a **"Don't ask again for this tool"** checkbox. For **Manage Artifact**, "there is currently no settings control to turn approval requests back on." Requests surface in the chat, the **Inbox**, **Tasks → Status: Approval Required**, Slack and Teams, and text or email, where replying "approve" works and in iMessage/RCS a 👍 reaction approves. Five or more self-approvals from one tool call are batched into a single Slack DM. Approval settings are **per agent and identical for every user**. Sandbox code shows a code preview, plus any nested MCP calls, before approval. Pausing saves state but "does not remove execution limits." Connectors can also ask form questions using MCP elicitation (spec `2026-07-28`), up to five times per call.

### 4.4 Exceptions, handover and visibility
- **Rejection** is non-destructive: the agent receives the reason and adapts. Subagent checkpoints offer **Continue** or **Stop**, and Stop returns a stopped result to the parent.
- **Evaluations** (Pro and up) grade finished tasks with a separate judge model. Each criterion can **Flag** or **Notify**, and an undecidable criterion is marked unknown rather than failed. Organization evaluations are Enterprise ([evaluations](https://docs.gumloop.com/core-concepts/evaluations.md)). **Performance** charts Credits, Tasks, **Avg. credits per task** and Members, plus *Task outcomes*: Completed / Approval Required / Incomplete ([performance](https://docs.gumloop.com/core-concepts/agent_performance.md)).
- **Browser handoff:** when the agent hits a sign-in it has no login for, a 2FA code, a CAPTCHA, SSO, phone approval or a purchase confirmation, it pauses and hands over the live browser. "Only one driver at a time." Teammates can watch, and every step can be replayed ([agent browser](https://docs.gumloop.com/core-concepts/agent_browser.md)).
- **Offboarding** has its own runbook: move agents to a team, add another Owner, have the new Owner recreate triggers, verify, then remove the member. Removal pauses their agent triggers and *deletes* their workflow triggers. Moving an agent can delete triggers whose creator loses access, and "restoring access after the move doesn't bring deleted t[riggers back]". If the departed person connected the Slack bot, the agent answers in-channel that its connection belongs to someone no longer active. Admins can **Claim Ownership** and use **Remove & transfer** ([keep agents running](https://docs.gumloop.com/help/sharing/keep-agents-running-after-someone-leaves.md)).

### 4.5 Metering
The bill for an agent chat is the sum of: **Chat & Reasoning** (model cost ÷ $0.005), **Tool Calls** (1 credit per *successful* connector call, plus any third-party charge), **Compute** (5 credits per session-minute of active processing, waiting excluded), and an **Orchestration Fee** of 8% of those three ([credits](https://docs.gumloop.com/core-concepts/credits.md)). Pro costs $37/month for 20,000 credits (7,400 at list price plus 12,600 bonus), with no rollover outside Enterprise. Overage is billed at $0.005 per credit and capped by default at 1,000,000 credits ($5,000) per period. Fast and Ultrafast modes multiply token rates (2× and 6× on some GPT-6 models). Waived BYOK and VPC charges appear struck through. The *Brain* knowledge search is a separate line.

---

## 5. Lindy: the "employee in Slack" model

### 5.1 Status and product shape
Lindy has had three product identities in about 18 months: a no-code agent builder, an iMessage executive assistant (Feb 2026), and since August 2026 a Slack-native teammate/employee **[Secondary]** ([The Agent Log](https://theagentlog.com/updates/2026-08-lindy-teammate-pivot/); [WebRun](https://webrun.ai/blog/lindy-alternative-webrun)). The docs' **Home** page still mentions an **Agents** item that opens a **Workflows** page "depending on your workspace" ([home](https://docs.lindy.ai/teammate/home.md)). **[Unknown]** Whether legacy builder workflows still run for all customers, and on what terms, is not stated in the docs read here.

### 5.2 Teach
**Routines → Teach a task** ([docs](https://docs.lindy.ai/teammate/teach-a-task.md)):
1. Record your screen with **Narrate with my mic** (Chrome, Edge or Safari), or upload MP4/MOV/WebM/M4V video or a PDF/TXT/Markdown SOP. Limits: 2 GB per file, one hour of video in total, and **Notes** up to 4,000 characters. Recordings stop automatically at 60 minutes and "aren't saved automatically if you leave before sending."
2. **Send to Lindy** opens a private conversation. Lindy lists the tools, inputs, decisions and expected result, then checks each step against the connected tools and capabilities. You connect missing accounts or agree an alternative for steps it can't do.
3. Lindy saves the procedure as a **personal skill** and proposes a **routine** (trigger plus destination). You ask for a test on one example, then approve activation. Analysing recordings uses credits.

Skills are `SKILL.md` folders under `.skills/` in **Memory**, "a versioned file system you can see into". Every save is a version, deletions keep history, and there are Personal, Team (editable by admins only) and System scopes ([memory](https://docs.lindy.ai/teammate/memory.md)). Sharing a skill with specific people gives each recipient a *copy* through **Accept skill** ([skills](https://docs.lindy.ai/teammate/skills.md)).

### 5.3 Schedule
A routine is a **trigger + prompt + destination** ([routines](https://docs.lindy.ai/teammate/routines.md)). New routines default to **daily at 9:00 AM**. Event triggers can be narrowed with a plain-English **Smart Filter**. *Workspace* routines can only be created by admins and post to Slack. A **dry run** fires the routine on real data and suppresses every send, post and write. The docs list what a dry run cannot prove: the delivery leg itself. **Run this as a script** compiles the instructions into Python. A run can then finish without waking the model, leave Lindy a note, or crash, in which case "Lindy wakes up to repair and test the script, instead of blindly redoing the routine's work". Script routines don't carry connected-account credentials and are personal-only.

### 5.4 Approvals
- "Whether Lindy asks depends on the action, where the job runs, and any saved approval settings" ([integrations](https://docs.lindy.ai/integrations/overview.md)). In **shared Slack threads**, each integration's writes are set to **Always allow / Require approval / Don't offer**. Reads run with granted access. **Approve** allows one action. **Always allow** changes the rule, workspace-wide if an owner or admin clicks it, or just for the member who clicks. The requester, or any owner or admin, can approve.
- Lindy's engineering write-up explains the design history. The old engine ran an extra model call asking "did the person really want this?", added "after an early version sent our CEO a dozen calendar invites nobody had asked for". The rewrite removed that checker: "'ask me before sending' is a setting the user picks." One lesson is titled "If we're not sure an email went out, we ask Gmail" ([Raptor, Nov 17, 2026](https://www.lindy.ai/engineering/raptor)). **[Inference]** Approval moved from a model-side safety net to an explicit user or admin policy, and send-idempotency moved to a check against the provider's own state.

### 5.5 Exceptions, handover, visibility, metering
- **Spend-driven pauses:** when spending checks are on, Lindy can pause a task that is "using more credits than usual" and post **Continue** or **Stop** where the task was delegated. When the workspace runs out, credit-using work pauses. "If a run expires, check what it already completed before rerunning it" ([usage](https://docs.lindy.ai/account-billing/usage.md)).
- **Connections:** Personal or Team. When an owner or admin shares a personal connection, "everyone's Lindy reads that tool as that account and acts with its permissions." Credentials support **Rotate value**, **Share with workspace** and **Revoke**. Values are never shown again ([credentials](https://docs.lindy.ai/integrations/credentials.md)). Only the Owner manages payment, and ownership transfers through a role dropdown ([team setup](https://docs.lindy.ai/start-here/team-setup.md)).
- **Seat sprawl:** teammates can join by @-mentioning Lindy in Slack. They get 7 days free, then every active user is billed as a seat. Admins receive an email with a one-click removal link.
- **Visibility:** Home cards (emails triaged, drafts written, estimated time saved, "things Lindy has learned"). **Settings → Usage** breaks credits down *By agent / By member / By model* over up to 400 days. In any thread you can ask "Why did this task use that many credits?"
- **Metering:** Free gives $50 of credits for 7 days. Paid plans bill "every active user in your workspace… from $49.99 a month for 5,000 credits each", with credits pooled, top-ups at $10 per 1,000, and phone calls from 25 credits/minute ([pricing](https://www.lindy.ai/pricing); [usage](https://docs.lindy.ai/account-billing/usage.md)). The team-setup doc names Plus, Pro and Max plans. Per-member caps are enforced **after** the overrun: a member at 90/100 can still finish a 50-credit task.

---

## 6. Relevance AI: the "workforce canvas + builder agent" model

### 6.1 Teach
**Invent** is described as "a forward deployed agent that builds, manages, and improves the specialist Agents that run your business processes" ([Invent](https://relevanceai.com/docs/build/invent/invent.md)). You describe the process: outcome, systems, judgment calls, exceptions, measure of success. Invent reads it back, then creates Agents, Tools, Triggers and Workforces, "defines the checks each Agent must pass before launch," samples live runs, and proposes and tests fixes before you approve them. You can schedule a **check-in**: it reviews evals, errors and activity, and "if everything looks healthy, it stays quiet." When it hits a platform issue it can't fix, it files a bug directly to engineering, and the user gets no progress updates. Its own approval controls are **Ask first / Auto-accept** per session, with tool permissions **Auto / Ask / Always ask**. Defaults: run actions Auto, create/edit Ask, delete/publish Always ask. The docs warn: "Invent is expensive to run and consumes significant credits."

### 6.2 Approvals and escalations
Approval is configured on the **edge** between an agent and a tool or sub-agent ([approvals and escalations](https://relevanceai.com/docs/build/workforces/workforce-features/approvals-and-escalations.md)):
- **Auto run**, optionally with **Max auto runs** as a throttle;
- **Approval required**: the agent drafts the action and waits;
- **Let agent decide**: natural-language criteria in "When to call this agent".

An unanswered approval keeps the task "in a pending state until approved or rejected". The FAQ says timeout actions or notifications can be configured, but no named control is documented. **[Unknown]** Escalations go through dedicated tools such as Slack or email. "Smart Escalations (Email & Slack)" are included from Pro up ([pricing](https://relevanceai.com/docs/get-started/pricing.md)).

### 6.3 Exceptions, handover, visibility
- The **Tasks** page has tabs **Approvals**, **Escalated**, **Errors** and **All tasks**. Opening one task surfaces others from the same Agent in the same state, for bulk **Approve/Reject** or **Rerun errored Tasks from the failing step**. "A Task with more than one pending approval isn't bulk-actionable" ([tasks](https://relevanceai.com/docs/build/agents/give-your-agent-tasks/tasks-page.md)).
- **Version history:** every draft save and publish is a version. A restore lands in *draft* with "(restored)" appended, and changes made by Invent or over MCP carry a badge ([versions](https://relevanceai.com/docs/build/agents/build-your-agent/version-history.md)).
- The Workforce Task View has a per-step timeline and optional **Visual Data Masking** for emails, phones and card numbers while reviewing ([task view](https://relevanceai.com/docs/build/workforces/workforce-features/workforce-task-view.md)). Task history is kept 90 days on Pro and Team.

### 6.4 Metering
Two meters ([plans](https://relevanceai.com/docs/admin/subscriptions/plans.md)): an **Action** is "a single run of a Tool… If the Tool fails, this will still count as one Action". **Vendor Credits** are model and tool costs "with no markup", bypassable with BYOK. Pro starts at $19/month billed annually, with 2,500 Actions and $20 of Vendor Credits per month. Team starts at $234/month with 7,000 Actions and $70, 5 Build Users and 45 End Users ([pricing](https://relevanceai.com/docs/get-started/pricing.md)). Top-ups cost $80 per 1,000 Actions and $20 per 10,000 Vendor Credits, and both roll over. **Spend controls** auto-recharge to "minimum threshold + top-up amount", with "no limit to the number of automatic top-ups" ([spend controls](https://relevanceai.com/docs/admin/subscriptions/spend-controls.md)). Third-party trackers report different top-up rates ($40 vs $80 per 1,000 Actions) over the year **[Secondary]** ([Macha](https://www.getmacha.com/blog/relevance-ai-pricing-explained)).

---

## 7. Other current leaders

### 7.1 Zapier: Agents folding into "AI by Zapier"
- The Agents usage article now opens with "Zapier is moving Agents to AI by Zapier." Activity quotas: Free 400/month (tests count), Pro 1,500 (tests free). A per-run cap of 10 or 40 activities makes the agent "request your input before continuing" ([usage, updated Oct 1, 2026](https://help.zapier.com/hc/en-us/articles/26559132765325)).
- Migration converts each agent into a Zap with a native trigger and one **AI by Zapier** step holding the prompt and tools. Users must turn off the original agent because "both your Zap and agent can run at the same time, which may cause duplicate actions." Some knowledge sources (HubSpot, Asana, Zendesk, Zoom, Jira) and chat-started agents have no direct equivalent yet. No shutdown date is set ([migration guide](https://help.zapier.com/hc/en-us/articles/47402591569805-Migrating-from-Agents-to-AI-by-Zapier); [Zapier blog](https://zapier.com/blog/zapier-agents-is-now-ai-by-zapier/)). Migrated tools reportedly run without confirmation unless approval is switched on per tool **[Secondary]** ([OrchestriAI](https://www.orchestriai.com/blog/zapier-agents-now-ai-by-zapier-step)).
- Neighbouring products are closing: Chatbots on March 15, 2027, and Canvas and Lead Router on January 15, 2027 ([help center](https://help.zapier.com/hc/en-us)).

### 7.2 Notion Custom Agents
- Agents have **Chat**, **Activity** and **Settings** tabs. The **Activity** log ("what triggered the run, actions taken, and any errors or failures") is visible only to users with **Full Access**. **Version history** restores past configurations. Triggers are schedules (daily, weekly, monthly, weekends only), Notion database/page events with property filters, and Slack messages. Slack @-mentions require the Slack admin to let members create user groups ([help](https://www.notion.com/help/custom-agents)).
- **Metering:** workspace Notion credits at $10 per 1,000. Runs vary by complexity, and a "Status update agent" running 60 times a month is estimated at about $4.80–$10.80. At zero credits, agents on shared credits "pause automatically", with owner notifications at 80% and 100% ([help](https://www.notion.com/help/buy-and-track-notion-credits-for-custom-agents)). **[Unknown]** No per-action human-approval control appears in the help pages read here. Control is through page and database access scopes and the *Full Access / Can Edit* roles.

### 7.3 Claude Cowork scheduled tasks
- Tasks run **in the cloud**, or **with your computer** if they use a local folder or have **Require this computer** on. Approval modes are **Manual**, **Auto** and **Skip all approvals**. Tasks that Claude creates start in Auto where the organization allows it (changelog Oct 1, 2026). Once a task moves to the cloud, "its runs can read, change, and run commands on files in the task's folders without waiting for anyone's approval… They delete files there only after a person approves." If a connector tool requires a person, scheduled runs "go on without it". Deleting a task may delete the sessions it started. The page warns against scheduling anything that sends messages on your behalf or makes purchases ([docs](https://claude.com/docs/cowork/scheduled-tasks.md)).
- **[Anecdote]** An April 13, 2026 bug report says scheduled tasks re-prompted for folder and tool permissions on every run despite "Always allow". It is still open ([issue #47180](https://github.com/anthropics/claude-code/issues/47180)).

### 7.4 n8n (source-available)
Approval is a **human review node** placed on the connection between the AI Agent and a tool ("Add human review step"). It routes through Slack, Gmail, Teams, Telegram, Discord, WhatsApp, Google Chat, Outlook or chat. `$tool.name` and `$tool.parameters` template the request, and a denial is reported back to the agent ([docs](https://docs.n8n.io/advanced-ai/human-in-the-loop-tools/)). Slack approvals need a public HTTPS endpoint with interactivity turned on. **[Anecdote]** A July 21, 2026 regression in 2.27.5 made **Approve** return only `{"approved": true}` without running the wrapped tool, so the agent looped. It was fixed the next day ([#34645](https://github.com/n8n-io/n8n/issues/34645)).

### 7.5 OpenClaw (MIT)
- **Automations** persist jobs, state and run history in SQLite, so restarts don't lose schedules. An isolated run has a 60-minute watchdog. Command jobs default to 10 minutes and scripts to 5. Missed slots are caught up unless `cron.skipMissedJobs` is set. One-shot jobs auto-delete only after *confirmed* delivery: "Failed or unknown required delivery retains the job disabled for inspection without replaying the payload." Model or provider failures count as job errors and trigger failure notifications ([how it works](https://docs.openclaw.ai/automation/cron-jobs/how-it-works.md)).
- **Exec approvals** "bind an approved run to its exact command, cwd, environment hash, and content-hashed file operands, and deny on any drift after approval". With no approval UI available, the fallback is deny by default. "Tool policy filters by name, not side effects: allowing `exec` while denying `write` does not make shell commands read-only" ([policy as code](https://docs.openclaw.ai/start/why-openclaw/policy-as-code.md)). Approval buttons render natively in Telegram, Slack, Discord, Teams, Matrix and iMessage ([docs index](https://docs.openclaw.ai/llms.txt)).
- **Supply-chain context [Secondary]:** a February 2026 audit reported 341 malicious entries among 2,857 ClawHub skills (the "ClawHavoc" campaign), and an exec-approval bypass advisory (CVE-2026-28466) followed ([InsiderLLM](https://insiderllm.com/guides/openclaw-security-report-february-2026/); [Bitdoze](https://www.bitdoze.com/openclaw-security-guide/)). The counts vary by source.

### 7.6 Hermes Agent (MIT)
- `approvals.mode`: **`smart`** (the default, where an auxiliary LLM auto-approves low-risk commands, auto-denies dangerous ones and escalates the rest), `manual`, or `off` (equal to `--yolo`). `approvals.timeout: 300` fails closed. `cron_mode`, `single_query_mode` and `unattended_mode` default to `deny`. `approvals.approvers` defaults to `["*"]`, meaning any admitted member. A hardline blocklist (`rm -rf /`, fork bombs) applies even under YOLO. Container backends (Docker, Modal, Daytona, Vercel) skip dangerous-command checks; `local` and `ssh` keep them ([security](https://hermesagent.com/docs/user-guide/security)).
- **Curator** manages agent-written skills through `active → stale → archived` (never deleted). It records a `.usage.json` and a `.curator_ledger.jsonl`, supports `hermes curator rollback <entry-id>`, and `lock` blocks all agent writes even in YOLO mode ([curator](https://hermesagent.com/docs/user-guide/features/curator)). The docs give inconsistent staleness thresholds (14/30 vs 30/90 days).
- **Cron:** a fresh session per run. `failure_streak` nudges after 3 failures (`cron.failure_nudge_threshold`). Failed jobs deliver even when marked `[SILENT]`. `cron.allow_agent_scheduling: false` stops scheduled runs from editing jobs ([cron](https://hermesagent.com/docs/user-guide/features/cron)).
- **[Anecdote, maintainer-acknowledged]** On Oct 19, 2026, a user reported that smart approval auto-approved `osascript` that closed their unsaved PowerPoint deck with `saving no` and then `rm -f`'d its only export: "The user was never asked." The fix makes approval "always ask a human before an osascript command that can close, quit, delete or send keystrokes", including in smart mode. The issue was closed on Nov 15 ([#141346](https://github.com/NousResearch/hermes-agent/issues/141346)).

### 7.7 Paperclip (MIT)
- "If OpenClaw is an employee, Paperclip is the company" ([README](https://raw.githubusercontent.com/paperclipai/paperclip/master/README.md)). It is self-hosted (`npx paperclipai@latest onboard`), and adapters include Claude Code, Codex, CLI agents and HTTP/webhook bots such as OpenClaw.
- **Approvals:** request types are Hire Agent, CEO Strategy, Budget Override and Board Approval. Buttons are **Approve**, **Reject** ("permanently denied") and **Request revision**, which becomes **Mark resubmitted**, with no limit on revision cycles. "The CEO cannot move tasks to 'in progress' until you approve its strategy" ([approvals](https://docs.paperclip.ing/guides/day-to-day/approvals/)).
- **Budgets:** reset on the 1st of each UTC month. At 80% an amber warning appears and work continues. At 100% only the scope that hit its limit (agent, project or company) pauses, with **Keep paused** or **Raise budget & resume**. **Block new work when usage has no reliable price** is on by default, and unpriced usage is shown as "Unpriced", never $0 ([costs](https://docs.paperclip.ing/guides/day-to-day/costs/)).
- **Decisions** inbox: tabs **For you / Unassigned / Company / Archived / Everyone**, with **Claim**, **Transfer to…** and **Snooze for me**. Destructive options "ask twice". Unanswered decisions lapse after seven days by default ([decisions](https://docs.paperclip.ing/guides/day-to-day/decisions/)). Timer heartbeats are off by default ("leave the heartbeat off"), and routines default to *coalesce if active* and *skip missed* ([routines](https://docs.paperclip.ing/guides/projects-workflow/routines/)).
- **[Anecdote]** Open issues show the cost of strict accounting. Runs stuck in `waiting_for_receipt` block `raise_budget_and_resume` with HTTP 422 "Completed runs must finish accounting before resuming", leaving agents paused even after a budget raise ([#15649](https://github.com/paperclipai/paperclip/issues/15649), opened Oct 9, with a November report on `2026.1106.0`). A skipped reviewer-handoff wake "stalls silently with no run and no retry" ([#13532](https://github.com/paperclipai/paperclip/issues/13532)).

---

## 8. Cross-cutting analysis by journey

### 8.1 Teaching: four modalities
1. **Interview first** (Duvo Clarity, Relevance Invent): the system questions humans about the process and produces an artefact a person reviews (a process map, AOP or proposal), then builds. Both vendors attach evaluation criteria derived from that artefact.
2. **Demonstrate** (Lindy *Teach a task*, Duvo recorded *Routines*, Gumloop and Duvo browser recording): video or recorded clicks become a skill or a replayable script. Duvo stores selector ladders and keeps judgment steps live. Lindy turns a narrated video into prose instructions.
3. **Correct in conversation** (Gumloop AI Skill Editing, Hermes agent-created skills, Duvo Memory): lessons accumulate automatically. Every vendor that allows this also documents a consolidation mechanism: Duvo's "promotion loop", the Hermes Curator, Gumloop's Edits history.
4. **Compile to code** (Lindy **Run this as a script**, Duvo "Let a Skill Do the Math", Hermes script-only cron): deterministic parts leave the model loop entirely, and the model is woken only for judgment or repair.

**[Inference]** The `SKILL.md` folder convention is now shared by Gumloop, Lindy, Hermes and Duvo (Skills with scripts). Skills therefore look portable as files. Bindings to triggers, credentials and approvals are not portable.

### 8.2 Scheduling: three choices that differ by product
| Choice | Duvo | Gumloop | OpenClaw | Paperclip | Hermes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Overlap | Next tick skipped | **[Unknown]** | Session jobs wait for idle | Coalesce if active | Fresh session each run |
| Missed slots | Never backfilled | **[Unknown]** | Caught up unless `skipMissedJobs` | Skip missed (default) | **[Unknown]** |
| Whose identity | Schedule creator | Trigger creator | Gateway owner | Default responsible user | Gateway owner |

Every hosted product documents that unattended work runs **as the person who created the trigger**, not as a service identity. Gumloop offers agent-owned or team credentials as an opt-out. Duvo states the consequence plainly: a leaver's triggers cannot be revived and must be recreated.

### 8.3 Approvals: where the gate lives
- **In the instructions:** Duvo ("gates live in the AOP, nowhere else") and Relevance "Let agent decide". The model decides when the gate fires.
- **On the tool or connector:** Gumloop modes, Lindy integration guardrails, n8n review nodes, Relevance edges, Claude Cowork "Always ask" connector tools. Enforced by the platform on every call.
- **On the exact effect:** OpenClaw exec approvals bound to a command, cwd, environment and file hash. Hermes pattern lists plus an LLM risk classifier.
- **On the organisation:** Paperclip board approvals for hires, strategy and budget overrides. Gumloop org-level guardrails.

Defaults lean permissive for connectors: Gumloop **Always allow**, Claude-created Cowork tasks start in **Auto**, AI by Zapier tools run unless approval is enabled per tool **[Secondary]**, Hermes **smart**. They lean strict for headless shell execution: Hermes `cron_mode: deny`, OpenClaw deny without an approval UI.

**Waiting semantics differ sharply.** Duvo waits forever with no fallback recipient. Hermes times out after 300 s and fails closed. Paperclip decisions lapse after 7 days. Relevance stays "pending" (timeout configuration undocumented). Claude Cowork scheduled runs skip person-required tools instead of waiting. **[Inference]** No hosted product in this set documents an automatic re-route of an approval to a deputy when the approver is absent. Duvo explicitly says time-based escalation written into instructions is a "dead letter".

**Approval surfaces converge on chat apps.** Slack and Teams cards (Duvo, Gumloop, Lindy, n8n, OpenClaw), SMS or iMessage replies or reactions (Gumloop, OpenClaw), a central inbox (Duvo Requests, Gumloop Inbox, Relevance Tasks, Paperclip Decisions), and batching (Gumloop batches 5 or more requests into one DM; Relevance offers bulk approve).

### 8.4 Exceptions and repair
- **Judges grade only completed work.** Duvo and Gumloop both run a separate LLM judge after the run. Duvo explicitly does not evaluate failed or stopped Runs.
- **Silence is the default for unattended failure.** Duvo: "Scheduled and API Runs fail silently by default". Gumloop: trigger auto-off reasons plus reminders. Hermes and OpenClaw deliver failures even for silent jobs. Lindy pauses on spend anomalies.
- **Idempotency is pushed to instructions or provider state.** Duvo's AOP patterns ("check whether a record… already exists"), Duvo's browser-crash rule, Lindy's "ask Gmail", Zapier's duplicate-run warning during migration, OpenClaw's no-replay of failed delivery.
- **Repair loops differ:** Relevance bulk-reruns from the failing step. Duvo reprocesses Cases on a chosen Agent. Lindy repairs a crashed script. Hermes rolls back the Curator ledger. Duvo and Relevance roll back revisions into a draft first.

### 8.5 Handover
Three kinds of handover are documented:
1. **Human ↔ agent, mid-task:** Gumloop browser handoff (one driver), Duvo **Login** requests, Lindy approvals in-thread. **[Anecdote, X lead]** A founder running Hermes 24/7 reportedly gets pinged to VNC in for logins and CAPTCHAs ([X](https://x.com/witcheer/status/2127726907651461221), Dec 1, 2026, unverified).
2. **Builder → team:** Duvo's two-gate rule. Lindy and Gumloop personal-vs-team connections. Relevance Build vs End Users.
3. **Leaver → successor:** documented runbooks exist at Gumloop and Duvo. In both, triggers tied to the leaver stop, and a successor recreates or transfers them. Lindy documents ownership transfer for the workspace, not for routines. **[Unknown]**

### 8.6 Visibility
Run-level transcripts plus replay are standard among hosted products (Duvo, Gumloop, Relevance, Notion Activity). Differences are in *who may look*: Duvo limits teammates' Runs to Owners and Admins, Notion's Activity log needs Full Access, and Gumloop follows its conversation-visibility policy. They also differ in *aggregate views*: Duvo Pulse, Gumloop Performance and Workforce Atlas (Enterprise), Relevance Analytics (Team), Lindy Home stats including "estimated time saved". **[Inference]** Outcome metrics such as Duvo's "potential findings, submitted claims and confirmed recoveries remain separate" ([llms.txt](https://www.duvo.ai/llms.txt)) appear only in the vertical, process-priced product.

### 8.7 Metering: units and stop behaviour
| Product | Unit | Failed work billed? | At limit |
| :--- | :--- | :--- | :--- |
| Duvo | DPU (≈100 human-hours, $1,000) + concurrency | **[Unknown]** | **[Unknown]** for self-serve plans |
| Gumloop | Credits ($0.005) | Failed connector calls not charged | Agents stop at overage cap (default $5,000) |
| Lindy | Credits (pooled per seat) | **[Unknown]** | Credit-using work pauses. Member caps apply after overrun |
| Relevance AI | Actions + Vendor Credits | **Yes**: a failed tool still counts as one Action | Auto-recharge if enabled, unlimited count |
| Zapier Agents | Activities | Tests free on paid plans | Per-run cap asks for input |
| Notion | Notion credits ($10/1k) | **[Unknown]** | Agents pause. Owners warned at 80% and 100% |
| Paperclip | Tracked spend vs budgets | Unpriced usage blocks new work by default | Scoped hard stop, board decision |

**[Inference]** Vendors are converging on "model at cost plus a platform meter": Gumloop's pass-through tokens plus an 8% fee, Relevance's Vendor Credits "no markup" plus Actions, Lindy's per-seat pooled credits. Duvo is the outlier, pricing against displaced human labour.

---

## 9. Practitioner signal (March 13 – December 13, 2026)

**Praise and adoption patterns**
- **[Anecdote, X lead]** A solo Paperclip user describes an org of CMO, SEO, social and launch agents that "only proposes" while the founder approves or kills each item ([X](https://x.com/mankaff_/status/2038751260325851505), Mar 30, 2026).
- The [Relay.app exit study](../fieldwork/automation-exits.md) follows the shutdown and a reported move to Gumloop.
- **[Anecdote, HN]** A small-business automator: agents work "on bounded, well-defined tasks with clear success criteria and human checkpoints" ([HN](https://news.ycombinator.com/item?id=47194611)).

**Dissent and failure reports**
- **Autonomy over-reach:** the Hermes smart-approval data-loss report (Oct 19, 2026, [#141346](https://github.com/NousResearch/hermes-agent/issues/141346)). Lindy's own account of an early version sending "a dozen calendar invites nobody had asked for" ([Raptor](https://www.lindy.ai/engineering/raptor)).
- **Approval plumbing breaks:** n8n's approve-without-execute regression ([#34645](https://github.com/n8n-io/n8n/issues/34645)). Claude Cowork scheduled tasks re-prompting every run ([#47180](https://github.com/anthropics/claude-code/issues/47180)). Paperclip budget resumes blocked by accounting ([#15649](https://github.com/paperclipai/paperclip/issues/15649)).
- **Scope skepticism [Anecdote, X leads]:** one evaluator calls Paperclip's org chart, budgets and approvals "overkill for most solo devs" except for work that runs overnight ([X](https://x.com/enesakar/status/2130085312990957831), Dec 7). An agency operator says the March OpenClaw/Mac-mini rush was less safe and costlier than a scripted headless Claude loop ([X](https://x.com/ethanplusai/status/2130517153719713922), Dec 9). A Hermes/Paperclip trial with friends found that 3 of 5 users still used it as a chatbot, and that non-Kanban-native roles (a designer, an event producer) didn't fit ([X](https://x.com/sdrth/status/2044310658469245408), Apr 15).
- **Vendor churn:** Lindy's repeated repositioning and the Zapier Agents fold-in force migrations. **[Secondary]** WebRun counts Lindy's August relaunch as its third product identity in 18 months ([WebRun](https://webrun.ai/blog/lindy-alternative-webrun)). Billing complaints about Lindy cluster on Trustpilot according to review roundups, not verified here **[Secondary]** ([Saner](https://blog.saner.ai/lindy-ai-reviews/)).

These X items were found through an X-only discovery pass. They are unverified single posts, included only for colour. A separate digest covers X in full.

---

## 10. Unknowns and open questions

- **Duvo:** how a single Run draws down DPUs on Pro and Business; what happens when the monthly DPU allowance is exhausted; whether self-serve plans include the Audit Log.
- **Gumloop:** schedule overlap and missed-slot behaviour; how long an approval can wait before execution limits end the task.
- **Lindy:** the status and support terms of pre-pivot Agents/Workflows; whether routines transfer when a member leaves; the official launch post for Teammate (the date above is from secondary reporting).
- **Relevance AI:** the named control for approval timeouts; which prices apply to accounts created before the Free-plan retirement.
- **Notion Custom Agents:** whether any per-action approval exists beyond access scoping.
- **AI by Zapier:** default approval behaviour of migrated tools (secondary only); final shutdown date for Agents.
- **Across vendors:** no public, independently audited reliability or approval-rate data exists for any product here. Duvo's "up to 40%" manual-work reduction and similar figures are vendor claims ([Index](https://www.indexventures.com/perspectives/duvo-raises-15m-to-give-retail-teams-an-ai-workforce-that-goes-live-in-weeks-cutting-manual-work-by-40/)).
