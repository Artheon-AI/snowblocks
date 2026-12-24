# How company knowledge reaches recurring work and customer replies

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter follows one path through work hubs and AI entrants. A team records a policy, decision or project fact. Something then has to carry that fact into a recurring job, such as a weekly status report or a triage pass, and into a reply a customer reads. The chapter compares how Notion, ClickUp, Superhuman Docs (formerly Coda) and Airtable handle that path. It sets them beside knowledge-layer products (Guru, Glean, Atlassian Rovo, Slackbot, Copilot in SharePoint) and the support tools that send replies (Intercom Fin, Zendesk, Dust). Four questions recur throughout. Who keeps a source current? Whose permissions an agent uses? Can a reader trace an answer to its source? What do operators do when the product falls short?

Evidence labels used below:

- **Documented**: stated in current vendor help pages, release notes or pricing pages.
- **Demonstrated**: shown in a public walkthrough, template or launch material.
- **Operator-reported**: written by practitioners, reviewers, partners or community members.
- **Inference**: my reading across sources.
- **Unknown**: could not be established from public material.
- **Plan-specific**: depends on a paid tier and can differ by workspace.

Most help pages carry no publication date. Where a page shows only a refresh date ("updated 3 weeks ago"), the event date comes from release notes or dated press coverage instead. Notion's help center and release notes loaded fully. ClickUp's help center, the Superhuman help center and the Business Wire release for ClickUp Brain² refused automated access (HTTP 403), so those claims rest on search-index excerpts of the same pages, ClickUp's own blog and dated third-party coverage. Each case is marked where it applies.

## The handoff chain every product is trying to own

The products split the path into five handoffs. Each one has a typical failure.

