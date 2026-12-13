# Agency delivery block: from won deal to invoice

[Market survey](../README.md) · [CRM](crm.md) · [Client training](client-learning.md) · [Billing and reconciliation](money.md)

Research date: 13 December 2026. Scope: how Productive, Teamwork.com, Basecamp and ManyRequests carry one client engagement from a won deal through intake, kickoff, capacity planning, time, change requests, client portal access, approvals, retainer rollover, profitability and the invoicing handoff. Open-source peers (Kimai, solidtime, Invoice Ninja, Leantime, Worklenz) are covered where their code explains a behavior.

Method. Facts come from vendor help centers, pricing pages, API docs and source code read on the research date. Help-center "last updated" dates are given where the page shows an absolute date. Many Productive articles show only a relative date ("Updated over 3 weeks ago"), and those are marked "relative date". Pricing pages carry no date. Labels:

- **[Anecdote]**: a single practitioner's account, dated, not independently checked.
- **[Inference]**: our reading of documented behavior, not a vendor statement.
- **[Unknown]**: not found in the sources read.
- **[Conflict]**: the vendor's own pages disagree.

Capterra and G2 returned HTTP 403 to automated reads, so their review text is not used. Practitioner material comes from Trustpilot, GitHub issues, Hacker News and vendor community pages. Leads from X were used only for discovery and are summarized briefly at the end.

## At a glance

