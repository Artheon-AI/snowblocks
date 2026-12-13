# Business suites: Odoo, ERPNext/Frappe, Zoho One and ClickUp

[Market survey](../README.md) · [Custom apps](../experience/builders.md) · [Knowledge and search](../blocks/knowledge.md) · [Agents inside suites](suite-agents.md)

Retrieved 2026-12-13. This chapter follows four products that already sell "run the whole business in one place" to small companies, agencies and founders. Odoo and ERPNext come from ERP. Zoho One is a bundle of separately built SaaS apps under one admin panel. ClickUp is a work-management tool that has spread into chat, docs, CRM-style lists and AI agents. The chapter traces the same jobs through each: adding and removing a module, upgrading, sharing identity and records across modules, taking a deal from quote to delivery and invoice, automating steps, keeping clients apart, and choosing hosting and edition.

Method and labels:

- Facts come from vendor documentation, pricing pages, release notes and source code read on the retrieval date, with links inline. Vendor help pages rarely show a "last updated" date. Where one exists it is given.
- ClickUp's help center refuses plain browser fetches. Its articles were read through the public Zendesk Help Center API, which returns each article's `updated_at` timestamp, given below as "updated".
- Repo figures come from the GitHub API or `git ls-remote` on the retrieval date.
- **Anecdote** marks one person's report. **Inference** marks my reading of several facts together. **Unknown** marks something I looked for and could not confirm.
- X posts came from a separate discovery pass. They are leads, cited only where an independent source backs the same point, and are not quoted in full.

## At a glance

