# Sourcing accounts and people: maps, registries, job posts, technographics, social and web data against licensed providers

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter follows a row back to where it started. Operators build account and contact lists from seven kinds of source: maps and local directories, company registries and filings, job posts, technographic crawls, social profiles, scraped company websites, and licensed people-and-company databases. Each source has an owner whose terms travel with the row through every tool that repackages it. The chapter compares the tools that sit in between (Apify, Firecrawl, specialist APIs and the search tools built into model APIs) on provenance, permitted use, coverage and export limits.

Labels used below. **Documented** means a current vendor page, terms page, changelog or official register says it. **Demonstrated** means a public run or result shows it. **Operator-reported** means a named practitioner described their own use. **Vendor claim** means a seller's own figure with no independent check. **Inference** is this chapter's reading. **Unknown** means no public source settled it. **Plan-specific** marks terms or limits that differ by contract or tier. Most pages were read on 16 December 2026. Where a page shows no date, the chapter says so. Posts on X are covered in a separate study lane and are left out here. The sibling chapter [Prospecting block](../../001-market-landscape/blocks/prospecting.md) (13 December 2026) covers enrichment waterfalls, verification and CRM write in detail, and this chapter does not repeat it.

## Findings in brief

1. **Terms travel with the source through every tool.** Google forbids exporting or saving business names, addresses and reviews from Maps content. LinkedIn forbids copying data with bots or agents and won a consent judgment against a large scraper on 16 September 2026. Licensed databases restrict resale and, since 2026, feeding their data to outside AI systems. Scraper platforms place legal responsibility for all of this on the customer. **Documented.**
2. **Firecrawl turned into a data reseller in the last quarter.** Between 22 September and 15 December 2026, its Alexandria library added people, company, local business, job, SEC and government datasets, each callable by an agent at a listed price. Several of these launch posts name no upstream provider. **Documented**, with provider identity **unknown** for those datasets.
3. **Apify remains a marketplace of community-built scrapers.** Its Google Maps Actor reports 744,549 total users. Apify's terms make the customer "solely responsible for the legality" of what they collect. Its MCP server lets an agent discover and run any public Actor by name. **Documented.**
4. **Registries are the one source with clear reuse rights**, and they rarely carry contact details. UK company, accounts and ownership snapshots are free under the Open Government Licence. No bulk officer file is listed. **Documented.**
5. **Job-post data is mostly Indeed and LinkedIn underneath.** TheirStack's own source table attributes 38.6% of its jobs to indeed.com and 18.4% to linkedin.com. Technographics inferred from job text come with a confidence column whose scale is not documented. **Documented.**
6. **Native model search suits research and verification more than list building.** Claude's web fetch only opens URLs already in the conversation. Gemini's grounded results may not be cached, syndicated or analysed outside the chat. **Documented.** Specialist "find all matching entities" APIs from Exa and Parallel fill the gap, and their accuracy figures come from their own benchmarks. **Vendor claim.**
7. **Independent evidence on coverage and accuracy is thin.** No vendor of technographics publishes an accuracy rate. Email coverage for scraped local businesses ranges from 20% to 70% depending on whose marketing page one reads. The few first-hand accounts found are single runs.

## Seven source families and who owns them

### Maps and local directories

