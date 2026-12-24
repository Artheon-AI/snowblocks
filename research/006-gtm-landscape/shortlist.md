# Which products to walk through next?

[Study overview](README.md) · [Customer journeys](journeys.md) · [Product index](index.md) · 16 December 2026

**Start with HighLevel and HubSpot on the same returning buyer.** Then compare a connected outbound stack, a standalone automation and two ways of getting back to interrupted work. The seven choices maximize what a walkthrough could resolve. They are recommendations for research, with no accounts accessed or products selected for adoption.

Use the same fictional service company throughout. A buyer requested a quote last quarter. Their employer now has two possible projects and another employee has an active conversation. The buyer comes back, moves a meeting and eventually pays a deposit. The owner is away for a day. Who takes the next action, what stops automatically, and where does the owner find the explanation on return?

## 1 · HighLevel

**Why first.** [The lead trace](suites/highlevel.md) and [agency comparison](suites/agencies.md) span lead ads, shared conversations, calendars, opportunities, invoicing and the reuse of workflows across client accounts. This is the broadest way to see how much an operator inherits and how much they configure.

**Journey.** Compare a blank account with a populated one. Submit the same buyer twice, assign them, reply, book and reschedule while a reminder is waiting. Mark a no-show, rebook and take a test deposit. Compare a partial refund inside the suite with one at the gateway.

**Still open.** Does a reschedule preserve the appointment ID and move the old reminder? Which messages stop, which deal changes, and can a restricted rep find a lead if assignment fails? What must be reconnected after copying the setup?