| | Productive | Teamwork.com | Basecamp | ManyRequests |
|---|---|---|---|---|
| Core unit | Budget (services, time, expenses, bookings) attached to a project; deal is the budget's "origin deal" | Project with one active budget and tasks | Project ("bucket") with tools: to-dos, card table, docs, messages | Request, created from a purchased service |
| Where a sale starts | Native CRM deal with pipeline stages | HubSpot/Salesforce integrations; "Turn CRM pipeline into tentative projects" on Optimize | No sales object | Checkout or order form, which creates the client account and optionally a request |
| Client access | Client Collaborator / Client Lead permission sets; budget view toggle | Free "client user" licence, 5 active projects max | "Work with clients" per project; per-item visibility | Branded portal, unlimited clients |
| Capacity | Resource Planner with placeholders and pre-sale bookings | Workload Planner (Accelerate), Resource Schedule with placeholders (Optimize) | Lineup timeline only, no hours | Workload management (Pro) |
| Retainer rollover | Ultimate plan; approved billable hours, surplus or deficit | Two checkboxes, add unspent / subtract overspent | None | Per time-based service; indefinite or N months |
| Invoicing | Native invoices, recurring drafts, sync to 9 accounting systems | Basic invoices (Accelerate), export to Xero / QuickBooks | None | Native, via the agency's Stripe; accounting tools only through Zapier |
| List price | Essential $10–12, Professional $25–29 per user/mo; Ultimate on request ([pricing](https://www.productive.io/pricing/)) | Basics $9.99, Accelerate $24.99 per user/mo yearly; Optimize on request ([pricing](https://www.teamwork.com/projects-pricing/)) | $29 to $199/mo flat by user cap ([pricing](https://basecamp.com/pricing)) | Core $39, Pro $99, Scale $559/mo ([pricing](https://www.manyrequests.com/pricing)) |

These are four different shapes of tool. Productive and Teamwork are professional services automation (PSA) tools, where a budget is the financial core and tasks hang off it. Basecamp is a communication and to-do tool with a client visibility layer, and it stops at time logging. ManyRequests is a productized-service portal where the client buys first and the work follows, so "won deal" and "payment" are the same event.

## The handoff chain

Each stage passes one object to the next. The table shows which object carries the engagement at each stage, and where the chain breaks.

| Stage | Productive | Teamwork.com | Basecamp | ManyRequests |
|---|---|---|---|---|
| Won deal | Deal → budget (origin deal link) | External CRM → project (manual or integration) | None | Order → client account + stock (+ draft request) |
| Intake | Deal services become budget services | Form → task in a chosen list | Message or to-do posted by client | Service request form |
| Kickoff | Project template / budget template | Project template with budget type | Project template ("Remember client visibility") | Service definition sets form, limits, statuses |
| Capacity | Bookings on services | Allocations / task estimates | Lineup bars (dates only) | Workload view |
| Time | Approved time = recognized revenue | Billable flag, timesheet approvals (Optimize) | Timesheet entries, no billable flag | Timer on request, optional approval |
| Change | Add or move services; new budget | Edit budget or end and add new | [Unknown] | New purchase or top-up |
| Approval | [Unknown] for deliverables | Proofs with approvers | `Client::Approval` (Clientside) | Annotation, then "Mark as completed" |
| Invoice | Budget → invoice → accounting sync | Invoice from time logs → Xero/QuickBooks | Out of product | Stripe invoice, CSV export |

The breaks matter more than the features. In Basecamp the chain ends at the timesheet CSV. In ManyRequests the chain starts at checkout, so a negotiated deal must be turned into a service or order form first. In Teamwork the sale happens elsewhere. Productive is the only one of the four with a native object at every stage, and even there a project created from a won deal is not linked to the deal unless someone links it.

## Workflow trace

### 1. Won deal

**Productive** treats winning as the moment a deal becomes a budget. A deal can be marked won five ways: the **Won** button by the stage bar, a Won-type stage in the stage dropdown, the Stage field in table layout, dragging to a Won column in board layout, or a bulk **Stage** action. All need the **Close deals** permission. After winning, the user picks one of four paths: a new project with a budget built from the deal's services, a budget on an existing project for the same client, a standalone budget, or "just mark the deal as won" ([winning a deal](https://help.productive.io/en/articles/2179570-winning-a-deal), relative date). The user also chooses whether time entries, expenses and future bookings move from the deal to the budget. The deal's time approval settings, tracking restrictions and custom cost rates become the budget's settings ([deals and budgets](https://help.productive.io/en/articles/9819347-understanding-the-link-between-deals-and-budgets), relative date).

Two links do not happen automatically. A project created from a won deal starts with an empty Deals tab. Someone has to open the deal sidebar, click **Assign to project** and **Save deal** ([adding a deal to a project](https://help.productive.io/en/articles/10722098-adding-a-deal-to-a-project), relative date). A duplicated budget does not keep the origin deal either. The origin deal can be changed later from the budget sidebar (**Assign to another deal**), but only to a won deal of the same client.

Pre-sale work is tracked on the deal itself. Time logged on a deal can be approved but is never billable until the deal is won and the entries move to a budget ([time in deals](https://intercom.help/productive/en/articles/12382868-time-tracking-and-approval-in-deals), relative date). Pipeline stages with **Resourcing** turned on allow people to be booked before the sale closes ([Resource Planner](https://help.productive.io/en/articles/2179625-what-is-the-resource-planner), 12 Nov 2026).

**Teamwork.com** has no native deal object in Projects. Its pricing page lists HubSpot from Accelerate and Salesforce from Optimize, and "Turn CRM pipeline into tentative projects" and "Create quotes" on Optimize ([pricing](https://www.teamwork.com/projects-pricing/)). Tentative projects appear in the Resource Schedule, so pipeline work can be modeled as capacity before it is won ([schedule introduction](https://support.teamwork.com/projects/schedule/schedule-introduction), last modified 14 Oct 2026). [Unknown]: how the HubSpot or Salesforce integration maps a won deal to a project, budget or template.

**Basecamp** has no sales object. A won deal becomes a project when someone creates one, usually from a template (step 3).

**ManyRequests** has no proposal, contract or e-signature feature among the 98 features it lists. DocuSign appears only "Via Zapier" ([features](https://www.manyrequests.com/features), [integrations](https://www.manyrequests.com/integrations)). Its CRM page tells agencies to "keep your sales CRM and connect it with Zapier" for leads and deals ([CRM](https://www.manyrequests.com/crm)). The sale closes when a client pays at checkout, on a service payment link or on an order form. When a new client pays by card, "their account is created and they are logged in" ([client requests](https://help.manyrequests.com/en/articles/9531636-how-can-my-clients-submit-requests)). An order form can either "Add services purchased to client stock" or also "create a request", which opens a draft request titled with the form title and invoice number ([order forms](https://help.manyrequests.com/en/articles/6260571-how-to-use-custom-order-forms)). With manual payment (bank transfer) the client gets nothing until someone clicks **Mark as paid** on the pending invoice, which takes effect "immediately, with no confirmation step" ([manual payments](https://help.manyrequests.com/en/articles/9655600-how-to-manage-manual-payments), 16 Oct 2026).

### 2. Intake

**ManyRequests** puts intake on each service. A service's "Request form" step adds fields with **Add item** and shows or hides them with a **Conditions** tab ([one-off service](https://help.manyrequests.com/en/articles/5440480-how-to-create-a-one-off-service), 16 Oct 2026). Order forms take short answer, paragraph, file upload, single and multiple selection, date, and rich text with image. Answers are saved as properties on the client organization, so intake data outlives the request ([order forms](https://help.manyrequests.com/en/articles/6260571-how-to-use-custom-order-forms)). Clients file a request from **Requests > Create Request**, by email (setting "Create requests via email"), as Kanban cards, or at checkout ("Require request submission at checkout") ([client requests](https://help.manyrequests.com/en/articles/9531636-how-can-my-clients-submit-requests)). Since 23 Nov 2026, an order form with **Collect payment** turned off works as a free onboarding form ([changelog](https://feedback.manyrequests.com/changelog)).

**Teamwork.com** Forms create a task in the list named under "Send responses to", defaulting to the Inbox list. A form holds up to 150 questions and can be Public (anyone with the link) or Private (logged-in users). Logic is tiered by plan: none on Basics, if/then on Accelerate, if/and/or/then on Optimize and Enterprise. Auto-complete and add-subtask triggers do not run on form-created tasks ([forms](https://support.teamwork.com/projects/forms/creating-forms-on-your-projects), last modified 14 Oct 2026). [Conflict]: the same article ties form branding to the legacy Grow and Scale plans.

**Productive** intake is the deal. The services on the deal become the budget's services when it is won, so scope is captured as priced line items before delivery starts ([winning a deal](https://help.productive.io/en/articles/2179570-winning-a-deal)). [Unknown]: a client-facing request form in Productive.

**Basecamp** has no form object. Clients post messages, to-dos and files in projects where they have access ([what clients can see](https://5.basecamp-help.com/article/1082-what-clients-can-see-and-do), 1 Dec 2026).

### 3. Kickoff and templates

**Basecamp** templates carry client visibility. A template is created from **View Templates > New Template**, and the **Work with clients** switch is turned on in it. Each item is private by default. To expose one, click **Change** in the blue bar and choose **Allow the client to see this too**. An existing project can be saved with **Save as a project template** and **Remember client visibility** ([client access on templates](https://updates.37signals.com/post/new-in-basecamp-client-access-on-templates), 7 Feb 2025). Projects created from templates have **Work with clients** on by default ([working with clients](https://5.basecamp-help.com/article/1081-working-with-clients), 10 Jul 2026). [Conflict]: pricing says "project and to-do list templates", while the help index says "a project, to-do list, or card table setup".

**Teamwork.com** templates set the budget type at creation ("No budget", "Fixed fee", "Time & materials", "Retainer"), along with company and people. Items can be assigned only to template members. Time logs, Gantt and chat channels do not copy. The Free plan gets 2 custom templates and paid plans are unlimited ([project templates](https://support.teamwork.com/projects/project-templates/creating-project-templates), last modified 14 Oct 2026).

**Productive** has budget templates and project templates in its Budgets collection ([Budgets collection](https://help.productive.io/en/collections/38802-budgets)), but kickoff usually starts from the won deal. For retainers, the win wizard's Step 4 "Recurrence setup" inherits the period and count from the deal, auto-calculates the end date, and offers **Copy PO number on each occurrence** and **Copy expenses on each occurrence** before **Create budget** generates one budget per period ([winning a retainer deal](https://help.productive.io/en/articles/15009943-winning-a-retainer-deal), relative date).

**ManyRequests** does kickoff at the service level. The service decides the form, price, recurring period, and limits such as **Max concurrent requests** and **Max number of requests per month** ([active requests](https://help.manyrequests.com/en/articles/9074367-how-to-manage-the-max-number-of-active-requests), 16 Oct 2026).

### 4. Capacity

| | Planning object | Future-hire stand-ins | Pre-sale capacity | Time off | Plan |
|---|---|---|---|---|---|
| Productive | Booking on a service or task (tasks must link to a service) | Placeholders | Bookings on deals in stages with Resourcing on | "By Absence" layout | Resource planning on Essential ([pricing](https://www.productive.io/pricing/)) |
| Teamwork.com | Task estimates (Workload); allocations (Schedule) | Placeholders (Schedule) | Tentative projects | Unavailable time; public holidays on Optimize | Workload on Accelerate, Schedule on Optimize ([compare plans](https://support.teamwork.com/projects/subscription/compare-teamwork-plans), 22 Oct 2026) |
| Basecamp | Project start and end dates on Lineup | None | None | None | All plans |
| ManyRequests | Assigned requests | None | None | [Unknown] | Workload management on Pro |

Productive's Resource Planner sits in the **Resourcing** tab with four layouts: By Person, By Project, By Budget/Deal and By Absence. Future bookings carry revenue (booked hours times price), so the planner is also a revenue forecast ([Resource Planner](https://help.productive.io/en/articles/2179625-what-is-the-resource-planner), 12 Nov 2026; [revenue recognition](https://help.productive.io/en/articles/6842336-understanding-revenue-recognition-in-productive), relative date). One technical constraint follows: bookings cannot be placed on future recurring budgets that have not been generated yet, so planning a retainer months ahead means triggering occurrences early ([recurring budgets](https://help.productive.io/en/articles/2179582-recurring-budgets), 7 May 2026).

Teamwork documents its formulas. Capacity remaining = length of day − (unavailable time + allocated hours). Allocation usage % = logged time ÷ allocated hours. Potential revenue = Σ(user billable rate × billable allocated hours) ([schedule introduction](https://support.teamwork.com/projects/schedule/schedule-introduction)). The Workload Planner computes capacity as working hours minus unavailable time, with filters "Include logged time in remaining capacity" and "Include completed tasks in planner", an "Unplanned tasks" tray and a right-click "Split capacity" ([workload planner](https://support.teamwork.com/projects/workload/using-the-workload-planner), 14 Oct 2026). [Conflict]: compare-plans puts public holidays and time off on Optimize, while Accelerate's Workload Planner subtracts unavailable time.

Basecamp's Lineup is a "rolling 13-week timeline with 6 weeks in the past, the current week, and 6 weeks ahead". Projects appear as bars only if they have dates, avatars show who is working on current projects, and only owners and admins can **Add marker** ([Lineup](https://5.basecamp-help.com/article/1164-lineup), 15 Jul 2026). It has no hours, allocation or utilization.

### 5. Time

| | Billable flag | Approval | What approval changes | Lock |
|---|---|---|---|---|
| Productive | Service-level (billable vs non-billable services) | Org switch **Settings > Time Tracking > Time Approval**; per-budget policy | Only approved time is "recognized and billable" and counts toward budget usage; clients see time only after approval | Locked financial periods block moving services ([moving services](https://help.productive.io/en/articles/10693799-moving-services-between-deals-and-budgets)) |
| Teamwork.com | Per entry, all plans | Weekly or monthly timesheet approval on Optimize | [Unknown] beyond approval status | Time logs added to an invoice cannot be edited unless removed from it ([adding an invoice](https://support.teamwork.com/projects/billing/adding-an-invoice), 8 Oct 2026) |
| Basecamp | None in the API fields | None | n/a | Deleted entries "cannot be recovered" ([timesheets API](https://github.com/basecamp/bc-api/blob/master/sections/timesheets.md)) |
| ManyRequests | Billable / non-billable | "Require approval for team time before it's billed" | Approved billable hours draw down retainer hours | [Unknown] |

**Productive** approvers can be the budget owner, the submitter's manager, the project manager or named people, with "Any of the listed approvers", "All listed approvers" or "No approval needed". One rejection is enough when several approvers are set. Today's entries reach the approval inbox the next day. Approvers can approve, request changes, edit date, service, description and hours, view timer logs, or delete ([time approval in budgets](https://help.productive.io/en/articles/2179577-time-approval-in-budgets), 4 Nov 2026). Reusable policies live in **Settings > Budget > Time & Expenses approval policies > Add Approval Policy** and are on Ultimate only ([approval policies](https://help.productive.io/en/articles/11401418-setting-up-time-and-expenses-approval-policies), 9 Nov 2026). Turning approval on after time was logged marks the existing entries approved, so earlier unreviewed time becomes billable at once.

**Teamwork.com** time comes from timers, tasks, projects or mobile and lands in **Time > My timesheet**, with "Copy last week" and "Auto populate" ([my timesheet](https://support.teamwork.com/projects/time-tracking/my-timesheet), 8 Oct 2026). Timesheets are on Accelerate and approvals on Optimize ([compare plans](https://support.teamwork.com/projects/subscription/compare-teamwork-plans)).

**Basecamp** Timesheet launched on 26 June 2024 as an add-on. A green timer appears on to-dos, cards and docs, and hours are typed as "2:30" or "2.5". Reports sit under **Activity > Timesheets** with a CSV download. "Clients don't have access to Timesheet" ([Timesheet](https://updates.37signals.com/post/new-in-basecamp-timesheet)). The API requires `person_id` to be "a non-client member of the project", and the report endpoint `GET /reports/timesheet.json` is not paginated ([timesheets API](https://github.com/basecamp/bc-api/blob/master/sections/timesheets.md)). [Conflict]: the 2024 post prices Timesheet at $50/month or includes it in Pro Unlimited, while the current pricing page includes time tracking in Pro Plus and above, lists it in some lower-tier bullets but not others, and shows no add-on price ([pricing](https://basecamp.com/pricing)).

**ManyRequests** puts a timer on each request, with rounding rules, a **Pending approval** report, and approval reminders "Every weekday, Every Monday or Never" ([time tracking](https://www.manyrequests.com/agency-time-tracking-software), [changelog](https://feedback.manyrequests.com/changelog) 7 Oct 2026). Hubstaff syncs natively ([integrations](https://www.manyrequests.com/integrations)).

### 6. Change requests

None of the four has a named change-order object with its own approval step. Scope changes are represented in other ways:

- **Productive**: add services to an existing budget, add a new budget to the same project, or move a service. **Move service** carries time, expenses and bookings with the service. It is blocked from won or lost deals, from delivered or invoiced budgets, from locked financial periods and from templates. Moving to an internal budget makes the service non-billable, and moving to a budget in another currency changes the symbol but not the amount. Unapproved time moved into a budget without approval is auto-approved and recognized ([moving services](https://help.productive.io/en/articles/10693799-moving-services-between-deals-and-budgets), relative date). After a retainer is won, "the recurring budget is the source of truth for contract changes", not the deal ([retainer deals](https://intercom.help/productive/en/articles/14998906-retainer-deals), relative date). [Unknown]: budget version history.
- **Teamwork.com**: edit the budget in place ("Edit budget") or "End current budget" and add another. Overlapping budgets are not allowed. For retainers, the amount and end date can be edited, but changing budget type, time-log basis, period, start date or rollover settings means deleting and recreating the budget ([retainer budgets](https://support.teamwork.com/projects/project-budgets/retainer-budgets), 6 Oct 2026; [budgets introduction](https://support.teamwork.com/projects/project-budgets/project-budgets-introduction), 6 Oct 2026). "Delete budget" removes it from reports and invoices.
- **ManyRequests**: a change is a new purchase. Clients buy an add-on through an order form or top up hours from a balance card with a **Top-up** button. The team can also **Add hours** or **Remove hours** on the organization's **Time entries** tab ([time-based services](https://help.manyrequests.com/en/articles/8644781-how-to-create-time-based-services), 16 Oct 2026).
- **Basecamp**: [Unknown]. No scope, budget or change object exists. [Inference]: a change request would live as a message or to-do and its pricing outside Basecamp.

[Inference]: across all four, the client's agreement to a change is not recorded on the same object as the price change. In Productive the client never sees a "pending service" state. In Teamwork a budget edit has no client sign-off. In ManyRequests the payment itself is the sign-off.

### 7. Client portal permissions

**Basecamp** has the most granular visibility model, and it is documented item by item ([what clients can see](https://5.basecamp-help.com/article/1082-what-clients-can-see-and-do), 1 Dec 2026):

- Set per item: messages, individual schedule events, to-do lists, card tables, check-in questions, and docs, uploads and Google Docs at the root of Docs & Files.
- Inherited: to-dos from their list, cards from their card table, check-in answers from the question, comments from the item, and items in a folder from the folder.
- All-or-nothing tools: Chat, Forwards and folders.
- While an item is "Our team only", clients cannot be @mentioned or subscribed.
- Clients cannot see visibility flags, share items publicly, see Hill Charts, use loose to-dos, create projects, add people, administer projects, or be made admins.

Removing a client takes effect immediately and sends no notice. Removing the last client of a company turns client-visible items back to private ([working with clients](https://5.basecamp-help.com/article/1081-working-with-clients), 10 Jul 2026). The API enforces inheritance: `PUT /recordings/2/client_visibility.json` returns `403 Forbidden` on to-dos and cards, which take their parent's visibility ([client visibility API](https://github.com/basecamp/bc-api/blob/master/sections/client_visibility.md)). Clients cannot use any webhook endpoint. On billing, the pricing FAQ says "every person you add is counted" toward the plan's user cap, with no exception for clients ([pricing](https://basecamp.com/pricing)). [Conflict]: a separate Basecamp landing page (basecamp.com/profg) was summarized in search results as offering a $15 per-user plan with free clients and guests; we did not open it.

**Productive** client access is about budgets. Setup: invite the client, add them to the project, then in **CRM > Contacts > Info** set **Permission set** to **Client Lead** and click **Update person**. Since mid-August 2026 the client sets are named **Client Collaborator** (formerly Client Staff) and **Client Lead** (formerly Client Manager) ([client access to budgets](https://help.productive.io/en/articles/2179616-giving-clients-access-to-budgets-and-timesheets), relative date). Each budget has a **Client can view this budget** toggle, with a default under **Settings > Budget > Client access**, and a **View as a client** preview. A client sees three tabs: Services, Time and Expenses. They see billable time, quantity, price and budget used, and they never see profit, margin, invoicing or rates ([what a client can see](https://help.productive.io/en/articles/2179670-what-can-a-client-see-on-a-budget), 1 Oct 2026). On Essential, clients "can only view projects and tasks". Budget and time visibility needs Professional or Ultimate. [Conflict]: the same article lists "Billable time" under both "can see" and "cannot see".

**Teamwork.com** client users hold a free licence on Basics and above, belong only to client companies, and can be on up to 5 active projects ([license types](https://support.teamwork.com/projects/subscription/license-types), 6 Oct 2026). They can create and edit items, complete tasks, upload files and comment. They cannot create forms, view project profitability, manage members or be project administrators. At site level they get My work and My timesheet but not Reports, Resourcing or People ([client users](https://support.teamwork.com/projects/people/working-with-client-users), 14 Oct 2026). "View Time Log" is a prerequisite for "View Project Budget" and "View Hourly Rates" ([user permissions](https://support.teamwork.com/projects/people/understanding-user-permissions-and-access), 14 Oct 2026). [Conflict]: the client-users page says clients cannot view profitability, while the fixed-fee budget article says client users holding all three budget permissions can create fixed-fee budgets ([fixed-fee budgets](https://support.teamwork.com/projects/project-budgets/fixed-fee-budgets), 22 Jul 2026).

**ManyRequests** is a portal first. Clients see requests, messages, files, invoices and payments ([white-label portal](https://www.manyrequests.com/white-label-client-portal)). An **Hours** page appears only when **Client access to time tracking** is on ([time-based services](https://help.manyrequests.com/en/articles/8644781-how-to-create-time-based-services)). Internal comments are hidden from clients "in the request, in emails or in notifications" and do not trigger status automations ([internal comments](https://help.manyrequests.com/en/articles/9469892-how-to-add-internal-comments), 16 Oct 2026). Clients see a service only if they bought it, received it through an order form or manual payment, or it is a default service. Team members can **log in as client** ([CRM](https://www.manyrequests.com/crm)). Since 11 Nov 2026, admins can require two-factor authentication separately for team members and for clients under **Settings → Portal → Advanced**. Since 2 Nov 2026, clients can connect their own AI assistants through the portal's MCP server, off by default ([changelog](https://feedback.manyrequests.com/changelog)).

### 8. Approvals and proofing

**Teamwork.com Proofs** separate "Can review" (view and comment, the default) from "Can approve" (also request changes and approve). A proof is "In review", "Needs changes" or "Approved", and it is approved only when every approver signs off. "Needs changes" and "Approve" are disabled until a new version is uploaded. External invitees get a **View proof** email link and need no Teamwork account ([review and approve proofs](https://support.teamwork.com/projects/proofing/review-and-approve-proofs), 6 Oct 2026). Supported files are PDF, DOC/DOCX, PPT/PPTX, JPEG and PNG up to 105MB. Link proofs (Google Docs, Figma) have no annotations, download or fit-to-screen ([create a proof](https://support.teamwork.com/projects/proofing/create-a-proof)). Monthly active proofs are 5 on Free, 20 on Basics and unlimited from Accelerate ([pricing](https://www.teamwork.com/projects-pricing/)). [Conflict]: the create-a-proof article, last modified 12 Jun 2024, still shows legacy tier limits.

**ManyRequests** proofing covers images, PDFs (pinned comments) and video (timestamped comments). Each upload is a new version, and comments are Active or Resolved. On sign-off, "the request moves to Completed, the client can leave a review and, for subscription clients, the next request in their queue can start automatically" ([design feedback](https://www.manyrequests.com/design-feedback-software)). A 4- or 5-star review can prompt an optional tip, added 30 Oct 2026 ([changelog](https://feedback.manyrequests.com/changelog)). [Inference]: approving a deliverable and closing the request are the same click, so "approved but more work owed" has no separate state.

**Basecamp** client approvals live in the API as `Client::Approval` under a `Client::Board` titled "The Clientside", with `approval_status` (`pending`, `approved`), an `approver` of type `Client`, `due_on` and per-response `approved` values ([client approvals API](https://github.com/basecamp/bc-api/blob/master/sections/client_approvals.md)). The API docs describe the Clientside as separate from "the newer way to work with clients in Basecamp 5", which is per-item visibility. Webhooks emit `Client::Approval::Response` ([webhooks](https://github.com/basecamp/bc-api/blob/master/sections/webhooks.md)). [Unknown]: whether Basecamp 5's interface still exposes Clientside approvals to new projects.

**Productive**: [Unknown] for deliverable approval. Its approval system covers time and expenses, not client sign-off on work.

### 9. Retainer rollover

| | Unit | What rolls | Limits | Plan |
|---|---|---|---|---|
| Productive | Hours on recurring budgets | Surplus or deficit of approved billable hours (client budgets); worked hours (internal budgets) | Fixed and T&M; non-billable services excluded; does not raise a T&M cap; does not change invoicing | Ultimate ([rollover](https://help.productive.io/en/articles/9902502-retainer-hours-rollover), 9 Nov 2026) |
| Teamwork.com | Money or time per period | "Add unspent hours to next period's budget"; "Subtract overspent hours from next period's budget" | Monthly or quarterly; one active budget per project | Time retainers on Accelerate, money retainers on Optimize ([pricing](https://www.teamwork.com/projects-pricing/)) |
| ManyRequests | Hours on time-based services | Unused hours | "Hours roll over indefinitely" or for a set number of months; balance can go negative | All plans ([time-based services](https://help.manyrequests.com/en/articles/8644781-how-to-create-time-based-services)) |
| Basecamp | None | n/a | n/a | n/a |

Productive's worked example shows the mechanics. In a 40-hour month with 30 approved hours, the client is invoiced 40 and 10 hours roll forward, so the next month has 50. If 60 hours are worked, 40 are invoiced and the 30-hour overrun carries as a negative "Rolled over time" figure. The column can be edited by hand. **Recalculate rolled over time** rebuilds it from approved billable time, wipes manual edits except on the first budget, and is unavailable once the series is Finished. Unchecking rollover deletes all rollover data ([rollover](https://help.productive.io/en/articles/9902502-retainer-hours-rollover)). [Inference]: because rollover reads approved time, late approvals change past balances, which is why the recalculate button exists. Recurring budgets themselves are on Professional and Ultimate, so a Professional account can run retainers without rollover ([recurring budgets](https://help.productive.io/en/articles/2179582-recurring-budgets)).

Teamwork uses the word "hours" in its rollover checkboxes even for money retainers. Its history chart shows Total, Used, Added, Subtracted, Average and Default. The "default billable rate" option warns that it bulk-updates everyone's billable rate on the project ([retainer budgets](https://support.teamwork.com/projects/project-budgets/retainer-budgets)).

In ManyRequests, hours from one-off time-based services never expire. Recurring hours expire by default unless **Allow unused hours to roll over** is on, and months count from the end of the period the hours were bought for. Billable entries deduct when logged, or when approved if approval is on ([time-based services](https://help.manyrequests.com/en/articles/8644781-how-to-create-time-based-services)). Credit-based services also exist, with a credits report. [Unknown]: whether credits roll over.

### 10. Profitability

**Productive** builds revenue from a budget's financial items. Approved time is tracked time × service price, future bookings are booked time × price, and approved billable expenses count at their billable amount. Fixed services can be recognized on a single date or as time and expenses are approved. Non-billable services carry only cost ([revenue recognition](https://help.productive.io/en/articles/6842336-understanding-revenue-recognition-in-productive)). "Overhead calculation", "Revenue forecasting" and "Scenario Builder" are Ultimate features, and advanced reports are on Professional ([pricing](https://www.productive.io/pricing/)). [Unknown]: the cost-side formula (salaries, cost rates, overhead allocation); the articles read confirm custom cost rates exist but do not define them.

**Teamwork.com** resolves billable rates in the order project rate, client role rate, role rate, user rate. Cost always comes from the user's site-wide cost rate ([user rates](https://support.teamwork.com/projects/billing/working-with-user-rates), 22 Jul 2026). Time logged by a user without a cost rate is "essentially treated as free", which inflates margin silently ([fixed-fee budgets](https://support.teamwork.com/projects/project-budgets/fixed-fee-budgets)). The permissions article warns that profitability views can reveal an individual's cost rate, for example 8 hours against $800 implies $100/hour ([project permissions](https://support.teamwork.com/projects/project-people/setting-user-permissions-on-a-project), 6 Oct 2026). Profitability reports and the AI profitability forecaster are on Optimize.

**ManyRequests** reports revenue, subscriptions, credits, response time and reviews on every plan ([reporting](https://www.manyrequests.com/reporting)). Its marketing says "Know which clients are profitable", but no page read defines a margin or cost input. [Unknown]: profitability method.

**Basecamp**: none.

### 11. Invoicing handoff

**Productive** can create invoice drafts automatically from recurring budgets. The feature's URL slug still ends in "beta" ([automatic invoice drafts](https://help.productive.io/en/articles/11867552-automatically-create-invoice-drafts-from-recurring-budgets-beta), 11 Jun 2026). The template fixes the invoice number, PO number, Bill To/From, Pay To and Subject. It sets the creation date relative to budget start or end, with "Move to next Monday" or "Keep weekend date". Line items come from an invoicing method (for example "Invoice 50% of the total budget") and a grouping (for example "Group line items by: Service"). Manual line items cannot be added, there is no preview, and standard Automations "always invoice full budget amounts". The Accounting Integrations collection lists Xero, QuickBooks, Exact, Visma e-conomic, Fortnox, Sage Intacct, Sage Accounting, Twinfield and NetSuite, plus "Invoice Payment Sync from Xero, QuickBooks, Exact or Visma E-conomic" ([accounting integrations](https://help.productive.io/en/collections/8856214-accounting-integrations)). [Inference]: payment status flows back from those four, but we did not read the sync article.

**Teamwork.com** invoices are created under **Finance > Invoices > Add Invoice**, as either "Price will be based on time and expenses" or "Invoice has a fixed price". Items are added with "Add unbilled time" or "Add expense", and the billable total is hours × the user's billable rate. With QuickBooks Online on, a zero-value invoice is created in both systems and an external invoice number field appears ([adding an invoice](https://support.teamwork.com/projects/billing/adding-an-invoice)). Xero is enabled site-wide under **Apps and integrations**, then per project under **Settings > Integrations > Xero Invoicing**, and invoices export to Xero Online ([Xero](https://support.teamwork.com/projects/addons-and-integrations/enabling-the-xero-integration), 6 Oct 2026). Accelerate has "Basic invoices". Margin, tax and discounts are on Optimize.

**ManyRequests** sends invoices through the agency's own Stripe account at 0% platform fee. Recurring invoices go out and charge automatically. When an invoice holds several plan lines, each becomes its own subscription on payment (11 Nov 2026) ([pricing](https://www.manyrequests.com/pricing), [changelog](https://feedback.manyrequests.com/changelog)). QuickBooks and Xero connect only "Via Zapier", and the accountant gets a CSV export ([integrations](https://www.manyrequests.com/integrations)).

**Basecamp** has no invoicing. The handoff is the Timesheet CSV or the `GET /reports/timesheet.json` endpoint.

## Plan and platform boundaries

These are the places a workflow above stops at a plan line.

| Capability | Productive | Teamwork.com | ManyRequests | Basecamp |
|---|---|---|---|---|
| Recurring budgets / retainers | Professional | Time: Accelerate; money: Optimize | All plans | n/a |
| Rollover | Ultimate | With retainers | All plans | n/a |
| Approval policies | Ultimate (billable time approvals on Professional) | Timesheet approvals: Optimize | All plans | n/a |
| Client budget visibility | Professional | Permission-based | Hours page toggle | n/a |
| Resource scheduling with placeholders | Essential | Optimize | n/a | n/a |
| Webhooks | Ultimate | [Unknown] | Pro [Conflict: one card says Scale] | All plans |
| Minimum seats | 3 (pricing FAQ summary) | Basics 3, Accelerate 5 | 2 included on Core | Plan caps of 3 to unlimited users |
| Clients billed | No (pricing FAQ summary) | Free licence, 5 active projects | Never counted as seats | Count toward user cap |

Sources: [Productive pricing](https://www.productive.io/pricing/), [Teamwork pricing](https://www.teamwork.com/projects-pricing/) and [compare plans](https://support.teamwork.com/projects/subscription/compare-teamwork-plans), [ManyRequests pricing](https://www.manyrequests.com/pricing), [Basecamp pricing](https://basecamp.com/pricing).

Pricing details and their problems:

- **Productive**: Essential shows $10 and $12 with billing labels that the extracted page text reverses, and the "total for 10 users" figures do not equal price × 10. Professional is $29 monthly or $25 yearly. Ultimate is "Let's talk". A Notetaker add-on runs from 10 free hours up to $300/month for 1,000 hours (from the page summary, not verbatim).
- **Teamwork.com**: Basics $9.99 yearly / $13.99 monthly, minimum 3 users. Accelerate $24.99 / $29.99, minimum 5. Optimize and Enterprise by contact. A third-party tracker logged an entry price cut to $9.99 on 3 Apr 2026, Accelerate capped at 600 projects on 9 Apr 2026, and the trial cut from 30 to 14 days on 11 Aug 2026 ([PricingSaaS Q2](https://pricingsaas.com/companies/teamwork/diffs/2026Q2)).
- **ManyRequests**: Core $39 monthly or $27 yearly with 2 seats. Pro $99 or $69 with 5 seats. Scale $559 with unlimited seats. [Conflict]: extra seats are "$8/mo" (Core) and "$12/mo" (Pro) on the plan cards but "$10/mo ($8 annual)" and "$14/mo ($12 annual)" in the table. The page still displayed a Cyber Week banner after its stated 4 Dec end date.
- **Basecamp**: Free (1 project, 3 users), Freelancer $29 (3 projects, 5 users), Pro $79 (8 projects, 10 users), Pro Plus $99 (12 projects, 15 users), Pro Unlimited $199/mo billed annually. [Conflict]: the FAQ on the same page says $329/month for Pro Unlimited.

## AI and agent surfaces

All four now expose their data to outside AI assistants. They differ in what runs inside the product and how it is billed.

- **Productive** lists an AI Assistant, Skills, Agents, Connectors (MCP-supported tools), Notetaker and AI visualizations. Users can "Choose between GPT, Claude, or Gemini", and AI "can only access, view, or change what users already have access to" ([Productive AI](https://productive.io/productive-ai)). AI Assistant is on Essential, Skills on Professional, and Agents and Connectors on Ultimate ([pricing](https://www.productive.io/pricing/)). Status (beta or GA) is not stated.
- **Teamwork.com** moved AI to metered credits at $0.01 each from 10 Nov 2026. Basics gets 1,000 credits a month, Accelerate 2,500 and Optimize 7,500. Monthly allowances expire at month end, and purchased packs expire after 6 months. Summaries and the task creator do not use credits. Agents, Ask AI and scheduled actions do, and they pause when credits run out, with alerts at 85% and 100% ([AI credits](https://support.teamwork.com/projects/TeamworkAI/ai-credits-overview), 20 Oct 2026). Named "AI Teammates" are Scout, Flo, Remi and Kash, and the comparison table marks Remi and Kash "coming soon". AI processing "may be processed outside the customer's designated region" until regional controls exist. A tracker records the start date slipping from September to November 2026 ([PricingSaaS W47](https://pricingsaas.com/companies/teamwork/diffs/2026W47)).
- **ManyRequests** includes an MCP server on every plan. Its "AI agents" (PM, Finance, Client support) are a setup guide that runs in the customer's own Claude or ChatGPT on a schedule and posts to Slack, Teams, email or Gmail drafts. "Your AI's own subscription is separate" ([AI agents](https://www.manyrequests.com/features/ai-agents)). Client-side MCP access is a portal setting, off by default.
- **Basecamp** runs a hosted MCP server at `https://mcp.basecamp.com/mcp`, with "Read-only access" or "Full access" chosen at connection time. It is included on every account, including Free, and comes with an official `basecamp` CLI and an Agent Skill ([Basecamp AI](https://basecamp.com/ai), undated, marked "New!"). The API now has an `Agent` personable type, and some actions return `403` with `reason: agent_not_permitted` ([bc-api](https://github.com/basecamp/bc-api)).

[Inference]: Basecamp and ManyRequests send AI work to the customer's own assistant and model bill. Teamwork meters AI inside its own plan, and Productive splits the two by tier.

## Failure and recovery catalog

| Failure | Product | What happens | Recovery |
|---|---|---|---|
| Project made from a won deal is not linked to it | Productive | Deals tab empty; deal-level reporting misses the project | **Assign to project** in the deal sidebar ([source](https://help.productive.io/en/articles/10722098-adding-a-deal-to-a-project)) |
| Approval turned on mid-project | Productive | Existing entries auto-approved and billable | Manual review; no documented undo ([source](https://help.productive.io/en/articles/2179577-time-approval-in-budgets)) |
| Late approvals skew rollover | Productive | Rolled-over balances go stale | **Recalculate rolled over time**, which wipes manual edits; unavailable once the series is Finished ([source](https://help.productive.io/en/articles/9902502-retainer-hours-rollover)) |
| Rollover turned off | Productive | All rollover data deleted | None documented |
| Wrong retainer period or rollover setting | Teamwork.com | Not editable | Delete and recreate the budget, which removes it from reports and invoices ([source](https://support.teamwork.com/projects/project-budgets/retainer-budgets)) |
| User with no cost rate | Teamwork.com | Their time costs nothing in profitability | Set a cost rate ([source](https://support.teamwork.com/projects/project-budgets/fixed-fee-budgets)) |
| Status deleted while in use | ManyRequests | "No confirmation step and no check for requests or settings that still use it" | [Unknown] ([source](https://help.manyrequests.com/en/articles/9464154-how-to-create-custom-request-statuses)) |
| Manual payment marked paid by mistake | ManyRequests | Service released immediately | [Unknown] ([source](https://help.manyrequests.com/en/articles/9655600-how-to-manage-manual-payments)) |
| Last client of a company removed | Basecamp | Client-visible items flip back to private | Re-add and reset visibility ([source](https://5.basecamp-help.com/article/1081-working-with-clients)) |
| Timesheet entry deleted | Basecamp | "Permanently deleted and cannot be recovered" | None ([source](https://github.com/basecamp/bc-api/blob/master/sections/timesheets.md)) |
| Webhook endpoint down | Basecamp | Up to 10 retries with backoff; redirects not followed | `recent_deliveries` (25) for debugging ([source](https://github.com/basecamp/bc-api/blob/master/sections/webhooks.md)) |
| Client deleted | Leantime (OSS) | Issue reports projects silently deleted, data left behind | Issue closed; fix details not read ([#4040](https://github.com/Leantime/leantime/issues/4040), 13 Nov 2026) |

## Open-source peers

None of the established open-source projects covers the whole chain. They split into time-and-billing tools and project tools. Figures were read from the GitHub API on 13 December 2026.

| Project | License | Stars | Latest release | Contributors (approx.) | Covers |
|---|---|---|---|---|---|
| [Kimai](https://github.com/kimai/kimai) | AGPL-3.0 | 5.2k | 2.74.0, 28 Nov 2026 | ~88 | Time, rates, budgets, invoices, export lock |
| [solidtime](https://github.com/solidtime-io/solidtime) | AGPL-3.0 | 9.2k | v0.24.0, 10 Dec 2026 | ~15 | Time, billable rates, projects, clients |
| [Invoice Ninja](https://github.com/invoiceninja/invoiceninja) | Elastic License 2.0 (source-available) | 10.7k | v5.14.1, 27 Nov 2026 | ~131 | Quotes, tasks, projects, invoices, client portal |
| [Leantime](https://github.com/Leantime/leantime) | AGPL-3.0 | 12.2k | v3.18.0, 13 Dec 2026 | ~212 | Projects, tasks, goals, MCP tools |
| [Worklenz](https://github.com/Worklenz/worklenz) | AGPL-3.0 | 3.3k | v3.4.6, 10 Dec 2026 | ~29 | Projects, time, client portal, quotes/invoices |
| [OpenProject](https://github.com/opf/openproject) | GPL-3.0 | 18.2k | v18.0.2, 9 Dec 2026 | n/a | Projects, time and cost reporting |

Code details that explain behavior:

- **Kimai locks invoiced time two ways.** Each timesheet has an `exported` boolean (`src/Entity/Timesheet.php`). Creating an invoice calls `markEntriesAsExported` (`src/Invoice/InvoiceService.php`). Editing an exported entry needs the `edit_exported_timesheet` role permission (`src/Voter/TimesheetVoter.php`). A separate lockdown period (`timesheet.rules.lockdown_period_start`, `lockdown_grace_period`, timezone) freezes past entries, with `lockdown_grace_timesheet` and `lockdown_override_timesheet` permissions as escape hatches (`src/Timesheet/LockdownService.php`). Rates are chosen by score: activity rate 5, project rate 3, customer rate 1, plus 1 when the rate is user-specific (`src/Timesheet/RateService.php`, `src/Entity/*Rate.php`). Budgets accept only one recurring type, `month` (`src/Entity/BudgetTrait.php`), and no rollover appears in the code. Invoice statuses are `new`, `pending`, `paid` and `canceled` (`src/Entity/Invoice.php`).
- **solidtime writes the billable rate onto each time entry.** Precedence is project member, then project, then organization member, then organization, and non-billable entries get `null` (`app/Service/BillableRateService.php`). Changing a rate runs bulk `update` queries over existing entries, so historical entries are re-priced, not snapshotted [Inference from the update queries]. The public repo defines `invoices:view/create/update` permissions (`app/Service/PermissionStore.php`), but its `extensions/` folder holds only an autoloader and manifest. [Inference]: invoicing ships as a separate extension. Third-party listings describe it as a paid feature, and a 24 Nov 2026 issue reports an invoice filename bug when self-hosting ([#1421](https://github.com/solidtime-io/solidtime/issues/1421)).
- **Invoice Ninja runs the full quote-to-invoice loop in its client portal.** A contact can approve only quotes in Draft or Sent status that are not yet invoiced and not past their valid-until date, inside a row-locked transaction when options are chosen (`app/Http/Controllers/ClientPortal/QuoteController.php`). `QuoteService::approve` converts to an invoice when the client setting `auto_convert_quote` is on, and `convertToProject` creates a project from a quote ([QuoteService.php](https://github.com/invoiceninja/invoiceninja/blob/v5-develop/app/Services/Quote/QuoteService.php)). Task rate falls back from the task to the project `task_rate`, then the client and company `default_task_rate`. A task with an `invoice_id` shows "Invoiced" (`app/Models/Task.php`). The Elastic License forbids offering it "as a hosted or managed service" to third parties.
- **Worklenz** ships a client portal with quotes and invoices, and its tracker shows the surface is young: a 9 Nov 2026 bug about project phases missing from the portal ([#916](https://github.com/Worklenz/worklenz/issues/916)), an open 11 Nov 2026 error when opening Create Invoice / Create Quote in the portal ([#931](https://github.com/Worklenz/worklenz/issues/931)), and a 27 Nov 2026 request to give team members the same reply and edit controls they have in the portal ([#1072](https://github.com/Worklenz/worklenz/issues/1072)).
- **Leantime** recent issues touch client boundaries: mentions that notify people who cannot open the project ([#4169](https://github.com/Leantime/leantime/issues/4169), 5 Dec 2026, open) and client deletion cascading to projects ([#4040](https://github.com/Leantime/leantime/issues/4040), 13 Nov 2026). It also exposes MCP tools, with an open 1 Dec 2026 issue about gaps in goal and milestone tools ([#4156](https://github.com/Leantime/leantime/issues/4156)).

## Practitioner voices

All items are **[Anecdote]** unless stated. Trustpilot reviews are self-selected and skew negative for some vendors and positive for others.

**Basecamp 5 rollout.** 37signals says "in 2026 we released the all-new Basecamp 5" ([clients page](https://basecamp.com/clients)), and a Hacker News submission of basecamp.com/5 is dated 26 May 2026 (2 points, no comments) ([HN](https://news.ycombinator.com/item?id=48282144)). Trustpilot reviews from late May to July 2026 describe the switch ([Trustpilot](https://www.trustpilot.com/review/basecamp.com)):

- A user since about 2017 (21 Jul 2026, 2 stars) says client onboarding walkthroughs grew from about 20 minutes to 60–90, and that search and moved notifications caused missed client pings.
- A reviewer (18 Jun 2026, 2 stars) says clients now run email and chat in parallel because they cannot find things. Basecamp replied that "everything... is still in the same place."
- An owner of three accounts (17 Jun 2026, 1 star) reports the account switcher moved and the calendar lost its list view without notice.
- A user (26 May 2026, 1 star) says they were exporting data to leave.
- Praise: a marketing consultant (14 Oct 2026, 5 stars) cites speed and low maintenance and drives Basecamp from a coding agent through the official CLI, while noting the lack of a Gantt view.

**Productive.** Trustpilot shows 4.3 from 32 reviews, and every in-window review is 4–5 stars ([Trustpilot](https://www.trustpilot.com/review/www.productive.io)). A US customer since 2023 (20 Oct 2026) chose it after evaluating ClickUp, Teamwork, Accelo, Wrike and Monday, and credits the QuickBooks Online link. A UK managing director (2 Sep 2026) uses it for profitability with Xero. A South African agency (22 Apr 2026) says it replaced four or five tools. Dissent in window is mild: slow mobile layout (23 Jul 2026). Earlier 2026 dissent, outside the window: task time totals going negative after an overrun (26 Feb 2026), and forecasting needing a licence for every resource (31 Jan 2026). A competitor's review, which discloses its bias, says setup "is a project, not an afternoon", per-seat pricing scales with headcount, and net revenue cannot be reported without a workaround ([Phloz](https://phloz.com/blog/productive-for-agencies-honest-review), 15 Jun 2026, updated 24 Sep 2026).

**Teamwork.com.** Trustpilot shows 3.1 from 70 reviews ([Trustpilot](https://www.trustpilot.com/review/teamwork.com)). A customer of 12+ years (5 May 2026, 4 stars) moved to ClickUp, saying budget and profit features sat behind a tier jump that would have cost over $2,000 at their size. A trial user (6 Jun 2026) planned to use it for resource planning and reports support went silent. A prospect (20 Mar 2026) describes a defensive sales call about pricing structure. Praise: a three-year user (21 Sep 2026) credits financial and resourcing insight. No independent reaction to the November 2026 AI credit change was found.

**ManyRequests.** Review sites returned 403 or held very few reviews. The vendor's own changelog (Oct–Nov 2026) is the best dated record of what changed: 2FA per audience, client MCP access, tips, free onboarding forms and per-line subscriptions ([changelog](https://feedback.manyrequests.com/changelog)). [Unknown]: independent dated operator assessments in the window.

## X discovery leads

A separate digest covers X in full. Leads there were used only to point the research above. The strongest signal was fragmentation rather than adoption of any named suite. A widely engaged agency-owner post on 27 Oct 2026 described running Trello, Notion, Slack, email and separate invoicing apps, and replies named portal products and argued that clients insist on their own tools. Smaller operator posts (Nov–Dec 2026) described home-built portals on a VPS driven by Claude's CLI, and a roughly 30-person agency running bots against Basecamp through MCP. A ManyRequests account offered free migration from SPP, ClickUp, Trello and Monday on 8 Dec 2026. No X post in the window walked through Productive or Teamwork from proposal to invoice. All of this is [Anecdote].

## Unknowns

- How Teamwork's HubSpot and Salesforce integrations turn a won deal into a project, template or budget.
- Whether Productive has a client-facing request form or deliverable approval.
- Productive's cost-side profitability formula and overhead allocation method.
- Whether Basecamp 5 still offers Clientside approvals on new projects, and the exact Basecamp 5 launch date.
- ManyRequests' default status names, full permission matrix, credit rollover rule and margin method.
- Teamwork timesheet locking after approval, and invoice statuses.
- The exact current Basecamp Timesheet price and Pro Unlimited price, given the page's own conflicts.