**How operators use it.** Search a category and a place on Google Maps, collect name, address, phone, website, rating and reviews, then visit each website for an email or owner name. This is the main route for local businesses that people-databases cover poorly (see the sibling chapter's discovery section).

**What the source owner says.** Google Maps Platform Terms section 3.2.3 says a customer "will not export, extract, or otherwise scrape Google Maps Content for use outside the Services". It also bars copying and saving "business names, addresses, or user reviews" and bars bulk downloads ([Maps Platform Terms](https://cloud.google.com/maps-platform/terms)). The Service Specific Terms, last modified 16 December 2026, allow caching `place_id` and caching Places latitude and longitude "for up to 30 consecutive calendar days" ([Service Specific Terms](https://cloud.google.com/maps-platform/terms/maps-service-terms)). The Gemini API's Grounding with Google Maps likewise prohibits users to "scrape or export any Google Maps Data" ([Gemini API terms, effective 23 March 2026](https://aistudio.google.com/docs/terms)). These clauses bind Maps Platform API customers. Scrapers that read the public Maps website do not sign them, and Google's website terms were not checked for this chapter. **Documented** for the API terms, **unknown** for the consumer site.

**How tools get around coverage limits.** Apify's Google Maps Scraper says a search without a defined area is limited "to a maximum of 120" results, and it lifts that cap by splitting the area into polygons or circles ("with a radius of 5 kilometers by default") ([Actor page](https://apify.com/compass/crawler-google-places)). Apify's own January 2026 roundup describes the Actor as "built specifically to bypass the ~120 results/search restriction" ([Apify blog, 29 Jan 2026](https://blog.apify.com/best-google-maps-scrapers/)). **Documented.**

**Coverage of contacts.** Maps has no email field. Estimates of how many local businesses publish an email on their website run from "~30-70%" ([Prospeo, undated 2026 page, vendor](https://prospeo.io/s/google-maps-lead-scraper)) to "40-60%" (an Apify Actor author on dev.to, July, year not shown in the page text). Neither describes a method. Vendor blogs quote raw-list bounce rates of 15–20% before cleaning ([Reachkit, vendor](https://reachkit.ai/blog/google-maps-lead-scraping-cold-email)). **Vendor claim** throughout. A February 2026 Show HN for a Maps and Yelp extractor names the basic limit: "Data is only as current as Google/Yelp listings" ([HN, 16 Feb 2026](https://news.ycombinator.com/item?id=47039745)).

**Repackagers.** Openmart, which Clay integrates as a source, says it covers "20M+ SMBs" built from "public filings, websites, reviews, and even calls" ([YC launch, about 2025](https://www.ycombinator.com/launches/O8w-openmart-get-local-business-contacts-in-clay)). Clay's integration page lists actions to find businesses, find people, and verify email and phone, and returns a "Confidence grade". It names no upstream source ([Clay docs](https://university.clay.com/docs/openmart-integration)). Firecrawl launched "Local business search" on 8 December 2026 for "200M+ businesses". Its lookups "use Firecrawl Maps in Alexandria", and ratings cover "up to the newest 60 reviews" ([changelog](https://www.firecrawl.dev/changelog/local-business-search)). Where Firecrawl Maps gets 200 million business records is not stated. **Unknown.**

### Company registries and public filings

**How operators use it.** Registries give a legal name, number, status, address, incorporation date, filing history and sometimes officers and owners. Operators use them to confirm that a company exists, to find new incorporations, to read accounts for size, and to resolve a domain to a legal entity. They rarely contain an email or phone.

**United Kingdom.** Companies House publishes three free bulk products: a daily company snapshot, electronically filed accounts in XBRL ("about 75% of the 5 million accounts filed", daily files kept 7 days) and a JSON snapshot of persons with significant control. The page lists no bulk officer product. Content is under the Open Government Licence v3.0, Companies House says it imposes "no rules or requirements on how the information on the public register is used", and the user stays "responsible for complying with any applicable data protection" law ([data products, updated 3 Dec 2026](https://www.gov.uk/guidance/companies-house-data-products)). The API allows "up to 600 requests within a five-minute period" and then returns 429 ([rate limiting](https://developer-specs.company-information.service.gov.uk/guides/rateLimiting)). Officer data therefore comes one company at a time through the API. **Documented.** A developer vendor writes that director identity verification is being phased in through 2026 and that dates of birth return month and year only ([OpenRegistry on dev.to, 2026](https://dev.to/openregistry/uk-companies-house-post-eccta-reality-and-the-actual-api-surface-3737)). **Vendor claim**, unchecked against Companies House.

**United States.** SEC EDGAR caps automated access at "10 requests/second" and asks clients to declare a User-Agent with a contact address ([Accessing EDGAR data, reviewed 20 Nov 2026](https://www.sec.gov/search-filings/edgar-search-assistance/accessing-edgar-data)). Firecrawl added SEC filings to Alexandria on 6 November 2026, and its October benchmark built its answer key "from SEC filings, federal records and company websites" ([Company Enrichment Benchmark, 21 Oct 2026](https://www.firecrawl.dev/changelog/company-enrichment-benchmark)). **Documented.**

**European Union.** Implementing Regulation 2023/138 makes "companies and company ownership" one of six high-value dataset categories, free and API-accessible, applying since 2024, with personal-data rules still in force ([data.europa.eu](https://data.europa.eu/en/news-events/news/high-value-datasets-what-has-changed-and-what-will-come-next)). The regulation text on EUR-Lex returned an empty page, so the exact director fields covered were **not verified**. Implementation is uneven by member state per the same source.

**Aggregators.** OpenCorporates' self-serve API terms, updated 9 September 2026, default to an "internal use licence" for staff and contractors. Outside distribution is allowed only inside a derivative work with "added value". Records flagged `restricted_for_marketing` may not be used "for marketing or advertising purposes in any event". Throughput is "not exceeding 5 queries per second" ([terms](https://opencorporates.com/legal-information/self-service-api-terms-of-service/)). **Documented.** That flag is the only per-record use restriction found in this research that a machine can read. Third-party guides say Crunchbase ended free API access in 2025 and prices its API through sales. Its data access terms bar licensing, selling or distributing its data to third parties unless the licence says otherwise ([Crunchbase data access terms](https://data.crunchbase.com/docs/terms)). **Documented** for the terms, **plan-specific** for price.

### Job posts

**How operators use it.** A job post shows that a company is hiring for a function, names tools in the description, and gives a reason to write. Operators filter by title, tool mention, location and date, then find the hiring manager.

**Where the data comes from.** TheirStack says it aggregates "from over 381k different websites" and 309k applicant-tracking career pages. Its own table lists indeed.com at 170,443,718 jobs (38.56%) and linkedin.com at 81,289,029 (18.39%), with the caveat that per-source counts overlap. It keeps the first posting when "the same title from the same company reappears within 30 days", and its `scraping_source` field is "where we saw a job first, not where it was published" ([sources and coverage](https://theirstack.com/en/docs/data/job/sources)). It reports finding "71% of new jobs within 3 hours", measured on 19–25 October 2026 for the 85% of jobs whose source publishes a go-live time ([freshness](https://theirstack.com/en/docs/data/job/freshness)). **Documented** as the vendor's own measurement.

So the largest share of job-post signal comes from two platforms that do not license their listings to these aggregators, as far as any public page shows. **Inference.** TheirStack's own comparison says Coresignal does not publish its job sources ([TheirStack blog, prices read 30 Nov–14 Dec 2026](https://theirstack.com/en/blog/best-job-posting-apis)). Coresignal's pricing page says it "does not scrape behind login-secured areas" and names no networks ([Coresignal pricing](https://coresignal.com/pricing)).

**Price and export.** TheirStack charges 1 credit per job and 3 per company or technographics lookup. Its smallest plan is $19 a month for 1,500 credits. Paid credits roll over for 12 months, and API access runs at 4 requests a second with "unlimited pages" ([pricing](https://theirstack.com/en/pricing)). Coresignal charges 1 credit per job posting and 20 per full employee or company record. Its Mini plan is $49 for 2,500 credits, and unused credits do not roll over, though its own comparison table and plan cards disagree on rollover for higher tiers ([pricing](https://coresignal.com/pricing)). Firecrawl added job search on 10 November and on 10 December 2026 claimed "8.2M+ roles", with job postings and people profiles held as "separate datasets" ([changelog](https://www.firecrawl.dev/changelog/job-search-for-agents)). It names no source.

**Matching friction.** A February 2026 Hacker News post on matching job-board scrapes to the UK sponsor register warns that "an exact-string match or a basic ILIKE against a scrape of 10,000 Indeed or LinkedIn jobs" gives a "massive" false-negative rate ([HN, 13 Feb 2026](https://news.ycombinator.com/item?id=47002452)). **Operator-reported**, single source.

### Technographics

**How operators use it.** Filter accounts by the software they run, then pitch a replacement or integration.

**Three collection methods.** BuiltWith says it indexes the web "in the same way that Google does", claims "541 million domains" and "129,160 technologies", and says "We don't get data from any third parties" ([plans](https://builtwith.com/plans)). Wappalyzer's landing page says "If a website is new to us, we visit it and check what it uses" ([pricing](https://www.wappalyzer.com/pricing)). A third-party comparison attributes Wappalyzer's data partly to "over 2.5M" extension users, which Wappalyzer's pages did not confirm ([Rework, updated 24 Oct 2026](https://resources.rework.com/tools/sales-intelligence/wappalyzer-vs-builtwith)). TheirStack infers tools from job text, title and ATS URL ([technographics docs](https://theirstack.com/en/docs/datasets/options/technographic)). Crawls see front-end tags. Job text sees back-office tools a website never loads. **Inference.**

**Accuracy.** "Neither vendor publishes an accuracy percentage for technology detection" ([Rework](https://resources.rework.com/tools/sales-intelligence/wappalyzer-vs-builtwith)). BuiltWith's terms say detections "may not be 100% accurate". TheirStack defines confidence only as "How confident we are that the company uses this technology", with no scale. **Documented.**

**Permitted use and export.** BuiltWith's terms, updated 2 December 2026, license data "solely for internal business purposes". They forbid reselling or redistributing it and forbid providing it "to any third-party data provider, analytics platform, or commercial dataset provider" ([terms](https://builtwith.com/terms)). A separate data licence permits some other uses and was not read. Plans run $295, $495 and $995 a month. Wappalyzer sells credits ("One credit pays for a website lookup, an email check or an exported website"). Pro is $250 a month with 50,000 exported websites, and API credits last 60 days ([pricing](https://www.wappalyzer.com/pricing)). **Documented.**

### Social profiles

**How operators use it.** LinkedIn is the reference for title, employer and tenure. Operators search in Sales Navigator, then need the list outside LinkedIn for email finding and sequencing.

**What the source owner says.** LinkedIn prohibits "crawlers, bots, browser plug-ins/extensions, or AI agents that copy data" and names data-sharing co-ops ([prohibited software](https://www.linkedin.com/help/linkedin/answer/a1341387)). Its sanctioned export route is CRM Sync on Sales Navigator Advanced Plus (see the sibling chapter). On 16 September 2026 a federal court in Northern California entered a final judgment on consent against ProAPIs, Netswift and Rehmat Alam ([Digital Policy Alert](https://digitalpolicyalert.org/event/43954-us-district-court-issued-final-judgment-in-linkedin-v-proapis-data-scraping-lawsuit)). The Record reports that the deal requires the firms to "stop selling and transferring the data, no longer access LinkedIn through fake accounts and delete the data that was scraped" ([The Record, 21 Sep 2026](https://therecord.media/linkedin-wins-court-order-blocking-mass-scraping)). Bloomberg Law reported the settlement in principle in February 2026 ([Bloomberg Law](https://news.bloomberglaw.com/artificial-intelligence/linkedin-strikes-deal-to-settle-scraping-battle-with-startup), paywalled, headline only). **Documented.**

**The logged-out argument.** In January 2024 a federal judge held in *Meta v. Bright Data* that Meta's terms did not bar logged-out scraping of public data ([TechCrunch, 24 Jan 2024](https://techcrunch.com/2024/01/24/court-rules-in-favor-of-a-web-scraper-bright-data-which-meta-had-used-and-then-sued), pre-window). Apify Store listings for LinkedIn advertise "No Login, No Cookies" and lean on that distinction. Logged-out collection still leaves the data subject to privacy law, which is how France's CNIL fined KASPR €240,000 in December 2024 for collecting contact details that LinkedIn users had restricted ([CNIL](https://www.cnil.fr/en/data-scraping-kaspr-fined-eu240000)). **Documented**, older than the window. Page one of CNIL's sanctions list shows no 2026 decision about B2B prospecting ([CNIL sanctions](https://www.cnil.fr/en/tag/sanctions), pages two to five not read).

### Scraped company websites

**How operators use it.** Visit each account's site for team pages, Impressum or legal notices, contact pages, pricing and case studies, then extract names, roles and emails or write personalization from the text.

**Tools.** Apify's Maps Actor adds company contacts, Impressum contacts "at no extra cost" with contact enrichment, social profiles and an email check billed only on decisive results ([Actor page](https://apify.com/compass/crawler-google-places)). Firecrawl charges 1 credit per page. "A scrape that returns no result is not charged", while a page that returns 403 or 404 still "costs 1 credit" ([pricing, effective 4 Sep 2026](https://www.firecrawl.dev/pricing)). Claude's web fetch tool costs nothing beyond tokens but "does not support websites dynamically rendered with JavaScript" and only fetches URLs that "previously appeared in the conversation" ([web fetch](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-fetch-tool)). **Documented.**

**Privacy.** Apify's own legal explainer says "Under GDPR, all personal data is protected, and it does not matter at all where the data comes from" and calls "a database of people and their information (e.g. for lead generation) ... a very difficult case" ([Apify blog, 10 Feb 2026](https://blog.apify.com/is-web-scraping-legal/)). **Documented** as the platform's guidance to customers.

### Licensed people and company databases

**How operators use it.** Buy search and contact reveals from Apollo, ZoomInfo, People Data Labs and similar firms, or reach them through Clay or Firecrawl.

**Provenance.** People Data Labs splits its inputs into "proprietary sources" that "warrant their data is fully compliant" and public sources such as open datasets and public records ([data sources](https://docs.peopledatalabs.com/docs/data-sources)). The page describes PDL's internal supplier checks. It does not say customers can see which source supplied a field. PDL sells "bulk person datasets in the form of an annual license", with use bound by an acceptable-use policy that the page links and does not reproduce ([data license](https://docs.peopledatalabs.com/docs/data-license)). Apollo's database grows partly from customers' CRMs and mailboxes through its contributor network (see the sibling chapter). **Documented.**

**New 2026 limits on AI use.** ZoomInfo's AI Acceptable Use Policy, dated 9 April 2026, forbids providing licensed data to an "External AI System" that may use it for "training, fine-tuning, model development", and carves out systems the licensee alone owns and runs ([AI AUP](https://www.zoominfo.com/legal/ai-aup)). Its February 2026 licence amendment takes an "irrevocable, perpetual, worldwide, transferable, sublicensable" licence to data customers submit for matching or cleansing, adjustable "via functionality within the ZoomInfo Technology" ([amendment, notice 27 Feb 2026](https://www.zoominfo.com/legal/altc)). Apollo's terms, updated 10 August 2026, forbid resale, bar "bots, crawlers, or data scraping" against the platform, and bar using its business contact data "to train, fine-tune, or improve any artificial intelligence" outside internal models ([Apollo terms](https://www.apollo.io/terms)). **Documented.** Whether sending a record to a hosted model's API for a one-off email draft counts as providing it to an external AI system depends on that model provider's training terms. **Inference.**

**Pricing and export.** ZoomInfo's GTM One splits ZoomInfo credits ("pay for the data you add") from Workflow credits. Viewing or syncing a purchased record within 12 months is free, and "Once a record is purchased by anyone in the platform, it's available to everyone at no extra cost" ([ZoomInfo, updated 1 Dec 2026](https://pipeline.zoominfo.com/gtm/zoominfo-credits)). A Crustdata review cites AWS Marketplace list prices of $3,000 a year for Sales Basic with 2,000 credits and quotes the licence as "not cancellable" ([Crustdata, Nov–Dec 2026](https://crustdata.com/reviews/zoominfo)). **Vendor claim** from a competitor. Export caps remain **plan-specific** for all of these.

## The tools in between

| Tool | What it is | Unit and price | What it says about provenance | Who carries legal risk |
|---|---|---|---|---|
| Apify | Marketplace of community Actors on a hosted runtime | Plans $0–$999 a month, compute $0.13–$0.20 per unit, Actor events set by each author ([pricing](https://apify.com/pricing)) | Whatever each Actor outputs. Platform adds none. | Customer: "solely responsible for the legality ... of all Customer Data" (§5.8, [general terms, effective 9 Jul 2026](https://docs.apify.com/legal/general-terms-and-conditions)) |
| Firecrawl | Scrape, crawl and search API plus the Alexandria provider library | Free to $749 a month for 1,000 to 1,000,000 credits. Alexandria tools at listed price, "shown before you call it" ([pricing](https://www.firecrawl.dev/pricing)) | Alexandria says "every answer shows where it came from" ([Alexandria](https://alexandria.firecrawl.dev/)). Several dataset launches name no provider. | Customer must comply with "all applicable laws". Provider data is "subject to the provider-specific terms" ([terms, revised 7 Oct 2026](https://www.firecrawl.dev/terms-of-service)) |
| Exa Websets | Entity search that builds verified lists with custom columns | $0.10 per ACU plus $5 per 1,000 searches ([pricing](https://exa.ai/pricing)) | Each item links to its web evidence (**unknown** for every column) | Not reviewed |
| Parallel FindAll | Multi-criteria "find every matching entity" API, public beta | "A fixed fee plus a charge per match", rate not on the page ([pricing](https://parallel.ai/pricing)) | Not reviewed | Not reviewed |
| Claude web search and fetch | Tools inside the model API | Search $10 per 1,000 plus tokens. Fetch at token cost only ([search](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool)) | "Citations are always enabled for web search" | Customer |
| OpenAI web search | Tool in the Responses API | Price on a separate page, not read | `sources` "returns the complete list of URLs the model consulted" ([guide](https://developers.openai.com/api/docs/guides/tools-web-search)) | Customer |
| Gemini grounding | Google Search grounding in the Gemini API | Per query on newer models | Search suggestions must be shown | Customer may not "cache, frame, syndicate, resell, analyze, train on" grounded results ([terms](https://aistudio.google.com/docs/terms)) |

### Apify

Apify publishes terms that make clear it does not vouch for what Actors collect. Store creators are "not Apify's agents", and the contract for an Actor is "established between you and the User, not between Apify and the User" ([Store publishing terms, updated 15 Sep 2026](https://docs.apify.com/legal/store-publishing-terms-and-conditions)). The Google Maps Actor's price reads "from $1.50 / 1,000 scraped places" on the Actor page and "$4 per 1,000 places" in Apify's January 2026 roundup. Event prices also differ by plan tier on the Actor page. Budgets should come from a test run. **Documented** discrepancy.

The Apify MCP server lets an agent "call any Actor by name using call-actor - without needing to pre-configure it". It returns run status and dataset IDs, and the agent then reads results with `get-dataset-items`. It "intentionally excludes full-permission Actors" and allows 20 requests a second per user ([MCP docs](https://docs.apify.com/platform/integrations/mcp)). An October 2026 press report says weekly Actor executions rose from about 50 million at the end of 2025 to 267 million ([vmblog](https://vmblog.com/news/apify-unveils-new-ai-agent-capabilities-and-server-actors-to-support-growing-demand/), fetch refused, figure seen only in search snippets). **Vendor claim.**

### Firecrawl

Firecrawl's changelog shows a fast shift from scraping infrastructure to data supply ([changelog](https://www.firecrawl.dev/changelog.md)):

- 22 September 2026: Alexandria with a $75M Series B.
- 1 October: people and company enrichment through Apollo, FullEnrich and Data Legion. "Apollo's person search is free" ([entry](https://www.firecrawl.dev/changelog/alexandria-people-enrichment)).
- 20 October: "270M+ company and people records", with 1,000 free credits a month and no provider named ([entry](https://www.firecrawl.dev/changelog/people-data-relaunch)).
- 2 November: "Headless Clay for agents", 250M+ people and 26M+ companies, "Pay 88% less than Clay at scale" against Clay Launch list prices on that date ([entry](https://www.firecrawl.dev/changelog/headless-clay)).
- 13 November: 75M+ companies through "provider waterfalls" across "3,000+ tools" ([entry](https://www.firecrawl.dev/changelog/company-data-relaunch)).
- 4 December: Data Legion ranked top email finder at "99.4/100 across 5.5K agent calls in the last day" ([entry](https://www.firecrawl.dev/changelog/data-legion-email-finder)). The score comes from Firecrawl's own live call telemetry, with no outside audit.
- 8 and 10 December: local business search and job search, above.

The MCP server shows how provider terms gate an agent. Version 3.39.0 (9 November) added handling for `third_party_data_terms_required`. Version 3.40.0 (12 November) replaced named Apollo, FullEnrich and People Data Labs blocks with a single waterfall, and 3.41.0 (17 November) added `jobs_search` ([MCP changelog](https://raw.githubusercontent.com/firecrawl/firecrawl-mcp-server/main/CHANGELOG.md)). Alexandria says "Some providers ask an org admin to accept their terms first" ([Alexandria](https://alexandria.firecrawl.dev/)). The Firecrawl terms point to a Third-Party Data Terms page, and the obvious URL for it returned 404. Those provider terms were **not read**. The Alexandria front page names only SEC EDGAR among its providers and lists counts by category (Company 236, People 65, Public records 591). **Documented.**

### Specialist entity search

Exa says it indexed "1B+ people" with "50M+ updates per week" and published a people-search benchmark of 1,400 role queries with open eval code ([Exa, Dec 2025](https://exa.ai/blog/people-search-benchmark)). Parallel says FindAll Pro reached "61% recall, ~3X higher than OpenAI Deep Research, Anthropic Deep Research, and Exa" on 40 of its own queries ([Parallel blog, undated](https://parallel.ai/blog/introducing-findall-api)). Parallel's synchronous Entity Search is "FindAll's fast, synchronous counterpart", in public beta ([docs](https://docs.parallel.ai/findall-api/entity-search)). Both are **vendor claims** on self-built test sets. Neither tool's page says where person records come from beyond the open web. **Unknown.**

### Native search in model APIs

These tools find and cite pages. They suit checking a claim, reading a company's news, or confirming that a person still holds a role. Gemini's terms rule out caching or reselling grounded results, which excludes them from a stored list. Claude's fetch tool refuses URLs that only the model produced, which stops an agent from guessing `/team` pages on its own. Search results must therefore come first, and every page an agent reads leaves a citable URL. **Documented** for the rules, **inference** for the effect on list building.

## Provenance: what a row can tell you about itself

| Layer | Field-level source shown? | Evidence |
|---|---|---|
| Registry (Companies House, EDGAR) | Yes. The record is the source. | Official register |
| TheirStack job | First-seen site only | `scraping_source` "where we saw a job first, not where it was published" |
| OpenCorporates | Use flag per record | `restricted_for_marketing` |
| Apify Actor dataset | Depends on Actor. Maps output carries place URLs. | Actor page |
| Firecrawl Alexandria | Provider and capability per tool call | "every answer shows where it came from". Several dataset launches name no provider. |
| Clay waterfall | Optional "Output name of successful provider" | Sibling chapter |
| PDL, ZoomInfo, Apollo | No per-field source in the pages read | Internal supplier due diligence only |

Licensed databases are where provenance is weakest. That is also where opt-out and deletion rules increasingly apply. **Inference.**

## Permitted use: the stack of rules on one row

A contact found on a German company's legal notice through an Apify Actor, matched to LinkedIn and enriched with a phone number by a waterfall, sits under at least four regimes at once:

1. **Source terms.** Google Maps API terms, LinkedIn's user agreement, BuiltWith's internal-use licence or OpenCorporates' marketing flag, depending on origin.
2. **Reseller terms.** Apollo and ZoomInfo forbid resale and outside AI training. Firecrawl passes through provider terms that need admin acceptance. Apify passes the whole question to the customer.
3. **Privacy law where the person lives.** GDPR covers personal data regardless of source, by Apify's own reading. California's Delete Act has required registered data brokers to process DROP deletion requests since 1 August 2026 and to check the platform at least every 45 days ([CalPrivacy data brokers](https://cppa.ca.gov/data_brokers), seen in search, page refused automated fetch). EPIC reports more than 500,000 Californians had filed requests by 25 August 2026 (search snippet). California's first combined CCPA and Delete Act decision, announced 13 August 2026, targeted LocateSmarter, a consumer data broker ([Governor's office](https://www.gov.ca.gov/2026/08/13/icymi-california-takes-historic-action-against-data-brokers/)). Whether DROP requests reach B2B contact records held by registered brokers such as the large B2B databases was not settled by any public source found. **Unknown.**
4. **Destination terms.** Sending tools and CRMs apply their own acceptable-use rules on purchased lists. These are outside this chapter.

## Handoffs and exception paths

A concrete pipeline that respects the above, and where it breaks:

| Step | Handoff | Exception to plan for |
|---|---|---|
| Discover local accounts | Maps-derived list from an Apify Actor, Openmart via Clay, or Firecrawl local search | 120-result cap per search without an area. Provider of Firecrawl Maps undisclosed. Google API terms forbid storing names and addresses from Maps content. |
| Confirm legal entity | Companies House or EDGAR lookup by name and address | 429 after 600 calls in five minutes on Companies House. EDGAR asks for a contact User-Agent and 10 requests a second. Officer lists need one call per company. |
| Add hiring or tool signal | TheirStack, Coresignal or Firecrawl jobs | Reposts within 30 days dropped. Confidence scale undocumented. Most volume traces to Indeed and LinkedIn. |
| Find people | Licensed database, or LinkedIn through Sales Navigator and CRM Sync | Scraping LinkedIn breaches its terms. ZoomInfo and Apollo bar outside AI training on their data. |
| Find and check email | Website scrape, waterfall, verifier | Firecrawl bills 403 and 404 pages. Scraped local lists show 20–70% email presence by vendor estimates. |
| Store | CRM or warehouse | Gemini grounded results may not be stored. Maps lat/lng cache limited to 30 days. DROP deletions apply to registered brokers. |
| Agent-run steps | Apify MCP, Firecrawl MCP, Exa, Parallel | `third_party_data_terms_required` stops a Firecrawl call until an admin accepts. Apify `call-actor` waits at most 45 seconds and returns run and dataset IDs, so rows need a second call. |

## Adoption, enthusiasm, prominence and emerging approaches

These are kept apart because they measure different things.

- **Adoption, with units.** Apify's Google Maps Actor page shows 744,549 total users and 50,909 monthly users, and a 98.2% run success rate (page counter, read 16 December 2026). Apify reports 267 million weekly Actor executions as of October 2026 (company claim via press). Exa reports that 11x created "67K+ webset items" ([vendor case study](https://exa.ai/customers/11x), figure seen in search snippets).
- **Enthusiasm.** Firecrawl shipped more than 40 changelog entries between 22 September and 15 December 2026, most of them new datasets. Launch cadence shows vendor focus. It does not show customer use.
- **Prominence.** Firecrawl announced 200,000 GitHub stars on 9 November 2026. Stars measure attention to the open-source crawler, which lacks Alexandria entirely when self-hosted (sibling chapter).
- **Emerging AI approaches.** Agent-callable data libraries with price-before-call (Alexandria), dynamic tool discovery over a scraper marketplace (Apify MCP), and entity-search APIs that return a verified set (Exa Websets, Parallel FindAll). Each moves the choice of source from the operator to the agent at run time. That raises the stakes of provenance fields and terms gates, because the person approving a spend may never see which provider answered. **Inference.**

**Practitioner evidence and its limits.** The first-hand accounts found are few and single-run. A March 2026 dev.to post reports 23 bounces from 200 Apollo contacts ("an 11.5% bounce rate on day one") in a comparison that ends by favouring another tool ([dev.to, 24 Mar 2026](https://dev.to/alexseller/i-tested-4-lead-generation-tools-in-q1-2026-one-clearly-won-40pn)). **Anecdote**, possibly promotional. A blogger's April 2026 account of an address leaking into Apollo through its contributor network drew 391 points on Hacker News ([HN, 5 Apr 2026](https://news.ycombinator.com/item?id=47649117)). Hacker News searches for 2026 turned up no first-hand accounts of LinkedIn scraping bans or Maps email hit rates beyond these. Reddit threads were not reachable through the search tools used.

## Access gaps in this research

- Pages refused automated reads: the CalPrivacy DROP broker pages, the vmblog Apify article, the EUR-Lex regulation text and Firecrawl's Third-Party Data Terms (404). The PredictLeads docs exceeded the fetch size limit, so PredictLeads is not covered.
- OpenAI's web search price, Parallel's per-match FindAll price and Exa's Websets detail page were not read.
- Google's consumer Maps terms, LinkedIn's full user agreement and BuiltWith's separate data licence were not read.
- Apollo's terms page was cut at about half its length. Clauses on export and retention beyond the quoted lines rest on a summary.
- No independent benchmark of technographic accuracy, Maps email coverage or Alexandria provider quality was found.

## What account access would settle

- **Firecrawl team with Alexandria enabled:** the provider behind local business search, people data and job search, the text of each provider's terms that an admin must accept, the actual per-call prices, and whether results carry a provider field per value.
- **Apify account:** real cost per 1,000 places with contacts and Impressum add-ons at each plan tier, and the share of places that return an email on a sample of known businesses.
- **TheirStack and Coresignal API keys:** the distribution of `scraping_source` for one market, and how the technographic `confidence` values are spread and calibrated against known stacks.
- **ZoomInfo, Apollo and PDL contracts:** export caps, opt-out of data contribution, what counts as an external AI system under each AI clause, and whether DROP or GDPR deletions flow to records already exported.
- **Sales Navigator Advanced Plus:** which fields CRM Sync actually writes and whether any list leaves LinkedIn by a sanctioned path other than CRM Sync.
- **Exa and Parallel accounts:** per-item evidence fields, and recall on a list of known accounts the operator already owns.
- **Companies House higher rate limit request:** whether a higher limit is granted for prospecting use, and how identity-verification status changes officer visibility in practice.
