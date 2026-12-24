# Enrichment workbenches: Clay, Apollo and the AI-native challengers

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter traces how a list becomes a sendable, CRM-ready record in Clay, in Apollo, and in the newer API-first and agent-first tools (FullEnrich, Findymail, and the successors to Persana). It follows the record through the waterfall, the conditions that gate each step, the AI research that feeds personalization, the meters that charge for each step, reruns, and the handoff to a CRM or sender. It ends with what only account access would settle.

Evidence labels used below:

- **Documented**: stated in current vendor docs, pricing, changelogs or API references.
- **Demonstrated**: shown in a public repository, demo or reproducible public test.
- **Operator-reported**: a named practitioner, agency or reviewer describing their own use.
- **Inference**: this chapter's reading of the sources.
- **Unknown**: not answerable from public material.
- **Plan-specific**: true only on some tiers.

Most pages read here carry no visible publish date. Where a date appears it is given, and the chapter notes when it is a page refresh or a weekly roundup date rather than the date of the event.

## What changed between June and December 2026

| Date | Event | Source and label |
|---|---|---|
| 11 Mar 2026 | Clay splits its single credit into Data Credits and Actions | Third-party accounts agree on the date ([Yalc](https://www.yalc.ai/blog/clay-pricing-2026-actions-vs-data-credits/), [Revnu](https://revnu.partners/blog/clay-story)). Documented in Clay's [legacy plans doc](https://university.clay.com/docs/legacy-plans) as "March 2026" |
| 29–30 Mar 2026 | Persana team joins Rox. Platform sunset follows | [Rox](https://www.rox.com/articles/persana-ai-joins-forces-with-rox), [Persana](https://persana.ai/blogs/exciting-news-our-next-chapter) |
| 2 May 2026 | Persana platform shut, remaining data deleted after a 1 May export deadline | Secondary: [Ry Walker](https://rywalker.com/research/persana), [Beri](https://www.beri.net/article/clay-alternatives-2026-apollo-zoominfo-cognism-persana-data-credits-actions-pricing) |
| 22 Jun 2026 roundup | Clay Sandbox Mode for all users. Credit attribution by MCP user, Function and BYOK spend | [Clay changelog](https://www.clay.com/changelog) |
| 16 Jul 2026 | Clay adds open-weight models (Kimi K2.6, GLM 5.2) to Claygent | [Clay changelog](https://www.clay.com/changelog) |
| 9 Sep 2026 | Clay Series D, $115M at $7.1B, "more than 17k customers" | [Clay blog](https://www.clay.com/blog/series-d) |
| 15 Sep 2026 | FullEnrich adds phone ownership and connect-rate fields to its API | [FullEnrich changelog](https://fullenrich.com/changelog) |
| 21 Sep 2026 roundup | Clay Functions replace legacy Recipes | [Clay changelog](https://www.clay.com/changelog) |
| 30 Sep 2026 | Apollo announces Builder Studio, Intelligence Layer and Messaging OS, and reports MCP team growth | [Apollo press release](https://www.apollo.io/newsroom/announcements/apollo-reveals-the-ai-gtm-system-bringing-data-intelligence-and-execution-into-a-single-engine-ushering-in-the-future-of-go-to-market) |
| Oct 2026 (month only) | Apollo MCP adds email and phone validation, per-contact sequence emails, and an Apollo agent in ChatGPT | [Releasebot mirror](https://releasebot.io/updates/apollo) of Apollo release notes |
| 27 Oct 2026 | Clay Auto mode for Claygent picks a model per row | [Clay changelog](https://www.clay.com/changelog) |
| Nov 2026 (month only) | Apollo Agent-Native Sequencing, Sequence Enrollment Criteria, Claude Enterprise managed auth | [Releasebot mirror](https://releasebot.io/updates/apollo) |
| 23 Nov 2026 roundup | Clay MCP for ChatGPT, native waterfalls in Workflows, Amazon Bedrock connection | [Clay changelog](https://www.clay.com/changelog) |
| 30 Nov 2026 roundup | Clay Agent Spend Controls across Global Agent, MCP, API and CLI | [Clay changelog](https://www.clay.com/changelog) |
| 30 Nov 2026 | FullEnrich pushes Search results to HubSpot | [FullEnrich changelog](https://fullenrich.com/changelog) |
| 2 Dec 2026 | Explorium discontinues AgentSource and announces it is ceasing operations | Notice on [Explorium's blog](https://www.explorium.ai/blog/building-ai-agents/how-to-stop-ai-agents-hallucinating-outreach-personalization-2026-for-gtm-engineers) |
| 14 Dec 2026 roundup | Clay $50 Flex plan, enrichment caching, Sequencer event export | [Clay changelog](https://www.clay.com/changelog) |
| 31 Dec 2026 | Legacy Clay plans lose Growth-level Workflows and Sequencer v2 | [Clay legacy plans doc](https://university.clay.com/docs/legacy-plans) |

Clay's changelog entries are weekly roundups published about a week after the week in their title. The dates above are publish dates. Apollo's own 2026 release notes returned HTTP 403 to automated fetches, so Apollo items come from a third-party mirror with month-level dates.

## How a record moves through Clay

### Waterfall order and conditional paths

A Clay waterfall is a column that tries providers "in a predetermined sequence, so you don't duplicate tasks or spend extra credits" ([Clay University: Waterfalls](https://university.clay.com/docs/building-a-data-waterfall)). The user reorders, adds or skips providers, can write the winning provider's name to a field, and sets "auto-update" or run conditions under Run settings. **Documented.**

Run conditions are if-else gates on any action. The user types a condition in plain language, Clay generates a formula such as `{{lead_score}} > 80 && {{industry}} == "SaaS"`, and the action runs only when it evaluates true ([Clay University: Conditional runs](https://university.clay.com/docs/conditional-runs)). The docs give `{{email}} is not empty` as an example. **Documented.**

The common path built from these parts looks like this (**inference** from the docs and community threads):

1. A company or person row arrives from a CRM import, a search, a signal or a webhook.
2. A qualification column (formula or AI) decides whether the row is worth paying for.
3. The email waterfall runs only if the row qualified and no email exists.
4. Each later provider runs only if the earlier ones returned nothing. A verifier step runs on whatever was found.
5. Phone waterfalls run under a stricter condition because phone lookups cost more.
6. Research and copy columns run only on rows with a verified contact.
7. A CRM write or sequencer push runs last.

Clay's [credit refunds doc](https://university.clay.com/docs/credit-refunds) and [actions doc](https://university.clay.com/docs/actions-data-credits) advise running enrichments "only when a field is empty, data is outdated, or a confidence score is low." **Documented.**

The exception paths are where users struggle. In community threads a second provider ran after the first had already found a result until the user rewrote each provider's condition, and another user hit a "Failed to update waterfall" error when adding a condition, with no visible resolution ([Clay community](https://community.clay.com/x/support/zmps2t89twdp/seeking-help-run-conditions-for-waterfall-sequence), [troubleshooting thread](https://community.clay.com/x/support/9qz1qf4wbzr4/troubleshooting-clay-waterfall-enrichment-for-mult)). **Operator-reported.**

Clay added native waterfalls inside its newer Workflows product in the 23 November roundup ([changelog](https://www.clay.com/changelog)). How Workflow waterfalls differ from table waterfalls in branching and retries is **unknown** from public pages.

### Model fit for research and copy

Clay prices AI per model in Data Credits plus one Action per prompt. Its [AI pricing doc](https://university.clay.com/docs/ai-pricing) lists its own models and several external providers, with example charges from 0.2 to 7.5 credits per task. **Documented.** The page says fixed pricing covers 80% of models, while its own table marks roughly 10 of 16 listed models as variable. Variable runs reserve credits at the 75th percentile of past runs and refund the surplus.

Two changes in the window move model choice from the user to Clay. Auto mode (27 October) routes each row to "a cheaper model for a straightforward task" or "a stronger one for a harder task" and is the default for new web research columns ([AI pricing](https://university.clay.com/docs/ai-pricing), [changelog](https://www.clay.com/changelog)). An Amazon Bedrock connection (23 November roundup) lets enterprises run Use AI and Claygent on their own cloud account. **Documented.**

Bring-your-own-key is on every tier. A BYOK run costs one Action and no Data Credit ([pricing](https://www.clay.com/pricing)). Clay claims its own API route runs "up to 2× faster" than customer keys ([AI pricing](https://university.clay.com/docs/ai-pricing)). **Documented, vendor claim on speed.**

Apollo's AI page says its research uses "real-time web data" and is "Built using Google Gemini" ([apollo.io/ai](https://www.apollo.io/ai)). Model choice, per-task cost and grounding details for Apollo's AI Research are **unknown** because its knowledge base refused automated access.

### Personalization grounded in facts

Clay describes Claygent as agents that "research the web" and says each Account Agent decision includes "a full reasoning trace" ([Claygent](https://www.clay.com/claygent)). Clay's pages do not describe per-claim citations in research output. **Documented absence on the pages read.**

The visible failure mode is wrong-entity research. A Clay community user running Claygent with their own key got company summaries that were "totally OFF." A reply traced it to Claygent reading the first Google result and suggested a stepwise prompt that finds the official site first and stops if scraping fails ([Clay community, Jan 2025](https://community.clay.com/x/general/e16x6ni12wp5/improving-claygents-company-summary-accuracy-for-e)). **Operator-reported, older than the window.**

The most concrete public guidance on grounding came from vendors selling grounded data, which limits independence:

- Unify separates hallucinated claims, stale facts and wrong-entity facts, and gives a different repair for each. It warns that a failed source check does not prove the model invented a claim ([Unify, updated 5 Oct 2026](https://www.unifygtm.com/explore/ai-sales-research-hallucinated-stale-facts)).
- Explorium proposes a per-sentence claim record (source, retrieval time, verifier, status), exact-match and span checks, freshness windows of 30 days for headcount and 7 days for job posts, a gate that drops failed claims to a generic line, and no auto-send of funding, layoff or leadership claims ([Explorium, 8 Sep 2026](https://www.explorium.ai/blog/building-ai-agents/how-to-stop-ai-agents-hallucinating-outreach-personalization-2026-for-gtm-engineers)). Explorium announced its own shutdown on the same page.

Apollo's October MCP update lets a connected agent write a different email per contact and per sequence step ([Releasebot mirror](https://releasebot.io/updates/apollo)). Clay Sequencer drafts reply follow-ups and posts them to Slack "for reps to approve or edit before sending" ([Clay Sequencer](https://www.clay.com/sequencer)). Neither page describes how a personalized line is tied to its source. **Documented. Grounding mechanism unknown.**

No independent, controlled measurement of fabricated facts in Clay, Apollo or any other enrichment tool's personalization was found. **Unknown.**

### Credits, refunds, caching and reruns

Clay's current meters, from its [pricing page](https://www.clay.com/pricing) (undated, read 16 December 2026), are **documented and plan-specific**:

| Plan | Card price | Data Credits / month | Actions / month |
|---|---|---|---|
| Free | $0 | 100 | 500 |
| Flex | $50, monthly only | 500 | 3,000 |
| Launch | $167 | 2,500 | 15,000 |
| Growth | $446 | 6,000 | 40,000 |
| Enterprise | Custom | from 100,000 | from 200,000 |

[Clay’s plans guide](https://university.clay.com/docs/plans-and-billing) quotes monthly rates of $185 and $495. The card prices above match a 10% annual discount rounded to whole dollars. The guide separates monthly balances capped at twice the monthly allowance from annual rollover of up to 15% on eligible renewals. [Clay’s feature FAQ](https://www.clay.com/faq/what-features-are-included-in-the-new-plans-how-do-i-pick-the-right-plan) lists warehouse syncs under Enterprise. Confirm eligibility before counting on that integration in Growth. Data Credits "start at $0.05 each" and Actions at "less than $0.01." Actions do not roll over. Top-ups cost a 30% premium.

What each meter pays for:

- **Data Credits** buy data and AI from Clay's marketplace providers.
- **Actions** are charged for enriching, running a table, calling a model, sending data out and exporting. An external sequencer push costs "1 Action per record exported" ([actions doc](https://university.clay.com/docs/actions-data-credits)).
- **No result** means no charge for either meter ([pricing](https://www.clay.com/pricing)). The refunds doc is narrower. `No data` is refunded only for a listed set of actions, `Empty response` is not refunded, and errors, timeouts and failed retries are refunded "in most cases" ([credit refunds](https://university.clay.com/docs/credit-refunds)).

Reruns cost again by default. The actions doc says "Re-running columns triggers new usage" and "Automatic refreshes trigger enrichments" ([actions doc](https://university.clay.com/docs/actions-data-credits)). Three features shipped in the window to soften this. **Documented:**

- **Sandbox Mode** (22 June roundup) copies rows to production on publish "so you don't re-run them and spend credits twice" ([changelog](https://www.clay.com/changelog)).
- **Bulk re-run, workflow budgets and credit limits** (5 October and 2 November roundups) cap what a rerun can spend.
- **Enrichment caching** (14 December roundup) reuses a value bought for "the same action" with "the same inputs." Saving is on by default, reuse is opt-in, expiry defaults to 30 days, and a reused value costs no Data Credits but still one Action ([reusing saved data](https://university.clay.com/docs/reusing-saved-enrichment-data)). The doc marks it beta and "still rolling out."

FullEnrich makes cache reuse the default. Re-enriching the same contact within three months costs zero credits, with exceptions for changed inputs, duplicates inside one bulk and simultaneous requests. It keeps data only three months, citing GDPR ([FullEnrich credit docs](https://docs.fullenrich.com/api/v2/general/credit.md)). **Documented.**

Credit rules compared (**documented**, prices from vendor pages read 16 December 2026):

| Tool | Charged when | Not charged | Cost anchors |
|---|---|---|---|
| Clay | Data Credit per provider call plus Actions per step | No-result runs, with refund exceptions | Data Credit from $0.05, Action under $0.01 |
| Apollo | Credits for emails, phones, AI-researched data, mailboxes and more | Not stated on the pricing page | Credits pooled per team and expire each cycle ([pricing](https://www.apollo.io/pricing)) |
| FullEnrich | Found results only | Not found, re-enrich within 3 months | Work email 1, personal email 3, mobile 10 credits. Pro from $29 for 500 credits ([pricing](https://fullenrich.com/pricing)) |
| Findymail | Finder credit on found result | Finder miss | Email 1, phone 10. Verifier charges 1 credit "whatever the result" ([API docs](https://app.findymail.com/docs/)) |

Findymail's pricing page says "You only pay for verified results," while its API reference charges every verification. Its pricing page also shows usage-window plans (5-hour and 7-day windows, $99 to $999 a month) beside a $99 credit plan without reconciling them ([Findymail pricing](https://www.findymail.com/pricing)).

### CRM and sender handoff

Clay's CRM sync is **plan-specific**. "Sync and enrich CRM" sits on Growth and Enterprise. Growth syncs up to 250,000 records, and source syncs refresh daily below Enterprise and every 15 minutes on Enterprise ([pricing](https://www.clay.com/pricing)).

Bitscale's CTO, who discloses that Bitscale competes with Clay, read Clay's CRM docs on 12 November 2026 and reports Create, Update and Salesforce-only Upsert actions. Upsert needs an external ID. Deduplication needs a Lookup step before Create, and HubSpot Update ignores blank values by default. He describes Clay's two-way sync as "a loop you build from two halves" ([Bitscale](https://bitscale.ai/blogs/clay-crm-sync)). **Operator-reported by a competitor, citing Clay docs.**

The sender handoff runs in two directions:

- **Clay to an external sender.** Clay has actions that add enriched leads to Smartlead and Instantly campaigns. The campaign must already exist in the sender. Instantly maps Clay columns to custom variables and can skip leads already in the workspace ([Instantly walkthrough](https://instantly.ai/blog/instantly-clay-ai-powered-lead-enrichment-personalization/), [LeadHaste](https://leadhaste.com/blog/best-clay-integrations)). **Documented by the sender vendor.**
- **Clay's own sender.** Clay Sequencer buys domains and inboxes, warms them, admits and drops leads "as they qualify," applies exclusions and cooldowns, and routes reply drafts to Slack for approval ([Sequencer](https://www.clay.com/sequencer)). Audiences pushes segments to LinkedIn, Meta and Google ads and writes cleaned data back to the CRM ([Audiences](https://www.clay.com/audiences)). **Documented.** Buying domains and inboxes is Growth and above.

Downstream sync from senders to CRMs is thinner. Smartlead's FAQ says it logs activity to HubSpot without moving deal stages, and Instantly's native CRM sync is described as one-way activity, with bidirectional sync through OutboundSync ([Smartlead FAQ](https://www.smartlead.ai/faq/crm-integrations), [Instantly](https://instantly.ai/blog/ai-sdr-crm-integration-guide/)). **Documented by vendors.**

Apollo writes its own Person and Org IDs as push-only fields to Salesforce, HubSpot, Dynamics, Pipedrive and Zoho, filters HubSpot pulls with up to 20 conditions, and screens every sequence enrollment path (app, extension, workflow, CSV, API and MCP) against reusable criteria ([Releasebot mirror, Nov 2026](https://releasebot.io/updates/apollo)). **Documented secondhand.**

FullEnrich lists HubSpot and Salesforce on every plan and webhooks signed with HMAC-SHA1, retried every minute up to five times. Its 30 November release pushes up to 1,000 Search results to HubSpot at a time, charging 0.25 credit per unenriched contact ([integrations](https://fullenrich.com/integrations), [webhooks](https://docs.fullenrich.com/api/v2/general/webhooks.md), [changelog](https://fullenrich.com/changelog)). Findymail lists six CRMs and seven sequencers, and says connecting any integration is free ([integrations](https://www.findymail.com/integrations/)). **Documented.**

## Native actions and MCP

| Tool | MCP endpoint and auth | What an agent can do | Guardrails | Source |
|---|---|---|---|---|
| Clay | `api.clay.com/v3/mcp`, OAuth 2.1 with dynamic client registration | Find and enrich companies and contacts, call admin-enabled Functions, ask about accounts, check credits | Per-rep credit budgets, per-Function enablement, MCP client allowlist, Agent Spend Controls | [Clay guide](https://www.clay.com/guides/clay-mcp), [Scalekit](https://www.scalekit.com/blog/clay-mcp-vs-api), [changelog](https://www.clay.com/changelog) |
| Apollo | `mcp.apollo.io/mcp`, OAuth, any plan including free | Search, enrich, create contacts, add or remove sequence contacts, analytics, tasks, validation | Skills warn and confirm before credit spend. Enrollment criteria apply to MCP adds | [Apollo MCP](https://www.apollo.io/product/mcp), [GitHub](https://github.com/apolloio/apollo-mcp-plugin) |
| FullEnrich | `mcp.fullenrich.com/mcp`, OAuth | Waterfall email and phone enrichment | Charged only on found results | [FullEnrich MCP](https://fullenrich.com/mcp) |
| Findymail | `mcp.findymail.com/mcp`, API key as Bearer | Find, verify, enrich, Intellimatch lead search | Credits only on actions | [Findymail help, updated 31 Aug 2026](https://help.findymail.com/en/article/findymail-mcp-model-context-protocol-1i6ifri/) |

Clay's MCP went live in Claude and ChatGPT on 22 April 2026 with Functions, per-Function permissions and per-rep credit budgets ([Clay community](https://community.clay.com/x/announcements/ks5pwdvf83tf/clay-mcp-now-live-in-claude-and-chatgpt-run-clay-w)). Codex support followed on 2 June and a ChatGPT relaunch in the 23 November roundup ([changelog](https://www.clay.com/changelog)). Clay's own guide scopes MCP to "1 to 20 contacts" per request and sends larger lists, complex automation and "deep CRM syncs" back to the platform ([Clay guide, dated 12 Dec 2026](https://www.clay.com/guides/clay-mcp)). Scalekit, which sells auth tooling, lists no batch execution, no headless use, schemas that can change without a version pin, and no way to revoke one rep's connection apart from removing the user or zeroing their limit ([Scalekit, Aug 2026](https://www.scalekit.com/blog/clay-mcp-vs-api)). **Documented plus third-party.** The MCP is not part of grandfathered legacy plans ([legacy plans](https://university.clay.com/docs/legacy-plans)).

Apollo's MCP entered beta in Claude's connector directory on 24 February 2026 ([PR Newswire](https://www.prnewswire.com/news-releases/apolloio-delivers-gtm-outbound-execution-to-claude-302695860.html)). Its public repository lists nine read tools and three write tools. Adding contacts to a sequence is marked "may start outbound depending on sequence settings" ([apollo-mcp-plugin](https://github.com/apolloio/apollo-mcp-plugin)). **Demonstrated.** Scalekit reports the MCP has no waterfall enrichment, no async enrichment to a webhook and no deals or notes ([Scalekit, Jul 2026](https://www.scalekit.com/blog/apollo-mcp-vs-api)). Apollo's Agent-Native Sequencing (November) lets an agent activate sequences and enroll contacts after opt-out and stage checks ([Releasebot mirror](https://releasebot.io/updates/apollo)).

Inference: Clay exposes curated, admin-built Functions to agents and keeps bulk work in tables. Apollo exposes its record store and sequencer directly, so an agent can go from search to a live send in one conversation. FullEnrich and Findymail expose single-purpose lookups that an agent composes with something else.

## Apollo's path compared with Clay's

Apollo runs its own database first and falls back to "your chosen data partners in the order that you set," with 20+ partners or a customer's own vendor, and optional validation partners on each email ([Apollo waterfall](https://www.apollo.io/product/waterfall)). Waterfall covers emails and phones only. Its Workflow Engine offers "multi-branch and conditional logic" and manual approval before contacts enter a workflow ([Workflow Engine](https://www.apollo.io/product/workflows)). **Documented.** Credit cost, plan gating and provider list for the waterfall are **unknown** from public pages.

Apollo credits are pooled across a team, granted at the start of each cycle and expire unused. API access is on Custom plans only ([pricing](https://www.apollo.io/pricing)). Plan prices did not render in the fetched pricing page. **Documented, prices unknown.**

The difference in practice (**inference**): in Apollo the database, waterfall, sequencer and CRM sync live in one product, so the handoff is internal and the agent can reach all of it through MCP. In Clay the data comes from a marketplace, the logic lives in tables or Functions, and the handoff to a CRM or sender is a paid, plan-gated step that the user assembles.

An independent writer with no stated vendor ties recommends keeping Clay as the workflow engine and buying bulk lookups from Apollo, with Cognism for EU and UK phones. His Apollo cost (about $237 a month for 10,000 lookups) relies on third-party trackers, and he notes that he "found no Reddit thread or named practitioner publishing an actual before-and-after Clay bill" ([Beri, 28 Nov 2026](https://www.beri.net/article/clay-alternatives-2026-apollo-zoominfo-cognism-persana-data-credits-actions-pricing)). **Operator analysis.**

## The API-first and agent-first tools

**FullEnrich** sells waterfall-plus-verification as one call: "20+ providers orchestrated in one call," with "triple email verification" where "three independent engines must agree" ([FullEnrich](https://fullenrich.com)). Bulk requests take up to 100 contacts, return an ID, and deliver by webhook in "30-90 seconds per contact" ([API docs](https://docs.fullenrich.com)). Since 15 September it returns `line_type`, `line_status`, `ownership_match` and `connect_rate` for phones ([changelog](https://fullenrich.com/changelog)). **Documented.** The home page claims "31.53% of the data we buy fails our verification" without a date or method. **Vendor claim.**

**Findymail** sells finding and verification with a bounce guarantee: "Under 5% bounce rate, guaranteed — or we refund you" ([Findymail](https://www.findymail.com)). It does not return personal emails and offers phone data only outside the EU. Its "Ranked #1 by Clay" line cites a Clay benchmark that was not checked here. **Documented, vendor claim.**

**Persana** is no longer an option. Its team joined Rox on 29–30 March 2026, and its site still carries the notice that the platform would be sunset "over the coming weeks" ([Persana](https://persana.ai/blogs/exciting-news-our-next-chapter)). Secondary sources date the shutdown to 2 May 2026 after a 30-day CSV export window, with remaining data deleted ([Ry Walker](https://rywalker.com/research/persana)). Rox's own article does not mention the product sunset or customer migration ([Rox](https://www.rox.com/articles/persana-ai-joins-forces-with-rox)). A Revnu article dated 25 May 2026 still listed Persana as a live alternative ([Revnu](https://revnu.partners/blog/clay-story)), which shows how slowly comparison pages caught up. The Persana site still advertises "100+ data sources" and "10,000+ teams."

Other emerging approaches seen in the window (**documented on vendor pages, adoption unverified**):

- **Origami** offers "one prompt" for research, list-building and outreach, a contact waterfall across Wiza, LeadMagic, Findymail, ContactOut and "8 more providers," sending at 150 emails a day on its $299 plan, and an MCP connector at `origami.chat/mcp` ([Origami](https://origami.chat/)).
- **Bitscale** copies Clay's table model, charges only when "a data provider returns a valid result," and makes failed lookups, formulas and CRM syncs free ([Bitscale pricing](https://www.bitscale.ai/pricing)).
- **Agent-built stacks**: an independent operator moved ICP logic, CRM connectors and copy into Claude Code while keeping Apollo for sourcing, Clay for waterfalls and Smartlead for sending, and wrote that "Claude Code does not replace Clay's data layer" ([Sachin Jha, 26 May 2026](https://sachcode.substack.com/p/im-moving-my-entire-gtm-workflow)). A Clay-focused agency argues the opposite risk. In Clay you can run 10 rows, inspect, then run the rest, while a coding agent is "closer to 'run and return'" ([GTM Engineering Company, updated 12 May 2026](https://gtm-engineering.io/blog/clay-vs-claude-code)). **Operator-reported, both with commercial interests.**
- **Exits**: Explorium's AgentSource was discontinued on 2 December 2026 ([notice](https://www.explorium.ai/blog/building-ai-agents/how-to-stop-ai-agents-hallucinating-outreach-personalization-2026-for-gtm-engineers)). Two AI-native data vendors closing within one year (Persana and Explorium) is a counterweight to claims that agent-first enrichment has already won. **Inference.**

## What benchmarks say about find and bounce rates

All published 2026 benchmarks found were run by vendors with competing products. They used different samples and different definitions, so their numbers are not comparable across tests.

| Test | Method | FullEnrich | Findymail | Apollo | Prospeo |
|---|---|---|---|---|---|
| [Anymail Finder, 23 Jun 2026](https://anymailfinder.com/email-finder-benchmark) | 5,000 Sales Navigator contacts, 3 verifiers, no live send | 87.1% coverage, 4.0% false positive | 70.9%, 3.3% | 68.1%, 6.5% | 45.2%, 3.7% |
| [Piloterr, 11 Dec 2026](https://www.piloterr.com/blog/email-finder-benchmark-2026) | 10,000 contacts, one real send per valid email | Not tested | 69.0% net find, 6.2% bounce | Not tested | 41.5%, 2.1% |

Clay was excluded from the Anymail Finder test "because of the cost to test at 5,000-contact volume." Anymail Finder ranks itself and discloses that its product verifies before returning. Piloterr does not rank itself. Findymail's 6.2% measured bounce in the Piloterr test exceeds the 5% threshold in its refund guarantee. Whether that would trigger a refund under its terms is **unknown**. **Demonstrated by vendors, method disclosed.**

## Adoption, enthusiasm and prominence

These are kept separate because the sources measure different things.

**Adoption (unit and date stated):**

- Clay: "more than 17k customers," Clay blog, 9 September 2026 ([Series D](https://www.clay.com/blog/series-d)). Sacra estimates $200M ARR in September 2026, a third-party estimate ([Sacra](https://sacra.com/c/clay/)). The last ARR figure Clay published was $100M in December 2025.
- Apollo: "more than 5 million users" and "more than 600,000 companies," which include free users, Apollo press release, 30 September 2026 ([Apollo](https://www.apollo.io/newsroom/announcements/apollo-reveals-the-ai-gtm-system-bringing-data-intelligence-and-execution-into-a-single-engine-ushering-in-the-future-of-go-to-market)). Sacra estimates $265M ARR in September 2026 ([Sacra, 14 Oct 2026](https://sacra.com/research/apollo-at-265m-arr/)).
- Apollo MCP: teams actively using it "grew more than 4x" and daily credit consumption rose "nearly 10x" between March and August 2026 ([Apollo](https://www.apollo.io/newsroom/announcements/apollo-reveals-the-ai-gtm-system-bringing-data-intelligence-and-execution-into-a-single-engine-ushering-in-the-future-of-go-to-market)). No absolute base is given.
- Clay MCP, FullEnrich and Findymail: no dated usage counts found. Origami's "2,000+ businesses" is undated ([Origami](https://origami.chat/)).

**Enthusiasm:** practitioner posts about moving GTM work into Claude Code cluster from May 2026 onward ([Jha](https://sachcode.substack.com/p/im-moving-my-entire-gtm-workflow), [GTME Pulse, Jun 2026](https://gtmepulse.com/insights/replace-clay-enrichment-with-claude-code/)). GTME Pulse cites a "State of GTM Engineering Report 2026 (n=228)" but gives no figure for hybrid stacks and no survey method.

**Prominence:** G2 comparison pages list Clay's top cons as learning curve and learning difficulty, 16 mentions each, and FullEnrich's top con as expensive, 8 mentions ([G2](https://www.g2.com/compare/clay-com-clay-vs-fullenrich)). Review counts shown for Clay varied between snapshots.

## Critiques and friction

- **Pricing split.** Revnu, a services firm recommending a DIY stack, writes that Clay's move to charge Actions on HTTP API calls "directly punish[es] BYOK users" and quotes a Clay staffer advising customers to stay on legacy plans "if you are paying less" ([Revnu, 25 May 2026](https://revnu.partners/blog/clay-story)). The same article is internally inconsistent on Growth pricing. **Operator-reported.**
- **No published before-and-after bill.** The pricing complaints found are about which steps now cost Actions. No named practitioner published an actual before-and-after Clay invoice ([Beri](https://www.beri.net/article/clay-alternatives-2026-apollo-zoominfo-cognism-persana-data-credits-actions-pricing)). Yalc's worked example puts one fully enriched record at about 5 Actions and 6 to 20 Data Credits ([Yalc](https://www.yalc.ai/blog/clay-pricing-2026-actions-vs-data-credits/)). Yalc sells an adjacent agent. **Inference from a vendor.**
- **Legacy cutoff.** Legacy Starter, Explorer and Pro keep Growth-level Workflows and Sequencer v2 only "through December 31, 2026." After that, Workflows revert to free-plan limits and "there's no free-plan version of the sequencer" ([legacy plans](https://university.clay.com/docs/legacy-plans)). Live sequences on legacy plans will need a plan change or a move to another sender within two weeks of this chapter's date. **Documented.**
- **CRM sync gating.** CRM sync sits on Growth and above, and every synced row spends Actions ([pricing](https://www.clay.com/pricing), [Bitscale](https://bitscale.ai/blogs/clay-crm-sync)).
- **Research accuracy.** Wrong-entity company summaries and drift in custom agents appear in Clay's community. Clay's support attributes drift to prompts ([community thread](https://community.clay.com/x/general/e16x6ni12wp5/improving-claygents-company-summary-accuracy-for-e)). **Operator-reported.**
- **Agent auditability.** Coding-agent stacks lose per-cell provider provenance and row-level inspection. Yalc calls the failure mode of a Claude Code workflow "gray" ([Yalc, 16 Sep 2026](https://www.yalc.ai/blog/what-claude-code-cannot-replace-in-clay/)). **Operator-reported, vendor-affiliated.**
- **Vendor stability.** Persana's customers had 30 days to export before deletion. Any record that existed only inside the workbench was lost after 1 May 2026 ([Ry Walker](https://rywalker.com/research/persana)).

## Limits of this chapter

- Apollo's knowledge base (release notes, waterfall, AI Research, credit usage) returned HTTP 403 to automated fetches. Apollo items from June to September 2026 are not covered, and October to November items come from a third-party mirror with month-level dates.
- Apollo and Persana plan prices did not render in fetched pages.
- Persana's docs returned a TLS error. Its migration guide was not read.
- Clay's auto-update doc returned 404, so the exact triggers for automatic reruns are not documented here.
- A [4 December reply to a May discussion](https://www.reddit.com/r/GrowthHacking/comments/1tdejs2/recommendations_for_claycom_alternatives/) reports replacing waterfalls with a script and per-call data. The operator claims lower spend but took on retries. The post names a provider and supplies no bill. X is covered in a separate chapter.
- G2 blocks automated access. The G2 counts above come from search-result summaries of G2 comparison pages and were not read on G2 directly. Findymail's site also refuses plain command-line requests, though its pages were read through a web fetcher.
- Most independent-looking sources have a commercial interest. Each is labelled where the affiliation was visible.
- The pricing toggle matters for both the rate and unused credits. The figures above are the plan cards as rendered on 16 December 2026.

## What account access would settle

- **Clay trial or Launch account:** the real Data Credit and Action count for one waterfall row with conditions, verification, a Claygent column and a Smartlead push. Whether a cached value is reused across tables. What a rerun of an unchanged row costs with caching on and off. Whether Auto mode records which model ran on each row.
- **Clay Growth account:** CRM Upsert behavior on a duplicate, what happens on a HubSpot rate limit, whether Workflow waterfalls branch differently from table waterfalls, and the exact MCP tool list and per-rep budget behavior when a limit is hit mid-request.
- **Apollo paid account:** the waterfall's partner list, credit cost per waterfall step and plan gating, what AI Research cites, and whether MCP sequence adds by an agent respect enrollment criteria in every case.
- **FullEnrich and Findymail API keys:** credit charged on catch-all results, refund handling under Findymail's 5% guarantee, and actual bounce rates on a held-out test list sent through one sender.
- **A legacy Clay account after 31 December 2026:** what happens to running Sequencer v2 campaigns and scheduled Workflows at the cutoff.
