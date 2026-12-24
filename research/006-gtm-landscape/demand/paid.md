# Paid acquisition: automated buying and the CRM signal it needs

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

Between September and December 2026, Google, Meta and LinkedIn each took another step toward running campaigns from a goal, a budget and a website. Each also added an input for CRM outcomes. Operators kept reporting the same pattern. Automation spends well when the conversion signal reflects revenue. When the signal is cheap form fills, it finds more cheap form fills. The platform that buys the media also reports the results. That keeps experiments and outside models in demand, but most small advertisers cannot meet the minimums for the platform-run tests.

This chapter covers search, social and B2B network advertising for a small team. It traces the creative tools, budget automation, lead capture, CRM feedback, identity loss and measurement around them. X is covered separately.

**How to read the claims.** *Documented* means stated in a current platform help page, developer doc, changelog or filing. *Platform claim* means a performance number the platform published about itself. *Operator-reported* means a named practitioner or agency described what they saw. *Inference* is our reading. *Unknown* marks what public sources do not settle. Several help pages carry no update date, so the event dates below come from changelogs, blog posts or dated trade coverage.

## Google: keyword controls give way to AI Max and channel priorities

**What changed (documented).** Google's [April 2026 post](https://blog.google/products/ads-commerce/dsa-upgrade-to-ai-max-2026/) retires Dynamic Search Ads, automatically created assets and the campaign-level broad match setting in favor of AI Max for Search. A note dated 11 June 2026 moves the DSA sunset and auto-upgrade to February 2027. Automatically created assets and campaign-level broad match still upgrade "starting in September 2026." The body text expects those upgrades to finish by the end of September. Google says AI Max campaigns using the full feature set see "an average of 7% more conversions or conversion value at a similar CPA/ROAS," based on internal 2026 data for non-retail advertisers (platform claim).

