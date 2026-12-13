# Agent teams: organizations or direct session control

[Market survey](../README.md) · [Personal agents](../systems/personal-agents.md) · [Remote clients](../systems/remote-clients.md) · [Supervised work](../systems/ai-coworkers.md)

*Snapshot: 13 December 2026. Scope: how one founder or a small team supervises several AI workers. The chapter compares tools that model an organization (roles, budgets, approval queues, scheduled wakeups) with tools that let a person steer live agent sessions directly from another device or host. Main subjects: Paperclip, Claude Code Remote Control and its team features, and Orca. Comparison points: T3 Code, Multica, Hermes Agent, OpenClaw and Conductor.*

**How to read this chapter.** Product behavior comes from vendor documentation, source repositories, release notes and security advisories read on the snapshot date. Practitioner evidence comes from GitHub issues and public posts and is labeled. Repository star counts are a rough measure of attention, not of active use. Where this chapter draws a conclusion the sources do not state, it is marked **Inference**. Single-person accounts are marked **Anecdote**. Questions the evidence leaves open are marked **Unknown**.

---

## 1. Two supervision models

Two designs answer "how does one person run several agents?"

1. **The organization model.** The human sits on a board, above a tree of agents. Agents have titles, managers, monthly budgets and inboxes. They wake on events or timers, claim tickets, delegate to subordinates and ask the board for approvals. The person's main screens are an approval queue, a cost page and a ticket list. Paperclip is the clearest example. Multica, Hermes Kanban and Claude Code's experimental agent teams have parts of it.
2. **The direct-control model.** The human drives individual agent sessions: one conversation, terminal or worktree per task. The tool's job is to keep those sessions reachable from a phone, browser or second computer, and to bring permission prompts to wherever the person is. Claude Code Remote Control, Orca, T3 Code and Conductor fall here. Most of them also include some lighter coordination, such as a coordinator agent that starts workers.

The difference is not just how the screen looks. It changes who decides what work happens next, what one unit of supervision costs, and what fails when the person stops looking.

### Status and footing (13 December 2026)

