# Relationships: from inbox to deal in Attio and its neighbours

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter traces how a relationship moves from an email or meeting to a record, a list entry and a deal in Attio, and compares the same path in Pipedrive, folk, Twenty and a set of AI-native CRMs. It covers deals with several companies or owners, neglected deals, follow-ups, the line between tasks and automation, external MCP access and the exit path. Evidence comes from public product pages, changelogs, developer docs, pricing pages, press releases and a small number of practitioner accounts. No account was used.

Labels used below:

- **Documented**: stated in current official docs, changelog, pricing or press material.
- **Demonstrated**: shown in a public walkthrough or a dated hands-on test by a third party.
- **Operator-reported**: a partner, consultant or customer describing their own deployment.
- **Inference**: a conclusion drawn here from documented facts.
- **Unknown**: not settled by public material.
- **Plan-specific**: true only on some tiers.

Dates are event dates on the source page unless noted. Several Attio and folk changelog pages carry no separate "updated" stamp, so a page could have been edited after its listed date. Attio's pricing page rendered in euros from the research location, so its prices are given as shown.

## The field in December 2026

Attio's December is busy. Its "Encore" launch week [opened on 14 December](https://attio.com/encore) with **Rules**, which enforce required fields and valid value combinations "on every update, from people, workflows, and agents", live for objects on Pro and above. The 15 December launch is an "AI FDE" that designs objects, attributes, relationships and views from a description of the business, "live today in Ask Attio and through MCP, Claude and ChatGPT". Three more launches are scheduled for 16 to 18 December and were not yet visible when this chapter was written.

