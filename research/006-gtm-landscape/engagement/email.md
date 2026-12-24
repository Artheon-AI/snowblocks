# Cold email engagement: campaigns, senders, replies and suppression

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter traces how outbound email teams run campaigns in late 2026, from buying sending mailboxes to handling replies and keeping opted-out people out of the next import. It compares Instantly, Smartlead, PlusVibe and lemlist, with EmailBison as the agency alternative that came up most in operator material. It also covers the mailbox-provider rules and blocklists that shape all of them.

Evidence labels used below:

- **Documented**: stated in the vendor's or provider's own current docs, changelog, pricing page or API specification, checked on 16 December 2026.
- **Demonstrated**: shown in a public walkthrough or screenshot-level description by someone other than the vendor.
- **Operator-reported**: a first-person account from a sender or agency, usually unverifiable.
- **Inference**: my reading across sources.
- **Plan-specific**: true only on the named tier.

Reddit and G2 refused automated access during this research, and X is covered in a separate chapter, so community discussion here comes from YouTube, practitioner blogs, vendor-hosted incident reports and deliverability experts' blogs.

## Two shocks in the last quarter

Two events between September and December 2026 changed the ground under every product in this chapter. Neither came from a sequencer vendor.

### Validity's Heatwave blocklist targets warm-up networks (3 September)