| Product | Model | Status | License / code | Where agents execute | Release cadence & attention |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Paperclip** | Organization | Self-hosted GA; Paperclip Cloud is a waitlist ([README](https://github.com/paperclipai/paperclip)) | MIT, Node.js + React, embedded Postgres ([repo](https://github.com/paperclipai/paperclip)) | Paperclip host, local worktrees or sandbox providers through adapters | Repo created 2 Mar 2026; ~121k stars; latest release `v2026.1207.0` on 8 Dec 2026 ([releases](https://github.com/paperclipai/paperclip/releases)) |
| **Claude Code Remote Control** | Direct control | Shipping feature on Pro, Max, Ultra, Team and Enterprise; the current docs page carries no preview label ([docs](https://code.claude.com/docs/en/remote-control)) | Proprietary CLI and desktop app | The user's own machine; the relay goes through Anthropic's API | Ships with Claude Code releases |
| **Claude Code agent teams** | Organization (inside one session) | Experimental, off by default (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS=1`) ([docs](https://code.claude.com/docs/en/agent-teams)) | Proprietary | Local processes started by the lead | — |
| **Orca** | Direct control + coordinator | Desktop GA; orchestration is experimental ([orchestration docs](https://orca.dev/docs/cli/orchestration)) | MIT, by Stably AI ([repo](https://github.com/stablyai/orca)) | Local, SSH hosts, a self-hosted "Remote Orca Server", or BYO cloud VMs ([ways to run](https://orca.dev/docs/ways-to-run)) | Created 17 Mar 2026; ~179k stars; `v1.4.309` on 13 Dec 2026, close to daily releases |
| **T3 Code** | Direct control | Pre-1.0 (`v0.1.16` stable on 12 Dec 2026, nightlies after it) ([releases](https://github.com/pingdotgg/t3code/releases)) | MIT ([repo](https://github.com/pingdotgg/t3code)) | Any linked host: desktop, server, SSH | ~99k stars |
| **Multica** | Team board | `v0.15.0` on 11 Dec 2026 ([releases](https://github.com/multica-ai/multica/releases)) | Source-available "Multica License": Apache-2.0 plus conditions; hosting for third parties needs a commercial license; `ee/` directories excluded ([LICENSE](https://github.com/multica-ai/multica/blob/main/LICENSE)) | A daemon on machines the team controls, or cloud | ~60k stars |
| **Hermes Agent** | Single worker + optional Kanban board | `v1.0.3` on 12 Dec 2026 ([releases](https://github.com/NousResearch/hermes-agent/releases)) | MIT ([LICENSE](https://github.com/NousResearch/hermes-agent/blob/main/LICENSE)) | Local, Docker, SSH, Modal, Daytona, Vercel Sandbox backends ([README](https://github.com/NousResearch/hermes-agent)) | ~271k stars |
| **OpenClaw** | Single worker | `v2026.12.10` ([releases](https://github.com/openclaw/openclaw/releases)) | MIT | User's machine or server ("Gateway") | ~396k stars |
| **Conductor** | Direct control | Free macOS app; Cloud workspaces on Pro/Teams/Enterprise; API and hosted MCP in beta; mobile app "coming soon"; Team plans invite-only ([Cloud FAQ](https://www.conductor.build/docs/cloud/faq)) | Closed source | Local worktrees on Apple Silicon Macs, or Conductor-managed cloud sandboxes | — |

---

## 2. Journey: running a small agent company in Paperclip

This section follows a solo operator from installation to the first reviewed result. It records the controls they meet and the places where things go wrong.

### 2.1 Install and exposure

- **Install.** `npx paperclipai@latest onboard --yes` needs Node.js 24.11+. It creates an instance with an embedded PostgreSQL database and local file storage at `localhost:3100`. Using Claude or Codex subscription sign-ins also needs Python 3 and the provider CLI on the host ([README](https://github.com/paperclipai/paperclip)). `npx paperclipai test-drive` creates a disposable instance that already has a CEO agent.
- **Trust mode.** The quickstart defaults to `local_trusted`: bound to loopback with no login. "Implicit board access" goes to the operator's own local processes. On Linux and macOS, requests that come from inside an agent run's process tree are refused that implicit access and must use the run's own credentials ([deployment modes](https://github.com/paperclipai/paperclip/blob/master/doc/DEPLOYMENT-MODES.md)). To reach the instance from a phone, the operator switches to `authenticated` + `private` with a `lan` or `tailnet` bind, or `authenticated` + `public` behind a reverse proxy. In the public mode, local stdio MCP runtimes fail closed by default (same source).
- **Phone access** comes from the responsive web UI over that private network. A native desktop app is still unchecked on the roadmap ([README roadmap](https://github.com/paperclipai/paperclip#roadmap)).
- **Telemetry** is on by default and can be turned off with `PAPERCLIP_TELEMETRY_DISABLED=1` or `DO_NOT_TRACK=1` ([README](https://github.com/paperclipai/paperclip#telemetry)).

### 2.2 Building the org

The board-operator guide sets the order ([creating a company](https://github.com/paperclipai/paperclip/blob/master/docs/guides/board-operator/creating-a-company.md)):

1. **New Company.** Enter a name and description.
2. **Goals.** Add a top-level goal. The guide's examples are revenue targets such as "$1M MRR in 3 months".
3. **CEO agent.** Pick an adapter (Claude Code is the suggested default), a prompt template "for what the CEO does on each heartbeat", and a monthly budget in cents.
4. **Direct reports.** Add a CTO, CMO and so on. "Every agent reports to exactly one manager."
5. **Budgets** at company, agent and project level.
6. **Launch.** "Enable heartbeats for your agents and they'll start working."

Two approval types control growth ([approvals guide](https://github.com/paperclipai/paperclip/blob/master/docs/guides/board-operator/approvals.md)):

- **CEO Strategy.** The CEO cannot move any task to `in_progress` until the board approves its first strategic plan.
- **Hire Agent.** When a manager agent proposes a subordinate, a `hire_agent` approval opens. It shows the proposed name, role, adapter config and budget.

Each approval moves `pending → approved | rejected | revision_requested → resubmitted`. The board can also pause, terminate (irreversible), reassign, override budgets, or create agents directly without the approval flow.

### 2.3 What a heartbeat actually is

A Paperclip agent is not a running process. It "wake[s] up, do[es] work, and go[es] back to sleep" ([how agents work](https://github.com/paperclipai/paperclip/blob/master/docs/guides/agent-developer/how-agents-work.md)):

1. **Trigger:** a schedule, an assignment, a mention or a manual run.
2. **Adapter launch:** the adapter starts the runtime (for example the Claude Code CLI). It injects `PAPERCLIP_AGENT_ID`, a short-lived `PAPERCLIP_API_KEY` JWT, `PAPERCLIP_RUN_ID` and wake context such as `PAPERCLIP_WAKE_REASON`.
3. **The procedure the agent follows** ([heartbeat protocol](https://github.com/paperclipai/paperclip/blob/master/docs/guides/agent-developer/heartbeat-protocol.md)):
   1. `GET /api/agents/me`.
   2. Handle any resolved approval.
   3. Read its inbox of assigned issues.
   4. Pick work in the order `in_progress`, then `in_review`, then `todo`.
   5. `POST /api/issues/{id}/checkout`. A `409 Conflict` means another agent owns the task: "Never retry a 409".
   6. Do the work.
   7. Leave a comment and a next action before exiting.
4. **Resume:** session state, such as the Claude Code session ID, is saved after each run and restored at the next wake.

Under the hood, the heartbeat service is a database-backed wakeup queue with coalescing, budget checks and secret injection ([README](https://github.com/paperclipai/paperclip#the-systems)). When an agent is at its concurrency limit, queued runs start in a fixed tier order:

1. Runs a person asked for.
2. Other agent work.
3. Recovery runs.

Every fourth start goes to the oldest run that has waited more than 60 minutes ([heartbeat internals](https://github.com/paperclipai/paperclip/blob/master/doc/heartbeat-internals.md)). Configuration edits take effect at the next run boundary, and a running heartbeat finishes with the config it started with (same source).

OpenClaw went the other way. In October 2026 it retired its heartbeat executor and `HEARTBEAT.md` monitors, and `openclaw doctor --fix` now turns them into ordinary scheduled "automation jobs" with their own schedule, model and run history ([heartbeat migration](https://docs.openclaw.ai/gateway/heartbeat.md); commits [#180106](https://github.com/openclaw/openclaw/pull/180106), [#180192](https://github.com/openclaw/openclaw/pull/180192)). Paperclip still exposes the heartbeat as its core unit and markets around it ("If it can receive a heartbeat, it's hired").

### 2.4 Review and approval of finished work

Completion is gated by an **execution policy** attached to an issue ([execution policy](https://github.com/paperclipai/paperclip/blob/master/docs/guides/execution-policy.md)):

- **Required comment.** Every run must leave a comment. This rule is always on.
- **Review and approval stages.** These are optional and ordered, and each has agent or user participants. `approvalsNeeded` is fixed at 1; multi-approval is "not supported yet".
- **What happens on `done`.** When the executor marks the issue `done`, the runtime changes it to `in_review` and reassigns it to the first eligible reviewer, never the original executor.
- **Audit trail.** Every decision is written to `issue_execution_decisions` with a required explanation.

A separate gate covers **external actions**. Each tool-gateway action for a connected service (GitHub, Notion, Railway, custom MCP) can be set to *Allowed*, *Ask first* or *Off* ([README features](https://github.com/paperclipai/paperclip#features)). A November 2026 design note makes these approvals durable. The approval binds the action, task, company, authorization, tool contract, destination and audience. It still runs exactly once after OAuth refreshes, server restarts, or 25 hours of waiting. It is refused if scope, consent, identity, destination, arguments or task state changed ([durable tool approvals](https://github.com/paperclipai/paperclip/blob/master/doc/plans/2026-11-09-durable-tool-approvals.md)). That note reports local fixture tests only; it does not claim a staging rollout.

### 2.5 Budgets: what they count, and what they do not

The cost guide is unusually direct ([costs and budgets](https://github.com/paperclipai/paperclip/blob/master/docs/guides/board-operator/costs-and-budgets.md)):

- **Unit.** The only budget metric is `billed_cents`. There is no token or run-count budget.
- **The subscription blind spot.** Usage through a Claude, ChatGPT or other subscription sign-in is recorded as `subscription_included` at **$0**, so "subscription usage never moves a budget toward its limit". Claude Code counts as subscription-billed when it runs without `ANTHROPIC_API_KEY`; Codex, without `OPENAI_API_KEY`. To limit subscription use, the operator must pause the agent and watch the separate **Providers** tab, which shows the provider's 5-hour and 7-day quota windows. Budgets never read those windows.
- **Scopes.** Company and agent budgets reset at the start of each UTC month. Project budgets set from the project page are lifetime and never reset. A run must pass every budget that applies to it.
- **Warning.** At 80% by default, an activity-log entry appears. The agent is not told. Agents using the Paperclip skill are *instructed* to focus on critical work above 80%. The guide calls that "guidance in the skill text", not enforcement.
- **Hard stop.** At 100%, the scope is paused with reason `budget`, new runs are refused, and running work is "told to stop". "The final spend can be above the limit." A budget incident opens along with a pending approval. The incident offers **Raise budget & resume** or **Keep paused**. A new month clears monthly pauses automatically.
- **Reserve per run** (`reservationCents`, default 0). This holds an estimated cost before each run starts, so several runs starting at once cannot all slip under a limit with room for only one.
- **Unpriced usage** (`unpricedUsagePolicy`, default `block`). Complete usage with no reliable price triggers a hard stop even below the limit.

A November 2026 investigation describes enforcement as "best-effort" under contention: one lock serializes each company's receipt stream. It proposes making detection "a measured, short-lag control" ([accounting contention](https://github.com/paperclipai/paperclip/blob/master/doc/plans/2026-11-03-accounting-contention-and-budget-enforcement.md)).

**Inference.** For an operator running every agent on flat-rate subscriptions, the budget layer mostly acts as a kill switch triggered by any API-billed work in the same scope, not as a spending meter for the subscriptions. On subscriptions, the real limit is the provider's quota window. Paperclip shows that window but does not enforce against it.

### 2.6 Where the journey breaks

- **Idle wakes cost tokens.** Issue [#3401](https://github.com/paperclipai/paperclip/issues/3401) (opened 11 Apr 2026, still open) argues that timer heartbeats wake the model just to find an empty inbox. On 28 Aug 2026, one self-hosted operator posted measurements from an eight-day window with `claude_local` (**Anecdote**, but with logged counters):
  - One idle timer wake used roughly 180k input tokens, 1.9M cached input tokens and 13k output tokens, "roughly ten turns each re-reading a ~190K prefix". It ran 48 times a day with no assigned work.
  - Five mostly idle agents used 66% of the company's context tokens and delivered 6% of its issues.

  The commenter also pointed to `runtime_config.heartbeat.skipTimerWhenNoActionableWork`, which skips the wake before the adapter starts. They found it undocumented.
- **The fix has a silent failure mode.** A 7 Nov 2026 comment on the same issue reports that the UI hard-codes `skipTimerWhenNoActionableWork: true` for every agent it creates. A CEO-style agent on build 2026-10-24 logged 50 skipped wakes and zero runs over 4.5 hours, "permanently silent by design, invisible from the runs list" (follow-up [#19905](https://github.com/paperclipai/paperclip/issues/19905)).
- **Manager chatter.** In [#6682](https://github.com/paperclipai/paperclip/issues/6682) (May 2026), users said tokens were spent on "the CEO talking to the CTO and back about some internal issue". A user on a Claude Max plan said quota was gone within hours. **Anecdote.**
- **No loop breaker.** [#390](https://github.com/paperclipai/paperclip/issues/390), open since March, asks for a breaker that trips on no progress, repeated failure or token-velocity spikes. Its argument is that a monthly hard stop arrives "after significant waste". A commenter who built a proxy version reported that hashing tool name plus arguments catches loops, while hashing prompt text misses them because "a stuck agent rewords the same failing request".
- **Quota exhaustion strands work.** [#15461](https://github.com/paperclipai/paperclip/issues/15461) (open) reports that an ACPX subscription-quota failure is classified as unrecognized. No quota monitor is armed, and three agents sat in `error` for 3 h 15 m on work that included SEV-1 security fixes. A second tenant reported 36 issues moved to `blocked` with no resume path during the 29–30 Nov 2026 provider outage.
- **Subscription sign-in expired after about 8 hours.** [#14182](https://github.com/paperclipai/paperclip/issues/14182) traced this to storing only the Anthropic access token, not the refresh token. It is closed; tests on the default branch were reported passing in November.
- **The task-only model limits autonomy.** [#3626](https://github.com/paperclipai/paperclip/issues/3626) (April) argues that heartbeats only process tasks. A "review your goals every night" habit needs a routine tied to a project, and task context is not shared memory. The README still lists "Memory / Knowledge" as in progress.
- **Security history.** The repository lists 12 published advisories: 5 critical, 4 high, 3 medium. Eleven were published in April 2026 and one in July ([advisories](https://github.com/paperclipai/paperclip/security/advisories)). They include:
  - unauthenticated RCE through an import authorization bypass;
  - cross-tenant agent-key IDOR;
  - drive-by RCE against local instances through DNS rebinding (July);
  - approval attribution spoofing through a client-supplied `decidedByUserId`;
  - a reporter's account ([GHSA-gqqj-85qm-8qhf](https://github.com/paperclipai/paperclip/security/advisories/GHSA-gqqj-85qm-8qhf)) of a Paperclip-managed `codex_local` runtime inheriting a Gmail connector linked in the ChatGPT apps UI and sending real email. The retraction emails sent after the person stepped in also went out.

  **Inference.** The approval and gateway layers sit on top of the runtime's own ambient credentials. They can be bypassed when an adapter brings access the org model does not know about.

### 2.7 How Paperclip describes its audience

Until 30 September 2026 the README said: "**Not a single-agent tool.** This is for teams. If you have one agent, you probably don't need Paperclip. If you have twenty — you definitely do." Commit `d1f3e7bb0` replaced that line with "**Not limited to one agent.** Start with one agent and grow into a team" ([README history](https://github.com/paperclipai/paperclip/commits/master/README.md)). Third-party reviews written before October still quote the older line. The current README targets people with "20 simultaneous Claude Code terminals" and people who want to manage "autonomous businesses from your phone".

---

## 3. Journey: steering live sessions with Claude Code

### 3.1 Remote Control, step by step

Source for this subsection unless noted: [Remote Control docs](https://code.claude.com/docs/en/remote-control).

**Before it works**
- **Plans and sign-in.** It needs Pro, Max, Ultra, Team or Enterprise and a claude.ai sign-in. "API keys are not supported."
- **Admin steps.** On Team and Enterprise, an Owner must turn on the Remote Control toggle. Enterprise custom roles need both the cloud-sessions permission and the Remote Control permission.
- **Configurations where it is unavailable:**
  - Bedrock, Google Cloud's Agent Platform or Microsoft Foundry;
  - `ANTHROPIC_BASE_URL` pointing anywhere other than `api.anthropic.com`, such as an LLM gateway;
  - organizations with Zero Data Retention or the HIPAA configuration.
- **Workspace trust.** Unattended starts fail in a directory the user has not trusted.

**Three ways to start**
- `claude remote-control` (alias `claude rc`) runs **server mode**. The terminal shows a URL and, on spacebar, a QR code. Main flags:
  - `--spawn same-dir|worktree|session` decides whether sessions share files, get their own git worktree, or are limited to one.
  - `--capacity` sets concurrent sessions (default 32).
  - `--permission-mode` sets the starting permission mode.
  - `-c/--continue` and `--session-id` resume earlier sessions.
- `claude --remote-control "Name"` starts an interactive session that can also be driven remotely.
- `/remote-control` (`/rc`) inside a running session carries the existing conversation over. The same command works in VS Code and the Desktop app.

**Connecting and what syncs**
- **Ways to connect.** Open the URL, scan the QR code into the Claude app, or pick the session in the claude.ai/code list. Online sessions show a computer icon with a green dot.
- **What the remote device sees and controls.** Subagents and dynamic workflows already running show on the device and can be stopped from it. The diff pane shows changes against the default branch. Model and effort picked on the phone apply to the session on the machine.
- **Commands that stay local.** `/plugin` and `/resume` work only in the terminal. `/mcp` from the phone returns a text summary. To re-authorize a connector, the user must run `claude mcp login "claude.ai Slack"` on the host, for example over SSH, then open the link on the phone.

**Approvals**
- **Push notifications.** With "Push when actions required" on, permission prompts and questions arrive on the phone.
- **What waits and what expires.** Forwarded permission prompts and `AskUserQuestion` dialogs wait indefinitely. Some other dialogs close after five minutes (`dialogExpiry`) and Claude Code continues with the no-action default.
- **Desk detection.** `CLAUDE_CLIENT_PRESENCE_FILE` can point at a marker file that a screen-lock listener toggles, so pushes stop while the person is at the desk.

**Data and network**
- Execution and the filesystem stay on the machine. The machine makes outbound HTTPS requests only and opens no inbound ports.
- The **session transcript is stored on Anthropic servers** while Remote Control is connected. That stored copy is what lets a session reconnect after a network drop.

**Documented limits**
- Outside server mode, each process supports one remote session.
- The local process must keep running. On a remote box, the docs recommend `tmux` or `screen`.
- Server mode gives up after "roughly 10 minutes" without network and exits.
- An interactive session retries HTTP 403 responses for up to three minutes, then disconnects.
- Presence heartbeats that fail for about 30 minutes end the session.

**Recovery by state**
- **"Another connection took over."** Run `/remote-control` only to take the session back.
- **"Session ended or archived elsewhere."** Running `/remote-control` reopens it.
- **Machine off or process stopped.** `claude --continue` or `--resume`, then `/remote-control`.

### 3.2 Where Remote Control breaks, in practice

- **Silent drops.** [#34255](https://github.com/anthropics/claude-code/issues/34255), opened 14 March 2026 and still open with 75 comments, reports that the connection drops and never recovers by itself. A 13 Nov 2026 comment on v2.1.312 describes an always-on Mac mini with three servers in `bypassPermissions` mode. A one-to-two-hour internet outage made every server exit. A 16 Nov report on 2.1.322 shows a process still alive, with an ESTABLISHED TCP socket, after a switch to a phone hotspot, while new phone sessions never reached it. `launchctl kickstart -k` fixed it. **Anecdotes**, but consistent with the documented 10-minute give-up.
- **Auto-update ends sessions.** [#95364](https://github.com/anthropics/claude-code/issues/95364) (Sept 2026, open) shows the Desktop app's `[stealth-update]` relaunch running after an idle window. That window is exactly when only Remote Control is in use, and the relaunch stops every session. A 10 Dec 2026 Windows log adds that it also kills processes the session started. In the same thread, a user reports asking a fresh Remote Control session on the phone to find and reconnect the stopped ones. **Anecdote.**
- **Project threads fail to register.** [#100377](https://github.com/anthropics/claude-code/issues/100377) reports Projects threads sent to a user's own Mac failing with `CCR v2 worker registration failed ... 400`. Self-started sessions on the same machine worked. Reporters tied it to retained Remote Control consents piling up (233, later about 260). "Ending all Remote Control consents fixed it" in November, and the failure came back on 8 Dec 2026.
- **Headless runs may use more quota.** [#97074](https://github.com/anthropics/claude-code/issues/97074) (open) reports headless `claude -p` using about 1.8 times more of the 5-hour window per token than interactive use. This matters to orchestrators that drive Claude Code headlessly. **Unverified by Anthropic in the thread.**

### 3.3 Claude Code's own team features

Claude Code now offers five ways to run work in parallel ([run agents in parallel](https://code.claude.com/docs/en/agents)):

| Approach | Status | Who coordinates |
| :--- | :--- | :--- |
| Subagents | GA | Claude, inside one conversation |
| Agent view (`claude agents`) | Research preview | The user dispatches and monitors |
| Agent teams | Experimental, off by default | A lead session supervises teammates |
| Dynamic workflows | Available | A script holds the plan |
| Projects | Public beta | Claude runs parallel cloud threads; can use Remote Control for local threads |

Agent teams are the closest native match to an org chart. Their documented limits show what that layer costs ([agent teams](https://code.claude.com/docs/en/agent-teams)):

- **Token cost.** Teams "use significantly more tokens than a single session". The docs recommend a single session or subagents for sequential work or work on the same files.
- **Plan approval can be automatic.** A teammate spawned while the lead is in plan mode sends a plan-approval request. If its permission mode is unchanged, "Claude Code approves the plan as soon as the request arrives, without the lead reviewing it." Only a teammate the user puts into plan mode with Shift+Tab gets reviewed by the lead. Even then, the user is not asked; the lead decides.
- **Session limits:**
  - one team per session, with no nested teams;
  - the lead cannot be transferred;
  - `/resume` does not restore in-process teammates;
  - task status "can lag", which blocks dependent tasks;
  - teammates are not isolated in worktrees, so file ownership must be split by hand.

**Inference.** Anthropic's own product separates "who coordinates" from "who approves". The team lead coordinates, and in the default path it also approves plans. The human's approval surface stays the per-tool permission prompt. An org-model tool that adds a board approval step is adding a different kind of gate, not duplicating one that exists here.

---

## 4. Journey: Orca, a workbench that can also coordinate

### 4.1 Hosts

Orca has four run modes ([ways to run](https://orca.dev/docs/ways-to-run)):

| Mode | Where work runs | On disconnect | Clients |
| :--- | :--- | :--- | :--- |
| Local desktop | The machine with the UI | Stops when the app closes | One |
| SSH target | A remote host. Orca installs its own managed server there on first connect | Agents keep running; the laptop reattaches | One laptop |
| Remote Orca Server | A machine running the Orca app ("Share this computer") or `orca serve` | Full session state stays on the server | Laptop, web, phone, automation |
| Cloud VM | A disposable environment defined by an `orca.yaml` recipe, on the user's own Vercel Sandbox, Fly, Modal, SSH or Docker | Suspend and resume from the sidebar | Through server or SSH |

Orca "does **not** sell managed VPS hosting" (same source). The suggested route to a phone is Tailscale on both machines.

### 4.2 Coordinator and workers

Orca's orchestration CLI is experimental and switched on under Settings → Experimental. The docs note that the orchestration panel is "temporarily unavailable" ([orchestration](https://orca.dev/docs/cli/orchestration)). Its model:

- **Run:** a namespace and coordinator inbox. It never schedules work by itself.
- **Task:** a spec with dependencies and status (`pending`, `ready`, `dispatched`, `completed`, `failed`, `blocked`).
- **Dispatch:** one attempt at a task in one terminal.
- **Messages:** `worker_done`, `escalation`, `question`, `heartbeat` and others.
- **Decision gates:** questions owned by the coordinator that block a task.

Workers start with commands like `orca orchestration worker-start --task <id> --worktree new-child --agent codex`. They can run on another paired machine (`--on windows`) and can start their own helpers up to a nesting depth of 4. After starting workers, the coordinator ends its turn, and "Orca wakes the coordinator when a worker reports, asks, or stops". Orca's wakes are driven by events, not by a timer.

**Approvals.** When a worker stops at a permission prompt, the escalation names it, and "Only a person can allow it". The coordinator can *deny* with a reason so the worker tries another path. It can *approve* only if the user turns on **Let coordinators approve worker permission prompts**. Even then, the user still sees Allow and Deny, and the first answer wins.

### 4.3 Bots and their default permission

Orca Bots answer requests from Slack, GitHub or Linear and run on the user's own Claude Code or Codex sign-in ([bot security](https://orca.dev/docs/bots/security)):

- **How requests arrive.** They pass through Orca Cloud. The user's computer connects outward, and requests are held "for up to a day" if it is asleep.
- **Default permission.** "Orca's default chat permission is **Full access**, so a new bot starts there too unless you change it." The docs advise **Ask for approval** for bots other people can reach. Some agents have no approval modes, so their bots always run with full access. "When the bot asks for approval, whoever asked it can approve."
- **Enforced in code versus told in the prompt.** The docs separate the two:
  - *Enforced:* the **Who can ask** list, checked in Orca Cloud; read-only "looking around" runs; nightly memory tidy-up with no tools; nothing created until the user presses **Create bot**.
  - *Prompt rules only:* "draft mail rather than send it", "approve or merge a PR only when you ask".
- **People added to Who can ask use the owner's access.** They "can control the bot remotely: start, steer, approve and stop its work".

### 4.4 Mobile and its failure modes

- **Pairing.** The mobile app pairs by code, through Orca Relay (sign-in required) or over the LAN. A paired phone can read files, type into terminals and control agents on the host and on remote runtimes reachable through it. "Pairing is not an enterprise read-only or per-repository sandbox." Revoking a phone must be done on each host ([mobile](https://orca.dev/docs/mobile)).
- **Locked terminal input.** [#4500](https://github.com/stablyai/orca/issues/4500) (June 2026, fixed the same day): if a phone was the active terminal "driver" and dropped without a clean close, the PTY kept that dead client as driver. Keystrokes from other clients were dropped without any sign for 15–30 seconds, or for good behind a reverse proxy.
- **iOS background drops.** [#13354](https://github.com/stablyai/orca/issues/13354) (August, closed 11 Dec 2026): over Tailscale, the iOS app disconnected when backgrounded and was slow to reconnect.

---

## 5. The other control planes, briefly

- **T3 Code** ([remote access](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md)):
  - *Linking.* **T3 Connect** links hosts without port forwarding. Free accounts link up to 3 host machines; linking a paid T3 Chat account raises that to 10 or 100. **Require approval for new devices** adds a 10-minute code.
  - *Load balancing.* The client learns which machines are "often offline" (online less than 22 hours on most days) and avoids them for new threads.
  - *Linked environments.* These are one-way, expire after 30 days of inactivity, and cap delegated agents at the link's access level.
  - *Moving a thread.* An idle thread can move to another machine with unpushed commits and uncommitted edits. The agent can only *propose* a move through a card the user confirms.
  - *Requirement.* "The host must stay awake and running."
- **Multica** describes itself as a "team workspace" and says it is "probably not what you need" for "one developer running a few agents side by side" ([README](https://github.com/multica-ai/multica)):
  - *Runtime.* A daemon runs on each machine.
  - *Work types.* Squads have a leader that routes work; autopilots run on cron; review gates put work "in review, not in main".
  - *License.* Internal use is allowed. Running it as a service for anyone outside one's own organization needs a commercial license, even when free ([LICENSE](https://github.com/multica-ai/multica/blob/main/LICENSE)).
  - *v0.15.0* added worktree garbage collection and disk quotas, a Multica MCP gateway with scoped tokens, and a fix that stops agents auto-answering ACP `AskUserQuestion` permission requests ([release](https://github.com/multica-ai/multica/releases/tag/v0.15.0)).
- **Hermes Agent** puts approval inside the worker rather than in a board ([security](https://github.com/NousResearch/hermes-agent/blob/main/apps/docs/content/en/user-guide/security.md)):
  - `approvals.mode: smart | manual | off`, with a 300-second timeout.
  - Separate `cron_mode`, `single_query_mode` and `unattended_mode` settings default to `deny`. A scheduled or webhook run that hits a dangerous command is blocked, not left waiting for a human who is not there.
  - Its SQLite-backed **Kanban** board lets several named agents hand work to each other. Workers get a checkpoint notice near 90% of their iteration budget, and "a commit or diff alone never automatically completes a task" ([kanban](https://github.com/NousResearch/hermes-agent/blob/main/apps/docs/content/en/user-guide/features/kanban.md)).
- **Conductor** remains a closed macOS app (Apple Silicon) built on worktrees:
  - Cloud workspaces run in managed sandboxes built with Vercel and need a Pro, Teams or Enterprise plan. There is no compute fee "right now", but "usage-based pricing for cloud compute" is planned.
  - The mobile app is "coming soon". Under Cloud, Conductor has "additional technical access" to code, logs and chat history ([Conductor docs](https://www.conductor.build/llms-full.txt)).

---

## 6. Approval semantics side by side

| | What is gated | Who can approve | When nobody answers | Unattended runs |
| :--- | :--- | :--- | :--- | :--- |
| **Paperclip** | Hires, the CEO's first strategy, issue review/approval stages, gateway tool calls set to *Ask first*, budget incidents | Board users; agents can be review participants | Approval stays pending; durable tool approvals survive restarts and 25 hours | Heartbeats and routines run within budgets; gateway calls set to *Allowed* run without asking |
| **Claude Code Remote Control** | Per-tool permission prompts, `AskUserQuestion` | The user from any connected device | Prompts wait forever; some dialogs default to "no action" after 5 min | Depends on `--permission-mode`; operators in the cited issues run `bypassPermissions` |
| **Claude Code agent teams** | Teammate plans (only if the teammate was put in plan mode) | The lead, automatically by default | — | Bound to the lead's process |
| **Orca orchestration** | Worker permission prompts | The person; the coordinator only if opted in, and the first answer wins | Worker waits; coordinator may deny so work continues | Automations and bots; bots default to Full access |
| **Hermes** | Dangerous shell commands (pattern list) | The user in CLI or chat; DM pairing for chat users | Times out after 300 s | `deny` by default in cron, `-q` and webhook contexts |
| **Multica** | Review gates on issue results | Team members | Inbox ping | Autopilots run on schedule |

**Inference.** The two models gate different objects. Org tools gate **outcomes and resources**: a hire, a plan, a finished ticket, spend, an outbound call. Session tools gate **actions**: one shell command or one file edit. A solo operator who wants to step away needs some version of both. Each product line fills the gap differently: Paperclip relies on the underlying harness's permission mode, and Remote Control relies on the person staying reachable by phone.

---

## 7. Solo overhead compared with supervising roles

### 7.1 Where the human's time and the tokens go

| Overhead | Organization model (Paperclip-style) | Direct control (Remote Control / Orca / T3-style) |
| :--- | :--- | :--- |
| **Setup** | Server, database, auth mode, network bind, adapters, CLI sign-ins on the host, company, goals, org tree, budgets, prompt templates for each role | Install the client and pair a phone; SSH, Tailscale or relay for remote hosts |
| **Each unit of work** | Write the ticket (or let the CEO write it), approve the strategy, approve hires, review through stages, resolve budget incidents | Prompt the session, answer permission prompts, review the diff |
| **Idle cost** | Timer wakes can cost a full context prefix each time (measured ~190k-token prefix, 48 wakes/day in #3401) unless skipped | Close to none: sessions wait for input. Hosts must stay awake |
| **Coordination tokens** | Manager-to-report messages and delegation; "CEO talking to the CTO" (#6682) | Only when the user starts subagents, teams or coordinators |
| **Recovery** | Stranded runs, quota-classification gaps, orphaned-run sweeps on a five-minute grace period | Reconnect the session; restart a server process that died; reattach to the host |
| **Security surface** | A multi-tenant web server with an agent API, import/export, plugins and secrets; 12 advisories in 2026 | A paired device with terminal-level control of the host; a relay service; the host's own credentials |
| **What survives the human walking away** | Scheduled routines, queued work, budget hard stops | Running sessions while the host is awake and the process alive; Orca/T3 servers on always-on boxes |

### 7.2 What practitioners report

Leads from X were checked against the products. The posts are anecdotes.

- **Praise for the board as a decision filter.** A solo founder used a Paperclip org (CMO, SEO, social, launch) only to *propose* work and approved or killed each proposal ([post, 30 Mar 2026](https://x.com/mankaff_/status/2038751260325851505)). In that use, the org layer is an idea generator with a queue, not an autonomous company.
- **Fit depends on how the role works.** One operator set up Paperclip with Hermes for five friends. It suited a founder but not a designer or an event producer "who are not Kanban-native", and three of the five used the agent only as chat ([post, 15 Apr 2026](https://x.com/sdrth/status/2044310658469245408)).
- **Overkill for solo developers, useful for overnight work.** An evaluator called the org chart, budgets and approvals more than most solo developers need compared with Claude Code plus worktrees, and useful when agents run while the person sleeps ([post, 7 Dec 2026](https://x.com/enesakar/status/2130085312990957831)). This matches Multica's own statement that it is not built for one developer, and Paperclip's pre-October README.
- **Gating at the edge rather than through an org.** A reported solo Hermes setup on a VPS (about $120 a month) blocks email sending, keeps the final Git merge with the human, and asks for VNC when logins or captchas appear ([post, 1 Dec 2026](https://x.com/witcheer/status/2127726907651461221)). That is direct control plus hard limits on actions, with no org chart.
- **Dissent on always-on personal agents.** An agency operator found the March 2026 rush to run OpenClaw on a Mac mini less safe and more expensive than a background loop built on Claude `-p` ([post, 9 Dec 2026](https://x.com/ethanplusai/status/2130517153719713922)). **Vendor interest:** the author later sold that loop as a product.
- **Direct control needs a host that stays up.** One user set up an Orca SSH remote smoothly. Their open question was driving it from the phone without the laptop, starting with Tailscale ([post, 26 Nov 2026](https://x.com/DmytroBavykin/status/2125881604409090499)). The Remote Control issues in §3.2 show what happens when that host or its network fails.

Independent long-form reviews of Paperclip from April to July 2026 mostly restate the documentation and describe "zero-human" as aspirational (for example [Ganglani, updated 20 Jul 2026](https://www.kunalganglani.com/blog/paperclip-ai-review-zero-human-company)). They contain little measured operating data. The most quantitative public evidence found is the GitHub issue telemetry cited above.

### 7.3 Where each model costs less (Inference)

- **The org model is cheaper when** work arrives on a schedule or from outside (routines, webhooks), when several providers or harnesses must share one queue, when spending is API-billed so budgets measure something real, and when nobody will be watching for hours. Its fixed costs (setup, idle wakes, manager messages, operating a server) are spread across many unattended runs.
- **Direct control is cheaper when** one person is the only source of tasks, the work is interactive, and the main need is to keep answering prompts and reviewing diffs away from the desk. Here, roles add a second layer of messages between people and agents ("CEO" to "CTO") whose only reader is the same person.
- **The boundary is moving.** The direct-control tools are adding coordination: Orca's event-driven coordinator, Claude Code agent teams and Projects, T3's delegation across linked hosts, Hermes Kanban. Paperclip is adding direct conversation (experimental Agent Chat; Slack, Telegram and email connectors) and has dropped its "not for one agent" line. OpenClaw has dropped its heartbeat in favor of explicit scheduled jobs. **Inference:** the two models are converging on event-driven wakes, explicit schedules and per-action approvals, and moving away from timer-polled agents with titles.

---

## 8. Data ownership and handoffs

| | System of record for work | Transcript location | Credentials | Moving work between hosts |
| :--- | :--- | :--- | :--- | :--- |
| **Paperclip** | Its Postgres (issues, comments, documents, run history, cost events) | Adapter session state on the host; run logs in Paperclip | Company secrets encrypted; per-person secret values; managed GitHub operations can use the directing person's identity | Export/import "company packages". Secret values are omitted, but "plain environment values and local paths can remain"; full recovery needs backups ([README](https://github.com/paperclipai/paperclip#the-systems)) |
| **Claude Code Remote Control** | Local files and git | Local, plus a copy on Anthropic servers while connected | The user's claude.ai sign-in; Trusted Devices optional for orgs | `/teleport` from cloud to terminal; forking from the browser; no host-to-host move |
| **Orca** | Local or server worktrees; Orca storage for chats; bot memory as plain files | On the runtime host; Orca Cloud keeps some bot thread context for a while | OS keychain, or a `0600` file if no keychain | Workers can be placed on paired hosts; Cloud VMs are suspended and resumed |
| **T3 Code** | Host worktrees and threads | On the host; linked hosts read threads read-only until paired | Scoped pairing tokens (`filesystem:read`, `terminal:operate`, …) | "Continue on another machine" carries unpushed commits and uncommitted edits; LFS and subagent branches have stated limits |

---

## 9. Unknowns

- **Real-world Paperclip spend for a typical solo org** on API billing, rather than subscriptions. Public numbers are either vendor estimates repeated by reviewers or single-tenant measurements from GitHub issues.
- **Paperclip Cloud.** Pricing, hosting region, and whether it changes the trust modes. It is still a waitlist.
- **Reconnect reliability of Remote Control after November 2026.** Issue #34255 is open with reports through mid-November. No fix is announced in it.
- **How many Orca users turn on orchestration**, given that it is experimental and its panel is temporarily unavailable.
- **Multica and Conductor on phones.** No verified operator account of a Multica or Conductor session dropping on a phone or moving between hosts turned up in this window. Conductor's mobile app is unreleased.
- **Whether coordinator-approved permissions get used.** Orca's opt-in setting and Claude Code's automatic plan approval change who answers a prompt. No public incident data shows how often the delegated answer differs from what the person would have chosen.
