# Signals: account and person intent, visitor identification and the path to a rep

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

Scope: how buying signals become a rep's next task. The chapter covers account-level and person-level intent, website visitor identification, product usage, social engagement and ABM data. It also covers how scores are timed and how feedback reaches them. The main products are Common Room, 6sense, RB2B, Warmly and Unify. HubSpot's Buyer Intent and Prospecting Agent, Clay web intent, Vector, Trigify and its replacements, Pocus and Koala appear where they change the picture.

Method and labels. Sources were read on 16 December 2026, newest first: 16 September to 16 December 2026, then from 16 June, then the rest of 2026, then older authoritative work. Each claim carries a label.

- **Documented**: a current vendor page, help article, changelog or filing says it.
- **Demonstrated**: a public test or walkthrough shows it.
- **Operator-reported**: a named practitioner or customer describes it.
- **Inference**: this chapter's reading of the evidence.
- **Unknown**: no public source settles it.
- **Plan-specific**: it depends on the tier or contract.

Access limits. 6sense.com and BusinessWire return 403 to automated fetches, so 6sense releases were read through a text reader and could not be checked against the rendered page. The HBR speed-to-lead article is paywalled. G2, Reddit and LinkedIn posts were not opened directly, and any quote from them comes through a named secondary source. X is covered separately. Several Unify blog posts carry a site-wide "Updated on: June 12, 2026" stamp that does not match their content, so event dates come from the post text or the changelog where possible.

## At a glance

