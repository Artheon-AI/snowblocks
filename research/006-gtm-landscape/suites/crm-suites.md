# From form fill to support ticket: HubSpot, Salesforce, Zoho One and Dynamics 365

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

Take a six-person software company. A visitor fills in a demo form. Marketing scores the contact, a seller works the lead, a deal closes, an invoice goes out and the new customer later opens a chat about a refund. This chapter follows that record through the CRM suites that small teams most often weigh: HubSpot, Salesforce's Starter and Pro Suites, Zoho One and Dynamics 365. At each step it asks who or what owns the record, where an AI agent acts, what happens when the agent stops, and which plan the behavior depends on.

Labels used below:

- **Documented**: stated in the vendor's current help, pricing or developer pages.
- **Demonstrated**: shown publicly by the vendor or a third party running the product.
- **Operator-reported**: described by someone who uses or implements the product. Commercial interest is noted.
- **Plan-specific**: depends on tier, seat type or credit balance.
- **Inference** and **unknown** are marked where they apply.

## What the filings say about adoption

Adoption figures come in different units and should not be compared directly.

| Vendor | Figure | Unit and date | Source |
| --- | --- | --- | --- |
| HubSpot | 311,704 customers, up 12% | Paying customers at 30 Sep 2026 | [Q3 2026 release, SEC exhibit 99.1](https://www.sec.gov/Archives/edgar/data/0001404655/000119312526447249/hubs-ex99_1.htm), 4 Nov 2026 |
| HubSpot | $12,038 average subscription revenue per customer, up 4% | Q3 2026 | Same release |
| HubSpot | Net revenue retention 101%, down from 102% in Q2 | Q3 2026 | [Earnings Whispers summary](https://www.earningswhispers.com/epsdetails/HUBS/202609) and [PPC Land call coverage](https://ppc.land/hubspot-forecasts-q4-revenue-below-q3-as-growth-slows-to-12-from-17/) |
| Salesforce | $11.6B revenue, up 13% (includes $470M Informatica) | Quarter ended 31 Oct 2026 | [Q3 FY27 release via Yahoo Finance](https://finance.yahoo.com/markets/stocks/articles/salesforce-delivers-record-third-quarter-210100057.html), 2 Dec 2026 |
| Salesforce | 7.2B Agentic Work Units in the quarter, premium editions about 6% of Sales and Service Cloud licenses | Same quarter | Same release |
| Salesforce (Fin) | More than 30,000 companies | Fin's customer base at close, 10 Sep 2026 | [Salesforce press release](https://www.salesforce.com/news/press-releases/2026/09/10/salesforce-completes-acquisition-of-fin/) |
| Zoho Corporation | More than 1 million paying customers and 150 million users | All Zoho, ManageEngine and other units, 18 Feb 2026 | [Business Wire](https://www.businesswire.com/news/home/20260218799668/en) |
| Microsoft | Industry solutions cloud revenue up 10%, with bookings "continued to moderate" | Quarter ended 30 Sep 2026, Dynamics 365 not broken out | [Redmond Magazine](https://redmondmag.com/articles/2026/10/30/microsoft-revenue-jumps-as-azure-and-ai-demand--fuel-growth.aspx), 30 Oct 2026 |

HubSpot's own release lists "current demand and pricing headwinds, including changes in customer buying behavior for AI solutions" among its risks. Coverage of the call quotes CEO Yamini Rangan saying the Q2 headwinds "continued and became more pronounced in Q3", and guidance puts Q4 revenue growth at 12%. HubSpot is still adding customers, and those customers are upgrading and cross-buying more slowly. That matters for the journey below, because most of HubSpot's agent and handoff features sit at Professional and above.

Salesforce does not report a small-business customer count. Its quarter was led by large deals: eight customers each signed over $10M in new bookings. None of the four vendors discloses how many small customers run marketing, sales and service on one suite.

**Prominence is a separate signal.** Gartner's August 2026 Magic Quadrant for CRM Sales Platforms kept Salesforce and Microsoft as Leaders and moved HubSpot from Niche Player to Challenger and Zoho from Visionary to Challenger, according to [CX Today's report](https://cxtoday.com/crm/gartner-magic-quadrant-crm-sales-platforms-2026/) of 12 August 2026. The same report quotes concern about HubSpot's "depth" and notes Zia "was not available in the evaluated mobile app". The full Gartner report sits behind a paywall and was not read.

## HubSpot: one record, many meters

### Lead to seller

HubSpot keeps one contact record across hubs. The [lifecycle stage property](https://knowledge.hubspot.com/records/use-lifecycle-stages) tracks the marketing-to-sales handoff (documented). Sellers can also work a separate Leads object. The [manage leads article](https://knowledge.hubspot.com/records/manage-leads) (updated 8 December 2026) puts it in Sales Hub Professional and Enterprise, requires the object to be activated and a Sales seat for the workspace, and restricts edits to a qualified or disqualified lead's stage or owner to Super Admins (documented, plan-specific). That article does not explain how a qualified lead becomes a deal, so the exact conversion rule is unknown from public help.

The [Prospecting Agent](https://knowledge.hubspot.com/prospecting/use-the-prospecting-agent) (updated 16 November 2026) works from Starter upward in most hubs. It monitors companies for signals, recommends whom to enroll and drafts outreach per lead. For signal-based outreach, a seller reviews drafts in an Outreach queue and clicks "Start outreach". The article does not say whether trigger-based enrollment from a form or page view also waits for review (unknown). Credits are consumed per lead "regardless of how they were enrolled" (documented).

### Seller to service

The [Customer Agent handoff article](https://knowledge.hubspot.com/customer-agent/set-up-and-customize-the-customer-agents-handoff-process) (updated 26 October 2026) is the most precise public description of an agent-to-human handoff among the four vendors. It requires Professional or Enterprise plus credits (plan-specific). By default the agent hands off when it cannot answer, when the visitor asks for a person or when the agent is paused. Admins can add free-text triggers such as "Refund". Each channel can use live handoff, async handoff or no handoff.

The exception path needs care. With the "Team only" routing option the agent "will execute a handoff even if no users are currently available". A ticket can then sit in the status "Awaiting Human Assignment", which the article says "may require manually assigning the ticket". Only users with a Sales or Service seat can receive handoffs (documented). In the refund example, a customer who writes at night can reach a handed-off ticket that no one owns until morning.

Spotlight claims that handoffs now carry "full context attached" on the [Fall 2026 Spotlight page](https://www.hubspot.com/spotlight). That page labels many items as public or private beta, among them Customer Agent voice, the Knowledge Base Agent, Marketing Studio and HubSpot Work. It does not give tiers for most items.

### Service to payment

[Revenue Hub](https://www.hubspot.com/company-news/introducing-revenue-hub-quote-to-cash-finally-in-one-place) (page updated 18 June 2026) puts quotes, contracts, billing and payments in HubSpot, with payments through HubSpot Payments or Stripe. The [revenue agent](https://knowledge.hubspot.com/ai/understand-revenue-agent) (updated 23 November 2026, still badged Beta) chases open invoices. It offers two modes: "Review all emails" and "Review only when a customer replies". Replies to buyers always require review. Escalation triggers when an invoice is at least 90 days past due after two attempts, or when the buyer disputes. Credits are charged per invoice when outreach begins, whether or not the buyer pays (documented).

### Credits decide whether the agent keeps working

The [credits article](https://knowledge.hubspot.com/account-management/understand-hubspot-credits-and-billing) (updated 24 November 2026) sets the rules that every agent above depends on (documented):

- Included credits follow the account's highest tier. The [pricing page](https://www.hubspot.com/pricing/crm) lists 500 for Starter, 5,000 for Professional and 10,000 for Enterprise.
- Unused credits expire monthly.
- When included credits run out, usage-based features "pause" until reset or until the account buys capacity.
- Packs bought before 16 September 2026 default to auto-upgrade for the rest of the term. Packs bought on or after that date default to pay-as-you-go at $0.010 per credit.
- The default spend limit is 50% above total monthly credits. Only Super Admins and Billing Admins can change it.
- Free and view-only users cannot use credits.

Several independent and competitor sources report that Customer Agent moved from $1.00 per conversation to $0.50 per resolved conversation on 14 April 2026, for example [Macha's price tracker](https://www.getmacha.com/blog/help-desk-price-increases-2026) (a competing support-agent vendor). HubSpot's credits article points to a product catalog for per-action rates, which was not checked. The consequence for a small team follows from the documented rules (inference): a heavy month of prospecting can exhaust the shared pool and pause the support agent too, unless someone has set feature-level caps.

### What operators report

- **Customer-facing quality.** Macha's [review of Customer Agent](https://www.getmacha.com/blog/is-breeze-customer-agent-worth-it) (27 November 2026, competitor) summarises an October 2026 r/hubspot thread titled "Breeze is embarrassing, right?" ([thread](https://reddit.com/r/hubspot/comments/1xixcaz), not opened directly). The poster ran an education program. A chatbot sent the canned hiring reply, the visitor typed "ok", and the bot carried on with interview tips. An earlier March 2026 thread reports building a separate knowledge setup for the customer agent. Operator-reported, second-hand.
- **Handoff ends the conversation.** A May 2026 HubSpot Community post, quoted by [Pluno](https://pluno.ai/blog/hubspot-ai-agents) (a competitor), says the AI conversation ends as soon as handoff triggers. Operator-reported, second-hand.
- **Routing changes.** [Sidekick Strategies](https://www.sidekickstrategies.com/hubspot-updates/customer-agent-fallback-routing-sunset-rule-based-bots), a HubSpot partner, notes the removal of per-bot fallback routing on 27 April 2026, after which handoffs follow global settings.

## HubSpot beside Salesforce: where the sync breaks

Many teams run HubSpot for marketing and Salesforce for sales. HubSpot's [Salesforce sync-error article](https://knowledge.hubspot.com/salesforce/resolve-salesforce-integration-sync-errors) (updated 16 September 2026) lists eight error categories, including duplicates, permissions, picklists and property values. A Salesforce lead or contact "can't sync" when its email already exists on a HubSpot contact or a Salesforce duplicate rule fires. Failed records do not sync until someone fixes the cause and clicks Resync, 100 errors at a time (documented). The connector requires Professional or Enterprise.

Ownership and stage follow fixed rules (documented in HubSpot's integration help):

- After the first assignment, the most recently changed owner wins in both directions.
- A HubSpot owner who is not an active Salesforce user with matching name and email resets to the last Salesforce value.
- Lifecycle stage never moves backwards. A Customer stays a Customer even when a new Salesforce opportunity opens.

A [HubSpot Community thread](https://community.hubspot.com/t/hubspot-salesforce-sync-issue-mql-syncing-to-contact-instead-of-lead-in-sf/155497) opened 7 August 2026 shows the effect on a returning buyer. An existing Salesforce Contact became an MQL in HubSpot again. The sync updated the Contact and created no Lead, so the seller's lead queue never showed the new interest. A community expert called this "the expected behavior" because matching runs on email, and suggested modelling the event as an opportunity or campaign. The poster settled on creating Leads by hand (operator-reported).

[RevBlack](https://www.revblack.com/articles/hubspot-salesforce-integration-issues) (7 April 2026, a CRM consultancy that sells integration audits) lists six failure modes that "throw no error". These include last-write-wins conflicts, validation rules that fail silently and sync cycles too slow for urgent signals. One example is a rep calling 20 minutes after the contact unsubscribed. Its summary: "the integration was installed, not designed" (operator-reported, illustrative).

## Salesforce Starter and Pro Suites: AI included, actions counted

[Starter Suite costs $25 and Pro Suite $100](https://www.salesforce.com/small-business/pricing/) per user per month. Pro is billed annually under contract. Starter has no user maximum (documented). A [March 2026 Salesforce post](https://www.salesforce.com/blog/agentforce-in-salesforce-suites/) put record summaries and email drafting in the Free, Starter and Pro Suites and added the Employee Agent to Starter and Pro "with no setup or extra costs". Christine Marshall, a Salesforce MVP, tested a two-user Free Suite org for [Salesforce Ben](https://www.salesforceben.com/free-agentforce-for-small-business-an-admins-first-impressions/) (23 March 2026). Setup "took less than 30 seconds" and the first email draft was "a bit too formal and sales-heavy". She found no Agent Builder or Prompt Builder and concluded the newer features "can feel quite limited" without them (demonstrated).

On 2 December 2026 Salesforce published its [agent pricing and packaging update](https://www.salesforce.com/news/stories/agents-pricing-packaging-update/). It splits AI work into two classes (documented, mostly future-dated):

- **Personal agents** act as one user, including through Claude, ChatGPT, Microsoft Copilot or any MCP-capable client. Starter and Pro include 200 actions per user per month, against 5,000 on Core and Advanced and 12,500 on Max. General availability was set for 8 December 2026. Existing personal agents must be registered by 8 March 2027.
- **Enterprise agents** work for the whole org and consume Flex Credits: $0.01 for a single-object action and $0.10 for multi-object work or anything that triggers Flow or Apex. They are targeted for February 2027.
- Metering starts only after "at least 30 days' written notice".

The [Sales pricing page](https://www.salesforce.com/sales/pricing/) lists no Flex Credit allowance for Starter or Pro. A small team that wants an org-wide agent, such as one that answers every inbound chat, would therefore buy credits separately (inference). [Tech Times](https://www.techtimes.com/articles/332106/20261203/salesforce-sets-ai-agent-pricing-updates-triggering-flow-apex-automation-cost-10x-standard-rate.htm) (3 December 2026) highlighted the tenfold rate when an agent update triggers existing Flow automation. Teams with record-triggered flows would pay the advanced rate on routine updates (inference from the documented rule).

### Marketing lead to seller in Salesforce's own funnel

Salesforce bought Qualified, maker of the Piper inbound SDR agent, and has run Piper on salesforce.com since April 2026. Its [customer story](https://www.salesforce.com/salesforce-on-salesforce/agentic-presales-qualified-piper/) (29 July 2026) describes the handoff. Piper qualifies a site visitor in conversation, reads Sales Cloud routing rules and books the meeting on the right seller's calendar. It creates or updates the lead and attaches the transcript as an activity. Salesforce reports a 6% conversion rate and more than 60 meetings a week since April 2026, and says follow-up emails for visitors who do not book are still future work (demonstrated, self-reported). Nothing found shows Piper packaged for Starter or Pro customers.

### Service

The Fin acquisition brings a customer-service agent with over 30,000 customers. Salesforce says Fin will sit in AI Labs and keep serving its existing customers. No public document found describes Fin inside Starter or Pro Suite or a Starter Suite case handoff from an AI agent to a person (unknown). Salesforce's [Dreamforce recap for small teams](https://www.salesforce.com/blog/small-business/dreamforce-takeways-for-small-teams-2026/) (21 September 2026) names "digital teammates" for marketing, sales and service and calls Slack the "new front door" for small businesses. It gives no prices or dates. [SAASKOOL](https://www.saaskool.com/blog/dreamforce-2026-announcements-small-business), a New Zealand Salesforce partner, found that none of the Dreamforce announcements it read stated a price (published 18 September, updated 10 December 2026).

## Zoho One: one licence for everyone, records split by app

[Zoho One](https://www.zoho.com/one/pricing.html) costs US$37 per employee per month for the first year when every employee on payroll is licensed. The flexible plan costs US$90 per user for any number of users. Both are annual licences (documented). The page does not state AI credit terms. [Zia Agents](https://www.zoho.com/agents/) lists over 100 prebuilt agents, including a Sales Development Representative agent, and runs on Zoho-hosted models. Pricing is not shown on that page. Third-party guides report that building agents is free and model usage is billed above a free allowance. That figure was not confirmed with Zoho.

In Zoho, sales and service are separate apps connected by a sync. The [Zoho Desk integration article](https://help.zoho.com/portal/en/kb/desk/for-administrators/integrations-and-add-ons/articles/integrating-zoho-desk-with-zoho-crm) documents the following:

- Contacts, accounts and products sync, by default in both directions.
- CRM data is treated as master.
- Contacts match on primary email, accounts on name.
- Failed records appear in a failure log with a "Try Again" button. Sync history covers seven days.
- Tickets and attachments for products do not sync.

[Zoho CRM's FAQ](https://help.zoho.com/portal/en/kb/crm/faqs/crm-integrations/articles/zoho-crm-integration-zoho-desk) adds that Desk tickets appear in related lists on CRM records, matched on the sender's email. CRM users without a Desk licence can see tickets but cannot reply. A seller can see that a customer has an open refund ticket. Replying still means switching to Desk with a Desk seat (documented).

Moves into Zoho show the same email-keyed mapping problem. Zoho's [HubSpot migration tool](https://help.zoho.com/portal/en/kb/crm/data-administration/data-migration/articles/migrating-from-hubspot) runs over the HubSpot API. A user on [Zoho's community forum](https://help.zoho.com/portal/nl/community/topic/migration-hubspot-%c3%a0-zoho-crm?page=3) found that HubSpot contacts, which they treated as prospects, landed as Zoho contacts instead of leads (operator-reported). [CodeStringers](https://www.codestringers.com/articles/zoho-vs-hubspot) (26 June 2026, a Zoho partner) lists Zoho CRM Professional at $23 and HubSpot Sales Hub Professional at $100 per seat, and reports one anonymised client move from HubSpot to Zoho without figures.

Forrester's [ZohoDay 2026 note](https://www.forrester.com/blogs/zohoday-2026-one-stack-more-stakes/) (24 February 2026) calls Zoho's AppOS "a major next step in the consolidation of the underlying platform" and warns that "the platform layer becomes the primary risk surface". It does not discuss CRM.

## Dynamics 365: the agent keeps what it rejects

[Dynamics 365 Sales](https://www.microsoft.com/en-us/dynamics-365/products/sales/pricing) costs $65 (Professional), $105 (Enterprise) or $150 (Premium) per user per month, paid yearly. Prebuilt and custom agents need Copilot Credits and an Azure subscription. Premium includes 1,000 credits (documented). Microsoft has no suite for very small teams comparable to Starter Suite or Zoho One.

In [Customer Insights - Journeys](https://learn.microsoft.com/en-us/dynamics365/customer-insights/journeys/real-time-marketing-qualify-leads), a lead that meets qualification criteria is flagged sales-ready. Dynamics 365 Sales assignment rules can then route it to a seller, and those rules require Sales Enterprise or Premium. Scoring fails for leads without an associated contact (documented, plan-specific).

The [Sales Qualification Agent](https://learn.microsoft.com/en-us/dynamics365/sales/use-sales-qualification-agent) (updated 15 December 2026) runs in two modes:

- In research-only mode it hands high- and medium-fit leads to sellers.
- In research-and-engage mode it emails the lead. It hands over on fit, a positive reply or intent it cannot read, and when it is blocked on a question.

In both modes a low-fit lead is disqualified, the supervisor is notified and the lead "continues to be assigned to the agent". The [FAQ](https://learn.microsoft.com/en-ca/dynamics365/sales/sales-qualification-agent-faq) confirms disqualified leads "are not handed over to sellers". Supervisors can reassign them (documented). The exception path is explicit. A lead the agent misjudges stays out of seller view unless a supervisor reviews the disqualified list.

Microsoft's release-planning cadence also changed. [Advantage](https://www.advantage.co.uk/intelligence-hub/the-frontline/dynamics-365-customer-engagement-2026-release-wave-2), a Microsoft partner, reports that Microsoft retired the twice-yearly release waves in favor of continuous publishing (citing a 25 August 2026 announcement) and made Sales Agent in Microsoft 365 Copilot generally available in July 2026. The primary Microsoft announcement was not opened.

## Switching and migration accounts

Public first-person migration stories for these suites in the study window are scarce. Most accounts come from implementers who sell migrations:

- [Process Pro Consulting](https://www.processproconsulting.com/resources/the-salesforce-to-hubspot-migration-guide-nobody-writes) (27 May 2026, HubSpot Diamond partner) says "at least a third" of its dozens of Salesforce-to-HubSpot migrations "came to us as rescue projects". It recommends 90 to 120 days of planning plus a 30 to 60 day overlap. One client had 500 contact fields, about 200 in use.
- [Resonance Inbound](https://blog.resonanceinbound.com/moving-to-hubspot-what-we-would-do-differently) (12 May 2026, HubSpot partner) moves contacts with activity in the last 24 months, open deals and three years of closed deals. It drops fields empty in 90% of records and moves marketing first, then runs about a fortnight of dual deal reporting.
- Salesforce's [comparison page](https://www.salesforce.com/compare/salesforce-vs-hubspot/) claims switchers from HubSpot implement in 21 days on average and that 99% are satisfied, from 444 companies. These are vendor survey figures.

The pattern across these accounts (inference): teams migrate records easily and lose process rules. Lead-versus-contact models, owner mappings and lifecycle definitions do not carry over and must be redesigned on the target suite.

## Where the handoffs fail across suites

| Step | Failure | Where documented or reported |
| --- | --- | --- |
| Form fill to seller | A returning buyer matched by email updates an old record and creates no new lead | HubSpot–Salesforce Community thread, Zoho migration thread |
| Agent qualification | Rejected leads stay with the agent unless a supervisor reviews them | Microsoft Learn |
| Agent to human support | Handoff fires with no available human, and the ticket waits for manual assignment | HubSpot Customer Agent help |
| Any agent step | Shared credits run out and usage-based features pause | HubSpot credits help |
| Agent writes to records | Updates that trigger Flow or Apex move to the higher rate, once metering starts | Salesforce pricing post |
| Sales to service | Seller can see tickets but needs a Desk seat to act | Zoho CRM FAQ |
| Two-system stacks | Validation rules, picklists and duplicate rules block sync until someone resyncs | HubSpot sync-error help, RevBlack |

Each suite now also exposes records to outside agents. HubSpot's [remote MCP server](https://developers.hubspot.com/docs/build-with-ai/remote-mcp-server) lets an authorised agent read and write contacts, deals and tickets within the user's permissions and logs writes to the audit log. It blocks activity and conversation data when Sensitive Data is on (documented). Salesforce routes Claude and ChatGPT access through personal agents counted against the action allowance. Zoho advertises an [MCP server](https://www.zoho.com/mcp/) for its APIs. None of these vendors publicly documents how an outside agent's write interacts with that suite's own agent handoff states, such as a ticket waiting for human assignment (unknown).

## Limits of this evidence

- The Spotlight page and HubSpot's Q3 10-Q were read only in part. Beta labels for later Spotlight items are less certain.
- HubSpot's net revenue retention figure comes from call coverage and an earnings aggregator. The Zoho customer count and Microsoft's quarter come from news listings, because Business Wire and Redmond Magazine refused automated access during URL checks. SEC, Microsoft pricing and HubSpot Community pages also refuse simple automated checks but were read directly.
- The Reddit and HubSpot Community complaints about Customer Agent were read through competitor blogs, and the Reddit threads were not opened.
- Gartner's report, Microsoft's release-planning announcement and HubSpot's per-action credit catalog were not read.
- No Salesforce Starter Suite help article on AI-to-human case handoff was found.
- Vendor outcome figures were not tested. These include HubSpot's Spotlight multipliers, Piper's 6% conversion and Salesforce's 99% switcher satisfaction.
- Several third-party pages carry refresh dates later than the events they describe. Dates above are the event or publication dates stated on the page.

## What account access would settle

- **HubSpot Starter and Professional trial portals.** Whether a trigger-enrolled Prospecting Agent lead waits for review. The per-action credit rates in the product catalog. What a visitor sees when a handoff fires with no one available. Whether a credit pause stops Customer Agent mid-conversation.
- **A HubSpot portal connected to a Salesforce sandbox.** Reproduce the returning-buyer case and record which object a renewed MQL updates under each matching setting.
- **A Salesforce Starter or Pro trial.** How the 200 personal-agent actions are counted. Whether any service agent or Fin capability appears in the suite. Whether Starter case routing offers an AI-to-human handoff state at all.
- **A Zoho One trial.** Zia Agents usage pricing in the admin console. Whether a Desk ticket created by Zia shows in CRM before a human touches it.
- **A Dynamics 365 Sales trial with Copilot Credits.** Credits used per qualified lead. How supervisors see and reassign disqualified leads in practice.
