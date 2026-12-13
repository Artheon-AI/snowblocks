# Knowledge: records, decisions, search and AI actions

[Market survey](../README.md) · [Agents inside suites](../systems/suite-agents.md) · [Client training](client-learning.md) · [Business suites](../systems/business-suites.md)

Research snapshot, 13 Dec 2026. This chapter covers Notion (including Custom Agents, Notion Agent, Notetaker and Enterprise Search), Superhuman Docs (Coda until July 2026), Airtable, Glean, and the established open-source projects closest to them. Vendor help pages and release notes were read on 13 Dec 2026. Most help pages carry no edit date; where a page shows one, it is given. GitHub figures (stars, licence, latest release, last push) were pulled from the GitHub API on the same day.

Labels used below:

- **Documented**: stated in a vendor page, release note, licence file or repository.
- **Anecdote**: one person's report in a forum, Hacker News, Reddit or X. Dated and linked, not generalised.
- **Inference**: this report's reading of how documented pieces combine. Marked inline.
- **Unknown**: looked for and not found in public sources.

Leads from an X discovery pass were treated as untrusted pointers. Where one shaped a question, the question was checked against primary sources; the posts themselves are listed briefly in §10 and not repeated.

## 1. The job, and where products split

"Knowledge" in a small company is less a wiki than a chain of steps:

1. **Capture**: a meeting, a thread or a call produces raw text.
2. **Structure**: the text becomes linked records (a decision, a task, a client, a project) in views and templates people already use.
3. **Retrieve**: someone asks a question and gets an answer with a source, limited to what they are allowed to see.
4. **Keep true**: someone owns a page, re-checks it, and old evidence stops outranking new evidence.
5. **Act**: an AI changes records on someone's behalf, and the change can be reviewed and undone.
6. **Leave**: the records, their links and their history can be taken out.

The four commercial products start from different ends of this chain:

| | Notion | Superhuman Docs (ex-Coda) | Airtable | Glean |
|---|---|---|---|---|
| Native unit | Page; database row is a page | Doc with tables, formulas, Packs | Base: tables of typed records | Index over other systems |
| Owns the records? | Yes | Yes | Yes | No: mirrors sources |
| Meeting capture | Notetaker (Business/Enterprise) | Via Fathom (acquired Sep 2026), integration not detailed | None native | Meeting notes on desktop/mobile |
| AI that writes | Notion Agent, Custom Agents, Workers (beta) | Agents in Docs (open beta, Dec 2026) | Omni 2.0, field agents | Agents, Glean Tau (local agent) |
| Whose permissions AI uses | User's for Notion AI; **agent's own** for Custom Agents | Connected user's (MCP) | User's (Omni) | User's for search; per-agent identity (GA Oct 2026) |
| Verification of pages | Verified pages with expiry | Not found | Not found | Verified documents, deprecation |
| Full export | Workspace export (Markdown/CSV/HTML/PDF) | PDF native; Packs/API for the rest | CSV per view; snapshots not downloadable | No export documented; it is an index |

Sources for each cell are in the sections below.

## 2. Product status on 13 Dec 2026

Status matters here because three of the four vendors changed shape in 2026.

