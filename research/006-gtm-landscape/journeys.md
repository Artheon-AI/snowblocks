# Follow the customer across the tools

[Overview](README.md) · [Products](index.md) · [Field notes](field-notes.md) · 16 December 2026

**A lead can arrive correctly and still disappear from someone’s working day.** In an [August HubSpot Community report](https://community.hubspot.com/t/hubspot-salesforce-sync-issue-mql-syncing-to-contact-instead-of-lead-in-sf/155497), a returning buyer qualified again. Salesforce updated the existing contact. A seller watching new leads saw nothing. Matching prevented a duplicate while leaving the new expression of interest outside the seller’s queue.

The same question runs through these journeys. Which event changed the buyer’s situation, which record changed with it, and where would a person notice? The first two cases draw on companies’ own operating accounts. The next three combine public cases and documented behavior. The final example is arithmetic with synthetic inputs.

## 1 · An event guest who might already be in a deal

Attio’s operations team [described its own sales process in October and updated it in November 2026](https://attio.com/blog/the-system-that-runs-our-gtm). A trial, sales form, startup application, chat and expert referral can all bring someone in. The team considers three questions separately. Are they already known? Does the business fit? What have they done recently? Fit affects whether the team helps them buy. Behavior affects timing.

Its [lifecycle marketer gives a narrower example](https://attio.com/blog/powering-customer-lifecycle-journeys-in-attio) that explains why this distinction matters.

| Event | Decision and destination | What a simple contact sync would miss |
| --- | --- | --- |
| Someone requests a place at a dinner on Luma | An Attio workflow looks for an active deal involving the person | A new RSVP can be important even when no contact fields change |
| An active deal exists | Its owner gets a task | A second sales rep could initiate an unrelated conversation |
| No active deal exists | A custom agent researches fit. Qualified people go to a sales development rep | Research is conditional. Existing deals can skip it |
| Every RSVP | A custom integration built with Attio’s SDK sends event name, ID and timestamp to Customer.io. The person’s activity feed shows messages | Event communications and a seller’s next action are independent |

This is a vendor describing its own implementation, including custom work. It is unusually useful evidence for selective AI. A cheap relationship lookup can make an expensive judgment unnecessary. [Attio’s credit guide](https://attio.com/help/reference/workspace-settings-billing/manage-workspace-and-seat-credits) describes free lookup and logic in new workflows and variable agent costs visible by step. That does not price this particular deployment.

**Counterexample.** The same person could RSVP with a personal address and buy with a work address. [Luma’s HubSpot path and affiliate attribution](demand/partners.md) show how identity and revenue credit diverge. A reliable event ID can stop duplicate attendance events while leaving the person unmatched. An affiliate click also raises a commercial question about who gets paid for a customer already in the pipeline.

## 2 · A product user, a paying organization and a different signer

PostHog’s public handbooks expose a much longer chain. They describe internal practice and may change independently. They are especially useful for seeing what sits between commercial products.

- **Find accounts.** The [outbound handbook](https://posthog.com/handbook/growth/sales/outbound-sales) shows Salesforce accounts enriched weekly from Harmonic and warehouse queries supplying daily usage and job-change signals. Qualification passes selected targets into Clay. lemlist handles delivery. A prospect can have fresh product activity but week-old employer data.
- **Bring the account back together.** The same handbook’s broader diagram routes signups, forms, billing and enrichment to Salesforce, and shows Vitally receiving data from Salesforce, Customer.io, Gmail and Stripe. This diagram alone cannot establish that every source is still used by every team.
- **Respond to usage and support.** The [customer success automation guide](https://posthog.com/handbook/customer-success/how-we-use-automation) describes owner tasks in Customer Analytics, product events routed to Salesforce or Slack, shared-account Gong recordings in internal Slack channels and Zapier reminders. A transcript can reach both owners without either having attended the call. The outbound diagram and this guide describe different destinations. Neither proves a complete migration between them.
- **Get paid again.** The [renewal process](https://posthog.com/handbook/customer-success/renewals) uses a Slack warning for early credit exhaustion, asks the account manager to check the previous PandaDoc signer, updates the Salesforce renewal and works from Stripe’s credit-expiration metadata. The buyer’s procurement process may take over signature routing. The person who uses the software most may have no signing authority.

**Why this matters.** A usage event, a contractual commitment and a balance reaching zero can each justify contacting the same customer on a different date. A [support resolution](lifecycle/retention.md) can coexist with a renewal at risk. Comparing the signer, active user and paying organization is more informative than counting contacts. See [quote to cash](lifecycle/cash.md) for what happens when payment fails after agreement.

## 3 · Decide which prospect deserves a call

[Semgrep’s sales development team](https://www.commonroom.io/customers/semgrep-warm-outbound-grow-pipeline/) describes blending product activity, GitHub, website visits and CRM data in Common Room. Reps can sync a contact to Salesforce and enroll the prospect in Outreach. In [Weaviate’s case](https://www.commonroom.io/customers/weaviate-gtm-command-center-triple-pipeline/), a pricing-page visit by someone meeting fit criteria can put them in an Apollo sequence automatically. Both are selected Common Room stories. Neither headline pipeline increase isolates the effect of the tool.

For a team assembling this itself, a public [n8n template](https://n8n.io/workflows/24610-score-b2b-ai-ready-leads-with-apify-and-send-qualified-contacts-to-crm-and-slack/) starts with domains, collects website evidence with Apify, scores observable attributes and posts to a CRM webhook and Slack. That proves a recipe exists. It says nothing about a named individual’s intent. An alternate route [imports Attio records into Clay and writes back](https://attio.com/help/reference/apps/data-and-enrichment-apps/clay-app). Clay maintains this integration.

A rep still has to answer three questions before spending the next minute on a call.

1. **Is this the right business?** A [company registry, hiring event or technology observation](data/sourcing.md) can support a premise. The [visitor match](data/signals.md) may identify only the company.
2. **Is the person reachable?** [Phone and email benchmarks](data/identity.md) distinguish valid lines from the right person and distinguish confirmed addresses from tolerated unknowns. Measure how many eligible contacts were discarded as well as how many failed.
3. **Is anyone else already talking to them?** [Leadspicker’s Attio exclusions](engagement/leadspicker.md) illustrate a check before enrollment. In [Outreach or Close](engagement/sdr.md), the disposition and queue determine the next call. A personal inbox, a second sender and a shared WhatsApp thread may have independent ideas of who is active.

A [service seller’s follow-up account](field-notes.md#what-happens-after-a-reply) adds a person between a reply and an automated follow-up. A rep labels intent. A later check looks for new evidence before following up. That describes an operating practice, without proving that it caught every intervening booking.

## 4 · The meeting moved, but which reminder moved with it?

Consider a synthetic customer who fills in a lead ad, answers by text and reschedules a call. The seller then records a deposit.

| Boundary | HighLevel | HubSpot and connected tools |
| --- | --- | --- |
| Capture | Map the lead form, identify the contact, then configure assignment. A reconnect can require a date-range sync. [Lead trace](suites/highlevel.md) | A known person may update an existing Salesforce contact. Look for an owner task in addition to the contact. [CRM suites](suites/crm-suites.md) |
| Reply | [Stop on Response](https://help.gohighlevel.com/support/solutions/articles/48001239875) concerns the workflow that sent the message. Calendar notices and another workflow have their own rules. | [Sequence unenrollment](https://knowledge.hubspot.com/sequences/unenroll-from-sequence) can depend on who booked and how. A link in the sequence can belong to another seller. A directly logged or integrated Google Calendar booking has a same-enroller condition. |
| Booking | [Customer Booked Appointment](https://help.gohighlevel.com/support/solutions/articles/155000002675) excludes a rep booking by hand. Compare the [status trigger](https://help.gohighlevel.com/support/solutions/articles/155000002619-workflow-trigger-appointment-status). | [Calendly reschedules](https://developer.calendly.com/docs/api-guides/see-how-webhook-payloads-change-when-invitees-reschedule-events) can produce a cancellation and a new booking. Treating the first notification as final can reopen pursuit. |
| After the call | Appointment, opportunity and invoice statuses have separate triggers. A deposit does not explain which deal to advance where several exist. | [Meeting notes](engagement/booking.md) may fail to attach to a Salesforce Lead. A [signed proposal](lifecycle/cash.md) can still await payment. |
| A second client | [Agency snapshots](suites/agencies.md) copy configuration. Connections and customer histories need separate handling. | A different portal, permission set or marketing subscription can change who sees the record and which action is available. [Plan boundaries](suites/crm-suites.md) |

A suite reduces the number of systems involved in this reconstruction. The matching rules, trigger selection and ownership decisions remain visible in its own help articles. Conversely, two specialist tools can share a precise booking ID and still require an operator to decide whether a cancellation should restart outreach.

## 5 · Come back tomorrow and explain why it happened

A seller returning after a day away can open a [Linear priority notification or Slack activity item](work/attention.md), follow the link through a [profile or workspace rule](work/switching.md) and ask about a customer promise. These mechanisms recover different things. A saved notification preserves something to revisit. A browser session determines the signed-in account. The customer record holds the current state. A [knowledge source](work/knowledge.md) may contain an expired price next to a newer decision. A scheduled agent can have different access from the seller reading its answer.

[Personal schedules](automation/routines.md) are often sufficient for a private digest. For a shared renewal, [agent identity and budget](automation/agents.md), [workflow ownership](automation/builders.md) and [approval expiry and retries](automation/durable.md) become consequential even if the visible output is still a draft. In one [reported migration](automation/builders.md), moving a Zap meant obtaining the destination platform’s developer authorization. An exported sequence of steps could not carry the old platform’s privileges.

## 6 · Did the acquisition channel improve?

A worked example illustrates why a seller and an ad dashboard can disagree. Both periods below spend $2,400. The rows use synthetic, mature cohorts with one deduplicated opportunity per business, a common observation window and no repeat purchases.

| Period | Form fills | Qualified | Attended | First payments | Cost per form | Cost per paying business |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 120 | 30 | 18 | 6 | $20 | $400 |
| B | 200 | 32 | 16 | 4 | $12 | $600 |

B reduces cost per form by 40% while raising acquisition spend per paying business by 50%. Neither result identifies the cause. The evidence to inspect is the join from campaign or referral through the person, opportunity, attended meeting, settled payment, refund and eventual renewal. Count one business consistently across reschedules and repeated form fills. Compare equally mature cohorts and include variable delivery or data costs before making a margin claim.

[PostHog’s revenue guide](https://posthog.com/docs/revenue-analytics/start-here) shows two ways to attach revenue, integrating a source such as Stripe or recording revenue events. [Outfunnel’s earlier attribution exercise](https://outfunnel.com/tracking-b2b-lead-sources/) asks customers where they discovered the company and compares the answers with tracked signups. [Ad platforms](demand/paid.md) can accept downstream events under different identity and timing rules. A reported conversion is evidence of a match under those rules. Measuring incremental sales also requires a credible comparison with what would have happened without the intervention.
