# The SDR's daily queue: dialers, dispositions, coaching and the booked handoff

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter looks at how a sales development rep (SDR) works through a day of calls, emails and social touches, and what happens to a prospect record at each step. It covers the established sales engagement tools (Outreach, Salesloft, Close), the dialer layer (Orum, Nooks) and the AI SDR vendors that claim to run the same loop on their own (11x, Artisan, AiSDR). It also covers the agent features the established tools added in 2026. The central question is who or what moves a record from "to call" to "booked with an account executive," and what happens when that move fails.

Evidence labels used below:

- **Documented**: current product help, release notes, pricing or API pages.
- **Vendor-reported**: a vendor's own press release, blog, case study or customer count.
- **Independent**: journalism, a named operator, a review site or a regulator.
- **Inference**: my reading of the evidence, stated as such.
- **Unknown**: not settled by public material.

## Evidence and its limits

All findings come from public web material read on 16 December 2026. No product was used while signed in, so nothing here was observed in an app. Every behavioral claim is documented or vendor-reported unless marked otherwise.

Specific gaps:

- **Salesloft help articles** sit behind the customer login. Salesloft's public release notes now live on [community.salesloft.com](https://community.salesloft.com/product-updates). The old `champions.salesloft.com` links redirect to the community home page.
- **Orum's help center** renders client-side. Neither a direct fetch nor a fetch agent returned article text, so Orum's integration rules below come from search-engine snippets of its help pages and are marked unverified.
- **Review sites** (G2, Capterra, TrustRadius) and the FCC site returned HTTP 403 or truncated pages to automated reads. The FCC and G2 links below are cited from search results and could not be reopened. Review content is cited only where a summary could be checked against a dated page.
- **Earlier operator account.** On [8 February 2026](https://www.reddit.com/r/salesdevelopment/comments/1qzc6v8/using_zoominfo_orum_and_no_one_is_answering_their/), a manager using ZoomInfo and Orum described three reps making 1,800 calls in a week for eight conversations and one booking. The account cannot separate data quality, prospect mix and caller identification from dialer behavior. Several "what Reddit thinks" pages turned out to be competitor marketing and are not used as evidence.
- **Page dates** often differ from event dates. One trade article dated 7 April 2026 presents 11x's CEO change as a Q2 2026 event, but TechCrunch reported it in [May 2025](https://techcrunch.com/2025/05/05/11x-ceo-hasan-sukkar-steps-down/). An earlier search summary called Orum's July 2026 acquisition a conversation intelligence deal, while the [press release](https://www.prnewswire.com/news-releases/orum-acquires-scout-ai-to-give-sales-teams-phone-data-they-can-trust-302826549.html) describes a phone-number data agent. Dates below are event dates checked against the primary source where one exists.

## The queue in the established tools

### Outreach: tasks, sequential dialing and the disposition as router

An Outreach rep works from a task list fed by sequences. Calls are worked in sequential dialing mode. The [Configure Sequential Dialing](https://support.outreach.io/support/solutions/articles/159000429165-configure-sequential-dialing) article (modified 12 October 2026) documents the loop:

- The rep selects two or more call tasks and starts dialing. Other task types are filtered out of the run.
- The dialer calls each number on the prospect record in turn. If nobody answers, it hangs up, logs the call and moves to the next number, then the next task.
- A live answer pauses the run. After the call the rep picks one of three log actions: *Log call and continue*, *Log call only* (stays paused on the same task) or *Log call and complete* (completes the task and stays paused).
- *Hang Up and Continue* logs the configured "No Answer" disposition and moves on without asking the rep.
- Admins are told to give the Busy and Failed call states a default disposition "so that these call outcomes don't pause Sequential Dialing." An unmapped outcome stops the run until the rep intervenes.

On a sequence call task, the [Sequence action](https://support.outreach.io/support/solutions/articles/159000429172-what-is-the-sequence-action-in-the-call-task-window-) control can override the disposition's sequence rule with *Automatic*, *Advance* or *Finish*. The disposition decides what the sequence does next by default, and the rep can override it per call (documented).

2026 releases moved this loop forward in small steps:

- **August–September**: manual voicemail drop in sequential dialing, which "Admins need to create a new default disposition to support" ([August 2026 notes](https://support.outreach.io/support/solutions/articles/159000434715-outreach-product-release-notes-august-2026)).
- **September**: clearer dialing status messages so reps can see "why a call didn't connect or what the dialer is doing next" ([September 2026 notes](https://support.outreach.io/support/solutions/articles/159000435308-outreach-product-release-notes-september-2026)).
- **November 12 – December 8**: email click and reply notifications can now go to Slack, Teams or the in-app feed instead of only the browser. MCP tools also arrived for reading call logs with disposition and outcome, listing the org's configured dispositions, and showing a read-only task list inside an AI client ([November 2026 notes](https://support.outreach.io/support/solutions/articles/159000437513-outreach-product-release-notes-november-2026)). The MCP tools require the paid Amplify add-on.

Outreach's own help also covers what happens when the queue falls behind. The [Overdue Tasks & Stalled Prospects Clean-Up](https://support.outreach.io/support/solutions/articles/159000425591-overdue-tasks-stalled-prospects-clean-up) guide tells admins to pick an age, such as 30 days, past which incomplete tasks are "safe to be deleted," so reps see "a 'clean' dashboard when they log in" (documented). The documented remedy for a backlog is deletion.

### Salesloft: Rhythm ranking, saved views and a bulk delete

Salesloft's daily surface is Rhythm. Per the [product page](https://salesloft.com/platform/rhythm), Rhythm gathers cadence steps, Plays (signal-triggered tasks) and one-off tasks into Focus Zones and ranks them. A Salesloft community manager's [October 2024 post](https://community.salesloft.com/salesloft-best-practices-8/tips-for-optimizing-your-workflow-with-rhythm-cadence-and-close-focus-zones-225) says Conductor AI "automatically ranks your tasks based on their potential impact" and learns from completion habits. The ranking criteria are not public (unknown). The post does not say what happens to queued steps when a prospect replies.

Releases in the study window, from Salesloft's public notes:

- **Rhythm Bulk Delete Task** (anticipated 11 August 2026). Reps pick task types and a due-date cutoff, confirm a permanent cancellation, and get an email when the background job finishes ([August 2026 notes](https://community.salesloft.com/product-updates/august-2026-release-notes-605)). This is the same fix Outreach's guide recommends, now built in for reps.
- **Meeting Follow-Up Play** tasks now fire from conversation-intelligence recording events, so a recorded call creates a follow-up task in Rhythm (same notes).
- **Manager View in Rhythm**, **Rhythm Saved Views** and **Multiple Dialer Types** ([November 2026 notes](https://community.salesloft.com/product-updates/november-2026-release-notes-2899)). Managers can filter Rhythm by assignee but "can't run, complete, or skip steps" on a report's tasks without an extra permission. Admins can now give each user a dialer, for example the Salesloft Dialer for one rep and Zoom Phone or Genesys for another, with all calls logged in Salesloft.
- **Ask Salesloft** in the Chrome side panel shows "active cadences, open tasks, inbound pricing emails, and pending voicemails" for a record. **AI Snippets** need the "Salesloft Agentic add-on" ([September 2026 notes](https://community.salesloft.com/product-updates/september-2026-release-notes-2828)).

Dispositions and sentiments are the main fields on a logged call. Aircall's [Salesloft integration guide](https://support.aircall.io/en-gb/articles/10375355580573) says "Salesloft only supports one Disposition and one Sentiment per call." If tags conflict, only the first is logged. A tag added after the call updates Salesloft, but removing a tag and adding another does not (documented by a third party for its own integration).

The corporate frame changed under the product. Clari and Salesloft [completed their merger on 3 December 2025](https://salesloft.com/company/newsroom/clari-salesloft-merger) under CEO Steve Cox. Clari Copilot was renamed Salesloft Conversation Intelligence starting in September 2026.

### Close: the Smart View is the queue

Close builds the calling queue from a saved search. The [Power Dialer guide](https://help.close.com/feature-guide/power-predictive-dialing/using-the-power-dialer) documents the behavior:

- The dialer rechecks the Smart View "every 5 minutes or less." New leads slot in by sort order, and leads that drop out of the view leave the call queue. A lead whose status changes mid-session therefore leaves the queue within minutes without anyone acting.
- *Continue Calling* skips leads "reached in the last hour." *Start from Scratch* redials everyone, "including any that leads that answered a recent call." Close suggests the filter "Calls → Date Created → is not: Today" to avoid same-day repeats.
- The Power Dialer calls only each contact's primary number. Reaching other numbers means creating extra contacts.
- It needs the Growth or Scale plan and a desktop app or browser. Tablets are not supported.

The [Predictive Dialer](https://help.close.com/feature-guide/power-predictive-dialing/using-the-predictive-dialer) needs the Scale plan. It routes answered calls to free users. Voicemail counts as connected. Close notes that a solo rep rarely gets more than one line because the dialer keeps the abandonment rate "within compliance limits." Abandoned leads hear a required message, are tagged with the disposition *Abandoned*, and are skipped for 72 hours (documented).

## The dialer layer

### Orum

Orum sells a parallel dialer that sits on top of Outreach, Salesloft or Salesforce. Its July 2026 press release says it is "trusted by more than 1,200 sales teams" (vendor-reported, [15 July 2026](https://www.prnewswire.com/news-releases/orum-acquires-scout-ai-to-give-sales-teams-phone-data-they-can-trust-302826549.html)). The same release announced the acquisition of Scout AI, now "Scout by Orum," a gated-preview agent that ranks candidate phone numbers using CRM data, third-party providers and Orum's record of "more than one billion" calls, then writes the chosen number back to the CRM ([Orum blog](https://www.orum.com/blog/why-we-acquired-scout-ai)). Orum is moving upstream, from dialing numbers to choosing them.

Search-engine snippets of Orum's help center (unverified, see limits) describe these integration rules:

- In Outreach, Orum completes call tasks and advances prospects. Dispositions are defined in Outreach, and one example maps an "Answered" type to removal from the sequence.
- In Salesloft, Orum completes tasks for Connect, No Answer and Left VM. It does not complete them for Busy, Failed, Cancelled or Dial Tree.
- If an org requires dispositions or sentiments in Salesloft, every Orum outcome must be mapped before settings will save.

If these snippets are accurate, a dialer outcome that does not complete the task leaves it in the rep's queue. That is the same failure as Outreach's unmapped Busy/Failed states (inference).

G2's comparison page lists "Call Issues" and "Missing Features" as Orum's most frequent review complaints ([G2 compare](https://www.g2.com/compare/connectandsell-vs-orum)). I could not read individual reviews to check them.

### Nooks

Nooks began as a parallel dialer and virtual sales floor. It now presents itself as a full replacement for the sequencer. Its public [llms.txt](https://www.nooks.ai/llms.txt) lists "SDR and AE teams replacing Outreach or Salesloft" as a use case, alongside customer stories such as "How Cursor replaced Outreach" (vendor-reported).

Dated events:

- **1 September 2026**: Nooks acquired FullyRamped, an AI role-play coaching company ([Pulse 2.0](https://pulse2.com/nooks-acquires-fullyramped-to-expand-revenue-agent-platform/)).
- **4 November 2026**: Reuters reported a $500 million commitment from General Catalyst's Customer Value Fund alongside the formal launch of the Revenue Agent Platform. Unite.AI's summary of that report gives "more than 2,000 customers," 135% net revenue retention, and notes that the Inbound Agent is still labeled "Coming Q1" ([Unite.AI, 4 Nov 2026](https://www.unite.ai/nooks-lands-500m-customer-value-fund-commitment-to-drive-growth/)). The customer and retention figures are company-reported. The Unite.AI byline is an AI research agent, so treat its framing with care.

## Coaching moved into the call record

Every vendor in this group now treats coaching as something produced from the recorded call, usually as a scorecard plus practice.

- **Outreach** launched a joint offering with Yoodli on [18 November 2026](https://www.outreach.ai/resources/blog/sales-call-coaching-outreach-yoodli). Kaia records the call, and Yoodli scores it against team rubrics, replays the key moment and generates a role-play. Yoodli supplies the role-play (documented). Outreach's November MCP tools also expose Kaia scorecard templates and filled-in scores to AI clients.
- **Salesloft** announced real-time battlecards in Zoom and a meeting-prep agent on [27 October 2026](https://finance.yahoo.com/technology/ai/articles/salesloft-advances-agentic-revenue-vision-130000593.html). The November notes moved live battlecards into a Zoom side-panel app and added bot-free cloud recording for Zoom and Google Meet. Bot-free recording addresses organizations that "block third-party meeting bots" (documented).
- **Nooks** bought role-play through FullyRamped. Its llms.txt says "Every call gets scored automatically" (vendor-reported).
- **Close** recommends turning on Call Assistant, Playbooks and "Call and Meeting Outcomes" so "results are tracked the same way across the team" before using its agents ([Close 2026 roundup](https://close.com/blog/2026-close-product-roundup), 16 November 2026).

Inference: coaching now depends on consistent dispositions and outcomes. A scorecard that cannot tell a booked meeting from a polite brush-off cannot coach toward bookings.

## The booked meeting and the handoff

This is where the established tools and the AI SDR vendors differ most in what they document.

### Outreach Revenue Agent

The [Revenue Agent configuration guide](https://support.outreach.io/support/solutions/articles/159000425327) (modified 11 September 2026) describes an agent that selects accounts and prospects by filter, can find new prospects through an enrichment provider, and enrolls them in a sequence. It is part of the Amplify package.

- **Pace**: the default is 30 accounts a day.
- **Enrichment**: the agent "waits for at least one enrichment attempt and then adds the prospect to a sequence, regardless of the enrichment outcome." Required-field validation "can be bypassed" for agent-created prospects.
- **Review**: no approval gate is documented. Outreach's recommended review point is a manual first email step, so "reps can double-check the AI personalized content." Sequence throttle settings decide whether prospects enter automatically or wait for a rep.
- **Conflicts**: if a prospect is already in an exclusive sequence, the agent skips them and "will not attempt to do so again." A rep must add them by hand later.
- **Owner routing**: *Mailbox by prior engagement in team* sends later prospects and tasks from the same account to the same seller. The mapping expires "after 60 days without engagement," and CRM account ownership does not change.

The [October 2026 notes](https://support.outreach.io/support/solutions/articles/159000436109-outreach-product-release-notes-october-2026) added a Revenue Agent column to the Sequence Performance report, with Meetings Booked and Meeting Set Rate per agent. Outreach tracks the booked meeting as a sequence outcome. The guide does not describe passing context to an account executive beyond owner assignment (unknown).

### Close Voice Agents

Close documents the most complete public account of an AI caller attached to a CRM queue ([Using Voice Agents](https://help.close.com/feature-guide/agents/voice-agents/chloe-using-voice-agents)):

- **Starting calls**: a voice agent places calls only from a Workflow step, a batch call or a one-off call task.
- **Batches**: up to 1,000 contacts per session, with a maximum of 100 calls. Calls are placed 3 at a time in no fixed order.
- **Calling hours**: batch calls run "8am–6pm in the contact's timezone" and the window "is not currently configurable." Contacts without a timezone are "skipped and not retried."
- **Concurrency**: an organization can run at most 3 voice agent calls at once across all sources.
- **Silence**: the agent hangs up after about 40 seconds of silence. This cannot be changed.
- **After the call**: the agent sets an Outcome from the Playbook, writes a summary and saves the transcript. A person can edit the Outcome. A *Post-call automation* Workflow can trigger on an outcome such as "Qualified" to send an email or create a task. Workflow call steps can be required, which holds the Workflow until the call ends, or optional with a timeout.

The [2026 roundup](https://close.com/blog/2026-close-product-roundup) adds a Schedule Meeting skill so "a voice agent can get the meeting on the calendar before the call ends." Close says its customers made "180M+ outbound calls" in 2026. That count covers all calling in Close (vendor-reported). The troubleshooting page says the agent "can only call US and Canadian numbers" and that calls will not place when the AI credit balance is zero ([troubleshooting](https://help.close.com/feature-guide/agents/voice-agents/chloe-troubleshooting)).

On 19 November 2026 Close opened a beta of General Agents that run on a schedule or an event ([changelog](https://www.close.com/changelog)). The 15 December entry fixed agents that "ignored 'check with me first' in their instructions" and agents that ended runs as "Completed" when they were stuck. Both are first-month failure modes of the kind a buyer should test for (documented).

### Artisan Ava 2.0

Artisan's [Ava 2.0 announcement](https://www.artisan.co/blog/artisan-launches-ava-2-0-first-autonomous-ai-bdr) (26 May 2026, updated July 2026) claims Ava runs research, writing, email sequences and reply handling, and books meetings on reps' calendars. Phone work is the exception: Ava is "queuing warm leads for your reps in the dialer." Other claims:

- "Approval gates are available at every stage," and escalation rules pull in a person.
- Do-not-contact and suppression lists synced from the CRM are "enforced at both enrollment and send."
- In version 1, "a human still reviewed every reply, booked every meeting." Version 2 closes that loop.
- Artisan says Ava is deployed for "thousands of AEs and BDRs" (vendor-reported, no unit or date).

Independent coverage puts limits on the story:

- On [7 January 2026](https://techcrunch.com/2026/01/07/yes-linkedin-banned-ai-agent-startup-artisan-but-now-its-back/) TechCrunch confirmed LinkedIn had banned and then reinstated Artisan. The CEO said LinkedIn objected to use of its name and alleged that Artisan used data brokers who scraped the site.
- On [18 August 2026](https://finance.yahoo.com/technology/ai/articles/artisan-told-companies-stop-hiring-234204345.html) PitchBook reported that Artisan was hiring a human business development rep and retiring "Stop Hiring Humans." Its CEO said that "AI can't legally cold call or go to conferences" and that in most rollouts customers are "not doing it in replacement of headcount."

That fits the product design: the AI handles email and replies, and the phone goes back to a human dialer queue (inference).

### 11x

11x's homepage now opens with "The only voice agent built for sales," leads with inbound and expansion use cases, and has comparison pages against voice platforms (Sierra, ElevenLabs, Bland, Retell) as well as Artisan and Outreach ([11x.ai](https://www.11x.ai/)). Its [Consented Outbound Calling](https://www.11x.ai/platform/outreach-workflows/consented-outbound-calling) page targets existing customers who opted in. Agents book with the account owner or "transfers the call live," and "Voice agents only contact customers who opted in." Inference: 11x's outbound phone product avoids cold calling and moved toward consented and inbound calling, which matches Artisan's statement about cold calls.

The independent record on 11x is mostly from 2025 and is still the reference point. TechCrunch's [24 March 2025 investigation](https://techcrunch.com/2025/03/24/a16z-and-benchmark-backed-11x-has-been-claiming-customers-it-doesnt-have) reported:

- ZoomInfo and Airtable logos shown without permission. ZoomInfo said that during a one-month pilot "11x's product performed significantly worse than our SDR employees."
- Former employees describing break clauses, "typically at three months," that worked as trials, and losing "70-80% of customers." 11x said its retention rate was "currently 79%."
- Pleo and Rho confirmed they were customers.

Almost every 2026 "11x churn" figure on review and listicle sites traces back to that article. I found no new primary churn or customer-count disclosure from 11x in 2026 (unknown).

### AiSDR

AiSDR prices per prospect: "$1.50 per person prospected" pay-as-you-go, campaigns "from $7.50," and a team plan listed at $2,500 a month for teams contacting 1,000+ people a month ([pricing](https://aisdr.com/pricing/)). The [homepage](https://aisdr.com/) says "The AI handles every reply itself" and offers "call tasks for your team" rather than AI calls (documented). Its independent review base is thin. Most 2026 "AiSDR review" pages I found are run by competing vendors and are not used here.

## Adoption, enthusiasm and prominence

These claims measure different things and should not be added together.

| Claim | Unit and date | Type |
| --- | --- | --- |
| Orum used by 1,200+ sales teams | teams, 15 Jul 2026 | Vendor-reported |
| Nooks 2,000+ customers, 135% NRR | companies, 4 Nov 2026 | Company figures via news summary |
| Salesloft "more than 4,000 organizations" | orgs, 27 Oct 2026 press boilerplate | Vendor-reported |
| Close customers made 180M+ outbound calls | calls in 2026, 16 Nov 2026 | Vendor-reported, all calling |
| Artisan deployed for "thousands of AEs and BDRs" | seats, no date | Vendor-reported |
| 11x "retention rate is currently 79%" | rate, Mar 2025 | Vendor statement in TechCrunch |
| 20.6% of 500 US sales leaders report production AI with measurable outcomes | survey share, Oct 2026 | Vendor survey (Salesloft) |
| 3% generated "real revenue" from AI SDRs, 83% "haven't gotten anything" | SaaStr reader poll, published around SaaStr Annual 2025 | Independent, informal |

SaaStr is the most visible operator account. In an early-2026 [post](https://www.saastr.com/the-2026-sales-team-what-it-actually-looks-like-and-what-it-doesnt) that embeds a 3 January 2026 tweet, Jason Lemkin described going from 10+ salespeople to "1.2 humans and 20+ AI agents," 6% response rates, and "130+ meetings since August through just one vendor (Qualified)." He also wrote that "you still need humans managing and training these agents. Every. Single. Day." That is one company selling to its own event audience, so it is evidence that the approach worked in that setting and says little about the wider market. SaaStr's earlier [reader poll](https://www.saastr.com/83-percent-of-you-havent-gotten-ai-sdrs-to-work-yet) found only 3% had generated real revenue from AI SDRs.

Prominence and adoption diverge most for the autonomous SDR vendors. They get the most coverage and publish the least verifiable adoption data. The dialers and sequencers publish customer counts but rarely say how many seats use the new agent features. No vendor in this set publishes Revenue Agent, Agentic Playbook or voice agent usage separately (unknown).

## The phone exception: consent rules shape the design

The products split on outbound AI voice in a way that follows US rules. The FCC's [February 2024 declaratory ruling](https://www.fcc.gov/document/fcc-makes-ai-generated-voices-robocalls-illegal) treats AI-generated voices as "artificial" voices under the TCPA, which generally require prior consent for such calls to mobile numbers. An FCC order released 1 October 2026 changed consent revocation rules. Callers may limit an informational opt-out to the category that prompted it, but an opt-out from telemarketing still covers all such messages ([Latham & Watkins, 8 Oct 2026](https://www.lw.com/en/insights/fcc-revamps-rules-on-consent-to-calls-and-texts-under-the-tcpa)). TCPA damages are $500 per call, tripled if willful (same source).

What each vendor does with this (documented, plus inference on motive):

- Close's voice agent starts only from Workflows, batches or call tasks and calls only US and Canadian numbers. Its predictive dialer enforces abandonment messages and a 72-hour skip.
- 11x restricts outbound voice to opted-in customers.
- Artisan sends warm leads to human dialers, and its CEO says AI cannot legally cold call.
- Outreach, Salesloft, Orum and Nooks keep a human on every outbound live call and use AI for number choice, voicemail, scoring and prep.

This chapter is not legal analysis. The exact rule for B2B calls to business mobiles was not checked with counsel (unknown).

## Upstream and downstream

- **Upstream data**: Outreach's Revenue Agent depends on a third-party enrichment provider and a valid account domain. Orum's Scout ranks phone numbers across providers. Nooks bundles signals and enrichment. Phone number quality now decides whether a parallel dialer helps, and vendors are buying into it.
- **CRM write-back**: the November releases target CRM attribution and sync errors. Outreach added Salesforce related-account call attribution and per-object sync error reports. Salesloft added custom objects for opportunities. Artisan offers read-only CRM mode and field-level export controls.
- **Notification channels**: reply and booking alerts moved into Slack and Teams. This covers Outreach's November notifications and Artisan's Slack events.
- **AI clients**: Outreach (Amplify), Salesloft (Agent add-on, ChatGPT plug-in in December) and Close (MCP apps, 18 November) all expose tasks, calls or dispositions to Claude or ChatGPT. Each requires a paid add-on or plan.
- **Calendars and owners**: booking is a skill (Close), a sequence outcome (Outreach) or an Ava action with owner routing (Artisan). None of the public docs describe what the account executive receives at handoff beyond the call summary, transcript and owner field.

## Exception paths that recur

The same failures show up in different products' docs:

1. **Unmapped outcome stalls the queue.** Outreach Busy/Failed without a default disposition pauses dialing. Orum reportedly leaves Busy/Failed tasks open in Salesloft.
2. **Backlog cleanup is a bulk delete.** Outreach's admin guide and Salesloft's August 2026 rep tool both cancel overdue tasks past a cutoff date.
3. **Conflicting enrollment is skipped silently.** Outreach's agent skips prospects in exclusive sequences and does not retry.
4. **Missing metadata drops the contact.** Close voice agent batches skip contacts without a timezone and do not retry them.
5. **Approval instructions get ignored.** Close fixed agents ignoring "check with me first" on 15 December 2026.
6. **Reply handling is claimed without a documented state change.** Artisan, AiSDR and 11x say the AI handles replies. None of their public docs show which queued steps on which channels stop on a reply or booking. The incumbents' docs say the same thing only through disposition and sequence rules.

[Purchase evidence](../adoption.md) places 11x in a small category of AI sales vendors in December. A card payment cannot establish the number of active agents or the share of deals they sourced.

## What account access would settle

- **Rhythm and Outreach task ranking**: with a seeded test org, observe whether a reply, a booked meeting or a disposition removes pending call and LinkedIn tasks across channels, and how fast.
- **Orum's integration behavior**: read the client-rendered help articles in a browser, then check in a sandbox which outcomes complete or leave open Outreach and Salesloft tasks.
- **Close voice agent limits**: confirm the 3-call concurrency, the fixed calling window and the timezone skip on the current plan. Test whether a Qualified outcome fires a post-call Workflow and books a meeting end to end.
- **Outreach Revenue Agent**: run it on synthetic accounts and see whether any approval step exists beyond manual first steps and throttles, and what the owner sees at booking.
- **Artisan approval gates and dialer queue**: test whether warm leads land in an external dialer (Orum, Nooks, Salesloft) or only in Artisan's own, and whether suppression is enforced at send.
- **Adoption units**: ask vendors for seats or orgs actively using the agent features in Q4 2026, separate from total customers.
- **Plan gating**: confirm which features need Amplify, the Salesloft Agentic or Agent add-ons, or Close Scale, and their 2026 list prices.