Validity [announced Heatwave on 3 September 2026](https://www.prnewswire.com/news-releases/validity-launches-heatwave-blocklist-to-combat-unethical-cold-email-practices-and-synthetic-domain-warming-302868287.html), a public domain blocklist for "synthetic reputation warming". The release describes warming services that connect to a customer's tenant, register lookalike domains and exchange fake messages, opens, clicks and replies between controlled accounts. Validity said more than one million domains were listed at launch and named Comcast, Proofpoint, Spamhaus and SURBL as users or evaluators. [emailexpert](https://emailexpert.com/validity-opens-heatwave-a-public-blocklist-for-synthetic-domain-warming/) recorded 1,052,595 listed domains on 10 September and explains the stages. A warming observation stays on record, and a later "active outreach" flag is added when a warmed domain starts sending campaigns. Anyone can query a domain at lookup.validity.tools.

Independent checks are thin but exist. A deliverability consultancy [scanned 1,055 domains from its own CRM on 11 September](https://www.sh.consulting/blog/validity-heatwave-blocklist-what-we-found-scanning-1055-domains) and found 11 listed (1.0%) and 127 candidates. Six of the 11 were warming only and five were warming followed by cold outreach. Laura Atkins of Word to the Wise wrote on [17 September](https://www.wordtothewise.com/2026/09/gambling-with-cold-email/) that SURBL is also listing cold-outreach domains and appears to be escalating listings to corporate domains. She quoted a SURBL delisting denial that cites lookalike domains and "warming services to fake domain reputation", and she reported "dozens of inquiries a week" from companies struggling to deliver cold email. Warm-up vendor Warmy said it is [monitoring and researching the impact](https://www.warmy.io/blog/product-updates/validitys-heatwave-blocklist-what-we-know-email-deliverability/), and I found no public statement from Instantly, Smartlead, lemlist or PlusVibe.

Every sequencer in this comparison bundles automated warm-up as a core feature. That puts the warm-up pool, the product's default answer to sender reputation, inside the behaviour Heatwave lists (inference). Measured impact on placement is still unknown in public sources.

### Google suspends Workspace mailboxes used for cold email (4–5 December)

On 4–5 December 2026 large numbers of Google Workspace mailboxes connected to cold-email tools were suspended. The most detailed account is a [report from Outreach2day](https://outreach2day.com/reports/cold-email-ban-tracker/google-workspace-2026-12), an SMTP mailbox seller with a stake in the outcome, updated 11 December. From more than 100,000 Google mailboxes in its clients' sending tools, it reports:

- About 76,000 were active on 4 December, and fewer than one in five still worked on 6 December.
- More than four in five `.co` connections went down against none of several hundred `.com` connections. A large mailbox provider separately reported more than 96% of its bans on `.co`.
- Paid licences from two authorized resellers fell at the same rate as resold education and nonprofit seats, which earlier waves in August, October and November 2025 had targeted.
- Nearly two in three mailboxes that sent no cold email in the prior two weeks were still suspended.
- More than 200,000 SMTP mailboxes and more than 500,000 Microsoft 365 mailboxes in the same tools stayed active.

Google said nothing publicly. The [Workspace Acceptable Use Policy](https://workspace.google.com/terms/use_policy/) bans using the service to "generate, distribute, publish or facilitate unsolicited mass email" and allows suspension or termination. Google's [restore documentation](https://knowledge.workspace.google.com/admin/users/restore-a-suspended-user) separates accounts an admin can restore ("Automatically suspended from Gmail for potential spam abuse") from accounts suspended for abuse or a terms breach, which cannot be restored. Operator videos from 8 December corroborate the scale, including an agency owner's [account of paid inboxes going down](https://www.youtube.com/watch?v=b-F0EpL3d1Q) and creator coverage titled "[UPDATE: Google Just KILLED Cold Email](https://www.youtube.com/watch?v=bpwAqJNHkjw)" and "[Google Just Banned Thousands of Cold Email Inboxes](https://www.youtube.com/watch?v=j10c2Shay8s)". [Mission Inbox](https://www.missioninbox.com/blog/google-workspace-suspensions-cold-email), another infrastructure seller, published its own account on 10 December. Outreach2day's explanation that Google acts on shared footprints (reseller, warm-up pool, OAuth app) is labelled as a guess in its own report.

The handoff advice in that report is concrete. Check the suspension reason in the Admin console, restore what can be restored, ask the reseller to appeal the rest, and move open conversations and leads to working mailboxes. Deleting and reconnecting a suspended mailbox in the sequencer changes nothing.

### Vendors answer with automated mailbox replacement

The sequencer vendors' product response in the same quarter automates the replacement of burned infrastructure:

| Date | Vendor | Change (documented) |
|---|---|---|
| 15 Sep 2026 | Smartlead | [Auto-Replace](https://updates.smartlead.ai/changelog/automatically-detect-and-replace-burning-or-expiring-mailboxes) detects mailboxes that are burning out or near one-year expiry, orders a replacement, warms it and swaps it into the same campaigns. |
| 27 Oct 2026 | lemlist | [Self-recovery](https://www.lemlist.com/changelog/2026-10-27-self-recovery-for-mailbox-and-domain-issues) recommends cooldown, rotation to a warmed spare, or purchase of a new mailbox or domain. Each action needs one-click approval. |
| 10 Nov 2026 | Smartlead | [Deleted SmartSenders mailboxes are removed after one hour](https://updates.smartlead.ai/changelog/faster-mailbox-deletion-and-easier-mailbox-management) instead of at the end of the billing cycle, so a new mailbox can be added to a domain at its five-mailbox limit sooner. |
| 15 Dec 2026 | Instantly | [Deliverability Agent 2.0](https://feedback.instantly.ai/changelog/protect-your-sending-reputation-automatically-zap) makes a daily keep-or-intervene decision per sending domain, can pause at-risk mailboxes automatically, adds a "Why Spam" test, forecasts three weeks of mailbox loss and can buy regular or pre-warmed replacements within a monthly budget. |

Instantly's 2.0 release landed ten days after the Google wave. The release does not mention it. The [help article](https://help.instantly.ai/en/articles/15549574-ai-deliverability-agent) gates the agent to Hyper Growth or Scale and above, and it is created automatically for workspaces made after 21 November 2026 (documented, plan-specific). No independent report on how the replacement budget behaves in practice was found.

Replacing burned mailboxes with fresh ones that join the same warm-up pool is the exact pattern Heatwave lists and that Outreach2day warns against after the Google wave (inference). The "Why Spam" test is a partial counterweight. It sends a plain text message alongside the campaign message so a team can blame copy before discarding a healthy domain.

## Mailbox provider rules that bind the workflow

These rules apply regardless of which sequencer sends the mail.

**Gmail consumer accounts.** Google's [sender guidelines](https://support.google.com/a/answer/81126) require senders of 5,000 or more messages a day to personal Gmail accounts to authenticate with SPF, DKIM and DMARC, keep user-reported spam below 0.3%, and support one-click unsubscribe with the `List-Unsubscribe-Post` header. The [FAQ](https://support.google.com/a/answer/14229414) adds that bulk status counts all mail from the same primary domain, that it never expires, and that "starting November 2025, Gmail is ramping up its enforcement" with temporary and permanent rejections. The same FAQ states the requirements do not apply to messages sent to Google Workspace accounts, which is where most B2B cold email lands.

A counterexample on thresholds: some 2026 vendor blogs claim Google cut the limit to 0.1% in July 2026. Google's FAQ, current on 16 December, still says rates above 0.1% hurt inbox delivery and rates at 0.3% or higher make a sender ineligible for mitigation. I found no Google source for a changed limit.

Al Iverson's [updated Gmail guide (23 October 2026)](https://www.spamresource.com/2026/10/isp-deliverability-guide-gmail-updated.html) reports that during the 2025 holiday season the largest driver of Gmail rejections was broken or missing PTR records, ahead of complaints and authentication. Sequencer DNS checks focus on SPF, DKIM and DMARC. PTR belongs to whoever runs the sending server, which matters for SMTP products such as AirMail and SmartServers (inference).

**Microsoft consumer accounts.** Microsoft's [support article for 550 5.7.515](https://support.microsoft.com/en-us/outlook/fix-ndr-error-550-5-7-515-in-outlook-com) applies to domains sending 5,000 or more messages to Microsoft consumer services without the required authentication. On the sending side, Microsoft [cancelled the planned Mailbox External Recipient Rate Limit](https://techcommunity.microsoft.com/blog/exchange/exchange-online-canceling-the-mailbox-external-recipient-rate-limit/4483498) for Exchange Online in January 2026. No official Microsoft action against Microsoft 365 cold-email tenants in this quarter was found. Vendor blogs make many unverified claims about Microsoft 365 limits.

**Yahoo.** Yahoo's [sender best practices](https://senders.yahooinc.com/best-practices/) require one-click unsubscribe for bulk mail, a visible unsubscribe link, unsubscribes honoured within two days and a spam rate below 0.3%.

**Google Workspace as a sender.** Google's [sending limits](https://knowledge.workspace.google.com/admin/gmail/gmail-sending-limits-in-google-workspace) cap a user at 2,000 messages a day (500 on trial accounts) and 3,000 external recipients a day over a rolling 24 hours. Cold-email operators send far below that per mailbox and spread volume across many mailboxes and domains. That spread is the footprint the December wave and Heatwave act on (inference).

The two-day unsubscribe window and one-click header matter for the products below. Each one handles unsubscribe headers as a campaign setting, so compliance depends on configuration.

## Sender setup in each product

| | Instantly | Smartlead | PlusVibe | lemlist | EmailBison |
|---|---|---|---|---|---|
| Own sending mailboxes | [AirMail](https://help.instantly.ai/en/articles/14893942-instantly-airmail-done-for-you-email-setup), launched [5 May 2026](https://feedback.instantly.ai/changelog/we-just-launched-airmail-mailboxes-built-for-outreach): $4 per mailbox a month, $15 per domain a year | SmartSenders Google or Outlook at $4.50 per mailbox a month, SMTP $3.99–5.00, per the [pricing page](https://www.smartlead.ai/pricing) | Done-for-you Google Workspace, Microsoft 365 or Azure mailboxes, Google at $4 per inbox a month ([llms.txt](https://plusvibe.ai/llms.txt)) | In-app domain and Google Workspace purchase | Isolated servers and dedicated IPs in the plan ([pricing](https://emailbison.com/pricing)) |
| Warm-up | Unlimited on all plans. AirMail is auto-enrolled in the premium pool | Unlimited on all plans, pool tier rises with plan | Private pool on every plan | lemwarm on all plans, [separate pool since 23 Sep](https://www.lemlist.com/changelog/2026-09-23-separate-warm-up-pool-for-mailboxes-without-the-lemwarm-iden) for mailboxes without the identifier, [custom warm-up templates since 27 Oct](https://www.lemlist.com/changelog/2026-10-27-custom-warmup-templates-in-lemlist-warmup) | Included |
| Isolation | SISR server and IP sharding on Light Speed | SmartServers at $39 each, [shareable across clients since 3 Dec](https://updates.smartlead.ai/changelog/flexible-server-assignment-across-clients) | Isolated server and dedicated IPs per client on Agency | Not advertised | Single-tenant per customer |
| Monitoring | Deliverability Agent (Hyper Growth+) | [Insights](https://updates.smartlead.ai/changelog/introducing-insights-one-page-for-your-deliverability-with-the-fix) since 11 Aug, SmartDelivery placement add-on | Seed placement tests, bounce auto-pause, per-domain daily cap | [Daily blacklist checks](https://www.lemlist.com/changelog/2026-11-17-automatic-daily-blacklist-monitoring) since 17 Nov, team alert history | Not checked |

Instantly's help article caps each AirMail mailbox at 20 emails a day and calls AirMail "complementary to Google Workspace or Outlook mailboxes, not a replacement" (documented). The same infrastructure mix (SMTP plus Microsoft 365) is what survived the Google wave in Outreach2day's data. That gives AirMail and Smartlead's SMTP SmartSenders a timely selling point that neither vendor had published by 16 December (inference).

## Campaign launch and stop rules

The most consequential campaign settings decide what happens to everyone else once a person replies.

- **Instantly** exposes `stop_on_reply`, `stop_on_auto_reply` and `stop_for_company` (stop the whole company domain when one lead replies) in its [API v2 specification](https://api.instantly.ai/openapi/api_v2.json). It also exposes `same_domain_sender_failover`, `daily_max_leads`, `insert_unsubscribe_header` and `disable_bounce_protect` as campaign fields (documented).
- **Smartlead** shipped [category-based company auto-pause on 5 November](https://updates.smartlead.ai/changelog/more-control-over-company-level-auto-pause). A team can exclude "Wrong Person" so colleagues at the same company keep receiving outreach. It needs AI categorization on, and existing campaigns keep pausing on any reply unless changed (documented).
- **lemlist** added an [End step on 12 November](https://www.lemlist.com/changelog/2026-11-12-end-sequence-step) that stops a lead on a condition branch and is editable through API and MCP. It also added [editing of live campaigns in beta on 30 September](https://www.lemlist.com/changelog/2026-09-30-edit-live-campaigns-beta) (documented).
- **PlusVibe** enrolls leads in subsequences by reply label or keyword, stops on reply, and offers per-recipient-domain daily caps ([llms.txt](https://plusvibe.ai/llms.txt), documented).

A stop rule depends on correct reply attribution. Smartlead's [troubleshooting article](https://helpcenter.smartlead.ai/en/articles/78-replies-not-showing-up-in-the-smartlead-master-inbox), updated 11 December, says Trial, Base and "Popular" plans poll for replies periodically, so a reply can take one to two hours to appear, while Pro and above fetch in real time. It also says replies are linked through `In-Reply-To` and `References` headers. A reply from a different address or as a new thread is not linked, and the Untracked Replies view that catches those is Pro-only and shows seven days. A follow-up step can go out in that gap (inference from documented behaviour).

## Reply classification and inbox triage

| | Instantly | Smartlead | PlusVibe | lemlist |
|---|---|---|---|---|
| Unified inbox | Unibox. Growth and Starter are [preview only](https://help.instantly.ai/en/articles/6576561-how-to-manage-the-unibox-best-practices-on-how-to-reply-to-leads), replying needs Hyper Growth or Scale. Growth can reply only through AirMail mailboxes | Master Inbox on all plans, real-time fetch from Pro | Unibox with thread assignment, scheduled replies, push notifications | Unified inbox listed on all plans |
| AI labels | Built-in Interested, Not interested, Out of Office. [Custom AI labels](https://help.instantly.ai/en/articles/9712488-ai-custom-reply-labels) on Hyper Growth and Light Speed | [AI categorization](https://helpcenter.smartlead.ai/en/articles/150-what-is-ai-categorization-and-how-does-it-work-with-smartlead) not on Base. Five categories on Pro, ten on custom plans with an own OpenAI key. [Model choice since 16 Oct](https://updates.smartlead.ai/changelog/pick-the-openai-model-that-fits-your-needs) | Sentiment, intent and urgency tags. Custom labels via API | Not checked in depth |
| AI reply drafting | [AI Reply Agent](https://help.instantly.ai/en/articles/11774076-ai-reply-agent), 5 credits per generated reply whether sent or not. Human approval mode on any plan, autopilot on Hyper Growth or Scale. Handles OOO return dates and no-show recovery, books through Calendly | SmartAgents and SmartAssistant | AI Reply Agent on Business and above, saves a draft when confidence is low, stops on clear rejections | lemAgent for setup, not reply sending |
| Event output | [Webhooks](https://help.instantly.ai/en/articles/6261906-how-to-use-webhooks) on Hyper Growth or Scale, with `lead_interested`, `lead_meeting_booked` and custom-label events | Webhooks with HMAC signing, [automatic retry for about 28 hours](https://helpcenter.smartlead.ai/en/articles/402-how-to-retry-or-resend-failed-smartlead-webhooks), delivery logs and a retrigger endpoint | "Lead marked as label" webhook | CRM sync with logs readable via API and MCP |

Classification accuracy is where vendor claims and operator reports diverge most. Smartlead's help article, updated 8 December, still claims "an impressive 99.9% accuracy rate" and still names "Pro Plan and Custom Plan", which no longer match the current plan names Base, Pro, Unlimited Smart and Unlimited Prime. Mailforge, a competitor, [quotes a user](https://www.mailforge.ai/blog/smartlead-review) saying the inbox tag system "sometimes automatically puts a tag as 'interested'... but sometimes we have to do it manually". It also describes the costly failure, an interested reply tagged out-of-office and parked in a pause flow. No independent accuracy test with a published method was found for any vendor.

One operator account shows the inbox moving out of the sequencer altogether. The agency Zendr wrote on [28 September 2026](https://sentbyzendr.com/resources/blog/email-bison-review/) that after 18 months on Smartlead it moved every client campaign to EmailBison "because we wanted more control". It built its own reply inbox and client reporting on Bison's API and now drives Bison from Claude over MCP. It reports 880,000+ emails at a 4.8% reply rate (operator-reported). The post also says Bison admits customers only after a qualifying call.

## Suppression, unsubscribe and reimport

Suppression is where the products differ in ways that only show up on the second or third import.

**Instantly.** The [global blocklist](https://help.instantly.ai/en/articles/6192983-global-blocklist) is on all plans, takes emails or whole domains, and is checked on upload and across running campaigns. Adding unsubscribed leads to the blocklist is a toggle available on all Outbound and Bundle plans. Blocking by lead status or by phrases in replies needs Hyper Growth or Scale. The API schema says a lead "is always checked against your workspace blocklist" and offers `skip_if_in_workspace`, `skip_if_in_campaign` and `skip_if_in_list` on import (documented).

**Smartlead.** Unsubscribes are [global by default](https://helpcenter.smartlead.ai/en/articles/27-how-does-unsubscribing-work-in-smartlead-manage-unsubscribed-leads-effectively), with a per-campaign "localized" option. A new upload can allow previously unsubscribed leads. The one-click unsubscribe header is added only when "Add unsubscribe message in all emails" is ticked. The [add-leads endpoint](https://api.smartlead.ai/api-reference/campaigns/add-leads) has `ignore_global_block_list`, `ignore_unsubscribe_list`, `ignore_duplicate_leads_in_other_campaign` and `ignore_community_bounce_list`, all false by default. The [blocked-leads troubleshooting article](https://helpcenter.smartlead.ai/en/articles/410-blocked-leads-still-receiving-emails-in-smartlead), updated 2 December, documents three exception paths:

1. A block cannot recall a message already sent.
2. Block entries are scoped per client. An entry with no client blocks existing campaigns but "does not stop leads uploaded to client campaigns later".
3. Removing an entry does not unblock leads already marked Blocked. They must be re-uploaded.

The second point is a reimport trap for agencies. A lead blocked at account level can reach a client campaign created afterwards (documented).

**PlusVibe.** The [add-leads endpoint](https://developer.plusvibe.ai/add-leads-to-a-campaign-38494490e0.md) offers `skip_if_in_workspace`, `skip_lead_in_active_pause_camp`, `skip_lead_for_active_only_camp` and `resume_camp_if_completed`. [Workspace settings](https://developer.plusvibe.ai/get-workspace-settings-41824281e0.md) set which reply channels enforce the blocklist (auto follow-up, AI Reply Agent, manual reply) and sync the blocklist from a Google Sheet. An empty list turns enforcement off for those channels (documented). Sheet sync fails if the sheet is not public, which pushes a suppression list into a publicly readable file (documented, with inference about the exposure).

**lemlist.** The [two-way unsubscribe sync of 1 September](https://www.lemlist.com/changelog/2026-09-01-two-way-unsubscribe-sync-with-your-crm) is the most complete suppression design found. It adds four CRM-mappable fields: Do not contact, and email, phone and LinkedIn unsubscribed. CRM-to-lemlist changes arrive on the next polling cycle. Bounces, abuse complaints, a lead's own unsubscribe and domain-level unsubscribes cannot be lifted from the CRM, and a rejected change is logged on the contact. [Field update rules from 8 October](https://www.lemlist.com/changelog/2026-10-08-control-how-imports-and-enrichment-update-existing-data) control whether a reimport fills empty fields only, overwrites or clears values.

**Common exception path.** When mailboxes die, open conversations die with them unless leads are moved to working senders. Instantly's `same_domain_sender_failover` covers a sender hitting its daily limit. None of the vendors documents an automatic thread handoff when a mailbox is suspended at the provider (unknown).

## Plans and prices on 16 December 2026

Prices are monthly billing from each vendor's pricing page unless noted.

| Product | Entry | Mid | Upper | Notes |
|---|---|---|---|---|
| [Instantly](https://instantly.ai/pricing) Outreach | Growth $47, 5,000 emails, 1,000 contacts | Hypergrowth $107, 125,000 emails, 25,000 contacts | Light Speed $358, 500,000 emails, SISR | Webhooks, Unibox replying, custom AI labels and autopilot replies start at Hypergrowth. Bundles run $94, $194 and $555 |
| [Smartlead](https://www.smartlead.ai/pricing) | Base $39, 6,000 sends, 2,000 contacts | Pro $94, 90,000 sends | Unlimited Smart $174, Unlimited Prime $379 (3 client workspaces) | API from Pro ([help](https://helpcenter.smartlead.ai/en/articles/68-how-to-get-started-with-the-smartlead-api)), 200 requests a minute shared by admin keys. White-label $29 per client workspace |
| [PlusVibe](https://plusvibe.ai/pricing) | Personal $37, 25,000 emails, 30,000 active leads | Business $77, 150,000 emails, 100,000 active leads, AI Reply Agent | Agency from $497, 500,000+ emails, isolated server, white-label | API, webhooks and MCP listed on every plan including trial |
| [lemlist](https://www.lemlist.com/pricing) | Email $69 ($55 yearly), 50,000 emails, unlimited users and senders | Multichannel $109 per user ($87 yearly), 5 senders per user | Enterprise by quote | API, CLI and MCP listed on all plans |
| [EmailBison](https://emailbison.com/pricing) | $599, 500,000 emails | | | Unlimited workspaces and users, isolated infrastructure |

Three limits of these figures:

- Instantly's own [llms.txt](https://instantly.ai/llms.txt), which tells AI agents to prefer it, still lists Growth at $37 and Hypergrowth at $97. The live pricing page shows $47 and $107. An agent reading the machine-readable file gets stale prices.
- A pricing tracker logged a Smartlead price rise on 14 July 2026, and comparison blogs repeated it. The tracker has since [retracted the entry](https://usagepricing.com/blueprint/activity/smartlead-2026-07-14-cold-email-tier-rise) because the monthly and yearly toggle produced two prices per plan, and Unlimited Prime was already $379 in May. Third-party price histories in this category need checking against archived pages.
- lemlist's Email plan is now priced by volume with unlimited users. Some 2026 reviews still describe per-seat "Email Pro" plans, and I could not find a dated changelog entry for the switch.

## Upstream and downstream connections

**Upstream data.** Every product now sells contact data and verification inside the sequencer. Instantly moved [about 90% of verification onto its own engine on 15 December](https://feedback.instantly.ai/changelog/turn-more-leads-into-booked-meetings) and claims about one million verifications a weekday. It also now checks role addresses instead of discarding them. That claim and its comparison against NeverBounce and MillionVerifier are vendor-measured. Laura Atkins reports a client buying data from "a well known vendor" with a 12% hard bounce rate, and that such databases contain spam traps tied to her own name ([Word to the Wise](https://www.wordtothewise.com/2026/09/gambling-with-cold-email/), operator-reported by an independent expert). Instantly's [PULSE-1 lead-scoring model (25 November)](https://feedback.instantly.ai/changelog/frontier-ai-for-sales-and-gtm) ranks leads by predicted positive reply. Its 2.2× lift figure comes from Instantly's retrospective test.

**Downstream CRM and alerts.** All four products push reply events to CRMs, Slack and Calendly. OutboundSync's [HubSpot marketplace listing](https://ecosystem.hubspot.com/marketplace/listing/outboundsync) sells reply logging and HubSpot-list-to-blocklist sync for Instantly, Smartlead and EmailBison. That shows suppression and attribution living partly outside the sequencer.

**Agent access.** Every product now exposes an MCP server:

- Instantly [generates MCP tools from its full API v2](https://developer.instantly.ai/mcp/tools) with OAuth sign-in.
- Smartlead's [API index](https://api.smartlead.ai/llms.txt) lists 224 MCP tools, marked read-only, data-changing or "sends email or spends credits".
- PlusVibe's llms.txt counts 142 MCP tools and 129 REST endpoints at 10 requests a second, and asks agents to get explicit approval before ordering paid mailboxes.
- lemlist lists API, CLI and MCP on every plan and [exposes CRM sync logs to MCP](https://www.lemlist.com/changelog/2026-10-22-read-crm-sync-logs-via-api-and-mcp).

## Adoption, enthusiasm, prominence and AI direction

- **Adoption (unit, date, source).** Smartlead claims "100,000+ businesses" on its [pricing FAQ](https://www.smartlead.ai/pricing) (self-reported, undated). Instantly's llms.txt claims "40,000+ clients" from its careers page (self-reported, stale file). Outreach2day observed about 76,000 active Google, 200,000+ SMTP and 500,000+ Microsoft 365 mailboxes in its clients' sending tools on 4 December 2026 (one vendor's sample). lemlist shows 4.8 on G2 from 2,586 reviews on its own site (vendor-displayed). None of these numbers is comparable to the others.
- **Enthusiasm.** Creator coverage after the Google wave was alarmist ("Google Just KILLED Cold Email"). Vendor testimonial pages quote reply rates of 4–11%, which are selected cases.
- **Prominence.** Comparison content is dominated by vendors and affiliates. Many "independent" reviews are published by competing mailbox or sequencer sellers (Mailforge, Salesforge, Saleshandy, Outreach2day, Mission Inbox), so this chapter uses them only for operator quotes or clearly labelled data.
- **Emerging AI approaches.** In the last quarter the shift is from AI that writes copy to agents that manage infrastructure and leads. Agents now decide per domain whether to keep sending, buy replacement mailboxes within a budget (Instantly), refill campaigns with new leads automatically ([Instantly, 23 July](https://feedback.instantly.ai/changelog/robot-new-never-run-out-of-leads-again)) and answer replies on autopilot. lemlist is the exception on purchases. It requires one-click human approval before rotating or buying assets.

## Counterexamples and friction

- **Warm-up is a liability as well as a feature.** Heatwave lists warmed domains permanently, and SURBL rejects delisting for domains built on warming. The sequencer vendors had not publicly changed warm-up defaults by 16 December, apart from lemlist's custom templates and separate untagged pool.
- **Paying full price did not protect Google mailboxes.** Outreach2day's data shows authorized-reseller licences failing at the same rate as resold edu seats.
- **Vendor documentation lags the product.** Smartlead's accuracy article uses retired plan names. Instantly's llms.txt carries stale prices. One price-history entry was retracted.
- **Plan gates fall on the riskiest steps.** On Instantly, webhooks, status-based auto-blocklisting and in-Unibox replies need Hyper Growth. On Smartlead, real-time reply fetch, API access and AI categorization need Pro. A team on an entry plan relies on polling delays and manual suppression at exactly the steps where duplicates and late follow-ups happen (inference).
- **Some suppression can be switched off.** Smartlead's import flags and PlusVibe's reply-channel enforcement can bypass the blocklist or unsubscribe list. Both are documented options.

## What account access would settle

Logged-in access, not used for this chapter, would settle these open questions:

- Whether Instantly's Deliverability Agent 2.0 auto-purchase buys pre-warmed mailboxes that join the same warm-up pool, and what its default monthly budget is.
- The actual default for Instantly's `insert_unsubscribe_header` and Smartlead's unsubscribe message on new campaigns. These decide one-click unsubscribe compliance for Gmail and Yahoo bulk senders.
- How each product's reply classifier handles a fixed test set of polite declines, referrals, out-of-office replies naming a new contact, and opt-outs phrased without "unsubscribe". No vendor publishes one.
- Whether any product moves open threads off a suspended mailbox automatically, and what happens to queued follow-ups for those leads.
- How Smartlead client-scoped block entries and PlusVibe Google Sheet sync behave on a reimport into a client campaign created after the block.
- Whether any vendor's warm-up pool domains appear on lookup.validity.tools, checked on a sample of a team's own sending domains.
- Current plan-gate screens for webhooks, AI labels and API access, which are cited here from help articles that may lag the billing system.
