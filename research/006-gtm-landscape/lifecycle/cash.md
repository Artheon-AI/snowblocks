# Proposal to cash: signature, deposit, failure, reconciliation and kickoff

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter follows one engagement from accepted proposal to the start of delivery in three kinds of stack used by founders and small agencies:

- **Stitched:** PandaDoc for the proposal and signature, Stripe for money, a separate project tool for delivery, joined by webhooks or Zapier.
- **Bundled client-flow suites:** HoneyBook, Dubsado and Bonsai, which keep proposal, contract, invoice, payment and client portal in one product.
- **ERP or professional services automation (PSA):** Odoo, where the quotation becomes a sales order, an invoice and a project, and Productive, an agency PSA.

Sources were read on 16 December 2026. Material from 16 September to 16 December 2026 came first, then from 16 June onward, then older pages where they are still the current documentation. Many help articles show "Updated today" or no date, so a page's refresh date says little about when the behavior shipped. Where an event date differs from a refresh date, both are given.

Evidence labels used below:

- **Documented:** the vendor's current help, API or pricing page says so.
- **Announced:** a vendor blog, changelog or press release says so. Rollout may be staged.
- **Operator-reported:** a named user, forum answer or complaint says so.
- **Inference:** my reading across sources.
- **Unknown:** not settled by public material.
- **Plan-specific:** depends on the paid tier.

## The chain at a glance

| Step | Stitched (PandaDoc + Stripe + project tool) | Bundled suites (HoneyBook, Dubsado, Bonsai) | ERP or PSA (Odoo, Productive) |
|---|---|---|---|
| Proposal and signature | PandaDoc document with a "Collect payment" step after signing | One "Smart File" (HoneyBook) or proposal plus contract (Dubsado, Bonsai) | Odoo quotation with "Accept & Sign". Productive proposal on a Deal |
| Deposit | Stripe Checkout inside the document. Status moves to "Waiting for payment", then "Paid" | Payment schedule on the invoice. Autopay optional or required | Odoo "Accept & Pay" or a down-payment invoice. Productive has no documented deposit object |
| Failed payment | Stripe retry rules and Stripe emails. PandaDoc shows the document as unpaid | Each suite has its own rules. Dubsado cancels autopay on any failure | Odoo payment provider status. Ledger handles the receivable |
| Ledger | Stripe payout into Xero or QuickBooks, matched by charge ID | One-way sync to QuickBooks or Xero, with fees as expenses | The ERP is the ledger |
| Kickoff | Webhook (`document.paid`, `invoice.paid`) → Zapier or n8n → project template | Workflow or automation in the suite. The suite's own project view | Service product creates a project or task when the order is confirmed |
| Client portal | PandaDoc document link plus Stripe hosted invoice page | Branded portal per client | Odoo customer portal. Productive shares proposals by link |

**Inference:** the bundled suites win on one link for the client and one status for the owner. The stitched stack wins on payment flexibility and the ledger. The ERP route is the only one where "signed", "paid" and "project exists" are the same record. Every route has at least one gap where a human decides whether work may start.

## Route 1: PandaDoc, Stripe and a project tool

### Signature, then payment, in one document

PandaDoc's Stripe article, dated 26 August 2026, describes the newer workflow builder ([Stripe payments in PandaDoc](https://support.pandadoc.com/hc/en-us/articles/360017806894-Stripe)) **(documented)**:

1. In a template, the sender adds **+ Add step → Collect payment** and assigns a payer role. If several payers are assigned, the document becomes Paid when any one of them pays.
2. The amount is **Custom** or **Auto**. Auto takes the total from the quote blocks.
3. **Payment type** is One-time, Recurring or Installments. **Due date** defaults to "Upon document signing", with Net 7 to Net 60 or a custom date as options.
4. The recipient signs and selects **Finish**. The document moves to **Waiting for payment**. The recipient selects **Pay**. After a successful charge the document moves to **Paid**, and both sides get a confirmation email.
5. Optional: **Create Invoice in Stripe** generates a Stripe invoice when the document is completed and paid. Stripe does not email that invoice unless the sender also turns on automatic sending of finalized invoices in Stripe's billing settings.