1. **Capture.** A decision is made in a meeting, a Slack thread or a doc comment. Notion added a "Meeting note summarized" trigger for Custom Agents on [31 July 2026](https://www.notion.com/releases) and shipped its own Notion Notetaker on [1 December 2026](https://www.notion.com/releases). ClickUp's Brain² [ingests tasks, docs, chat, sheets, meetings and whiteboards](https://clickup.com/blog/brain-2-launch/) into one "context engine". The failure here is that the decision never lands in a page anyone owns.
2. **Canonical record.** Someone has to own the page that states current policy. Verification badges (Notion, Guru) and "retired" flags (SharePoint) are the main tools. The failure is two pages that disagree, or one page that nobody re-reads after a policy change.
3. **Recurring job.** A scheduled or event-triggered agent reads the record and does the job. Notion Custom Agents and ClickUp Super Agents are the clearest cases. The failures are a job that runs with broader access than the person who reads its output, and a job that stops silently when credits run out.
4. **Customer-facing reply.** A support agent (Intercom Fin, Zendesk AI agents, Dust) drafts or sends an answer drawn from synced knowledge. The failure is a confident answer from a stale or wrong source.
5. **Correction loop.** A wrong answer should change the source. Guru's Knowledge Agents and Notion's Slack-to-wiki templates attempt this. The usual failure is a fix made in the reply that never reaches the record.

*Inference:* No single product covers all five handoffs well. Work hubs are strongest at handoffs 1 to 3. Support tools own handoff 4 and treat the hub as an upstream feed. Knowledge-layer vendors sell handoffs 2 and 5 as their reason to exist.

## Notion: scheduled agents that run on their own access

### Recurring work

Custom Agents launched in public beta with [Notion 3.3 on 24 February 2026](https://www.notion.com/releases/2026-02-24) and reached general availability on [4 May 2026](https://www.reworked.co/digital-workplace/notion-custom-agents-reach-general-availability/), when usage moved onto Notion Credits. **Documented** triggers on the [Custom Agents help page](https://www.notion.com/help/custom-agents) include recurring schedules with a timezone, Notion events (a comment added, a page added to a database, a property updated, a Notetaker meeting finished) and Slack events (a message in a channel, an emoji reaction, an @-mention). Custom Agents require the Business or Enterprise plan (**plan-specific**).

The second half of 2026 added pieces that matter for recurring operations. All are **documented** in [Notion's release notes](https://www.notion.com/releases) and the [older release page](https://www.notion.com/releases/page/2):

- 1 July (Notion 3.6): Custom Agent activity in the audit log (Enterprise only), Outlook Mail and Calendar connections, and Claude and Cursor as the first "External Agents".
- 28 August: agents can propose edits that a person approves one at a time.
- 9 September: admin controls over which models agents may use.
- 15 September (Notion 3.7): Custom Agents can call other agents as sub-agents, confirmations are required before changes in connected tools (beta), and credit and run data is exposed through the public API.
- 13 October (Notion 3.8): column-level permissions in databases "for each person or agent", an admin view of who connected each AI tool over MCP with per-person revocation, and a setting that allows only Notion-verified tools.
- 19 October: agents rebuilt to work "for up to 24 hours" with their own computer and browser, an automatic model router billed as "Frontier quality at 90% lower cost", and an AI Command Center for spend limits announced as "coming soon".

### Permissions

This is the most consequential design choice in the category. Notion's [sharing and permissions page](https://www.notion.com/help/custom-agents-sharing-and-permissions) states that "A Custom Agent responds using the agent's own access, not the permissions of the person who triggered it", and that "There are no inherited permissions from anyone (whether the creator or the user of the agent)." The same page warns that "Agent users can retrieve information from resources they lack access to." Removing a person from a page does not remove their route to it through an agent (**documented**).

Notion's mitigations are also **documented** on the [security features page](https://www.notion.com/help/custom-agents-security-features). Agents appear in each page's Share menu so access can be audited. Warnings appear when an agent is given private pages, email or calendar, or workspace-wide pages. An agent stops running if all its editors lose access to a resource. An agent with no owner stops after seven days. Agents pause before visiting a URL that was not in the prompt. The page also warns that smaller models "may be more vulnerable to prompt injection."

The prompt injection risk is not theoretical. In September 2025, researchers showed a hidden-text PDF making Notion's agent exfiltrate data through its search tool, which [Simon Willison](https://simonwillison.net/2025/Sep/19/notion-lethal-trifecta) described as the "lethal trifecta" of private data, untrusted content and outbound communication. [PromptArmor](https://www.promptarmor.com/resources/notion-ai-unpatched-data-exfiltration) reported a second path on 24 December 2025: AI document edits were saved before the user approved them, so an injected resume could leak data through an image URL even when the edit was declined. The report was first closed as non-applicable, disclosed publicly on 7 January 2026, and fixed that night according to Notion's response in the same timeline.

*Inference:* Notion's model suits recurring jobs that need a stable scope, like a weekly digest of a project database. It turns every shared agent into its own access boundary. An admin has to review the agent's scope as well as the page's sharing.

### Freshness and provenance

Notion's defence against stale knowledge is page verification. The [help page](https://www.notion.com/help/wikis-and-verified-pages) says owners can verify a page "until a specific time or indefinitely", and that when verification expires "its owner will be notified in their Notion inbox as well as via email." The [pricing page](https://www.notion.com/pricing) says the verified badge "Appears in search results and AI citations". The help page lists verification of individual pages under Business and Enterprise, while the pricing page lists "Verify any page" among Enterprise features (**plan-specific**, and the two pages disagree).

Verification ranks and labels. **Unknown:** whether a Custom Agent can be told to refuse unverified pages through a setting. No such setting is documented. Partners fill the gap with instructions. A template listed in Notion's gallery for [Knowledge Base Q&A](https://www.notion.com/en-gb/custom-agent-templates/gaw-knowledge-base-qa) claims to answer only from verified pages and to warn when a page changed after verification (**demonstrated** by a partner, not tested here).

Provenance for recurring jobs comes from the Activity tab, which the help page describes as "A log of every agent run" with its trigger, actions and errors, visible to users with Full Access. Enterprise audit logs record configuration and permission changes. Analytics chats can be exported to CSV, up to 300 chats per period (**documented**, **plan-specific**).

### Cost, adoption and a retreat from mail

The pricing page lists 1,500 "Standard" and 500 "Select" credits per Business or Enterprise seat each month, with Custom Agents you own drawing on Select credits. This differs from the GA coverage, which called credits an add-on. Consultant [Matthias Frank](https://matthiasfrank.de/en/notion-custom-agents-full-tutorial-use-cases-pricing-changes/) (page updated 14 December 2026) gives $10 per 1,000 credits. He reports that when credits run out all agents pause and missed scheduled runs are skipped, not run later (**operator-reported**). The 19 October release introduced yet another credit system that it says goes "about 10× further" with Auto routing. *Inference:* anyone modelling the cost of a recurring Notion job in December 2026 is working from three generations of pricing text.

Adoption figures are sparse and mostly company-sourced. Notion said early testers had built more than 21,000 agents at the [February launch](https://www.notion.com/blog/introducing-custom-agents). Notion's CFO wrote in January 2026 that more than half of ARR at the end of 2025 came from AI-enabled customers, as summarised by [Sacra](https://sacra.com/c/notion/). Sacra estimates ARR at about $865M in July 2026. That figure is a third-party estimate, and Sacra's own growth figures do not reconcile.

Notion withdrew from one customer-reply surface during the period. [Engadget](https://engadget.com/2201940/notion-mail-is-shutting-down) reported on 25 June 2026 that the Notion Mail app would close on 22 September. Notion's stated reason was that "As Notion agents have gotten more capable, we've seen more users hand off email workflows to them", and that "more than half of Notion Mail users manage emails without ever opening their inbox." Agent email tools that connect through Gmail keep working, according to Notion's help center as indexed in search. Email replies drafted by a Notion agent now leave through a Gmail or Outlook connection.

### Operator patterns

Two recurring workarounds appear in practitioner material. One is "one agent, one job", with "Can view" permissions to start and manual "Run agent" tests before triggers are enabled ([Frank](https://matthiasfrank.de/en/notion-custom-agents-full-tutorial-use-cases-pricing-changes/)). The other is the Slack loop shown in the [Slack ↔ Notion Assistant template](https://www.notion.com/custom-agent-templates/slack-helper) by a third-party studio. The agent answers Slack questions from a Notion wiki, and a folder emoji on a Slack message saves it back to the wiki for later answers (**demonstrated**). The template page does not describe how answers cite their source. *Inference:* an emoji save fixes capture but bypasses ownership and verification, so the wiki can absorb unreviewed Slack claims.

Mentioning a Notion agent in Slack requires a Slack admin to let all members create user groups, according to Frank's [Slack walkthrough](https://matthiasfrank.de/en/notion-updates/notion-agents-mention-a-custom-agent-in-slack/). Custom Agents can read only selected channels and post only to selected channels (**documented**).

## ClickUp: agents that behave like workspace members

ClickUp launched Super Agents in early 2026 and rebuilt its AI as Brain² on [22 June 2026](https://clickup.com/blog/brain-2-launch/). The launch post promises "RBAC, workspace isolation, audit trails. AI that respects who sees what," and connections "via MCP" to Google Drive, GitHub, Salesforce and Gmail. It gives no adoption figures. The [Super Agents page](https://clickup.com/brain/agents) shows an undated counter of "3,337,254 Tasks automated by Super Agents" and says agents "can inherit implicit access, have explicit permissions, and be given access manually", with "full audit trails for every action" (**documented** marketing claims, unit undated).

The permission model differs from Notion's. ClickUp's help center, as indexed in search, says Super Agents are treated as ClickUp users and must have access to all public locations and items in the workspace. They see private material only when someone shares it. An agent is public by default unless its creator gave it a private location or a personal connection such as Gmail. Agent memory can hold information from private locations and DMs, and agents can use that memory "including sharing that information in responses" ([Super Agent availability and limits](https://help.clickup.com/hc/en-us/articles/36926065055127-Super-Agent-availability-and-limits), [instructions, triggers and knowledge](https://help.clickup.com/hc/en-us/articles/37092796379927-Super-Agent-instructions-triggers-tools-and-knowledge)). Those pages refused direct fetch, so this is **documented** only through the search index. A user request on ClickUp's feedback board asks for [a workspace setting to make agents private by default](https://feedback.clickup.com/feature-requests/p/super-agents-add-a-workspace-level-setting-to-default-super-agents-to-private) (**operator-reported**).

Release notes from September to December 2026, collected by [Releasebot](https://releasebot.io/updates/clickup), show the recurring-work features filling in:

- 18 September (4.08): agents can be cloned or saved as templates, with "instructions, tools, knowledge, and Workspace connections" carried over.
- 20 November (4.10): HubSpot and Salesforce capabilities for Brain and Super Agents, and email-triggered Automations that launch a Super Agent. The Salesforce connection requires Business Plus or Enterprise.
- 4 December (4.11): "Live Artifacts" that "pull the latest data from ClickUp and connected apps in real time" and can be published to the web.

No item in that window covers wiki verification, page ownership or staleness. *Inference:* ClickUp is investing in agent reach and triggers ahead of source quality.

On cost, [ZenPilot](https://www.zenpilot.com/blog/clickup-brain-2-review/), a self-described ClickUp Solutions Partner, lists plans "Verified … November 2026". Brain² is included from Business at $17 per user per month. Credits are pooled per workspace, extra credits cost "$10 per 10,000", and chatting with Brain² uses none, while Super Agents do. The same review warns that Brain² "inherits whatever context you give it", so messy workspaces produce "confident wrong answers" (**operator-reported**, partner source). A team that moved from ClickUp to Linear reported slower page loads and search results mixed across tasks, docs and chat ([Cotera](https://cotera.co/articles/linear-vs-clickup-comparison), **operator-reported**). A [migration guide](https://helpcompare.com/clickup-to-notion-migration/) notes that only task rows move cleanly by CSV. Docs, comments and automations are rebuilt by hand.

## Superhuman Docs (formerly Coda): a doc tool absorbed into a mail-and-writing suite

Grammarly bought Coda in 2024, rebranded the company as Superhuman on [29 October 2025](https://www.reworked.co/collaboration-productivity/grammarly-rebrands-as-superhuman-introduces-unified-ai-suite/), and launched Superhuman Go. Reworked reported that Go "uses Coda Brain as the foundation of its agentic platform", with about 100 permission-aware agents at launch and connectors for Google Workspace, Salesforce, Outlook, Jira and Confluence.

Coda itself became Superhuman Docs on [8 July 2026](https://blog.superhuman.com/introducing-superhuman-docs/). The launch post introduces Docs AI that "lives inside your doc", opens the MCP server "for everyone", and puts AI Views and Superhuman Databases in closed beta. For Databases, "data permissions are managed separately from doc permissions." Agents were not part of the launch. The post says "you can soon build and orchestrate agents in your Docs." Coverage adds that new publishing to the Coda gallery ended the same day ([EdTech Innovation Hub](https://www.edtechinnovationhub.com/news/coda-becomes-superhuman-docs-as-ai-collaboration-features-roll-out)).

Pricing reports conflict. The launch post says "your pricing isn't changing." [PricingSaaS](https://pricingsaas.com/companies/coda/diffs/2026W29) recorded a Pro repricing in week 29 of 2026, which may apply only to new buyers (**unknown**). The Superhuman help article on the change refused automated access. In the [community thread on the rebrand](https://connect.superhuman.com/t/superhuman-docs-rebrand-question/60947?page=3), posts from 20 July to 5 August 2026 complain about the name and report clients confused by a new login prompt asking for "your work or school email". A staff member replied that the login issue was fixed (**operator-reported**).

*Inference:* the knowledge-to-reply path in this suite runs through the email client and Go, with Docs as one source among connectors. That places Superhuman closer to the customer-reply end of the chain than Notion after Notion Mail closed.

## Airtable: user-scoped AI inside an operations database, under a new owner

Airtable's Omni assistant is available on "All plan types" and mirrors the user's own permissions, according to the [Omni help article](https://support.airtable.com/articles/1744327578-using-omni-ai-in-airtable). It can analyse data and create tables, fields, records, interfaces, dashboards and automations, and it can undo its own changes. It cannot create views or export files. Workspace owners can turn Airtable AI off for every base (**documented**). The page shows model additions dated 10 and 25 November 2026.

Ownership changed mid-period. Bending Spoons agreed on [4 August 2026](https://techcrunch.com/2026/08/04/bending-spoons-to-buy-airtable-for-1-28b) to buy Airtable for an enterprise value of $1.285 billion, and Airtable's [newsroom](https://www.airtable.com/newsroom/airtable-joins-bending-spoons) announced the deal closed on 4 September 2026. Bending Spoons' CEO said it would invest "heavily in Airtable's product, customer support, and go-to-market capabilities." Acquisition coverage, seen here through search excerpts, put Airtable's ARR at about $480 million as of June 2026 (**unknown** at source). Airtable's standalone multi-agent product, Hyperagent, was spun out as its own company. A post quoted by [Launch Archive](https://launcharchive.ai/launches/airtable-hyperagent--x_2132883300696105450) on 15 December 2026 says this happened "Three months ago" and announces a $60M seed round. That post was read through an aggregator, not at the source.

*Inference:* Airtable's user-scoped model avoids Notion's access-boundary problem. It fits ad hoc questions better than unattended recurring jobs. Buyers in late 2026 also weigh roadmap risk under an owner known for cost-cutting.

## Knowledge-layer entrants: verification, identity and context graphs

### Guru: verification as the product

Guru's [verification docs](https://help.getguru.com/docs/verifying-and-unverifying-cards) (refreshed in early December 2026) assign each card a verifier, which can be a person or a group, and an interval from 30 days to a year, or "Does not expire". An edit by anyone other than the verifier makes the card unverified. "Does not expire" became the default for cards in collections created after January 2026. "Auto-verify is enabled by default for all Knowledge Agents built after January 2026", while auto-unverify is off by default. Agents check once a day, with a 7-day cooldown after each review. Admins can limit an agent's sources to "Verified only", "Verified and no verification status" or "All sources" (**documented**). For non-Guru sources, content is reviewed only after an agent has used it to answer a question, according to Guru's setup guidance as indexed in search.

*Inference:* the January 2026 defaults move Guru toward less human expiry and more agent judgement. New cards no longer expire by default, and agents verify on usage. Guru's "Knowledge Sharing" launch, first published [17 February 2026](https://www.getguru.com/blog/ai-source-of-truth-for-agents) and updated 29 June, pushes "verified, permission-aware knowledge" into other agents through APIs and MCP, with "full lineage and audit logs for every answer." Guru's [changelog](https://feedback.getguru.com/changelog) references October 2026 Knowledge Agent updates including a Microsoft Teams and Copilot release.

Guru is the only product in this study that documents a hard gate (answer only from verified sources). The work hubs offer badges and ranking. A practitioner caution from [Unblocked](https://getunblocked.com/blog/stop-agents-using-stale-documentation/), a vendor in an adjacent space, is that interval-based verification suits policies and runbooks but does not re-check a card when an engineering change lands (**operator-reported**).

### Glean: agents with their own identity

Glean's [independent agents](https://www.glean.com/blog/introducing-independent-agents) (page last updated 30 June 2026) each have "its own identity, with specifically provisioned access to the resources it needs, rather than being limited by any one user's permissions." Every run is inspectable down to "every tool call and every decision", and every agent has "an emergency stop button" (**documented**). Glean added headless agent authoring from Claude Code, Cursor and Codex on [21 October 2026](https://www.unite.ai/glean-adds-headless-agent-building-for-claude-code-cursor-and-codex/), limited to Auto-mode agents. [Futurum](https://futurumgroup.com/insights/glean-doubles-arr-to-200m-can-its-knowledge-graph-beat-copilot/) reported $200 million ARR on 3 April 2026.

*Inference:* Glean and Notion have converged on agent-owned access, which suits unattended recurring work. Glean frames it as a provisioned identity with a kill switch. Notion frames it as a shareable workspace object.

### Atlassian Rovo and the Teamwork Graph

At Team '26 Europe on [7 October 2026](https://www.atlassian.com/blog/company-news/team26-europe-teamwork-collection), Atlassian added MCP tools for agents to create and edit Confluence pages, "Third-Party Folders" that sync content from apps such as Google Drive into Confluence, and Loom "Record for Agent" in open beta. The post concedes the freshness problem directly: "Cut it off or feed it stale data, and it hands you confident nonsense." Analyst Steve McDowell at [NAND Research](https://nand-research.com/atlassian-team-26-europe-announcements-context-governance-at-the-center-of-agentic-work/) relays Atlassian's figures of more than 250 billion connected objects and 80+ connectors. He notes access is governed by Atlassian Guard with tool calls in the audit log, and judges the identity layer weakest because "Atlassian's own agent accounts have yet to ship."

### Slackbot and Copilot in SharePoint

Slackbot became an agent for Business+ and Enterprise+ on [13 January 2026](https://techcrunch.com/2026/01/13/slackbot-is-an-ai-agent-now). It searches "permissioned Slack conversations, channels, files, and Salesforce data that users are already authorized to access" ([Futurum](https://futurumgroup.com/insights/salesforces-slackbot-goes-ga-is-this-the-real-test-for-agentforce/)). On [15 September 2026](https://slack.com/blog/news/ai-powered-interface-for-work), Slack said Slackbot had "crossed one million monthly active users, up 145% quarter over quarter." That is the only adoption figure in this study with both a unit and a date from the vendor.

Microsoft's [Copilot in SharePoint](https://learn.microsoft.com/en-us/sharepoint/copilot-in-sharepoint-get-started) succeeds the Knowledge Agent preview and began general availability rollout on 30 September 2026. The page (updated 20 November) still calls it "currently in public preview" and does not mention the stale-page features the preview advertised. In hands-on testing, [ClearPeople](https://www.clearpeople.com/blog/unpacking-knowledge-agent-for-sharepoint-for-knowledge-management-innovation-leaders) scored the preview 1 out of 5 at finding outdated documents. The agent "only resulted in a suggestion to create a (new) column to track modified date" (**operator-reported**, limited testing by the author's own account).

## The customer-reply end: support tools treat hubs as upstream feeds

Intercom's [knowledge sources article](https://www.intercom.com/help/en/articles/9440354-knowledge-sources-to-power-ai-agents-and-self-serve-support) (refreshed in late November 2026) lists Notion, Confluence and Guru as synced or imported "Internal Article" sources. Its table marks them as usable by both Fin and Copilot, but the Fin section of the same page lists only public articles, websites, snippets, documents, Salesforce and Freshdesk. Only the Copilot section names Notion, Confluence and Guru. Lorikeet, a competitor, makes the related claim that these integrations are agent-assist only in its [December 2026 comparison](https://www.lorikeetcx.ai/articles/intercom-fin-regulated-industries-limitations). *Inference:* whether a Notion page can directly ground an autonomous customer reply in Fin is ambiguous on Intercom's own page. The safer assumption is assist-only until tested.

Intercom documents a failure alert that matters for freshness. When a source stops syncing, knowledge teammates get an email "at 9 am UTC, and only on days when a source has a new problem", plus a banner, optional Slack posts and a webhook in preview. External public URLs are re-crawled only weekly. No sync interval is stated for Notion or Confluence (**documented** gap).

Zendesk moved toward permission-aware grounding during the period. From [1 July 2026](https://support.zendesk.com/hc/en-us/articles/10887725757210-Announcing-updates-to-knowledge-sources-and-search-rules-in-AI-agents), help centers connected as knowledge sources for AI agents respect article view permissions for existing Advanced add-on customers. An audit by [Macha](https://www.getmacha.com/blog/zendesk-knowledge-base-audit), a vendor, reports that Zendesk's article "outdated" field is deprecated and always returns false, leaving `updated_at` as the working staleness signal (**operator-reported**).

Dust's documentation shows the assist pattern for support: a [support co-pilot](https://docs.dust.tt/docs/user-documentation/getting-started/use-cases-and-guides/customer-support) that drafts replies from connected help desk content, product docs and past tickets, and acts inside Zendesk, Front and Intercom (**demonstrated**).

The best-documented public failure remains older. In April 2025 Cursor's AI support agent, signing as "Sam", told users that logouts reflected a one-device-per-subscription policy that did not exist ([The Register](https://www.theregister.com/2025/04/18/cursor_ai_support_bot_lies/)). A cofounder called it "an incorrect response from a front-line AI support bot" and said AI responses in email support would be "clearly labeled as such". The case shows the reply step inventing policy when the knowledge step has nothing current to offer. That failure becomes more likely as recurring agents publish more internal summaries that support tools can later retrieve.

## Patterns across products

### Three permission models

| Model | Products | What a reader can receive | Fits |
|---|---|---|---|
| Agent's own provisioned access | Notion Custom Agents, Glean independent agents | Content the reader cannot open directly | Unattended scheduled jobs |
| Mirrors the requesting user | Airtable Omni, Slackbot, Zendesk help-center sources since July 2026 | Only what the reader can already open | Ad hoc questions and assist |
| Workspace member with public-by-default scope | ClickUp Super Agents | Public workspace data plus anything in agent memory, including private material | Team-wide helpers |

Sources: Notion [permissions](https://www.notion.com/help/custom-agents-sharing-and-permissions), Glean [independent agents](https://www.glean.com/blog/introducing-independent-agents), Airtable [Omni](https://support.airtable.com/articles/1744327578-using-omni-ai-in-airtable), Futurum on [Slackbot](https://futurumgroup.com/insights/salesforces-slackbot-goes-ga-is-this-the-real-test-for-agentforce/), Zendesk [knowledge sources](https://support.zendesk.com/hc/en-us/articles/10887725757210-Announcing-updates-to-knowledge-sources-and-search-rules-in-AI-agents), ClickUp [limits](https://help.clickup.com/hc/en-us/articles/36926065055127-Super-Agent-availability-and-limits).

*Inference:* a recurring job that writes a customer-facing summary under agent-owned access can move restricted facts into a page or reply that a wider audience reads. None of the work hubs documents a check on that downstream flow.

### Freshness is labelled more often than enforced

Notion and Guru put an owner and an expiry on knowledge and notify the owner. Notion uses verification to rank and badge. Guru can restrict an agent to verified sources. SharePoint's preview offered a "retire" flag, but the GA page does not mention it. ClickUp's late-2026 releases contain no freshness feature. Intercom alerts when a source fails to sync. It sends no alert when a stale page keeps syncing. *Inference:* the common gap is a check that blocks a recurring job or a reply when its source has expired.

### Provenance and approval arrived in late 2026

Run logs exist in Notion (Activity tab, Enterprise audit log), Glean (per-run tool calls) and Atlassian (tool calls in the audit log). Approval gates arrived late in the period: Notion's suggested edits (28 August) and confirmations before changes in connected tools (15 September, beta). Guru claims lineage for every answer. **Unknown:** whether any work hub shows, inside an agent-written status report or reply draft, which page version each sentence came from.

### Adoption, enthusiasm and prominence

- **Adoption with a unit and date:** Slackbot at one million monthly active users (Slack, 15 September 2026). Glean at $200M ARR (Futurum, April 2026). Airtable at about $480M ARR (acquisition coverage, June 2026, not checked at source). Notion's 21,000 agents built by early testers (Notion, February 2026) counts agents created, not active.
- **Enthusiasm:** launch-week reviews and consultant tutorials for Notion Custom Agents and ClickUp Brain² are plentiful. Many come from partners who sell implementation services, including ZenPilot and Matthias Frank.
- **Prominence:** every vendor in this study led its 2026 events with agents and "context" (Brain², the Teamwork Graph, the Enterprise Graph, Notion 3.8 "Context for your agents").
- **Emerging approaches:** external agents writing into the hub over MCP (Notion External Agents in July, Atlassian MCP page editing in October, Glean headless authoring in October), and agents that can self-verify sources (Guru).

## Exception paths an operator has to plan for

- **Credits run out.** Notion agents pause and missed scheduled runs are skipped (Frank). ClickUp Super Agents draw on a pooled workspace balance (ZenPilot). A weekly report silently not appearing is the visible symptom.
- **Owner leaves.** A Notion agent stops seven days after it loses its owner, and stops at once if all editors lose access to a resource it uses (**documented**). A recurring job tied to a departed employee therefore fails closed, which still needs a handover.
- **Source stops syncing.** Intercom emails the next morning at 9 am UTC. **Unknown** for Notion's Slack connector and ClickUp's MCP connections.
- **Source is current but wrong.** No method in these docs guarantees factual correctness. Guru's usage-triggered review comes closest, and only after the content has been used in an answer.
- **Injected instructions in a synced document.** Notion recommends restricting web access and treating every connected app as able to influence the agent ([prompt injection guidance](https://www.notion.com/help/how-notion-protects-against-prompt-injection-risks)).
- **Product retreat.** Notion Mail closed with three months' notice, and Coda's gallery closed to new docs with the rename. Recurring jobs built on a retired surface need rebuilding.

## Limits of this study

- No logged-in testing. Every behaviour above comes from public documentation, launch material and third-party accounts.
- ClickUp help pages, the Superhuman help center, the Business Wire release for Brain² and TechCrunch's Airtable story refused direct fetch. ClickUp permission details come from search-index excerpts of ClickUp's own help pages. A link check on 16 December 2026 returned HTTP 403 for those ClickUp and TechCrunch URLs while every other cited link returned 200.
- Reddit and Hacker News threads on these specific features did not surface in searches. X was excluded by design. Practitioner evidence therefore leans on consultants and partners with commercial interests.
- Several help pages carry no date. Notion's release notes are dated. ClickUp dates come from an aggregator that mirrors ClickUp's notes.
- No independent measurement of answer accuracy or staleness rates was found for any product in the period.

## What account access would settle

- **Notion Business and Enterprise workspaces:** whether a Custom Agent can be restricted to verified pages through a setting, how the 19 October credit system prices a weekly digest job, what the Activity log shows for a Slack-triggered answer, and whether verified badges appear in agent-written citations.
- **ClickUp Business Plus:** whether Super Agent responses cite the doc or task they drew on, how memory from private locations surfaces to other users in practice, and what happens to an email-triggered agent when pooled credits are exhausted.
- **Intercom with a Notion or Confluence sync:** whether Fin can use the synced content in autonomous replies or only Copilot can, and the actual sync interval.
- **Guru:** how auto-verify decides on connected (non-Guru) sources and whether "verified only" mode leaves enough coverage to answer typical questions.
- **Superhuman Docs and Go:** current pricing after the July rename, and whether Go's agents cite the Docs page behind an email draft.
- **Airtable after the Bending Spoons close:** whether Omni's capabilities or plan availability change, and the AI credit amounts per plan, which the pricing page does not show.