**Access.** Agency admin, two disposable sub-accounts, a restricted rep, test calendar and mailbox, test-mode gateway and controlled recipients. A test Meta page adds native lead ads. A form alone covers the rest. Reserve [Founder](https://www.gohighlevel.com/pricing) for the separate resale and markup questions. No live charges or client snapshot pushes are needed.

## 2 · HubSpot

**Why paired.** A [CRM-led suite](suites/crm-suites.md) offers the same customer journey with separate marketing, seller and service permissions. The [booking evidence](engagement/booking.md) suggests that which rep booked a meeting can change the outcome.

**Journey.** Requalify the existing contact, assign a task and enroll them in a sequence. Compare a booking with the enrolling rep against a calendar booking with a colleague. Reschedule, hand an inquiry to support and inspect the deal and campaign after payment.

**Still open.** Can a seller find the repeat inquiry without a new lead? Is the next email still queued, who owns an unanswered service handoff, and which report credits the original event? Distinguish an unavailable action from one hidden by role.

**Access.** A test portal with two users, connected test inboxes and calendars, and [assigned Sales or Service seats on Professional or Enterprise for sequences](https://knowledge.hubspot.com/sequences/enroll-contacts-in-a-sequence). Use a test help desk for the handoff. [Campaign association and revenue attribution](demand/partners.md) require different entitlements. Only include the dedicated won-revenue attribution report with Marketing Hub Enterprise. A Salesforce sandbox would extend the returning-contact test, but is unnecessary for the initial comparison.

## 3 · Leadspicker

**Why here.** [Leadspicker](engagement/leadspicker.md) is the strongest match for the spoken name. It ties signal monitoring, research, multichannel sequences and replies to a separate CRM. Its two [agent connections](https://www.leadspicker.com/docs/agents/mcp) also draw different boundaries around live outreach.

**Journey.** Follow a hiring signal into a list. Exclude an existing deal, draft outreach for the second project, then add an exclusion after enrollment. Route a positive reply and a “come back next quarter” response to Attio. Compare what a member can prepare through each connector, stopping before any external send.

**Still open.** Which lookups cost credits before exclusion? Can a queued step survive the new exclusion? What happens when the same reply reaches a native rule and a webhook, or the replying person has two candidate records?

**Access.** A non-production organization, admin and second member, small credit allowance, isolated mailbox with controlled replies, and an authorized [Attio test connection](https://www.leadspicker.com/docs/integrations/attio). Keep live social accounts disconnected. If reply events cannot be simulated, leave those steps unobserved.

## 4 · Attio

**Why a separate walkthrough.** On the other side of that handoff, [Attio can hold a pipeline as list entries or deals](lifecycle/relationships.md). Its [published operating account](journeys.md) shows when it routes to a person, runs research or sends an event elsewhere. This gives a concrete test of what the CRM contributes on its own.

**Journey.** Open the reply task as the seller. Reconcile one buyer, two deals and a second contact. Record an event RSVP, leave one deal quiet, then change a required field through the UI, a workflow and the [CRM’s own MCP connection](https://docs.attio.com/mcp/overview). Compare records and history after a rejected change.

**Still open.** Does company activity hide a stale project? Do role restrictions and validation errors reach the outside client? Can a seller see which contact, deal and campaign prompted the task without asking the administrator?

**Access.** Test workspace with Deals enabled, two roles, test mail and calendar history, a small [workflow allowance](https://attio.com/help/reference/workspace-settings-billing/manage-workspace-and-seat-credits) and Pro or above for [Rules](https://attio.com/encore). A synthetic event suffices to study routing. Reproducing the published event integration would require additional services and custom work.

## 5 · n8n

**Why independent.** [Managed and self-hosted workflows](automation/builders.md), [human approvals](automation/durable.md) and [remote starts](automation/remote.md) intersect here. This test remains valuable with any CRM.

**Journey.** Run a small non-sending qualification job through the UI, on a schedule and from an authorized remote client. Include duplicates, an empty result and a temporary provider failure. Disconnect, return by execution ID and compare the actual destination with the run log. Repeat with 10,000 synthetic rows and simulated lookup costs only after the small run is understood. Test a waiting approval separately because the production MCP execution tool excludes that case.

**Still open.** Can a person on a phone establish which version started and which rows need attention after losing the reply? What prevents repeated writes? Would the next operator see and repair a failed connection?

**Access.** A disposable instance, test owner, synthetic inputs and a test destination. [Community Edition](https://docs.n8n.io/hosting/community-edition-features/) suffices for individual operation. Shared credentials and workflow sharing need an appropriate edition. Mobile dispatch additionally needs an authorized remote endpoint, an eligible Claude account and a phone. Keep paid inference optional. The documented ChatGPT custom-server comparison is on the web.

## 6 · Linear

**Why include a product outside sales.** [Linear, Slack and Discord](work/attention.md) divide identity, inboxes and recurring work differently. Linear puts an assigned issue, recurring issue and priority notification close enough to test whether clearing one changes the others.

**Journey.** Schedule a recurring account review. While preparing the next one, switch workspaces from a phone notification. Have another member change the original issue, then return on desktop. Compare the next recurrence with the current issue and its unread status.

**Still open.** Which selection, draft, filters and unread state survive? Does [Priority](https://linear.app/changelog/2026-09-03-priority-inbox) surface the changed commitment? Can the owner distinguish work completed by someone else from a notification they merely cleared?

**Access.** Two [test workspaces](https://linear.app/docs/workspaces), a second member, seeded issues and desktop and mobile clients. A guest comparison would require Business or Enterprise. It is optional.

## 7 · Wavebox

**Why it adds a different test.** Linear owns the work item. [Wavebox](work/switching.md) manages the account that opens it. Its routing rules and [Missed view after focus time](https://wavebox.io/changelog/stable/1) offer a direct way to examine the gap between a correct link and a useful return.

**Journey.** Use two test identities on the same service. Start a draft for one, mute interruptions, follow a redirected link for the other, resume from Missed and restart the app. Check whose account is active before any write.

**Still open.** Does the link reopen the exact item, land in a different account or merely open the app? Can someone recover an unsaved draft and tell which missed items have already been handled elsewhere?

**Access.** Desktop installation with two isolated test sessions and a trial or [plan](https://wavebox.io/pricing) exposing Focus Mode and routing. No personal browser import or AI access to real tabs is necessary.

## What would change the order?

- If the uncertainty is primarily **the price and quality of a repeatable list**, [Clay and Apollo](data/enrichment.md) become the first comparison. For this pass, Leadspicker plus Attio lets a single reply cross a real product boundary and n8n isolates repeat execution. Individual data providers and senders can wait for their own studies.
- If the decisive question becomes **autonomous selling**, [Day AI or Monaco](suites/ai-sales.md) would move up. Campaign permissions in one and practitioner-led deployment in the other make a generic trial a poor proxy for their advertised work.
- If **client delivery** is the unresolved part, [HoneyBook or Odoo](lifecycle/cash.md) would expose more about contracts and project start than a second acquisition suite. If **conversation overload** dominates, [Slack and Discord](work/attention.md) offer a better comparison than another routing tool.
- For a **managed automation** comparison, [Make and Zapier](automation/builders.md) expose different charges and recovery controls. The first test prioritizes following one accepted job across a disconnect on an independently operated instance.

These are future comparisons. The public study stops before account setup, signed-in browsing or capture.
