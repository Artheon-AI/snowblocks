# Which tools are actually in use?

[Overview](README.md) · [Products](index.md) · [Practitioner accounts](field-notes.md) · 16 December 2026

**Salesforce and HubSpot have strong evidence of paid reach across two independent purchasing samples.** Smaller providers also show up in actual spend. Those samples give little information about which products an operator would choose again, how often people open them or whether anyone uses a particular agent. Those questions need different evidence.

## What buyers paid for

Ramp measures the fraction of businesses in its data that paid a given vendor among businesses that purchased **anything in the same category** over the preceding twelve months. Its [methodology](https://ramp.com/vendors/categories/crm/) describes opted-in US corporate card and bill payments across more than 85,000 businesses overall. These are rounded December snapshots taken mid-month. Category sample sizes are not given. A business can pay several vendors.

| December 2026 category | Selected vendors with purchases among category buyers | What could distort the comparison |
| --- | --- | --- |
| [CRM](https://ramp.com/vendors/categories/crm/) | Salesforce 75%, HubSpot 37%, Zoho 13%, Attio 5%, Pipedrive 5% | A vendor bill can cover several different products. Even the first two sum to more than 100%. The data cannot identify a company's primary CRM. |
| [Sales data](https://ramp.com/vendors/categories/sales-data-providers) | LinkedIn Sales Navigator 44%, Apollo 39%, Clay 23%, ZoomInfo 21%, Crunchbase 10% | An operator can buy both a source and a workbench. A lookup inside someone else's waterfall can be invisible on the final buyer's card. |
| [Sales execution and orchestration](https://ramp.com/vendors/categories/sales-execution-and-orchestration) | Zapier 89%, Gong 9%, lemlist 7%, Outreach 6%, Unify 1% | Ramp classifies a general automation tool alongside sales products. A payment to Zapier could be for payroll. This cannot tell us its share of sales workflows. |
| [AI-first GTM](https://ramp.com/vendors/categories/ai-first-gtm-agentic-systems) | Attention 33%, Relevance AI 21%, Rox 16%, Rattle 12%, Momentum 10%. [11x](https://ramp.com/vendors/11x) shows 8%. | Ramp's summary puts this entire category below 1% of the broader population, with a rounded card showing 1%. It excludes AI used inside incumbent suites. A large fraction of a small category is weak evidence of broad adoption. |
| [Project management](https://ramp.com/vendors/categories/project-management) | Jira 46%, Notion 32%, Asana 22%, monday.com 19%, Linear 16% | A Notion payment does not reveal whether the buyer uses projects, documents, agents or all three. Free workspaces and locally operated software can disappear from spend data. |

[Tropic's Q3 2026 procurement data](https://www.tropicapp.io/intelligence-hub/most-used-software-tools-by-company-size-q3-2026) counts active contracts among companies in each size segment in its network. Among its small and medium businesses, Salesforce appears at 60.5%, Slack 47.8%, HubSpot 41.8% and DocuSign 40.3%. In the mid-market group, Gong reaches 40%. The denominator is all companies in that segment. Do not average these percentages with Ramp's category figures. Neither provider discloses enough to isolate solo firms or infer adoption outside its customer network.

**What this changes.** Established CRM suites merit a baseline even in a study of emerging agents. The data also gives good reason to compare LinkedIn, Apollo and Clay as overlapping purchases. The absence of an agency platform or a self-hosted builder from these selected rows says little about its use.

## What an agent actually changes

Three products in that small AI-first category show why the label alone predicts so little.

- [Attention](https://attention.com/blog-posts/crm-rich-text-context-ai-auto-fill) describes a prompt per CRM field extracting information from a call. A rep can review proposed writes in Slack or the team can allow automatic updates. What happens if a seller changes the field between the meeting and approval?
- [Momentum](https://www.momentum.io/integration) describes getting calls from Gong or Salesloft, summarizing in Slack and updating Salesforce. That bundle could account for purchases in three other categories. The integration listing cannot tell us which app a seller actually opens.
- [Rox's release notes](https://www.rox.com/docs/release-notes/release-notes) describe chat memory on 9 December and custom apps for enterprise customers on 16 December. A shared account plan can call agents for research and risk review. The live-data claim leaves a practical question about whose data a teammate sees after the original author loses access.

Compare [Relevance AI's connection and spending rules](automation/agents.md), [11x and the phone handoff](engagement/sdr.md) and [the new sales suites](suites/ai-sales.md). A documented write, configurable pause or recoverable activity history is stronger capability evidence than a financing announcement. None of those measures conversion quality.

## What people wanted and what they liked

[Efficient App](https://efficient.app/blog/software-selection-report) asked 7,296 software shoppers between April 2024 and May 2026 about their goals. Multiple selections were possible. Automating more work appealed to 40.5% of people working alone and 51.1% of those with teams. Both groups selected using AI at 38.7%. These were visitors to a software recommendation business before this study’s main window. The answers support taking automation seriously on its own. They do not measure implementations.

Enthusiasm is best supported here by a specific change someone valued, accompanied by a reason another person might disagree.

| Evidence | What it supports | Counterweight |
| --- | --- | --- |
| [HighLevel reviews](suites/highlevel.md) and [two consolidation accounts](field-notes.md#consolidating-and-leaving-a-suite) | Some operators value being able to maintain the website, calendar and follow-up themselves. | Review invitations affect sampling. One operator moved funnel work out again. The cost of taking conversation history along is a separate question. |
| [Leadspicker reviews and workflow](engagement/leadspicker.md) | A reviewer describes repeatable qualification across agency clients. | Other reviewers flag learning time and affordability. The small review set supplies no count of active campaigns. |
| [Clay community and migration accounts](data/enrichment.md) | People share specific ways to stop paying for redundant lookups and improve the research step. | An operator can value the editor and dislike the meter. Public before-and-after bills are scarce. |
| [A detailed Zapier migration](https://tallyfy.com/engineering-zapier-to-n8n/) | Moving 21 automations shows willingness to incur switching costs. | The operator sells workflow software. Their new deployment needed authorizations the old platform had supplied. |
| [Attempts to preserve Arc workflows](work/switching.md) and [one developer's Linear sample](work/attention.md) | Rebuilding a workflow or checking 50 real notifications provides concrete evidence of which behavior mattered. | People who build their own tools are highly selected. Neither case estimates satisfaction among all users. |

For a count tied to a defined unit, use the [CRM filings](suites/crm-suites.md), [agency disclosures](suites/agencies.md) and [builder reports](automation/builders.md) alongside the purchasing panels. A paying organization, sub-account, monthly builder, install, review and successful run answer six different questions. There is no defensible single “most loved” ordering here.
