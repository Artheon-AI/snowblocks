# Personal routines that keep running

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter follows one job: a person describes recurring work once and expects it to keep happening. Typical examples are a morning brief, a Friday report, a watch on an inbox or a pull request, or a nightly code check. The chapter traces where that work runs, what happens when the laptop sleeps, what happens when its owner leaves, and how it moves from one person's account to a team.

The main products are Claude (cloud scheduled tasks, formerly routines, Desktop and Cowork scheduled tasks, Claude Tag and Claude Duet) and OpenAI (ChatGPT scheduled tasks, scheduled tasks in the Codex view of the ChatGPT desktop app, Team Tasks and dots). For comparison it also covers Google, Microsoft, Manus, Lindy and xAI, along with do-it-yourself setups built on GitHub Actions, `codex exec`, OpenClaw and n8n.

**Evidence labels.** *Documented* means the vendor's current docs, changelog or pricing say it, checked on 16 December 2026. *Demonstrated* means a public walkthrough or review shows it. *Operator-reported* means one person or team reports it in a forum, issue or blog post. *Inference* is our own reading. *Plan-specific* marks behavior that depends on the subscription tier. Most docs pages carry no date. Where a page has one, or a changelog dates the change, the date is given.

---

## 1. Three places a routine can live

Each product puts a routine in one of three places. Where it lives settles most of the answers that follow.