| Product | Status, December 2026 | What gets identified | Entry price (public) | Path to a rep | Agent access |
|---|---|---|---|---|---|
| Common Room | Owned by Zoom. Deal announced 2 July 2026 and closed in July ([Zoom release](https://news.zoom.com/zoom-to-acquire-common-room-bringing-buyer-intelligence-to-its-ai-revenue-platform/), [Zoom blog](https://www.zoom.com/en/blog/zoom-to-acquire-common-room/)) | Company globally by IP. Person through form fills, logins and email link clicks, plus opt-in US-only person matching through Vector ([docs](https://www.commonroom.io/docs/signals/website-visitor-tracking/known-vs-anonymous/)) | Essential from $2,500/mo, billed annually ([pricing](https://www.commonroom.io/pricing/)) | Slack team alerts, segments, scores synced to the CRM, RoomieAI research, Prospector | MCP server on all plans ([pricing](https://www.commonroom.io/pricing/)) |
| 6sense | Independent. Repositioned as "Partner for Agentic GTM" on 3 November 2026 ([release](https://6sense.com/news/6sense-repositions-as-partner-for-agentic-gtm-unveils-new-brand-and-major-product-innovations-at-breakthrough-2026)) | Account. Research is resolved to the account and scored by predictive buying-stage models | Quote only | Segments, alerts, BDR Agent (beta from November 2026) | Sales Intelligence MCP GA on 3 November 2026 |
| RB2B | Visitor identification | Person, US only. Company globally through Demandbase | Free, Starter $79/mo, Pro from $149/mo, Pro+ from $199/mo ([pricing](https://www.rb2b.com/pricing)) | Slack or Teams post with a LinkedIn URL, CRM and webhook integrations | Profiles API since 5 October 2026 ([changelog](https://support.rb2b.com/en/articles/10442291-changelog)) |
| Warmly | Agreed on 30 June 2026 to be acquired by HubSpot ([Warmly](https://www.warmly.ai/p/blog/warmly-is-joining-hubspot)). No separate closing notice found as of 10 December ([Boomerang](https://www.getboomerang.ai/glossaries/warmly-alternatives)) | Person and company website visitors, plus third-party signals | "From 10K credits / mo". Dollar figures are not shown on the page ([pricing](https://www.warmly.ai/pricing)) | Inbound chat agent, Autopilot agent, TAM Agent | MCP and REST API with three read-only tools ([launches](https://www.warmly.ai/p/resources/launches)) |
| Unify | Independent. Repositioned on 24 June 2026 as "Claude for Outbound Sellers" ([post](https://www.unifygtm.com/blog/announcing-unifys-next-chapter)) | Website intent and product events, read from partner identification sources | Per-seat credits (800 or 2,400 per seat per month). Website intent and product signals are on the top plan ([pricing](https://www.unifygtm.com/pricing)) | Plays that assign owners, enroll sequences and create tasks | Claude and ChatGPT plugins, described on 15 October 2026 ([post](https://www.unifygtm.com/blog/bringing-the-unify-agent-to-claude-and-chatgpt)) |

**Inference.** Three of the five products changed owner or positioning in the second half of 2026. Anyone building on a signal vendor has to plan for the vendor moving, as well as for its data being wrong.

## Account intent and person intent answer different questions

### What reverse IP gives you

Every product here starts with the visitor's IP address. Common Room's docs list three outcomes. The visitor becomes **Known** through a form, a login, an email tracking link or opt-in US enhancement. The visitor becomes **Anonymous** when reliable organization or location data exists, which "alone will not de-anonymize individual website visitors". Or the visit is traffic with no identity at all ([Common Room docs](https://www.commonroom.io/docs/signals/website-visitor-tracking/known-vs-anonymous/)). **Documented.**

Common Room keeps that third bucket. If an IP address is later tied to a person, the earlier browsing becomes visible ([same page](https://www.commonroom.io/docs/signals/website-visitor-tracking/known-vs-anonymous/)). **Documented.** A late identification can therefore rewrite a record's history, and any score built on that history changes with it. **Inference.**

RB2B buys its company-level answer from Demandbase, which is classic reverse IP. Its own person-level matching runs as a separate process ([RB2B help](https://support.rb2b.com/en/articles/11155068-contact-level-identification), [Macha guide](https://www.getmacha.com/blog/rb2b-guide)). **Documented.**

### What person-level matching needs

Person-level identification relies on an identity graph built outside your site. RB2B's help center says it uses "first- and third-party cookies, device identifiers, and IP address analysis" to cross-reference visitors across a network. It then enriches matches from "LinkedIn and other career-related databases" ([RB2B help](https://support.rb2b.com/en/articles/11155068-contact-level-identification)). **Documented.**

Common Room describes Vector as "a combination of digital fingerprinting technology and a proprietary publisher network". Vector is geofenced to the United States ([Common Room blog](https://www.commonroom.io/blog/enhanced-website-visitor-identification/)). **Documented.**

The matching has several hard limits:

- RB2B abandons identification when a visitor uses a VPN or proxy ([accuracy FAQ](https://support.rb2b.com/en/articles/10921917-data-collection-and-accuracy-insights-faqs)). **Documented.**
- RB2B stops at the consent banner if the visitor declines. Common Room leaves banner integration to the customer ([Macha guide](https://www.getmacha.com/blog/rb2b-guide), [Common Room FAQ](https://www.commonroom.io/docs/signals/website-visitor-tracking/faqs)). **Documented.**
- Since 6 November 2026 RB2B no longer identifies visitors located in Germany. It also blocks consumer email domains at signup and users from five countries ([changelog](https://support.rb2b.com/en/articles/10442291-changelog)). **Documented.**

### What 6sense resolves

6sense works at the account level. Its 3 November release describes "buyer research resolved to the account" combined with predictive models trained on 13 years of buying outcomes ([release](https://6sense.com/news/6sense-repositions-as-partner-for-agentic-gtm-unveils-new-brand-and-major-product-innovations-at-breakthrough-2026)). Its summer release added "verified decision-maker profiles" for people data ([product updates](https://6sense.com/product-updates/)). **Documented.** No 6sense page read for this chapter claims person-level identification of anonymous visitors.

### What third-party intent adds

Third-party topic intent such as Bombora Company Surge comes with Common Room's plans ([pricing](https://www.commonroom.io/pricing/)). HubSpot's Prospecting Agent now reads it too ([Impulse Creative](https://impulsecreative.com/blog/what-hubspots-new-sales-agents-read-before-they-act)). **Documented.**

No independent study with a published method measures third-party intent accuracy. Searches for one found only vendor figures and surveys. **Unknown.** A GTM consultant wrote in February 2026 that most third-party intent "was snake oil and literally proven to work just as well as picking random accounts". She did not link the proof ([Cooking Up GTM](https://cookingupgtm.substack.com/p/how-to-divorce-your-traditional-and)). **Operator-reported, unsourced.**

**Inference.** Account intent names a company that may be researching. Person intent names a browser that matched an identity somewhere else. Neither establishes that the person is a buyer. The two signals need different handling. An account signal suits prioritization and ads. A person signal suits a direct touch, and it also carries the greater privacy and error cost.

## Match rates, accuracy and noise

### One vendor, four figures

RB2B publishes several identification figures, and they do not agree:

- The pricing page gives 15–20% coverage on Starter and Pro and 35–45% on Pro+ ([pricing](https://www.rb2b.com/pricing)).
- A help article gives "about 40-45%" contact-level identification for Pro users ([help](https://support.rb2b.com/en/articles/11155068-contact-level-identification)).
- The accuracy FAQ says "approximately 70-80%" of US traffic and, in the same paragraph, "around a quarter" of US visitors. It cites "90% accuracy" from "preliminary data" in January 2024 ([FAQ](https://support.rb2b.com/en/articles/10921917-data-collection-and-accuracy-insights-faqs)).

All of these are **Documented**, and all are vendor claims.

Common Room cites Vector's "35% contact-level match rate for US-based web traffic". It says the combination with its own tracking reaches "up to 50%" ([blog](https://www.commonroom.io/blog/enhanced-website-visitor-identification/)). Warmly says it identifies "more than half of the visitors who never filled out a form" ([Warmly](https://www.warmly.ai/p/blog/warmly-is-joining-hubspot)). **Documented, vendor claims.**

A match rate and an accuracy rate measure different things. A match rate counts profiles returned. Accuracy asks whether each profile is the right person. No vendor here publishes a current accuracy method. **Unknown.**

### One public test, two weeks in November

The strongest public test found is by Macha, which sells support agents and was a disinterested RB2B user. Macha ran RB2B's Free plan next to a Leadfeeder trial from 16 to 24 November 2026 on a blog-heavy site that loads scripts only after consent ([Macha guide](https://www.getmacha.com/blog/rb2b-guide)). **Demonstrated.** Results:

- All 150 free credits went on masked person-level profiles before the monthly reset. The script then showed as "Disabled". The pricing page describes the Free plan as company-level only.
- After 16 hours, Leadfeeder had named about three to four times as many companies as RB2B, and only a handful appeared in both lists.
- About 16% of the 150 profiles had no usable employer. About 9% were schools, universities or government bodies.

Macha also observed that company-only matches spend the same credit as a named person. It found that repeat-visitor collection is on by default, with the off switch on Pro. **Demonstrated, with help center backing.**

### Vendor-reported data incidents

RB2B's changelog records its own data faults in 2026 ([changelog](https://support.rb2b.com/en/articles/10442291-changelog)). **Documented.**

- Wrong company shown on a "small subset" of profiles identified between 1 and 8 June. User reports helped find it.
- Fewer profiles with email addresses from 20 June until a fix on 9 July.
- A 14 October change that brought "a significant boost in visitor matching accuracy" in linking contacts to current employers. That implies the earlier mapping was weaker.
- A rebuilt company-level resolution on 24 November.

A wire release in March 2026 attributes an eight-vendor accuracy test to a "Gartner auditor" and scores Warmly 4 out of 10 ([Barchart](https://www.barchart.com/story/news/993089/gartner-auditor-tests-rb2b-leadpipe-warmly-clearbit-6sense-leadfeeder-accuracy-results-vary-widely)). The page returned no readable content to this study. Search summaries tie its figures to Leadpipe, a competitor. Treat it as unverified.

### Practitioner complaints

A review site's tally of 19 Reddit comments on RB2B found 13 negative, 3 mixed and 3 positive. An r/b2bmarketing commenter on 11 May 2026 said the tool gave "an idea of who was visiting our site, nothing about what the person was looking for, whether they were an actual lead". A 30 September 2026 thread put accuracy at "60-70%". The same tally reports a team that pulled RB2B retargeting spend after five weeks with nothing converting ([GTM Ranked](https://gtmranked.com/tools/rb2b/)). **Operator-reported, secondhand, small sample.**

**Inference.** Identification noise reaches the rep as tasks about students, ISPs, competitors and people at the wrong employer. Filters such as RB2B's Hot Leads reduce what lands in Slack. Every filtered-out visitor still spends a credit.

## From signal to rep task

### RB2B: an alert with a LinkedIn URL

RB2B's basic path is a Slack or Teams post that carries a LinkedIn URL. **Hot Pages** tags visitors whose page URL contains a string. It matches on "contains", and it does not tag visits that happened before the rule was set. **Hot Leads** filters on six firmographic and seniority criteria ([Macha guide](https://www.getmacha.com/blog/rb2b-guide)). **Documented.**

On 9 July 2026, RB2B added AutoCRM, which "enrolls them in an AI-written sequence within minutes" of identification ([changelog](https://support.rb2b.com/en/articles/10442291-changelog)). **Documented.** That removes the rep from the first touch altogether.

The exception path matters here. Until 15 December 2026, "a single failed delivery could turn your webhook off and stop your data". The fix now holds events and offers a "Retry now" button ([changelog](https://support.rb2b.com/en/articles/10442291-changelog)). **Documented.** Any downstream rep task fed by that webhook could stop with no visible error.

### Common Room: alerts, trends and scores

Common Room routes through Slack team alerts. Each alert is built from a trigger, filters and a destination channel. Private channels need the bot invited first ([team alerts docs](https://www.commonroom.io/docs/using-common-room/team-alerts-page/)). **Documented.**

Signal trends add day-over-day and week-over-week deltas to any numeric field. Those deltas can trigger alerts and feed RoomieAI prompts ([trend docs](https://www.commonroom.io/docs/using-common-room/signal-trend-tracking/)). Scores sync to Salesforce and HubSpot "including the key factors behind each record's score" ([AI-Native Scoring docs](https://www.commonroom.io/docs/using-common-room/ai-native-scoring/)). **Documented.**

A third-party review reports that Essential and Advanced cap website de-anonymization at 1,000 a month, with only Enterprise unlimited ([AI Ignitions](https://www.aiignitions.com/common-room-review)). The current pricing page does not show that cap. **Plan-specific, unverified.**

### Unify: plays, owners and stopping rules

Unify turns signals into **Plays**. Plays can do the following ([changelog](https://www.unifygtm.com/changelog)). **Documented.**

- Assign owners singly or by round-robin, with owner sync back to Salesforce and later HubSpot.
- Send from the record owner's mailbox, with fallback mailboxes when no owner is found.
- Branch on A/B tests and If/Else conditions.
- Create one-off tasks for a manual email, call or LinkedIn touch outside a sequence.

**Sequence Rulesets** set which audiences a sequence may reach, such as customers, open deals or trial users. Global exclusions still apply ([lifecycle post](https://www.unifygtm.com/blog/introducing-unify-for-lifecycle-outbound)). **Documented.** This is the mechanism that stops a prospecting play from emailing a live opportunity.

Two exception paths are documented. Out-of-office replies pause a sequence and resume it on the return date ([changelog](https://www.unifygtm.com/changelog)). When credits run out, "credit-consuming actions pause rather than charge", and in-flight automations "finish its current step before stopping" ([pricing FAQ](https://www.unifygtm.com/pricing)). **Documented.** A rep can therefore inherit half-finished plays after a credit cap.

### 6sense: agents with explanations attached

6sense's November release adds a BDR Agent in beta. The agent turns in-market accounts into first conversations, with phone and engagement-platform support promised at GA. Every account score and buying-stage prediction now comes with "the signals behind it", "the evidence a rep can check", and "a confidence score that tells both humans and agents how much weight to give the call" ([release](https://6sense.com/news/6sense-repositions-as-partner-for-agentic-gtm-unveils-new-brand-and-major-product-innovations-at-breakthrough-2026)). Explainability is in open beta in RevvyAI and MCP from November, with full availability by February 2027. **Documented, not yet generally available.**

### HubSpot: signals read by the CRM's own agent

HubSpot's Prospecting Agent, as described by a HubSpot partner after UNBOUND 2026, scores target accounts against an ICP, sources contacts and drafts outreach. Its inputs are Bombora surge, UserGems job changes, an expanded Buyer Intent set and custom signals ([Impulse Creative](https://impulsecreative.com/blog/what-hubspots-new-sales-agents-read-before-they-act)). **Documented by a partner, not checked against HubSpot's own release notes.**

The partner cites HubSpot's case study for RevenueWell. Meeting booking rose from 22% with sequences to 40% with the agent. RevenueWell's chief sales and marketing officer added that the team "targeted the wrong companies and found stale content in their own knowledge base" early on, and that "SDRs reviewed every email the agent wrote" until it earned trust. **Operator-reported via vendor case and partner.**

### Warmly

Warmly's MCP exposes three read-only tools. A later launch added a `list_third_party_signals` tool covering hiring, funding, news, G2 reviews, SEC filings and LinkedIn engagement, "per-row credits with monthly dedupe" ([launches](https://www.warmly.ai/p/resources/launches)). **Documented.** The pricing page says credits apply but does not define what one buys ([pricing](https://www.warmly.ai/pricing)). **Unknown.**

**Inference.** The handoff designs fall into three shapes: an alert to a human (RB2B, Common Room), a rule-driven play (Unify), and an agent that drafts or sends (RB2B with AutoCRM, Warmly, 6sense's BDR Agent, HubSpot). The one operator account of the agent shape put a human reviewer on every send at first. The vendors document plenty of ways to fire a task. They document far less about what happens when the destination fails or the rep disagrees.

## Scoring, timing and feedback

### How fast a signal decays

The most cited timing evidence is still the 2011 HBR study by Oldroyd, McElheran and Elkington ([HBR](https://hbr.org/2011/03/the-short-life-of-online-sales-leads)). Secondary summaries say firms that tried to contact a web lead within an hour were nearly seven times as likely to qualify it as firms that waited one more hour. The article is paywalled, so these figures are as reported by others. It measured inbound form leads, not inferred visitors.

Signal latency in current products, all **Documented**:

- Clay's web intent shows only completed sessions, so "data may be delayed up to 30 minutes". Clay bills at most once per IP per 30 days ([Clay docs](https://university.clay.com/docs/website-tracking)).
- Common Room data "should start to show up in your Room within 5-10 minutes" after install ([FAQ](https://www.commonroom.io/docs/signals/website-visitor-tracking/faqs)).
- RB2B's AutoCRM path acts "within minutes" ([changelog](https://support.rb2b.com/en/articles/10442291-changelog)).

Score decay is much coarser. HubSpot's score decay applies only to engagement or combined event groups. It can be set to every 1, 3, 6 or 12 months, follows linear logic and is computed per event ([HubSpot KB](https://knowledge.hubspot.com/scoring/understand-the-lead-scoring-tool)). **Documented.** **Inference.** A visitor alert arrives in minutes, while the score meant to rank that visitor ages in months. The urgency has to come from the alert or a trend, because the score cannot carry it.

### How scores are built

Common Room's scores are rules-based. Each rule uses one field and is tagged Fit or Behavior, with weights from +10 to −10. Output is a percentile against the rest of the workspace. Five models can be active at once ([scores docs](https://www.commonroom.io/docs/set-preferences/scores/)). **Documented.**

Its AI-Native Scoring, in public beta, uses a language model to draft criteria from closed-won deals. The docs say "the score doesn't learn or adjust on its own over time. It only changes when you edit it." They also offer a distribution preview to catch a score where "everyone is 99th percentile" ([AI-Native Scoring docs](https://www.commonroom.io/docs/using-common-room/ai-native-scoring/)). **Documented.**

The same docs note that a percentile shifts as the population changes. Fixed point values suit qualification thresholds and downstream workflows, and the output type cannot be changed after the score is created. **Documented.** A routing rule such as "alert when the score is above 90" can therefore fire differently next month with no change to the account. **Inference.**

### The black-box complaint and the response

The best-documented complaint about predictive account scores is that reps cannot explain them. An agency synthesis of practitioner posts quotes Keyplay CEO Adam Schoenfeld, who wrote in October 2025: "Models trained on stale CRM data. No way to explain outputs. Sales loses confidence fast." The synthesis says he had publicly churned off 6sense in September 2025. It also quotes a reviewer who got "'hot lead' alerts when people were coming to our website to unsubscribe from all our marketing emails" ([42 Agency](https://intel.42agency.com/abm-sentiment/)). **Operator-reported, secondhand.** The original LinkedIn and PeerSignal posts were not found or opened. 42 Agency sells services adjacent to these tools.

6sense's November 2026 Explainability feature, with signals, evidence and a confidence score on every prediction, answers this complaint directly. It is still in beta. **Documented.** Whether reps trust the explanations is **Unknown**.

### Feedback from reps

None of the products studied documents a path where a rep's verdict on a signal ("wrong person", "student", "already talking") retrains or reweights the score automatically. Common Room says its scores do not learn. Unify classifies replies and out-of-office messages, which is feedback from the prospect. HubSpot's partner advises tracking "the share of suggestions reps accept" as a manual metric ([Impulse Creative](https://impulsecreative.com/blog/what-hubspots-new-sales-agents-read-before-they-act)). **Documented absences.**

Vendor content on "signal fatigue" recommends caps and tiers: real-time alerts only for the top tier, daily digests for the next, and limits per rep. The cited sources are vendor blogs with no outcome data. **Inference.** The loop from rep to score is mostly a RevOps editing job, and none of these products records it as data.

## Product usage signals

Unify takes product events through its Intent Client (JavaScript and React only), Segment, Hightouch and, since 2 April 2026, a native PostHog integration ([changelog](https://www.unifygtm.com/changelog)). Its examples include usage limits hit, teammate invites and the start of an upgrade flow ([product usage post](https://www.unifygtm.com/blog/productusagesignals)). Unify reports that product usage signals have the highest positive reply rate of any signal type it tracks, at 9.1% ([performance post](https://www.unifygtm.com/blog/this-year-in-performance)). **Documented, self-reported, method unpublished.**

Common Room ingests product usage through recurring imports from BigQuery, Redshift, other warehouses and Hightouch ([product docs](https://www.commonroom.io/docs/signals/product-usage-integrations/)). Its pricing page lists product signal integration for Enterprise and as an add-on ([pricing](https://www.commonroom.io/pricing/)). **Plan-specific.** Recurring imports are batch jobs. How often they refresh is **Unknown** from public docs.

The standalone product-led sales vendors have consolidated or closed:

- **Pocus** joined Apollo on 19 March 2026 ([Apollo](https://www.apollo.io/newsroom/announcements/apollo-acquires-pocus-to-advance-its-vision-for-an-ai-native-gtm-operating-system)). Its site now leads with that announcement ([Pocus](https://www.pocus.com/)).
- **Koala** was acquired by Cursor in July 2025 and shut down on 30 September 2025 ([TechCrunch](https://techcrunch.com/2025/07/18/cursor-snaps-up-enterprise-startup-koala-in-challenge-to-github-copilot/), [Koala](https://getkoala.com/)).

Both are **Documented.** **Inference.** Product usage signals now reach reps mostly through a CDP or warehouse feeding a general signal tool. That puts event naming and identity joins on the customer's data team.

## Social signals

Trigify, a LinkedIn engagement and listening tool, announced on 23 September 2026 that its team was joining HubSpot. The standalone platform closed for most customers at 23:59 BST on 22 October 2026. "Integrations and API access will stop" and "monitoring and signal collection will also stop" on that date ([Trigify](https://www.trigify.io/)). **Documented.**

Octolens, a competitor, told former Trigify users that saved lists and signal history "are not moving to HubSpot". It warned that Clay tables, n8n or Zapier flows, CRM workflows and Slack channels fed by Trigify "will fail quietly on October 23" ([Octolens](https://octolens.com/trigify-alternatives)). Octolens also quotes public posts from affected customers, including "Overnight, we became a buyer with a deadline". **Operator-reported via a competitor.**

The legal ground under engagement scraping is narrow. LinkedIn sued ProAPIs in October 2025 over alleged fake-account scraping that reached member posts, reactions and comments ([LinkedIn](https://news.linkedin.com/2025/linkedin-takes-legal-action-to-defend-member-privacy)). The parties reached an agreement reported on 9 February 2026 ([Bloomberg Law](https://news.bloomberglaw.com/artificial-intelligence/linkedin-strikes-deal-to-settle-scraping-battle-with-startup)). **Documented.** Octolens states that it does not scrape LinkedIn post engagers ([Octolens](https://octolens.com/trigify-alternatives)).

Common Room lists social and community sources including GitHub, Reddit, X, Discord, Stack Overflow and LinkedIn company page posts ([social docs](https://www.commonroom.io/docs/signals/community-and-social-integrations/)). **Documented.** Warmly's MCP third-party signals include "LinkedIn engagement" without stating the source ([launches](https://www.warmly.ai/p/resources/launches)). **Unknown provenance.**

**Inference.** Social engagement is the signal type most exposed to platform enforcement and vendor exit. It needs an export and a replacement plan before it feeds a rep's queue.

## Consolidation, continuity and adoption

### Ownership changes in 2026

| Date | Event | Effect on users | Source |
|---|---|---|---|
| 19 Mar 2026 | Apollo acquires Pocus | Pocus to be integrated into Apollo | [Apollo](https://www.apollo.io/newsroom/announcements/apollo-acquires-pocus-to-advance-its-vision-for-an-ai-native-gtm-operating-system) |
| 24 Jun 2026 | Unify repositions as chat-first "Claude for Outbound Sellers" | Seat-and-credit pricing, chat surface | [Unify](https://www.unifygtm.com/blog/announcing-unifys-next-chapter) |
| 30 Jun 2026 | Warmly agrees to be acquired by HubSpot | Contracts and integrations "remain unchanged" for now | [Warmly](https://www.warmly.ai/p/blog/warmly-is-joining-hubspot) |
| Jul 2026 | Zoom closes Common Room acquisition | Common Room pricing page now leads with "Common Room & Zoom" | [Zoom blog](https://www.zoom.com/en/blog/zoom-to-acquire-common-room/) |
| Aug 2026 | Common Room Essential rises from $2,100 to $2,500/mo, per a third-party price tracker | Annual commitment about $30,000 | [AI Ignitions](https://www.aiignitions.com/common-room-review) |
| 22 Oct 2026 | Trigify standalone shuts down after its team joins HubSpot | API and monitoring stop. No migration | [Trigify](https://www.trigify.io/) |

### Adoption, enthusiasm and prominence

Adoption figures with a unit and date are scarce and self-reported:

- Unify says it added more than 300 customers in 2025, and that 40% of its customer base used Unify for Sales Reps ([Unify](https://www.unifygtm.com/blog/this-year-in-performance)).
- Unify reported 57,548 completed queries in the private beta of its chat product a few weeks before 24 June 2026, growing 45% week over week ([Unify](https://www.unifygtm.com/blog/announcing-unifys-next-chapter)).
- Common Room names Atlassian, Anthropic, Autodesk, Notion, Okta and Snowflake as customers, with no count ([Zoom release](https://news.zoom.com/zoom-to-acquire-common-room-bringing-buyer-intelligence-to-its-ai-revenue-platform/)).
- 6sense cites "1B+ intent signals", which is a data volume, not a customer count ([release](https://6sense.com/news/6sense-repositions-as-partner-for-agentic-gtm-unveils-new-brand-and-major-product-innovations-at-breakthrough-2026)).

Enthusiasm shows up in practitioner writing about "unbundling" ABM platforms into Clay, Common Room, RB2B or Warmly, and UserGems ([42 Agency](https://intel.42agency.com/abm-sentiment/), [Cooking Up GTM](https://cookingupgtm.substack.com/p/how-to-divorce-your-traditional-and)). Prominence comes from the acquirers. HubSpot and Zoom now own signal layers, and an independent MarTech editor framed the Warmly deal as "shortening the time between someone showing interest and someone following up" ([MarTech](https://martech.org/hubspots-warmly-deal-points-to-the-next-generation-of-crm/)).

**Inference.** The unbundled stack that practitioners praised in late 2025 and early 2026 lost Koala, Pocus as a standalone product, and Trigify within a year. Warmly and Common Room moved inside suites.

### Emerging AI approaches

Every product studied now exposes signals to outside agents. All of the following are **Documented.**

- Common Room includes its MCP server on all plans and lets users create scores from AI tools through it ([pricing](https://www.commonroom.io/pricing/), [AI-Native Scoring docs](https://www.commonroom.io/docs/using-common-room/ai-native-scoring/)).
- 6sense's Sales Intelligence MCP lets "any MCP-compatible agent" check which accounts are in market and their buying stage ([release](https://6sense.com/news/6sense-repositions-as-partner-for-agentic-gtm-unveils-new-brand-and-major-product-innovations-at-breakthrough-2026)).
- Warmly's MCP is read-only ([launches](https://www.warmly.ai/p/resources/launches)).
- Unify's Claude and ChatGPT plugins start a headless Unify agent through a `run_agent` tool and then poll it, "quickly at first and then slows down". Unify says its bundled skills are "an important part of the experience" and should come along when other agents connect ([Unify](https://www.unifygtm.com/blog/bringing-the-unify-agent-to-claude-and-chatgpt)).

**Inference.** Agent access is read-heavy. Writing a task, an owner change or a suppression back through MCP is less documented than reading a signal out.

## Legal and geographic limits

Person-level identification is a US product in every vendor studied. RB2B's GDPR page calls person-level ID "a US technology that fires on US soil", and its geography FAQ says there are "no concrete plans" to extend it, as quoted in the [Macha guide](https://www.getmacha.com/blog/rb2b-guide). Common Room's Vector option routes "US-based traffic (and only US-based traffic)" ([blog](https://www.commonroom.io/blog/enhanced-website-visitor-identification/)). **Documented.**

In California, Governor Newsom signed SB 690 on 30 September 2026. From 1 January 2027 it removes the private right of action for pen register and trap-and-trace claims arising from websites and apps, retroactive for two years before that date. The Attorney General keeps enforcement, and wiretap and recording claims under other CIPA sections remain ([WilmerHale](https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law/20261006-cipa-reform-signed-into-law)). **Documented.**

A July 2026 practitioner guide shows how unsettled things were before signing. State trial courts had rejected the pen-register theory in some cases while at least one federal court allowed IP capture claims ([JLAP Law](https://www.jlaplaw.com/blog/2026/7/19/cipa-amp-website-tracking-litigation-a-working-resource-for-ecommerce-businesses)). No 2026 case naming RB2B, Warmly or Vector was found. **Unknown.**

## Failure patterns and what to hand off

| Failure | Evidence | Label | Handoff or exception path |
|---|---|---|---|
| Alert about a non-buyer (student, ISP, wrong employer) | Macha test: 16% no employer, 9% schools and government. RB2B wrong-company bug in June | Demonstrated, Documented | ICP filter before Slack. Rep marks bad matches, but no product feeds that back to scoring |
| Credits spent on low-value matches | Company-only and repeat matches cost a credit. Free plan disabled when credits ran out | Demonstrated | Exclusions and repeat-visitor toggle (Pro). Budget alert before the script stops |
| Destination silently stops | RB2B webhook disabled after one failure until 15 December. Trigify feeds "fail quietly" after shutdown | Documented, Operator-reported | Health check on every integration. Held-event retry |
| Score drifts with no change to the account | Common Room percentile output. HubSpot decay in 1–12 month steps | Documented, Inference | Fixed point values for routing thresholds. Trend fields for urgency |
| Reps distrust the score | Schoenfeld and the "unsubscribe alert" quote. 6sense Explainability launched in response | Operator-reported (secondhand), Documented | Show the evidence behind each alert. Track acceptance rate |
| Agent acts on bad context | RevenueWell: wrong companies and stale knowledge base early on | Operator-reported | Human review of every send until drafts stop needing edits |
| Vendor exits or changes terms | Trigify, Koala, Pocus, price rise after the Zoom deal, Warmly pending integration | Documented | Export lists and rules. Keep signal definitions outside the vendor |
| Region or consent removes coverage | US-only person ID, Germany excluded, VPNs dropped, consent banner blocks | Documented | Account-level fallback outside the US. Measure the consented share of traffic first |

## What account access would settle

- **Match accuracy on known traffic.** Seed a test page with visits from known US and EU testers, on and off VPN, with and without consent. Run RB2B Pro+, Common Room with Vector enabled, Warmly and Clay web intent at the same time. Count correct, wrong and missing identities.
- **Credit burn.** Record how many credits company-only, repeat and non-ICP visitors consume per 1,000 sessions on each plan, and what happens to collection at zero.
- **Handoff integrity.** Break a webhook and a CRM connection deliberately. Check whether each product holds, retries or drops events, and whether a rep sees the failure.
- **Score behavior.** Build the same fit and behavior score in Common Room and HubSpot. Watch whether a static account's rank changes over 30 days. Check whether 6sense Explainability evidence matches the raw activity.
- **Rep feedback.** Look for any in-product control that records a rep's "wrong person" or "not now" verdict and test whether it changes later scores or suppressions.
- **Agent write paths.** Through each MCP server, try to create a task, change an owner and suppress a contact. Note which calls exist, which need confirmation and what the audit log records.
- **Product signal latency.** Send a test event through PostHog or Segment into Unify, and through a warehouse import into Common Room. Time how long each takes to become an alert.
- **Continuity terms.** Read the contract language for Warmly under HubSpot, Common Room under Zoom and RB2B after November 2026 on data export, notice periods and price protection.