Limits in the same article **(documented)**:

- Stripe invoicing works only with the **Dynamic** payment method and one payer. It does not work if a secondary method such as PayPal is enabled.
- If the payer already exists in Stripe with the same email, PandaDoc creates a **new** Stripe customer and does not reuse the saved payment method. Data mapping is the suggested workaround. **Inference:** duplicate customer records make later reconciliation and dunning harder.
- Real-time payments, cash vouchers, push bank transfers and buy now, pay later are not supported.
- A failed payment may briefly show the payer a $1 charge.
- One PandaDoc workspace connects to one Stripe account. Disconnecting a Stripe account from one workspace disconnects it from all of them.
- Any user can switch test mode on or off, whatever their role.
- The article lists Installments as a payment type. Its note on storing payment details also says "We currently don't support pre-payments or installments". The two statements are hard to reconcile from the page. **Unknown** without a live account.

**Plan conflict.** The help article lists Starter, Business and Enterprise and says Starter can use only Stripe. The March 2026 product post says PandaDoc is "bringing full payments functionality to Starter and Free plans via Stripe" ([March 2026](https://www.pandadoc.com/blog/whats-new-in-pandadoc-march-2026/)). The current [pricing page](https://www.pandadoc.com/pricing/) still marks **Collect payments** as excluded on Free and Starter. It lists Starter at $19 per seat per month billed annually and Business at $49. An October 2026 comparison by a competing contract vendor also read the pricing page that way ([fynk](https://fynk.com/en/blog/pandadoc-starter-plan/)). **Plan-specific, unresolved.** Only a Starter workspace would settle it.

### Stripe as the money layer

When a team skips PandaDoc payments and invoices from Stripe directly, these rules apply:

- **Price.** Stripe Invoicing charges 0.4% per paid invoice on Starter and 0.5% on Plus, on top of payment fees. Quotes need Plus ([pricing](https://stripe.com/invoicing/pricing)) **(documented)**.
- **Quotes.** An accepted quote becomes an invoice, a subscription or a subscription schedule. "Accepted quotes don't generate contracts." A one-off quote produces a draft invoice with `auto_advance` false, so someone must finalize it ([quotes](https://docs.stripe.com/quotes)) **(documented)**.
- **Contracts.** Stripe's billing Contracts API, versioned `2026-11-18.preview`, models negotiated terms and finalizes the first invoice when a contract is activated. It is in private preview. Dashboard editing works only in sandboxes ([contracts](https://docs.stripe.com/billing/contracts)) **(documented, preview)**. It covers billing terms only. Signature still lives elsewhere.
- **Partial payments.** An invoice counts as paid only when `amount_remaining` is 0. Once it has open or paid payments, it cannot be voided or edited ([partial payments](https://docs.stripe.com/invoicing/partial-payments)) **(documented)**. **Inference:** a deposit recorded as a partial payment locks the invoice. Scope changes then need a credit note or a new invoice.
- **Link expiry.** Hosted invoice URLs expire 30 days after the due date. A customer who opens an old link lands on a recovery page ([hosted invoice page](https://docs.stripe.com/invoicing/hosted-invoice-page)) **(documented)**. Proposal tools that embed these links in old emails inherit this behavior.

### Kickoff: the handoff nobody owns

PandaDoc's webhook `document_state_changed` includes `document.completed` and `document.paid` ([webhooks](https://developers.pandadoc.com/reference/on-document-status-change)) **(documented)**. Stripe emits `invoice.paid` and `invoice.payment_failed`. Practitioner guides from 2026 describe the same chain: signed or paid → welcome email → Drive folder → CRM stage → Slack channel → project from a template in Asana, monday.com or ClickUp → kickoff invite ([Kuboid](https://www.kuboid.in/blog/how-to-automate-agency-client-onboarding/), [Built with Agents](https://www.builtwithagents.ai/blog/client-onboarding-automation-agency)) **(operator-reported, consultant blogs)**. Two warnings recur in these guides:

- A CRM stage alone does not prove work may start. The trigger should check the signature and the payment explicitly.
- Webhooks are delivered more than once, so a run should record what it created. Otherwise it may create duplicate projects or channels.

**Inference:** this stack has no single owner of "ready to start". The rule lives in a Zap or n8n flow that nobody reviews after it is built.

## Route 2: bundled client-flow suites

### HoneyBook

**Where it runs.** HoneyBook serves the US, Canada and, since July 2026, the UK and Australia ([July 2026](https://www.honeybook.com/blog/product-updates-july-2026)) **(announced)**.

**Plans and fees.** The [pricing page](https://www.honeybook.com/pricing) **(documented, plan-specific)**:

- **Prices.** Starter, Essentials and Premium appear at $29, $49 and $109 per month billed yearly, with promotional figures beside them.
- **Starter** includes invoices, payments, proposals, contracts and the client portal.
- **Essentials** adds automations, the scheduler and the QuickBooks Online integration.
- **Fees.** Instant deposit costs 1%. Bank transfer (ACH) costs 1.5%.
- **Card rate.** The page shows two card rates: "2.9% + 25¢" in the plan table and "starts at 2.7% + 10¢" in the fee section. Portico, a competing onboarding vendor, noticed the same split in August 2026 ([Portico review](https://www.portico.run/blog/post/honeybook-review)).

**Autopay** ([autopay](https://help.honeybook.com/en/articles/2209040-faq-payments)) **(documented)**:

- When a client opts in, the first payment is charged immediately, "even if the due date is in the future".
- Later installments run daily from 11:00 UTC.
- Autopay cannot be required when only one unpaid payment is left. It is unavailable when Affirm buy now, pay later is on.

**What blocks a client from paying** ([troubleshooting](https://help.honeybook.com/en/articles/6399179-troubleshooting-client-payments)) **(documented)**:

- Unapproved edits to the file. The client must approve and possibly re-sign first.
- An expired file.
- An earlier ACH payment still processing. The next installment cannot be paid until it clears, usually 7 to 8 business days, and may show as Overdue in the meantime.
- A milestone payment the owner has not released with **Request Payment**.
- Owners cannot enter card details for a client. Money received elsewhere is marked paid by editing the payment schedule.

**Failed autopay.** The help pages do not state a retry rule. In a 2024 forum answer, a HoneyBook help-center agent said a failed autopay shows Overdue, the client gets an email, and "Autopay will retry after 24 hours if the credit card info they've submitted is valid" ([community](https://community.honeybook.com/money-talk-143/auto-pay-2531)) **(operator-reported by vendor staff, older)**. Current behavior is **unknown**.

**Disputes.** ACH disputes "can't" be contested. The amount is recovered from the account. For card disputes, the disputed amount is withheld from future payments, and the bank takes 60 to 90 days to decide ([disputes](https://help.honeybook.com/en/articles/2921590)) **(documented)**.

**Changes from July to November 2026** **(announced)**:

- **September** ([September 2026](https://www.honeybook.com/blog/product-updates-september-2026), posted 8 October):
  - pass processing fees to clients
  - "After previous charge" due dates for chained installments
  - read-only **Preview client portal** as a specific client sees it
  - completion dates on files, which set when they lock
  - automatic contact tags when a contract is signed or a payment is made
  - marking a project **booked** manually with "No contract, signature, or payment required"
- **October** ([October 2026](https://www.honeybook.com/blog/product-updates-october-2026), posted 17 November):
  - a **security deposit hold**, where the client saves a card and HoneyBook places a hold shortly before the event
  - a Meetings tab in the client portal
  - **MyCo**, an assistant that texts the owner "with the next step ready"
- **August** ([August 2026](https://www.honeybook.com/blog/product-updates-august-2026), posted 8 September):
  - the MCP connector for Claude and ChatGPT
  - "Sign to reserve session", which requires a signed contract before a session is booked

**Inference:** HoneyBook added two opposite controls in two months. One loosens the gate ("mark as booked" without signature or payment). The other tightens it (sign to reserve, card hold).

**QuickBooks sync.** HoneyBook's [QuickBooks integration collection](https://help.honeybook.com/en/collections/1496955-quickbooks-integration) returned HTTP 401 to direct requests on 16 December, and its article URLs returned 401 or 404. Search snippets of HoneyBook's own articles say:

- The sync is one-way into QuickBooks Online.
- Fees post as expenses, and the deposit shows gross, fee and net.
- Payments made before the integration date do not sync.
- The QuickBooks invoice date defaults to the sync date, which can cause "no match" in bank feeds.

**Documented according to search snippets, not verified on the page. Access gap.**

**A past incident.** On 28 August 2025, a payments incident delayed payouts and sent duplicate "paid" notifications. The status page listed "Payments duplicating in QuickBooks" as a side effect still being fixed ([status](https://status.honeybook.com/incident/714343)) **(documented, older)**.

### Dubsado

**Plans.** Starter costs $335 a year and Premier $525. Invoicing, payment plans and client portals are on both ([pricing](https://www.dubsado.com/pricing)) **(documented)**. Payments run through Dubsado Payments, built on Stripe, or through Square or PayPal.

**Autopay.** Dubsado's autopay article, dated 26 October 2026, is the most explicit failure model in this study ([autopay](https://help.dubsado.com/en/articles/15000567-autopay-on-payment-plans)) **(documented)**.

- **Prerequisites:**
  - a card processor (Dubsado Payments also supports ACH)
  - two or more installments
  - a resolved due date on every installment
  - no more than one overdue installment
- **PayPal bypass.** Clients can bypass "Required" autopay by paying with PayPal. The article advises not connecting PayPal if autopay must be enforced.
- **What cancels autopay:**
  - a declined charge
  - a later ACH failure
  - switching or disconnecting the processor, which cancels every enrollment in the workspace
  - closing the invoice
  - a proposal or flow applying a new payment-plan template
  - removing the plan
- **Emails.** A declined charge sends **Autopay Failed**. An ACH failure after processing sends **Autopay Cancelled**.
- **Re-enrollment.** The client must re-enroll on the public invoice. "You cannot enroll on their behalf."
- **Required autopay** blocks custom partial payments and tips.

**Failed payments in general.** Dubsado's article of 14 July 2026 separates **declined** payments (contact the client to retry) from **blocked** payments (add the payment to Stripe's allow list, then retry manually) ([failed payments](https://help.dubsado.com/en/articles/15920620-why-did-my-client-s-payment-fail)) **(documented)**. It describes no automatic retry.

**ACH costs.** ACH through Dubsado Payments costs 0.8% capped at $5. A failed debit costs $4, a dispute $15, and the weekly ACH limit is $20,000 ([ACH](https://help.dubsado.com/en/articles/15920630-accepting-us-bank-ach-payments-with-dubsado-payments)) **(documented)**.

**Rebuild.** Dubsado spent the second half of 2026 bringing version 3.0 up to parity with 2.0. The 7 August changelog fixed several bugs in the money chain ([August 7](https://updates.dubsado.com/154008-changelog-august-7-2026)) **(announced)**:

- "Manually logged payments now sync to your accounting integration". Before, only edited payments synced.
- Editing an invoice soon after recording a payment no longer wiped the payment.
- An uploaded signed PDF contract now triggers "X days after contract signed" due dates.
- The "Autopay cancelled" email now reaches clients.

On 6 November the warning for installments that do not add up to the invoice total returned ([updates](https://updates.dubsado.com/)) **(announced)**. **Inference:** a 3.0 user in mid-2026 could have had books and schedules drift without any error shown.

### Bonsai (a Zoom company)

**Plans.** Bonsai's [pricing](https://www.hellobonsai.com/pricing) puts invoices and payments, proposals and contracts, and the client portal on **Essentials** at $19 per user per month billed annually. Basic costs $9. Premium ($29) and Elite ($49) add reporting and team features **(documented, plan-specific)**.

**The chain.** Zoom describes it this way: accepted proposals fill contracts, logged hours fill invoices, and "Signed agreements unlock portal access". Payment runs through Stripe or PayPal ([Zoom blog, 22 April 2026](https://www.zoom.com/en/blog/how-bonsai-replaces-the-freelancer-tech-stack/)) **(announced, vendor)**.

**MCP documentation.** The clearest public view of Bonsai's states is its MCP reference ([Bonsai MCP docs](https://docs.hellobonsai.com/)) **(documented, beta)**:

- Document status includes "signed but waiting on its upfront payment". Bonsai models the deposit gate as a document state.
- `create_doc` drafts from a template and "is never sent". A human sends it.
- `destroy_invoice` cancels a sent invoice so "its payment link stops working". Paid invoices are refused.
- `stop_invoice_recurrence` stops a subscription from charging the card on file.
- Payment and report tools are "planned for later milestones".

Bonsai's help center refused automated access (HTTP 403), so its failed-payment and payout-hold articles were not read. **Access gap.**

## Route 3: ERP and PSA

### Odoo 19: one record from quote to project

- **Quote confirmation.** Odoo 19 Sales can require an online signature, an online payment, or both before a quotation is confirmed. In the customer portal the client chooses **Accept & Sign**, then pays through a published payment provider. The salesperson is notified, and the quotation becomes a sales order ([signature](https://www.odoo.com/documentation/19.0/applications/sales/sales/sales_quotations/get_signature_to_validate.html), [payment](https://www.odoo.com/documentation/19.0/applications/sales/sales/sales_quotations/get_paid_to_validate.html)) **(documented)**.
- **Down payments.** A down payment is a separate invoice from the confirmed order, set as a percentage or a fixed amount. A 100% down payment still requires a final invoice ([down payments](https://www.odoo.com/documentation/19.0/applications/sales/sales/invoicing/down_payment.html)) **(documented)**.
- **Projects from orders.** A service product's **Create on Order** field creates a Project, a Project and Task, or a Task when the order is confirmed. It can use a project template. With the **Based on Milestones** policy, completing a milestone in Project updates the delivered quantity so that milestone can be invoiced ([milestones](https://www.odoo.com/documentation/19.0/applications/sales/sales/invoicing/milestone.html)) **(documented)**.

**Unknown:** the Odoo 19 online-payment page no longer shows the partial-percentage field that older versions described. Whether a portal deposit can be a percentage in 19.0 needs a test database.

**Inference:** in Odoo the project exists because the order was confirmed, and the order was confirmed because the client signed and paid. Kickoff needs no external rule. The cost is ERP setup and an accounting-first user interface, which this study did not assess.

### Productive: a PSA pipeline that stops short of payment

Productive's 2026 releases moved the agency deal record closer to billing:

- **2 July:** retainer Deals create a recurring Budget when won ([July 2026](https://productive.io/product-update/july-2026/)).
- **6 October:** proposals can be uploaded as PDFs and signed by the client, who can also decline with a reason. Proposal links can require email verification, expire or carry a password. Invoice payments created in NetSuite sync back ([what's new](https://productive.io/whats-new)).
- **2 December:** the AI Assistant can run on triggers with the user's permissions. Agents can send email. Admins can set organization-wide AI instructions such as "Always send a preview before you post a comment" (same page).

All of these are **announced**. No deposit or card-collection step on a proposal appeared in its public changelog. **Unknown** whether one exists.

## Where failure handling differs

| Event | PandaDoc + Stripe | HoneyBook | Dubsado | Odoo |
|---|---|---|---|---|
| Card declined at signing | Document stays "Waiting for payment" **(documented)** | Client retries. Possible new card-entry flow **(documented)** | Client and owner emailed. Owner coordinates a retry **(documented)** | Order stays a quotation until paid **(inference)** |
| Scheduled installment declined | Stripe Smart Retries: up to 8 tries in 2 weeks by default for new accounts. No retry after a hard decline ([retries](https://docs.stripe.com/billing/revenue-recovery/smart-retries)) **(documented)** | Shows Overdue. Retry after 24 h per a 2024 staff answer **(operator-reported)** | Autopay cancelled. Client must re-enroll **(documented)** | Depends on the payment provider **(unknown)** |
| ACH fails after "succeeded" | Stripe opens a dispute. Settlement takes up to 4 business days ([ACH](https://docs.stripe.com/payments/ach-direct-debit)) **(documented)** | ACH dispute is final and recovered from the account **(documented)** | Autopay Cancelled email, $4 failure fee **(documented)** | Ledger reversal **(inference)** |
| Client changes the deal after paying | Stripe invoice with payments cannot be edited or voided **(documented)** | Edits need client approval before the next payment **(documented)** | Editing a plan keeps autopay. Applying a new template cancels it **(documented)** | New order line or credit note **(inference)** |

**Inference:** HoneyBook and Dubsado treat a failed deposit as a client-experience problem, with emails and re-enrollment. Stripe treats it as a recovery problem, with retries and dunning. Neither model tells the delivery team to pause work. In every stack, that signal has to be built.

## Reconciliation into the ledger

- **Stripe into Xero.** Xero matches a payout's transactions to invoices by Stripe charge ID (`ch_`). Automatic reconciliation needs an automatic payout schedule and one Stripe account per Xero organization ([Stripe support](https://support.stripe.com/questions/payouts-and-reconciliation-with-xero-and-stripe)). With manual payouts, Stripe "can't identify which transactions are included in each payout" ([payout reconciliation](https://docs.stripe.com/payouts/reconciliation)) **(documented)**.
- **Xero JAX.** Xero is rolling out automatic bank reconciliation with JAX, its AI agent, globally in beta ([Xero blog](https://blog.xero.com/product-updates/automatic-bank-reconciliation-jax-beta/)) **(announced, no rollout date on the page)**.
- **Suites into QuickBooks or Xero.** HoneyBook's QuickBooks sync and Dubsado's sync both post the processor's net payout, with fees as separate lines. Both had sync gaps in the last 18 months: HoneyBook's August 2025 duplicate payments and Dubsado's manual-payment gap fixed in August 2026 **(documented)**.

**Inference:** the suite is the processor, so the bank sees one payout per batch from HoneyBook or Stripe. Matching depends on the suite's sync being complete.

The deeper treatment of Czech variable-symbol matching, Fakturoid and ABRA Flexi is in the sibling study's [money chapter](../../001-market-landscape/blocks/money.md).

## Client portals

- **HoneyBook.** In 2026 the portal gained a preview as a specific client sees it and a Meetings tab **(announced)**.
- **Dubsado.** The portal is on both plans. An August fix kept the saved password when portal access is turned off **(announced)**.
- **Bonsai.** Portal access is tied to a signed agreement, per Zoom's description **(announced)**.
- **Odoo.** The customer portal is where quotations are signed and paid **(documented)**.
- **Stitched stack.** The client holds a PandaDoc link and a Stripe hosted invoice page, which expires 30 days after the due date **(documented)**.

**Inference:** in the stitched stack the client sees two or three branded surfaces. Portal-only products such as Copilot sell a layer to unify them. Copilot's current pricing could not be read, and third-party figures conflict, so it is not assessed here.

## AI and agents, June to December 2026

| Product | What shipped | What an agent may do | Evidence |
|---|---|---|---|
| HoneyBook | MCP connector, verified in Claude's directory on 19 August 2026 ([launch](https://pros.honeybook.com/blog/introducing-the-honeybook-mcp-ask-claude-about-your-pipeline-invoices-and-contracts)). ChatGPT added by September. MyCo assistant in October | Launch post: "build a proposal, invoice or contract", "publish it for a client", "raise a standalone payment request". Help article: read invoices, payment plans and contracts, then "create projects and edit project details" ([data use](https://help.honeybook.com/en/articles/15686224-honeybook-claude-how-your-data-is-used)). "There's no preview and no undo" ([about](https://help.honeybook.com/en/articles/16380921-about-the-honeybook-connector)) | Announced and documented. The two scopes disagree |
| Bonsai | Official MCP server, beta, announced 25 June 2026 ([Zoom](https://news.zoom.com/bonsai-by-zoom-mcp-connector/)) | 60 tools. Drafts documents but never sends them. Creates and cancels invoices. No payment tools yet | Documented |
| PandaDoc | MCP server since September 2025. Claude and ChatGPT access on all plans "for a limited time" (pricing page) | Read, create and update documents and templates ([MCP docs](https://developers.pandadoc.com/docs/model-context-protocol)). No payment tools found | Documented |
| Productive | AI Assistant triggers and agent email, 2 December 2026 | Runs workflows with user permissions | Announced |
| QuickBooks | Payments Agent drafts reminders for approval ([help](https://quickbooks.intuit.com/learn-support/en-us/help-article/intuit-assist/get-started-payments-agent/L5y4ix9cA_US_en_US)) | Intuit claims customers are paid days faster, with figures that differ across its own pages | Vendor claims, page not fetched directly |

HoneyBook's launch post says early members "used it mainly to reconcile their own records, finding delivered-but-unbilled work, stale leads and mislabeled clients" **(announced, vendor-reported)**.

**Inference:** the first real agent job in this lifecycle is finding gaps between what was signed, delivered and billed. That job needs read access across the whole lifecycle more than it needs write access.

## Operator stories and friction

- **Double charge.** A photographer who moved from HoneyBook to Dubsado wrote that HoneyBook "charged one of my clients twice because they let her pay manually even though the autopay payment had already gone through", which led to a bank dispute. Open invoices had to be rebuilt by hand in Dubsado ([A. Toler Photo](https://www.atolerphoto.com/blog/switching-from-honeybook-to-dubsado), published February 2025, updated July 2026) **(operator-reported)**.
- **Fund holds.** BBB complaints describe funds held over a mismatch between an EIN (US tax ID) and the business name, and accounts locked during chargebacks. HoneyBook's public replies attribute these to processor verification and industry practice (BBB complaint pages, seen through search because the site refused direct access). Portico counts 17 complaints over three years and calls them "minority events" **(operator-reported, competitor summary)**.
- **Price and bloat.** In April 2026 a freelancer-turned-builder wrote that "HoneyBook hiked prices 89%" and that Dubsado "setup specialists" charge $500 to $3,500. He built a $12 tool with LLM proposals and a day-3, day-7, day-14 overdue chaser ([DEV](https://dev.to/alexlaguardia/three-freelancer-tools-died-in-two-months-i-built-the-replacement-4dbe)) **(operator-reported, self-promotional, figures unverified)**.
- **Kickoff rule.** Consultant guides advise gating kickoff on payment as well as signature and recording webhook runs to avoid duplicate projects (see Route 1) **(operator-reported)**.

Reddit refused automated access (HTTP 403), and no Hacker News threads matched. Independent community evidence is thinner than vendor material. **Access gap.**

## Adoption, enthusiasm and prominence

- **Adoption.** No vendor in this chapter published active-user or payment-volume figures in the window. Review counts are the only units found: Dubsado had 4.3 out of 5 from 76 G2 reviews (mid-2026, search snippet). Portico cited HoneyBook at 4.7 out of 5 from 683 reviews, platform unnamed (August 2026). Bonsai's pricing page cites one 50-person agency, Zabal Media, claiming $150,000 a year in savings **(vendor case)**.
- **Enthusiasm.** Reviews praise one-place client flow and criticize setup time, the mobile apps and price rises.
- **Prominence.** Launch coverage concentrated on MCP connectors (HoneyBook, Bonsai) and HoneyBook's expansion to the UK and Australia.

None of these measures how many businesses gate kickoff on a deposit.

## What account access would settle

- **PandaDoc Starter.** Whether Starter can collect payments today, and whether Installments works with the Stripe step.
- **HoneyBook.** Current retry behavior after a failed autopay, and whether the MCP connector can actually publish files and raise payment requests, or only edit projects.
- **Bonsai.** Payment-failure handling, payout holds, and whether an unpaid "signed but waiting on its upfront payment" document blocks the portal or project creation.
- **Odoo 19.** Whether a portal deposit can be a percentage, and how a failed provider payment shows on the quotation.
- **Productive.** Whether a proposal can collect a deposit.
- **Dubsado.** Whether 3.0 accounts still produce schedule or sync drift after the August and November fixes. A test with a declined card and a returned ACH debit would show it.
- **Ledgers.** For each suite, a month of real payouts reconciled in QuickBooks or Xero, to measure how many need manual matching.