On 14 October 2026 [Search Engine Roundtable](https://www.seroundtable.com/google-ads-channel-prioritization-budget-allocation-42297.html) reported a global rollout of channel controls. The [help page](https://support.google.com/google-ads/answer/18385152?hl=en) says they start 15 October 2026 and roll out progressively. Advertisers mark channels High or Low priority and can give Low-priority channels a daily budget percentage. The page calls the cap "best-effort" and says spend "may occasionally exceed your budget allocation." Performance Max groups Search, YouTube, Maps, Gmail and Discover as "Google channels." Search partners and the Display Network can be set separately. Demand Gen supports priorities but not budget allocation. Campaigns on campaign total budgets ignore the settings except in Demand Gen. Manager accounts cannot set them yet, and API and Editor support is "coming soon."

The Performance Max [setup page](https://support.google.com/google-ads/answer/10724896) now says budget and target changes "take effect immediately in the next auction without erasing historical data or triggering a 'Learning' status." The [channel performance report page](https://support.google.com/google-ads/answer/16260130) still warns that frequent changes "can cause campaigns to re-enter a learning phase." It also says "you can't directly control budget allocation per channel," which predates the new controls. An operator reading both pages gets two answers.

**Reporting.** The [AI Max reporting docs](https://developers.google.com/google-ads/api/docs/campaigns/ai-max-for-search-campaigns/ai-max-reporting) expose search terms with a match source (`AI_MAX_KEYWORDLESS`, `AI_MAX_BROAD_MATCH`), the headline and landing page served for each term, and expanded final URLs. Privacy thresholds hide some terms, so these totals fall short of campaign clicks. The docs warn, "Never sum metrics from these two views."

**What operators saw.** A Lunio panel recap [last updated 29 October 2026](https://www.lunio.ai/blog/ai-max-auto-upgrade-survival-guide) describes the September rollout. Assets campaigns got search term matching plus text customization. Broad match campaigns got search term matching only. One advertiser's CTR dropped after the upgrade, with clicks on terms like "Bricklayer." The panel's advice was to disable search term matching in the ad groups that misbehave and turn AI Max off when a client is "complaining wildly about costs." Lunio, which sells click-fraud protection, reports that AI Max retail campaigns showed 72% more invalid traffic than standard Search (vendor data). A [BrandRocket piece from 22 July 2026](https://www.brandrocket.net/resources/ai-max-filled-your-store-with-junk-search-terms-sales-went-up-anyway) argues the opposite risk. Strange-looking terms can convert, and it warns, "Do not negate a converting term just because the words look strange to you." It asks operators to rule out brand cannibalization and seasonality before crediting AI Max. [MediaPost](https://www.mediapost.com/publications/article/408587/is-google-ai-max-asking-advertisers-to-give-up-too.html) cites a Reddit user whose appliance-repair test served on "obgyn near me."

**Creative.** [Asset Studio](https://support.google.com/google-ads/answer/16456563) generates and edits product imagery and passes images to Veo for video. Generated images carry a SynthID watermark. The weekly [JXT Group tracker for 8–14 December](https://www.jxtgroup.com/this-week-google-meta-ads-dec-14-2026/) links help pages showing image extraction from landing pages on by default for new Performance Max campaigns from 4 December. It also shows AI Brief replacing text guidelines, with automatic upgrades targeted for the first half of 2027.

**Agents.** Google introduced Ask Advisor at [Google Marketing Live on 20 May 2026](https://blog.google/products/ads-commerce/google-marketing-live-2026-collection/), a Gemini agent across Ads, Analytics, Merchant Center and the Marketing Platform. Coverage describes a beta for English-language accounts. The pages we read do not say which actions it takes without approval (unknown).

## Meta: more creative automation, and a backlash over edits

**Adoption (documented, Meta's own figures).** On the [Q3 2026 earnings call on 21 October 2026](https://s21.q4cdn.com/399680738/files/content_files/META-Q3-2026-Earnings-Call-Transcript.pdf), Meta said "nearly 10 million advertisers used at least one" generative AI ad creative tool in the quarter. Adoption of video generation grew 25% from the previous quarter. Meta credited ranking changes with conversion gains. Generative retrieval on Facebook Feed added "nearly 2%" in targeted segments. GEM added 1.7% for offsite conversion campaigns and 9.6% for app ads. Andromeda improvements added 1.4% on Facebook. Meta also said advertisers who adopted Meta AI business assistant recommendations "drove almost 5% more conversions at the same cost per conversion and increased their advertising investment by 9%" compared with similar non-adopters. The assistant is gaining "more agentic actions" with "approvals and previews." These are platform claims against Meta's own baselines.

**What operators saw.** [Marketing Brew on 21 April 2026](https://www.marketingbrew.com/stories/2026/04/21/meta-ai-creative-tools-marketer-response) reported brands and agencies finding AI edits they had not approved. Snag Tights said Meta's tools changed its ads without its knowledge and began moving spend to other channels. Formada Social's CEO wrote that "AI features re-enable themselves." Meta replied that advertisers "can opt out of AI creative testing at any time." [ContentGrip on 23 October 2026](https://www.contentgrip.com/meta-ai-ad-edits-liability/) reports revised Commercial Terms effective 30 October 2026. In the article's paraphrase, the terms say businesses assume responsibility for assessing AI-generated output. Exverus pulled live ads after finding unintended edits. Jon Loomer [reported](https://www.jonloomer.com/meta-ai-generated-text-turned-off/) AI-written primary text running in nine ads where he had switched it off, found through placement breakdowns. The JXT tracker dates that report to 8 December. Meta had not commented as of 14 December.

**Inference.** A team that wants to know what actually ran needs to check delivered ad variants, through breakdowns or previews, alongside the settings it chose.

## LinkedIn: qualified-lead signals and high test minimums

**Conversions API (documented).** LinkedIn's [Marketing API changelog](https://learn.microsoft.com/en-us/linkedin/marketing/integrations/recent-changes), updated 20 November 2026, shows a steady stream of matching and funnel changes:

| Version | Change |
| --- | --- |
| 202607 | Hashed IP address identifier (IPv4) |
| 202608 | `MARKETING_QUALIFIED_LEAD` and `SALES_QUALIFIED_LEAD` conversion types for qualified-lead optimization |
| 202609 | Hashed first and last names, and a 180-day attribution window alongside 365 days |
| 202611 | Hashed phone, and EU campaigns without a `politicalIntent` declaration rejected from 15 December 2026 |

**Buying.** Influent's [October recap](https://influent.co/blog/linkedin-updates-october-2026), drawn from LinkedIn's agency briefing, reports the maximum daily spend rising from 1.5 to 2 times the daily budget. Its [November recap](https://influent.co/blog/linkedin-updates-november-2026) reports account-level inventory tiers for feed placements and BrandLink enabled automatically for managed accounts. The October recap lists an MCP server beta that requires approval. We found no public LinkedIn developer documentation for it, and the API changelog does not list one (unknown).

LinkedIn's automated campaign type, Accelerate, gets mixed operator reviews. A [review updated 2 December 2026](https://www.optimizelinkedinads.com/blogs/linkedin-accelerate-review) says to use Accelerate "for awareness and lead-volume campaigns" and Classic "for everything that requires precision." It claims Classic beats Accelerate by 20–40% on cost per SQL in its own testing (operator-reported, from a vendor selling a LinkedIn tool, no data shown). One secondary source claims Accelerate was retired in August 2026. The changelog does not mention that, so we treat it as unconfirmed.

**Lead quality (operator-reported).** Agencies agree that Lead Gen Forms produce more leads at a lower cost than landing pages, and that the leads are weaker. Prefilled profile data adds no qualification. The usual fixes are a qualifying question, tighter seniority and company-size targeting, and CRM reporting by form ([Directive](https://directiveconsulting.com/blog/linkedin-lead-gen-forms-b2b-demand/)). We found no independent large-sample study.

## Lead capture and the CRM loop

Every platform now asks for downstream stages, and each has its own fields, windows and minimums.

**Google.** Offline conversion import and enhanced conversions for leads uploads [moved to the Data Manager API on 15 June 2026](https://support.google.com/google-ads/answer/14274408?hl=en) and are blocked in the Google Ads API. Developer tokens with no requests between January and June 2026 do not get legacy access. Google still says, "include GCLIDs with your uploaded events whenever possible." [Enhanced conversions for leads](https://support.google.com/google-ads/answer/15713840?hl=en) matches hashed email, phone or address against data the tag collected on the form and against signed-in users. It needs the Google tag plus automated import through Data Manager or the API. Since April 2026, enhanced conversions for web and for leads share one setting. Common Thread's [2026 change log](https://commonthreadco.com/blogs/coachs-corner/google-ads-changes-2026), which does not link to Google sources, adds a Multi-Source Conversions beta on 21 September. That beta uses CRM uploads to fill in missing user data on tag conversions and requires upload within 24 hours (secondhand).

**Meta.** The [Conversions API for CRM guide](https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration.md) sets entry conditions. The advertiser needs "at least 200 leads per month" and must upload "at least once per day." The optimized stage must happen within 28 days of the lead, with a conversion rate between 1% and 40%. The guide says the goal works only with instant forms. The [FAQ](https://developers.facebook.com/documentation/ads-commerce/conversions-api/conversion-leads-integration/faq) also mentions website forms, so the two pages disagree. Further requirements come from the FAQ:

- Send every stage, including the raw lead, with the Meta lead ID or PII.
- Events must have an `event_time` after the lead was created.
- Backfill reaches only 7 days.
- An error anywhere in a batch of up to 1,000 events discards the whole batch.
- Validation needs at least seven days of data and two stages. Training then takes "1-2 months."
- Changing the Pixel restarts training.

The JXT tracker reports a five-level Lead Quality Preference, from maximum volume to maximum quality, appearing in some qualified-lead campaigns on 14 December. It was seen by operators and has not been announced.

**HubSpot as the common source.** HubSpot syncs lifecycle-stage changes to each network. Its [LinkedIn Conversions API page, updated 7 October 2026](https://knowledge.hubspot.com/ads/create-and-sync-your-lifecycle-stage-change-ad-conversion-events-using-linkedins-conversions-api), says LinkedIn ingests events from the last 90 days. Only stage changes after the event is created count. It recommends syncing all contacts that reach a stage, beyond those known to have clicked. Event caps run from 5 on Starter to 100 on Enterprise. The [Google Ads sync page](https://knowledge.hubspot.com/ads/create-and-sync-ad-conversion-events-with-your-google-ads-account) uses enhanced conversions for leads and a fixed event value, since the deal-amount option was removed. Teams without native sync use Zapier or Make. Make's [TripleTen case from 30 June 2026](https://www.make.com/en/success-stories/make-helps-tripleten-process-crm-events-with-meta-conversions-api-for-crm) reports about 300,000 CRM events a month sent to Meta, Google, TikTok and LinkedIn. It gives no measured result beyond a quote that acquisition cost "is just better."

**Spam and invalid leads.** Google's "Prevent invalid leads" help page says its filters "don't prevent invalid leads on their own" ([PPC Land, 20 September 2026](https://ppc.land/google-ads-filters-miss-fake-leads-so-advertisers-must-add-3-form-checks/)). It recommends reCAPTCHA, double opt-in and server-side checks on email domains and phone formats before a lead reaches the CRM. Practitioners describe a common failure. Performance Max or AI Max optimizes to every form submit, bots and junk fill the form, and the bidding learns to find more of them ([Search Engine Land](https://searchengineland.com/how-to-reduce-low-quality-leads-from-performance-max-campaigns-468687)). A related failure is sales marking a lead as junk in the CRM without that verdict ever reaching the ad platform ([Kalungi](https://www.kalungi.com/blog/send-only-quality-leads-to-ad-platforms)).

### A concrete handoff and its exception paths

1. The form captures email, phone, consent, the click ID (GCLID, GBRAID or WBRAID, fbclid or `li_fat_id`) and, for Meta instant forms, the lead ID. A server-side check rejects invalid domains and phone formats before the lead reaches the CRM.
2. The CRM stores the click ID and lead ID on the contact. HubSpot has no Facebook lead ID field by default, per [Zapier's guide](https://www.zapier.com/blog/meta-guide-to-better-lead-quality/).
3. Each stage change (raw lead, MQL, SQL, won) goes out at least daily to Data Manager, Meta's Conversions API and LinkedIn's Conversions API, with junk marked at zero value or left unsent.
4. The bid strategy optimizes to the stage that predicts revenue and still falls inside each platform's window.

Exception paths:

- **No click ID** (Safari private browsing, Mail or Messages links): fall back to hashed email or phone.
- **Stage reached after the window** (Meta's 28-day stage, its 7-day backfill, LinkedIn's 90-day ingest): send an earlier, still-predictive stage.
- **Volume below 200 leads a month on Meta**: the CRM-optimized goal is out of reach.
- **Batch error on Meta**: all 1,000 events are lost, so retries need idempotent event IDs (inference).
- **Pixel change**: retraining starts over.

An [operator discussion on 21 September](https://www.reddit.com/r/FacebookAds/comments/1wmclrr/meta_lead_generation_campaign_should_i_optimize/) illustrates the denominator problem. One contributor reports fewer calls after optimizing around attendance, with similar overall results and better closing quality. Another recommends the deepest timely CRM event. No spend, randomized split or revenue table accompanied those comments.

## Where identity is lost

**Safari.** Apple's documented Link Tracking Protection still covers Private Browsing and links shared in Mail and Messages. Normal Safari tabs strip click IDs only when a user opts into protection for all browsing, according to [Improvado's 23 September 2026 review](https://improvado.io/blog/ios-26-link-tracking-protection-attribution). It cites Apple release notes that we could not render. Testing reported by [PPC Land](https://ppc.land/ios-26-testing-reveals-mixed-impact-on-google-ads-tracking-parameters/) in September 2025 found "In Regular Browsing, gclid is NOT stripped by default." Safari 26 instead stops known fingerprinting scripts from reading query parameters, per [WebKit's Safari 26 notes](https://webkit.org/blog/17333/webkit-features-in-safari-26-0/) (read through a summary). [Stape's analysis of the Safari 27 beta](https://stape.io/news/safari-27-update-tracking-protection), from July 2026, suggests more parameters, including X's `twclid`, and possibly the LinkedIn Insight Tag may be added. Stape's own tests confirmed only `twclid` blocked in Private mode. Whether Safari 27 as shipped blocks the LinkedIn tag is unknown.

**Chrome.** Google [said on 17 October 2025](https://privacysandbox.google.com/blog/update-on-plans-for-privacy-sandbox-technologies) that it will keep offering third-party cookie choice in Chrome. It retired the Attribution Reporting API, Topics and Protected Audience. Cross-site attribution now depends on platform data, first-party data and modeling.

**Meta windows.** Trade coverage reports that Meta removed the 7-day and 28-day view attribution windows on 12 January 2026 and renamed engaged-view to engage-through in March ([PPC Land](https://ppc.land/meta-restricts-attribution-windows-and-data-retention-in-ads-insights-api/), [Search Engine Land](https://searchengineland.com/meta-introduces-click-and-engage-through-attribution-updates-470629)). Reported conversions for view-heavy campaigns fell with no change in what the ads did.

**Inference.** For a small advertiser in late 2026, the larger losses come from in-app browsers, consent refusals, missing CRM uploads and window limits. Blanket click-ID stripping is a smaller factor. Server-side tagging and hashed first-party identifiers address the first two.

## Attribution and causal tests

**Why the platforms' numbers are not enough.** In [Gordon, Moakler and Zettelmeyer (Marketing Science, 2023)](https://pubsonline.informs.org/doi/10.1287/mksc.2022.1413) ([preprint](https://arxiv.org/abs/2201.07055)), the authors compared observational estimates against 663 Facebook experiments. The observational methods produced median errors of 115%, 107% and 62% for upper-, middle- and lower-funnel outcomes, against experimental median lifts of 28%, 19% and 6%. The authors were part-time Facebook employees or Meta staff during the work. Nanos, an ad-automation vendor, [wrote on 6 October 2026](https://www.nanos.ai/meta-wants-to-run-your-ads-who-checks-the-results/) that in fully automated campaigns Meta becomes "seller, auction house and referee in one."

**Platform lift tests and their entry costs (documented):**

| Platform | Test | Entry conditions |
| --- | --- | --- |
| Google | [Conversion Lift based on users](https://support.google.com/google-ads/answer/12005564?hl=en) | At least $5,000 campaign budget and 1,000 observed conversions per month. More than 14 days recommended. 1–50% holdback. Not available to every account. |
| LinkedIn | [Conversion Lift test](https://www.linkedin.com/help/lms/answer/a7752438) | At least $80,000 budget, 30 to 90 days, CAPI or Insight Tag. Results can shift for 7 days after the end date. |
| Meta | Conversion lift | Free, per [Haus on 7 April 2026](https://haus.io/blog/metas-attribution-overhaul-what-marketers-should-do-next). The Meta Ads MCP server also lists lift studies among its tools. |

Haus, which sells incrementality testing, recommends running Meta's Incremental Attribution head-to-head against current settings in a lift test. Most small B2B advertisers will not reach Google's 1,000 conversions a month or LinkedIn's $80,000. That leaves self-run geo holdouts, such as Meta's open-source GeoLift, or simple on/off tests across regions (inference from the thresholds).

**Mix models.** [Meridian](https://developers.google.com/meridian) is Google's open-source marketing mix model. Its page now promotes Meridian GeoX to "anchor your budget planning in causal evidence." [Search Engine Land](https://searchengineland.com/google-launches-scenario-planner-469536) reported a no-code Scenario Planner in open beta in February 2026. Coverage says training the underlying model still takes a data scientist.

**Self-reported attribution.** A "How did you hear about us?" field captures sources that click tracking misses. HockeyStack analyzed about 8,500 answers from high-intent B2B prospects ([report](https://hockeystack.com/blog/self-reported-attribution-report-2024/)) and warns that the mix reflects each company's own channels. Practitioners treat these answers as directional, since buyers do not describe channels in the platforms' categories.

**Measurement adoption.** The [IAB State of Data 2026](https://s3.amazonaws.com/media.mediapost.com/uploads/IAB_StateofDataReport_February_2026pdf.pdf) surveyed more than 400 US buy-side leaders. eMarketer's summary says up to 75% find attribution, incrementality tests or MMM underperforming. eMarketer's 2025 survey with TransUnion put incrementality testing use at 52% of US brand and agency marketers. eMarketer refused our fetch, so these figures come through search excerpts.

## Agent access to ad accounts

All three platforms now expose their ad accounts to AI agents in some form. What an agent may change differs.

| Platform | Official agent access | What it can change (documented) |
| --- | --- | --- |
| Google | [google-ads-mcp](https://github.com/googleads/google-ads-mcp), self-hosted or on Cloud Run. Latest release v0.0.7 on 14 December (year inferred). | GAQL reporting, plus "Guarded account mutations" through a propose-then-confirm flow with a checksum: asset creation, labels, and since v0.0.7 negative keywords and shared negative lists. A config file can disable mutations. Budgets, bids and campaign status are not exposed. |
| Meta | [Ads MCP server](https://developers.facebook.com/blog/post/2026/07/16/meta-ads-mcp-server/) at `mcp.facebook.com/ads`, open to any developer from 16 July 2026 (updated 22 September) | "Create, edit, and delete campaigns, ad sets, and ads," audiences, catalogs, reporting, A/B tests and lift studies. Agent rules can limit an account to read-only or approval-required. Agencies need app review for `ads_mcp_management`. |
| LinkedIn | Reported MCP beta by approval (agency briefing). No public docs found. | Unknown. Third-party servers use the Marketing API after LinkedIn grants API access. |

[ppc.io's comparison from 20 November 2026](https://ppc.io/blog/ads-mcp-google-vs-meta) said no Google tool could touch keywords. That was out of date by mid-December.

## Adoption at a glance

| Measure | Value | Unit and date | Source type |
| --- | --- | --- | --- |
| Advertisers using Meta generative AI creative tools | nearly 10 million | Q3 2026 quarter | Platform (earnings call) |
| Meta video-generation adoption growth | +25% | Q3 vs Q2 2026 | Platform |
| Retail search clicks from AI Max in Lunio's data | 55% | Lunio customer base, autumn 2026 | Vendor |
| Lunio survey respondents running a dedicated IVT tool | 5.3% of 131 marketing leaders | July 2026 | Vendor survey |
| US marketers using incrementality tests | 52% | 2025 survey | Analyst |

Enthusiasm and prominence run ahead of these numbers. The agent servers, Ask Advisor and Lead Quality Preference are new or in beta, and we found no public usage counts for them.

## Access limits

Search Engine Land, Jon Loomer, MediaPost, Make, Directive, eMarketer and INFORMS refused automated reads. Claims from those pages come from search excerpts or from the dated trackers that cite them. Meta's Commercial Terms, Apple's Safari release notes and Google's Ask Advisor page were not read directly. We used no logged-in accounts.

## What account access would settle

- **Google:** Whether a given account was auto-upgraded in September, which match sources the AI Max search terms show, and whether channel budget caps hold in practice. Whether Ask Advisor can apply changes without approval. Actual Data Manager upload windows. Google pages we read do not confirm the 90-day GCLID and 63-day enhanced-leads windows cited by [Metric Maven](https://www.metricmaven.io/blog/google-ads-offline-conversion-import).
- **Meta:** Which AI creative features are on by default for a new account, what ran in delivered variants, whether the conversion-leads goal accepts website forms, and whether Lead Quality Preference appears.
- **LinkedIn:** Whether Accelerate still exists and how it uses MQL and SQL events, whether the MCP beta exists and what it allows, and how the daily spend change shows up in billing.
- **Measurement:** Whether an account qualifies for Google Conversion Lift. What Meta's free lift tool requires for a small budget. How much click IDs survive in the account's own Safari and in-app traffic.
