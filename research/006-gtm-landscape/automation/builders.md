# Automation builders: keeping recurring cross-app work running

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter follows the person who keeps a company's recurring cross-app automations alive after someone else built them. It covers n8n (Cloud and self-hosted), Zapier, Make and Activepieces, with Pipedream as a case of a managed product closing. The question for each is what that operator has to do when a flow changes, needs a human approval, loses a credential, costs more than planned, fails, or has to move.

Evidence labels used below:

- **Documented**: stated in the vendor's current docs, pricing page, changelog or release notes. Docs pages carry no date unless one is given, so they describe the product as of 16 December 2026.
- **Demonstrated**: shown in a public test, replay or measurement by someone outside the vendor.
- **Operator-reported**: a first-person account from someone running the tool. One account is one data point.
- **Third-party**: reporting, trackers and analyst estimates.
- **Inference**: a conclusion drawn from the sources and not stated in them.
- **Unknown**: searched for and not found.
- **Plan-specific**: the behaviour depends on the plan or edition, which is named.

## 1. The operator's job

The reference workload is a small company's go-to-market plumbing: new leads routed into the CRM, a failed-payment alert to Slack, an overdue-invoice chaser that waits for a person to approve each reminder, and a weekly social post. A builder set it up. An operator now owns it. Six events test the platform:

1. **A change ships.** Someone edits a flow. The operator needs a diff, a review and a way back.
2. **A human approves a run step.** The invoice chaser pauses until a named person says yes, and the record shows who did.
3. **A credential changes.** A token expires, a scope narrows, or the employee who connected the account leaves.
4. **The bill moves.** The billing unit, its price or what counts against it changes.
5. **Something breaks.** A run fails, a vendor has an outage, or the account hits its limit.
6. **The flows have to move.** To another plan, another instance, another product, or off a product that is closing.

## 2. What changed between September and mid-December 2026