| | Odoo | ERPNext / Frappe | Zoho One | ClickUp |
|---|---|---|---|---|
| Current release | 20.0 (released September 2026; `version_info = (20, 0, 0, FINAL, 0)`) ([release notes](https://www.odoo.com/odoo-20-release-notes), [release.py](https://github.com/odoo/odoo/blob/20.0/odoo/release.py)) | v16, released 12 January 2026; v16.50 polish release 7 October 2026; latest tag seen `v16.63.0` ([announcement](https://frappe.io/blog/engineering/announcing-version-16), [v16.50](https://discuss.frappe.io/t/officially-announcing-v16-50-for-frappe-framework-erpnext-and-frappe-hr/165098)) | Rolling SaaS, no customer-visible version | 4.0 (9 December 2025), then Brain² (22 June 2026) and an AI release on 19 November 2026 ([4.0](https://clickup.com/news/clickup-4-0), [Brain²](https://clickup.com/news/brain-2-the-coming-wave), [Nov launch](https://clickup.com/news/clickup-epic-ai-release)) |
| Code | Community LGPLv3, Enterprise proprietary; `odoo/odoo` 56.5k stars, pushed 2026-12-13 ([LICENSE](https://github.com/odoo/odoo/blob/20.0/LICENSE)) | Framework MIT (11.2k stars), ERPNext GPL-3.0 (42.1k), Frappe HR GPL-3.0 (9.3k), Frappe CRM and Helpdesk AGPL-3.0 (4.1k, 3.5k); all pushed 2026-12-12 or 13 ([erpnext](https://github.com/frappe/erpnext), [frappe](https://github.com/frappe/frappe), [crm](https://github.com/frappe/crm)) | Closed | Closed |
| Where it runs | Odoo Online (SaaS), Odoo.sh (PaaS), on-premise | Self-hosted with `bench`, or Frappe Cloud | Zoho cloud only (no self-hosted edition found) | AWS, five regions ([data hosting](https://help.clickup.com/hc/en-us/articles/15999383444247-Data-hosting), updated 2026-12-09) |
| Unit of install | Module inside one database | App installed on a site (one database per site) | Zoho app provisioned to users from a Directory | ClickApp toggled per Workspace or Space |
| Agent access from outside | MCP server at `<db>/mcp`, Custom plan only ([MCP docs](https://www.odoo.com/documentation/20.0/applications/productivity/ai/mcp_server.html)) | Built-in MCP server at `/api/v2/mcp`, v16+, on by default for new sites ([MCP docs](https://docs.frappe.io/framework/guides-integration/mcp)) | Zoho MCP server announced July 2025; 2026 status unknown | Official MCP server at `mcp.clickup.com/mcp`, all plans, daily call caps ([help](https://help.clickup.com/hc/en-us/articles/33335772678423-What-is-ClickUp-MCP), updated 2026-12-09) |

## 1. Adding, replacing and removing a module

### Odoo: install pulls dependencies and can change the bill

In Odoo, an admin opens the **Apps** app, searches, and clicks **Activate** on a card. Technical modules are hidden until the admin adds the **Extra** filter. A module missing from the list appears only after developer mode and **Apps ‣ Update Apps List**. The docs warn that "adding or removing apps can significantly affect other apps in the database and modify subscription costs". They also note that installing one app can install others it depends on "even if database users do not actively use them" ([Apps and modules](https://www.odoo.com/documentation/19.0/applications/general/apps_modules.html)).

Several installs change the plan automatically. They are billing events, not only technical ones:

- Installing **Studio**, or adding a second company, moves a database from Standard to Custom ([pricing FAQ](https://www.odoo.com/pricing)). Yearly contracts get an upsell order with a 30-day limit. Monthly contracts switch at the next bill ([multi-company](https://www.odoo.com/documentation/20.0/applications/general/companies/multi_company.html)).
- Installing the **AI** app on Standard "automatically triggers an upsell to the Custom pricing plan" ([Odoo AI](https://www.odoo.com/documentation/20.0/applications/productivity/ai.html)).
- On One App Free, whatever the chosen app depends on is also free. eCommerce, for example, brings Website and Invoicing with it ([pricing FAQ](https://www.odoo.com/pricing)).

Removal is destructive. **Uninstall** opens a dialog with two lists: **Apps to Uninstall**, with a **Show All** checkbox for every dependent module, and **Documents to Delete**. The docs' warning is labeled "Danger": "Uninstalling apps also deletes their database records." Uninstalling Point of Sale also removes Restaurant and its records. Odoo's advice is to test on a duplicated database first ([Apps and modules](https://www.odoo.com/documentation/19.0/applications/general/apps_modules.html)).

On Odoo Online a duplicate is limited. **Duplicate** is on by default in a **For testing purposes** mode that disables emails, payments and deliveries. Duplicates expire after 15 days, and each database can have at most five ([Odoo Online](https://www.odoo.com/documentation/20.0/administration/odoo_online.html)).

"Replacing" a module means something different on each host:

- **Odoo Online** "is incompatible with custom modules or modules from the Odoo Apps Store" ([Odoo Online](https://www.odoo.com/documentation/20.0/administration/odoo_online.html)). The only customization there is Studio.
- **Odoo.sh** or **on-premise** is needed for custom Python modules or third-party apps, and both require the Custom plan ([pricing FAQ](https://www.odoo.com/pricing)).

**Inference:** a small team that starts on Online and later needs one marketplace module, for example a forum-recommended connector that lets Odoo 20 AI use the customer's own model keys ([forum thread](https://www.odoo.com/forum/help-1/500-00-for-500-ai-credits-330766)), has to change both plan and hosting.

### ERPNext/Frappe: apps are git repositories installed per site

Frappe draws a line between the **bench**, a directory holding code for many apps, and the **site**, one database plus config. Installing ERPNext is two commands: `bench get-app erpnext https://github.com/frappe/erpnext` clones the repo into the bench, and `bench --site site1.local install-app erpnext` creates its tables in one site ([bench commands](https://docs.frappe.io/framework/user/en/bench/bench-commands)). Frappe HR, Frappe CRM, Helpdesk and others are separate repositories installed the same way.

Uninstalling is defined in source. `bench --site <site> uninstall-app <app>` asks for confirmation: "All doctypes (including custom) and modules belonging to this app will be deleted. This site's own custom modules are kept." Unless `--no-backup` is passed, it then runs `scheduled_backup(ignore_files=True)`, a database backup without uploaded files. Next it deletes the app's sidebars, modules and DocTypes, and deletes the module definitions last, "because a re-run after a failure finds the app's remaining doctypes through these rows". `--dry-run` lists what would go ([installer.py](https://github.com/frappe/frappe/blob/version-16/frappe/installer.py), [site.py](https://github.com/frappe/frappe/blob/version-16/frappe/commands/site.py)). `bench remove-app` then removes the code from the bench ([bench commands](https://docs.frappe.io/framework/user/en/bench/bench-commands)).

On Frappe Cloud, the shared plan limits what can be added. Server Scripts are "disabled by default" from v15, and "Public shared benches DO NOT allow use of server scripts". A customer who needs them must create a private bench ([Server Script docs](https://docs.frappe.io/framework/user/en/desk/scripting/server-script)).

v16.50 changed the meaning of "app" in the UI. Navigation became "Apps > Modules > DocTypes/Reports/Workspaces/Dashboards" ([v16.50 announcement](https://discuss.frappe.io/t/officially-announcing-v16-50-for-frappe-framework-erpnext-and-frappe-hr/165098)). One integrator in the thread wrote that they were "updating all our custom apps atm to be modules in one app (just realizing that the word 'app' now has two meanings)" (**anecdote**, same thread, 9 October 2026).

### Zoho One: "adding an app" means provisioning accounts

In Zoho One, an app is added from the admin panel. The path depends on which UI the organization runs. In the One Experience UI it is the **Admin Panel** icon, then **App Management**, then **+ Add Application**, **Add Zoho Apps**, and **Add** in the **AVAILABLE TO ADD** section. The Unified UI path is **Directory ‣ Applications ‣ Add Application** ([Add a Zoho app](https://help.zoho.com/portal/en/kb/one/admin-guide/adding-apps/articles/zohoone-add-zoho-app)).

Three things happen at that step:

- **Account choice.** If the organization already has an account in that app, the admin must pick it or create a new one. The help page calls this "an irreversible choice": changing it later means contacting support.
- **Setup prerequisites.** Zoho Mail, Sites and Backstage need a domain first. FinancePlus apps need a currency.
- **Users.** The admin clicks **Add Users**, sets a role and clicks **Assign** ([Add a Zoho app](https://help.zoho.com/portal/en/kb/one/admin-guide/adding-apps/articles/zohoone-add-zoho-app)).

The overview page lists three kinds of applications: Zoho apps, Marketplace apps (Creator apps and pre-built SSO connectors), and non-Directory apps (SAML, OIDC, associated and bookmark links). For Zoho apps, adding a user from the admin panel means "an account will automatically be created in the app", and an in-app role such as CRM Administrator can be set during provisioning ([Applications overview](https://help.zoho.com/portal/en/kb/one/admin-guide/applications/adding-applications/articles/zohoone-adding-apps-overview)).

**Unknown:** neither page says what happens to an app's data when it is removed from a Zoho One organization.

### ClickUp: features are toggles, and plan limits freeze data

ClickUp has no modules to install. Features are **ClickApps** that "only Workspace owners and admins can activate or deactivate". Members can see the settings. Guests cannot ([Intro to ClickApps](https://help.clickup.com/hc/en-us/articles/6304327753111-Intro-to-ClickApps), updated 2026-12-09).

There are two places to toggle them:

- **Workspace-wide:** the **App Center**, where ClickApps can also be bulk-updated for several Spaces.
- **One Space:** the Space's ellipsis menu ‣ **ClickApps**.

Fifteen ClickApps can differ per Space, including Custom Fields, Email, Time Tracking, Sprints and Work in Progress Limits. The AI features and Super Agents need the **AI** ClickApp switched on ([Super Agents](https://help.clickup.com/hc/en-us/articles/31010910371991-What-are-Super-Agents), updated 2026-12-11).

Removal is softer than in the ERPs because plan limits stop editing instead of deleting. Free-plan "uses" of paid features "do not reset". At the limit, "data created using that feature won't be impacted", but users "won't be able to edit or add new information using the feature" until the Workspace upgrades ([Intro to pricing](https://help.clickup.com/hc/en-us/articles/10129535087383-Intro-to-pricing), updated 2026-11-16).

## 2. Upgrades and version churn

### Odoo: supported for three years, forced on Online

Odoo supports each major version for three years ([Upgrade](https://www.odoo.com/documentation/20.0/administration/upgrade.html)). On Odoo Online, upgrades are mandatory:

- A database on a **major** version (18.0, 19.0, 20.0) must upgrade every two years.
- A database on a **minor** SaaS version (19.1 to 19.4) must upgrade "a few weeks after the next version is released". Minor versions arrive about every two months.

Odoo runs a silent test upgrade of each database due for upgrade. If the test passes in under 20 minutes, the admin can trigger the real upgrade from inside the database. If the deadline passes, "an automatic upgrade to the next version will be triggered". It cannot be postponed. An open support ticket on a failed test upgrade puts it on hold. Once an upgrade runs, "it is not possible to roll back" ([Upgrade FAQ](https://www.odoo.com/documentation/20.0/administration/upgrade.html)).

The test upgrade is the main safety net, and the docs list where it differs from production:

- **Neutralized test databases.** Scheduled actions are disabled, outgoing mail goes to a fake server, payment providers and carriers are switched to test mode, and bank sync is off.
- **No filestore.** The upgrade platform receives the database "without a filestore", so the upgraded dump must be merged with the production filestore before testing.
- **Moving scripts.** Upgrade scripts change daily. A production upgrade reuses the same script version only if a successful test upgrade is no older than 5 days.
- **Throwaway tests.** "Any changes made on the upgraded test database will therefore need to be reapplied after the production upgrade."
- **Large databases.** Above 100 GB of filestore, an Odoo agent may have to trigger the upgrade, and the request can fail with "403 Forbidden: Filestore too large" ([Upgrade](https://www.odoo.com/documentation/20.0/administration/upgrade.html)).

Custom code blocks the line: "If your database contains custom modules, it cannot be upgraded until a version of your custom modules is available for the target version." On Odoo.sh, an upgraded staging branch enters "Update on commit" mode: each push restores the upgraded backup and re-runs the custom module updates. If a production upgrade fails, the platform restores the previous build automatically. The Enterprise subscription covers upgrades of standard apps, Studio customizations while Studio stays installed, and code under a maintenance contract. It does not cover "additional modules ... created in-house or by third parties, including Odoo partners" ([Upgrade, SLA section](https://www.odoo.com/documentation/20.0/administration/upgrade.html)).

Odoo 20 makes core changes that customizations feel:

- Record rules are gone, replaced by "a domain directly at the access right level" ([release notes, General](https://www.odoo.com/odoo-20-release-notes)).
- Tracking values were removed and "the tracking message is now generated on the fly" ([release notes, Technical](https://www.odoo.com/odoo-20-release-notes)).
- An integrator's post-conference review says custom modules that define their own rights or read field history "must be reviewed", and that this, "much more than the functional novelties", drives migration cost ([Nalios, 14 October 2026](https://www.nalios.com/en/blog/what-s-new-in-odoo-6/odoo-experience-2026-bilan-odoo-20-annonces-2027-211)).

Community users have no vendor upgrade service. The OCA's **OpenUpgrade** (AGPL-3.0, 1.0k stars, pushed 2026-12-12) fills the gap. It has a `20.0` branch, but its default branch is still `19.0` ([OpenUpgrade](https://github.com/OCA/OpenUpgrade)). A partner blog described 20.0 as "in its early stages" on 30 September 2026 ([Cybrosys](https://www.cybrosys.com/blog/how-to-plan-your-odoo-20-migration-from-odoo-16-17-18-or-19)). **Unknown:** how much of Odoo 20 it covers at retrieval.

### ERPNext/Frappe: long major cycles, disruptive minors

Version 16 was "our first major release in two years", shipped "after ... a one-month delay". The team says v17 "is at least two years away" ([announcement, 12 January 2026](https://frappe.io/blog/engineering/announcing-version-16)). Self-hosted updates use one command: `bench update` with no flags "will backup, pull, setup requirements, build, run patches and restart bench" ([bench commands](https://docs.frappe.io/framework/user/en/bench/bench-commands)).

The 2026 problems were mostly about navigation, not data:

- **Self-described rough edges.** Frappe's own v16.50 post admits v16 "had a lot of quality and polish issues". It says a user poll ranked UI/UX as the biggest pain "with a near consensus", and calls 16.50 a "polished v16" with "almost none" breaking changes ([v16.50, 7 October 2026](https://discuss.frappe.io/t/officially-announcing-v16-50-for-frappe-framework-erpnext-and-frappe-hr/165098)).
- **Rollbacks in the same thread (anecdotes).** One administrator wrote that 16.50 "erased" their desktop setup and was "creating so much chaos for my users we ended up rolling back". A maintainer pointed to a first-run choice between "Desktop Icons-based" and "Apps-based" layouts, kept in desktop settings. The admin switched and reported a broken desktop. Another user found `bench update --reset` still on 16.24/16.25 on launch day. Two others had just built theme apps that 16.50 overtook.
- **Extension limits.** A developer asked for "a pluggable UI architecture". Python behavior can be overridden through hooks, but on the UI side "we mostly end up patching prototypes or forking, and that breaks on upgrades".
- **Long-time contributor dissent.** A day earlier, a user with "over 15 years" on Frappe called v16 navigation "a User Experience (UX) disaster". The complaints: a dock that changes or disappears between apps, more than a dozen separate "Settings" screens, the same System Settings screen reachable under two names, and both "Frappe HR" under Apps and "HR" under Modules ([forum thread, 6 October 2026](https://discuss.frappe.io/t/overcomplicated-navigation-in-v16-and-a-user-experience-ux-disaster/165094)).

Frappe published a migration guide saying each app ships its own sidebars and dock for the new navigation ([migrating to the new navigation](https://docs.frappe.io/framework/user/en/desk/navigation/migrating-to-the-new-navigation)).

**Inference:** in Frappe, data migrations (patches) are routine. The upgrade cost in 2026 was retraining users and redoing UI customizations, because the client-side extension surface is unversioned.

### Zoho One and ClickUp: no upgrade project, but packaging changes

Zoho One customers do not schedule upgrades. **Inference:** the comparable risk is a change in an app's behavior or packaging, which the customer cannot test in advance.

ClickUp's 2026 equivalent of a forced upgrade was a plan migration. New Workspaces start on the new plans, and "certain existing Workspaces are gradually being upgraded". Upgraded Workspaces "get more features. No features are removed". The price holds until the date in the notice, and "price updates begin no earlier than January 2027" ([Intro to pricing](https://help.clickup.com/hc/en-us/articles/10129535087383-Intro-to-pricing), updated 2026-11-16).

A customer posted on ClickUp's feedback board that their Workspace was moved to the new Business plan for free until 11 October 2027, with a rise from $12 to $16 per user per month after that. They wrote: "We don't need the added features (AI, Artifacts, Creator Studio...)", and said they had left Wrike over "this exact pattern" (**anecdote**, [feedback post, 20 October 2026](https://feedback.clickup.com/feature-requests/p/an-update-to-your-business-plan-unwanted)).

## 3. Shared identity and shared records

### Odoo: one database, one contact model

Odoo apps write to one PostgreSQL database, so a customer is the same contact record in CRM, Sales, Accounting, Helpdesk and the portal.

In a multi-company database, sharing is controlled per record by the **Company** field. Leave it blank to share the record across companies, or select companies to restrict it. "New products and contacts are shared across companies by default." Some fields on a shared record are still company-specific: a product's Sales Price is shared, but its Cost is per company ([multi-company](https://www.odoo.com/documentation/20.0/applications/general/companies/multi_company.html)).

Users pick active companies in a **company selector** at top right. Quotations, invoices and bills belong to one company and are visible only when that company is selected.

Odoo 20 adds "Multiple partner identifiers": DUNS or national IDs, added by type and validated ([release notes](https://www.odoo.com/odoo-20-release-notes)).

Billing follows identity. A paying user is anyone with backend access, plus any employee record without a linked user. "Customers and suppliers who have access to their invoices on the portal" are free ([pricing FAQ](https://www.odoo.com/pricing)).

### ERPNext/Frappe: one site per database, apps meet on DocTypes

A Frappe site is one database, and every installed app's DocTypes live in it. ERPNext's sales documents fetch addresses, contacts, territory, price list and payment terms from the Customer ([Sales Order](https://docs.frappe.io/erpnext/user/manual/en/sales-order)).

The Frappe CRM to ERPNext integration shows what changes when two apps share a site and when they do not ([Frappe CRM ERPNext integration](https://docs.frappe.io/crm/erpnext)):

- **Same site:** ERPNext items become CRM products, with "ERPNext as the main copy". Renames and deletes follow. Permissions and shares on an item are copied to its CRM product. **Bidirectional Product Sync** is on by default, so CRM edits flow back to the item.
- **Different site:** the CRM connects with a site URL plus an API key and secret. Quotations and customers can still be created, but "product sync, the Logs tab and the products on quotations don't work". A quotation's party becomes a prospect named after the deal's organization.
- **Failure mode:** when **Auto Create Customer** fires on a deal status such as Won, the person changing the status needs permission to create customers in ERPNext. "If they don't have it, the deal isn't saved."

### Zoho One: shared login, separate app databases

Zoho One's shared layer is identity:

- **Users.** Users come from the admin panel, by hand, by import, or through Active Directory and other directory sync ([Applications overview](https://help.zoho.com/portal/en/kb/one/admin-guide/applications/adding-applications/articles/zohoone-adding-apps-overview), [search summary of onboarding docs](https://help.zoho.com/portal/en/community/topic/3-ways-to-onboard-employees-to-zoho-one)).
- **Access.** Single sign-on opens every provisioned app.
- **Business records stay in each app.** The clearest documented seam is CRM and Books. With the integration on, CRM gets a **Zoho Finance** module whose quote, sales order and invoice forms "are fetched from Zoho Books". Zoho CRM also keeps its own native Quotes, Invoices, Sales Orders and Purchase Orders modules. Zoho Books' help page warns that transactions in those native modules "will not sync with transactions created in the Zoho Finance module. So, two separate sets of transactions will be created" ([CRM-Books integration](https://www.zoho.com/books/help/integrations/crm-books-integration.html)).

Users describe the same seam in reviews. A February 2026 Gartner Peer Insights review was titled "Inconsistent Integration and Functionality Across Zoho One Applications Noted". It described custom fields added by hand to link CRM with Books and Inventory. An April 2026 Capterra reviewer said the apps "are not as integrated as they could be" (**anecdotes**, seen through a search summary; [Gartner](https://www.gartner.com/reviews/market/cloud-based-erp-for-us-local-government/vendor/zoho/product/zoho-one), [Capterra](https://www.capterra.com/p/166175/Zoho-One/reviews/)).

Identity has its own seam. A community post says that trying Zia Agents "forced the creation of a new, separate account", and calls it "an issue of billing simplicity and integration" (**anecdote**, undated, no Zoho reply visible; [community](https://help.zoho.com/portal/en/community/topic/allow-zia-agents-using-zoho-one-account)).

### ClickUp: the task is the universal record

Everything in ClickUp lives inside a Workspace hierarchy of Spaces, Folders, Lists and tasks. Other objects are often tasks underneath. Skills for Super Agents are an example: "every Skill is a task underneath", so installing one on an agent is an assignment ([Skills for Super Agents, 4 September 2026](https://clickup.com/news/skills-for-super-agents)).

That keeps cross-feature links simple inside one Workspace, but the Workspace is a hard wall. Payment "is per Workspace, meaning each Workspace requires an individual upgrade" ([pricing FAQ](https://clickup.com/pricing)). ClickUp's own agency template keeps every client in one Workspace: one Space, a Folder per large client, a Folder of one List per small client, plus CRM, Scope of Work, and Billing & Invoicing Folders ([agency Hierarchy](https://help.clickup.com/hc/en-us/articles/20808672437271-Organize-your-Hierarchy-for-agency-management), updated 2026-10-19).

## 4. Quote to delivery and invoice, step by step

### Odoo: invoicing policy decides when the invoice button works

1. **Quote and order.** The salesperson creates a quotation in **Sales**. Confirming it turns it into a sales order. Odoo 20 lets sales order lines carry only a description, with no product, unless the new **Mandatory Product** setting is on ([release notes, Sales](https://www.odoo.com/odoo-20-release-notes)).
2. **Invoicing policy.** **Sales ‣ Configuration ‣ Settings ‣ Invoicing Policy** sets either **Ordered quantities** or **Delivered quantities**. The setting applies only to new products, so existing products must be edited one by one ([invoicing policies](https://www.odoo.com/documentation/20.0/applications/sales/sales/invoicing/invoicing_policy.html)).
3. **Ordered quantities.** **Create Invoice** works as soon as the order is confirmed. **Automatic Invoicing** on online payment is possible only under this policy. In a multi-company database it must be enabled "for each company".
4. **Delivered quantities.** The user opens the **Delivery** smart button and clicks **Validate**. The **Create Invoice** button then turns purple. Trying to invoice first "returns an error message". Partial deliveries create backorders and partial invoices. Delivering more than was invoiced shows the overage in red, and invoicing it is on by default ([same page](https://www.odoo.com/documentation/20.0/applications/sales/sales/invoicing/invoicing_policy.html)).
5. **Services.** A service product with Invoicing Policy **Based on Timesheets** and Create on Order **Project & Task** creates a project and task when the order is confirmed. Hours logged on the task's **Timesheets** tab show in the order line's **Delivered** column and a **Recorded Hours** smart button. **Create Invoice ‣ Regular invoice** then bills them ([time and materials](https://www.odoo.com/documentation/20.0/applications/sales/sales/invoicing/time_materials.html)).
6. **Re-invoiced expenses.** An expense is re-billed through **Customer to Reinvoice** on the expense form. The sales order appears in Analytic Distribution only if it contains a service billed on timesheets, milestones or delivered quantities ([same page](https://www.odoo.com/documentation/20.0/applications/sales/sales/invoicing/time_materials.html)).
7. **Client view in Odoo 20.** "Collaborators separated from followers" lets customers see a project in their portal without being added as followers. Tasks can be assigned to portal users who follow the project ([release notes, Project](https://www.odoo.com/odoo-20-release-notes)).

The two policies are invoicing modes that live on each product. A product left on the old default sends the user to an error rather than an invoice. **Inference:** that is a likely support burden for teams that change policy after go-live.

### ERPNext: mapped documents, submit and amend

ERPNext's flow is Quotation → Sales Order → Delivery Note → Sales Invoice → Payment Entry. A Sales Invoice can be created straight from a Sales Order "when a separate delivery transaction is not required" ([Sales Order](https://docs.frappe.io/erpnext/user/manual/en/sales-order)). Each document moves from Draft to Submitted, and the next document is created from the submitted one with **Create**:

1. **Quotation.** In **Selling > Sales > Quotation**, **Quotation To** is a Lead or a Customer. A row can be marked **Is Alternative**, which keeps it out of totals and makes ERPNext ask which alternative to carry into the order. **Print Heading** can relabel the document "Proposal" or "Proforma Invoice" without changing its type ([Quotation](https://docs.frappe.io/erpnext/user/manual/en/quotation)).
2. **Sales Order.** "Saving and submitting are different actions." Submission confirms the order and enables downstream documents ([Sales Order](https://docs.frappe.io/erpnext/user/manual/en/sales-order)).
3. **Delivery Note.** Created from the order with **Create > Delivery Note**. Quantities can be reduced for partial shipments. A **Closed** status short-closes an order that will not be fully delivered. Delivery Notes can also be made in bulk from a Pick List ([Delivery Note](https://docs.frappe.io/erpnext/user/manual/en/delivery-note)).
4. **Sales Invoice.** Created from the order or the Delivery Note. **Update Stock** must stay off when a Delivery Note already moved the stock. It is turned on only for direct sales without one. For services, **Get Items From > Timesheet** pulls billable hours ([Sales Invoice](https://docs.frappe.io/erpnext/user/manual/en/sales-invoice)).
5. **Correction.** A submitted document is not edited in place. It is cancelled and then amended, which creates a new linked draft. Linked payments, returns and stock must be handled first. **Update Items** allows limited changes. "Close" ends an order without reversing it ([Sales Order](https://docs.frappe.io/erpnext/user/manual/en/sales-order), [Sales Invoice](https://docs.frappe.io/erpnext/user/manual/en/sales-invoice)). Since v13 the stock ledger is immutable, which limits backdated stock entries ([Delivery Note](https://docs.frappe.io/erpnext/user/manual/en/delivery-note)).

Starting from Frappe CRM adds a cross-app step. **Create Quotation** on a deal opens a new ERPNext quotation "in a new tab" with the deal's contact, address and products filled in. The user still has to save it in ERPNext. A deal's **Quotations** tab lists every quotation with status, total and valid-till date ([Frappe CRM ERPNext integration](https://docs.frappe.io/crm/erpnext)).

### Zoho One: two quote modules, conversion inside CRM

With the CRM-Books integration on, a salesperson works in this order:

1. Opens **Zoho Finance ‣ Quotes ‣ Create Quote** in CRM, or **New** under an Account's Overview. The form is Books' form, and numbering follows Books.
2. Uses the **Convert** dropdown to turn the quote into a **Sales Order** or **Invoice**, and marks it **Accepted** or **Declined**.
3. Converts a sales order to an invoice the same way.

Sales and finance see each other's notes on the shared transaction. Access is set per CRM profile under **Setup ‣ Profiles ‣ Zoho Finance Permissions**, with View, Create & Edit and Send Email per transaction type. A separate toggle hides the receivables and payables summary ([CRM-Books integration](https://www.zoho.com/books/help/integrations/crm-books-integration.html)).

The failure path is to start in CRM's native Quotes module. Books' knowledge base says there is no direct sync between the native modules and Books, and points to a custom function (seen through a search summary of [sync-invoices-crm](https://www.zoho.com/en-sg/books/kb/integrations/sync-invoices-crm.md)). A long community thread asks how to push accepted CRM quotes into Books estimates ([community](https://help.zoho.com/portal/en/community/topic/how-to-sync-zoho-crm-quotes-with-zoho-books-finance-estimates-or-quotes)).

**Unknown:** the documented delivery step between sales order and invoice in Zoho Inventory was not traced for this chapter.

### ClickUp: invoices are tasks, billing is elsewhere

ClickUp has no quote, delivery or invoice document. Its agency template recommends a **Billing & Invoicing** Folder for "invoice tasks or Docs", and **Post-Sale Engagements** Lists for incoming closed-won deals ([agency Hierarchy](https://help.clickup.com/hc/en-us/articles/20808672437271-Organize-your-Hierarchy-for-agency-management)).

The billing inputs are time data:

- Time tracking and a **Billable report card** on Dashboards ([billable report card](https://help.clickup.com/hc/en-us/articles/30103038468759)).
- Timesheets on Business and above. Timesheet approvals are Enterprise only ([pricing](https://clickup.com/pricing)).

A public feature request for native invoices describes "a lot of copy paste from click up to another invoicing platform" ([feedback board](https://feedback.clickup.com/feature-requests/p/invoices)). Everhour describes using [external time tracking with ClickUp](https://www.everhour.com/resources/complete-guide-time-tracking-in-clickup) for billable work. In this example the accounting record lives outside the project tool.

## 5. Automation and agents

### Odoo: automation rules with AI steps, agents billed in credits

Automation rules are built in **Studio ‣ Automations ‣ New** ([automation rules](https://www.odoo.com/documentation/20.0/applications/studio/automated_actions.html)).

Triggers fall into five groups:

- **Values Updated**, for example a tag added or a field set.
- **Email Events**, on emails received or sent.
- **Timing Conditions**: based on a date field, after creation, or after last update.
- **Custom**: on create, on create and edit, on deletion, or on UI change.
- **External**, an incoming webhook.

Conditions come in two kinds. A **Before Update Domain** is not checked when a record is created. An **Apply on** domain is checked after the trigger.

Two traps are spelled out in the docs:

- **Time-based rules run on a schedule.** They are checked by a scheduled action that runs every 4 hours by default, or about every 18 minutes once any rule has a delay under 40 hours. The admin must click **Run manually** on that scheduled action after creating a rule, "to prevent the rule from running retroactively on historical records".
- **Missing field filter.** If no field is chosen in **When updating**, "the automated action may be executed multiple times per record".

Actions run in order. An action can be **Update**, **Update with AI** (a prompt, with `/` to pick fields), **Sequence** or **Compute** (Python). Alternatively, the whole rule can hand an AI Agent instructions instead of a list of actions ([automation rules](https://www.odoo.com/documentation/20.0/applications/studio/automated_actions.html)).

Odoo 20 lets agents act on records ([AI agents](https://www.odoo.com/documentation/20.0/applications/productivity/ai/agents.html), [release notes, AI](https://www.odoo.com/odoo-20-release-notes)):

- **Structure.** An agent has Instructions (a system prompt), Knowledge sources (files, links, Documents, Knowledge articles) and Skills with tools. An agent without Skills "can only provide information".
- **Building blocks.** Agents can use subagents. A **Self Update** tool lets one propose or make changes to its own configuration.
- **Triggers.** On a schedule, on a date field, after creation, or after a field update.
- **Release-note details.** Agents create and update records, and conversations are stored "for up to 30 days". Hitting the tool-call limit asks the user for confirmation. "Topics" were renamed "skills".

Every in-product AI feature is metered. "All AI features now need credits, which can be bought via IAP" ([release notes](https://www.odoo.com/odoo-20-release-notes)). One forum exchange shows the gap between the meter and what users can see (**anecdote**, [forum, 2026](https://www.odoo.com/forum/help-1/500-00-for-500-ai-credits-330766)):

- An admin on a 60-seat Custom plan ran out after "24h doing pretty much nothing" and could not find a token log.
- An Odoo employee answered that trial Odoo 20 databases get 20 credits "worth 20 EUR".
- Another reply explained that consumption is calculated at `iap.odoo.com`, not in the instance.
- The admin then asked whether AI could be limited per user. **Unknown:** no answer was posted.

The way out is the MCP server, which comes with three constraints:

- **Plan.** In a forum answer, the same Odoo employee said the old "Use your own ChatGPT/Gemini account" settings are gone. External models now connect "outside Odoo" through MCP, "only available with the CUSTOM plan" ([forum](https://www.odoo.com/fr_FR/forum/aide-1/odoo-20-ai-use-cases-for-odoo-iap-vs-external-ai-subscriptions-329810)).
- **Auth.** The endpoint is `<database_url>/mcp`. OAuth is recommended and limited to internal users. Portal users need a scoped API key. Approved clients are listed under **Settings ‣ Integrations ‣ MCP OAuth** by metadata URL. Enabling **Allow Dynamic Client Registration** "allows any application to register as a client".
- **Tools.** The client can only use server actions the admin explicitly exposes as tools ([MCP server](https://www.odoo.com/documentation/20.0/applications/productivity/ai/mcp_server.html)).

### ERPNext/Frappe: scripts, CRM flows and a permission-bound MCP server

**Server Scripts.** These are Python run under RestrictedPython. They hook document events from Before Insert to After Delete, or are exposed as API scripts at `/api/method/<name>` with optional guest access and rate limiting. Scripts can be diffed with **Compare Versions**. Since v15 they are off by default (`bench set-config -g server_script_enabled true`) and not allowed on Frappe Cloud's shared benches ([Server Script](https://docs.frappe.io/framework/user/en/desk/scripting/server-script)).

**Frappe CRM automations.** These are visual flows: a trigger, filters, then steps that can be actions, waits or If/Else branches. Each step ends as Success, Skipped or Failed "with the reason". A test run against a real record "rolls back all its changes, so nothing is saved and no webhook is called" ([CRM automations](https://docs.frappe.io/crm/automations/introduction)).

**MCP server and CLI (v16+).** Frappe ships two agent entry points. The MCP server uses Streamable HTTP at `/api/v2/mcp`, is enabled by default on new sites, and can be turned off under **System Settings ‣ AI Agents** ([Connecting agents](https://docs.frappe.io/framework/guides-integration/mcp)).

- **Tools.** It exposes 13: search and schema tools, list, get, count, create, update and delete documents, and two "call method" tools.
- **Permissions.** Every call runs with the signed-in user's permissions, including field-level rules. A GET-only whitelisted method "runs as GET", and Frappe rolls back any database writes it makes.
- **Agent Instructions.** A text field adds site guidance to what clients receive. The docs stress that it does "not grant permissions or access to data".
- **CLI alternative.** `frappectl` is a CLI client for REST API v2, meant for agents that have a terminal.

### Zoho One: Flow tasks are the meter

Zoho Flow is Zoho One's cross-app automation tool. Zoho One includes "50 flows/organization, 3000 tasks/month/organization, and 1000 tasks/employee/month" ([Flow plans](https://help.zoho.com/portal/en/kb/flow/user-guide/subscription-and-add-ons/articles/subscription-and-usages)).

- **What counts.** Triggers, decisions and set-variable steps are free. Every other action counts once it succeeds, so a fetch followed by a create costs two tasks.
- **Reset.** Unused tasks do not roll over, and yearly plans are credited monthly.
- **Add-ons.** Prices come by email from Zoho One support.

A consultant who works with Zoho One clients quoted "€49/month for the first additional 10,000 tasks" and compared it with n8n and Make (**anecdote**, undated, no Zoho reply; [community](https://help.zoho.com/portal/en/community/topic/upgrade-zoho-flow-tasks-in-zoho-one-is-too-expensive)).

**Unknown:** the 2026 general-availability status of Zia Agent Studio and the Zoho MCP server, and whether either is included in Zoho One. The available sources are July 2025 launch coverage ([Futurum](https://futurumgroup.com/insights/zoho-unveils-zia-llm-no%e2%80%91code-agent-studio-and-open-agent-interoperability/)).

### ClickUp: action quotas, credit-metered agents, explicit review steps

Automations need the Automation ClickApp. Each automation has 1 trigger, up to 15 conditions (Business and up) and up to 6 actions ([Automations limits](https://help.clickup.com/hc/en-us/articles/23477062949911-Automations-feature-availability-and-limits), updated 2026-12-09). Action quotas per Workspace per month reset on the 1st. Owners and admins get alerts at 90% and 100%. "When your limit has been exceeded, your Workspace's Automations are paused for that month."

| Plan | Active automations | Actions per month | Webhooks and integrations in automations |
|---|---|---|---|
| Free Forever | 5 | 100 | No |
| Unlimited / Core | 500 | 1,000 | No |
| Business | Unlimited | 10,000 | Yes |
| Business Plus | Unlimited | 25,000 (existing plans) / 100,000 (new plans) | Yes |
| Enterprise / Max | Unlimited | 250,000 (existing) / 1,000,000 (new) | Yes |

Source: [Automations limits](https://help.clickup.com/hc/en-us/articles/23477062949911-Automations-feature-availability-and-limits). The pricing page lists 1,000 active automations for Core, not 500 ([pricing](https://clickup.com/pricing)). **Unknown:** which figure is current.

**AI credits.** Agents are metered in AI Credits at "$0.001 per credit", bought in $10 increments. They "automatically renew and do not roll over" ([AI Credits](https://help.clickup.com/hc/en-us/articles/37837088720151-How-are-AI-Credits-consumed), updated 2026-12-11).

- **Costs per use.** An AI Field costs about 10 credits, image generation about 100, and an Autopilot or Super Agent run 100 to 300.
- **No free runs.** "Every Super Agent run consumes AI Credits", including runs that only return an answer or only change the agent's configuration.
- **Allowances.** Paid plans include 1,000 (Core), 1,500 (Business), 3,000 (Enterprise) or 10,000 (Max) credits per user per month, pooled ([pricing](https://clickup.com/pricing)).

**Spending controls (19 November 2026).** Admins can set monthly AI Credit limits per person and dollar caps per Super Agent, and choose which AI models the Workspace may use ([launch post](https://clickup.com/news/clickup-epic-ai-release)).

**Agent Workflows (same release).** These are defined processes for Brain² and Super Agents. They include "required reviews and human approvals" and branches that rejoin, and each run records "the time each step took, and the AI Credits it used" ([launch post](https://clickup.com/news/clickup-epic-ai-release)).

**Live Artifacts.** Brain² can build apps that read current Workspace data and write back "with permission". "Each viewer sees only work they already have permission to see." A **Data sources** panel shows what the app read ([Live Artifacts](https://clickup.com/news/clickup-artifacts-live)).

**Skills governance.** Only people with **Can manage** on an agent can install or remove its Skills, "on web, on mobile, through API v1 and v3, through bulk edit, and if someone asks Brain to do it" ([Skills for Super Agents](https://clickup.com/news/skills-for-super-agents)).

**MCP access** is on all plans with separate daily caps: 100 calls per 24 hours on Free, 300 on Unlimited, 1,000 on Business and 2,500 on Business Plus ([What is ClickUp MCP?](https://help.clickup.com/hc/en-us/articles/33335772678423-What-is-ClickUp-MCP), updated 2026-12-09). The new pricing table lists 25,000 for Enterprise and "No daily cap" for Max ([pricing](https://clickup.com/pricing)). Auth is OAuth. Setup for Claude Code is `claude mcp add --transport http clickup https://mcp.clickup.com/mcp` and then `/mcp` ([developer docs](https://developer.clickup.com/docs/connect-an-ai-assistant-to-clickups-mcp-server-1.md), updated 2026-08-14).

## 6. Keeping clients apart

### Odoo

There are three ways to separate clients in Odoo:

- **Separate databases.** This is the cleanest separation, but each database is its own subscription.
- **Companies in one database.** Records carry a Company field, and contacts and products are shared by default ([multi-company](https://www.odoo.com/documentation/20.0/applications/general/companies/multi_company.html)). Enabling multi-company on Standard upgrades the database to Custom. The docs themselves advise against a new company where analytic accounts or extra warehouses would do.
- **Portal access.** Clients log in as free portal users, and in Odoo 20 can be project collaborators without being followers.

Odoo 20's permission rework matters here. Record rules were replaced by domains on access rights ([release notes](https://www.odoo.com/odoo-20-release-notes)), so any per-client restriction built with record rules must be rebuilt on upgrade (**inference**).

Odoo's Accounting Firm industry package, updated in Odoo 20, includes a Database app "for handling databases for customers" ([release notes, Industries](https://www.odoo.com/odoo-20-release-notes)). That is Odoo's own pattern for firms that serve many clients: one database per client.

### ERPNext/Frappe

There are two ways to separate clients in Frappe:

- **One site per client.** Frappe's bench is multi-tenant. Under DNS-based multitenancy (`bench config dns_multitenant on`), each hostname maps to its own site and database on one code base ([Setup Multitenancy](https://docs.frappe.io/framework/user/en/bench/guides/setup-multitenancy)). Code upgrades then hit every client at once, because `bench update` migrates every site on the bench ([bench commands](https://docs.frappe.io/framework/user/en/bench/bench-commands)).
- **Row-level limits in one site.** **User Permissions** restrict a user to documents linked to a given Company, Customer or Territory. **Apply To All Document Types** and **Hide Descendants** narrow the scope. **Apply strict permissions** in System Settings decides whether a user with no user permissions sees everything or nothing. The **Permitted Documents for User** report checks the result ([User Permissions](https://docs.frappe.io/erpnext/user/manual/en/user-permissions)).

### Zoho One

**Unknown:** whether one Zoho One subscription can run separate organizations per client. In the community thread on this question, a user wanting six organizations under one company asks whether Books, Social, Campaigns and others support per-organization segments. The same user states that "Zoho One doesn't allow the same email address to be used under different Zoho One accounts". That is the poster's claim, and no Zoho reply was visible ([community](https://help.zoho.com/portal/en/community/topic/multiple-organizations-under-zoho-one)).

The pricing FAQ steers "franchise and divisional" cases to Flexible User Pricing (via a page summary; [pricing FAQ](https://www.zoho.com/one/pricing/faq.html)).

### ClickUp

ClickUp separates clients by sharing, not by tenant ([guest-type user roles](https://help.clickup.com/hc/en-us/articles/6310022323991-Guest-type-user-roles), updated 2026-10-27; [guest experience](https://help.clickup.com/hc/en-us/articles/6311803642903-Use-ClickUp-as-a-guest-or-limited-member), updated 2026-12-11):

- **Where guests can be invited.** "Guests can't be invited to a Space". Items and locations below a Space are shared with them, and appear in their **Shared with me** sidebar.
- **Guest types on paid plans.** View-only guests are free and unlimited. Permission-controlled guests get one of View only, Comment, Edit or Full edit. Once a plan's guest seats run out, each one costs a member seat.
- **Seat allowance.** Core gets 5 guest seats plus 2 per extra paid user. Business gets 10 plus 5 ([pricing FAQ](https://clickup.com/pricing)).
- **Free Forever guests** get only "full permissions".
- **Same-domain guests.** People on the customer's own email domain or SSO "cannot be added as guests" and are converted to limited members, who are billed like members.

The separation features an agency needs most are Enterprise-only ([pricing](https://clickup.com/pricing)):

- **New Spaces Private By Default**
- **Admins Can Manage Private Spaces**
- **Limit Public Sharing**
- **Restrict Guest Invites**
- **Custom Permissions**

The alternative is a Workspace per client, billed separately.

## 7. Hosting, editions and data exit

### Odoo

**Editions.** Odoo Community ships under LGPLv3 ([LICENSE](https://github.com/odoo/odoo/blob/20.0/LICENSE)). Odoo's own editions table marks many apps Enterprise-only ([editions](https://www.odoo.com/page/editions)):

- full Accounting (Community gets Invoicing and Payments)
- AI
- Documents and Spreadsheet
- Sign
- Subscriptions and Rental
- Helpdesk, Planning and Appointments
- Knowledge and Studio
- Marketing Automation
- Timesheet grid, timer and validation
- the mobile apps
- version upgrades and hosting

Project, Timesheet basics, CRM, Sales, Inventory, Website, eCommerce and Discuss are in both editions.

**Plans and prices.** The euro prices shown to this retrieval were:

| Plan | Yearly | Monthly | Notes |
|---|---|---|---|
| One App Free | €0 | €0 | One app plus its dependencies, unlimited users, Online only |
| Standard | €11.90 (struck through from €14.90) | €14.80 (from €18.60) | Odoo Online only |
| Custom | €22.90 (from €27.90) | €27.90 (from €33.90) | Online, Odoo.sh or on-premise; adds Studio, Agentic AI, multi-company and external API |

The struck-through prices carry a discount "valid for 12 months, for initial users ordered". The page also lists "Light User at 4.90 €" ([pricing](https://www.odoo.com/pricing)).

An integrator reported the Odoo Experience announcement as follows: the first price change since 2022, Custom +20%, Standard unchanged, and a new Light User at €7.90 ([Nalios](https://www.nalios.com/en/blog/what-s-new-in-odoo-6/odoo-experience-2026-bilan-odoo-20-annonces-2027-211)). **Unknown:** whether the €4.90 on the page is a discounted Light User price.

Odoo.sh hosting is billed separately ([pricing](https://www.odoo.com/pricing)).

**Data exit.** Odoo Online's database manager offers **Download Backup** as a ZIP, unless the database is too large, in which case support provides another route. **View Admin Activity Logs** shows actions taken by Odoo staff. **Delete** is instant and irreversible ([Odoo Online](https://www.odoo.com/documentation/20.0/administration/odoo_online.html)). The pricing FAQ says the same software runs on all hosts. It recommends moving off Online "immediately following the release of the newest stable version", because Online runs newer minor versions than on-premise is allowed to ([pricing FAQ](https://www.odoo.com/pricing)).

### ERPNext/Frappe

**Self-hosting.** Self-hosting is free under the licenses in the table above.

**Frappe Cloud site plans.** These start at "$10 onwards /mo" for a single site with multiple apps on shared servers. Server plans start at $40 per month for a full VM ([pricing](https://frappe.io/cloud/pricing)).

**The $5 plan.** On 1 December 2026 Frappe closed the $5 per month plan (2 CPU-hours, a 2 GB database and 5 GB storage) to new customers ([Frappe blog, 10 December 2026](https://frappe.io/blog/frappe-cloud/an-update-on-frappe-cloud-5-month-plan)). The post is unusually open about why:

- "In October 2026, our cloud costs reached 57% of revenue, up from around 35% typically, and contributed to a monthly loss."
- The plan "cost more to run than it brought in".
- Hetzner raised prices for new servers on 15 June 2026.
- Signup conversion had not improved.

**New Frappe Cloud.** The same post says a new Frappe Cloud is "still pre-launch". It will offer "$5/month VMs where you can build your own Frappe image". "Frappe-managed hosting will start at $25/month and include Frappe application support, offsite backups, and bundled AI credits."

**Hetzner trade-off.** The pricing FAQ frames Hetzner regions as best for development, testing and demos, with production possible when nothing is mission-critical ([pricing FAQ](https://frappe.io/cloud/pricing)).

### Zoho One

Zoho One is sold in two licensing models ([pricing FAQ](https://www.zoho.com/one/pricing/faq.html)):

- **All Employee** requires "licenses for every employee in your company". If staff are found unlicensed, Zoho will ask the customer to license them or switch models, and "reserve[s] the right to take further action, including termination of service". There is "no minimum amount of licenses for either plan".
- **Flexible User** licenses any number of people.

**US prices.** The US figures repeated by third-party guides are $37 per employee per month yearly or $45 monthly for All Employee, and $90 or $105 for Flexible ([Cloudwards](https://www.cloudwards.net/zoho-one-pricing/), [Capterra](https://www.capterra.com/p/166175/Zoho-One/pricing/)). Zoho's own pages did not render prices to this retrieval.

**A regional variant.** The page served here was a Latin American variant. It showed All Employee at "US$37, First year only" and Flexible at US$90, plus an Essentials tier and a Free plan. The Free plan is "available only in the LATAM region (excluding Brazil)", with up to 3 users and free editions of 16 apps ([pricing page as served](https://www.zoho.com/one/pricing.html)).

**Inference:** Zoho One's packaging differs by region, so a published price comparison needs a stated region.

### ClickUp

**Plans.** ClickUp lists Free Forever, Core, Business, Enterprise and Max. A pricing tracker checking the official page on 4 November 2026 recorded these changes:

- Unlimited ($10 monthly or $7 yearly) is gone.
- Core is $12 monthly or $9 yearly.
- Business rose from $19 to $25 monthly, and from $12 to $17 yearly.
- Max is new at $120 monthly or $100 yearly.

([AI Pricing Index, 10 November 2026](https://buttondown.com/aipricingindex/archive/what-changed-in-ai-pricing-clickup-reshuffles-its/)). The live page on the retrieval date matched the yearly figures ([pricing](https://clickup.com/pricing)). Another tracker logged that between 16 and 23 November 2026 the Free plan lost its 500-credit Brain² trial ([PricingSaaS](https://pricingsaas.com/companies/clickup/diffs/2026W48)).

**Hosting and residency.** ClickUp runs on AWS in Oregon, Ohio, Sydney, Singapore and Dublin. Choosing a region ("Only in the US/EU/Singapore/AU") is for Enterprise and Max only and must be requested from account management. Even then, "integrations and Workspace avatars" are stored outside the region, login data, Notes and Reminders stay global, and features with subprocessors such as ClickUp AI are processed "outside of the selected region" ([Data hosting](https://help.clickup.com/hc/en-us/articles/15999383444247-Data-hosting), updated 2026-12-09).

**Backups.** Backups are kept up to a year and are for disaster recovery only. "You can't restore individual items from a ClickUp backup", and deleted items stay in backups until those expire ([Backups](https://help.clickup.com/hc/en-us/articles/43941086639383-Backups-and-data-retention), updated 2026-10-28).

**Data exit** happens piece by piece ([export](https://help.clickup.com/hc/en-us/articles/6310786693015-How-do-I-export-my-Workspace-s-data), updated 2026-09-28):

- Tasks export to CSV by Space, Folder or List.
- List and Table views export on Business and up.
- Docs export one at a time as PDF, HTML or Markdown. "Exporting all Docs in bulk from a Workspace is not yet available."
- The API allows 100 requests per minute per token.

Only the owner can delete a Workspace, there is a checkbox to also purge "third-party data processors", and "Deleted Workspaces cannot be recovered" ([Delete a Workspace](https://help.clickup.com/hc/en-us/articles/6310526175895-Delete-a-Workspace), updated 2026-10-30).

## 8. Practitioner signals, March to December 2026

| Date | Product | Source | Signal |
|---|---|---|---|
| 12 Jan | ERPNext | Comments on [v16 announcement](https://frappe.io/blog/engineering/announcing-version-16) | Praise for the new UI next to a power user's complaint: Connections links became JavaScript buttons, so ctrl+click into new tabs stopped working (**anecdote**, 30 January) |
| Feb / Apr | Zoho One | [Gartner](https://www.gartner.com/reviews/market/cloud-based-erp-for-us-local-government/vendor/zoho/product/zoho-one), [Capterra](https://www.capterra.com/p/166175/Zoho-One/reviews/) via search summary | Cross-app integration needed manual custom fields; the apps "are not as integrated as they could be" (**anecdotes**) |
| Undated | Zoho One | [Community](https://help.zoho.com/portal/en-gb/community/topic/serious-question-are-there-actually-solo-preneurs-small-business-owners-who-made-zoho-one-work-well-for-them) | An owner of several small businesses calls Zoho One "almost like a fulltime (and never ending!) endeavor": Books lost a bank feed, Mail lost account sync, and they are down to Mail and Docs (**anecdote**) |
| 6–9 Oct | ERPNext | [UX thread](https://discuss.frappe.io/t/overcomplicated-navigation-in-v16-and-a-user-experience-ux-disaster/165094), [v16.50 thread](https://discuss.frappe.io/t/officially-announcing-v16-50-for-frappe-framework-erpnext-and-frappe-hr/165098) | A 15-year contributor calls the navigation a "UX disaster", while others praise 16.50 as "breath of a fresh air"; one team rolled back (**anecdotes**) |
| Sep–Oct | Odoo | [Forum, credits](https://www.odoo.com/forum/help-1/500-00-for-500-ai-credits-330766) | AI credits gone in a day, no usage log, no per-user AI limit found (**anecdote**) |
| 14 Oct | Odoo | [Nalios](https://www.nalios.com/en/blog/what-s-new-in-odoo-6/odoo-experience-2026-bilan-odoo-20-annonces-2027-211) | Integrator view: "an agent that writes in your data amplifies the quality of your configuration"; audit access rights before turning agents on (expert writing) |
| 20 Oct | ClickUp | [Feedback board](https://feedback.clickup.com/feature-requests/p/an-update-to-your-business-plan-unwanted) | A customer objects to a bundled AI upgrade with a later price rise (**anecdote**) |
| 25 Oct | ClickUp | X discovery lead from a ~15-person agency founder, 251 likes | Says they closed ClickUp and moved work into Slack with agents watching channels, citing about $9.4k a year in AI add-ons. Not opened or verified here (**anecdote, unverified**) |
| 10 Dec | Frappe Cloud | [Frappe blog](https://frappe.io/blog/frappe-cloud/an-update-on-frappe-cloud-5-month-plan) | Vendor admits cloud costs hit 57% of revenue and closes the cheapest plan |

ClickUp's own changelog doubles as a record of how fast it ships: Brain² in June, Skills for Super Agents in September, a ChatGPT Small Business plugin listing on 29 September, and Live Artifacts, Agent Workflows and Creative Studio on 19 November ([news](https://clickup.com/learn/topic/project-management/tools/clickup/news/)). The X discovery pass reported a ClickUp executive offering a "5.0" demo. No ClickUp source found here mentions a version 5.0 (**unknown**).

## 9. What the traces show

These are inferences drawn from the sections above.

- **Installing a module is also a billing and data-retention decision.** Odoo installs can change the plan, and uninstalls delete records. Frappe uninstalls drop DocTypes after a database-only backup. Zoho's per-app account choice is "irreversible". ClickUp is the exception: hitting a limit freezes editing without deleting data.
- **The ERPs differ from the bundles in where the seams are.** In Odoo and ERPNext, quote, delivery and invoice are linked documents in one database. Errors show up as blocked buttons, such as Odoo's invoice error before a validated delivery or ERPNext's cancel-before-amend. Zoho One's seams sit between app databases: two parallel quote modules, separate Flow quotas, and a separate Zia Agents account. ClickUp's seam is the edge of the product, because invoicing lives in another system.
- **2026 upgrade pain was rarely about data.** Odoo's documented risks are custom-module readiness, the filestore merge, and a permissions model rewritten in 20.0. Frappe's were navigation and UI customization breaking after a "no breaking changes" release. ClickUp's were packaging and price. Zoho customers have no upgrade to run.
- **Every vendor now offers an agent entry point, and all four inherit the user's permissions.** Odoo exposes only server actions an admin publishes, and only on Custom. Frappe exposes generic document tools bounded by Frappe permissions, and rolls back writes from GET methods. ClickUp limits calls per day by plan and governs agent Skills by "Can manage". Two of the four also meter in-product AI in opaque credits: Odoo IAP and ClickUp AI Credits. The Odoo forum thread shows users cannot predict that cost.
- **Client separation is strongest where a client gets its own database:** an Odoo database, or a Frappe site on a multi-tenant bench. In ClickUp, separation within one Workspace depends on Enterprise-only privacy controls and guest-seat rules.

## Unknowns

- How much of Odoo 20 OpenUpgrade covers at retrieval.
- Whether the €4.90 Light User price on Odoo's page is a discounted rate.
- What happens to an app's data when it is removed from a Zoho One organization.
- Whether one Zoho One subscription can hold several organizations, and Zoho's official answer on per-organization segments in Books and other apps.
- The 2026 status and packaging of Zia Agent Studio and the Zoho MCP server.
- Zoho One's region-specific prices beyond the variant served here.
- Which ClickUp Core figure for active automations is current: 500 (help center) or 1,000 (pricing page).
- Whether ClickUp refers to any release as "5.0".
- Odoo per-user AI credit limits.
