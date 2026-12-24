# Partners, referrals, directories and reviews: how credit reaches revenue

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

A founder with a Stripe-billed product gets a customer through an affiliate's newsletter. Who gets paid, when, and how does the founder know it was the newsletter? The same customer may also have attended a meetup, read a G2 review and been mentioned by an integration partner. This chapter follows those non-advertising, non-outbound paths through the tools small companies actually use, from first contact to payout. It focuses on where credit gets assigned, where it collides and where it gets lost.

We used current public documentation, pricing pages, changelogs, terms and public practitioner accounts. We did not sign in to any product, run a program or verify vendor customer claims. Posts on X are covered in a separate chapter. Labels used below: **documented** (vendor docs, terms or pricing as of 16 December 2026), **operator-reported** (a named founder or user describing their own results), **vendor-reported** (a vendor's statistics or customer stories), and **inference** (our reading of how documented pieces fit together).

## The small-company stack, traced

The most common documented chain for a self-serve software company looks like this:

1. A partner shares a tracked link or coupon. The tracking tool sets a cookie or reads a URL parameter such as Rewardful's `?via=` ([Rewardful pricing](https://www.rewardful.com/pricing)).
2. The visitor signs up. The tool links the referral to a customer record in the billing system. Rewardful, Tolt and FirstPromoter all sync with Stripe, and Tolt and FirstPromoter also support Paddle and Chargebee ([Tolt pricing](https://tolt.com/pricing), [FirstPromoter link tracking](https://firstpromoter.com/features/affiliate-link-tracking)).
3. Billing events create commissions. Refunds and downgrades adjust them. Dub detects Stripe refunds and marks the matching commission as refunded ([Dub payouts](https://dub.co/help/article/partner-payouts)).
4. Commissions wait out a holding period, pass a minimum, and are paid through ACH, card, PayPal or Wise. Tax forms are collected along the way.

For sales-assisted deals, the chain runs through the CRM instead. In [Dub's HubSpot integration](https://dub.co/docs/integrations/hubspot), a contact created with a Dub click ID becomes a "deferred lead". A configured lifecycle stage or deal stage then fires the lead event, and the closed-won stage fires the sale. Dub matches later deals to the customer by email. The integration requires Dub's Business plan or above.

**Inference:** Each tool handles credit within its own data. An affiliate tool decides between affiliates. A CRM's partner program decides between partners and the vendor's reps. No documented tool here decides between an affiliate click and a lead the founder's own outbound sequence already created. Dub's docs say the click ID "needs to be on the contact from the start". That suggests a contact created earlier by outbound or an event import enters without partner credit, so the earlier source wins by default. A founder who wants a different rule has to write it down and apply it by hand.

## Affiliate and referral programs

### What adoption looks like

The only large dataset we found comes from a vendor. [Rewardful's 2026 report](https://www.rewardful.com/articles/state-of-saas-affiliate-programs-report) (published 17 March 2026, updated 21 July 2026, anonymized product data) covers 2,847 active programs. **Vendor-reported** findings:

- 56% of programs have fewer than 50 affiliates, and about 1 in 10 exceed 1,000.
- 7.6% of affiliates make at least one referral, and 1.28% generate at least one sale.
- Over 90 days, 0.8% of referred visitors become paying customers.
- The average selected commission rate is 24.16%.
- Only 15.6% of programs survive long term.

A partnerships lead quoted in the report says roughly 10% of affiliates generate a program's revenue.

The numbers point to a recruiting-and-activation job more than a software purchase. Vendors publish counts of their own customers: Rewardful claims "3,000+ teams" and FirstPromoter "3,000+ subscription businesses". These are prominence claims without dates or a definition of an active program. Tolt publishes a **vendor-reported** migration story. HeyReach moved "15,000+ partners" from Rewardful in a day, and affiliate revenue rose from $200K to "$3.1M+" ([Tolt pricing](https://tolt.com/pricing)). The page gives no period for either figure.

**Operator-reported** demand at the small end looks like this. In an [August 2026 Ask HN thread](https://news.ycombinator.com/item?id=49235583), a founder nearing launch wanted a merchant of record with a built-in affiliate program paying 45% "so that I have less paper work". Another commenter planned "Polar for payments and Dub.co for affiliates". Founders at this stage pick the payment rail and the affiliate tool together, and the paperwork of paying people is the cost they most want to avoid.

### Credit rules between affiliates

All of the affiliate tools document how two affiliates compete for one buyer:

- [Rewardful](https://rewardful.com/first-or-last-touch-attribution) offers first-touch or last-touch attribution on every plan.
- [FirstPromoter](https://firstpromoter.com/features/affiliate-link-tracking) sets the model per campaign, affiliate or link, with a default 60-day window. Under first click, a live cookie "is never overwritten by a later affiliate". Once the visitor signs up, "the referral is locked to the affiliate and the sale attributes whenever it happens".
- Coupon codes credit a partner without any click. Rewardful and FirstPromoter both document coupon tracking.

**Exception path (inference):** Coupons and cookies can point to different affiliates. The common case is a coupon site that scrapes a partner's code. The documented models settle click against click. A founder has to decide in the program terms whether a code redemption overrides a cookie. Dub's October 2026 changelog shows this problem is common enough to automate. Its [AI application screening](https://dub.co/changelog) gives "partners that run coupon/discount code sites" as the example of what to auto-reject.

### Payout, fees and tax

Payout terms differ more than tracking does. Current documented terms:

| Tool | Platform price | Payout cost | Controls and tax |
| --- | --- | --- | --- |
| [Rewardful](https://www.rewardful.com/pricing) | From $49/month, priced by affiliate-attributed revenue (up to $7,500/month on Starter) | Optional Managed Payouts at 3%, plus provider and withdrawal fees. PayPal mass payouts and Wise bulk payouts on all plans | Self-referral fraud detection on all plans |
| [Tolt](https://tolt.com/pricing) | From $99/month, up to $20k/month partner revenue | 2% of what is paid out. PayPal, Wise, bank and wire | W-9, W-8 and 1099 filing collected before first payout. Fraud hold ("Radar") from $199/month |
| [Dub](https://dub.co/help/article/partner-payouts) | Payouts on Business plan and above | ACH 5% and card 8% (Enterprise 3% and 6%). ACH takes up to 4 business days | 1099-NEC e-filed for US partners, W-8 for others. Holding period 0–90 days, default 30. Minimum payout $0–$100, $10 invoice minimum |

Dub's page documents several exception paths that a homemade spreadsheet process would also need:

- A PayPal payout fails when the partner's account cannot receive it, and the partner must fix it and retry.
- A payout is marked "Late" three business days after the payout date, and partners see that status.
- Bounties and manual one-time commissions are recorded as custom commissions. They skip the holding period and become payable at the next cycle.
- A cutoff date lets the founder pay only commissions earned within a closed fiscal period.

**Inference:** The holding period is the main protection against paying for a customer who refunds. A founder who sets it to 0 days, or pays a bounty, accepts that risk. Dub's own docs advise against a 0-day hold.

### Platform churn is a real migration risk

Two changes in 2026 show that the payment rail can take the affiliate program with it:

- **Lemon Squeezy is closing.** On [16 November 2026](https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy), Lemon Squeezy closed new sign-ups and said it will stop processing payments on 31 March 2027. Its [migration guide](https://docs.lemonsqueezy.com/migration) says affiliates are "Not included" in the move to Stripe Managed Payments, and that a separate affiliate platform is needed. It also lists affiliate links among the places that will not redirect automatically, and PayPal-paid subscriptions cannot migrate. A Lemon Squeezy seller has to rebuild the program elsewhere, reissue links and settle commissions before 31 March 2027. In June 2026 a solo developer [reported](https://news.ycombinator.com/item?id=48738624) a week of Lemon Squeezy integration ending in an unexplained review rejection. **Operator-reported.**
- **Vendors are consolidating.** AppDirect [acquired PartnerStack](https://appdirect.com/about/press/releases/appdirect-acquires-partnerstack-creating-the-unified-subscription-commerce-platform-for-partner-led-growth) on 14 April 2026 and cites a network of "138,000+" B2B partners. PartnerStack's [pricing page](https://partnerstack.com/pricing) is demo-only. The entry "Launch" plan makes the buyer choose between affiliate link tracking and lead and deal registration, so a small company gets one motion on that plan. Zoom [closed its acquisition](https://www.zoom.com/en/blog/zoom-to-acquire-common-room/) of the community-signal vendor Common Room in July 2026.

### Emerging AI approaches

Affiliate vendors shipped agent features during the study window:

- **Dub:** an AI reward builder (17 August 2026) turns a plain-language description into a reward rule, and AI application screening followed on 15 October 2026 ([changelog](https://dub.co/changelog)). Staging workspaces (11 November 2026) let a founder test Stripe tracking and simulated payouts without real money.
- **Tolt and PartnerStack:** both include an MCP server on every plan. Tolt's example question is "Who are my top partners this month?" ([Tolt](https://tolt.com/pricing), [PartnerStack](https://partnerstack.com/pricing)).
- **Rewardful:** offers a free Claude skill for program advice.

These are **documented** features. We found no public account of their effect on revenue.

## Partner ecosystems and warm introductions

Warm introductions between companies depend on knowing which accounts a partner already sells to. [Crossbeam's pricing page](https://www.crossbeam.com/pricing) is the clearest current documentation of what a small company can reach.

The free plan allows three seats and unlimited partner connections. Single-partner account mapping shows "up to 50 records at a time", with preview-only multi-partner mapping and access to the Crossbeam MCP and AI chat. AI use consumes "Crossbeam Credits", and the free plan includes 50 a year. The Connector plan costs $4,800 a year, adds full mapping, 5,000 exports and co-sell workflows, and charges $1,800 a year for each additional seat. The REST API and "Revenue Attribution" start at Supernode, which is quote-only. Crossbeam claims "30,000+ companies" on its network, a **vendor-reported** figure.

**Operator workaround and conflicting claims.** A June 2026 [Show HN project](https://fan-pier-labs.github.io/crossbeam-cli/) offers an unofficial CLI and Claude extension. It logs in with the user's Crossbeam password and calls "the same endpoints the web app already calls" through 41 read tools. The author argues the API and official connector are "gated" to Supernode. The current pricing page lists MCP access on the free plan, so the gap may have narrowed since June. The CLI says it is not affiliated with Crossbeam. A founder using it relies on undocumented endpoints and stores a password locally.

**Inference:** For a company with a handful of partners, the free tier can surface overlaps. The proof of which deals partners sourced sits on the paid tiers. Without it, a founder keeps a separate record of introductions and outcomes.

**Conflict rules in a large partner program.** HubSpot's [deal registration page](https://www.hubspot.com/partners/lead-registration) shows how a mature program settles credit between two partners, or between a partner and the vendor's own sales rep:

- Registering a deal creates a "shared deal" that syncs between the partner's CRM and HubSpot's.
- A lead already registered by a HubSpot rep becomes a "Partner Collaboration" deal.
- A lead registered by another partner becomes "Best Partner Wins". Neither partner sees the other's deal.
- Registration does not replace proof-of-involvement rules. HubSpot monitors for abuse.

PartnerStack's [co-sell credit article](https://partnerstack.com/articles/your-guide-to-determining-who-gets-credit-for-a-co-sell-deal) (originally September 2025, updated 27 November 2026) gives the same advice for smaller programs. Agree on rules of engagement before the deal starts, and pay partner-sourced deals more than partner-influenced ones.

A small company that becomes a partner of a large vendor inherits these rules. A small company running its own program usually has none, so its first disputed deal becomes the moment it writes them.

## Directories and marketplaces

### AI assistant directories

Both major assistant directories now take submissions from small developers, and both changed their mechanics in 2026.

**ChatGPT.** OpenAI's [submission guide](https://developers.openai.com/apps-sdk/deploy/submission) now speaks of "plugins" listed in a directory shared by ChatGPT and Codex. Here is how it works:

- **Submission:** the developer uploads a plugin ZIP, completes domain verification for the MCP server, provides a demo account and test cases, and submits for review. Feedback arrives by email, and rejections can be appealed by reply. After approval, the developer chooses when to publish.
- **Updates:** OpenAI scans the hosted MCP server daily. New tools stay unavailable until approved.
- **Commerce:** the [guidelines](https://developers.openai.com/apps-sdk/app-submission-guidelines) allow plugins to sell only physical goods. Selling subscriptions, credits or other digital products is not allowed, "whether offered directly or indirectly (for example, through freemium upsells)". Listings may not advertise pricing, free trials or discounts.
- **Visibility:** strong utility and satisfaction "may" earn enhanced distribution, such as directory placement or proactive suggestions.

**Claude.** Anthropic's [directory publishing guide](https://claude.com/docs/directory/publish) lets anyone on a paid Claude plan submit, with "no partner program to apply to first". On Team and Enterprise plans, the organization Owner submits. A listing starts with a "Community" label. "Verified" is a separate step. The [listing dashboard](https://claude.com/docs/connectors/building/managing-your-listing) shows a health badge, tool-call totals, error rates, usage by product and tool, and a directory rank. The metrics are in beta, lag up to 24 hours and hide small counts. They cover only traffic from Claude surfaces.

**Inference:** Neither directory tells the founder who the customer is or what they paid. Both report usage. A founder who wants revenue credit has to capture the source at the product's own sign-in or OAuth step and join it to billing. For a subscription product, the ChatGPT rules also prevent the plugin itself from starting an upgrade.

### SaaS marketplaces

The [HubSpot App Marketplace](https://developers.hubspot.com/docs/apps/developer-platform/list-apps/listing-your-app/app-marketplace-listing-requirements) requires these to list:

- OAuth as the only authorization method.
- At least three active installs from unaffiliated production accounts with activity in the past 30 days.

The initial review takes up to 10 business days, and the whole process "no more than 60 days". A small company must already have three outside customers before it can appear.

### Launch sites and their aftermath

Public evidence about Product Hunt in the study window is operator-reported and mostly negative.

Luke Boyle [launched](https://lukeboyle.com/blog/i-launched-on-product-hunt-and-all-i-got-was-spam-email/) on 26 August 2026, a day with 899 launches (25 August had 1,146). He got one upvote and one referral visit. The launch was followed by offers of paid upvotes "at $0.99 per upvote" and by scraper directories charging $4.99–$19.99 to "unlock" a listing. His marketing site had 236 unique visitors and 81 sign-ups in total. ChatGPT was the top referrer with 88 visitors, and one Reddit comment sent six. The [HN discussion](https://news.ycombinator.com/item?id=49522019) added a similar experience with a Chrome extension.

A November 2026 [Ask HN post](https://news.ycombinator.com/item?id=50392495) describes the same pattern after Product Hunt and BetaList listings: unsolicited directory listings, spam and low-quality backlinks.

A December 2026 retrospective comparing #4 and #8 Product Hunt finishes with signups and revenue was not reachable (the site served a mismatched TLS certificate).

### Lifetime-deal marketplaces

AppSumo's [Partner Terms](https://appsumo.com/partner-terms/) (version v2026.10.30, effective 9 November 2026) add a "Severe Breach Reparation" for partners who break listed obligations. The amount starts at 2.0 times the partner payout and falls by 20% of payout each full year. The [payment policy](https://appsumo.com/partner-terms/payment-policy) says:

- Revenue share is negotiated with business development.
- AppSumo pays Net 60 end-of-month, even when the product's refund window is shorter.
- AppSumo may reduce revenue share to offset affiliate commissions the partner earned on its own deal ("no double dipping").

**Inference:** A lifetime deal brings cash two months late and a lasting obligation to customers that now carries a defined penalty. Repeat revenue from those buyers is not part of the deal.

## Reviews

[G2's published rules](https://www.g2.com/ai-instructions) set these terms:

- Review incentives are capped at $100 across all campaigns and incentive types.
- Incentivized reviews are labelled.
- In Satisfaction scoring, reviews solicited without an incentive weigh more.
- Reviews from business partners or guest users are published but excluded from the score.
- A vendor may not tie an incentive to a positive review or hide an incentive from G2.

The [US FTC guidance on reviews](https://www.ftc.gov/business-guidance/resources/consumer-reviews-testimonials-rule-questions-answers) describes a prohibition on incentives conditional on positive or negative sentiment. [Benesch](https://www.beneschlaw.com/insight/five-stars-zero-tolerance-ftc-turns-up-enforcement-under-consumer-review-rule/) (6 April 2026) reports that the FTC is prioritizing enforcement through warning letters, with civil penalties up to $53,088 per violation.

Disclosure, eligibility under the review site's rules and the conditions attached to the incentive are separate questions. Linking a review to revenue would need the reviewer's company matched to a CRM record. None of the sources we read documents that join for small vendors.

## Events and community

[Luma's HubSpot integration](https://help.luma.com/p/hubspot) is the clearest current documentation of event-to-revenue plumbing for small teams:

- **Plan and direction:** the integration requires Luma's Enterprise plan and syncs one way into HubSpot.
- **Matching:** guests become contacts matched by email. Check-in marks them "Attended", and HubSpot marks registered guests who never check in as no-shows after the event.
- **What it never syncs:** only approved guests sync, past events are not backfilled, and existing contact fields are never overwritten.
- **Campaign reporting.** Luma describes associating a marketing event with a campaign on Marketing Hub Professional or Enterprise. HubSpot’s [reporting guide of 23 November](https://knowledge.hubspot.com/reports/understand-attribution-reporting) distinguishes campaign reporting from dedicated deal-create and won-revenue attribution reports. It reserves both of those reports for Marketing Hub Enterprise. Order revenue has different entitlements.

**Inference.** A guest who registers with a personal email and later buys with a work email can become two contacts. Attendance can reach a campaign while the deal is associated only with the second address. The team would have to reconcile the records or their associations to explain that sale.

Common Room became part of Zoom's revenue platform in July 2026 ([Zoom](https://www.zoom.com/en/blog/zoom-to-acquire-common-room/)). We did not verify its current small-team pricing. Third-party sources disagree. See [signals and timing](../data/signals.md).

### A conversation on a trade-show floor

[HubSpot’s mobile importer](https://knowledge.hubspot.com/import-and-export/import-contacts-on-the-hubspot-mobile-app) can read a card or QR code and let the rep check the fields. A contact alone leaves out what happened at the booth. [Popl’s badge scanner](https://support.popl.co/en/articles/10185562-universal-badge-scanner-guide) can save scans offline. Enrichment resumes when the rep reconnects and reopens the app. Its [event settings](https://support.popl.co/en/articles/17345096-event-settings) apply prospectively. A mid-show change to how the company is identified leaves earlier leads enriched under the previous setting.

On [3 August 2026 a HubSpot user](https://community.hubspot.com/t/attribution-reporting-for-conferences/155128) wanted to credit conference scans without counting every unrelated contact import as marketing activity. An event software builder proposed using a dedicated check-in form. The reply’s broader claim about event attendance conflicts with [HubSpot’s September guide](https://knowledge.hubspot.com/reports/select-interaction-types-for-your-attribution-reports), which explicitly lists marketing event attendance as a selectable interaction. Check the report type, subscription, enabled interactions and actual event association before falling back to a form. A booth conversation and attendance at the conference are different events.

An account test would scan a known contact before and after a settings change and reconnect the device later. Check whether both conversations reach the owner, which employer is recorded and how many interactions the attribution report counts. Nothing here establishes a default Popl-to-HubSpot mapping.

### A site visit that creates the next lead

A local service company may visit the buyer before quoting. Jobber’s [1 December request guide](https://help.getjobber.com/en/articles/converting-a-request-to-a-quote-or-job/) lets the operator go directly to a job or first prepare a quote using the original submission for reference. Converting **or archiving** the request marks its scheduled assessment complete. That status alone cannot prove a visit happened.

In a [December Home Service Community discussion](https://community.getjobber.com/discussions/operations-forum/how-do-you-keep-a-quote-from-going-cold-when-it-lands-late-in-the-day/18624), an operator describes adding an internal follow-up date to each quote because late-day quotes went cold while the calendar filled. A reply suggests using the date for a final decision about holding the slot. Neither supplies a conversion denominator. This is a different problem from chasing a person whose email has gone quiet. Capacity may expire first.

[Quote conversion](https://help.getjobber.com/en/articles/converting-a-quote-to-a-job/) copies the line items, discount, tax rate and required deposit. The operator assigns the crew, time and invoicing schedule. One quote can become several jobs. Later quote edits do **not** update those jobs. A revised discount agreed on the phone could therefore leave an older amount on already scheduled work. Jobber’s [11 December review guide](https://help.getjobber.com/en/articles/reviews-marketing-tools/) describes asking selected customers for a Google review after a visit, a closed job or payment. Those dates can be weeks apart. The public question left open is how many requests a customer gets when several visits and jobs came from one quote. Compare [agreement, payment and delivery](../lifecycle/cash.md).

## Asking the buyer

Because so much referral and community influence leaves no click, many teams add "How did you hear about us?" to sign-up or demo forms.

The most detailed public dataset is older. [HockeyStack's 2024 report](https://www.hockeystack.com/lab-blog-posts/hockeystacks-sra-report-2024) coded 8,528 demo-form answers across its customers: search engines 45%, social media 20% and word of mouth 18%. LinkedIn accounted for 30% of the social answers. These are high-intent B2B demo bookers at HockeyStack customers, so the mix will differ for self-serve products.

Boyle's account above shows a newer source that this field can catch and analytics often cannot explain: AI assistants recommending the product.

**Inference:** A free-text answer plus a partner or coupon record gives a founder two independent views of the same customer. Disagreements between them are the cases worth reviewing by hand.

## Where the handoffs break

Across the sources, credit is lost or disputed at a few repeatable points:

- **Before the tracking tool sees the buyer.** A contact already exists from outbound, an event import or a directory sign-in, and the partner's click arrives later (Dub, Luma).
- **Between two identifiers.** A personal email at the event, a work email at purchase, or a coupon and a cookie that name different affiliates.
- **At refund and payout.** The holding period, bounties that skip it, failed PayPal payouts, missing tax forms and Net 60 marketplace terms.
- **At platform change.** Lemon Squeezy affiliates do not migrate, and links do not redirect.
- **At the directory boundary.** ChatGPT and Claude report tool usage, not customers, and ChatGPT bars in-plugin upgrades for digital products.

## What account access would settle

- **Rewardful, Tolt, FirstPromoter and Dub (trial accounts with Stripe test mode, or Dub staging):** what happens when a referred visitor signs up with an email that already exists as a Stripe customer or HubSpot contact. Whether a coupon overrides a live cookie. Exactly what the CSV and API exports contain for reconciliation.
- **Crossbeam free and Connector plans:** how many overlaps a five-partner company actually sees, what the MCP returns per credit, and whether any sourced-deal record is available below Supernode.
- **ChatGPT and Claude developer portals:** what plugin analytics and directory metrics show for a new listing, and whether any referral or install identifier can be passed to the developer's own sign-up.
- **Luma Enterprise with HubSpot Professional:** how duplicate contacts from personal emails appear in campaign attribution.
- **AppSumo's partner portal and a G2 vendor profile:** actual revenue-share offers, and whether G2 review campaigns can be joined to CRM accounts without a paid tier.
- **Independent outcome data:** no source we could open gives a small company's partner-sourced revenue share with a date and method. The founder posts we found report traffic and sign-ups, not paid conversions by channel. An Indie Hackers post on launching a paid affiliate program before Google Ads returned 403, and Reddit blocked automated access.
