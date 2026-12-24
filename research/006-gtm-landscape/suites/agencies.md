# Agency suites: running many client businesses from one account

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

An agency suite lets one operator run marketing, messaging, billing and now AI agents for many small businesses. HighLevel is the reference product for this category. Vendasta, DashClicks and SuiteDash sell to the same agencies but split tenancy, billing and fulfilment differently. This chapter follows one agency from its first client to its second and then through a client's departure. It records what each product documents, what practitioners report and where the public evidence runs out.

Evidence labels used below: **documented** (current vendor docs, pricing or changelog), **demonstrated** (a public walkthrough or worked example from the vendor), **operator-reported** (a practitioner's own account), **inference** (our reading across sources) and **unknown**. "Plan-specific" marks behaviour that depends on the agency's tier. Help-centre pages carry a "Modified on" date that often trails the feature's release, so dates below give both when they differ.

## Agency, sub-account and the token between them

HighLevel has two tenancy levels. The agency owns the subscription, the billing relationship with HighLevel and every client workspace. Each client business lives in a **sub-account**, which the API reference still labels "Sub-Account (Formerly location)" ([API docs](https://marketplace.gohighlevel.com/docs/other/mcp)). The two words appear interchangeably across help articles and API fields such as `locationId`.

The split runs through authentication (documented). An OAuth app installed at agency level receives a `Company` token. To act inside one client, the integration exchanges it for a location token through a dedicated endpoint ([OAuth 2.0 guide](https://marketplace.gohighlevel.com/docs/Authorization/OAuth2.0)). Access tokens last a day and refresh tokens a year. Rate limits are counted per Marketplace app per resource: 100 requests per 10 seconds and 200,000 a day for each sub-account or company ([OAuth FAQ](https://marketplace.gohighlevel.com/docs/oauth/Faqs/index.html)). Private Integration Tokens exist at both levels. They are static OAuth tokens with chosen scopes that do not refresh unless rotated in the UI ([Private Integrations](https://marketplace.gohighlevel.com/docs/Authorization/PrivateIntegrationsToken)).

For a builder, this means every per-client action needs a resolved sub-account first. An agency-wide view is a fan-out across many location tokens, each with its own rate budget (inference).

## What the $497 tier now gates

HighLevel's pricing page lists Starter at $97 a month, Unlimited at $297 and Founder at $497 ([pricing](https://www.gohighlevel.com/pricing), fetched 16 December 2026). HighLevel's own post dated 7 November 2026 says Founder "completely replaces the $497 Agency Pro tier" ([Meet the HighLevel Founder plan](https://www.gohighlevel.com/post/meet-the-highlevel-founder-plan)). Third-party recaps place the announcement at the LevelUp keynote on 27 October ([Michael Reimer recap](https://michaelreimer.ai/levelup-2026/)). The same pricing page FAQ still calls the tier the "Pro Plan" and "Agency Pro". It also showed Founder's annual price ($2,970) below Unlimited's ($4,970) on the day we fetched it. We could not tell whether that was a Cyber Week promotion or an error.

The documented plan boundaries that matter for a second client are these:

| Capability | Unlimited ($297) | Founder ($497) |
| --- | --- | --- |
| Sub-accounts | Unlimited | Unlimited |
| Usage billing to clients | "Pass-through billing" at cost | Rebilling with markup |
| SaaS Mode (self-serve plans that create sub-accounts) | No | Yes |
| API | "Basic API access" | "Advanced API access" |
| AI Employee rebilling | No | Yes, plus the $20 Starter AI plan for clients |
| A2P Console, Workflow Maps, Custom Navs, Meeting Rooms | No | Yes |

Sources: [pricing page](https://www.gohighlevel.com/pricing), [Founder post](https://www.gohighlevel.com/post/meet-the-highlevel-founder-plan), [AI products pricing](https://help.gohighlevel.com/support/solutions/articles/155000006652-ai-products-pricing) (modified 10 December 2026). Starter is limited to three sub-accounts, according to the pricing FAQ. December's changelog keeps adding Founder-only items, such as a "Powered by" footer for restaurant sites on 16 December ([changelog](https://ideas.gohighlevel.com/changelog)). Feature gating is moving toward the top tier (inference).

## How money moves: wallet, reselling and AI usage

**The agency wallet always pays first** (documented). LC Phone, LC Email, AI usage, email validation and premium workflow actions draw from a prepaid agency wallet that reloads the agency's card. When rebilling is on, the agency's own Stripe account charges the client's card to fill a sub-account wallet. HighLevel's Stripe never charges a client directly ([Rebilling, Reselling and Wallets Explained](https://help.gohighlevel.com/support/solutions/articles/155000002095-rebilling-reselling-and-wallets-explained), modified 30 September 2026). If a wallet hits zero, services may stop.

**Rebilling was renamed "usage-based reselling"** in a unified Reselling page with Subscription, Usage and Marketplace tabs. It adds a global default markup that applies to new and existing SaaS locations unless overridden per sub-account. This page is a Labs feature, enabled from the agency dashboard ([Unified Reselling Experience](https://help.gohighlevel.com/support/solutions/articles/155000008356-unified-reselling-experience-in-highlevel-wallet), modified 5 August 2026).

**AI can be billed at a flat rate.** For Conversation AI and Voice AI, an agency can choose a fixed price per message or minute for each product and sub-account instead of a token multiplier. HighLevel still charges the agency by tokens, and the spread is the agency's margin or loss ([Fixed-Rate Re Billing for AI Products](https://help.gohighlevel.com/support/solutions/articles/155000008422-fixed-rate-rebilling-for-ai-products), modified 11 August 2026).

**AI Employee plans are per sub-account** (documented, plan-specific). Starter costs $20, Growth $50 and Unlimited $97 a month. Starter is only available to Founder agencies. Managed Agents, HighLevel's new autonomous agents, are billed by run. Starter includes none, Growth includes 100 runs a month and Unlimited 2,500. A run is one chat session, one triggered event or one scheduled invocation. Each account gets 30 free test runs a month. Beyond the allowance, extra usage is paused by default until the agency turns on Extra Usage. Rebilling AI Employee usage requires the $497 plan. Agency admins see spend, token and model-level usage per location in the AI Suite ([AI products pricing](https://help.gohighlevel.com/support/solutions/articles/155000006652-ai-products-pricing)).

**SaaS V1 and V2 run side by side.** V1 keeps Stripe as the system of record and supports plan-change proration. V2 keeps subscriptions in a chosen "Agency Sub-Account", supports several payment providers and does not prorate plan changes ([SaaS V1 vs SaaS V2](https://help.gohighlevel.com/support/solutions/articles/155000007968-saas-v1-vs-saas-v2-what%E2%80%99s-the-difference-), modified 28 September 2026). An agency choosing V2 to accept a non-Stripe provider gives up proration on upgrades.

Operators describe where this model pinches. On HighLevel's public ideas board, a SaaS-mode user asked in November 2025 for included usage plus overage pricing and caps, because "we can rebill things like emails, SMS, calls ... with a simple multiplier" only. In April 2026 a European agency selling only Voice AI replied that a dollar multiplier cannot produce a stable euro price per minute ([ideas board post](https://highlevel.canny.io/saas/p/usage-based-saas-rebilling-with-included-limits-overage-pricing)). The August fixed-rate option answers part of this for AI products only. Another request from January 2026 asks HighLevel to bill usage to clients directly. The poster says rebilling forces white-label partners to carry working capital and pad prices for Stripe fees and transaction taxes ([ideas board post](https://ideas.gohighlevel.com/saas/p/allow-usage-rebilling-to-be-handled-directly-by-highlevel-white-label-saas)). Both posts are operator-reported and have few votes.

## Snapshots: the second client's starting point

A snapshot copies configuration assets from a source sub-account into others (documented). The current list includes workflows and triggers, Agent Studio agents, Conversation AI and Voice AI agents, knowledge bases, calendars, pipelines, custom fields and objects, funnels and websites, email templates, dashboards and WordPress sites. Contacts, conversations, appointments, reputation data, Stripe connections and third-party integrations do not copy. Some loaded assets need follow-up: WhatsApp templates need Meta approval and Voice AI agents need a phone number ([What is a Snapshot](https://help.gohighlevel.com/support/solutions/articles/48000982511-what-is-a-snapshot-), modified 9 October 2026).

Snapshots do not update themselves. An agency refreshes a snapshot from its source account and reviews an Add, Update or Remove label per asset before confirming. Failed assets can be retried on their own. **Push Update** then sends selected assets to sub-accounts inside the same agency that previously imported the snapshot. External agencies must re-import from a new link. If a refresh deletes workflow steps, contacts waiting on those steps are removed and logged as "Removed by - Snapshot Refresh" ([Refresh or Update Snapshots](https://help.gohighlevel.com/support/solutions/articles/48000982583-refresh-or-update-snapshots), modified 27 November 2026).

No undo exists for a push. The ideas board request to revert a snapshot update has 493 votes and was marked "planned" on 23 June 2026. Merged requests ask to uninstall a snapshot or reverse a load when an agency revokes intellectual property during a transfer. On 22 November 2026 a Marketplace developer replied that their app can archive stray custom fields, values, tags and trigger links left by a bad push. The same reply says "there's no API" to undo the push itself ([ideas board post](https://ideas.gohighlevel.com/snapshots/p/delete-subaccounts-from-snapshot-push-update)). Operators are building cleanup tools around this gap (operator-reported).

## Operating the second client

Putting the documentation together, the path from one client to two on a Founder agency looks like this (inference from the docs cited above):

1. **Create the sub-account and load the snapshot.** Under SaaS Mode, a paid checkout can create the sub-account automatically. Otherwise the agency creates it by hand.
2. **Reconnect everything that does not travel.** That means Google and Meta logins, the client's Stripe, the domain and DNS, and each integration. Voice AI agents need a number assigned.
3. **Provision messaging.** Buy LC Phone numbers and register A2P 10DLC for US SMS. Founder agencies get an A2P Console across clients. Choose LC Email or the client's own sending domain.
4. **Set money rules.** Enable usage-based reselling and decide the markup or fixed AI rate. Pick an AI Employee plan, or leave the client on pay-per-use and the agency wallet.
5. **Connect agents.** Install Marketplace apps per sub-account or in bulk, or authorize an MCP client for this sub-account (next section).

The exception paths are where time goes. A2P review, WhatsApp template approval and DNS propagation depend on outside parties. A snapshot load can fail asset by asset. A client whose AI allowance runs out stops getting AI replies until someone enables extra usage. Each of these is documented individually, and we found no single checklist from HighLevel that sequences them.

## AI agents and the MCP server

**Managed Agents** were the agent headline of LevelUp. On 15 December HighLevel announced vector search over long documents with page-level citations and "up to 56% fewer tokens" ([changelog](https://ideas.gohighlevel.com/changelog), [Managed Agents announcement](https://ideas.gohighlevel.com/announcements/managed-agents-smarter-document-understanding-with-vector-search)). An independent December digest also reports a Test switch that replays a trigger on a real record and lets Ask AI draft or edit an agent. In that digest, testing, publishing and live runs need approval ([GHL Weekly, verified 15 December](https://www.ghlweekly.app/updates/highlevel-updates-december-2026/), affiliate-disclosed). Agent Studio agents are snapshot assets, so an agent built for one client can be copied to the next.

**The MCP server is OAuth-first and per-client.** The current setup guide was modified on 3 December 2026 ([How to Use the HighLevel MCP Server](https://help.gohighlevel.com/support/solutions/articles/155000005741-how-to-use-the-highlevel-mcp-server)) and documents the following:

- Separate endpoints exist for Claude clients (`/mcp/anthropic/v2`), OpenAI clients including Codex (`/mcp/openai/v2/`) and Cursor (`/mcp/cursor/v2`), plus listed apps in ChatGPT, Muse and Grok Bot. An August article explains that each client has its own OAuth app, so "scopes granted to Claude remain separate from scopes granted to other clients" ([Increased Scopes](https://help.gohighlevel.com/support/solutions/articles/155000008391-highlevel-mcp-for-anthropic-increased-scopes)).
- The server exposes four tools: `list_locations`, `search_operations`, `describe_operation` and `execute_operation`. Every operation targets one authorized sub-account. Sensitive and irreversible operations get "confirmation and safety checks". The user revokes access from their LeadConnector account.
- A connection is either bound to one sub-account or, where the multi-sub-account (bulk) installation is enabled, spans the sub-accounts chosen during install. The guide says agency-wide connections are "rolling out". Requests outside the selection are refused.
- Private Integration Tokens are no longer required for these clients.

The published numbers drifted during 2026. In August the Claude article described 625 operations across 40 domains, a "5-tool facade" and "one connection equals one location, never agency-wide" ([Increased Scopes](https://help.gohighlevel.com/support/solutions/articles/155000008391-highlevel-mcp-for-anthropic-increased-scopes)). Its sibling article from the same week described agency connections and six tools ([Multi-Account Support for Claude](https://help.gohighlevel.com/support/solutions/articles/155000008360)). The marketplace page now lists 717 actions across 38 feature areas and offers previews of a proposed request before it is sent ([MCP Server docs](https://marketplace.gohighlevel.com/docs/other/mcp)). Anyone integrating should read the live `search_operations` result. A memorized count will go stale (inference).

Two limits stand out. The marketplace table lists only two Agent Studio actions ("List my agents"), so an outside assistant can find HighLevel's agents but mostly cannot build them through MCP (documented, as of the fetch). Third-party servers and connectors predate the official one and remain in circulation with PIT-based scopes, for example [hridayshah7/gohighlevel-mcp](https://mcpservers.org/servers/hridayshah7/gohighlevel-mcp) (the listing site blocked our direct fetch) and [Carly](https://www.usecarly.com/blog/how-to-connect-multiple-gohighlevel-sub-accounts-to-claude/). We did not test them.

## When a client leaves, or the agency stops paying

HighLevel offers three exits, each with its own losses (documented).

**Transfer to an existing agency.** Only the agency owner, or an admin they authorize, can send a transfer. It needs the receiving agency's Relationship Number, and the receiver must approve. The whole sub-account moves with its contacts and history. Phone numbers move only if both agencies use LC Phone, and then A2P registration stays with them. If either side uses Twilio, the parties must port numbers themselves. An agency-assigned dedicated email domain is removed and a dedicated IP is unassigned ([Sub-Account Transfers](https://help.gohighlevel.com/support/solutions/articles/155000002031-sub-account-transfers-transfer-sub-account-to-an-existing-agency), modified 7 August 2026). Bulk transfers are accepted or rejected as a set.

**Eject to a new agency.** The client becomes its own $97 agency, and the ejecting agency earns a 40% affiliate commission on renewals. Funnels, calendars, contacts and sub-account API keys travel. Workflows arrive set to Draft. All auth connections are deleted, including Google, Facebook and QuickBooks. Sub-account Stripe fields are cleared and Smart Lists do not travel. SaaS Mode is switched off before the move. Active add-ons such as WordPress, Yext, WhatsApp and dedicated IPs must be cancelled first, and domains re-added ([Eject Sub-Account to a New Agency](https://help.gohighlevel.com/support/solutions/articles/155000003465-sub-account-transfers-eject-sub-account-to-a-new-agency), modified 22 April 2026).

**Agency cancellation.** Every sub-account loses access at once and automations stop. Phone numbers and A2P registrations are deleted after 14 days and are billed until then. Other data is kept for 90 days for reactivation and then permanently deleted. Reminder emails go out at 60, 30 and 5 days ([What happens to your data when you cancel](https://help.gohighlevel.com/support/solutions/articles/155000004281), modified 7 December 2026).

The client cannot start any of these moves alone. A HighLevel implementer that sells recovery help says it has handled unresponsive agencies "multiple times" and urges sub-account owners to secure exports early ([GHL Scale Up](https://www.ghlscaleup.com/blog/what-happens-ghl-sub-account-agency-closes), updated May 2026, operator-reported with a commercial interest). For a product that holds agents and client data on a client's behalf, the agency's billing status is a single point of failure the client does not control (inference).

## Alternatives built on different tenancy

The main differences among these suites are who owns each client account and how the agency pays.

### Vendasta: minimum spend and a product catalogue

Vendasta splits the agency's **Partner Center** from each client's white-labelled **Business App**. It charges no subscription. The agency commits to a monthly minimum spend on wholesale products and AI Employees: Starter $99 with co-branding and no contract, Professional $499 with a white-label portal and a one-year contract, Premium $999 with a multi-location portal ([Vendasta pricing](https://www.vendasta.com/markdown/pricing.md), fetched 16 December 2026). The first month's minimum is paid as a platform fee at signing. Search snippets of G2's listing show a different Premium minimum ($1,249, updated April 2026), and G2 blocked our direct fetch, so quotes should be checked with Vendasta ([G2](https://www.g2.com/products/vendasta-ai-platform/pricing)).

AI work is moving to metered credits. From 1 November 2026, Conversations AI usage appears as AI Credits in Business App and in Partner Center's Premium Reports. From 1 January 2027, included credits apply each calendar month: 4,350 for Standard, 5,850 for Pro and 23,000 for Premium. Packs can be bought, and new AI work pauses at zero while a live call still finishes. Social, SEO, CRM and Reputation AI follow at unannounced dates ([Vendasta changelog, 2 November 2026](https://roadmap.vendasta.com/changelog/now-live-see-ai-credits-usage-for-conversations-ai-credits-apply-starting-januar)). The design avoids open-ended overage charges, which is the opposite trade-off to HighLevel's wallet (inference).

Vendasta's AI Employees can call outside MCP servers. An official Vendasta MCP server for outside agents has not shipped as far as we can find. A trade-news item reports that admins can connect any public MCP server to Business App and give its tools to AI Employees. Private and locally hosted servers are excluded ([WeekCRM, 29 October 2026](https://www.weekcrm.com/news/2026-10-29-vendasta-connects-ai-employees-to-any-public-mcp-server), secondary). An official Vendasta MCP server was put on the "H2 2026 roadmap" by a Vendasta employee in May. Partners asked for an ETA in August, September and October, with no answer posted ([roadmap item](https://roadmap.vendasta.com/ai-workforce/p/official-vendasta-mcp-model-context-protocol)). Zapier publishes a third-party [Vendasta MCP](https://zapier.com/mcp/vendasta) listing. Recent changelog entries on 15 December cover knowledge-file fixes for AI Employees and scheduled forms ([changelog](https://roadmap.vendasta.com/changelog)).

### DashClicks: software plus fulfilment

DashClicks sells one software plan, DashClicks Pro at $199 a month, with unlimited sub-accounts and users. A separate fulfilment centre needs no subscription and charges per white-label service such as ads, SEO, listings and social posts ([DashClicks pricing](https://www.dashclicks.com/pricing)). InstaSites, its AI site builder, costs $0.10 per build ([InstaSites](https://www.dashclicks.com/software/instasites)). We found no first-party MCP server or public agent API. Zapier lists a third-party [DashClicks MCP](https://zapier.com/mcp/dashclicks). Review-site pages for DashClicks blocked our fetches, so we report no ratings.

### SuiteDash: one account per business, now with MCP

SuiteDash is built around one business account with unlimited client portals at a flat price: Start $19, Thrive $49 and Pinnacle $99 a month ([pricing](https://suitedash.com/pricing/)). Agencies that want a separate account for each client use **SU1TE**, the renamed reseller programme. It is by application, requires the partner to hold a retail Pinnacle account and charges $14, $34 or $69 per client account per month. Partners manage child accounts from a dashboard and act as Global Admin while the client is Super Admin. White-labelling each child account is a setup task. AUTOP1LOT, for selling a branded SaaS product, costs $1,499 a year ([SU1TE programme](https://suitedash.com/reseller-program.md)).

SuiteDash documents an official MCP server, in a page updated 13 December 2026, with more than 400 tools across 25+ toolkits. Users sign in with their SuiteDash login. Reads change nothing. Changes, deletions and anything reaching clients require confirmation in the AI app, except five staff-only draft types. Each change is attributed, for example "Maya Chen (via Claude)". Admins grant MCP access by role or person and choose which tools and Skills each gets, and client portal users cannot connect an AI app ([SuiteDash MCP](https://suitedash.com/ai-agents/)). A third-party review published on 20 July 2026 does not mention it, which suggests the server is recent (inference from [MakerStack](https://makerstack.co/reviews/suitedash-review/)). Of the four suites, SuiteDash publishes the most explicit permission and attribution model for outside agents (documented, untested by us).

## Migrations, adoption and what practitioners report

Public first-hand migration accounts are scarce. An [agency handover discussion on 21 September](https://www.reddit.com/r/gohighlevel/comments/1wmj852/how_do_you_stop_clients_breaking_workflows_after/) describes clients editing workflows or stage names, with missing follow-ups noticed weeks later. Replies suggest narrower roles and backups. One respondent sells an export tool. This is an operator report, without a reproducible incident log.

- **HighLevel to SuiteDash.** A verified AppSumo buyer wrote on 18 January 2026 that they "switched from GoHighLevel to SuiteDash to lower my operating costs and simplify my tech stack" about a year earlier. They warn of "a steep learning curve" and that "everything must be built and customized" before use ([AppSumo review](https://appsumo.com/products/suitedash/reviews/1-year-and-strong-372106/), operator-reported, lifetime-deal buyer).
- **HighLevel to Vendasta.** We found guides and no first-hand story. A comparison site describes the move as CSV export and rebuild. Workflows, funnels and pipeline logic do not carry over, and nothing replicates snapshots ([HelpCompare guide](https://helpcompare.com/gohighlevel-to-vendasta-migration/), secondary). A HighLevel implementer notes that leaving Vendasta means clients' product subscriptions stay behind ([HL Growth Partner](https://hlgrowthpartner.com/post/gohighlevel-vs-vendasta-agency-cost-fit-2026), affiliated).
- **Into HighLevel.** Secondary roundups cite July 2026 r/gohighlevel threads in which owners moved clients onto HighLevel and cancelled ActiveCampaign, Calendly and ClickFunnels ([The Stack Insiders](https://www.thestackinsiders.com/blog/gohighlevel-pricing-reddit)). We could not open the threads to confirm them.

Most "alternatives" pages in this space are affiliate or vendor content, including SuiteDash's own [GoHighLevel alternative page](https://suitedash.com/gohighlevel-alternative-white-label/). We used them for mechanics and prices and not for verdicts.

**Adoption figures are all vendor claims.** SuiteDash says it serves 20,000+ businesses ([SuiteDash MCP page](https://suitedash.com/ai-agents/)). HighLevel [counts businesses](highlevel.md#why-highlevel-is-in-this-study), which can include clients of one agency. A widely repeated figure is more than 120,000 customers as of March 2026, which we saw only in secondary compilations ([Victory Sales Agency](https://victorysalesagency.com/blog/gohighlevel-statistics)). HighLevel publishes no revenue, and estimator sites disagree ([NorthMetric](https://www.northmetric.io/estimate/highlevel)). None of these measures the agencies running a second client or AI agents in production. The clearest signal of active operator use is the HighLevel ideas board, where snapshot reversal reached 493 votes.

## What account access would settle

- **On a Founder trial agency:** whether the multi-sub-account MCP installation is offered yet, the exact consent scopes and what `search_operations` returns for Managed Agents. Also whether destructive operations prompt in Claude Code.
- **On a second sub-account:** the real sequence and elapsed time for snapshot load, LC Phone purchase, A2P approval and wallet setup. We would also check whether fixed-rate AI billing appears on the client's invoice as documented.
- **On a transfer test between two trial agencies:** which assets survive, whether Managed Agents and knowledge bases move intact and what a Twilio-backed agency must do by hand.
- **On Vendasta Partner Center:** whether inbound MCP connections appear for Business App admins, what credit packs cost after 1 January 2027 and how an account is cancelled or moved out.
- **On SuiteDash and a SU1TE child account:** whether a partner's MCP connection can reach child accounts or only their own, and how the "via Claude" attribution shows in audit history.
- **On DashClicks:** whether any API or export exists for a sub-account beyond Zapier.
