# Is this still the right person? Verification, matching and suppression before outreach

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

A team exports 2,000 enriched contacts from a list tool, checks the emails, adds mobile numbers and pushes the rows into HubSpot or Salesforce. Three months later it reimports the same segment with fresh enrichment. Each step makes an identity claim. The address reaches a mailbox. The number belongs to this person. The person still works at this company. This row is the same person as an existing CRM record. Nobody has asked to stop hearing from us.

The public evidence for each claim is uneven. Email verification has several published benchmarks from the second half of 2026, all run by vendors. Phone quality has one self-funded benchmark with open data. Job-change accuracy has marketing figures and no published test. CRM matching and suppression are mostly documented behavior, which makes the exception paths easier to trace than the outcomes.

## What does "valid" mean on a catch-all domain?

A catch-all domain accepts mail for any address at SMTP time, so a basic mailbox check learns nothing. Verifiers have responded by resolving more of these addresses themselves.

- ZeroBounce [announced on 8 July 2026](https://www.prnewswire.com/news-releases/zerobounce-improves-catch-all-email-validation-for-microsoft-365-google-workspace-and-more-302820092.html) that it now classifies many catch-all addresses on Microsoft 365, Google Workspace and major secure email gateways as valid or invalid during standard validation. It says the extra check had taken up to 48 hours and that, in internal production testing, Microsoft 365 addresses returned as catch-all fell by more than 99.98%. The domain's catch-all configuration is still reported.
- MillionVerifier's undated help article on its [catch-all verifier](https://help.millionverifier.com/email-verification/introducing-our-catch-all-email-verifier) says the feature is on by default, costs no extra credits, returns results in 10 to 60 seconds and identifies 98% of valid catch-all addresses. Uncertain addresses still come back as catch-all.
- Clay's own course says its email waterfall [validates with ZeroBounce by default](https://university.clay.com/lessons/enriching-people-data) and *treats catch-all emails as valid* unless the user turns on "Only mark 'Safe to Send' emails as valid".

The last point matters for downstream tools. A row that says "validated" in a Clay export may be a catch-all that was never resolved. Teams that rely on a sending tool's bounce limits should carry the verifier's raw status and the catch-all flag into the CRM and sequencer, alongside any summary field. Microsoft's [requirements for high-volume Outlook.com senders](https://techcommunity.microsoft.com/blog/microsoftdefenderforoffice365blog/strengthening-email-ecosystem-outlook%E2%80%99s-new-requirements-for-high%E2%80%90volume-senders/4399730) (April 2025) ask senders to remove invalid addresses regularly, without naming a bounce threshold.

## How much can the verifier benchmarks tell you?

Three recent benchmarks are worth reading closely because each publishes its method and offers raw data. Each was run by a vendor that sells the product it tested.

| Benchmark | Sample and ground truth | What it reports | Built-in bias |
| --- | --- | --- | --- |
| [Anymail Finder](https://anymailfinder.com/blog/email-verifier-benchmark), 1 September 2026 | 8,000 catch-all or greylisted addresses behind Google Workspace, Microsoft 365, Mimecast and Proofpoint. Only the 663 addresses where tools disagreed were delivery-tested, as accepted or hard-bounced. | Coverage on all 8,000 and correctness on the 663. Per-row dataset published. | All addresses came from Anymail Finder's own earlier verdicts. Cases where every tool was wrong are invisible. |
| [Allegrow](https://www.allegrow.co/knowledge-base/best-email-verification-tools-benchmark), 19 August 2026 | 10,000 addresses at 251 catch-all domains. 500 real professionals with about ten permutations each, plus 5,000 invented people. Real people confirmed from public profiles. | How many real people each tool found and how many invented addresses it called valid. Dataset on request. | Allegrow sells catch-all verification. A real person counts as found if any permutation is valid, so the test says less about which address is right. |
| [Hunter](https://hunter.io/email-verification-guide/best-email-verifiers/), 3 November 2025 | 2,700 addresses from replies to recent Hunter outreach plus 300 invalid addresses, run through Clay's integrations at default settings. | One accuracy score per tool, where "unknown" and accept-all lower the score. Raw spreadsheet linked. | Hunter states that many addresses may have been found with Hunter in the first place. |

Read together, the tests agree on a few shapes and conflict on the headline numbers.

**Abstention hides errors in both directions.** In Anymail Finder's test, NeverBounce gave a valid or invalid verdict on 4.4% of the 8,000 and MillionVerifier on 40.4%. A verifier that abstains rarely sends a bounce, and it also discards reachable people. Anymail Finder counts 473 of 491 reachable addresses lost for NeverBounce on the contested set.

**Errors cluster by mail infrastructure and by employer.** In the same test, 57 of ZeroBounce's 61 false valids were on Mimecast domains, two months after its catch-all update shipped. Anymail Finder's own 107 false invalids came mostly from four large Microsoft 365 tenants, with 57 at a single company. A list concentrated on a few large employers can swing a team's experience far from any benchmark average. Anymail Finder re-scored the set with one vote per domain and with capped addresses per domain and reports the same order. That check addresses concentration inside the sample. It cannot show whether the sample resembles a given team's list.

**One error pattern repeats across two independent designs.** MillionVerifier called 640 of Allegrow's 5,000 invented addresses valid and produced 106 false valids among Anymail Finder's 663 contested rows. Two vendors with different samples and ground truth found the same tendency. That is stronger evidence than either figure alone. It is still vendor evidence.

**The outcome measure has a gap.** Anymail Finder reports SMTP acceptance or hard bounce. A catch-all server that accepts a message for a nonexistent mailbox and silently discards it would count as "accepted". The benchmark cannot show how often that happens. Allegrow's ground truth avoids that problem by starting from known people, and then cannot say whether the address a tool marked valid is the one the person reads.

A team can run the same check on its own data. Allegrow's write-up recommends using reply history as ground truth, and a team's own replies and hard bounces are a better sample of its market than any public set. Count abstentions as their own outcome and report errors by gateway and by domain.

## Is the mobile number the prospect's?

The clearest public phone test in 2026 is Outbound Kitchen's [US B2B mobile data benchmark](https://outbound.kitchen/research/mobile-data-benchmark-2026/), published 1 June 2026 and run in May. Elric Legloire, who sells outbound advisory and not data, paid about $2,521 to run 1,400 US contacts scraped from LinkedIn through ten providers. ZoomInfo data came through a colleague's account. Each of the 3,446 numbers was checked for line type with Trestle and for the name on the line with IPQS. Only exact name matches counted as the right person.

Across all providers combined, 1,390 contacts had some number, 1,347 had a valid mobile and 957 had a right-person mobile. Of valid mobiles, 60% matched the prospect, 25% belonged to someone else and 15% could not be confirmed. Legloire's recommendation is to validate line type and name before dialing, at about $0.10 a number. The right-person check depends on one identity vendor's name data, so a provider whose numbers IPQS covers poorly would look worse than it is. A predicted-reachability score is reported separately and was never tested with real dials. The per-persona cuts rest on 100 to 200 contacts. The dataset is downloadable without an email address.

Vendor phone claims could not be checked against this. A Lusha post comparing its own hit rate with a ZoomInfo waterfall appeared in search results and returned a 404 when opened in December 2026.

Line-type checks have documented limits of their own. Twilio's changelog for [Line Type Intelligence general availability](https://www.twilio.com/en-us/changelog/lookup-line-type-intelligence-is-now-generally-available) (July 2025) added an Overrides API because "occasionally the line type returned is inaccurate". The current [Line Type Intelligence docs](https://www.twilio.com/docs/lookup/v2-api/line-type-intelligence) (modified 24 July 2026) return no carrier data for several line types, including personal, toll-free and unknown numbers. Twilio's [Line Status announcement](https://www.twilio.com/en-us/blog/products/launches/lookup-line-status-public-beta) says reachability checks do not query the FCC Reassigned Numbers Database and points US consumer texting to its separate Reassigned Number package with a last-consent date. The [FCC's database page](https://www.fcc.gov/reassigned-numbers-database) says providers must wait at least 45 days before reassigning a disconnected number and that callers may be liable under the TCPA if they call a reassigned number without checking. That legal exposure is mainly a consumer and SMS question. For B2B cold calling, the line-type and name checks address the cost Legloire describes, which is wasted dials on the wrong person.

## Has the person moved on?

The base rate is the slowest-moving fact here. The Bureau of Labor Statistics [September 2026 tenure release](https://www.bls.gov/news.release/archives/tenure_09242026.htm) reports median tenure with the current employer at 4.1 years in January 2026, up from 3.9 years in 2024. Workers aged 25 to 34 had a median of 3.0 years. A median is not an annual churn rate, so it should not be converted into a monthly decay figure. It does show that a B2B list built from younger, mobile roles will go stale faster than one built from long-tenured executives. BLS blocked direct automated access, so the release was read through a text mirror.

Job-change products publish accuracy claims of 85% to 95% without published tests, and comparisons of them come from competing vendors. Letterdrop's [UserGems alternatives post](https://letterdrop.com/blog/usergems-alternatives) of 8 December 2026 is one example. No independent job-change benchmark turned up for 2026.

The product documentation is more useful than the claims because it shows what happens to the record. Apollo's help article on [enriching contacts with job changes](https://knowledge.apollo.io/hc/en-us/articles/5130064363661-Use-Job-Change-Alerts-to-Enrich-Contacts) (read through a text mirror after a bot challenge) offers two paths:

- **Update the existing contact** with the new title, company and email. Activity history stays on one record, and the old employer loses its link to that person.
- **Create a new contact** and move the outdated record to a required stage, such as Do Not Contact, with an optional new owner.

Job-change enrichment uses Apollo's waterfall by default, which can spend credits on third-party sources until an email is found. Access depends on plan.

The two paths produce different reimport behavior. A list tool that matches on email will miss a person who changed jobs, because the new address does not match the old record. It will then create a second person record unless matching also uses a LinkedIn URL or another stable person key. The safer handoff from a job-change tool keeps the old email on the suppressed record and passes the new email together with that stable key.

## Which record is the same person or company?

### Inside HubSpot

HubSpot's knowledge base, [updated 2 October 2026](https://knowledge.hubspot.com/records/deduplication-of-records), says contacts are deduplicated automatically by email and companies by domain. Other objects can be deduplicated with record IDs during import. The [duplicates manager](https://knowledge.hubspot.com/records/manage-duplicate-records) (updated 9 December 2026) surfaces likely pairs daily and when records are created. It compares names, email, IP country, phone, zip code and company name for contacts. Plan limits shape what a team can do:

- Custom detection rules need Data Hub Professional or Enterprise, with up to two rules per object and nine properties per rule.
- Bulk management shows up to 30,000 duplicate pairs on Professional and 100,000 on Enterprise.
- Merge rules let an admin stack up to five criteria to choose a winning record, set up to 20 property overrides and add exclusions that keep a pair out of "bulk and automated merging".
- An Enterprise audit log covers "recently auto-merged records and rejected suggestions".

The article does not explain how automated merging is switched on. A [Quill comparison](https://www.tryquill.com/blog/best-hubspot-deduplication-tools) describes merge rules as a public beta. Whether automated merges run in a given portal is account-specific and unknown from public pages.

HubSpot also published a beta [Data Quality API](https://developers.hubspot.com/docs/api-reference/2027-03-beta/crm/data-quality/guide) under the 2027-03 version. It returns HubSpot's scored duplicate pairs and custom rule definitions "so agents and integrators can act on HubSpot's own signals rather than building independent candidate lists". It needs the `crm.data_quality.objects.duplicates.read` scope and covers contacts and companies.

### Between HubSpot and Salesforce

HubSpot's guide to [duplicate Salesforce records](https://knowledge.hubspot.com/salesforce/duplicate-salesforce-leads-or-contacts-syncing-to-hubspot) (updated 7 December 2026) states that leads and contacts match on email only. Two Salesforce records for the same person with different emails stay separate in HubSpot. Companies, opportunities, cases, activities and custom objects can deduplicate on a mapped field when the updated syncs are in use. Other data syncs [match contacts by email and companies by name or domain](https://knowledge.hubspot.com/integrations/match-records-in-data-sync) by default, with normalization of name fields.

On the Salesforce side, Trailblazer community answers and admin write-ups such as [Tenth Revolution's](https://blog.tenthrevolution.com/insights/salesforce-duplicate-management) report that cross-object lead-to-contact rules run only when records are created or edited and are not available in duplicate jobs. That is operator-reported and was not confirmed in current Salesforce Help. Admins who rely on native tools should check it in a sandbox before assuming an existing Lead will block a new Contact on reimport.

### Insycle and alternatives

Insycle's public [product news](https://news.insycle.com/) shows steady work on the exception paths:

- **24 March 2026.** Magical Import can match Salesforce Leads and Contacts in one pass and label each match by type. A permanent exclusion list stops look-alike groups, such as two people sharing a name, from resurfacing in every run.
- **6 December 2026.** A "Synthetic" merge for Salesforce contacts, leads and accounts moves related records that Salesforce's native merge leaves behind, including Field Service work orders. If any related record cannot be re-parented, the whole group is skipped and logged. Native stays the default.
- **28 October 2026.** HubSpot merges can combine multiple HubSpot user records.

[Pricing](https://www.insycle.com/pricing/) is based on records in the connected databases, with unlimited users and operations. At the 100,000-record default, the page showed Starter at $100 a month billed annually.

Plauti offers the clearest emerging AI approach among dedupe vendors. Its [release notes](https://www.plauti.com/hub/release-notes) show Apps 3.0.0 on 12 October 2026 introducing the Plauti MCP. The [headless deduplication page](https://www.plauti.com/feature/headless-deduplication) shows an assistant that builds matching scenarios, runs jobs, explains a match score field by field and can "merge all pairs above 95%". It says merges wait for confirmation, run under the user's own CRM permissions and can be undone. The same notes list a bulk validation API for emails, phones and addresses in Plauti Verify on 12 October 2026. Validity's [DemandTools page](https://www.validity.com/demandtools/) now markets Salesforce dedupe as "AI-ready" but offered no public 2026 release notes.

Adoption figures for these approaches are absent. The evidence shows what vendors have shipped and demonstrated. It does not show how many teams let an agent merge records.

### Inside list tools

Clay's [guide to duplicate contacts](https://www.clay.com/guides/how-to-remove-duplicate-contacts) (5 December 2026) says its native Dedupe is exact-match, case- and whitespace-sensitive and limited to one column. It suggests a workflow of normalized keys, a Lookup Rows match and an AI same-person score, auto-merging at 90 or above and reviewing 70 to 89. It recommends writing back by Salesforce record ID after a sandbox test and notes that Salesforce writes cannot be undone.

One normalization step in that guide needs care. It strips dots and plus-tags from the email local part so that `j.smith@example.com` and `j.smith+crm@example.com` both become `jsmith@example.com`. Personal Gmail addresses ignore dots, but a company mail server may treat `j.smith` and `jsmith` as different people, and [RFC 5321](https://www.rfc-editor.org/rfc/rfc5321#section-2.4) says local parts must be treated as case-sensitive by SMTP implementations. Normalized keys work for finding candidates. The original address should survive the merge, and a team should confirm before sending that the address it keeps is the one the person used.

## What stops a reimport from undoing the cleanup?

Reimport failures usually come from a key mismatch or from a list that was checked at the wrong moment.

**CRM imports.** HubSpot's [import article](https://knowledge.hubspot.com/import-and-export/import-records-for-a-single-object) (updated 4 December 2026) offers create-and-update, create-only and update-only modes. Updates need a unique identifier such as record ID, email or domain. A per-property "Don't overwrite" box protects values a person has corrected. A pre-import duplicate check exists only for accounts in the "Duplicate Management at Import" public beta. The importer also asks the user to confirm that the file contains no purchased list, which bears directly on outbound lists bought from data vendors.

**List tool to CRM.** Clay's [CRM export lesson](https://university.clay.com/lessons/exporting-to-crm) recommends a Lookup Contact step keyed on email, with the create action set to run only when no contact ID was found, tested on ten rows first. The job-change gap above applies here. Email-only keys miss the same person at a new address.

**Sequencer suppression.** Sending tools differ on when a block takes effect:

- In Smartlead, a [Global Block List entry](https://helpcenter.smartlead.ai/en/articles/410-blocked-leads-still-receiving-emails-in-smartlead) (article updated 2 December 2026) marks matching leads Blocked in existing campaigns and cancels unsent emails. An entry with no client blocks every campaign that exists now, but it does not stop leads uploaded to client campaigns later. Removing an entry does not unblock leads already marked. The list is not available on the Base plan.
- Instantly's [Global Blocklist](https://help.instantly.ai/en/articles/9214389-global-blocklist) checks the Blocklist tab at import and across running campaigns. A Google Sheets blocklist is checked only at import. Automatic blocking from specific statuses or reply phrases requires higher plans. Automatic blocking of unsubscribes is available on all Outbound plans.

**Concrete handoff.** Keep one suppression source, keyed on both email and domain, with a reason and a date. Push it to the CRM and to every sending workspace and client before any upload, and again when an entry is added. Keep a suppressed record in the CRM with a Do Not Contact status. Deleting it lets the next reimport recreate it as a new contact.

**Exception paths to test** before trusting a pipeline:

1. A person with two emails in Salesforce reimported through HubSpot.
2. A changed-job contact reimported from a list tool that matches on email only.
3. A client-specific block in a multi-client Smartlead workspace, with a later upload.
4. A Google Sheets blocklist added after a campaign started.
5. A merge that a later sync from the other CRM reverses.

## Evidence status

| Claim | Status |
| --- | --- |
| HubSpot dedupe keys, rule limits, pair caps, merge rules, import modes, Salesforce sync matching | Documented in current knowledge base, plan-specific |
| HubSpot automated merging in a specific portal | Unknown. Referenced in docs without setup steps |
| HubSpot Data Quality API for agents | Documented, beta |
| ZeroBounce and MillionVerifier catch-all changes | Vendor announcements with internal figures |
| Verifier accuracy comparisons | Vendor-run benchmarks with published methods. Some patterns repeat across tests |
| Mobile right-person rates | One self-funded benchmark with open data, May 2026, one name-matching source |
| Job-change accuracy | Vendor claims only. Untested publicly |
| Salesforce cross-object rules absent from duplicate jobs | Operator-reported |
| Plauti MCP merge flow | Documented and shown on the vendor page. Usage unknown |
| Smartlead and Instantly suppression timing | Documented, plan-specific |
| Email-only keys duplicating job changers | Inference from documented matching behavior |

Some sources could not be read. Reddit was not reachable by search or direct fetch, so practitioner threads from there are missing. HubSpot Community, Clay Community, G2 and Capterra pages either blocked automated access or rendered without content. BLS and Apollo pages were read through a text mirror. X was covered in a separate study lane.

## What account access would settle

- **HubSpot Data Hub Professional or Enterprise portal.** Whether automated merging is on, what the audit log records, how merge exclusions behave in bulk merges, and whether the Duplicate Management at Import beta catches near-duplicates that email matching misses.
- **HubSpot plus a Salesforce sandbox.** What happens to two Salesforce contacts with different emails for one person, and whether an Insycle Synthetic merge survives the next sync.
- **Clay workspace.** How "Safe to Send" changes the waterfall result on a known catch-all list, and how the exclusion-table limits work at 50,000-plus rows, which community threads report and could not be checked.
- **Verifier accounts (ZeroBounce, MillionVerifier, Allegrow, BounceBan, NeverBounce).** A rerun of one team's own replied and hard-bounced addresses, reported by gateway and domain with abstentions counted separately.
- **Apollo plan with job-change alerts.** Detection lag against known moves, and whether "create new contact" plus Do Not Contact keeps a later list import from reviving the old record.
- **Smartlead and Instantly workspaces.** A timed test of block entries against running, paused and newly uploaded campaigns across clients.
- **Plauti trial with the MCP.** Whether merges actually wait for confirmation and how an undo restores related records.