The autumn before that set the frame. On 1 October Attio announced an ["architecture for agentic revenue"](https://releasebot.io/updates/attio) with a SQL engine, a read-only Postgres-compatible data connector, "Agent Scale" and Activities in beta. Releasebot mirrors the announcement, and Attio's [architecture page](https://attio.com/architecture) argues that agents need scale, context, an interface, common languages and narrower permissions that existing systems of record lack. [Activities](https://attio.com/changelog/2026/activities) followed on 29 October as structured records for support tickets, social DMs and product events, and on 30 November Attio shipped [record summaries](https://attio.com/changelog/2026/record-summaries), [error paths in workflows](https://attio.com/changelog/2026/workflows-to-trust) and [unique matching attributes on People and Companies](https://attio.com/changelog/2026/changelog-november-30-2026).

The neighbours moved in the same direction from different starting points:

- **Pipedrive** launched a [native MCP server on 30 June 2026](https://www.pipedrive.com/en/newsroom/pipedrive-launches-native-mcp-server-bringing-crm-workflows-directly-into-ai-assistants) on all plans and made [Nova, its meeting assistant, generally available on 16 September](https://www.pipedrive.com/en/newsroom/pipedrive-launches-nova-to-turn-sales-meetings-into-crm-intelligence) at no extra cost. On 15 December it published [G2 research it commissioned](https://www.pipedrive.com/en/newsroom/why-do-sellers-still-copy-ai-notes-into-crm) on why sellers still copy AI notes into the CRM.
- **folk** opened a [remote MCP server in open beta on 1 July](https://developer.folk.app/changelog), then added bulk writes, enrichment, views, campaigns and dashboards to it through November, and repositioned on 6 November as ["the CRM for the agent era"](https://www.folk.app/changelog/crm-for-agents).
- **Twenty** shipped [fifteen tagged releases between 5 November and 7 December](https://github.com/twentyhq/twenty/releases), most of them centred on an AI chat with approval cards, an "inbox" for agent messages, a call recorder and row-level permissions.
- **AI-native entrants**: Day AI [announced general availability and a $20M Series A](https://pulse2.com/day-ai-20-million-series-a/) on 2 February 2026. Lightfield [announced a $47M Series A](https://pulse2.com/lightfield-raises-47-million-series-a-to-build-ai-native-crm-for-companies-using-agents/) around 9 to 11 September 2026.

## How each product shapes the same relationship

| | Attio | Pipedrive | folk | Twenty |
|---|---|---|---|---|
| Entry point | Records self-build from synced email and calendar | Leads Inbox, then convert to deal | Contacts in groups, enriched from LinkedIn, email, WhatsApp | Email and calendar sync, CSV, API |
| Deal shape | Deal object, off by default, plus lists | Deal with one person, one organization, participants | Deals on Premium as custom objects | Opportunities object |
| Owner | One required deal owner | One owner, plus followers | Unknown from public docs | Unknown from public docs |
| Stale signal | Company or person "Last interaction" in workflows | Per-stage rotting on deals, account-wide rotting on leads | Follow-up Assistant flags quiet conversations | No native signal found |
| MCP | Hosted, OAuth, all plans, SQL tool on top tier | Hosted, OAuth, all plans, admin kill switch | Hosted, open beta, all plans, no deletes | Per-workspace endpoint, OAuth or API key, cloud and self-hosted |
| Exit path | Workspace export, API, read-only Postgres connector (top tier) | API, filter exports | API on Premium, MCP | AGPL self-host, CSV, CLI export |

Sources for each cell appear in the sections that follow.

## Inbox to record to list to deal

### Attio

Attio's free tier promises a workspace that ["self-builds from email and calendar"](https://attio.com/pricing). People and companies are created from synced mail, and on 30 November Attio said its [email classification and summaries now run on a new open-weight model](https://attio.com/changelog/2026/changelog-november-30-2026) with accuracy "past 90%" (documented claim, no public method). On 29 October the in-app [inbox was rebuilt](https://attio.com/changelog/2026/your-new-inbox) as a notification inbox with an "Action needed" view. It is a work queue for the user, separate from the mail feed.

The deal step has two moving parts. The [Deal object is "disabled by default"](https://docs.attio.com/docs/standard-objects/standard-objects-deals) and only an admin can switch it on. Separately, [lists hold "entries", each corresponding to a single record](https://docs.attio.com/docs/objects-and-lists), and model a process. A team can therefore run a pipeline as a list of companies with no Deal object at all, or as Deal records, or as a list of deals with extra list-only attributes. This flexibility is the most common caveat in third-party comparisons. An [independent comparison from July 2026](https://www.automationjinn.com/blog/attio-vs-pipedrive) summarises r/CRM threads as "Pipedrive to start simple, Attio to grow into", with the caveat that Attio's data model must be designed up front (secondhand summary of community threads).

Email reaches the deal through linked records. Since [14 January 2026](https://attio.com/changelog/2026/emails-on-deals-and-custom-objects) emails appear on Deals and custom objects, pulled in by linked company domains or by the addresses of linked people. A deal with no linked company or person therefore shows no mail (inference).

### Pipedrive

Pipedrive keeps unqualified demand out of the pipeline. The [Leads Inbox](https://support.pipedrive.com/en/article/leads-inbox.md) holds leads that "must always be linked to a person or organization", and a lead is archived or converted to a deal from its detail panel. In September and October Pipedrive added lead archive reasons, lead rotting and activity custom fields. A Pipedrive partner [tested them on 21 October](https://metawork.studio/post/whats-new-in-pipedrive-autumn-2026/) and found that a mandatory archive reason "rejects every integration and Make scenario that archives leads without sending a reason" with a 400 error, leaving the lead open (demonstrated by an operator that sells a competing MCP connector).

Nova closes the meeting-to-deal gap inside the product. It briefs before a call, records through a desktop app or a visible notetaker in Meet, Zoom and Teams, then proposes deal stage, value and close date changes that the rep must [review, edit and approve](https://www.pipedrive.com/en/newsroom/pipedrive-launches-nova-to-turn-sales-meetings-into-crm-intelligence) before they are written.

### folk

folk starts from contacts in groups. Its [3 December changelog](https://www.folk.app/changelog) added a single Records page for all people and companies. Interactions now span email, calendar, WhatsApp and phone calls: the [developer changelog](https://developer.folk.app/changelog) shows recorded calls appearing as interactions from 15 September, with diarised transcripts "when the workspace's interaction privacy rules allow it", and one interactions endpoint that filters past and upcoming items by type from 29 September. Deals are a Premium feature. The [pricing page](https://www.folk.app/pricing) lists "Custom objects & Deals" under Premium ($48 per user per month, annual) while Standard ($24) has "pipeline management" over groups (plan-specific).

### Twenty

In Twenty, "inbox" now means agent and team messaging. v2.66.2 (3 December) [renamed the agent chat objects to the inbox prefix](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.66.2), v2.67.0 dropped the inbox view type as a breaking change, and v2.70.0 (7 December) [added "attention reasons, need and decision"](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.70.0) to the inbox. The call recorder posts recaps into it, and v2.63.0 added [WhatsApp as a connected app](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.63.0) that syncs selected conversations to People. On 7 December records still arrive from mail and calendar sync, and triage moves to a chat-like inbox where the assistant asks for decisions (documented in release notes, product behaviour not observed).

### AI-native entrants

Lightfield says it "automatically ingests interactions from email, calendars, calls, Slack and LinkedIn" and links them to people, deals and accounts, building what it calls a "business world model" ([Series A coverage, September 2026](https://pulse2.com/lightfield-raises-47-million-series-a-to-build-ai-native-crm-for-companies-using-agents/)). Its [home page](https://lightfield.app/) shows a deal-review skill that tells the agent to "read the deal, not the fields" and judge from the last three interactions. Day AI positions a ["context graph and agent control plane"](https://day.ai/) in which named agents report to a person. Both remove the manual list-to-deal step by design. Neither publishes a detailed data model, so how they handle a deal that spans several companies is unknown.

## Several companies and several owners on one deal

This is where the products diverge most, and where public docs are thinnest.

**Attio** documents a [required "Deal owner" of type actor reference](https://docs.attio.com/docs/standard-objects/standard-objects-deals), which names one workspace member. Co-ownership is not modelled by the standard attribute. The company link has a documentation inconsistency: the Deals page lists `associated_company`, while the [Companies page](https://docs.attio.com/docs/standard-objects/standard-objects-companies.md) describes its inverse as `Deal -> associated_companies`. Whether a standard deal accepts several companies is therefore unknown from public docs. Record references expose an [`is_multiselect` property](https://docs.attio.com/rest-api/attribute-types/attribute-types-record-reference.md), so a workspace can add its own many-to-many "Partner companies" attribute (documented capability, configuration not verified). Tasks are more flexible: the [create-task endpoint](https://docs.attio.com/rest-api/endpoint-reference/tasks/create-a-task.md) takes arrays of `linked_records` and `assignees`, so one follow-up can attach to a deal and both companies and go to two people.

**Pipedrive** keeps one owner, one linked person and one linked organization on a deal. The [Deals API](https://developers.pipedrive.com/docs/api/v1/Deals) exposes `person_id`, `org_id` and the owning user, plus separate endpoints for participants (additional people) and followers (additional users). A second company, such as a reseller or a parent group, has no standard slot (inference from the API schema).

**folk** and **Twenty** publish no deal-specific ownership rules in the pages reviewed. Twenty's November releases moved to [row-level permission rules](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.61.0), which bear on split ownership without defining it.

Two operator accounts show what multi-company reality does to these models. A European school-software vendor moving from Pipedrive to Attio found ["eleven organisations held several school IDs in one field"](https://www.craftt.io/case-studies/european-school-platform), making nine IDs belong to two schools at once, and dozens of schools shared a municipal website host that clashed with Attio's unique domain rule. A staffing consultancy split operational placements into their own object so they would not sit inside the sales deal ([Craftt, May 2026](https://www.craftt.io/case-studies/keenan-reid-strategies)). Both case studies come from an Attio implementation partner.

## Neglected deals and follow-ups

### Pipedrive's rotting is explicit and leaky

Pipedrive's [Rotting feature](https://support.pipedrive.com/en/article/the-rotting-feature.md) turns a deal tile red after a per-stage number of inactive days. Three details matter for anyone copying it:

- The clock runs from the deal's last updated time, and email actions can reset it while the deal "might appear untouched in the changelog or stage view".
- It "disregards the next activity date", so a deal with a meeting booked next month still rots. Pipedrive's advice is more pipelines or stages.
- A rotten deal recovers when someone schedules an activity or edits any field, so a cosmetic edit clears the flag.

Lead rotting, added in October, uses one threshold per account. The partner test above found on 21 October that lead records "did not expose any rotting value" through the API, so the flag is visible in the UI and invisible to automations and MCP (demonstrated by an operator).

### Attio relies on interaction dates and workflows

Attio has no rotting toggle on deals in the material reviewed. Its own [help guide on closed-lost deals](https://attio.com/help/reference/how-to-guides/re-engage-closed-lost-deals-with-sequences.md) recommends a weekly workflow that finds open deals where "the Associated company's Last interaction is more than 30 days ago", marks them lost with the reason "Went quiet", and leaves alone "any deals with no associated company or no Last interaction". A third-party automation template states the gap directly: [Attio "exposes last-interaction on people and companies but not on deals"](https://www.usecarly.com/workflows/templates/weekly-digest-of-attio-deals-that-have-gone-quiet/).

Two exception paths follow (inference). A company with one active and one neglected deal shares a single Last interaction date, so frequent activity on the first can keep the second from tripping the rule. A deal never linked to a company is excluded by design, which is exactly the deal most likely to be forgotten.

Attio's newer pieces narrow the gap from other directions. The 14 December [Rules](https://attio.com/encore) can require fields as deals move stages. [Record summaries](https://attio.com/changelog/2026/record-summaries) state "the next step to close" for a deal. The [Action needed inbox](https://attio.com/changelog/2026/your-new-inbox) surfaces items waiting on a user. Ask Attio can ["update a stalled deal"](https://attio.com/changelog/2026/ask-attio-to-take-action) and shows the action before running it. None of these is documented as a time-based staleness flag.

### folk and AI-native tools flag the conversation

folk's [AI Follow-ups](https://www.folk.app/changelog/ai-follow-ups) (January 2025) scan inbox and calendar for leads to follow up and draft a reply in the user's style. An [August 2025 update](https://www.folk.app/changelog/ai-follow-ups-are-getting-more-powerful) claimed 3x more detected opportunities, WhatsApp coverage and contacts outside groups. The current [pricing page](https://www.folk.app/pricing) includes the Follow-up Assistant on every plan. The unit of neglect here is the quiet conversation, which can sit outside any deal.

Lightfield's agents "flag deals at risk" and draft meeting follow-ups from the timeline ([home page](https://lightfield.app/)). Day AI customers quoted on its site describe agents that act after every meeting. These are vendor claims with no public test.

### How much sellers trust automatic updates

Pipedrive's 15 December release reports G2 interviews with 113 sellers recruited in September 2026, mostly solo or on teams of up to ten. Among 61 using AI meeting capture, [67% still copy its output into the CRM by hand and 18% have an automated AI-to-CRM workflow](https://www.pipedrive.com/en/newsroom/why-do-sellers-still-copy-ai-notes-into-crm). 72% want high human review and sign-off. The sample is small, the interviews were AI-conducted, the research was paid for by a vendor selling a review-first assistant, and G2's own note says the results are not statistically representative.

## Tasks versus automation

The four products split work between a person's task list and a rule engine in different places.

**Attio** has first-class tasks and a workflow builder that now carries agents. The [June 2026 Workflows](https://attio.com/changelog/2026/the-new-workflows) build an automation from a description and plug in Notion, Linear and other tools as blocks or through MCP. September added [workflow history and an agent log](https://attio.com/changelog/2026/workflow-history-and-agent-log) showing tools called, records changed and credits used, plus a [call-ended trigger and round robin across a team](https://releasebot.io/updates/attio) so a follow-up task lands with the right rep. On 30 November any block can [continue on error along a chosen path](https://attio.com/changelog/2026/workflows-to-trust), and [archiving a workflow now cancels runs in flight](https://attio.com/changelog/2026/changelog-november-30-2026). Workflows are metered in workspace credits (250 on Free, 1,500 Plus, 10,000 Pro, 20,000 Ultra) per the [pricing page](https://attio.com/pricing) (plan-specific).

**Pipedrive** addressed the classic failure where automations die with their owner. Per the partner roundup, September changes let global admins edit any automation without taking ownership, show admins which automations a departing user owns and let them transfer them, and since August show on an activity that an automation created it ([metawork, autumn 2026](https://metawork.studio/post/whats-new-in-pipedrive-autumn-2026/), operator summary of Pipedrive product updates).

**folk** moved reminders into tasks. [Tasks became generally available on the API and MCP on 13 August](https://developer.folk.app/changelog), and reminders endpoints "will be removed on February 13, 2027". A [3 September changelog](https://www.folk.app/changelog) added ways to automate and repeat tasks. Sequences and Zapier or Make apps require Premium.

**Twenty** renamed its Workflows sidebar folder to Automations in [v2.64.1](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.64.1), added an [MCP tool workflow step](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.58.0), and built a batch approval flow into AI chat in [v2.67.0](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.67.0): the agent proposes up to 20 related approvals together and "nothing runs until every request is answered". [Pricing](https://twenty.com/pricing) meters automation in workspace credits, where one credit covers 10,000 workflow steps.

A consistent pattern runs across all four (inference). The rep-facing object is a task or an approval card. The engine behind it is a workflow that creates those tasks. Agent actions land as either a proposed change awaiting approval or a logged run with an audit trail.

## External MCP access

All four incumbents now ship a hosted MCP server. They differ on write safety, deletion, bulk limits and admin control.

**Attio** runs one hosted endpoint at `mcp.attio.com/mcp` with OAuth as the user ([docs](https://docs.attio.com/mcp/overview)). Read tools are auto-approved and writes "request user confirmation" through MCP safety annotations, which depends on the client honouring them (inference). Tools cover records, lists and list entries, notes, tasks, meetings, call recordings, emails, views, comments, activities, reporting and an `update-data-model` tool whose changes "apply together, or none do". `merge-records` exists. Record deletion is absent from the tool list, while tasks, views and comments can be deleted. Per-workspace rate limits are published by tier: 100 reads and 25 writes per second, one data-model change per second, 2 SQL queries per second. The SQL tool is "not available on every billing plan", and the [pricing page](https://attio.com/pricing) places "Query in SQL with API or MCP" on Ultra (€850 a month including five seats, annual). The 1 October post placed the same feature on "Enterprise", so tier naming has shifted (plan-specific). On 17 November Attio [relaunched its ChatGPT plugin](https://attio.com/changelog/2026/attio-in-chatgpt) with built-in sales skills and actionable widgets.

**Pipedrive** says its server is ["built and maintained by Pipedrive"](https://www.pipedrive.com/en/newsroom/pipedrive-launches-native-mcp-server-bringing-crm-workflows-directly-into-ai-assistants), follows user permissions and records every action in change logs. It is listed as an official connector in Claude and ChatGPT and ships "Skills" for prompts such as "what is slipping" ([MCP page](https://www.pipedrive.com/en/features/mcp-server)). In September assistants gained lead and product tools, and admins gained a company setting that "blocks new connections and removes existing ones" ([partner roundup](https://metawork.studio/post/whats-new-in-pipedrive-autumn-2026/)). The tool list itself was not found in public docs.

**folk**'s server [exposes "all the operations already available in the REST API"](https://developer.folk.app/changelog) and was still in open beta at its last dated mention. Its changelog is unusually specific about agent edge cases. Bulk tools take at most 100 records, process each record on its own, and return only `id`, `status` and `error`. "Records cannot be deleted through the MCP", nor can views or dashboards. Single-record tools are deprecated with removal on 16 April 2027, under a stated policy of at least six months between deprecation and removal. Enrichment takes up to 500 people per request and is rejected with a 402 before anything runs if credits cannot cover the maximum cost. MCP is on every plan while the REST API needs Premium ([pricing](https://www.folk.app/pricing)), so a Standard workspace can reach its data through an assistant and not through code (plan-specific).

**Twenty** serves MCP at each workspace's own URL, cloud or self-hosted, with OAuth via dynamic client registration or a static API key ([docs](https://docs.twenty.com/user-guide/ai/mcp)). It speaks MCP protocol revision 2026-07-28 and older revisions. Its record tools include `delete_records` (to trash), `restore_records` and `destroy_records` (permanent), so Twenty is the only one of the four whose MCP can permanently delete records (documented). Which tools a user sees "depends on your role".

**AI-native entrants** describe MCP as an equal surface. Lightfield says records are ["readable and writable through API, MCP and CLI interfaces"](https://pulse2.com/lightfield-raises-47-million-series-a-to-build-ai-native-crm-for-companies-using-agents/). A Day AI customer quoted on its [home page](https://day.ai/) describes connecting Claude on top and updating "everyone's agents in Day AI" by describing a change once. Neither tool list was reviewed.

Third parties fill gaps. Community Attio servers such as [kesslerio/attio-mcp-server](https://github.com/kesslerio/attio-mcp-server) use API keys, and Pipedrive partners sell connectors that claim to know which features the API enforces or hides. The Pipedrive lead-rotting gap shows why such layers exist.

## Portability and migration

### Getting data out

- **Attio** workspace exports [include a `call_recordings.csv` since 28 July](https://attio.com/changelog/2026/changelog-july-28-2026). The read-only Postgres-compatible data connector lets BI tools such as Hex, Looker or Metabase query live CRM data with credentials admins can disable or regenerate (1 October announcement), and is included once on Ultra per the pricing table. Admin-only exports sit in a "Governance add-on" (plan-specific).
- **Pipedrive** filter results export to a spreadsheet from list views such as the [Leads Inbox](https://support.pipedrive.com/en/article/leads-inbox.md). The API covers deals, participants, followers and change logs.
- **folk** offers the REST API and webhooks on Premium and above, plus MCP on all plans. It began moving data hosting to Europe on [24 September](https://www.folk.app/changelog/data-hosted-in-europe).
- **Twenty** is ["mostly licensed under the GNU Affero General Public License v3.0"](https://github.com/twentyhq/twenty/blob/main/LICENSE), with files marked `@license Enterprise` under a commercial licence. Self-hosting the core is free, cloud plans start at $9 per user per month, and v2.59.0 added a [CLI command to export workspace records to CSV](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.59.0).

### What breaks on the way in

The best public evidence on migration friction comes from two Attio partner case studies, both Pipedrive to Attio.

The school-software migration ([September 2026](https://www.craftt.io/case-studies/european-school-platform)) moved about 3,500 notes, 12,000 completed activities and 12,000 tasks in one weekend. Completed activities arrived "as backdated notes", and because "Attio will not backdate a record's creation date", original dates moved to separate fields. A first build merged three pipelines into one board and lost information, so it was rebuilt as five. Record counts matched on the first pass, yet a field census found 48 populated Pipedrive fields never mapped, ending at 134 fields. Loading people "made Attio create 339 empty companies from email domains", which were deleted before the setting was turned off.

The consultancy migration ([May 2026](https://www.craftt.io/case-studies/keenan-reid-strategies)) kept notes and stage history and rebuilt twelve reports, then returned for a second round to reproduce Pipedrive's weighted forecast from stage probabilities.

The [July comparison](https://www.automationjinn.com/blog/attio-vs-pipedrive) says Attio's Import2 partnership migrates Pipedrive accounts free on paid plans. Attio's own import page was not reviewed, so that offer is unverified here.

Twenty's churn of breaking changes is the cost of self-hosting. Between 13 November and 7 December its releases dropped the legacy workspace workflow object, removed the `NOT_STARTED` workflow run status, replaced workflow visibility with an `isPrivate` flag, and dropped the inbox view type, each flagged as a breaking change ([v2.58.0](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.58.0), [v2.62.0](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.62.0), [v2.63.0](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.63.0), [v2.67.0](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.67.0)). v2.62.0 also fixed a 2.61 regression that left members without the Applications permission with an empty sidebar. v2.57.1 corrected Claude thinking tokens billed at "roughly 1.7 times the actual Anthropic cost". Integrations built on Twenty's API need to track these notes closely (inference).

## Adoption, enthusiasm and prominence

Each figure below is the vendor's own and uses a different unit.

| Product | Figure | Unit | Source and date |
|---|---|---|---|
| Pipedrive | 105,000+ | companies using Pipedrive | [Nova release, 16 Sep 2026](https://www.pipedrive.com/en/newsroom/pipedrive-launches-nova-to-turn-sales-meetings-into-crm-intelligence) |
| Pipedrive | 100,000+ in 179 countries | companies, "trusted by" | [MCP page](https://www.pipedrive.com/en/features/mcp-server), undated |
| Attio | 35,000 | other companies using it, payment status unspecified | [Attio’s own GTM account](https://attio.com/blog/the-system-that-runs-our-gtm), updated November 2026 |
| Attio | 30,000+ | customers | [home page](https://attio.com/), read 16 Dec 2026 |
| Attio | 5,000+ | paying customers | [Series B release, 26 Aug 2025](https://www.prnewswire.com/news-releases/attio-raises-52m-series-b-to-scale-the-first-ai-native-crm-for-go-to-market-builders-302538357.html) |
| folk | 5,000+ | companies, "trusted by" | [pricing page](https://www.folk.app/pricing), read 16 Dec 2026 |
| Lightfield | 5,000+ | companies signed up since Nov 2025 | [Series A coverage, Sep 2026](https://pulse2.com/lightfield-raises-47-million-series-a-to-build-ai-native-crm-for-companies-using-agents/) |
| Twenty | 62,314 | GitHub stars | [GitHub API](https://github.com/twentyhq/twenty), 16 Dec 2026 |

Attio's figures differ in unit ("customers" against "paying customers"), so the jump from 5,000 to 30,000 cannot be read as paid growth. Twenty's stars measure developer attention and say nothing about deployed seats. Lightfield's figure counts sign-ups. Day AI published no user count in the sources reviewed. Funding is the loudest signal for the AI-native group: a $20M Series A for Day AI led by Sequoia and a $47M Series A for Lightfield led by Andreessen Horowitz. That is prominence. No independent usage data was found for any product.

Practitioner evidence of enthusiasm is thin. Migration accounts found are partner case studies. Capterra and G2 comparisons surfaced by search describe folk as simpler than Pipedrive and weaker for forecasting-heavy teams, and describe Attio as harder to set up. The underlying reviews were not read in full. One [team reports replacing Attio with its own product, Pump Up](../suites/ai-sales.md). The founders have a direct commercial interest in that claim.

A [24 November 2026 reply in a CRM migration discussion](https://www.reddit.com/r/CRM/comments/1y3cqtg/if_youve_switched_crms_at_a_team_of_10_to_50/) describes moving contacts and deals to Attio for flexibility and needing time for adoption. The original poster was building a CRM. A [June 2024 Hacker News contributor](https://news.ycombinator.com/item?id=40662606) gives a concrete reason for enthusiasm, using custom objects for contracts and invoices alongside deals. The older post says little about current onboarding.

## Emerging AI approaches

Three approaches appear across the field.

1. **Review-first assistants inside the record.** Pipedrive Nova proposes field changes for approval. Twenty's AI chat batches approval cards and shows who decided each one. Attio's Ask Attio shows the action and waits. The G2 numbers above are the public argument for this approach.
2. **The CRM as context for outside agents.** Attio's 1 October architecture, folk's "CRM for the agent era", Lightfield's "world model" and Day AI's "context graph" all describe the CRM as the store that agents read and write, through MCP, SQL or SDKs. Rate limits, bulk caps and plan gates on MCP are the practical edges of this approach.
3. **Agents that change the schema.** Attio's 15 December AI FDE, Attio's `update-data-model` MCP tool, Twenty's MCP formulas and rollups ([v2.65.0](https://github.com/twentyhq/twenty/releases/tag/twenty/v2.65.0)) and folk's view creation over MCP let an assistant build pipelines and fields. Attio's 14 December Rules arrive in the same week, which suggests vendors expect agent writes to need guard rails on data quality (inference).

## What account access would settle

- Whether an Attio standard deal accepts several companies, and how a second owner or co-owner is usually modelled in practice.
- Whether Attio's write confirmations hold in Claude, ChatGPT and Cursor, and what an audit log entry looks like for an MCP write.
- How Attio's Rules behave when an MCP write or workflow violates them, and what error reaches the agent.
- The full Pipedrive MCP tool list, whether it exposes deal rotting, and what the admin kill switch does to in-flight sessions.
- folk's deal object fields, owner model and whether the Follow-up Assistant links a quiet conversation to an open deal.
- Twenty's Opportunity fields and owner rules on a current cloud workspace, and how the inbox attention reasons appear to a rep.
- Day AI and Lightfield MCP tool lists, deletion rights and export formats.
- A full Attio workspace export, to see which interaction, task and history data leaves the product and in what shape.
