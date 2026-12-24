# Inbound demand: from a question to a known lead

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter follows inbound demand from start to finish. Someone asks a question, finds an answer in search, an AI assistant, a social feed or a newsletter, then fills in a form and becomes a named lead in a CRM. At each step it records which tools small teams use, what the vendors document, what operators report, and where the record or its source gets lost.

Evidence is labeled as it appears. **Documented** means the vendor's current docs or changelog say it. **Demonstrated** means a public walkthrough, repository or dataset shows it working. **Operator-reported** means one team describes its own results. **Inference** is this chapter's reading. **Unknown** means no source settled it. **Plan-specific** marks behavior tied to a paid tier. Most numeric studies come from vendors that sell measurement or visibility tools. Each one is flagged as vendor research.

## What changed in 2026

Most of the year's changes affect measurement. They decide what a small team can see about discovery, more than how discovery itself works.

| Date (2026) | Change | Status |
| --- | --- | --- |
| 10 Feb | Bing Webmaster Tools adds an **AI Performance** report with citations, cited pages and sample grounding queries for Copilot and Bing AI summaries. It reports no clicks ([Bing, 10 Feb](https://blogs.bing.com/webmaster/February-2026/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview)) | Public preview |
| 14 Apr | HubSpot launches **AEO** for tracking answer-engine visibility, at "$50/month with no plan required" and included in Marketing Hub Pro and Enterprise ([HubSpot Spring Spotlight](https://www.hubspot.com/company-news/spring-2026-spotlight)) | GA |
| 5 May | OpenAI opens a beta self-serve **Ads Manager** with CPC bidding, a Conversions API and pixel measurement ([OpenAI, 5 May](https://openai.com/index/new-ways-to-buy-chatgpt-ads)) | Beta, gradual |
| 13–14 May | GA4 adds an **AI Assistant** default channel. Sessions from recognized assistants get the medium `ai-assistant`, and Google has not published the full list ([Search Engine Journal, 14 May](https://www.searchenginejournal.com/google-analytics-adds-ai-assistant-as-default-channel-group/574974/)) | GA, automatic |
| Mid-May | Google publishes its guide to generative AI features. It says AEO and GEO are "still SEO" and that llms.txt, chunking and special markup are unnecessary ([Google guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide), [SEJ, 15 May](https://www.searchenginejournal.com/googles-new-ai-search-guide-calls-aeo-and-geo-s)) | Current docs, undated page |
| 3 Jun | Search Console adds **Generative AI** performance reports, impressions only. They reached all sites on 31 August ([Google, 3 Jun](https://developers.google.com/search/blog/2026/06/gen-ai-performance-reports)) | GA |
| 16 Jun | Bing adds Intents, Topics, Citation Share and Compare to AI Performance ([Bing, 16 Jun](https://blogs.bing.com/webmaster/June-2026/New-AI-Visibility-Insights-in-Bing-Webmaster-Tools-Intents-Topics-Citation-Share-Compare)) | Preview |
| 31 Aug | OpenAI reports ChatGPT Ads at a $1 billion run rate with "tens of thousands of advertisers," available in over 40 countries ([OpenAI, 31 Aug](https://openai.com/index/expanding-access-to-ai-with-chatgpt-ads/)) | Vendor claim |
| 16 Sep | HubSpot's Fall Spotlight ships a rebuilt Breeze Assistant and Marketing Studio, and calls HubSpot "the first CRM to integrate with ChatGPT Ads" for sending ad clicks to HubSpot landing pages ([HubSpot Fall Spotlight](https://www.hubspot.com/company-news/fall-26-spotlight)) | Announced |
| ~8–15 Oct | ChatGPT links lose their `utm_source` tag and sometimes the referrer. Adobe's Cedric Huesler called it a bug on 15 October ([Search Engine Roundtable](https://seroundtable.com/utm-parameters-missing-chatgpt-42299.html), [ALM Corp](https://almcorp.com/news/chatgpt-drops-utm-tracking-ai-referral-traffic-harder-to-measure/)) | Reported. No OpenAI statement found |
| 10–24 Nov | Google November core update ([Marie Haynes in SEJ, 9 Dec](https://www.searchenginejournal.com/november-core-update-hit-scaled-and-commodity-content-patterns-from-30-sites/600622/)) | Completed |
| 1 Dec | Search Console adds AI clicks and CTR, AI query groups with impression-share bands, and platform properties for YouTube, Instagram, TikTok and X ([Google, 1 Dec](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)) | Rolling out |
| 9 Dec | The Search Analytics API gains `scope: generativeAi`, with data back to 18 May 2026 ([Google, 9 Dec](https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms)) | GA |

## Finding the questions buyers ask

### Search data is the observed signal

Search Console and Bing Webmaster Tools hold first-party records of what people asked before reaching a site. The 1 December update adds a "Generative AI features" card to Insights. It shows top, rising and falling **query groups**, with impression share in five 20-point bands for groups above 100 impressions. Google withholds individual AI queries for privacy reasons, and the card is rolling out to a subset of properties ([Google, 1 Dec](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)). AI Overviews and AI Mode are reported together. **Documented.**

Bing reports a sample of the **grounding queries** Copilot ran when it cited a page. Since June, those queries are classified by intent and grouped into topics ([Bing, 16 Jun](https://blogs.bing.com/webmaster/June-2026/New-AI-Visibility-Insights-in-Bing-Webmaster-Tools-Intents-Topics-Citation-Share-Compare)). For a small site, this is the closest free view of the questions an assistant used to find it. **Documented.**

### Prompt research is mostly modeled

No assistant vendor publishes prompt volumes. Tools fill the gap with models.

- SparkToro added "AI prompt topics" per audience on 11 March. Its announcement says the topics do not come from its clickstream panel. They were generated by feeding search keywords and audience data into a model, which returned "likely topics, scored by affinity." Rand Fishkin writes that he is not "100% certain" they are right ([SparkToro, 11 Mar](https://sparktoro.com/blog/new-in-sparktoro-uncover-the-ai-prompt-topics-your-audience-is-using-in-chatgpt-google-ai-mode-claude-and-more/)). **Documented, modeled data.**
- AnswerThePublic offers an "AI Models Report" for prompts on ChatGPT and Gemini ([help](https://answerthepublic.zendesk.com/hc/en-us/articles/46695217018651)). Its data source and launch date were not found. **Unknown.**
- The best observed prompt sample this study found is SparkToro's analysis of 118,163 ChatGPT prompts from 12,321 US panelists, January to October 2026. Only 6.9% of conversations involved researching a purchase, and 12.1% of replies named a brand. The panel skews toward light mobile users, and the post's own figures disagree in places ([PPC Land, 19 Nov](https://ppc.land/only-6-9-of-americans-chatgpt-chats-show-intent-to-buy-sparktoro-finds/)). **Vendor research.**

### Community listening moved to official tools

GummySearch, a popular Reddit research tool for founders, closed on 30 November 2025 ([GummySearch](https://gummysearch.com/gummysearch-alternatives/)). Reddit Pro's free **Trends** tab now covers part of that job. A business can follow keywords, see conversation volume by community and read an AI summary of context and sentiment, with a weekly email ([PPC Land](https://ppc.land/reddit-pro-launches-keyword-tracking-tool-to-enhance-business-insights/), [Search Engine Land](https://searchengineland.com/reddit-business-analytics-tools-ama-ads-450270)). One report says keywords chosen at setup could not be changed. That account dates from launch and may be stale. **Documented, with a possibly stale limit.** Third-party replacements were found only through vendor and affiliate lists. They are left out here.

### Visibility trackers need repeated sampling

AI visibility tools run a fixed list of prompts against assistants and count brand mentions. Independent and vendor research agree that single runs are noise.

- A University of St. Gallen preprint tracked four Swiss campaign verticals across ChatGPT, Gemini, Google AI Mode and Perplexity daily from 24 January to 20 March 2026. "Roughly 65% of all sources change from one day to the next," and repeated runs within a day overlapped only about as much as runs a day apart. The lead author is affiliated with Aurora Intelligence, which supplied part of the data ([arXiv 2604.07585](https://arxiv.org/abs/2604.07585)). **Preprint, partly vendor-affiliated.**
- Peec AI's own paper is titled "Prompt Tracking Works, But Not as a One-Prompt Measurement System" ([SSRN](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6914539)). SSRN refused automated access, so its findings are not repeated here.
- HubSpot AEO's standalone plan tracks 25 prompts and 2,500 answers a month across ChatGPT, Gemini and Perplexity. Another 10 prompts cost $20 a month. TechRadar's hands-on review (30 October) found that suggested prompts "can repeat similar questions" and that generating content from the results needs Marketing Hub Professional or Enterprise plus credits ([TechRadar](https://www.techradar.com/pro/hubspot-aeo-review)). HubSpot's knowledge base mentions a multi-engine beta that adds Claude and Google AI features ([AirOps summary](https://www.airops.com/blog/hubspot-aeo-reviews)). **Reviewed hands-on, plan-specific.** Peec AI publishes self-serve plans of 50, 150 and 350 prompts with three models each. The 150-prompt Pro plan costs $245 a month ([pricing](https://peec.ai/pricing)). Rework's comparison lists Profound as trial or Enterprise only, with no published self-serve price ([Rework](https://resources.rework.com/tools/aeo-ai-visibility/profound-vs-peec-ai)). Profound's own pricing page was not checked. **Documented for Peec, secondary for Profound.**

**Inference.** A small team gets more from its own Search Console query groups and Bing grounding queries than from a 25-prompt tracker. A tracker becomes useful once it runs each prompt many times and keeps the cited sources, so the team can see which third-party pages the assistant relies on.

**Handoff.** A question becomes a brief. That is where the evidence usually breaks. Query groups, Reddit threads and tracker prompts live in three tools with no shared identifier. HubSpot is the exception on its higher plans, where AEO results can feed content generation. Elsewhere, none of the tools reviewed writes a question into a content brief, a CMS draft or a CRM field, and the team copies it by hand.

## Search and AI discovery

### Clicks fell, and AI sends few of them back

- **Zero-click searches.** Similarweb's US panel for January to April 2026 shows 68.01% of Google searches ending without a click, up from 60.45% in 2024. Only 0.34% of searches went on to AI Mode, so AI Mode does not yet explain the rise ([SparkToro, 9 Jun](https://sparktoro.com/blog/in-2026-less-than-one-third-of-google-searches-still-send-a-click/)). The panel covers browser searches only. **Vendor research using a third-party panel.**
- **Controlled experiment.** Agarwal and Sen randomized 1,065 US desktop Chrome users between 7 January and 10 February 2026. When an AI Overview was shown, outbound organic clicks fell by 39.8% and zero-click searches rose by 34.5%. Sending users to AI Mode cut external clicks per search from 0.53 to 0.36. The authors call the AI Mode arm exploratory because more participants dropped out ([PPC Land summary](https://ppc.land/researchers-find-google-ai-overviews-cut-publisher-clicks-39-8/), [SSRN 6513059](https://papers.ssrn.com/sol3/papers.cfm?abstract_id=6513059)). **Independent academic, not peer-reviewed. Read through a summary.**
- **Site-level outcome.** Usermaven's customer base shows the typical site lost 28% of organic search visits from fall 2024 to fall 2026, across 554 sites. Sites that lost search visits gained about **two identifiable AI-assistant visits per 100 search visits lost**. Even so, 45% of those sites grew total traffic. Usermaven sells attribution software and samples its own customers. It also counts AI visits only when a source is passed, and the window includes the October ChatGPT tagging bug ([SEJ, 11 Dec](https://searchenginejournal.com/45-of-sites-that-lost-search-visits-still-grew-total-traffic/601101)). **Vendor research.**
- **AI influence without a click.** A Similarweb study, discussed by SparkToro on 29 June, found that consumer brands recommended in AI answers saw more direct visits and branded searches within about seven days than brands not mentioned. American Express visits were 7.2% more likely and Capital One 14.2%. The sample covers large finance, travel and beauty brands, and Fishkin warns it may not transfer to niche companies ([SparkToro, 29 Jun](https://sparktoro.com/blog/new-research-from-similarweb-how-ai-brand-mentions-influence-direct-visits-traditional-search-queries/)). **Vendor research.**

The Search Console click data added on 1 December lets each site test this for itself by isolating AI clicks within its totals ([Google, 1 Dec](https://developers.google.com/search/blog/2026/12/search-generative-ai-insights)). In the United Kingdom only, Google now appends `googsrc=ai-uk` to links clicked in AI Overviews, AI Mode and Discover's AI features, which makes those visits identifiable in any analytics tool ([Search Engine Roundtable, quoting Google](https://seroundtable.com/google-search-console-generative-ai-data-42650.html)). **Documented, UK only.**

### What Google and the evidence say to do

Google's guide is explicit. Sites do not need llms.txt, AI text files, special markup, Markdown or content chunking to appear in AI features. Google asks for "non-commodity" people-first content, crawlable and indexable pages, and accurate key facts, and it names the scaled content abuse policy ([Google guide](https://developers.google.com/search/docs/fundamentals/ai-optimization-guide)). **Documented.**

Crawl logs point the same way. Ahrefs checked 137,210 domains in May 2026. About 28% published an llms.txt file, which Ahrefs calls an upper bound. Of those files, 97% received no requests that month. AI bots made 19.5% of the requests that did arrive, and coding agents such as Claude-Code made up much of that share ([Ahrefs, 15 Jun](https://ahrefs.com/blog/llmstxt-study/)). **Vendor research with log data.** The file serves agents reading documentation. No evidence found shows it helps discovery.

The November core update ran from 10 to 24 November. Marie Haynes reviewed more than 30 client sites. Losses clustered on commodity posts that fail a "logo-swap" test, on answers buried under preambles, and on templated pages at scale. Gains went to practitioner-written pages, tools and calculators, and improved service pages ([SEJ, 9 Dec](https://www.searchenginejournal.com/november-core-update-hit-scaled-and-commodity-content-patterns-from-30-sites/600622/)). **Consultant-reported, sites unnamed.** Claims elsewhere that "unedited AI sites lost 40–90%" could not be traced to data and are left out.

**Inference.** For a small team, AI-assisted drafting fits Google's guidance when a person adds first-hand material and checks the facts. A pipeline that turns every keyword variant into a page matches the pattern Google penalizes.

### Paid placement inside assistants

ChatGPT Ads gives a new paid route into the place where questions are asked. Self-serve launched on 5 May with CPC and CPM bidding, a Conversions API and pixel measurement. Insights are aggregated only ([OpenAI, 5 May](https://openai.com/index/new-ways-to-buy-chatgpt-ads)). Reported entry minimums differ by source and are not stated by OpenAI (**Unknown**). HubSpot's integration sends ChatGPT Ads traffic to HubSpot landing pages for lead capture ([HubSpot Fall Spotlight](https://www.hubspot.com/company-news/fall-26-spotlight)). This chapter found no operator account of cost per lead from ChatGPT Ads for a small B2B company. **Unknown.**

## Creating and distributing social content

LinkedIn is the main organic social channel for B2B founders. The evidence on reach is contested.

- Richard van der Blom's 2026 research on 1.3 million posts found that one external link in the post body cut median reach by 18.8%. A LinkedIn consultant reports that LinkedIn now also suppresses links placed in comments, the usual workaround ([Melanie Goodman](https://melaniegoodmanlinkedinconsultant.substack.com/p/linkedin-algorithm-2026-reach-topic-authority)). Forbes covered the same dataset on 26 November but refused automated access ([Forbes](https://www.forbes.com/sites/jodiecook/2026/11/26/7-linkedin-algorithm-secrets-uncovered-by-studying-13-million-posts/)). **Independent researcher, read secondhand.**
- Other vendor studies give penalties from about 25% to 60%, and one large Q1 sample found link posts doing better. These counterexamples appeared only in search summaries and were not checked. LinkedIn has said in the past that it does not intentionally limit posts with links. No 2026 LinkedIn statement on reach was found. **Contested.**
- Newsletter Ads on LinkedIn cannot use the Lead Generation objective. Only Article Ads can ([LinkedIn, articles and newsletters](https://business.linkedin.com/marketing-solutions/native-advertising/articles-and-newsletters)). **Documented.**

Scheduling has become agent-addressable. Buffer's remote MCP server (`https://mcp.buffer.com/mcp`, OAuth) can create, schedule, edit and delete posts across LinkedIn, X, Instagram, TikTok and YouTube. It also reads aggregated and per-post metrics that refresh once a day, limited to 31 days of metrics on the Free plan. One connection covers the whole account ([Buffer MCP docs](https://developers.buffer.com/guides/integrations/mcp.html)). **Documented, plan-specific.** Buffer's role changes and Typefully's sale to Stan are covered in the [publishing survey](../../001-market-landscape/blocks/publishing.md).

**Handoff.** A social post ends the trail unless its link carries a tag. Buffer metrics show engagement on the platform. They say nothing about who later filled in a form. LinkedIn link penalties push operators to put links in comments or leave them out. The result is fewer tagged clicks, so more of the effect lands in "direct" or in "how did you hear about us" answers. **Inference.**

## Newsletter

Both creator-led newsletter platforms spent the second half of 2026 shipping MCP servers. Only beehiiv shipped a CRM bridge, and it sits behind a waitlist.

- **beehiiv.** MCP write access shipped on 16 June. It can "create and edit posts," "build multi-step automations" and launch products, polls and surveys. Write access requires a paid plan ([beehiiv, 16 Jun](https://product.beehiiv.com/p/write-access-is-here)). On 29 September the MCP became an official connector in Claude and ChatGPT, alongside a Paid Recommendations marketplace ([beehiiv, 29 Sep](https://product.beehiiv.com/p/paid-recs-beehiiv-ai-and-more)). On 15 October beehiiv announced a native HubSpot integration that "syncs your CRM contacts straight into beehiiv," plus a Meta Conversions API integration. Both are in beta with a waitlist, on Pro and Enterprise ([beehiiv, 15 Oct](https://product.beehiiv.com/p/connect-your-whole-stack)). **Documented, plan-specific, beta.** The post describes sync from HubSpot into beehiiv. Sync of newsletter engagement back to HubSpot is **Unknown**.
- **beehiiv and AI discovery.** "AI Discovery" (20 August) added structured data on posts, a dynamic llms.txt, author markup and an AI Crawl Control built with Cloudflare to block AI bots. Custom structured data and crawl blocking require Max or Enterprise ([beehiiv, 20 Aug](https://product.beehiiv.com/p/ai-discovery)). **Documented.** Given Google's guidance and the Ahrefs log data above, the llms.txt part is unlikely to change discovery (inference).
- **Kit.** Kit's MCP (`https://app.kit.com/mcp`, 65+ tools, 120 requests a minute) reads subscribers, tags, segments, sequences, broadcasts, forms and stats. It can create and tag subscribers, draft broadcasts and build landing pages. Sends, deletes, unsubscribes and webhook firing return a deep link, and the write runs only after the user clicks **Confirm** inside Kit. Tools run on Creator and Pro only. Free accounts can connect but see an upgrade prompt ([Kit help, 1 Oct](https://help.kit.com/en/articles/14827557-how-to-connect-the-kit-mcp-to-your-ai-tools)). Kit's undated Fall 2026 release adds visual automations built through the MCP, Webhooks 2.0 to "sync what happens in Kit" with other tools, and paid-only Subscriber Signals ([Kit Fall 2026 release](https://kit.com/2026-fall-release)). **Documented, plan-specific.**

Kit's confirm-in-app step is the clearest pattern this study found for agent writes that reach real inboxes. The agent drafts and the person releases. **Documented.**

**Deliverability gates the whole channel.** Gmail and Yahoo have enforced bulk-sender rules since February 2024. Microsoft's consumer Outlook domains followed in 2025 for senders above 5,000 messages a day. The rules require SPF, DKIM, DMARC alignment, one-click unsubscribe and low spam rates. Trade sources report that Gmail moved from filtering to permanent rejection of non-compliant traffic in November 2025 ([Google sender guidelines](https://support.google.com/a/answer/81126), [MarTech](https://martech.org/new-rules-for-bulk-email-senders-from-google-yahoo-what-you-need-to-know/), [Proofpoint](https://www.proofpoint.com/us/blog/email-and-cloud-threats/clock-ticking-stricter-email-authentication-enforcements-google-start)). **Documented by providers, enforcement detail secondary.** A founder sending a newsletter from a hosted platform inherits most of this. A founder sending nurture email from a CRM on a custom domain has to set it up.

**Handoff.** The newsletter platform knows who opened and clicked. The CRM knows who booked a call. With no sync in either direction, the subscriber's history stays in the newsletter tool. Webhooks 2.0 in Kit and the HubSpot beta in beehiiv are the two documented ways to close part of that gap.

## Forms and capture

The form is the first point where an anonymous visitor becomes a record. Most small-team stacks join three tools here: a form builder, an enrichment step and a CRM.

### Form builders now expose agents

- **Tally.** Tally's MCP server is "currently in beta and subject to change." It accepts OAuth or an API key. An assistant can create forms as drafts, edit and list them, fetch filtered submissions and connect webhooks. It can delete forms and submissions after listing what it will remove and asking for approval. Deleted items stay in Trash for up to 90 days. Tally says the server is free on all plans ([developer docs](https://developers.tally.so/api-reference/mcp), [help](https://tally.so/help/mcp)). **Documented.** One of Tally's own comparison pages says the server cannot delete forms, which contradicts the developer docs ([Tally comparison](https://tally.so/help/best-mcp-form-builders)).
- **Typeform.** Typeform's MCP endpoint (`https://api.typeform.com/mcp`, OAuth 2.0) covers forms, pages, themes, automations, contacts and response analytics. Responses are read-only through MCP and cannot be deleted. Tool access depends on the account's plan, and the page does not list which plans ([Typeform MCP](https://www.typeform.com/developers/mcp/)). **Documented, plan-specific.**

### Enrichment and routing sit between form and CRM

Clay documents the common pattern. A form posts to a Clay table through a native integration or a webhook. Clay enriches the company and person, scores the lead, then routes it. Clay tables cap at 50,000 rows on all plans, so high-volume forms need table rotation ([Clay guide](https://www.clay.com/guides/how-to-automate-inbound-lead-qualification)). **Documented.**

A Make community template adds two operator rules. First, create the CRM contact *before* enrichment runs, so retries and late data do not create duplicates. Second, send leads with no enrichment data to a triage owner instead of marking them unqualified ([Make community](https://community.make.com/t/scenario-template-for-enriching-inbound-leads-with-clay-before-routing-to-hubspot/116825)). **Operator-reported.**

Attio has no native form in its changelog. Inbound reaches it through partners such as Default, an integration announced in 2025, or through Zapier templates for Webflow, Unbounce and Fillout ([Attio changelog](https://attio.com/changelog/2025/new-default-integration), [Zapier template](https://zapier.com/templates/details/b628ab1ab4f8fd70da41b718e9d290bda0c468ae9c63925b2f890aafacb947fb)). **Documented.**

### Identifying visitors who never fill in a form

Person-level visitor identification tools such as RB2B promise names for anonymous visitors. Coverage claims range from 15–45% (ZoomInfo, a competitor) to 70–80% when combined with Demandbase (RB2B, as reported by Opensend) ([ZoomInfo](https://pipeline.zoominfo.com/sales/rb2b-review), [Opensend](https://www.opensend.com/post/rb2b-review)). No independent benchmark loaded. MadKudu's benchmark now redirects to an unrelated blog index. Reviews describe accuracy as strongest for US visitors. **Unknown accuracy, competitor-sourced claims.** No privacy assessment was found. **Inference.** Small teams selling into the EU should treat this category as a legal question before a tooling question.

### Speed to a meeting

Chili Piper's mid-market benchmark covers 2,931,118 form submissions from July 2025 to June 2026 at companies with 100 to 2,500 employees. 36 of every 100 submissions booked a meeting, and 62% of qualified ones did. The typical company booked 42 meetings per 100 forms, against 26 in the bottom quartile and 58 in the top. When buyers saw the combined availability of every eligible rep, 76% booked. When they saw one rep's calendar, 18% did ([Chili Piper benchmark](https://www.chilipiper.com/reports/mid-market-conversion-benchmark), [speed-to-lead post, updated 3 Dec](https://chilipiper.com/blog/speed-to-lead)). **Vendor research, observational.** RevenueHero reports similar medians from "over one million inbound form fills" with no period or method stated ([RevenueHero, 23 Mar](https://www.revenuehero.io/blog/what-is-speed-to-lead-in-2026-benchmarks-data-and-real-expectations)).

**Inference.** A founder is the only rep, so the routing gain mostly does not apply. The transferable part is offering a booking slot on the confirmation screen instead of a "we'll be in touch" email.

## Nurture into a known pipeline

HubSpot is the most complete single-vendor path from capture to nurture that this study found. The Fall Spotlight on 16 September added Marketing Studio, which "takes you from insight to action" and personalizes nurture for "every contact in the sequence." It also brings Microsoft Advertising and ChatGPT Ads into HubSpot ([HubSpot Fall Spotlight](https://www.hubspot.com/company-news/fall-26-spotlight)). Partner write-ups describe the Breeze brand being retired in favor of Agent Hub and Agent Builder, but HubSpot's page does not state a rename ([IntegrateIQ](https://integrateiq.com/blogs/whats-new-hubspot-unbound-2026/)). **Announced. Hands-on behavior unverified.**

Lighter stacks do not have a shared nurture step. The form tool, the newsletter platform and the CRM each hold part of the record. **Inference.** A lead who subscribed to the newsletter in March and booked a demo in November looks new in the CRM unless someone matches the email address by hand or through an integration.

## Measuring what produced the lead

### Analytics undercounts assistants

GA4's AI Assistant channel classifies by source and medium together. One analyst shows `chatgpt.com` landing in three channels: AI Assistant when tagged, Referral when untagged, and Unassigned when an in-app browser strips the medium. Perplexity is missing from the list. Google AI Overviews and AI Mode count as `google / organic`. The fix is a custom channel group matched on the source alone ([Itamar Blauer in SEJ, 15 Jul](https://www.searchenginejournal.com/ga4s-ai-assistant-channel-undercounts-your-ai-traffic-how-to-build-one-that-doesnt/580133/)). **Practitioner analysis.** During the October bug, one analysis found that about two thirds of pages losing ChatGPT referrals gained direct traffic, so the clicks most likely still arrived under another label ([ALM Corp](https://almcorp.com/news/chatgpt-drops-utm-tracking-ai-referral-traffic-harder-to-measure/)). **Secondary.**

Search Console's AI data now flows through the API (`scope: generativeAi`, from 18 May 2026). It covers clicks, impressions and CTR, with no position or query breakdown ([Google, 9 Dec](https://developers.google.com/search/blog/2026/12/search-console-api-ai-platforms)). Bing reports citations and citation share, and its own page says this is not a ranking or traffic share ([Bing, 16 Jun](https://blogs.bing.com/webmaster/June-2026/New-AI-Visibility-Insights-in-Bing-Webmaster-Tools-Intents-Topics-Citation-Share-Compare)). Neither connects to a lead.

### A solo founder's public measurement plan

One public repository shows the problem at the smallest scale. In November 2026, the maintainer of a beta fitness app that people connect to through AI assistants wrote down an organic-only discovery plan. The plan relies on a Claude connector directory listing, mentions on Reddit and YouTube, and ordinary search pages ([issue 685](https://github.com/stephaniewilkinson/tectonic/issues/685)). The first step was "See clearly first." Test runs made up about 99% of pageviews. Real visits numbered about 58, and none came from an AI assistant.

[Issue 691](https://github.com/stephaniewilkinson/tectonic/issues/691) explains why the privacy-first analytics tool could not answer "where did this signup come from." It is cookieless, so it cannot link a Monday visit to a Thursday account. AI referrers also arrive without a source. The fix, merged the same day in [PR 696](https://github.com/stephaniewilkinson/tectonic/pull/696), stores a first touch in the session: referrer host, `utm_source` or `ref`, and landing path. It writes these to the account row at signup and reports weekly signups by source bucket. Every link the owner posts carries `?ref=<place>`, which the issue calls "the most reliable signal of the lot." A follow-up issue moved actions that happen only on an assistant's consent screen out of web analytics and into database counts, because "No Tectonic page ever confirms a connection" ([issue 687](https://github.com/stephaniewilkinson/tectonic/issues/687)). **Demonstrated, one operator.**

### Asking the buyer

Self-reported attribution asks "How did you hear about us?" on the form or the call. Outfunnel, a small B2B SaaS company, added an optional single-select question to its signup flow. On average 52% of users answered it. Comparing the answers with tracked sources took manual reclassification. About two thirds of organic-search signups had searched the brand name, and "word of mouth" had to be mapped to "direct." App marketplaces looked about the same in both data sets. Advertising looked twice as large in the self-reported answers, which the company read as ad-driven visitors signing up later through untracked paths ([Outfunnel](https://outfunnel.com/tracking-b2b-lead-sources/)). **Operator-reported, 2023 data.** Practitioner guides also separate the discovery question ("how did you first hear about us") from the trigger question ("what made you reach out today"). This chapter could not load the CXL guide often cited for it. HockeyStack's analysis of 8,500 answers from 36 SaaS companies is widely cited, but its report URL now loads the homepage, so its findings were not checked. **Underlying data unverified.**

## Stacks operators actually run

| Stack | Where the question lives | Where the lead lands | Weakest handoff |
| --- | --- | --- | --- |
| Solo app with privacy analytics (the public repository above) | Reddit, Hacker News, assistant directories | Own database, `?ref=` and first touch on the account | Assistant-only actions leave no web trace, so they are counted in the database |
| HubSpot all-in-one with the AEO add-on | AEO prompts (25 by default), Search Console | HubSpot contact, Marketing Studio nurture | Prompt choice is guesswork. HubSpot lists a native CRM connection for AEO, but what it records on a contact is unknown |
| Webflow or Framer site, Tally or Typeform, Clay, HubSpot or Attio | Search Console, Reddit Pro Trends | CRM record after enrichment | Each form tool needs its own webhook or relay. Duplicates appear if the contact is created after enrichment |
| Newsletter-led on Kit or beehiiv | Platform analytics, reader replies | Newsletter platform, then CRM by webhook, the beehiiv HubSpot beta or by hand | Engagement history does not reach the CRM record unless a webhook is built (inference) |

## Failures and exception paths

- **Tags disappear.** Native assistant apps and in-app browsers drop referrers. ChatGPT lost its tag for about a week in October. Owned links with `?ref=` survive both.
- **Analytics counts the team.** Test runs and internal visits can swamp a young site, as the 99% figure above shows. Filtering them comes before any channel decision.
- **Trackers disagree with themselves.** Day-to-day source turnover of about 65% means a one-off "we're not mentioned" result proves little. Trackers also collect answers differently. HubSpot's comparison says its AEO calls engines daily over APIs, while Peec scrapes the consumer interface ([HubSpot blog](https://blog.hubspot.com/marketing/hubspot-vs-peec-ai)). The two methods can return different answers for the same prompt (inference).
- **Scaled content backfires.** Templated pages for every query variant match Google's scaled content abuse policy and the November losses.
- **Enrichment returns nothing.** Personal emails and very small companies often come back empty (inference). The Make template routes them to a triage owner, which keeps real buyers out of the "unqualified" bucket.
- **Unsubscribe and authentication.** Mail providers reject non-compliant bulk mail outright (see the newsletter section).

## What account access would settle

- **Search Console with real properties.** Whether query groups appear on low-traffic sites, how AI clicks compare with total clicks on B2B pages, and whether the API data matches the interface.
- **Bing Webmaster Tools.** How large the grounding-query sample is for a small site, and whether citation spikes match form fills.
- **HubSpot Marketing Hub with AEO.** Whether AEO results can sit on a contact or deal, how Marketing Studio nurture handles a subscriber from an outside newsletter, and what the ChatGPT Ads integration records on the contact.
- **ChatGPT Ads Manager.** Real minimums outside the US, the CPC a small B2B advertiser pays, and what the Conversions API passes back.
- **Tally, Typeform and Buffer via MCP.** Whether an agent can go from a question to a form draft, a scheduled post and a tagged link with approvals at each write.
- **Kit and beehiiv.** Whether subscriber source and later clicks reach a CRM through Kit Webhooks 2.0 or the beehiiv HubSpot beta, and whether that beta syncs anything back into HubSpot.
- **A visitor identification trial on owned traffic.** Match rate and accuracy against known visitors, and what the vendor documents about consent in the EU.
- **Blocked sources.** Indie Hackers founder posts, Forbes' LinkedIn study and the Peec AI paper on SSRN refused automated access. Reading them would add operator detail and check the figures quoted secondhand.