| Date | Product | Event | Label |
| --- | --- | --- | --- |
| 1 Sep | n8n | Error-workflow runs stop counting toward the execution quota on Cloud from 2.38 ([changelog](https://docs.n8n.io/changelog/)) | Documented |
| 23 Sep | Zapier | Next Gen Zaps announced in beta at ZapConnect, as code-backed Zaps built from an AI agent over MCP ([Veyroniq](https://veyroniq.com/zapier-next-gen-zaps-2026/)) | Third-party |
| 30 Sep | n8n | Advisory: a Send-and-Wait HMAC bypass let unauthenticated callers approve waiting executions, fixed in 2.41.4 and 2.42.1 ([GHSA-728h-pmr2-7cgh](https://github.com/n8n-io/n8n/security/advisories/GHSA-728h-pmr2-7cgh)) | Documented |
| about Oct | Pipedream | Workflows and String enter maintenance mode, closing on 31 March 2027 with "a full six months" to migrate ([Pipedream docs](https://pipedream.com/docs/workflows)) | Documented, announcement date inferred from the six-month window |
| 8 Oct | Make | Signed event subscriptions for platform events such as failed runs ([release note](https://help.make.com/introducing-event-subscriptions)) | Documented |
| 20 Oct | n8n | Durable scheduler on by default, so pending Schedule Trigger runs survive restarts ([changelog](https://docs.n8n.io/changelog/)) | Documented |
| 27 Oct | n8n | 3.0 first released as a beta. Personal credentials usable in team projects from 2.46 ([release notes](https://docs.n8n.io/changelog/release-notes), [changelog](https://docs.n8n.io/changelog/)) | Documented |
| 30 Oct | Zapier | Help article announces task billing for Next Gen Zaps and SDK calls from 1 December ([UsagePricing capture](https://www.usagepricing.com/blueprint/activity/zapier-2026-10-30-next-gen-zaps-task-billing)) | Third-party capture of a vendor page |
| 30 Oct | Make | Maia assistant gains plan mode and "Resolve error with Maia" ([release note](https://help.make.com/maia-updates-for-planning-context-and-error-resolution)) | Documented |
| 3 Nov | n8n | Git-based promotion of selected workflows between instances, with optional GitLab merge-request review, in 3.1 ([changelog](https://docs.n8n.io/changelog/)) | Documented |
| 18 Nov | Zapier | The planned one-task minimum per Next Gen run is withdrawn before billing starts ([UsagePricing capture](https://www.usagepricing.com/blueprint/activity/zapier-2026-11-19-next-gen-run-minimum-dropped)) | Third-party capture of a vendor page |
| 19 Nov | Make | Locked connections for sharing scenarios that use sensitive credentials ([release note](https://help.make.com/locked-connections-for-safer-scenario-sharing)) | Documented |
| 24 Nov | Make | Make Endpoints: app actions callable from code at 0.1 credit per call during beta ([release note](https://help.make.com/introducing-make-endpoints)) | Documented |
| 26 Nov | n8n | 3.4.1 becomes the first stable 3.x release. Instance-wide node and credential policies ([breaking changes](https://docs.n8n.io/changelog/v30-breaking-changes), [changelog](https://docs.n8n.io/changelog/)) | Documented |
| 1 Dec | n8n | v3 becomes the default on Cloud, Docker Hub and GitHub ([community thread](https://community.n8n.io/t/n8n-v3-is-the-default-now-the-migration-report-never-ran-the-six-external-checks/333492)) | Operator-reported |
| 1 Dec | Zapier | Next Gen Zaps and SDK calls start drawing tasks ([billing doc](https://docs.zapier.com/zaps/how-zaps-and-the-zapier-sdk-are-billed)) | Documented |
| 10 Dec | Make | Built-in AI models replaced after an upstream model retirement, raising credit use per run ([release note](https://help.make.com/make-ai-credit-usage-and-models-update-on-dec-10)) | Documented |
| 14 Dec | Zapier | Guide to migrating Classic Zaps to code-backed Zaps ([Zapier blog](https://zapier.com/blog/migrate-zaps/)) | Documented |
| 14 Dec | Activepieces | Release 0.95.0 ([GitHub](https://github.com/activepieces/activepieces)) | Documented |

Two dating limits apply. The Activepieces changelog page groups entries by month and its newest entry is September 2026, although GitHub shows releases through 14 December ([changelog](https://www.activepieces.com/docs/about/changelog)). Make's help pages carry a `createdAt` stamp that dates the note, and the pricing page could not be fetched (section 11).

## 3. Shipping a change safely

All four keep immutable published versions and a separate draft. They differ in how long history lasts, who can review, and what a review covers.

**n8n.** Workflow history keeps 1 day on Cloud Starter, 5 days on Pro and 365 or more on Enterprise ([pricing](https://n8n.io/pricing/), plan-specific). Workflow reviews let a team approve one pinned version before n8n publishes it, with a visual diff and comments. The feature is Enterprise-only, in Preview, and off until an admin enables it ([docs](https://docs.n8n.io/build/manage-workflows/workflow-reviews)). The docs list what a review does **not** gate: workflow settings, credentials, variables, data tables and sub-workflows "apply to the published workflow as soon as you change them, even while a review is open." n8n sends no email when a reviewer is assigned. Reviewers have to check an in-app Inbox. Promotion between dev and prod instances moved to Git in 3.1. Credentials, variables and data-table schemas travel as stubs, secrets never reach the repository, and a Blockers tab lists what is missing on the target before apply ([changelog](https://docs.n8n.io/changelog/)). Environments and Git version control are Enterprise on Cloud and Business or Enterprise self-hosted ([editions](https://docs.n8n.io/deploy/host-n8n/community-edition-features)).

**Zapier.** Classic Zaps keep versions for 1 month on Professional, 6 months on Team and 1 year on Enterprise. Compare Versions and change approval requests are Enterprise-only, the latter in beta ([pricing.md](https://zapier.com/pricing.md)). Next Gen Zaps allow several drafts at once and publish each as an unchangeable version. A run that already started stays on its version ([docs](https://docs.zapier.com/zaps/create-zap-drafts-and-versions)). Two operator traps are documented. Publishing from the Workflow Manager turns the Zap on even if it was off. Only the owner can edit or publish a Next Gen Zap, because there is no editor role yet ([limitations](https://docs.zapier.com/zaps/zap-limitations)).

**Make.** Saved versions are kept for 60 days, except the latest, which lasts until a newer one is saved ([docs](https://help.make.com/scenario-version-control)). Version history shows who changed what. Review before publish was not found in Make's docs (unknown).

**Activepieces.** A published flow is locked. Editing creates a draft, and an older version can overwrite the draft, which cannot be undone ([docs](https://www.activepieces.com/docs/flows/versioning)). Project Releases sync flows, connections and tables from Git, from another project, or back to a previous release ([docs](https://www.activepieces.com/docs/admin-guide/guides/project-releases)). On pricing, Releases and Git Sync sit only on the custom Ultimate plan ([pricing](https://www.activepieces.com/pricing), plan-specific).

**Operator handoff.** Before trusting a review gate, list what it leaves out. In n8n a credential swap goes live during an open review. In Zapier Next Gen, an operator who is not the owner cannot fix a broken Zap in place (section 5).

## 4. Human approvals: two different gates

Operators meet two kinds of approval. One gates a **change** before it goes live. The other pauses a **run** until a person decides.

**Change approval.** n8n reviews (above) publish the approved version as the requester, so publish history attributes the publish to the submitter, with the approval recorded on the review ([docs](https://docs.n8n.io/build/manage-workflows/workflow-reviews)). Activepieces Flow Approvals apply only in projects marked Sensitive and only to non-admins. Admins publish directly, and "a publish made with an API key skips the gate" ([docs](https://www.activepieces.com/docs/flows/flow-approvals)). The previous version keeps running while a request waits. The feature needs the Environments plan. Zapier's approval requests are Enterprise and beta ([pricing.md](https://zapier.com/pricing.md)).

**Run-step approval.** n8n added a `respondedAt` timestamp to every Send-and-Wait node in July 2026, and Slack and Telegram approvals can record the approver's ID and restrict who may approve ([changelog](https://docs.n8n.io/changelog/)). On 30 September n8n disclosed that the Send-and-Wait HMAC check could be bypassed so that an unauthenticated caller could approve a waiting execution ([advisory](https://github.com/n8n-io/n8n/security/advisories/GHSA-728h-pmr2-7cgh)). A self-hosted operator on a version before 2.41.4 had an approval gate that an outsider could pass. Zapier states that "Human in the Loop steps aren't currently supported in the new version of Zaps" and advises leaving a Zap that depends on an approval step as a Classic Zap ([Zapier blog, 14 Dec](https://zapier.com/blog/migrate-zaps/)). Next Gen code can pause on a callback for up to a year ([limitations](https://docs.zapier.com/zaps/zap-limitations)). That makes approvals possible in code, with the operator owning the approval message and its security. Make's documented approval surfaces are Maia's plan mode, which approves what the assistant will build, and agents that use MCP inheriting their owner's roles ([release note](https://help.make.com/maia-updates-for-planning-context-and-error-resolution), [diginomica](https://diginomica.com/waves-2026-make-sets-out-its-glass-box-vision-deeper-enterprise-ai-adoption)). A dedicated in-run approval module for Make was not confirmed in this research (unknown).

**AI repair as a new approval surface.** Zapier's agentic management is on by default for every new Next Gen Zap, with Healing set to "Automatically fix". It asks first only when a fix is "higher risk or relies on a guess" ([docs](https://docs.zapier.com/zaps/agentic-management-in-zaps)). n8n's self-healing prepares fixes for review in the Inbox, is in Preview, uses Assistant credits even when it produces no fix, and is unavailable on Enterprise ([docs](https://docs.n8n.io/build/manage-workflows/self-healing-workflows)). **Inference:** an operator inheriting a Next Gen Zap should check its Healing setting on day one, because the default lets an agent change production logic without a person in the loop.

## 5. When credentials and people change

**Documented controls.**

- **n8n** from 2.46 lets members use personal credentials in team projects. Teammates who cannot use that credential cannot run or publish the workflow and cannot see its execution data ([changelog](https://docs.n8n.io/changelog/), [docs](https://docs.n8n.io/administer/manage-credentials/use-personal-credentials-in-projects)). In 3.4.1 admins can restrict node and credential types instance-wide. A dialog shows how many active workflows will fail before the change applies ([changelog](https://docs.n8n.io/changelog/)). External secret stores and end-user credentials are Enterprise ([pricing](https://n8n.io/pricing/)).
- **Zapier** offers shared app connections on Team, and managed app connections and domain restrictions on Enterprise, so "workflows do not depend on personal credentials" ([pricing.md](https://zapier.com/pricing.md)). In a Next Gen Zap, fixing an expired connection that belongs to someone else means asking the owner or an admin to turn the Zap off, duplicating it and connecting one's own account ([limitations](https://docs.zapier.com/zaps/zap-limitations)).
- **Make** emails a connection's owner the first time someone else uses it, with an audit entry on Enterprise ([release note](https://help.make.com/introducing-connection-and-key-usage-notifications)). Since 19 November an owner can lock a connection. Teammates can still run scenarios that use it, but only the owner can add it to new scenarios or reauthorize it ([release note](https://help.make.com/locked-connections-for-safer-scenario-sharing)).
- **Activepieces** shows all connections across projects to platform admins, filterable by owner, with the stated use case of finding what depends on an employee who leaves ([docs](https://www.activepieces.com/docs/admin-guide/guides/connections)).

**Operator-reported friction.** Tallyfy's CEO documented moving 21 of the company's Zaps to self-hosted n8n between 14 October and 3 December 2026 ([Tallyfy](https://tallyfy.com/engineering-zapier-to-n8n/)). Tallyfy sells workflow software, so the account comes from an adjacent vendor. Three credential findings stand out:

- Zapier had been posting to LinkedIn under Zapier's own approved LinkedIn app and uploading Google Ads conversions with Zapier's developer token. Leaving meant applying for LinkedIn's Community Management API and rebuilding the uploads on Google's Data Manager API.
- Microsoft Partner Center rejected a webhook URL that carried a username and password, with only a generic error. The fix was a secret in the URL checked in constant time.
- A daily key check caught a dead token on 13 November and emailed every day. "Nobody acted on it until December 3."

In the n8n community, an operator listed credential checks the v3 Migration Report never runs. v3 made the Slack signing secret required for Slack Triggers, "a trigger missing it receives nothing", and Webflow legacy OAuth connections may need reauthorization ([community thread](https://community.n8n.io/t/n8n-v3-is-the-default-now-the-migration-report-never-ran-the-six-external-checks/333492)).

**Inference.** A credential change can stop a trigger before a run exists. An error alert alone can miss that case. These reports do not establish its frequency.

## 6. Cost units and what moves the bill

| | Unit | What counts | Over the limit | Plan-specific notes |
| --- | --- | --- | --- | --- |
| **n8n Cloud** | Execution: one full run, any number of steps | Production runs. Error-workflow runs excluded since 2.38 | "Capped" overage on Starter and Pro ([pricing](https://n8n.io/pricing/)) | Starter €20/mo (annual) for 2,500 executions and 5 concurrent. Pro €50/mo for 10,000. Business €667/mo for 40,000, self-hosted only |
| **n8n self-hosted** | Same unit on Business and Enterprise. Community edition has no quota | License key pings n8n daily with production execution counts. Usage across all instances on one key is pooled ([pricing FAQ](https://n8n.io/pricing/)) | Workflows keep running. Sales contacts you about overage | Community edition lacks Git, environments, SSO, sharing and external secrets ([editions](https://docs.n8n.io/deploy/host-n8n/community-edition-features)) |
| **Zapier** | Task | Each successful action, Proxy API call, SDK action and inbox lease. Triggers, filters and built-in tools are free ([rates](https://zapier.com/pricing/rates)) | Pay-per-task at 1.25× (annual) or 2.5× (monthly) base rate, with a hard stop at 3× the subscription. Without pay-per-task, runs stop until the next cycle ([pricing.md](https://zapier.com/pricing.md)) | Professional from $19.99/mo (annual) for 750 tasks. MCP tool calls free until 5 Jan 2027, then 1 task each |
| **Make** | Credit (operation-based since 27 Aug 2025) | 1 credit per operation. Triggers use 1 credit per check "even when a trigger finds no new data". Make Code uses 2 credits per second ([docs](https://help.make.com/how-features-use-credits)) | Extra credits cost 25% more than plan credits, manual or automatic ([docs](https://help.make.com/extra-credits)) | Team credit caps can pause scenarios ([docs](https://help.make.com/credits-per-team-management)) |
| **Activepieces** | Credit | "A run is one credit however many steps it has." AI steps cost the model call converted to credits. Each agent tool call is 1 credit ([pricing](https://www.activepieces.com/pricing)) | $0.007 per credit on Plus and Team. Free waits for next month | Plus $20/mo for 10,000 credits. Team $200/mo for 50,000. Community edition is MIT and unmetered ([license](https://www.activepieces.com/docs/about/license)) |

**What moved in the window.**

- **Zapier's meter now depends on how an agent wrote the code.** Zapier's own example: a Gmail job built with the *Find Email* action costs 1 task on a 100-email day. The same job written as Proxy API calls costs 101 ([billing doc](https://docs.zapier.com/zaps/how-zaps-and-the-zapier-sdk-are-billed)). "Zapier knows how many tasks a run used only after it finishes." The doc tells users to ask the building agent for a task estimate before approving the plan ([get started](https://docs.zapier.com/zaps/get-started-with-zaps)).
- **Make's AI cost moved because of an upstream model retirement.** On 10 December Make replaced its recommended Small, Medium and Large models. Runs use 1.25× to 2× the credits on Small and Medium and 2.5× to 4× on Large, and short web-search runs go from about 5 credits to about 11 ([release note](https://help.make.com/make-ai-credit-usage-and-models-update-on-dec-10)). Accounts that pinned another model or brought their own key were unaffected. The earlier move to credits drew operator pushback in Make's forum, where staff said non-AI scenarios would see no change ([community thread](https://community.make.com/t/introducing-credits-a-new-system-of-billing/89480)).
- **n8n added AI-side units next to executions.** Gateway credits pay for AI models and tools without provider accounts, with a $0.50 per-request cap on trials. Assistant credits are a separate monthly allowance of 1,600 on Starter and up to 9,600 on Pro, which does not roll over ([changelog](https://docs.n8n.io/changelog/), [pricing](https://n8n.io/pricing/)).

**Worked example (inference from documented rules).** A lead-sync flow polls every 5 minutes and usually finds nothing. n8n's pricing page counts that schedule at about 8,600 to 8,900 runs a month. On Make the trigger check alone uses about 8,640 credits a month before any lead arrives, because empty checks count. On Zapier the polling is free and only actions count. Whether n8n counts an execution for an empty scheduled run depends on how the workflow is built, and that was not settled from public docs (unknown).

## 7. Incidents and recovery

**Retries and replays.**

- **n8n.** Error workflows are the recommended alert path and no longer cost quota ([changelog](https://docs.n8n.io/changelog/)). Cloud queues runs beyond the plan's concurrency limit in FIFO order, and "you can't retry queued executions" ([docs](https://docs.n8n.io/deploy/use-n8n-cloud/understand-concurrency)). Since 20 October the durable scheduler stores upcoming scheduled runs in the database, so a restart no longer drops them. "Every N minutes" schedules now count from publish time and no longer align to the clock ([changelog](https://docs.n8n.io/changelog/), [docs](https://docs.n8n.io/deploy/host-n8n/configure-n8n/durable-scheduler)).
- **Zapier.** Autoreplay retries temporary failures on paid plans ([pricing.md](https://zapier.com/pricing.md)). Next Gen Zaps "cannot limit a workflow to one run at a time", so bursts can send the same email twice, and a run waiting on a callback that never comes "keeps waiting" until cancelled ([limitations](https://docs.zapier.com/zaps/zap-limitations)).
- **Make.** Incomplete executions store a failed run for automatic or manual retry, but they are "disabled by default" per scenario ([docs](https://help.make.com/incomplete-executions)). Event subscriptions push signed run-failure events to an external URL on Teams (three subscriptions) and Enterprise (unlimited) ([release note](https://help.make.com/introducing-event-subscriptions)).
- **Activepieces.** Retry offers two choices: continue "from failed step" on the original version when the cause was outside the flow, or rerun "on latest version" after a fix ([docs](https://www.activepieces.com/docs/flows/debugging-runs)).

**A held-run case.** Tallyfy's Zapier account hit its task limit and held 27 runs from 1 to 3 November. Replaying would have sent welcome emails and texts long after signup, so the team wrote only the missing CRM records and table rows by hand, marked each as recovered and read every write back ([Tallyfy](https://tallyfy.com/engineering-zapier-to-n8n/)). The same review found that 2 of 42 Zaps made 11,037 of 14,969 runs in 60 days. One was an alert whose filter compared a field with itself and never posted. Another trigger "never fired in 60 days" for reasons nobody established. The author adds: "a failure stays quiet in any tool nobody is watching."

**Vendor-side incidents.** Zapier's own developer docs record an npm supply-chain compromise of some Zapier platform packages on 24 November 2025, unpublished within hours, with no indication of user data loss ([INC-547](https://docs.zapier.com/integrations/build-cli/inc-547)).

**Upgrades as incidents.** n8n Cloud upgrades every instance at least every two weeks, each with one to two minutes of downtime inside a chosen window. A major or migration-bearing version "can't roll back" ([docs](https://docs.n8n.io/deploy/use-n8n-cloud/update-your-version)). Activepieces ships a rollback command that reverses database migrations, and release notes flag releases that are not rollback-safe ([docs](https://www.activepieces.com/docs/install/configure-operate/rollback)).

## 8. The self-hosting load in practice

**The v3 upgrade.** n8n 3.0 removed self-hosted installs via npm or `npx` (Docker only) and removed about three dozen legacy nodes, including Function, Cron and Interval. A published workflow that uses a removed node "doesn't activate when n8n 3.0 starts, so its triggers stop firing" ([breaking changes](https://docs.n8n.io/changelog/v30-breaking-changes)). The Migration Report that finds these exists only on 2.x and disappears from 3.5.0 ([migration tool](https://docs.n8n.io/changelog/v30-migration-tool)). In the community thread:

- One operator tested an untagged `n8nio/n8n` compose image on 4 December. A routine `docker compose pull` moved the instance from 2.42.5 to 3.4.4 "with no question and no warning." Pinning 2.42.5 afterwards rolled that small SQLite copy back (demonstrated, one instance).
- Another scanned 14,121 public templates: 10,110 clean for 3.0, 1,964 needing a change and 2,047 undetermined. AI Agent below v2 appeared in 1,332 (demonstrated by a community member, method not audited).
- A third reported a Gmail Trigger written for node version 1.2 running with 1.4 behaviour on 3.0, polling 10 messages by default, so "it processes fewer and looks healthy" (operator-reported).

([community thread](https://community.n8n.io/t/n8n-v3-is-the-default-now-the-migration-report-never-ran-the-six-external-checks/333492))

n8n still ships 2.x patches. `n8n@2.50.14` and `n8n@3.6.5` were both published on 16 December ([GitHub](https://github.com/n8n-io/n8n)). AlternativeTo reports 2.x maintenance until at least 1 December 2027 ([AlternativeTo](https://alternativeto.net/news/2026/12/n8n-v3-has-been-released-as-the-workflow-automation-platform-s-new-stable-release/), third-party).

**Security patch cadence.** n8n's GitHub repository lists 74 security advisories published between 16 September and 16 December 2026, 34 of them high severity, and 240 in calendar 2026 (measured from the [advisory list](https://github.com/n8n-io/n8n/security/advisories) on 16 December). Earlier in the year, maximum-severity flaws drew press coverage: "Ni8mare" (CVE-2026-21858, unauthenticated) in January and CVE-2026-25049 in February, which bypassed a December 2025 fix ([Rapid7](https://www.rapid7.com/blog/post/etr-ni8mare-n8scape-flaws-multiple-critical-vulnerabilities-affecting-n8n/), [The Register](https://www.theregister.com/2026/02/05/n8n_security_woes_roll_on/)). **Inference:** a large advisory count partly reflects n8n's public disclosure practice and a wide attack surface (code nodes, expressions, AI tools). Activepieces, Make and Zapier publish no comparable per-advisory feed, so the counts do not compare across products. For a self-hosting operator the practical load is a patch decision most weeks.

**Time and money.** A one-year self-hoster reported a $6/month Hetzner VPS replacing a $19.99 to $49 Zapier plan, and "maybe 1-2hrs/month on server stuff" ([community thread](https://community.n8n.io/t/n8n-vs-zapier-my-honest-cost-breakdown-after-1-year-of-self-hosting/286907), operator-reported, about 2,000 tasks a month across 8 workflows). No controlled study of self-hosted maintenance hours turned up (unknown). Activepieces' June 2026 production overhaul sizes deployments from peak concurrent flows at about 0.5 vCPU and 1 GB per worker ([changelog](https://www.activepieces.com/docs/about/changelog)).

## 9. Migration and exit

**Exports differ.**

- **Zapier** exports Classic Zaps as JSON. Tallyfy's run-history download link "expired a week after we got it", so they advise saving it the day it arrives ([Tallyfy](https://tallyfy.com/engineering-zapier-to-n8n/)). Next Gen Zaps "cannot" be exported as JSON and cannot be copied to another account or workspace ([limitations](https://docs.zapier.com/zaps/zap-limitations)).
- **Make** exports and imports scenario blueprints ([docs](https://help.make.com/blueprints)).
- **n8n** packages (`.n8np`, Preview since June) carry workflows, credential stubs and a dependency manifest between instances, with up-front conflict checks ([changelog](https://docs.n8n.io/changelog/)). An expired n8n Cloud trial deletes the instance, with workflows downloadable for 90 days ([docs](https://docs.n8n.io/deploy/use-n8n-cloud/start-your-free-trial)).
- **Activepieces** has no Zapier converter. Its own guide says each Zap is rebuilt by hand and every connection re-authenticated ([Activepieces blog](https://www.activepieces.com/blog/how-to-migrate-from-zapier-to-activepieces-by-hand)).

**Migrating inside Zapier is also a migration.** Importing a Classic Zap into Next Gen gives webhook triggers a new URL, drops inaccessible connections, and turns Code, Digest and variable steps into placeholders. Leaving both versions on doubles actions and tasks ([Zapier blog](https://zapier.com/blog/migrate-zaps/), [import doc](https://docs.zapier.com/zaps/import-a-classic-zap)).

**A managed product closing.** Pipedream, acquired by Workday after a November 2025 agreement ([Workday](https://newsroom.workday.com/2025-11-19-Workday-Signs-Definitive-Agreement-to-Acquire-Pipedream)), is closing Workflows on 31 March 2027 to focus on Connect, its API and MCP integration layer. All Workflows data, "including the credentials and OAuth tokens", is deleted by 30 April 2027. An export tool downloads workflow structure as JSON, one project at a time ([Pipedream docs](https://pipedream.com/docs/workflows)). **Inference:** an export of structure without credentials means every connection gets re-authorized by a person on the new platform, as in the Tallyfy and Activepieces accounts.

**How Tallyfy actually cut over.** They dropped a planned 14 days of running old and new side by side. A Zap went off once its rebuild had one good live run. They replayed real Zapier run history through the rebuilt n8n workflows and compared outputs, including a control run against wrong expected text to prove the check could fail. Agents (Claude Code using n8n's MCP server) did most of the building. The CEO did every sign-in, approval form and vendor-console change ([Tallyfy](https://tallyfy.com/engineering-zapier-to-n8n/)).

## 10. Adoption, prominence and enthusiasm

These numbers measure different things and should not be added together.

- **Adoption (company-reported).** n8n reported more than 1,400 enterprise customers and 1.7 million monthly active developers and builders on 12 May 2026, alongside an SAP investment at a $5.2bn valuation and a deal to embed n8n in SAP Joule Studio ([Highland Europe release](https://www.highlandeurope.com/n8n-valuation-doubles-to-5-2bn-as-sap-makes-strategic-investment-and-plans-to-embed-the-ai-platform-into-joule-studio/)). Pipedream reported more than 5,000 customers in November 2025 ([Workday](https://newsroom.workday.com/2025-11-19-Workday-Signs-Definitive-Agreement-to-Acquire-Pipedream)). No comparable 2026 customer count was found for Zapier, Make or Activepieces. [Ramp’s spending panel](../adoption.md) separately records Zapier purchases, including uses outside sales.
- **Revenue (analyst estimate).** Sacra estimates n8n reached $100M ARR in April 2026 ([Sacra](https://sacra.com/c/n8n/), third-party). Zapier does not publish revenue.
- **Prominence.** GitHub stars on 16 December 2026: n8n 214,320, Activepieces 26,134, Pipedream 11,818 (measured). Stars measure attention and say nothing about production use.
- **Enthusiasm.** Developer blogs about leaving Zapier for n8n are plentiful and mostly report subscription savings without labour costs. The n8n forum includes boosters ("a very good bet to join early") next to measured reports like the one in section 8.
- **Emerging AI approaches.** All four now market building by an external AI agent over MCP: Zapier Next Gen, n8n's instance MCP and Assistant, Make's MCP opening and Maia, and Activepieces' MCP tool search. All four also offer agent-driven repair or error resolution. The changes land on a visible canvas or versioned code that a person can inspect. Independent evidence on how often agent-written fixes are right is absent (unknown).

## 11. Upstream and downstream dependencies

- **Upstream AI providers set some automation prices.** Make's 10 December cost change followed OpenAI retiring the underlying models ([release note](https://help.make.com/make-ai-credit-usage-and-models-update-on-dec-10)). n8n and Activepieces let paid users bring their own keys to escape bundled AI pricing. Zapier still charges 1 task per AI step and per tool call on a bring-your-own-model step ([rates](https://zapier.com/pricing/rates)).
- **Upstream app vendors set credential rules.** LinkedIn app approval and Google Ads developer tokens sat with Zapier until Tallyfy left ([Tallyfy](https://tallyfy.com/engineering-zapier-to-n8n/)). Zapier moves a Next Gen trigger to a new app version only on deprecation, and never moves action steps ([limitations](https://docs.zapier.com/zaps/zap-limitations)).
- **Downstream, automation platforms are becoming tool layers for agents.** Zapier counts MCP and SDK calls in the same task pool. Make Endpoints and Pipedream Connect sell app actions to code and agents directly ([Make](https://help.make.com/introducing-make-endpoints), [Pipedream pricing](https://pipedream.com/pricing)). n8n is embedded in SAP's agent builder. **Inference:** the operator's inventory now includes agent clients that call these platforms, so an MCP token is a credential to rotate like any other. n8n's settings show "Last used" for connected MCP clients from 3.6 ([release notes](https://docs.n8n.io/changelog/release-notes)).

## 12. Limits of this evidence

- Make's pricing page (`make.com/en/pricing`) returned a Cloudflare challenge to automated fetches, as did Bloomberg and Workday's investor site. Make plan prices are cited only from help-centre examples.
- Zapier's 30 October and 18 November billing changes are cited through UsagePricing's dated captures of Zapier help pages. Zapier's current billing doc confirms the end state (no per-run minimum, tasks from 1 December) but not the earlier wording.
- The Next Gen launch date (23 September) comes from a third-party summary. Zapier's announcement on X was out of scope.
- The Tallyfy account is one company, written by the CEO of a workflow vendor. Community reports are single instances.
- No logged-in product was used. All plan gates come from public pricing and docs, which can lag the product.
- Activepieces' docs changelog stops at September 2026 while releases continue, so recent Activepieces behaviour may be under-reported here.

## 13. What account access would settle

- **n8n Cloud Pro and Enterprise trials:** whether an empty scheduled run counts as an execution, what "capped" overage means in euros, how the Inbox surfaces reviews and self-healing fixes without email, and whether a credential swap during an open review is logged anywhere.
- **Self-hosted n8n 2.x to 3.x on a copy:** run the Migration Report, upgrade, and compare trigger volumes for a week to measure silent drift on polling triggers.
- **Zapier Team and Enterprise:** how a non-owner recovers a Next Gen Zap with an expired connection in practice, what agentic management changed without approval over a month, and real task counts for agent-written versus hand-built versions of the same flow.
- **Make Core and Teams:** the current price per credit by tier, how incomplete executions and event subscriptions behave during a connection failure, and whether locked connections block a needed reauthorization when the owner is away.
- **Activepieces Team and Ultimate:** whether Flow Approvals and Releases behave as documented when changes come through the API or MCP, and credit use for a typical AI step.
- **Pipedream Workflows:** what the JSON export contains and how much rebuilding it saves on another platform.