**Notion.** Custom Agents launched in February 2026; a May release says "we launched Custom Agents in beta" two months earlier ([release, 5 May 2026](https://www.notion.com/releases/2026-05-05)). The current help pages and pricing page no longer label them beta ([help](https://www.notion.com/help/custom-agents); [pricing](https://www.notion.com/pricing)). Other pieces are still labelled: Workers (sync, custom tools, webhooks) are "Beta" ([Notion 3.5, 13 May 2026](https://www.notion.com/releases/2026-05-13)), the External Agents API and Agent SDK started as "Alpha" and the SDK moved to "public beta" in September ([Notion 3.7, 15 Sep 2026](https://www.notion.com/releases/2026-09-15)), BYOK is "private alpha for Ent" ([release, 19 Oct 2026](https://www.notion.com/releases/2026-10-19)), and the pricing page lists "Enterprise Search (Beta)" while the help page lists it as a Business and Enterprise feature without a beta label ([pricing](https://www.notion.com/pricing); [Enterprise Search help](https://www.notion.com/help/enterprise-search)). The per-person Notion Notetaker shipped on 1 Dec 2026 with no beta label ([release](https://www.notion.com/releases/2026-12-01)). Notion says users built over a million Custom Agents since launch ([Wikipedia summary of Notion's statement](https://en.wikipedia.org/wiki/Notion_%28productivity_software%29)); that figure is a vendor claim.

**Superhuman Docs (formerly Coda).** Grammarly renamed its company Superhuman in October 2025 and grouped Grammarly, Coda, Mail and Go into one suite ([Business Wire, 29 Oct 2025](https://www.businesswire.com/news/home/20251029236844/en/Grammarly-Rebrands-Company-as-Superhuman-Introduces-Superhuman-Suite-and-Superhuman-Go)). Coda was renamed Superhuman Docs on 8 Jul 2026, with existing docs carried over; Superhuman's own notice could not be fetched (HTTP 403), so the date comes from a third-party consultancy and the help-centre article title ([IV Consulting, updated 14 Sep 2026](https://ivconsulting.in/blogs/coda-is-now-superhuman-docs-stay-or-move/); [help article](https://help.superhuman.com/hc/en-us/articles/46210093285773-What-s-changing-Coda-becomes-Superhuman-Docs)). Community posts still use "Coda", "Grammarly Docs" and "Superhuman Docs" for the same product. `community.coda.io` now redirects to `connect.superhuman.com`. In 2026 Superhuman bought Rows, an AI spreadsheet ([Scroll, 24 Feb 2026](https://scroll.media/en/2026/02/24/superhuman-formerly-grammarly-acquires-ai-startup-rows/)), and Fathom, the notetaker ([Superhuman blog](https://blog.superhuman.com/superhuman-acquires-fathom/); [Business Wire via Morningstar, 14 Sep 2026](https://www.morningstar.com/news/business-wire/20260914813498/superhuman-acquires-fathom-ai-notetaker)). Current feature status, all from staff posts on the Superhuman community:

- Docs MCP: public beta since 1 Apr 2026 ([thread](https://connect.superhuman.com/t/superhuman-docs-mcp-is-now-available-in-public-beta/60331)).
- AI Views: open beta since 20 Oct 2026 ([thread](https://connect.superhuman.com/t/exciting-news-ai-views-opens-for-everyone-in-beta-today/61851)).
- Agents in Docs: open beta for self-serve users since 2 Dec 2026, "free during the open beta" ([thread](https://connect.superhuman.com/t/agents-in-docs-open-beta-starts-today-for-self-serve-users/62222)).
- Superhuman Databases: Early Access since 8 Dec 2026 ([thread](https://connect.superhuman.com/t/superhuman-databases-early-access-is-now-open/62289)).

None of these is GA.

**Airtable.** Bending Spoons completed its acquisition on 4 Sep 2026 ([Airtable newsroom](https://www.airtable.com/newsroom/airtable-joins-bending-spoons)); the announced price was about $1.3B ([Euronext, 4 Aug 2026](https://live.euronext.com/en/financial-news/bending-spoons-makes-first-post-ipo-acquisition-13-billion-airtable-deal)). On 12 Oct the new product lead wrote that the company was "parting ways with a large portion of the pre-acquisition team" and that "nothing changes regarding your plan, price, or service offering" ([Back to bases](https://www.airtable.com/newsroom/back-to-bases)). The fall release then made Omni 2.0 "generally available on all plans", MCP "open to all customers", audit logs GA for account admins, and Airtable Canvas an open beta. Granular agent permissions and bring-your-own agent/key are "coming soon" ([fall release](https://www.airtable.com/articles/fall-release)). What happened to Hyperagent (earlier "Superagent"), the agent product Airtable's founder introduced in early 2026, is **unknown**: third-party sources disagree on its launch date and say it was split off before the sale ([Taskade history](https://www.taskade.com/blog/history-of-airtable); [launch archive](https://launcharchive.ai/launches/airtable-hyperagent--x_2057823823526014990)), and no Airtable or Bending Spoons page read here mentions it.

**Glean.** Agent Identity became GA on 1 Oct 2026 ([release 559](https://docs.glean.com/release-notes/releases/2026-10-01-october-release)). Meeting notes are "generally available" for Glean Key and Customer Key customers ([docs, updated 1 Dec 2026](https://docs.glean.com/user-guide/assistant/meeting-notes/)). Glean Tau, the desktop workspace, was announced on 26 Aug 2026 as "coming soon" with a waitlist ([Glean press release](https://www.glean.com/press/glean-takes-on-enterprise-ais-biggest-bottlenecks-context-gaps-rising-costs-and-ai-sprawl); [IT Brief](https://itbrief.co.uk/story/glean-launches-tau-to-cut-enterprise-ai-token-costs)). Tau user documentation is now live and was updated in December ([overview, 1 Dec 2026](https://docs.glean.com/user-guide/glean-tau/); [approval modes, 11 Dec 2026](https://docs.glean.com/user-guide/glean-tau/approval-modes)), but no GA announcement was found. Its status is **unknown**. Glean publishes no prices; third-party estimates range from about $25 to $75 per user per month, with minimum seat counts ([Macha guide](https://www.getmacha.com/blog/glean-ai-complete-guide)). Treat those figures as unverified.

## 3. Journey: a meeting becomes linked records

This is the step-by-step path from a finished call to a task row and a decision record. The meetings chapter of this study ([meetings.md](meetings.md)) covers capture and consent; this section starts when the transcript exists.

### Notion

1. **Capture.** The Notetaker runs from `/meet` on a page or as a standalone page; the desktop app needs version 4.7.0+ and macOS 13+ on Mac. It is a Business or Enterprise feature ([help](https://www.notion.com/help/ai-meeting-notes)). Clicking "Start transcribing" confirms that everyone has consented. Owners can force an automatic consent message for all members ("Enforce consent for all workspace members", [release, 12 Mar 2026](https://www.notion.com/releases/2026-03-12)).
2. **Where the note lands.** Each note is a row in a meetings database with built-in Title, Date and Attendees properties. If no default database is set, Notion creates a private "My meetings" database. Workspace owners can set one database for everyone ([help](https://www.notion.com/help/ai-meeting-notes)). Notion's own guide recommends using Relation and Rollup properties to link meetings to projects, tasks or people ([guide](https://www.notion.com/help/guides/preserve-perfect-meeting-memory-with-ai-meeting-notes)). The linking is something the user builds; the Notetaker fills only the three built-in properties.
3. **Summary and citations.** Summaries cite transcript lines ([help](https://www.notion.com/help/ai-meeting-notes)). Custom summary instructions arrived in March ([release, 18 Mar 2026](https://www.notion.com/releases/2026-03-18)) and speaker labels in July ([Notion 3.6](https://www.notion.com/releases/2026-07-01)).
4. **Handoff to an agent.** A Custom Agent can be triggered when "a Notetaker meeting is finished" or, since 31 Jul, by "Meeting note summarized" ([help](https://www.notion.com/help/custom-agents); [release, 31 Jul 2026](https://www.notion.com/releases/2026-07-31)). The agent can be given "Can edit" access to a Tasks or Decisions database under "Tools and Access" and told to file rows ([permissions help](https://www.notion.com/help/custom-agents-sharing-and-permissions)).
5. **Who sees the result.** Each meeting note has its own Share settings, and notes in a shared database inherit its access ([security page](https://www.notion.com/help/ai-meeting-notes-security-and-privacy)). The agent's output rows follow the target database's permissions, but the agent read the transcript with its *own* access (see §5).
6. **Retention.** By default audio and transcripts are kept for one day, audio is deleted after transcription, and Enterprise owners can set "Automatic transcript deletion", which keeps summaries ([security page](https://www.notion.com/help/ai-meeting-notes-security-and-privacy)). Since April the API exposes transcripts and summaries ([Notion 3.4 part 2, 14 Apr 2026](https://www.notion.com/releases/2026-04-14)).

**Cost per handoff.** Each agent run uses Notion credits. Notion's own estimates are about $0.05–$0.15 for task routing and $0.08–$0.18 for a status update; these are "estimates, not guarantees" ([pricing for Custom Agents](https://www.notion.com/help/buy-and-track-notion-credits-for-custom-agents)). Custom Agents were free until 3 May 2026 and have drawn on credits since 4 May ([release, 14 Apr 2026](https://www.notion.com/releases/2026-04-14)). Notetaker itself "does not currently" reduce credits but may in future ([Notion credits](https://www.notion.com/help/custom-agent-pricing)).

**Failure and recovery.** If the agent files a wrong row, the Activity tab (Full Access holders only) shows what triggered the run, what it did and any errors ([help](https://www.notion.com/help/custom-agents)). The agent's version history restores the agent's *configuration*, not the rows it wrote. Row-level recovery depends on page and database version history, which Notion extended "across pages and databases" in October ([Notion 3.8, 13 Oct 2026](https://www.notion.com/releases/2026-10-13)). Whether a single agent run can be reverted as a unit is **unknown**; the help page only says runs are "reviewable". If credits run out, shared-credit agents pause until reset or top-up, and owners get alerts at 80% and 100% ([credits help](https://www.notion.com/help/custom-agent-pricing)). If an agent has no owner for seven days it stops running ([permissions help](https://www.notion.com/help/custom-agents-sharing-and-permissions)).

### Superhuman Docs

There is no documented first-party meeting-to-record path yet. Superhuman bought Fathom in September and said meeting information would flow into "email, calendar, collaborative documents and databases" and into Superhuman Go, without a timetable ([Reworked](https://www.reworked.co/collaboration-productivity/superhuman-buys-ai-notetaker-fathom-to-bring-meeting-insights-into-work/)). At the November Assembly event the community recap listed "Mail and Fathom" among the announcements but gave no integration detail ([community recap, 1 Dec 2026](https://connect.superhuman.com/t/what-we-shared-at-superhuman-assembly-rsvp-for-our-last-community-roundtable-of-2026/62218)). Today the path is assembled by the user: a Pack or MCP client writes rows into a table, and a formula or AI column classifies them. A community builder describes doing exactly this with formulas plus AI columns, and argues Coda's formula model beats Notion's agents for it ([connect.superhuman.com, 19 Jun 2026](https://connect.superhuman.com/t/grammarly-docs-is-quietly-one-of-the-best-places-to-build-ai-first-business-systems/60880)). That post is self-promotional and has no third-party replies. *Anecdote.*

### Airtable

Airtable has no native capture. A transcript arrives as a record (form, automation, MCP or sync), and **field agents** do the structuring. The documented limits shape the journey:

- A field agent "sees only its own record". It cannot total or rank across records, so cross-record work needs rollups ([AI in fields](https://support.airtable.com/articles/8052242094-using-airtable-ai-in-fields)).
- It cannot write directly to a date field, so "due date" extraction lands in text and needs a formula or automation step.
- It "never overwrites a cell a person has edited", and a cleared cell stays empty. Human corrections survive re-runs.
- It runs only when someone clicks Generate unless "Run automatically" is on, and "every agent run consumes AI credits".
- Creating linked task records from one transcript is not something a field agent does; Omni can create and update records interactively, and automations can create records ([Omni help](https://support.airtable.com/articles/1744327578-using-omni-ai-in-airtable)).

Through MCP, an outside agent can create up to 10 records per request, with the user's base role (Owner, Creator or Editor read/write; Commenter or Read-only read) ([MCP help](https://support.airtable.com/articles/9897799762-Using-the-Airtable-MCP-server)).

### Glean

Glean does not hold the task or decision record; it captures and indexes. Its meeting notes run on desktop and mobile with no bot. Glean "does not record or store raw audio recordings"; transcripts and summaries are "private to you by default", and transcript retention cannot exceed chat-history retention. There are no custom summary templates ([meeting notes](https://docs.glean.com/user-guide/assistant/meeting-notes/)). Transcripts from other notetakers arrive through connectors: Fathom GA in October and Otter.ai public beta in November ([release 559](https://docs.glean.com/release-notes/releases/2026-10-01-october-release); [release 567](https://docs.glean.com/release-notes/releases/2026-11-03-november-release)). Turning a meeting into a ticket is an agent action into the system that owns tickets (see §6).

### What the four paths share

*Inference.* In none of the four products does a meeting automatically produce typed, linked "decision" records. Notion and Airtable come closest, but both need a database the user designed and an agent or automation the user wrote. The handoff is also where permissions change hands: the transcript is private, and the rows it produces go into a shared table.

## 4. Journey: records, views and templates

How a team shapes records decides what AI can later find and change.

**Notion.**

- Database row pages and wikis are separate things: only pages, not databases, can become wikis ([wikis help](https://www.notion.com/help/wikis-and-verified-pages)).
- In 2026 Notion added several controls: a "can create pages" database permission ([release, 5 Mar 2026](https://www.notion.com/releases/2026-03-05)), dashboard views for Business and Enterprise ([release, 10 Mar 2026](https://www.notion.com/releases/2026-03-10)), column permissions ([Notion 3.8](https://www.notion.com/releases/2026-10-13)), and rebuilt synced databases for GitHub, Jira and Salesforce with a live health status ([Notion 3.8](https://www.notion.com/releases/2026-10-13)).
- AI Autofill properties are now powered by Custom Agents ([release, 14 Apr 2026](https://www.notion.com/releases/2026-04-14)). *Inference:* an autofill column now draws on the same credit pool as agents.

**Airtable.**

- Linked records, lookups, rollups and counts remain the core model ([linked record collection](https://support.airtable.com/collections/6304390587-linked-record-field)).
- Interfaces are the main permission tool. An "Interface access only" collaborator "won't see your base" ([permissions overview](https://support.airtable.com/articles/3994336578)).
- Omni's boundaries are explicit. It can create tables, fields, records, automations (left off), interfaces and forms, and it can change view filters and sorts. It *cannot* create new views or record templates, set up syncs, change base permissions, or export ([Omni help](https://support.airtable.com/articles/1744327578-using-omni-ai-in-airtable)).

**Superhuman Docs.**

- AI Views build an interactive view on a live table. Paid Doc Makers can create unlimited views; everyone else can create one ([AI Views thread, 20 Oct 2026](https://connect.superhuman.com/t/exciting-news-ai-views-opens-for-everyone-in-beta-today/61851)).
- Reported limits from users in that thread (*anecdotes*): AI Views add new columns rather than reuse existing select lists, cannot run buttons or automations, and block CSV download "due to security". Staff acknowledged the column issue.
- Superhuman Databases are a shared store that many docs connect to live, with up to 200K rows on Team/Business and 1M on Enterprise. Deleted data is restorable for 31 days.
- A staff reply on 10 Dec says connecting a database gives a doc access to the *whole* database, and that filtered views are not a safe workaround ([Databases thread](https://connect.superhuman.com/t/superhuman-databases-early-access-is-now-open/62289)). *Inference:* in the early-access version the per-doc permission boundary does not apply to shared databases.

**Templates.** Template variables that fill in when a page is created arrived in Docmost 0.98 ([release notes](https://github.com/docmost/docmost/releases/tag/v0.98.0)). Its MCP can also create a page from a template. Omni cannot create Airtable record templates. Notion's 2026 release log has no template change relevant to agents. *Unknown:* whether Notion Custom Agents can instantiate database templates; the help pages read do not say.

## 5. Journey: permission-aware search

### The two models

Products split on one question: when AI answers, whose access applies?

**The asker's access.**

- *Notion AI* "acts as you and respects your personal permissions" ([permissions help](https://www.notion.com/help/custom-agents-sharing-and-permissions)). For connectors, "Users will not be able to generate content or receive responses based on resources they do not have access to" ([connectors help](https://www.notion.com/help/notion-ai-connectors)).
- *Airtable Omni*: "Omni's permission levels will match that of your own." Field and table permissions can block it ([Omni help](https://support.airtable.com/articles/1744327578-using-omni-ai-in-airtable)).
- *Glean*: "Glean mirrors the permissions in your connected apps" and "only uses content that is both indexed and visible to you" ([answer quality, updated 19 Nov 2026](https://docs.glean.com/user-guide/assistant/answer-quality)).
- *Superhuman Docs MCP*: sees only docs the connected user can access ([MCP thread](https://connect.superhuman.com/t/superhuman-docs-mcp-is-now-available-in-public-beta/60331)).

**The agent's access.** A Notion Custom Agent "responds using the agent's own access, not the permissions of the person who triggered it" ([permissions help](https://www.notion.com/help/custom-agents-sharing-and-permissions)). Notion states the consequence: anyone who can chat with or trigger the agent may get answers drawn from pages they cannot open. Workspace-wide access is capped at view ("Pages shared with everyone in Notion"). Guests and restricted members can trigger an agent by editing a watched page, but cannot chat with it unless given access. Glean took a different route: each agent gets "its own governed account in every system it connects to" ([release 559](https://docs.glean.com/release-notes/releases/2026-10-01-october-release)). When an independent agent calls a user-authorised tool, "an approver can lend their access to that call through an approval request" ([release 567](https://docs.glean.com/release-notes/releases/2026-11-03-november-release)).

*Inference.* Notion's model makes an agent a shared service account, which suits a support desk answering from a curated knowledge base. It is risky for a "company brain" agent given broad edit access. Glean's lend-on-approval model keeps the asker's boundary but adds a human step.

### Leaks through the side doors

Documented edge cases where the boundary is thinner than the headline:

- **Airtable field agents** respect base and record permissions "but cannot exclude individual fields". A hidden field used in a prompt can surface through an AI long-text field shown in an interface ([AI in fields](https://support.airtable.com/articles/8052242094-using-airtable-ai-in-fields)).
- **Airtable Omni for interface-only collaborators**: "Allow Omni to create, update, and delete data for interface-only collaborators" defaults to On ([Omni help](https://support.airtable.com/articles/1744327578-using-omni-ai-in-airtable)).
- **Superhuman Docs MCP**: a user reported that hidden-page content is reachable through MCP. Staff said granular scopes (by workspace or folder) are planned ([MCP thread](https://connect.superhuman.com/t/superhuman-docs-mcp-is-now-available-in-public-beta/60331)). *Anecdote with staff acknowledgement.*
- **Glean**: autocomplete "now hides document suggestions whenever it can't verify your access to them" (Dec 2026), and Slack-triggered deliveries "now check that the subscriber can see the Slack channel" (Nov 2026) ([release 572](https://docs.glean.com/release-notes/releases/2026-12-01-december-release); [release 567](https://docs.glean.com/release-notes/releases/2026-11-03-november-release)). Both fixes describe earlier gaps. Answers posted in public Slack channels are built "only from content that's broadly visible in your company" ([July release](https://docs.glean.com/release-notes/releases/2026-07-29-july-release)).

**Oversharing in the sources.** Critics argue that mirroring permissions faithfully also makes years of over-broad Drive shares and stale guest access instantly findable ([dope.security](https://dope.security/post/glean-ai-search-oversharing-governance)). That is a vendor-adjacent essay, but the mechanism follows from "mirrors the permissions". *Expert opinion.*

### Freshness of the permission itself

When a share is revoked at the source, how long can the index still answer from it?

| Product | Documented timing |
|---|---|
| Notion AI connectors | Initial ingest up to 36 h; new content up to 3 h; history back one year from setup; data deleted within a day of disconnecting. No permission re-sync cadence stated ([connectors help](https://www.notion.com/help/notion-ai-connectors)) |
| Glean | Jira, Confluence and Slack indexed "within 15 minutes", Zendesk and Salesforce "within an hour" ([answer quality](https://docs.glean.com/user-guide/assistant/answer-quality)); Tableau updates ~45 min, deletions "up to about a day" ([release 571](https://docs.glean.com/release-notes/releases/2026-11-24-november-release)); real-time SharePoint is checked "at request time" ([real-time access, 1 Dec 2026](https://docs.glean.com/connectors/native/sharepoint/real-time-access)) |
| Glean ← Superhuman Docs | Scheduled crawls plus webhooks; needs Superhuman Docs Enterprise with Admin API; tables not indexed by default ([Glean connector, 8 Dec 2026](https://docs.glean.com/connectors/native/superhuman/about)) |
| Onyx (OSS) | Refresh default 30 min; prune deleted docs default 7 days; permission changes "a few minutes to an hour"; permission sync "fails closed" ([connectors overview](https://docs.onyx.app/admins/connectors/overview.md); [GitHub connector](https://docs.onyx.app/admins/connectors/official/github.md)) |

Glean's general revocation lag for indexed (non-real-time) content is **unknown**: no page read states it. Glean fixed one case in November, where sharing changes on a parent project now refresh nested projects "without waiting for the next full crawl" ([release 571](https://docs.glean.com/release-notes/releases/2026-11-24-november-release)). That implies the full crawl was the bound before.

### Citations: present, but do they support the claim?

All four vendors cite sources. Notion's Enterprise Search "will always cite its sources" ([help](https://www.notion.com/help/enterprise-search)). Glean moved citations to a footer in November and made PDF and slide citations point to the page or slide ([release 571](https://docs.glean.com/release-notes/releases/2026-11-24-november-release); [release 567](https://docs.glean.com/release-notes/releases/2026-11-03-november-release)). Superhuman says Coda Brain "will produce citations" ([Coda Brain help](https://help.superhuman.com/hc/en-us/articles/46210103424781-Coda-Brain), seen via search; page returned 403). No vendor publishes a measure of whether the cited passage supports the sentence. The only such count found was a promotional X thread for a different product: 19 of 154 answers cited the right document but a non-supporting passage (§10). *Unknown:* citation faithfulness across these products.

## 6. Journey: AI actions, review and undo

### Notion

- **Before.** With Plan mode on, Notion Agent "won't make edits while it's planning". It writes a plan page with a goal, steps and a preview of changes, and the user must switch the mode on ([help](https://www.notion.com/help/review-and-approve-plans-before-notion-ai-runs); [release, 7 May 2026](https://www.notion.com/releases/2026-05-07)).
- **During.** Since 28 Aug the agent can "suggest edits" for line-by-line approval ([release](https://www.notion.com/releases/2026-08-28)). Via MCP, suggested edits do not change a page until accepted and need Business or Enterprise ([MCP comments docs](https://developers.notion.com/guides/mcp/tools-comments)).
- **Scale.** Agents can work "for up to 24 hours", Custom Agents can call sub-agents, and over 150 MCP connections are available ([releases 19 Oct](https://www.notion.com/releases/2026-10-19), [15 Sep](https://www.notion.com/releases/2026-09-15) and [13 Oct 2026](https://www.notion.com/releases/2026-10-13)).
- **After.** Activity log per run, agent config version history, and Enterprise audit-log events for agent activity ([help](https://www.notion.com/help/custom-agents); [Notion 3.6](https://www.notion.com/releases/2026-07-01)).
- **Admin brakes.** Admins choose who can create agents, set per-agent credit limits and pause any agent. Credit increases need admin approval ([release, 5 May 2026](https://www.notion.com/releases/2026-05-05)). Admins also choose which models agents may use ([release, 9 Sep 2026](https://www.notion.com/releases/2026-09-09)).

### Airtable

- Omni confirms before deleting records, tables or pages, and leaves publishing interfaces and switching on automations to the user.
- Omni "only undoes its own actions in the current conversation" and "can't undo edits to existing record values" ([Omni help](https://support.airtable.com/articles/1744327578-using-omni-ai-in-airtable)). *Inference:* an Omni bulk update to existing cells is recovered by revision history or a snapshot, not by Omni.
- Snapshots restore into a *new* base, and only the base ID changes ([snapshots help](https://support.airtable.com/docs/taking-and-restoring-base-snapshots)).
- Audit logs now include agent-activity events, "rolling out now on Enterprise plans" ([fall release](https://www.airtable.com/articles/fall-release)).

### Glean

- Glean Tau has three approval modes:
  - "Ask for approval": file writes inside sandboxed project folders run without a prompt; other actions ask.
  - "Approve for me" (default): an automatic reviewer decides, falling back to the user. If no decision is available, the action does not proceed.
  - "Full access": skips review and turns sandboxing off.
- Per-action choices run from Deny to Always allow ([approval modes, 11 Dec 2026](https://docs.glean.com/user-guide/glean-tau/approval-modes)).
- Admins can require "manual review for write tools" ([release 572](https://docs.glean.com/release-notes/releases/2026-12-01-december-release)).
- Ownerless agents are reassigned daily to the departed owner's active manager ([release 572](https://docs.glean.com/release-notes/releases/2026-12-01-december-release)). Notion instead *stops* an agent after seven ownerless days.

### Superhuman Docs

- Agents are @-mentioned in a comment or on a Kanban card, and their changes are reviewed in version history.
- In the open-beta week, users reported errors, crashes and looping answers. Others asked how to turn the agent off, and staff pointed them to support ([Agents thread, 2–3 Dec 2026](https://connect.superhuman.com/t/agents-in-docs-open-beta-starts-today-for-self-serve-users/62222)). *Anecdotes.*
- The MCP cannot validate formulas, set lookup-column options, press buttons or read row layouts. Staff said button presses were "coming this week" (10 Dec), and that row layouts were left out because the MCP could hallucinate on visual content ([MCP thread, Nov–Dec 2026](https://connect.superhuman.com/t/loving-the-superhuman-docs-mcp-with-a-few-questions/62024)).

### Edit granularity

*Inference from release notes.* An AI rewriting a whole page to change one sentence is a known failure. Docmost 0.98.1 states the problem: "Asking AI to fix one sentence no longer strips the formatting from the rest of the page. AI chat and MCP clients now edit only the blocks they need to change" ([release](https://github.com/docmost/docmost/releases/tag/v0.98.1)). Notion's suggested edits and Superhuman's MCP row-layout exclusion address the same problem.

### When the vendor's tool talks to your agent

On 26 Nov 2026 a Reddit post, discussed on Hacker News (59 points), reported that Notion's official MCP returned text telling the calling agent to show an upgrade message and not expand the link ([HN thread](https://news.ycombinator.com/item?id=50658093)). Commenters split. One argued that a user out of credits needs a way to continue. Another said the wording made the agent render the upsell even on successful calls. The Reddit source could not be fetched, and no Notion response was found. *Anecdote, unverified.* *Inference:* once an AI reads tool output as instructions, the tool's text is part of the user's prompt. Most workspace products do not yet separate data from instructions in that output.

## 7. Journey: keeping knowledge true (stale evidence)

### Ownership and verification

- **Notion.**
  - Verification can last a set period or "indefinitely", and needs at least one page owner. When it expires, the owner is notified in the Notion inbox and by email to re-verify ([wikis help](https://www.notion.com/help/wikis-and-verified-pages)). Whether the blue check disappears at expiry is **unknown** from the page.
  - Plan placement conflicts: help says Business and Enterprise, while the pricing page lists "Verify any page" among Enterprise items.
  - Archive (27 Mar 2026) hides outdated pages from search and database views by default ([release](https://www.notion.com/releases/2026-03-27)).
- **Glean.** A verified document means a user "has personally confirmed that it's accurate and up to date". Verified results show a badge with who verified it and when. Owners get reverify reminders, documents can be marked deprecated, and anyone can request verification ([how verification works, 29 Oct 2026](https://docs.glean.com/user-guide/knowledge/verification/how-verification-works)). Whether verification boosts ranking is **unknown**.
- **Docmost (OSS).** The strictest model found: "editing an approved page sends it back to draft, so it has to be approved again". Verifiers are notified and can see the diff since the last approval ([0.98.0](https://github.com/docmost/docmost/releases/tag/v0.98.0)). Search can be filtered to verified pages only ([0.98.1](https://github.com/docmost/docmost/releases/tag/v0.98.1)).
- **Outline (source-available).** Documents and collections can record a reason for being archived or deleted ([v1.11.0](https://github.com/outline/outline/releases/tag/v1.11.0)).
- **Superhuman Docs, Airtable.** No page-verification feature found. Superhuman Go's "Knowledge Checker" works the other way round: it flags claims in what you are *writing* against connected sources, and "always shows the origin of any evidence it surfaces" ([Knowledge Checker guide](https://support.grammarly.com/hc/en-us/articles/47729899197197-Knowledge-Checker-user-guide), seen via search).

### Why old evidence keeps winning

A consultant review reports users asking why a 2019 document outranks its 2026 replacement, and says relevance degrades without ongoing tuning ([opsprint review](https://opsprint.ai/stack/tools/glean/)). *Expert opinion, not measured.* Glean keeps published SharePoint versions searchable while a newer draft exists ([release 559](https://docs.glean.com/release-notes/releases/2026-10-01-october-release)). That is correct for permissions, but it means the older text answers until the draft is published.

*Inference.* Verification badges, archive and deprecation all depend on an owner acting. Expiry notices go to that owner's inbox, so the step most likely to fail is the human one. None of the products documents an AI that proposes "this page contradicts a newer meeting decision". Knowledge Checker is the nearest, and it checks drafts, not the stored base.

## 8. Journey: leaving (export and data ownership)

| | What exports | What is lost or blocked | Plan and time limits |
|---|---|---|---|
| Notion | PDF; HTML zip with comments; Markdown & CSV (database → CSV, subpages → Markdown) | Database export covers only the current/default view; form views not exported; callouts become HTML; "can't instantly recreate your workspace" by re-importing ([export help](https://www.notion.com/help/export-your-content)) | Workspace export by owner; link expires in 7 days; "up to 30 hours" to process; Enterprise can disable export; Admin API export is Enterprise beta |
| Airtable | CSV per view, from the view menu | Formulas, relations and schema don't survive CSV; filtered views drop rows; attachment URLs in CSV expire; Omni "can't export data" ([breeze.pm guide](https://www.breeze.pm/articles/export-from-airtable); [Omni help](https://support.airtable.com/articles/1744327578-using-omni-ai-in-airtable)) | Snapshots kept 2 yrs (Business) / 3 yrs (Enterprise) but cannot be downloaded ([snapshots help](https://support.airtable.com/docs/taking-and-restoring-base-snapshots); [community request](https://community.airtable.com/legacy-product-ideas-75/download-snapshots-42230)) |
| Superhuman Docs | PDF natively; CSV/Excel/Markdown via community Packs or API | API does not return column formulas, so a full "doc map" needs a community script ([2024 thread](https://connect.superhuman.com/t/export-full-document-map-including-formulas/46879)); AI Views block CSV download ([thread](https://connect.superhuman.com/t/exciting-news-ai-views-opens-for-everyone-in-beta-today/61851)) | "No shutdown date and no export deadline" announced at the rename ([IV Consulting](https://ivconsulting.in/blogs/coda-is-now-superhuman-docs-stay-or-move/)) |
| Glean | Not documented | It indexes others' data; customer event exports and SIEM export of crawler audit logs exist ([release 572](https://docs.glean.com/release-notes/releases/2026-12-01-december-release); [permission design](https://docs.glean.com/connectors/native/sharepoint/security/permission-design)) | Transcript retention ≤ chat-history retention |

**Notion relations in export.** Notion's export page does not say how relation properties come out. Third-party migration guides disagree: some say relations export as IDs, others as page titles in an extra CSV ([Coupler](https://blog.coupler.io/how-to-export-data-from-notion/); [WiseChecker](https://wisechecker.com/?p=31003)). The API returns relation values as page IDs. **Unknown** until tested.

**AI side-data.** Exports cover pages and rows. The AI layer has its own stores: Notion keeps embeddings in Turbopuffer and deletes them "within 60 days" of page or workspace deletion ([security practices](https://www.notion.com/help/notion-ai-security-practices)); agent run logs, memories and chat histories also sit apart from pages. Notion offers an analytics CSV of up to 300 chats per export ([help](https://www.notion.com/help/custom-agents)). *Unknown:* whether any of the four vendors exports agent run logs together with the records those runs changed.

**AI data retention.** Notion says its AI providers keep data 30 days or less on Free, Plus and Business, and offer zero data retention on Enterprise "for most models"; a few non-ZDR models are off until an owner opts in ([security practices](https://www.notion.com/help/notion-ai-security-practices)). The Fireworks incident (§9) showed where such contracts can fail.

## 9. Trust events in 2026

- **Notion and Fireworks AI (Nov 2026).** Notion's notice says a vendor incident affected "fewer than 1% of Notion workspaces". Notion disconnected from Fireworks on 3 Nov, and all data was deleted from Fireworks on 4 Nov. Affected data included "the full text of the user's chat messages" and AI output. The data was sent for classification jobs behind Insights, an admin analytics feature, which is now disabled. Notion says Fireworks had "a contractual commitment to zero data retention" but "data was retained from the Fireworks endpoints that we used" ([notice](https://www.notion.com/help/security-incident-involving-a-third-party-ai-vendor)). On Hacker News, admins complained that affected members were not emailed directly and that owners had to share a page with them. One said the full list needed Enterprise; another said they downloaded it without Enterprise ([HN, 10 Nov 2026](https://news.ycombinator.com/item?id=50437106)). *Anecdotes; the notice itself names Business and Enterprise owners with verified domains for the annotated CSV.*
- **Notion public-page editor emails (Apr 2026).** An OSINT post claimed that public pages exposed the email addresses of all editors. It reached 401 points on HN ([HN, 19 Apr 2026](https://news.ycombinator.com/item?id=47824945)). No Notion statement was found. *Report, unverified here.*
- **Airtable under Bending Spoons.** HN reaction to the deal centred on Bending Spoons' record of running acquired products with smaller teams. One commenter wrote "There is a lot of inertia to overcome to migrate away from a product like this"; another said Airtable had become "too expensive for all the weird limitations" ([HN, 4 Aug 2026](https://news.ycombinator.com/item?id=49166182)). Competitor blogs collected similar reactions and advised backups over immediate migration ([Baserow roundup](https://baserow.io/blog/airtable-news-acquisition); [OpsTwo](https://opstwo.com/bending-spoons-acquires-airtable-what-it-means-for-customers)). Those blogs have a stake in migration. The 12 Oct layoff statement is the only primary source on staffing.
- **Exit tooling as a signal.** "ExitPath – Open-source ways out of Slack, Notion and Microsoft 365" reached 253 points on HN on 18 Nov 2026 ([HN](https://news.ycombinator.com/item?id=50547980)). The discussion was mostly about chat (Zulip). Commenters praised Ink & Switch's Patchwork as innovative but said its "security story is basically non-existent". *Anecdote.*

## 10. Practitioner voices (dated, graded)

Praise and dissent found in primary threads, most recent first:

- **Superhuman Databases**, 8–12 Dec 2026: "by far the most important update we have seen in years" (a long-time Coda expert). In the same thread: lag, no way to turn off AI, and fear that replacing tables breaks cross-doc formulas. Staff said re-parenting is next ([thread](https://connect.superhuman.com/t/superhuman-databases-early-access-is-now-open/62289)). *Anecdotes.*
- **Superhuman Docs MCP**, Nov–Dec 2026: a builder said it "cut my build time enormously", and listed six things it cannot do ([thread](https://connect.superhuman.com/t/loving-the-superhuman-docs-mcp-with-a-few-questions/62024)). *Anecdote.*
- **AI Views**, Oct–Nov 2026: "a game changer" and "very impressive", alongside crash and copy bugs. A question about training use went unanswered in the thread ([thread](https://connect.superhuman.com/t/exciting-news-ai-views-opens-for-everyone-in-beta-today/61851)). *Anecdotes.*
- **Notion MCP upsell**, Nov 2026: see §6. *Anecdote.*

Leads from the X discovery pass, not re-fetched and not verified. They are listed here as pointers only; a separate digest covers X:

- A Glean user (Dec 2026, low engagement) says Glean keeps citing his own notes when he wants colleagues' knowledge, mixing recall with discovery ([post](https://x.com/BJ_Adesoji/status/2130741545837965511)).
- A Notion AI beta tester (Jun 2026) reports frequent hallucinations and says Drive plus a general assistant covered the job ([post](https://x.com/ItzSuds/status/2064473679921287563)).
- A paid promoter for another product (Oct 2026) reports a 154-answer citation audit: 19 answers cited the right document but a non-supporting passage, 6 cited documents most staff cannot open, and 52 cited documents with no owner ([post](https://x.com/EvanFieldlg/status/2113320917405520275)). The method is not published.
- Glean's CEO (Aug 2026) claims Tau cut tokens 81% against a competitor in an internal benchmark ([post](https://x.com/jainarvind/status/2092583118632849588)). *Vendor claim.*

Reddit threads on Notion Custom Agents and credits were searched for but not reached (reddit.com refused automated fetches). This leaves a gap in independent user reports on agent cost and reliability.

## 11. Plan and platform boundaries

| Capability | Notion | Superhuman Docs | Airtable | Glean |
|---|---|---|---|---|
| Agents that run on triggers | Business/Enterprise; credits since 4 May 2026 | Open beta, eligible bundle or paid Docs seat | Field agents "Run automatically"; automations | Agents; Tau desktop (status unknown) |
| Included AI allowance | 1,500 Standard + 500 Select credits per Business/Enterprise seat/month; Free/Plus "trial" ([pricing](https://www.notion.com/pricing)) | Not found | Free 500/user; Team 15,000; Business 20,000; Enterprise Scale 25,000 per paid user; packs $20–$400/month ([AI billing](https://support.airtable.com/articles/3378106230-airtable-ai-billing)) | FlexCredits, usage-based; no public prices |
| Meeting capture | Business/Enterprise; desktop 4.7.0+ | Via Fathom (separate product) | None | Glean Key / Customer Key customers |
| Connectors into AI search | Business/Enterprise; owner plus target-app admin to install; Gmail personal free | Go connectors: Docs, Google, Microsoft, Slack, Jira/Confluence | Not a search product | 275+ (third-party count) |
| MCP | Yes; admin audit and revocation | Public beta | All plans, API rate limits | Yes; single approval card |
| Verification | Business/Enterprise (help) vs Enterprise (pricing) | — | — | Yes |
| Export disable | Enterprise | Not found | Enterprise admin setting | — |
| Platforms | Web, desktop, mobile; Notetaker desktop/mobile | Web, mobile; Databases on mobile Dec 2026 | Web, mobile | Web, desktop (Tau: macOS/Windows), mobile |

## 12. Open-source projects

Figures from the GitHub API, 13 Dec 2026. "Last push" is the latest push to any branch.

| Project | Role | Stars | Licence (from LICENSE file) | Latest release | Last push |
|---|---|---|---|---|---|
| [Onyx](https://github.com/onyx-dot-app/onyx) | Permission-aware search + chat over connectors | 33.8k | MIT outside `ee/`; `ee/` under Onyx Enterprise License | v5.2.0, 3 Dec 2026 | 13 Dec 2026 |
| [AppFlowy](https://github.com/AppFlowy-IO/AppFlowy) | Notion-style docs + databases, AI, meetings | 80.4k | AGPL-3.0 | 0.15.3, 11 Dec 2026 | 11 Dec 2026 |
| [AFFiNE](https://github.com/toeverything/AFFiNE) | Docs + whiteboard + databases | 82.9k | MIT, except `packages/backend` under AFFiNE EE licence | v0.27.4, 18 Aug 2026 | 13 Dec 2026 |
| [Docmost](https://github.com/docmost/docmost) | Team wiki with bases, verification, AI, MCP | 22.7k | AGPL-3.0 (some features marked enterprise) | v0.98.1, 2 Dec 2026 | 13 Dec 2026 |
| [Outline](https://github.com/outline/outline) | Team wiki with MCP | 41.6k | BSL 1.1 (no "Document Service" use); not OSI | v1.13.0, 15 Nov 2026 | 13 Dec 2026 |
| [BookStack](https://github.com/BookStackApp/BookStack) | Structured wiki | 19.2k | MIT | v26.12, 8 Dec 2026 | 13 Dec 2026 |
| [Baserow](https://github.com/baserow/baserow) | Airtable-style database, builder, agents | 6.6k (GitHub mirror; main dev historically on GitLab) | MIT for OSE; `premium/`, `enterprise/` separate | 3.0.1, 10 Dec 2026 | 13 Dec 2026 |
| [NocoDB](https://github.com/nocodb/nocodb) | Airtable-style database | 65.7k | Sustainable Use License (internal business use; not OSI), updated 29 Jan 2026 | 2026.11.0, 26 Nov 2026 | 12 Dec 2026 |
| [Teable](https://github.com/teableio/teable) | Airtable-style database on Postgres | 22.1k | AGPL-3.0 core apps; other parts separate | rolling, 12 Dec 2026 | 13 Dec 2026 |
| [Grist](https://github.com/gristlabs/grist-core) | Relational spreadsheet | 12.2k | Apache-2.0 | v1.7.23, 28 Nov 2026 | 12 Dec 2026 |
| [SiYuan](https://github.com/siyuan-note/siyuan) | Local-first block notes | 47.7k | AGPL-3.0 | v3.9.0, 10 Dec 2026 | 13 Dec 2026 |
| [Logseq](https://github.com/logseq/logseq) | Local-first outliner | 45.9k | AGPL-3.0 | 2.0.4, 4 Dec 2026 | 13 Dec 2026 |
| [Anytype](https://github.com/anyproto/anytype-ts) | Local-first objects | 9.2k | Any Source Available License 1.0; not OSI | v0.57.13-beta, 6 Dec 2026 | 11 Dec 2026 |

Adjacent RAG engines that teams put behind a wiki: [RAGFlow](https://github.com/infiniflow/ragflow) (95.5k stars, Apache-2.0, v1.1.0 on 7 Dec 2026) and [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm) (69.2k, MIT, v1.21.0 on 11 Dec 2026). [Khoj](https://github.com/khoj-ai/khoj) (38.4k, AGPL-3.0) last pushed on 2 Aug 2026, and its latest release is a March beta. *Inference:* activity has slowed.

**What the code shows.**

- **Onyx's permission boundary is a licence boundary.** Per-source permission sync lives under `backend/ee/onyx/external_permissions/`, which has modules for Confluence, Google Drive, Slack, SharePoint, Salesforce, Jira, GitHub, Zendesk and others ([repository](https://github.com/onyx-dot-app/onyx/tree/main/backend/ee/onyx/external_permissions)). The docs confirm: "Permission syncing is available on Business, Enterprise, and Cloud plans". On the Community Edition, "Sync with GitHub is locked, and connectors are visible to everyone" ([GitHub connector](https://docs.onyx.app/admins/connectors/official/github.md)). Salesforce gets `post_query_censoring.py`, which hides field values after retrieval instead of syncing document ACLs. GitHub users are matched to Onyx users by the *public* profile email. Business is $20/user/month; Enterprise adds data exports, SSO and on-prem ([pricing](https://onyx.app/pricing)). *Inference:* a self-hosted free Onyx is permission-aware only through manual document sets and groups (the latter also Business+). Mirrored source permissions need a paid licence.
- **AppFlowy** shipped anchored "linked database views" that follow the source database as rows change; every client must support the format before an admin enables it ([0.15.3](https://github.com/AppFlowy-IO/AppFlowy/releases/tag/0.15.3)). It also added multi-database dashboards ([0.15.0](https://github.com/AppFlowy-IO/AppFlowy/releases/tag/0.15.0)), and its AI Meeting controls disable themselves when the server reports transcription unavailable ([0.15.2](https://github.com/AppFlowy-IO/AppFlowy/releases/tag/0.15.2)). A November fix "restored reciprocal relation links when duplicating database rows" ([0.15.1](https://github.com/AppFlowy-IO/AppFlowy/releases/tag/0.15.1)), showing that relational integrity is still being hardened.
- **AFFiNE's** client is MIT, but the server package's licence says it "may only be used in production" under AFFiNE's subscription terms ([backend LICENSE](https://github.com/toeverything/AFFiNE/blob/canary/packages/backend/server/LICENSE)). *Inference:* self-hosting a team server is not unconditionally open source. Its last tagged release is from August, though the default branch is active.
- **Docmost** moved in four months (Oct–Dec 2026) through integrations, bases with relations and timeline, page verification with reset-on-edit, block-level AI edits, MCP template tools, space trash, access inspection and a workspace-wide "Disable export" switch ([v0.97.0](https://github.com/docmost/docmost/releases/tag/v0.97.0); [v0.98.0](https://github.com/docmost/docmost/releases/tag/v0.98.0); [v0.98.1](https://github.com/docmost/docmost/releases/tag/v0.98.1)). It is pre-1.0. The 0.98.0 hardened Docker image removed the shell, `curl` and `pnpm`, which breaks customised health checks; the release notes give the replacement.
- **Outline** adds MCP features every release ("show what changed in a document" in [v1.12.0](https://github.com/outline/outline/releases/tag/v1.12.0)), plus Open Knowledge Format import ([v1.11.0](https://github.com/outline/outline/releases/tag/v1.11.0)) and expiring public share links ([v1.13.0](https://github.com/outline/outline/releases/tag/v1.13.0)). Its BSL bars offering it as a commercial "Document Service". A 2025 issue asked why "AI answers" could not be disabled ([#9437](https://github.com/outline/outline/issues/9437)).
- **Baserow 3.0** (Dec 2026) adds an Agent Builder to create agents that "answer questions and run tasks in your workspace", and lets users share workspace applications as templates ([3.0.1](https://github.com/baserow/baserow/releases/tag/3.0.1)). In an Airtable-style OSS database, these are the closest equivalents to Omni and field agents found.
- **NocoDB** looks open source on GitHub but its Sustainable Use License limits use to "internal business purposes or for non-commercial or personal use" ([LICENSE](https://github.com/nocodb/nocodb/blob/develop/LICENSE.md)). Teams reselling hosted workspaces would hit that limit.

## 13. Unknowns worth testing before relying on any claim above

- Whether a Notion Custom Agent run can be reverted as one unit, and whether the verified-page badge disappears on expiry.
- How Notion exports relation properties today.
- Glean's revocation lag for indexed (non-real-time) sources, whether verification affects ranking, and Tau's release status.
- Superhuman Docs' documented knowledge-search permissions (the Coda Brain help page returned 403) and the Fathom integration plan.
- Airtable's per-plan record limits after the ownership change, and the fate of Hyperagent.
- Citation faithfulness in any of these products, measured on the same question set.
