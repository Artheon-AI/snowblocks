# How small teams run work across apps, agents and machines

**Snowblocks market landscape · Study 001 · 13 December 2026**

[Browse 178 products and technologies by name](index.md) · [Browse by question](#where-to-start) · [All studies](../README.md)

A founder opens a client campaign and asks an agent to prepare next week’s update. The agent finds the numbers, drafts a note and asks for approval. Over the weekend the client changes the budget, the account manager leaves and someone publishes a new version of the automation. On Monday, what exactly does **Approve** do?

That question connects markets usually reviewed separately. A project tracker can identify the work. An ad manager knows which budget is live. A workflow engine remembers where execution stopped. A mail client knows which account will send the message. Each can show a perfectly accurate view of its own part of the job while the person reviewing the update is looking at last Friday’s numbers.

This survey follows those handoffs. It covers products that could occupy much of a small team’s working day, specialist tools that own a single consequential step, and the software underneath both. The comparisons are organized around observable actions. They leave the scope of Snowblocks, what constitutes a block and the choice of technology open.

## Where to start

| Question | Read together |
| --- | --- |
| What does working in one place look like? | [Workspace navigation](experience/navigation.md) · [Linear](experience/linear.md) · [Business suites](systems/business-suites.md) · [Building a client app](experience/builders.md) |
| What can a person hand to an agent? | [Agent workspaces](experience/agent-workspaces.md) · [Supervised work](systems/ai-coworkers.md) · [Agents inside suites](systems/suite-agents.md) · [Managing agent teams](fieldwork/agent-teams.md) |
| What happens after a run stops? | [Visual builders](systems/visual-automation.md) · [Agent graphs](systems/agent-graphs.md) · [Durable execution](systems/durable-work.md) · [Leaving a platform](fieldwork/automation-exits.md) |
| Where do the software and data live? | [Remote clients](systems/remote-clients.md) · [Local-first software](systems/local-first.md) · [Sandboxes](systems/sandboxes.md) · [Operating a server](fieldwork/self-hosting.md) |
| Which account acts on a request? | [Connections and MCP](systems/connections.md) · [Personal agents and subscriptions](systems/personal-agents.md) · [Grok Bot](systems/grok-bot.md) |
| What work does a small business actually do? | [Find and win work](#find-and-win-work) · [Deliver and get paid](#deliver-and-get-paid) · [Launch a campaign](#launch-a-campaign) · [Support and ship](#support-and-ship) |
| What are practitioners arguing about? | [60 reports on X](fieldwork/operator-reports.md) · [Four investigations](#what-changed-after-checking-the-reports) · [Evidence and limits](#evidence-and-limits) |

## Working in one place

### Switching clients without losing the task

Imagine interrupting a review for client A to answer a message for client B. On returning, the reviewer wants the same file, selection and next action. Several very different interactions make part of that trip quick.

| Product | What the person does | What to watch on the return trip |
| --- | --- | --- |
| Discord | Group servers, open a channel or use the scoped Quick Switcher. | A familiar position in the rail helps locate a community. Similar names can still refer to different destinations. |
| Slack | Move through workspaces, Activity, threads and Later. | The place a notification returns to can differ from the list the person was working through. |
| Zen Browser | Open a link in Glance, dismiss it, or put two tabs side by side. | A temporary look preserves the underlying page. The workspace organizing the tabs and the container holding a login have different jobs. |
| Raycast | Search for an item, then open its Action Panel. | The verb depends on the selected item. An extension controls how far the person returns through its stack of views. |
| Superhuman | Move the cursor through a split inbox, archive, snooze or undo. | The next selected conversation matters after every command. Changing accounts changes the queue. |
| Linear | Select issues, apply an action to the group, then keep navigating. | Focus, selection and what still matches the current filter can diverge after an edit. |

The [navigation study](experience/navigation.md#3-returning-to-interrupted-work) covers mobile gestures, history, account identity and recovery. The [Linear study](experience/linear.md#4-selection-and-bulk-action) follows the selection itself. It also compares how Asana and GitHub Projects represent work. One revealing detail is the [closed cycle](experience/linear.md#10-cycles-iterations-and-sprints). Its historical graph can survive changes to the issues a person sees now. A list and a chart on the same screen can answer questions about different dates.

### Adding an app changes different things

In [Odoo, ERPNext, Zoho One and ClickUp](systems/business-suites.md), adding a capability ranges from installing software with dependencies to assigning a user access or enabling a feature. Odoo warns about data removed on uninstall. Frappe distinguishes putting an app on a bench from installing it on a particular site. A Zoho organization can already have an account for the person who needs access. These differences become visible when a team removes a module, upgrades it or separates two clients.

[Notion, Superhuman Docs, Airtable and Glean](blocks/knowledge.md) start from information. A meeting decision can live in prose, a linked record, a filtered view or a search result. A project dashboard built from existing records changes as the underlying work changes. A copied template can evolve independently. Search adds another clock, governed by indexing, permissions and whether anyone has corrected the source.

The [builder comparison](experience/builders.md#8-the-journey-side-by-side) follows a client approval app through Retool, Appsmith, Lovable and Replit. A useful test comes after a successful release. Roll back the interface and inspect an approval someone already wrote to the database. Then transfer the app and check who owns the connection. The [extension comparison](experience/builders.md#7-extension-marketplaces-shipping-the-same-feature-as-a-package) asks how those responsibilities change when the same feature ships through VS Code or Raycast to many installations.

## Delegating work

### What does “this campaign” mean?

[Claude, ChatGPT, Perplexity Computer, Manus and Genspark](experience/agent-workspaces.md) provide several ways to bring material into a conversation. A selected passage, an attachment, a project, a visible browser page and a live record reached through a tool can all plausibly be “this.” The public material reviewed gives no general rule across these products for resolving the phrase alone.

There are three points at which the answer can change.

1. **At selection.** A user sees a filtered table. The host can supply a selection, a page, or text about the page. A tool may be able to query far more than the visible rows. The [MCP and app study](systems/connections.md#52-selected-record-context) separates visible context, arguments sent to a tool and access granted by the account.
2. **At scheduling.** A colleague asks for the update every Monday. [Suite agents](systems/suite-agents.md#81-three-identity-models-for-the-same-request) run in several identities, including the person triggering the work, the maker of a flow and an agent with its own account. A successful manual run says little about what a recurring run can see after a staff change.
3. **At delivery.** A browser session may already be signed in. [Grok Bot](systems/grok-bot.md) illustrates how separate screens can share files and browser state. The destination selected in the application, the account receiving the trigger and the person reviewing a message can all differ.

### What shows up in the morning?

A queue of exceptions, a conversation with a coworker, a diagram of a run and a board of assignments offer different ways to supervise the same recurring job.

- [Duvo, Gumloop, Lindy and Relevance AI](systems/ai-coworkers.md) illustrate the range. Duvo connects a versioned operating procedure with individual cases. Gumloop exposes the trigger and flow. Lindy puts much of the interaction in communication tools. Relevance AI makes relationships between workers visible on a canvas. The study follows who teaches, approves, repairs and eventually takes over each job.
- [Paperclip and direct session controls](fieldwork/agent-teams.md) differ most when a person comes back after several hours. A board can explain which role owns a task and why it woke up. A live session can show the exact command awaiting permission. Paperclip can record subscription-backed use at zero dollars even as it consumes the provider’s allowance. A budget and the ability to keep working can diverge.
- [OpenClaw, Hermes and Pi](systems/personal-agents.md) expose more of the host, memory, skills and scheduling. The [provider comparison](systems/personal-agents.md#62-matrix) separates running an installed client, calling an SDK, using a subscription and paying with an API key. Technical access and published permission are checked separately.

## When work stops halfway through

Consider a webhook that starts enrichment for twenty contacts. A reviewer approves the results. The CRM accepts a write, but the worker loses its connection before recording success. Someone fixes the workflow while it is stopped.

| Question at recovery | What the products expose |
| --- | --- |
| Which input failed? | [n8n, Make, Zapier and Activepieces](systems/visual-automation.md) expose different units of work. Inspecting one failed node can conceal a batch of items that will pass through it again. Pinned test data can reproduce an input even after the live record changes. |
| Which version will retry? | [n8n offers the original or currently saved workflow](systems/visual-automation.md#73-which-version-does-recovery-run-against). A saved edit can differ from the published version. Make distinguishes retrying selected failures from resolving them with edits. Activepieces offers a fresh run on the latest version using the original trigger data. |
| What if the run was waiting for a human? | In the [graph implementations examined](systems/agent-graphs.md#73-pinning-versus-latest-code), Sim, Dify and Langflow preserve graph state or a version for the paused execution. LangGraph can apply updated code to an existing thread. A change to a node name can matter to an old checkpoint. |
| Did the CRM already change? | The [crash comparison](systems/durable-work.md#4-journey-b-crash-after-an-external-side-effect) traces Temporal, Trigger.dev, Inngest and Windmill. A local record of completed steps can end just before the write the CRM accepted. The external record or a request identifier may be the only way to distinguish the two outcomes. |
| Can the operator leave the platform? | [Migration accounts and export formats](fieldwork/automation-exits.md) separate the workflow definition from connected accounts, waiting timers, prior actions and history. Recreating a schedule can run it alongside its predecessor. |

The same incident has two independent timelines. One follows the program and its checkpoints. The other follows the customer record. Even a perfectly preserved program can resume with an old email address, an exhausted budget or a refund that someone has already issued. The detailed studies distinguish the evidence a reviewer can see from what the runtime can reconstruct.

## The laptop, the phone and the server

“Continue on my phone” can describe several experiences. The practical difference appears when the laptop lid closes.

- **Watch a running process elsewhere.** A phone can reconnect to a host that kept running. [T3 Code, Multica and OpenCode](systems/remote-clients.md) differ in where they store conversations, who reaches out to whom and what a client can recover after a disconnect.
- **Move the work.** T3 Code’s [machine handoff](systems/remote-clients.md#7-journey-d-move-the-work-to-another-machine) moves an idle thread with Git changes, including unpushed work. The original becomes read-only. Ignored files such as a local environment file stay behind. Pointing a Multica issue at another daemon preserves the central assignment without carrying the entire local coding session with it.
- **Keep editing offline.** The [local-first study](systems/local-first.md) compares conflicted files, property-level changes and collaborative documents, then examines sync engines, Electron, Tauri, React, shadcn, Solid, Go and Rust. [Linear’s engineering history](experience/linear.md#15-engineering-sync-storage-rendering-performance) connects local storage and queued edits to visible behavior when a connection returns.
- **Resume an execution environment.** The [sandbox study](systems/sandboxes.md) tracks memory, disk, browser login, preview URLs, artifacts and billing separately. E2B can pause memory and disk. Docker can move filesystem state between environments. A Browserbase context can retain a login for another session while the page the person was watching has disappeared.

Self-hosting adds a longer timeline. [n8n’s queue architecture](systems/visual-automation.md#32-self-host-architecture) separates work distribution from stored execution data. [The operating study](fieldwork/self-hosting.md) follows what fills the disk, what an upgrade changes and which backups restore which service. A Coolify backup and a backup of each application it manages cover different losses. Daytona’s 2026 change in source availability also shows why the license on a historic release and the availability of the current production system need separate dates.

## Find and win work

A consultant is both an adviser to one company and a buyer for another. She downloads a guide, replies from an alias and books a call with a colleague of the original sender. This single lead exercises four different definitions of identity.

1. **Find a company.** [Clay, Apollo, Sales Navigator, Firecrawl and Apify](blocks/prospecting.md) cover discovery, retrieval and enrichment. In a [waterfall](blocks/prospecting.md#3-contact-enrichment-what-a-waterfall-actually-does), a provider’s success can stop the search. If the starting domain belongs to the wrong company, a verified mailbox can still reach the wrong buyer. Costs accrue at different steps, so a credit price alone says little about the cost per usable contact.
2. **Remember the relationship.** [Attio, HubSpot, Twenty and Pipedrive](blocks/crm.md#1-one-person-several-companies) represent the consultant differently. HubSpot offers several company associations with a primary one. Attio can add a custom multi-value relationship. Twenty can represent the affiliation as its own record. Those choices affect where the next email appears and what a merge can destroy.
3. **Stop chasing someone who answered.** The [forms and messaging study](blocks/messaging.md) follows Tally and Typeform into sales and lifecycle tools. [Reply, booking and unsubscribe rules](blocks/messaging.md#5-replies-and-stop-conditions) vary even within one sequence. In Close an unsubscribe skips email steps while calls and tasks can continue. In HubSpot the route used to book and the identity of the host can determine whether a meeting ends outreach.
4. **Turn the call into a commitment.** [Calendly, Cal.com, Google Calendar, Granola, Fathom and peers](blocks/meetings.md) show how a booking can change hosts, times or attendance. A calendar invite, private note, transcript and follow-up are separate records. The study traces who can correct each and where a correction stops.

To follow the lead beyond the first sale, compare [renewals](blocks/crm.md#7-renewal) with [lifecycle segmentation](blocks/messaging.md#8-lifecycle-segmentation-after-the-deal). The same person can be a current customer for one service and an active prospect for another.

## Deliver and get paid

An agency sells a workshop, a bilingual playbook and three months of support. The client brings its own file store and asks for a shared portal. What counts as a project depends on which part of the agreement the team is trying to manage.

| Moment | What changes hands |
| --- | --- |
| The deal closes | In [Productive, Teamwork, Basecamp and ManyRequests](blocks/agency-delivery.md#the-handoff-chain), the starting point can be a services budget, a project, a shared space or a request created by checkout. Later differences in capacity planning, retainer rollover and margin reporting follow from that starting point. |
| A contractor joins | [Ashby, Deel, Rippling, Google Workspace and 1Password](blocks/people.md) separate a hiring record, a signed engagement, an account and access to client material. The reverse journey includes transferring ownership while the departing person’s account still exists. |
| The client requests a change | [Drive, Dropbox, Frame.io, PandaDoc and DocuSign](blocks/documents.md) distinguish comments on a particular version, a link showing the latest version, internal approval, signature order and evidence of completion. A reviewer returning through the original link may now see a different cut. |
| The workshop becomes a repeatable service | [Miro, Scribe, Tango, Loom, Trainual, Process Street and learning platforms](blocks/client-learning.md) carry different parts of a process from discovery to a lesson and an assignment. A [second language](blocks/client-learning.md#6-multilingual-delivery) and [private client variants](blocks/client-learning.md#4-per-client-notes-and-variants) create independent maintenance work when the source software changes. |
| Cash arrives | [Fakturoid, ABRA Flexi, Stripe, Xero and QuickBooks](blocks/money.md) follow the invoice, the customer payment, the payout and the bank entry. A Czech QR transfer can carry a matching reference. A card payout can combine several payments, fees and reversals. The number of bank entries need not match the number of sales. |
| A happy client offers a quote | [Senja and Testimonial](blocks/customer-proof.md) expose collection, verification, approval and placement. Senja documents a combination of automatic approval and widget population that can surface private feedback. Later withdrawal has different effects on a live widget, a screenshot in the CMS and a sent newsletter. |

One disagreement runs through the [agency accounts](fieldwork/operator-reports.md#whose-project-system-wins). Consolidation appeals to the operator who has to reconcile time, requests and payment. The client may already require its own review tool. A portal can centralize an agency’s view even when both parties still work in several systems.

## Launch a campaign

A single approved case study becomes a landing page, newsletter, social post and paid campaign. The creative can stay almost identical while the meaning of “draft” changes at every destination.

**On owned channels**, the [publishing study](blocks/publishing.md) follows Framer, Webflow, Buffer, Typefully and beehiiv through localization, client review, scheduling, failure and indexing. A staged site, a queued social item and a newsletter draft each have their own release action. A corrected page may be live while the search result and links shared earlier still describe the old offer.

**On paid channels**, the [advertising study](blocks/advertising.md) translates a brief into campaigns, ad sets, asset groups, creatives and budgets. The [draft comparison](blocks/advertising.md#2-where-a-draft-can-live) is especially concrete.

- Meta’s documented MCP creation path produces paused objects with real identifiers. Activation is a separate action.
- A Google Ads validation request can check a proposed change without leaving anything for a colleague to open. A paused Performance Max campaign persists.
- LinkedIn exposes draft states and can defer validation. Approval of a draft can therefore precede a failure at activation.

Smartly and Motion provide additional ways to coordinate work and examine creative results. The native platforms remain important for investigating what an operator could actually preview, fund, pause or attribute.

**In the client report**, [PostHog, Plausible, Umami, Canny, Metabase and Data Studio](blocks/insights.md) connect visitor identity, events, feedback and dashboards. Compare a platform’s attributed sign-up, a product’s activated account and the CRM’s won deal. One buyer may appear on three different dates. A dashboard shared with the client also has its own access rules, independent of how the underlying records were collected.

## Support and ship

A customer reports a recurring error. The inbox acknowledges it immediately, an agent opens a pull request, a reviewer approves a preview and the production release is subsequently reversed. Which part of the interaction is complete?

- [Plain, Front, Chatwoot, Help Scout and Fin](blocks/support.md) distinguish routing, collision between responders, escalation, [service-level clocks](blocks/support.md#6-sla) and [reopening](blocks/support.md#7-reopen). In Plain an AI reply can appear in the conversation while a human response target still runs.
- [The December issue-to-agent investigation](fieldwork/issue-to-agent.md) separates shipped Sentry and Linear features from previews and announcements. It traces what the coding agent receives, where execution happens and what a human reviewer can see. A local agent in Linear Workbench depends on the local machine being available.
- [The software delivery study](blocks/software-delivery.md) follows the rest of the incident through GitHub, Vercel, Sentry and incident.io. A branch preview can move after review. A deployment rollback can restore an application version while leaving a database change intact. Merging a fix, releasing it, observing recovery and telling the customer each create different evidence.

A useful comparison is the [document review journey](blocks/documents.md#3-changes-after-sending). A preview link following the tip of a branch and a video link following the latest cut have the same ambiguity. The person approving version one can return to the same URL and see version two.

## What changed after checking the reports

The [X field notes](fieldwork/operator-reports.md) preserve dated accounts and disagreements. Four deeper investigations test the claims against documentation, code, issue reports and reporting.

| Starting observation | What the follow-up established | What remains uncertain |
| --- | --- | --- |
| A small team replaced an automation service with scripts. | [Leaving an automation platform](fieldwork/automation-exits.md) separates retiring unused jobs, moving a narrow job to a server and rebuilding running workflows. Relay.app’s September shutdown provides a forced-exit case. | Individual savings claims lack a common workload and a consistent price for maintenance. |
| Execution history filled a server. | [Operating self-hosted tools](fieldwork/self-hosting.md) identifies which records n8n saves and prunes, then checks upgrades, backup coverage and licensing in other projects. | Retention settings explain a plausible mechanism. The reported outage has no public incident log. |
| A solo user found an agent organization excessive. | [Agent teams](fieldwork/agent-teams.md#7-solo-overhead-compared-with-supervising-roles) compares recurring wakes, role setup and approvals with directly steering sessions. | The point at which supervision saves someone time depends on how much work continues unattended. |
| A tracker absorbed a custom coding shortcut. | [Issue to agent](fieldwork/issue-to-agent.md#4-displaced-scripts-and-workflows) checks the release state and the exact local and hosted paths available that week. | One account of a displaced shortcut gives no estimate of wider migration. |

## Evidence and limits

The 37 studies are a snapshot of public material available on **13 December 2026**. The brief draws on the Snowblocks project description and recurring jobs from a small agency launch and ongoing operations. Examples combine those jobs into fictional journeys. The chapters omit internal customer records, planning notes and account details.

Selection favored products with a substantial user community, documented workflows or a particularly instructive interaction. For open-source comparisons, chapters check project activity, adoption signals, license terms and relevant implementation details where available. Several widely used products have source-available licenses, commercial components or historical open releases. Their presence here does not imply that the current service can be reproduced under an open-source license. Discontinued products appear where a shutdown or migration is the subject.

**How to weigh a claim**

- A help article describes a supported path. An API reference can show additional states or narrower controls. A release announcement may describe a preview. Product-specific chapters mark conflicts and unknowns.
- Source code helps explain the mechanics of a particular version. Links to moving branches can change. Hosted editions can differ from public code. The journeys reconstruct documented behavior and do not constitute a hands-on test of every product or plan.
- Practitioner evidence centers on **13 March to 13 December 2026**, with extra attention to the last three months. The X collection covers 26 searches. Its 60 selected posts are leads from a self-selected, largely English-speaking sample. Likes, stars and individual bills cannot establish market share or customer satisfaction.
- Some support sites, forums and pricing pages blocked access. Chapters identify gaps, excerpts and secondary reporting where used. Price, plan, license and availability claims deserve a fresh check before a purchase or deployment.

Each study owns a particular question. For example, the Linear chapter covers interaction and sync, the December investigation covers the handoff to an agent, and the delivery chapter follows the change into production. The same product appears in all three because the evidence needed to answer each question is different.
