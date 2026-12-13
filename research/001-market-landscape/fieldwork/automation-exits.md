# Leaving an automation platform

[Market survey](../README.md) · [Visual automation](../systems/visual-automation.md) · [Durable execution](../systems/durable-work.md) · [Self-hosting](self-hosting.md)

*Snapshot: 13 December 2026. This chapter covers how small teams leave workflow automation tools: a forced exit from Relay.app, pruning a large Zapier account, moving between Zapier, Make, n8n, Activepieces and Windmill, and replacing flows with scripts or with automations built into tools the team already pays for.*

**How to read this chapter.** Vendor documentation is the primary source for product behavior. Each documentation claim links to the page it came from, and the page's update date is given when one was visible. Forum threads, blogs and X posts are labeled by type: **anecdote** (one person's report, unverified), **vendor** or **consultant** (the author sells a related product or service), and **inference** (our reasoning, not something a source states). Open questions are collected under [Unknowns](#unknowns). X posts came from a separate discovery pass and are cited only as leads. Where we could not confirm one independently, we say so.

---

## 1. The finding that shapes every exit: a graph is not a running system

All five platforms studied here can hand you a workflow's *shape*, meaning its steps, settings and field mappings, as JSON or YAML. None of them hands over everything that makes the workflow *run*. Six kinds of live state are excluded, or partly excluded, on every platform:

1. **Credentials.** OAuth tokens, API keys and passwords stay behind. A redirect-bound OAuth token cannot move at all; it has to be authorized again against the new host.
2. **Trigger cursors.** The "last item seen" marker for each polling trigger, used to skip items already processed.
3. **Inbound endpoints.** Webhook URLs that other systems call, and any requests waiting in their queues.
4. **Timers.** Schedules, their time zone and their missed-run policy. Some exports leave schedules out by default.
5. **Run history.** Past executions, which serve as the audit trail and the debugging record.
6. **Side-effect memory.** Records of what was already sent, charged or created, often held in a data store, a lookup table or a vendor's deduplication store.

The table below sets out what each platform's export carries, according to its own documentation.

| | Graph export | Credentials in export | Run history | Schedules / triggers in export | Version history |
|---|---|---|---|---|---|
| **Zapier** (Classic Zaps) | JSON. Bulk import and export of Zaps needs Team or Enterprise. The account-data ZIP includes `Zapfile.json` ([import/export](https://help.zapier.com/hc/en-us/articles/8496308481933-Import-and-export-Classic-Zaps-in-your-Team-or-Enterprise-account), upd. 8 Dec 2026; [account data](https://help.zapier.com/hc/en-us/articles/8496289406349-Export-or-delete-your-Zapier-account-data), upd. 1 Dec 2026) | Never. The connection CSV lists metadata only ([connections export](https://help.zapier.com/hc/en-us/articles/45669051607053-Export-app-connections-from-your-account), upd. 7 May 2026) | Up to 60 days and 10,000 runs guaranteed. Exports of up to 5,000 runs at a time as CSV or JSON ([history](https://help.zapier.com/hc/en-us/articles/8496291148685-View-and-manage-your-Zap-history); [history export](https://help.zapier.com/hc/en-us/articles/8496294549005-Export-your-Zap-history)) | Trigger steps sit inside the Zap. Deduplication state stays at Zapier ([triggers](https://help.zapier.com/hc/en-us/articles/8496244568589-How-Classic-Zap-triggers-work)) | Free: none. Pro: 1 month. Team: 6 months. Enterprise: 1 year. Not included in exports ([versions](https://help.zapier.com/hc/en-us/articles/9693520498445-Create-Classic-Zap-drafts-and-versions)) |
| **Make** | Blueprint JSON under 2 MB containing modules, settings and mappings ([blueprints](https://help.make.com/blueprints)) | No. Connections must be created again after import ([blueprints](https://help.make.com/blueprints)) | 7 days (Free), 30 days (Core, Pro, Teams), 60 days (Enterprise) ([pricing](https://www.make.com/en/pricing)) | Webhooks and data store structures must be recreated, according to community threads ([data store thread](https://community.make.com/t/data-store-configuration-lost-when-import-blueprint/30948/2)) | Restore is available in the editor. The help article could not be located (see Unknowns) |
| **n8n** | Workflow JSON through the editor or `n8n export:workflow` ([CLI](https://docs.n8n.io/hosting/cli-commands/)) | Self-hosted: only with `--decrypted`, or alongside the original encryption key. Cloud downloads contain "workflows only, never credentials" ([Cloud download](https://docs.n8n.io/deploy/use-n8n-cloud/download-workflows.md)) | Pruned by default after 336 hours (14 days) or 10,000 executions. `--backup` excludes execution history ([env vars](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/executions.md); [backup](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore)) | Imported workflows arrive deactivated by default ([backup](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore)) | Kept indefinitely by default (`N8N_WORKFLOW_HISTORY_PRUNE_TIME=-1`) ([env vars](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/workflow-history.md)) |
| **Activepieces** | Project Releases and the Project Replace CLI, which require the Environments feature. A builder-menu export exists according to a community answer ([releases](https://www.activepieces.com/docs/admin-guide/guides/project-releases.md); [forum](https://community.activepieces.com/t/flow-export-import-function/1904)) | No. Secrets "never cross the wire", and connections arrive as placeholders marked `MISSING` ([replace CLI](https://www.activepieces.com/docs/admin-guide/guides/project-replace-cli.md)) | `AP_EXECUTION_DATA_RETENTION_DAYS`, default 30 ([env vars](https://www.activepieces.com/docs/install/reference/environment-variables)) | Not documented | Draft and publish, with "Use as Draft" restore ([versioning](https://www.activepieces.com/docs/flows/versioning.md)) |
| **Windmill** | `wmill sync pull/push` writes files to Git ([sync](https://www.windmill.dev/docs/advanced/cli/sync)) | `skipSecrets: true` by default. `--plain-secrets` writes secrets in plain text ([sync](https://www.windmill.dev/docs/advanced/cli/sync)) | Open-source self-hosted: up to 30 days. Community cloud: 60 days. Enterprise self-hosted: unlimited ([jobs](https://www.windmill.dev/docs/core_concepts/jobs)) | `includeSchedules: false` and `includeTriggers: false` by default ([sync](https://www.windmill.dev/docs/advanced/cli/sync)) | Git |

**Inference:** a migration that copies only the graph will appear finished in the new tool's editor. It is not finished until credentials, trigger cursors, endpoints, timers and side-effect memory have been rebuilt or deliberately abandoned. The journeys below show where each of the six breaks.

---

## 2. Forced exit: Relay.app, July–September 2026

### Status: discontinued

Relay.app no longer operates. Its homepage now reads: "Relay.app shut down in September 2026. All accounts, workflows, and run history have been permanently deleted" ([relay.app](https://www.relay.app/), no date on page). TechCrunch reported on 17 August 2026 that founder and CEO Jacob Bank was rejoining Google as VP of Product for Chrome, and that several Relay employees were joining the Chrome team ([TechCrunch](https://techcrunch.com/2026/08/17/ai-automation-startup-relay-shuts-down-staff-joins-googles-chrome-team/); also [9to5Google](https://9to5google.com/2026/08/17/chrome-new-vp-product/)). Neither Relay, Bank nor Google has described this as an acquisition of Relay's product. TechCrunch describes staff joining Google. It does not report a purchase of the company.

### The timeline a customer lived through

| Date (2026) | Event | Source |
|---|---|---|
| 16 Jul | Wind-down announced. New signups and free-to-paid upgrades disabled | Relay's X announcement ([x.com/relay](https://x.com/relay/status/2077796890029281448)); secondary summaries at [Automation Atlas](https://automationatlas.io/answers/relay-app-shutting-down-what-to-do-2026/) and [TaskJuice](https://taskjuice.ai/blog/relay-app-shut-down) |
| 15 Aug | Free accounts closed (23:59 Pacific, per the secondary summaries) | X announcement; TechCrunch |
| 17 Aug | Founder's move to Google reported | TechCrunch |
| 14 Sep | Paid accounts closed; data deleted | X announcement; TechCrunch; relay.app |

**Conflicting dates.** Automation Atlas says Relay's documentation site, as of 28 July, gave the two deadlines in reverse (paid on 15 August, free on 14 September), while the homepage and the X post had them the right way round. We could not check this ourselves, because docs.relay.app now redirects to the shutdown page and our fetch tool could not reach the Internet Archive.

### What the exit package contained (secondary, unverified against Relay's own docs)

Automation Atlas, a tool directory that says it has "nothing to sell", describes Relay's self-service **Export workspace data** control in settings. Its account ([source](https://automationatlas.io/answers/relay-app-shutting-down-what-to-do-2026/), last updated 29 Sep 2026):

- Generating the export could take up to 24 hours, and the download link expired after 48 hours.
- The archive had one folder per workflow, sequence, MCP server and table. Each workflow folder held a **Markdown rebuild prompt**, the workflow structure as **JSON**, run history as a **CSV**, and **one JSON file per run**. Tables came as CSV. Screenshots were not included.
- Run-history CSVs were capped at 100,000 rows and silently truncated beyond that.
- Relay's JSON, in the page's paraphrase of Relay's docs, was not usable in other tools without "AI interpretation of the structure first" and would not work with their native importers. The Markdown prompt was the intended migration route.
- Credentials and OAuth tokens were deleted with the account.
- Annual subscribers received prorated refunds through Paddle. The page found no explicit refund commitment for monthly subscribers.

TaskJuice (**vendor**: the author builds a competing product) gives the same dates and the same "60 days" of extra usage for paid customers ([source](https://taskjuice.ai/blog/relay-app-shut-down), 14 Oct 2026).

**Inference.** In the vocabulary of section 1, Relay exported the graph in a form no other tool could read, plus a natural-language rebuild prompt, plus a time-limited copy of run history. Credentials, trigger cursors, webhook endpoints and any human-approval state did not survive. Relay's approach treated a language model as the importer. We found no first-hand account that measures how faithful those rebuilds were.

### Where people went

- **Anecdote (X lead, not independently verified):** an independent hotel operator posted that after the shutdown he moved to Gumloop as a "model-agnostic agent harness" ([@PriteshSMB](https://x.com/PriteshSMB/status/2118888997531324688), 7 Nov 2026).
- Gumloop's site has no Relay import tool and no "switch from Relay" page. It does have comparison pages for Zapier, n8n and others (checked 13 Dec 2026, [gumloop.com](https://www.gumloop.com/)). Its pricing changed in 2026. Secondary sources report a single Pro tier at about $37 a month with 20,000 credits, and say the free plan was removed on 4 August 2026 ([Dupple](https://dupple.com/learn/gumloop-pricing); [Latenode](https://latenode.com/blog/gumloop-pricing), a competitor). We did not confirm these figures on Gumloop's own pricing page.
- Competing vendors published "Relay alternative" pages: Activepieces ([blog](https://www.activepieces.com/blog/relayapp-vs-activepieces-which-to-pick-in-2026), **vendor**), TaskJuice and others. Directory sites ranked Zapier, n8n, Activepieces, Gumloop, Make and Lindy ([Automation Atlas](https://automationatlas.io/answers/relay-app-shutting-down-what-to-do-2026/)). None of these is a measured migration outcome.
- Zapier's blog and help centre had no Relay migration post when we checked on 13 December 2026, despite claims in secondary sources that Zapier offered "migration guidance".

### What Relay shows about the category

Relay positioned itself around human-in-the-loop steps: approvals and manual inputs placed inside a workflow (background knowledge, not re-verified against archived product pages for this chapter). The worker lane of the X discovery pass found shutdown notes, but no first-hand description of rebuilding those approval steps elsewhere (see [section 8](#8-practitioner-voices-dated)). **Unknown:** how many Relay users rebuilt approvals, and how many dropped them.

---

## 3. Pruning a Zapier inventory

### The case that prompted the question (X leads)

- **Anecdote, not independently verified:** AppSumo's CEO posted that after ten years on Zapier he had 123 automations, 63 of which had not run in a month, and that two produced 88% of the activity. He reports the bill going from $4,788 a year to $0. Claude rebuilt one automation, and the rest moved into tools the company already paid for ([@noahkagan](https://x.com/noahkagan/status/2110813987331768542), 15 Oct 2026). A web search found no independent copy of these figures. Kagan's newsletter does separately describe consolidating AppSumo's AI subscriptions onto one Claude Team plan, with skills shared through GitHub ([noahkagan.com](https://noahkagan.com/?p=15813)).
- **Anecdote:** a course creator cancelled Zapier, which he said cost over $100 a month partly because of a second seat, and moved one narrow job, tagging webinar registrants in his email tool, to a script on his own server ([@joncphillips](https://x.com/joncphillips/status/2126380221737947384), 27 Nov 2026).

Both cases follow the same pattern: a long tail of idle automations and a short head of workflows that matter. The steps below trace how Zapier's own controls support or hinder that triage.

### Step by step in Zapier (Classic Zaps)

1. **Find what actually runs.** Zap History has a **Task usage** tab with "Zaps that ran" and "Billable Zap tasks", and a table of up to 100 Zaps. Team and Enterprise owners and admins see every Zap, while members see only their own and shared ones ([history](https://help.zapier.com/hc/en-us/articles/8496291148685-View-and-manage-your-Zap-history), upd. 8 Dec 2026). We found no documented "not run in N days" filter or "last run" column in the help pages we read. Idle Zaps are therefore found by elimination: everything that does not appear under "Zaps that ran" for a period. **Inference:** history guarantees only 60 days and 10,000 runs, so a monthly or quarterly Zap may look idle when it is not.
2. **Snapshot before deleting.** Three separate exports exist:
   - *Workflow definitions.* On Team and Enterprise, Settings → Security and data → "Download private and shared Zap workflows" (owner or super admin) or "my Zap workflows" sends a JSON file. Import uploads into a folder named "Imported Zap workflows – YYYY-MM-DD", after which you turn Zaps on and reconnect apps. Import is unavailable during a free trial ([import/export](https://help.zapier.com/hc/en-us/articles/8496308481933-Import-and-export-Classic-Zaps-in-your-Team-or-Enterprise-account)). On any plan, "Export my data" emails a ZIP containing `Zapfile.json` ("all undeleted Classic Zaps"), with step input and output values, a CSV of links to run data, and JSON for Agents, Chatbots and MCP ([account data](https://help.zapier.com/hc/en-us/articles/8496289406349-Export-or-delete-your-Zapier-account-data)).
   - *Connections.* Settings → Security and data → "Download all app connections" emails a CSV with `connection_id`, `app`, `owner_email`, `is_shared`, `shared_with`, `status` (active or expired), `created` and `last_updated`. The owner or a super admin can run it. "The export never includes credentials, API keys, or other sensitive authentication data" ([connections export](https://help.zapier.com/hc/en-us/articles/45669051607053-Export-app-connections-from-your-account)).
   - *Run history.* Up to 5,000 Classic Zap runs at a time, as CSV or JSON, filtered first ([history export](https://help.zapier.com/hc/en-us/articles/8496294549005-Export-your-Zap-history)).
3. **Retire.** Deleting a Zap turns it off and moves it to Trash for 30 days. Restore goes through Trash → Move to folder, and cannot restore into a personal folder. Zaps that contain code are permanently deleted 60 days after deletion and cannot be restored yet ([manage assets](https://help.zapier.com/hc/en-us/articles/39703938224781-Manage-assets-in-your-Zapier-account), upd. 11 Dec 2026).
4. **Watch ownership side effects.** "If the Zap was on, it turns off when its owner changes. Zapier does not share the Zap's app connections with the new owner" ([manage assets](https://help.zapier.com/hc/en-us/articles/39703938224781-Manage-assets-in-your-Zapier-account)). When the person leaving is the person who built the automations, a handover can silently switch off the very Zaps the triage meant to keep.
5. **Mind the limits on the survivors.** Polling intervals are 15 minutes on Free, 2 minutes on Professional and 1 minute on Team and Enterprise ([triggers](https://help.zapier.com/hc/en-us/articles/8496244568589-How-Classic-Zap-triggers-work)). Above the task limit, runs are "held, not lost" and can be replayed once tasks are available. Flood protection holds 100 or more simultaneous trigger events for confirmation, then replays them at one per second ([limits](https://help.zapier.com/hc/en-us/articles/8496181445261-Classic-Zap-limits), upd. 8 Dec 2026).

### Zapier is pruning too

Zapier's help centre lists **Canvas** and **Lead Router** as shutting down on 15 January 2027 and **Forms** (including legacy Interfaces) on 15 March 2027. Search results show **Chatbots** closing on 15 March 2027 and **Web Parser** on 15 January 2027, with Web Parser replaced by "Web Reader" ([help centre home](https://help.zapier.com/), checked 13 Dec 2026). The help pages also refer to a newer class of Zaps "built with your AI tool or in the Workflow Manager", documented on a separate site, and state that "Your Classic Zaps keep running as they are." Zapier's blog features "Build Zaps from Claude, ChatGPT, or Cursor" ([blog](https://zapier.com/blog/agent-built-zaps/)). **Unknown:** whether these "Next Gen Zaps" are in beta or generally available, and whether the export, history and version rules above apply to them. The docs site failed to load during research, and the only hint of status is an image filename containing "open-beta".

**Inference:** a team that prunes its Zap list should also check whether any surviving Zap depends on a Zapier Form, Chatbot, Canvas or Lead Router, because those triggers have their own end dates.

---

## 4. Platform to platform: Zapier and Make to n8n, and back

### 4.1 What the converters do and do not do

No platform imports another's format natively. Every community thread we found describes manual rebuilding or a third-party converter:

- **Anecdote, operator question (n8n forum, 17–23 Aug 2026):** replies say migration means "rebuilding the logic (no one-click import)", and recommend moving one Zap at a time while comparing outputs on the same sample input. Risks named in the replies include credentials, webhooks, filters, date formats, duplicate handling and custom code. One reply promotes a converter its author built ([thread](https://community.n8n.io/t/has-anybody-migrated-workflows-from-zapier-to-n8n/307984)).
- **Builder (n8n forum, 26 Oct 2026):** `migrate-to-n8n`, an MIT-licensed CLI and MCP server, reports results from 1,432 Make blueprints and 148 Zapier Zaps. Its README breaks the results down as follows. **Make:** 42.7% of steps converted automatically, 40.5% needed review, 16.7% needed manual work. **Zapier:** 7% converted, 63.7% needed review, 29.2% needed manual work ([thread](https://community.n8n.io/t/free-open-source-tool-to-move-make-scenarios-and-zapier-zaps-to-n8n/324751); [repo](https://github.com/kotiniiqq/migrate-to-n8n)). The repository had zero stars when we checked, so this is a self-reported benchmark with no adoption signal. **Inference:** the much lower automatic rate for Zapier fits the fact that Zapier's export is shaped around running the Zap and contains no layout or module graph like a Make blueprint.
- **Reverse direction (Make forum, 17 Aug – 8 Sep 2026):** an operator with about 50 n8n workflows asked about moving to Make. One reply said there was no direct path. Several others were paid offers, at $49 and $350 ([thread](https://community.make.com/t/has-anyone-migrated-their-automation-here/113454)).

### 4.2 Leaving Make: the blueprint walk-through

1. **Export.** The scenario menu exports a blueprint containing "Scenario modules", "Module settings" and "Mapped values". Blueprint files must be under 2 MB. Importing over an unsaved scenario discards its changes, so Make recommends importing into a new scenario ([blueprints](https://help.make.com/blueprints), created 21 May 2025).
2. **Connections.** "Users still need to create connections for their accounts after importing" ([blueprints](https://help.make.com/blueprints)).
3. **Webhooks.** Community answers say a webhook's queue "belongs to the webhook ... not to the scenario". Restoring a version in place kept the same hook, URL and queued payload in one user's test. A cloned scenario "gets its own new webhook". A same-scenario blueprint import kept the queue item but changed the schedule from "Immediately as data arrives" to "Every 15 minutes" (**anecdote**, users not staff, [thread](https://community.make.com/t/does-restoring-a-make-scenario-preserve-its-webhook-queue/119665), 11–15 Nov 2026). Make deactivates webhooks that are not attached to any scenario for more than 120 hours, after which they return `410 Gone` ([webhooks](https://help.make.com/webhooks)). **Inference:** if old senders cannot all be repointed within five days of detaching the original scenario, the old URL starts refusing requests.
4. **Data stores.** A community answer says data store structures cannot be imported with a blueprint and must be created afterwards ([thread](https://community.make.com/t/data-store-configuration-lost-when-import-blueprint/30948/2)).
5. **Trigger position.** For polling triggers, right-click → **Choose where to start** offers the current moment, a date, a specific ID, or the first record. The choice applies only to the first run ([types of modules](https://help.make.com/types-of-modules)). This is the control that decides whether a rebuilt scenario reprocesses old records.
6. **Timers.** "The organization time zone defines the time used when executing scenarios", while "Changing the user time zone does not impact scenario execution". Only organization owners and admins can change it ([time zones](https://help.make.com/manage-time-zones)). **Inference:** a scenario rebuilt in another tool from the same cron expression will run at a different wall-clock time unless the time zone is carried over explicitly.
7. **History and failures.** Execution logs last 7 to 60 days depending on plan ([pricing](https://www.make.com/en/pricing)). "Store incomplete executions" is off by default. When the folder is full, "Make discards the failed data and keeps the scenario running. Discarded data can't be recovered" ([incomplete executions](https://help.make.com/incomplete-executions)).

**Anecdote (X lead, thin engagement, the author sells Make and n8n services):** moving a studio-booking flow from Make to n8n surfaced bugs already present in the old flows: duplicate confirmation emails, a workflow switched off for four days, and a schedule running at 3 pm instead of 8:00 ([@rslespinosa](https://x.com/rslespinosa/status/2130957000842621073), 10 Dec 2026). The 3 pm versus 8:00 gap is consistent with a time zone mismatch. That is our inference; the post does not explain the cause.

### 4.3 Arriving in n8n (or leaving it)

- **Import is safe by default.** `n8n import:workflow` brings workflows in deactivated, and `--activeState=fromJson` works only in queue or multi-main mode. In n8n 2.x, `publish:workflow` and `unpublish:workflow` replaced the active toggle ([CLI](https://docs.n8n.io/hosting/cli-commands/); [backup](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore)). A known issue warns that "cron triggers keep running after import" on instances that are not multi-main, until restart. **Inference:** during a dual-run period, a schedule can fire from a workflow the operator believes is inactive.
- **Credentials are bound to a key.** n8n generates an encryption key on first start and stores it in `~/.n8n`. "If you lose the key, n8n can't decrypt your stored credentials", and n8n "won't start with a different key" ([encryption key](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/configuration-examples/set-a-custom-encryption-key.md)). Moving credentials to an instance with a different key requires `export:credentials --decrypted`, which writes every secret in plain text ([CLI](https://docs.n8n.io/hosting/cli-commands/)). n8n Cloud cannot export credentials at all. Its console's **Export → Download workflows** "contain workflows only, never credentials", the option is unavailable on Cloud instances backed by PostgreSQL, and after a trial ends there are 90 days to download before deletion ([Cloud download](https://docs.n8n.io/deploy/use-n8n-cloud/download-workflows.md)).
- **History is not in the backup.** The `--backup` flag excludes "users and roles, execution history, variables, and instance settings" ([backup](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore)). Keeping history means copying the database, or using `export:entities --includeExecutionHistoryDataTables=true` ([CLI](https://docs.n8n.io/hosting/cli-commands/)). By default, executions are pruned after 336 hours or once 10,000 accumulate (`EXECUTIONS_DATA_MAX_AGE`, `EXECUTIONS_DATA_PRUNE_MAX_COUNT`) ([executions env](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/executions.md)). **Anecdote:** a self-hoster on AWS ECS with RDS PostgreSQL reported that execution history from before an upgrade to 2.17.4 disappeared and that Gmail OAuth credentials broke, although the encryption key was unchanged. When we checked, the thread had a request for logs but no root cause ([thread](https://community.n8n.io/t/pre-update-execution-history-wiped-and-broken-gmail-credentials-after-upgrading-to-2-17-4-on-aws-ecs/294490), 5 May 2026).
- **Git sync carries stubs, not secrets.** Source control commits workflows, tags and owner email; credential stubs ("ID, name and type"); variable stubs; data-table schemas without rows; projects; and folders. "n8n never pushes variable values." Push uses "the current saved version, not the published version". "Auto-publish pulled version" is off by default. Pulling a data table that is missing from Git "deletes it, including all its row data" ([push and pull](https://docs.n8n.io/administer/use-source-control-and-environments/push-and-pull-changes.md)). Classic Git environments need Business or Enterprise. The new Environments feature has been in preview since 2.47.0 ([source control](https://docs.n8n.io/administer/use-source-control-and-environments/understand-source-control.md); [limitations](https://docs.n8n.io/administer/environments/known-limitations.md)).
- **Timers.** The Schedule Trigger uses the workflow time zone if one is set, otherwise `GENERIC_TIMEZONE`, which defaults to `America/New_York`. Interval changes take effect only after unpublishing and publishing again, and the schedule "begins from the time when you publish". The default missed-run policy is "Don't Run Missed Executions" ([Schedule Trigger](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.scheduletrigger/); [common issues](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.scheduletrigger/common-issues.md)).
- **Polling cursors.** By default, n8n keeps poll cursors in the workflow's static data. Static data "isn't available when testing workflows" and is saved only after a successful production execution ([static data](https://docs.n8n.io/build/code-in-n8n/cookbook/built-in-methods-and-variables-examples/getworkflowstaticdata.md)). On the durable scheduler, poll triggers are off unless `N8N_SCHEDULER_POLL_TRIGGERS_ENABLED` is set (from 2.33.0), "always skip missed runs", can run twice, and should use `N8N_POLLER_DURABLE_CURSORS_ENABLED=true` (from 2.36.0) to avoid drops and duplicates. The docs say support "isn't 100% stable yet" ([durable scheduler](https://docs.n8n.io/deploy/host-n8n/configure-n8n/durable-scheduler.md)).
- **Webhooks.** A production webhook is registered when the workflow is published, and test URLs work only while the editor is listening. The base URL for both comes from `N8N_WEBHOOK_URL`, and `WEBHOOK_URL` is deprecated from 2.35.0 ([Webhook node](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook.md); [endpoints](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/endpoints.md)). **Inference:** moving instances or domains changes every production URL, and each sending system has to be repointed.

### 4.4 Activepieces and Windmill exits

- **Activepieces.** The core is MIT-licensed. Enterprise and cloud features sit under a commercial licence in `packages/ee` ([licence](https://www.activepieces.com/docs/about/license.md)). The repository had 26.1k stars and a 0.94.0 hotfix release dated 1 December when we checked ([GitHub](https://github.com/activepieces/activepieces)). Moving flows between deployments officially goes through **Project Releases** (which can also sync connections and tables) or the **Project Replace CLI**. Both need the Environments feature, and the docs do not name the plan that includes it. Connections created by a release are placeholders that must be authorized again ([releases](https://www.activepieces.com/docs/admin-guide/guides/project-releases.md); [replace CLI](https://www.activepieces.com/docs/admin-guide/guides/project-replace-cli.md)). Activepieces' own guide to migrating from Gumloop says there is no automated import ([blog](https://www.activepieces.com/blog/how-to-migrate-from-gumloop-to-activepieces-by-hand), **vendor**).
- **Windmill.** The backend and frontend are AGPLv3, with proprietary code behind an enterprise flag, and the clients are Apache-2.0 ([LICENSE](https://github.com/windmill-labs/windmill/blob/main/LICENSE)). `wmill sync` is "a one-off operation with no state maintained". It overwrites items in scope and deletes target items missing from the source after asking for confirmation. Its defaults include `skipSecrets: true`, `includeSchedules: false` and `includeTriggers: false` ([sync](https://www.windmill.dev/docs/advanced/cli/sync)). **Inference:** a default pull and push moves code without the timers that ran it. That is safe against double-firing and leaves the operator to recreate every schedule on purpose. Git sync is on Cloud and Enterprise, and on Community Edition for workspaces with up to two users. Automatic pull from Git is Enterprise-only ([git sync](https://www.windmill.dev/docs/advanced/git_sync)).

### 4.5 Cutover technique: shadow runs and idempotency

Consultant playbooks published in 2026 agree on one pattern: send inputs to both systems, gate the outputs, and never switch everything at once ([n8nlab](https://n8nlab.io/blog/n8n-migration-zapier); [Samioda](https://samioda.com/en/blog/n8n-migration-guide-from-zapier-make-to-self-hosted-n8n); both **consultant**). One community template shows it concretely: a `cutoverMode` switch defaulting to "shadow", a 48–72 hour parallel run logging differences to a sheet without sending customer messages, one row per `idempotency_key` (`ord_<id>_<status>`), an `Idempotency-Key` header on CRM upserts, fast failure on 4xx errors other than 429, and cutover only after zero unresolved differences ([template](https://community.n8n.io/t/template-zero-downtime-zapier-make-to-n8n-v3-order-sync-shadow-parallel-mode/334310), 7–8 Dec 2026, new account; claims unverified).

**Dissent on a common shortcut.** A builder selling templates recommended normalizing phone numbers and emails before upserts to stop duplicate CRM rows ([dev.to](https://dev.to/cuongg_luu_37d28471056a6f/preventing-duplicate-crm-rows-silent-webhook-drops-when-moving-from-zapier-to-self-hosted-n8n-51hj), 7 Dec 2026). The top comment disagreed. Normalizing stops one person becoming two contacts, but not two events about one person becoming two rows. Providers like Stripe and Shopify retry on any non-2xx response or timeout, so the receiver should acknowledge immediately and deduplicate on the sender's event ID. Read-then-write upserts race in queue mode. And with continue-on-error, an execution ends green, so the error workflow never fires.

**Consultant field report:** Softomate says it migrated eight UK businesses between January and May 2026 ([dev.to](https://dev.to/softomate_solutions_b17f2/n8n-vs-makecom-vs-zapier-in-2026-what-we-learned-migrating-eight-uk-businesses-with-real-cost-1g1h), 8 Jun 2026). Three moved to self-hosted n8n, taking three to four weeks each, at a reported £298 a month on Zapier versus £8 a month on a small VPS. Four moved to Make in one to two weeks each. One stayed on Zapier with four two-step Zaps, which the authors call "the right call". Problems they named: Zapier delay steps do not map cleanly onto n8n Wait nodes; Formatter has no equivalent and needed Code nodes; n8n sends no failure alerts by default. Their advice: "Budget two to three times your initial migration estimate."

---

## 5. Replacing flows with scripts

Moving a narrow job to a script, as in the webinar-tagging case in section 3, swaps a vendor bill for responsibilities the platform used to carry. The scheduler documentation below shows which ones.

| Scheduler | Time zone | Delivery guarantees stated | Notable boundary |
|---|---|---|---|
| **GitHub Actions** `schedule` | UTC by default, with an optional `timezone` key | Can be delayed under high load, and "some queued jobs may be dropped" | Default branch only. Minimum interval 5 minutes. Disabled in public repos after 60 days without activity ([docs](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)). These points come from a summary of a truncated page and should be checked against the live text |
| **Cloudflare Workers Cron Triggers** | "Cron Triggers execute on UTC time" | Changes take up to 15 minutes to propagate, and "Scheduled invocations can be missed until propagation completes" | Stores the 100 most recent invocations. Not run automatically in local development ([docs](https://developers.cloudflare.com/workers/configuration/cron-triggers/)) |
| **Google Apps Script** time-driven triggers | Not checked for this chapter | A 9 AM trigger may run "between 9 AM and 10 AM" | "Installable triggers always run under the account of the person who created them." Trigger runtime is limited to 90 min/day on consumer accounts and 6 hr/day on Workspace accounts, with 20 triggers per user per script ([triggers](https://developers.google.com/apps-script/guides/triggers/installable); [quotas](https://developers.google.com/apps-script/guides/services/quotas)) |
| **Vercel Cron Jobs** (marked legacy, moving to "Schedules") | "The timezone is always UTC" | "best effort", no retries, and "can also occasionally invoke the same scheduled run more than once" | Hobby: once a day, ±59 minutes. A second instance can start while the first is still running ([docs](https://vercel.com/docs/cron-jobs)) |

Vercel's documentation states the idempotency requirement most plainly. Jobs should be "resilient to both missed runs and duplicate runs", and should be designed to be "idempotent and reconciliation-based", for example "Set user status to active" rather than "Increment user credit by 10" ([Vercel](https://vercel.com/docs/cron-jobs)).

**What the script owner takes on (inference from the table and section 4):** deduplicating polled items, which Zapier did by ID; retrying, which Zapier's autoreplay did on paid plans ([replay](https://help.zapier.com/hc/en-us/articles/8496241726989-Replay-Classic-Zap-runs)); holding runs at quota, which Zapier does instead of dropping them; failure alerts; run history; and the time zone. On the other hand, scripts sit in version control and their credentials are environment secrets the team controls. The Apps Script rule is a reminder that a script can still be tied to one person's account.

### Practitioner voices on scripts and AI-assisted repair

- **Dissent (X lead, low engagement):** a developer says he stopped using n8n and either connects apps with an AI-written script or lets the model run the workflow, and asks whether he is missing something ([@haltakov](https://x.com/haltakov/status/2125650907647861004), 25 Nov 2026).
- **Promoter caution (X lead, no-code promoter):** on n8n's self-healing feature, review the diff before it goes live, keep Slack error alerts, do not let it edit money or customer email automatically, and pin Docker tags ([@bromo_bromius](https://x.com/bromo_bromius/status/2130801414678905257), 9 Dec 2026).
- **Vendor documentation agrees with the caution.** n8n's self-healing "lets the n8n Assistant investigate failed production workflows and prepare fixes for you to review". It began rolling out on Cloud from 2.49.5, is unavailable on Enterprise plans, and the page warns: "Avoid relying on self-healing for production recovery" and "Fix ready doesn't guarantee that the next production execution will succeed" ([self-healing](https://docs.n8n.io/build/manage-workflows/self-healing-workflows.md)).

---

## 6. Moving flows into tools already paid for

The AppSumo case in section 3 reports that most Zaps "moved into tools already paid for". Native automations remove the connector, and with it the third-party credential. They add their own limits:

- **Airtable** counts an automation run "each time a trigger is invoked, regardless of whether the automation's action(s) run properly". Monthly runs per workspace are 25,000 on Team, 100,000 on Business and 500,000 on Enterprise Scale, resetting on the first of the month. Switching an automation off does not free its slot against the per-base automation count; deleting it does ([plans](https://support.airtable.com/docs/airtable-plans); [automations](https://support.airtable.com/docs/getting-started-with-airtable-automations)). The legacy Pro allowance was cut from 50,000 to 25,000 in 2023 ([legacy plans](https://support.airtable.com/articles/2361566612-airtable-legacy-plans); [community](https://community.airtable.com/t5/automations/new-changes-in-airtable-pricing-plans-halves-our-automations-and/m-p/162966)).
- **Inference:** native automations are tied to their product's plan and data model. Moving a cross-app flow inside one app tends to work only when one side of the flow was a notification or a copy. The AppSumo post says only one automation was rebuilt as code and does not say which of the two heavy-use automations, if either, that was.

**Unknown:** we did not verify current plan availability of Notion database automations, HubSpot workflows or Kit visual automations for this chapter.

---

## 7. Failure and recovery across an exit

| Failure | Where it shows up | Documented mitigation |
|---|---|---|
| **Double sends during dual running** | Both the old and new flows act on the same event | Shadow mode with outputs gated. Idempotency keys. Deduplication on the sender's event ID (section 4.5) |
| **Reprocessing old records** | A rebuilt polling trigger starts from the beginning | Zapier skips data created before the Zap was on ([triggers](https://help.zapier.com/hc/en-us/articles/8496244568589-How-Classic-Zap-triggers-work)). Make's **Choose where to start** ([types of modules](https://help.make.com/types-of-modules)). n8n static data and durable cursors ([durable scheduler](https://docs.n8n.io/deploy/host-n8n/configure-n8n/durable-scheduler.md)) |
| **Silent loss from an old webhook** | A sender still posts to the retired URL | Make returns `410 Gone` after 120 hours unattached ([webhooks](https://help.make.com/webhooks)). Consultant guides recommend renaming retired Zaps "[MIGRATED – DO NOT USE]" ([n8nlab](https://n8nlab.io/blog/n8n-migration-zapier)) |
| **Wrong wall-clock time** | Schedules defined in different default zones | Zapier uses the account time zone, and the Zap must be toggled off and on after changing it ([schedule](https://help.zapier.com/hc/en-us/articles/8496288648461-Schedule-Classic-Zaps-to-run-at-specific-intervals)). Make uses the organization time zone. n8n uses the workflow time zone or `GENERIC_TIMEZONE`, defaulting to New York. Script schedulers mostly use UTC |
| **Ghost timers** | A schedule keeps firing after import or deactivation | n8n's known issue with cron after import ([CLI](https://docs.n8n.io/hosting/cli-commands/)). Windmill excludes schedules from sync by default ([sync](https://www.windmill.dev/docs/advanced/cli/sync)) |
| **Credentials stranded with a person** | Owner leaves or ownership is transferred | Zapier turns the Zap off and does not share connections on owner change. Enterprise-only managed connections ([admin controls](https://help.zapier.com/hc/en-us/articles/49441881946253-Admin-controls-for-app-connections)). Apps Script triggers run as their creator |
| **Lost audit trail** | History expires on the old platform before or after the move | Export history before cancelling. Zapier guarantees 60 days, Make keeps 7–60, n8n prunes after 14 days, Relay's export was capped at 100,000 rows |
| **Failed data discarded** | Error queue full | Make discards when the incomplete-executions folder is full. Zapier holds runs at quota |

### Self-hosting brings a patch duty

On 10 December 2026, n8n published a high-severity advisory (CVSS v4 8.6) for stored cross-site scripting through credential field expressions in the editor, fixed in 2.50.9, 3.5.6 and 3.6.1 ([GHSA-crff-57pm-j5ph](https://github.com/n8n-io/n8n/security/advisories/GHSA-crff-57pm-j5ph)). On 26 November 2026 it published another high-severity advisory (CVSS v4 7.7), an expression sandbox escape allowing code execution in the main process, fixed in 2.49.2 and 3.4.0 ([GHSA-w6f8-8qh4-h3j4](https://github.com/n8n-io/n8n/security/advisories/GHSA-w6f8-8qh4-h3j4)). Six moderate advisories appeared on 10 December, including a padding oracle in the OAuth credential callback and source-control pull following symbolic links ([advisories](https://github.com/n8n-io/n8n/security/advisories)). A security vendor's X post in the discovery pass described a "prototype pollution" remote code execution and gave a "v1.123.106" version line. Neither appears on the first page of n8n's advisory list, so we treat those details as unconfirmed.

---

## 8. Practitioner voices, dated

Positive and critical accounts, with their limits:

- **For staying put.** A consultant who moved seven of eight clients off Zapier left the eighth there because four two-step Zaps did not justify a migration ([Softomate](https://dev.to/softomate_solutions_b17f2/n8n-vs-makecom-vs-zapier-in-2026-what-we-learned-migrating-eight-uk-businesses-with-real-cost-1g1h), Jun 2026). A content account summed up the choice as "pick the one your team can debug at 11pm" ([@oldmoneytapes](https://x.com/oldmoneytapes/status/2110626728045613501), 15 Oct 2026, X lead).
- **For migration as an audit.** Rebuilding exposed duplicate emails, a workflow that had been off for days, and a mis-timed schedule in the old flows ([@rslespinosa](https://x.com/rslespinosa/status/2130957000842621073), Dec 2026, X lead, seller of services).
- **For leaving workflow tools entirely.** Scripts or model-run workflows instead of n8n ([@haltakov](https://x.com/haltakov/status/2125650907647861004), Nov 2026, X lead). Within the same discovery pass, other operators still ran daily pipelines on self-hosted n8n and planned to move to Windmill without describing a failure ([@anitdotguru](https://x.com/anitdotguru/status/2114920771554328709), Oct 2026, X lead).
- **Against trusting automated repair.** See section 5. The vendor's own preview warning matches the practitioner's caution.
- **On platform lock-in.** A Make community answer from 2024 said connections and webhooks "cannot" be exported and moved to another organization ([thread](https://community.make.com/t/backing-up-your-connections-and-webhooks/26714), Feb 2024, community answer). The 2026 Relay shutdown is the extreme case: an export existed, but it was readable only by a language model and available only during a 30- or 60-day window.

The discovery pass found no verified first-hand account of an operator abandoning Windmill or Activepieces after a failed run. Both mostly appeared in repository roundups.

---

## Unknowns

- **Relay's own export documentation.** Contents, row caps and refund terms come from secondary pages. docs.relay.app redirects, and the archived copies could not be fetched.
- **The reversed dates.** Whether Relay's docs ever listed the deadlines the other way round.
- **Relay rebuild quality.** How faithful the Markdown-prompt rebuilds were in Gumloop, Zapier, n8n or elsewhere.
- **Zapier’s newer Zaps.** See the [product study](../systems/visual-automation.md) for the Next Gen rollout. Parity with Classic export, history and version rules remains unresolved.
- **Idle-Zap detection.** Whether Zapier offers a direct "last run" or idle filter in the Zap list. None appears in the help pages we read.
- **Zapier export overlap.** The difference between `Zapfile.json` (in the account-data ZIP, any plan) and the Team/Enterprise Zap JSON export, and whether the former can be imported.
- **Make version restore.** The current help article for scenario version restore, and whether credits running out (with auto-purchase off) stops scenarios. The help pages describe only a pause when payment fails.
- **Activepieces export.** Whether the builder's flow JSON export includes connection references, and which plan includes Environments.
- **The two X cost cases.** The AppSumo and webinar-tagging figures come from X posts we could not fetch or independently confirm.
- **Native-automation limits.** Current limits in Notion, HubSpot and Kit were not verified for this chapter.