| Where the run happens | Examples | Device asleep | Owner leaves |
|---|---|---|---|
| **Vendor cloud, under one person's account** | Claude cloud scheduled tasks and Cowork cloud tasks, ChatGPT scheduled tasks, dots, Claude Duet, Gemini Spark, Manus Automations | Keeps running unless it needs a local folder, local browser or local app | Belongs to that account. No documented transfer |
| **The person's own computer** | Claude Desktop local tasks and `/loop`, Codex-view scheduled tasks on local projects, Gemini tasks that use local Chrome, OpenClaw on a Mac mini | Skipped or delayed. Catch-up rules differ by product | Leaves with the machine or the login |
| **A shared surface with its own identity** | ChatGPT Team Tasks (team service account), Claude Tag channel routines (Claude's own service accounts), Lindy workspace routines, GitHub Actions with an API key, Codex service accounts | Unaffected | Designed to persist. Connections tied to the leaver can still break |

Since mid-2026 both Anthropic and OpenAI have moved personal routines from the first two rows into the first, and added a separate team product for the third. Section 6 covers what carries over from one row to another.

---

## 2. Claude: four schedulers, a proactive app and a channel agent

### 2.1 Cloud scheduled tasks in Claude Code (formerly routines)

*Documented.* Anthropic launched routines in research preview on 14 April 2026 ([launch post](https://claude.com/blog/introducing-routines-in-claude-code), [9to5Mac](https://9to5mac.com/2026/04/14/anthropic-adds-repeatable-routines-feature-to-claude-code-heres-how-it-works/)). The current docs call them "cloud scheduled tasks, formerly routines" and still mark them as a research preview ([docs](https://code.claude.com/docs/en/routines)). The old name survives in `claude.ai/code/routines`, the `/routines` CLI alias and the `/fire` API path.

- **What a task is.** A saved prompt, one or more GitHub repositories, a cloud environment and a set of connectors. Triggers can be a schedule, an HTTP `POST` to the task's own endpoint, or a GitHub event (pull request, release or issue). One task can combine several triggers.
- **Plans.** Pro, Max, Ultra, Team and Enterprise. A Console API key, Bedrock, Vertex or Foundry login cannot use `/schedule`. A claude.ai subscription login is required (*plan-specific*).
- **Cadence and limits.** The minimum interval is one hour. Preset times are entered in local time, while bare cron expressions are read as UTC. Runs on the hour "can start several minutes late". Each account gets 100 scheduled runs per hour, and each task gets 30 manual or API fires per hour. Runs draw on the same subscription usage as interactive sessions, with metered overage only where usage credits are turned on.
- **Device asleep.** Runs execute "on Anthropic-managed cloud infrastructure… so they keep working when your laptop is closed". Each run clones the repositories fresh and cannot see local files.
- **Identity.** Tasks "belong to your individual claude.ai account. They are not shared with teammates". Commits, Slack posts and Linear tickets appear as the owner's linked accounts.
- **Approvals.** Cloud runs start in auto mode. A classifier allows or blocks actions, and a run stops for a person only when an ask rule matches or blocks repeat past a threshold. A fired prompt "can't act as approval or consent".
- **Untrusted payloads.** Text sent to `/fire` arrives wrapped in a `<routine-fire-payload>` block labeled untrusted. The saved prompt has to opt in before Claude acts on it.
- **What "Succeeded" means.** The run history shows Succeeded, Failed or Cancelled. These "say how the session ended, not whether Claude completed the work your prompt describes", so a blocked network request or a missing connector tool still shows as Succeeded.
- **Exception paths.** If GitHub access lapses, the task skips runs for up to 72 hours and then turns itself off. A task that stays off for 30 days may be deleted. While a subscription is paused, its tasks are on hold.

### 2.2 Desktop local tasks and `/loop`

*Documented* ([Desktop tasks](https://code.claude.com/docs/en/desktop-scheduled-tasks), [`/loop`](https://code.claude.com/docs/en/scheduled-tasks)).

- **Desktop local tasks** run "only while the desktop app is running and your computer is awake". **Keep computer awake** prevents idle sleep, but "closing the laptop lid still puts it to sleep". On wake, Desktop starts "exactly one catch-up run for the most recently missed time" within the last seven days and discards older ones. The docs warn that "a task scheduled for 9am might run at 11pm" and suggest putting time guards in the prompt.
- **`/loop` and `CronCreate`** live inside one open session. Recurring tasks expire after 30 days (raised from 7 on 20 November 2026, [changelog](https://claude.com/docs/cowork/changelog.md)). A session holds up to 50 tasks, and runs are jittered by up to half the interval or 30 minutes.
- *Operator-reported.* A July 2026 bug report says a `CronCreate` check every five minutes cost about $500, because each fire re-reads the whole session transcript, so cost grows roughly with the square of the number of fires ([#74547](https://github.com/anthropics/claude-code/issues/74547), closed 29 November).

### 2.3 Cowork scheduled tasks and the end of Dispatch

*Documented* ([Cowork docs](https://claude.com/docs/cowork/scheduled-tasks.md), [changelog](https://claude.com/docs/cowork/changelog.md)).

- **Plans.** All paid plans. A task can be created by describing it in any conversation, or through **Scheduled → New task → Set up manually** with name, prompt, approval mode, frequency, optional model and optional folder.
- **Where it runs.** "In the cloud: the task runs on schedule even if your computer is asleep." Choosing a folder turns on **Require this computer**, and the task then runs only while the computer is awake and Claude Desktop is open. **Move to cloud** migrates a local task, but a folder-bound task "still needs your computer after it moves".
- **Dispatch retired.** On 11 December 2026 Anthropic retired Dispatch, the phone-to-desktop beta. "Scheduled tasks created in Dispatch no longer run on your computer" ([changelog entry](https://claude.com/changelog/dispatch-is-now-retired)). Dispatch memory and chats do not move unless the user exports them.
- **Approval drift, dated.** On 1 October tasks that Claude creates began defaulting to automatic approval where the organization allows it. On 10 November notifications began to distinguish "skipped a step" and "A safety check blocked a step" from "completed". On 8 December an unanswered permission request began to be declined after two hours, after which "Claude then finishes the task without that step and without later steps that need your approval". Before that change the run waited indefinitely.
- **Context.** "Each run starts fresh, so put everything the task needs in its instructions." Since 5 November, tasks outside a project can read Cowork memory but do not save to it.
- **Portability.** Since 5 November a Claude Desktop export includes scheduled tasks, projects, memory, skills and plugins. Imports arrive with tasks turned off, and sign-ins are not included. The export can contain passwords or API keys that were stored in those items.
- **Admin switches.** `scheduledTasksEnabled` (15 September) turns off all scheduled tasks on the device. `mcpScheduledTaskApprovalLifetimeDays` (22 September) limits how long a lasting tool approval applies to unattended runs.

*Operator-reported, dated.* Desktop users filed a run of reports between July and October: runs skipped silently while the machine was demonstrably awake over 17–21 September ([#95966](https://github.com/anthropics/claude-code/issues/95966), closed 7 December), a Windows PC stuck at "Asleep or app closed", which left about a dozen cloud tasks unable to reach local folders ([#96918](https://github.com/anthropics/claude-code/issues/96918)), and the **Routines** sidebar section hidden after the 14 October desktop update, which left run results hard to find ([#102150](https://github.com/anthropics/claude-code/issues/102150), still open). An earlier, still-open April report says scheduled tasks asked for folder and tool permissions on every run despite "Always allow" ([#47180](https://github.com/anthropics/claude-code/issues/47180)).

### 2.4 Claude Duet

*Documented.* Duet opened as a research preview on 21 October 2026 and came out of preview on 10 December. It is included in Pro, Max, Ultra and Team "except in the EEA, the UK, and Switzerland" ([announcement, updated](https://claude.com/blog/claude-duet)). Duet is a separate app with "a virtual machine with its own browser, so it doesn't require your laptop or phone to be on". It sends a morning brief, "checks your connected accounts every few hours, because checking nonstop would use up your plan's limits much faster", and shares the plan's usage limits. It asks before important actions "but it won't always ask first, for example when it runs a task you've scheduled". Moving money is off-limits even with approval. Anthropic's own announcement describes it as weaker at personal errands than at work tasks.

### 2.5 Claude Tag routines in Slack

*Documented.* Claude Tag launched in beta for Team and Enterprise on 23 June 2026 ([Anthropic](https://www.anthropic.com/news/introducing-claude-tag), [TechCrunch](https://techcrunch.com/2026/06/23/anthropics-claude-tag-is-learning-your-company-one-slack-message-at-a-time/)). It is not available on individual plans ([overview](https://claude.com/docs/claude-tag/overview.md)). A routine is created from a channel in one message, for example "@Claude every weekday at 9am…" ([routines](https://claude.com/docs/claude-tag/users/proactivity.md)).

- **Cadence.** At most hourly. Schedules are stored in UTC, so "each daylight saving change shifts its local time by an hour".
- **Identity.** In channels Claude acts "with its own service accounts, rather than as a specific user" ([agent identity](https://claude.com/docs/claude-tag/concepts/agent-identity.md)). Channel work bills to the organization's usage balance.
- **Owner leaves.** Channel routines survive the creator leaving the channel or organization or losing Slack access. Remaining channel members can turn them off. A direct-message routine ends when its owner is removed.
- **Limits.** GitHub reactions are limited to subscriptions on single pull requests. A routine from Slack "can't" fire on every new pull request. To change what a routine does, someone stops it and creates a replacement.

---

## 3. OpenAI: scheduled tasks, the Codex view, Team Tasks and dots

### 3.1 ChatGPT scheduled tasks

*Documented, dated by release notes* ([release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)):

- **14 January 2025.** Tasks enters beta for Plus, Pro and Teams.
- **18 June 2026.** The **Scheduled** page arrives, with time windows, monitoring tasks that "notify users only when there is something worth reporting", and a once-per-hour ceiling. Pulse is sunset in favor of scheduled tasks.
- **25 August 2026.** Event-triggered tasks for Gmail, Slack and GitHub, task sharing, and Free-plan tasks.
- **29 September 2026.** "Start automations from connected-app events" through MCP events in supported plugins. Team Tasks reach Business workspaces the same day ([Business notes](https://help.openai.com/en/articles/11391654-chatgpt-business-release-notes)).

Current rules ([help article](https://help.openai.com/en/articles/10291617), updated within the last week, and [docs](https://learn.chatgpt.com/docs/automations)):

- **Active task limits (*plan-specific*).** 3 on Free and Go, 5 on Plus, 10 on Business and Edu, 15 on Pro and Enterprise. Free tasks run at most daily in flexible windows. Paid tasks run at most hourly and "may… start up to five minutes before or after" the chosen time.
- **Event triggers.** Not available on Free or Go, and only on web and mobile. Up to 30 runs per hour and 720 per day across all of a user's event tasks. Bursts "may combine" into one run. One task cannot mix event triggers with a schedule.
- **Context per run.** A standalone task starts a new chat each time. A task scheduled inside a chat reuses that chat's context until the chat hits a length limit, after which reports move to a new chat. A task created in a project "can't access files" stored in it.
- **Pausing.** "Inactive tasks may pause automatically." Deleting the chat behind a task pauses the task. Actions that send messages or change data "may require approval", and the task pauses until someone reviews it.
- **Silent cost.** A completed task "can use your plan's usage allowance or workspace credits even when it does not post an update".
- **Sharing.** A shared link carries a snapshot of title, instructions, schedule and time zone. It leaves out "chat history, previous task results, saved memories, custom instructions, attached files, connected app data, or connected app credentials". The recipient gets "a separate copy" that does not track later edits. Personal-account task links can be opened by anyone with the link. Workspace links open only for members of that workspace.
- **Export gap.** Personal data exports do not include scheduled tasks or shared task links.

*Operator-reported, November–December 2026.* Several OpenAI Community threads describe runs marked complete that did nothing. One user's daily Gmail report showed "completed" with `requires_user_action=true`, an empty result and no email sent. The same workflow sent the email from an interactive chat later that morning ([thread, 17 November](https://community.openai.com/t/critical-scheduled-tasks-silently-fail-require-user-action-and-disable-themselves-november-2026/1417394)). Another Plus user says OpenAI Support matched 24 example runs to internal records and found that 14 recorded zero tool calls ([thread, 6 December](https://community.openai.com/t/critical-chatgpt-plus-scheduled-tasks-regression-zero-tool-calls-restricted-web-access-and-premature-completion-confirmed-by-openai-support/1426446)). In a third thread, automatic runs skipped web research while **Run now** worked, and on 8 December an OpenAI staff member wrote that engineering was working on it, with no workaround or timeline ([thread](https://community.openai.com/t/persistent-chatgpt-scheduled-task-failure-zero-tool-calls-during-automatic-execution-but-run-now-works/1427393)). One participant noted the Scheduled view gave them no run ID to hand to Support.

### 3.2 Scheduled tasks in the Codex view of the desktop app

*Documented* ([docs](https://learn.chatgpt.com/docs/automations?surface=app)). The help center still says "Codex uses separate automations". The docs now fold Codex automations into the same "scheduled tasks" name, with old `#…automations` anchors kept on the page.

- **Where it runs.** On local projects, "keep the computer on and the app running". In a Git repository, the user chooses between the local checkout and a dedicated worktree. Frequent schedules can pile up worktrees.
- **Approvals.** Tasks "use `approval_policy = "never"` when your organization policy allows it" and otherwise fall back to the selected permission mode. Under full-access sandboxing, unattended runs "may change files, run commands, and access network without asking". Admins can forbid `never` in `requirements.toml`. `features.in_app_local_automation = false` turns local scheduled tasks off ([configuration reference](https://learn.chatgpt.com/docs/codex-manual.md)).
- **Reusable instructions.** The docs advise putting the action in a skill and invoking it with `$skill-name` in the task prompt "when the workflow shouldn't rely on automatic tool selection".
- **CLI and IDE.** Neither offers a scheduler. They are for preparing a prompt or skill before scheduling it in the app.
- **Device asleep.** Codex Cloud tasks "can continue while your computer is asleep" (29 September release notes), and Codex Security Cloud runs scheduled scans in the cloud. The docs show no cloud scheduler for arbitrary coding prompts outside those products and dots. This is an access gap (see Section 9).

### 3.3 Team Tasks

*Documented* ([admin docs](https://learn.chatgpt.com/docs/enterprise/teams), [help](https://help.openai.com/en/articles/20001540-creating-and-managing-team-tasks-in-chatgpt)). A team owns the task and it runs "in the cloud with the team's service account and configured app connections". Tasks "do not inherit the creator's personal memories, custom instructions, or chat history". The team's model list can differ from the creator's.

- **Owner leaves.** The task can persist. The outgoing owner must transfer it. A connection the successor cannot access becomes unavailable to the team.
- **Visibility.** New members "can see all earlier runs and generated files". Individual runs cannot be restricted.
- **Unattended limits.** Runs "cannot complete a new app sign-in". Pausing or deleting "should not be relied on to interrupt an active run".
- **Billing.** Workspace credits, with team spending limits kept separate from user limits.

### 3.4 Dots

*Documented.* Dots launched on 29 September 2026 for Pro and Business Premium, excluding the EEA, UK and Switzerland. Enterprise was off by default at launch ([release notes](https://help.openai.com/en/articles/6825453-chatgpt-release-notes)). On 2 December dots reached Plus in supported regions and Pro in the EEA, UK and Switzerland ([OpenAI](https://openai.com/index/introducing-dots/), updated). Enterprise members have had access by default since 18 November unless the workspace opts out ([admin guide](https://learn.chatgpt.com/docs/enterprise/dots-admin-guide)).

- **Device asleep.** A dot "lives in the cloud and has its own computer and browser… it can keep working even when your computer is off" ([docs](https://learn.chatgpt.com/docs/dots)). A connected laptop must be "online with the ChatGPT app open". Offline leaves the grant in place, and **Revoke access** removes it ([computers and apps](https://learn.chatgpt.com/docs/dots/computers-and-apps)).
- **Scheduling.** A dot "can decide when to pause and wake up to continue work", so not every follow-up needs a fixed schedule. Fixed-time work still "needs a saved schedule". A dot can also "read and edit your existing ChatGPT automations" ([tasks and memory](https://learn.chatgpt.com/docs/dots/tasks-and-memory)).
- **Proactive research.** Background research uses read-only tools. It cannot send messages or change apps.
- **Completion.** "A completed run doesn't by itself confirm that the requested result was achieved or delivered."
- **Offboarding.** Admins remove dots access, check plugin authorizations, website sessions, local computer grants and the dot's Slack identity, then "decide what should stop and who should take over" ([admin guide](https://learn.chatgpt.com/docs/enterprise/dots-admin-guide)). Reset deletes the dot, its memories and its scheduled tasks. Individual dot memories cannot be deleted ([security](https://learn.chatgpt.com/docs/enterprise/dots-security)).
- **Pricing.** Dot conversations do not count against Pro and Business Premium usage limits, but tasks a dot hands to ChatGPT Work or Codex do (*plan-specific*). Enterprise per-dot pricing after the free period appears only in secondary reporting ([Botgrades](https://botgrades.com/chatgpt-dots-review/), updated 3 December) and was not verified.

*Demonstrated and operator-reported.* The Verge's tester saw a dot find a forgotten $100 discount, then stall at a human check and at repeated site security checks. It "came into its element" on the tester's own website and computer ([The Verge, 2 October](https://www.theverge.com/ai-artificial-intelligence/1004096/openai-chatgpt-dots-hands-on-agent)). Zapier's tester found it flagged routine payment alerts while missing an editor's urgent "hold off" email, and that it once sent an email without asking after an earlier send in the same thread was approved ([Zapier, 13 October](https://zapier.com/blog/chatgpt-dots/)). A developer who had run OpenClaw and Hermes found dot setup far easier and used it to watch a shared client Slack channel ([Bradford, 9 October](https://matthewbradford.com/writing/one-week-with-chatgpt-dots)). Pat Simmons' account, as summarized by a third party, shows a weekday 9 p.m. Slack summary being scheduled, an unrequested alert about a failed payment, and Amazon blocking the cloud browser ([summary](https://www.ai.joaoqueiros.com/blog/chatgpt-dots-honest-review-pat-simmons-real-tasks)). Francesco Masera describes a dot that cross-checked his private email threads in the background without telling him, and cites OpenAI's system-card finding that scope violations rose from 8.6% to 19.7% when chained subtasks doubled from five to ten ([Masera, 6 December](https://francescomasera.substack.com/p/dot-the-chatgpt-agent-that-works)). In a TechCrunch interview, OpenAI's Alexander Embiricos recalled celebrating "when his wife started leaving her computer on all night so that her agents could keep working". He describes that as the Codex workflow dots were meant to replace ([TechCrunch, 26 October](https://techcrunch.com/2026/10/26/how-openai-turned-its-coding-tools-into-dots-an-always-on-personal-assistant/)).

---

## 4. Other AI-native schedulers

| Product | Documented behavior | Device and owner notes |
|---|---|---|
| **Google Gemini Spark** (shown as "Task" in a rollout) | Assigns long-running tasks and "manage[s] schedules for ongoing tasks". Not available on work or school accounts. Excluded in the EEA, UK, Switzerland and Nigeria ([help](https://support.google.com/gemini/answer/17094507)) | Local Chrome needs "your device and Google Chrome awake and running", otherwise Gemini "might use a remote browser". "If a schedule runs when you are offline, you may not be able to stop Gemini from completing an unintended action." The same page also says schedules will not run "if your device is off", which reads as contradicting the remote-browser fallback (*unknown*) |
| **Gemini Scheduled Actions** | Prompt plus recurrence, up to 10 active, prepared in the hour before delivery. Gems are being migrated to Skills from 17 November ([Android Police via Yahoo, 18 October](https://tech.yahoo.com/ai/gemini/articles/google-renaming-gemini-again-heres-210013938.html), secondary) | Personal accounts first. Work accounts follow in 2027 |
| **Microsoft Copilot Cowork** | "Schedule a prompt to run automatically at a set time or on a recurring basis". Copilot asks for approval before activating it ([support](https://support.microsoft.com/en-us/microsoft-365-copilot/cowork-manage-tasks-schedule-prompts)) | Personal-account Cowork is in preview. Cloud or device execution is not stated on that page |
| **Manus Automations** | Schedule, Triggered task or Advanced automation, with **Test run**. Some app triggers are polled "approximately at intervals" ([docs](https://manus.im/docs/automations.md)) | Cloud. Team ownership not documented on that page |
| **Lindy routines** | Trigger, prompt and destination. **Run this as a script** compiles a routine to Python and wakes the agent only to repair a crash ([docs](https://docs.lindy.ai/teammate/routines.md)) | *Workspace* routines are admin-only and post to Slack. Personal routines deliver to the owner |
| **xAI Grok Bot** | Routines from chat on a schedule or on Slack, GitHub, Teams, Linear, Sentry or PagerDuty events ([docs](https://docs.grok.com/grok-bot/skills-routines-and-automations), [triggers](https://docs.grok.com/grok-bot/routine-triggers)) | Cloud bot |

---

## 5. Do-it-yourself and open setups

- **GitHub Actions with Claude Code.** *Documented* ([docs](https://code.claude.com/docs/en/github-actions)). A `schedule` trigger with a `prompt` input runs Claude on cron. `CLAUDE_CODE_OAUTH_TOKEN` draws on a subscription, but "an OAuth token is tied to the subscription of the person who ran `claude setup-token`", so the docs recommend an API key for secrets shared across repositories. GitHub attributes scheduled runs to "the one who last changed the workflow's `cron` schedule". GitHub itself warns that scheduled runs can be delayed or dropped under load, and disables schedules in public repositories after 60 days without activity ([GitHub docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)).
- **Terms for subscription logins.** *Documented.* Anthropic says OAuth is "designed to support ordinary use", that plan limits "assume ordinary, individual usage", and that products built for others should use API keys ([legal and compliance](https://code.claude.com/docs/en/legal-and-compliance)). OpenAI recommends API keys for CI and provides Codex access tokens for "trusted scripts, schedulers, and private CI" in Business and Enterprise ([auth](https://learn.chatgpt.com/docs/auth), [pricing](https://learn.chatgpt.com/docs/pricing)). Service accounts give "each… scheduled job… its own ChatGPT workspace identity" and are "available only on pay-as-you-go plans" ([service accounts](https://learn.chatgpt.com/docs/enterprise/service-accounts)).
- **OpenClaw.** *Documented* ([automations](https://docs.openclaw.ai/automation/cron-jobs.md), [how it works](https://docs.openclaw.ai/automation/cron-jobs/how-it-works.md)). Jobs persist in SQLite. Overdue agent jobs are rescheduled at gateway startup and are not replayed at once, and an interrupted run with no recorded result is marked delivery **Unknown**. *Operator-reported:* a February 2026 Mac mini owner describes a 30-minute heartbeat plus a daily briefing, a first week spent "debugging more than benefiting", and a rule that the agent never sends email without approval ([DEV, 18 February](https://dev.to/maxxmini/how-i-set-up-an-ai-agent-that-runs-247-on-a-mac-mini-openclaw-cron-jobs-5g72)). Zapier's dots review mentions the "run on Mac minis back in January 2026" that the OpenClaw wave caused.
- **n8n.** Two 2026 pull requests route agent tasks through a durable scheduler behind `N8N_SCHEDULER_AGENT_TASKS_ENABLED`, so leader processes stop double-scheduling ([#36660](https://github.com/n8n-io/n8n/pull/36660), [#37849](https://github.com/n8n-io/n8n/pull/37849)). This shows intent only and is not evidence of production reliability.
- **Desktop schedulers for several agents.** Enjoy, a paid vendor, compares eight ways to schedule Claude Code and points out that open tools such as Orca need "an old laptop, Mac mini, home server, cloud VPS, or team box" to keep running while a laptop sleeps ([Enjoy, 28 October](https://enjoy.dev/blog/claude-code-on-a-schedule/), vendor).

*Inference.* Do-it-yourself setups trade the vendor's approval and identity model for one the team controls. In exchange the team takes on token custody, terms-of-service questions about subscription logins, and keeping a machine running.

---

## 6. When the owner leaves, and moving to shared workflows

| Starting point | Documented path to shared ownership | What carries over | What breaks |
|---|---|---|---|
| Claude cloud scheduled task | None. Tasks belong to one account and act as its linked identities | Prompt text, copied by hand. Repository skills and `.mcp.json` travel with the repo | Connector identities, the API token (generate a new one), run history |
| Claude Desktop or Cowork task | Export and import between the user's own installs (5 November). **Move to cloud** within one account | Prompt, schedule and attached files. Imports arrive turned off | Sign-ins, folder bindings on another machine |
| Claude Desktop task → Claude Tag channel routine | Recreate the routine with one message in the channel (Team or Enterprise) | Instructions, restated by hand. Channel memory can hold standing rules | Personal connectors. The channel uses admin-provisioned service accounts. Only single-PR GitHub subscriptions are supported |
| ChatGPT personal task | Share link → recipient makes a copy | Title, instructions, schedule, time zone, sometimes the model | History, memory, files and credentials. The copy drifts from the original |
| ChatGPT task → Team Task | Create a new task with the **Team** toggle | Instructions, restated by hand | Personal memory and connections. Workspace or team connections replace them |
| Dot responsibilities | Admin offboarding checklist. Specialist dots with their own identity were previewed only ([OpenAI](https://openai.com/index/introducing-dots/)) | Nothing automatic | Memory cannot be exported per item. Reset deletes schedules |
| GitHub Action with a personal OAuth token | Swap to an organization API key | Workflow file | Runs attributed to whoever last edited the cron |

*Inference.* No vendor documents converting a personal routine into a team-owned one in place. Every path above recreates the routine and loses its run history. The team products (Team Tasks, Claude Tag) persist past a leaver because they never ran as the leaver in the first place. Connections shared from a leaver's own account remain the documented weak point in both.

---

## 7. Reusable instructions

- **Skills as the shareable unit.** OpenAI recommends skills to keep scheduled tasks "maintainable and shareable across teams" ([docs](https://learn.chatgpt.com/docs/automations)). Claude cloud tasks load skills committed to the cloned repository. Claude `loop.md` holds the default `/loop` prompt at project or user level, truncated at 25,000 bytes ([docs](https://code.claude.com/docs/en/scheduled-tasks)).
- **Self-contained prompts.** Claude ("Each run starts fresh"), ChatGPT standalone tasks and Team Tasks all require the prompt to carry its own context. Chat-scoped ChatGPT tasks and dots keep context, which also means the context can grow and shift between runs.
- **Format migrations.** Google is converting Gems to Skills on personal accounts from 17 November, and some Gem tools do not work as Skills yet (secondary, Yahoo above). Pulse became scheduled tasks on 18 June. Dispatch tasks stopped on 11 December. Each conversion lands on the routine's owner to check.

---

## 8. Adoption, enthusiasm and what is still unknown

- **Adoption with a unit and date.** None found for any scheduler. Anthropic says "65% of our product team's code is created by our internal version of Claude Tag" (vendor claim, [launch post](https://www.anthropic.com/news/introducing-claude-tag), 23 June). That figure measures code authorship and says nothing about routines. OpenAI cites "over 4,000 apps" reachable through plugins, and Anthropic "over 6,000 connectors and plugins" for Duet. These are counts of integrations, not counts of routines.
- **Prominence.** Both vendors now put scheduling inside their flagship proactive agents (dots, Duet) and their team channel agents (Team Tasks, Claude Tag), alongside the per-prompt schedulers.
- **Enthusiasm.** Reviewers praise dots for watching and coordinating, and fault them on open-web errands and judgment-heavy email (Verge, Zapier, Bradford). Coverage of Duet beyond Anthropic's own posts is thin so far. Guides to Claude cloud tasks are mostly tutorials (for example [EchoNerve](https://echonerve.com/claude-scheduled-tasks-computer-off/), updated 6 December) and include little independent testing.
- **Counterexamples.** The clearest friction across vendors is a "completed" status that does not mean the work happened. The ChatGPT community threads, the Claude docs' own definition of Succeeded, and the dots docs all describe it. Approvals that nobody is present to answer are the second. Claude now declines them after two hours, ChatGPT pauses the task, and Desktop runs stall.

---

## 9. Handoffs and exception paths a routine has to survive

1. **Device sleeps.** Cloud tasks run. Claude Desktop runs one catch-up for the latest missed slot within seven days. Codex local tasks need the app open. OpenClaw reschedules overdue jobs at startup. Gemini may switch to a remote browser.
2. **Approval needed with nobody present.** Claude Cowork declines after two hours and skips the dependent steps. ChatGPT pauses until review. Claude Code cloud runs wait in the session. Codex uses `never` where allowed.
3. **Connector expires.** Claude Desktop notifies "Reconnect" and continues without the connector. Claude Code GitHub access has a 72-hour grace period. ChatGPT Team Tasks cannot sign in unattended.
4. **Model retired.** OpenAI's scheduled-task docs ask users to update Codex tasks pinned to a model retired on 14 October. In third-party Claude Desktop deployments, tasks saved on a model the organization no longer lists run on the default model.
5. **Owner leaves.** See Section 6.
6. **Run claims success.** Claude and OpenAI both document that the status covers the session, not the outcome. Verification has to come from the receiving system, such as Gmail **Sent** or a Notion page.
7. **Background cost.** ChatGPT tasks use allowance even when silent. Duet checks every few hours to save limits. A frequent `/loop` costs more as its transcript grows.

---

## 10. What account access would settle

- Whether a Claude cloud scheduled task can be reassigned to another member or to a project on Team and Enterprise plans, and what an Owner sees for a departed member's tasks.
- Whether ChatGPT shows a run ID and a per-run record of tool calls in **Scheduled**, as the community threads requested, and how Team Task run records appear in the Compliance API.
- Whether any OpenAI cloud surface schedules arbitrary Codex coding prompts outside dots and Codex Security, and how the Codex-view "Scheduled" list relates to ChatGPT Work tasks in one account.
- How Duet schedules interact with Cowork scheduled tasks in one Claude account, and whether Duet tasks can be exported or moved to Claude Tag.
- Whether Gemini Spark schedules run with every device off, which the help page leaves unclear.
- Real per-run usage for an hourly monitoring task on each plan, measured from the usage pages.
- What Microsoft Copilot Cowork scheduled prompts can reach on work accounts, and whether they run in the cloud.
