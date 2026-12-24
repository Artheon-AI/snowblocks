# Researching 10,000 rows with AI: filters, calls, agents and batches

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

A founder has 10,000 company domains and one question per company. Does the company run a partner or reseller program, and where does its own site say so? This chapter follows that list through deterministic filters, structured model calls, autonomous web research, batch and queue controls, partial failures, observability and spend limits. Prices come from official pages read on 16 December 2026. Every volume is an assumption you can change, and the arithmetic sits in one place so another session can rerun it.

Evidence labels follow the study convention. **Documented** means a current vendor page states it. **Operator-reported** means a practitioner or customer says it happened to them. **Inference** is our own reasoning from documented facts. **Plan-specific** means it depends on a plan or usage tier we could not see. **Unknown** marks what public material does not answer.

## The reference job and its units

Each row starts as a domain and should end with `yes`, `no` or `not_found`, a short quote and a source URL. Asking for evidence and allowing `not_found` is the pattern Clay's own [Claygent prospect-research guide](https://www.clay.com/guides/how-to-use-claygent-for-prospect-research) recommends, because a model with no permission to fail fills the field anyway. Clay partner Jay Mount's [Claygent write-up](https://jaymountconsulting.com/blog/claygent-ai-research) (published 29 September, updated 10 November 2026) adds a formula column that flags any `yes` with an empty evidence field.

The model below uses these assumptions. They are ours, chosen to be easy to replace.

| Stage | Rows in | Assumed per-row work | Rows out |
| --- | --- | --- | --- |
| Deterministic filters | 10,000 | Normalize, dedupe, drop excluded and dead domains | 8,000 (20% removed) |
| Structured call on known pages | 8,000 | Fetch 2 pages, about 6,500 input and 150 output tokens | 5,600 answered |
| Autonomous research | 2,400 (30% unanswered) | 3 searches, about 30,000 input and 1,000 output tokens | Answered, `not_found` or failed |

Recalculate each stage with `rows × (input tokens × input price + output tokens × output price) ÷ 1,000,000`, plus per-call fees.

## Deterministic filters cost almost nothing and shrink every later bill

Normalizing domains, removing duplicates, matching a suppression list and dropping rows already in the CRM need no model. In Clay, formulas, filters, imports and moving data between tables use no Actions. An HTTP API call does use one Action per record (documented in Clay's [Actions and Data Credits guide](https://university.clay.com/docs/actions-data-credits)). A liveness check written as an HTTP call inside Clay is therefore billed as platform work, while the same check in your own script costs only compute.

Clay's [pricing page](https://www.clay.com/pricing) states that an enrichment returning no result costs no Data Credits or Actions. A model that confidently answers a row a filter should have removed is still billed. Every row removed here also disappears from the agent stage, where per-row prices run roughly 4 to 40 times the structured step in the model below (inference).

## What a structured call costs on known pages

Once the domain is clean, fetching the homepage and a likely partner page is cheap. Exa [Contents](https://exa.ai/docs/admin/pricing.md) and Parallel [Extract](https://docs.parallel.ai/getting-started/pricing.md) both list $1 per 1,000 pages or URLs. Firecrawl's [pricing](https://www.firecrawl.dev/pricing) counts one credit per basic page scrape on credit plans. The fetch for 8,000 rows at two pages each comes to about $16 at $1 per 1,000.

The classification itself is a single structured call. OpenAI's [Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs) constrains completed, non-refusal output to the supplied JSON Schema and says the application must still handle refusals, incomplete responses and API errors. Anthropic's [structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs) guarantee schema-compliant responses within documented JSON Schema limits. Neither guarantee checks that the quote appears on the page. A string match between the quote and the fetched text is a cheap deterministic check you can run after the call (inference).

Current list prices give a sense of the spread without tying the job to a model version. OpenAI's [pricing page](https://developers.openai.com/api/docs/pricing) lists a smallest current tier at $0.10 input and $0.50 output per million tokens, and mid tiers at $1 and $5 or $2 and $10. Anthropic's [pricing page](https://platform.claude.com/docs/en/about-claude/pricing) lists its smallest current tier at the same $0.10 and $0.50 for prompts up to 100,000 tokens.

| Structured step for 8,000 rows | Standard | Batch (50% off) |
| --- | --- | --- |
| Smallest tier, $0.10 / $0.50 | $5.80 | $2.90 |
| Mid tier, $1 / $5 | $58 | $29 |
| Mid tier, $2 / $10 | $116 | $58 |
| Page fetch, 16,000 pages at $1 per 1,000 | $16 | $16 |

The model choice moves this step by about $100. The fetch is a fixed cost. Raw HTML is the hidden variable. Drevon's [cost analysis](https://www.drevon.dev/blogs/what-does-running-claude-code-for-gtm-actually-cost-2) (9 September 2026, a vendor of a local research app) estimates 10,000 to 15,000 tokens per uncleaned page, which would multiply the token columns above by about four (operator-reported).

## Autonomous research is a price list per row

The 2,400 rows the pages did not answer go to something that can search. Vendors price this in four different units, so the table converts each to the escalated set and to all 10,000 rows.

| Option | Documented unit price | 2,400 escalated rows | All 10,000 rows |
| --- | --- | --- | --- |
| Model with web search, batched, $2 / $10 tier | $10 per 1,000 searches plus tokens at batch rates | about $156 | about $650 |
| Parallel Task API, `base` / `core` | $10 / $25 per 1,000 successful runs | $24 / $60 | $100 / $250 |
| Exa Agent, `low` / `medium` effort | $0.025 / $0.10 per request | $60 / $240 | $250 / $1,000 |
| Gemini grounding with Google Search | $14 per 1,000 queries after 5,000 free a month | about $31 plus tokens, over 5 days | about $350 plus tokens, over 20 days |
| Clay Claygent on Helium / Argon | 1 / 3 Data Credits plus 1 Action per row | about $100–120 / $305–360 | about $425–500 / $1,275–1,500 |

**Compare three ways to run the same list.** At the $2 / $10 token tier, a deeper search costs $0.065 per row. Three searches cost $0.03 and the batched tokens cost $0.035. Searching all 10,000 rows costs **$650**. Removing 2,000 rows first leaves **$520**. Reading known pages for those 8,000 and searching only the 2,400 remaining questions costs **$230** ($16 of pages + $58 of classification + $156 of deeper research).

The last approach spends $74 before searching. At this rate it must avoid at least 1,139 deeper searches to beat $520. It might do that by accepting incorrect answers. A fair comparison would recheck a sample of accepted and discarded rows and measure cost per correct answer with a supporting source. The calculations omit hosting, paid verification, failures and review time.

The sources and the conditions behind each line follow.

- **Search through a model provider.** Anthropic charges [$10 per 1,000 searches](https://platform.claude.com/docs/en/about-claude/pricing) plus tokens. Search results count as input tokens during the turn and in later turns, and a failed search is not billed. The pricing page lists that fee separately from the batch discount on tokens, so we assume the search fee stays full price (inference). OpenAI lists [web search](https://developers.openai.com/api/docs/pricing) at $10 per 1,000 calls plus search content tokens at model rates for current models. Anthropic's [web search tool](https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool) caps calls with `max_uses`. Its February 2026 tool versions can filter results in code before they reach the context window, which is how the 30,000-token assumption stays plausible (inference).
- **Parallel.** Task runs are [priced per run](https://docs.parallel.ai/getting-started/pricing.md), whether the run fills one output field or twenty. Failed runs are not billed. Processors range from `lite` at $5 per 1,000 to `ultra8x` at $2,400 per 1,000, with documented latency from 10 seconds to 2 hours.
- **Exa.** Fixed-effort [Agent runs](https://exa.ai/docs/admin/pricing.md) cost $0.012 to $1.00 each. Metered `auto` runs bill compute units and $0.005 per search, up to a $5 default cap per run. Websets bill $0.10 per compute unit plus $5 per 1,000 searches.
- **Gemini.** Newer Gemini generations bill [every unique search query](https://ai.google.dev/gemini-api/docs/google-search) the model runs, including queries it does not cite. Grounding on the paid Developer API has a default limit of 1,500 requests per day per project, raised on request. At three queries per row, 2,400 rows need 7,200 queries, about five days at the default limit (inference from the documented cap).
- **Clay.** The [AI pricing guide](https://university.clay.com/docs/ai-pricing) lists web research at 1 Data Credit on Clay's Helium model and 3 on Argon, and 0.5 to 1 for the smallest hosted options. Reasoning models are variable-priced at cost with 0% markup. Every AI run also uses one Action. On the pricing page, Data Credits cost $0.05 each at the 2,500-credit tier and $0.0425 at the 50,000-credit tier (inference from listed tier prices, matching Leapforce's [cost-per-record analysis](https://leapforce.ai/research-insight/clay-pricing-cost-per-found-record)).

On 27 October 2026 Clay made [auto-mode](https://www.clay.com/changelog/auto-mode-for-claygent) the default for new Claygents. Existing Claygents keep their model. Auto is variable-priced at whichever model ran the row. Clay's [engineering post](https://www.clay.com/blog/how-we-built-auto-mode-claygent) (16 November 2026) reports 47% lower cost than sending every task to the most capable model on production traffic, with quality judged by an LLM judge. The router is trained on Clay's own evaluation set and has not been independently audited. The 47% is a vendor measurement (documented as a claim).

Agent loops grow cost in two ways. Each tool result re-enters the context, and the number of steps varies by row. Drevon estimates multi-turn research can use up to 30 times the tokens of a single extraction (operator-reported). The documented controls are `max_uses` on Anthropic search, fixed effort on Exa, a fixed processor on Parallel and fixed-price models in Clay.

## Batch windows halve the token price and add a wait

The providers below offer discounted asynchronous processing. Their limits differ enough to change the job design.

| Path | Discount | Size limit | Completion | Agent loops |
| --- | --- | --- | --- | --- |
| OpenAI Batch API | 50% | 50,000 requests or 200 MB per batch | 24-hour window | Single requests |
| OpenAI background `2h` / `8h` (public beta since 17 November 2026) | 30% / 40% | Shares the batch queued-token limit | Targets the chosen window | Follow-ups keep the discount |
| Anthropic Message Batches | 50% | 100,000 requests or 256 MB | Most within 1 hour, expires at 24 hours | Server tools run inside the batch |
| Gemini Batch API | 50% | 20 MB inline or 2 GB file | 24-hour target, usually faster | Google Search can be attached per request |
| Parallel Task Groups | None beyond processor price | 1,000 runs per POST, 2,000 runs per minute | 10 seconds to 2 hours per run | Each run is an agent |

The [OpenAI Batch guide](https://developers.openai.com/api/docs/guides/batch) counts input tokens against a per-model queued-token limit at submission and allows 2,000 batch creations per hour. The [background mode guide](https://developers.openai.com/api/docs/guides/background) applies the discount to every eligible follow-up in a multi-step run when the window, continuation ID, model and project stay the same. The [changelog](https://developers.openai.com/api/docs/changelog) entry of 17 November 2026 also says new models will not support Flex processing, which the [Flex guide](https://developers.openai.com/api/docs/guides/flex-processing) describes as winding down.

Anthropic's [batch guide](https://platform.claude.com/docs/en/build-with-claude/batch-processing) says web search, web fetch and code execution all work in batch requests. The batch worker can run more loop iterations per turn than a synchronous request. A result that ends in `pause_turn` is unfinished and needs resubmitting. The guide recommends the 1-hour prompt cache for shared context, with cache hits on a best-effort basis. Its [rate limits page](https://platform.claude.com/docs/en/api/rate-limits) caps requests waiting in the processing queue at 200,000 on the Start tier and 300,000 on Build. A 10,000-row job fits in one batch on either provider.

Gemini's [Batch API](https://ai.google.dev/gemini-api/docs/batch-api) documents the 50% price and shows a request with the Google Search tool attached. The grounding daily limit still applies, and we found no statement that batch requests bypass it (unknown).

Clay documents no batch discount. Its unit is the row whenever it runs (inference from the pricing and AI pricing pages).

Forum threads on OpenAI's community site show what the 24-hour window means in practice. A thread opened on [5 March 2026](https://community.openai.com/t/batch-api-degraded-since-march-4-stuck-at-0-progress-expiring-after-partial-completion/1375809) reports a 102-request structured-output batch that completed 50 requests before expiring, followed by resubmissions stuck at zero progress. A [2 September 2026 thread](https://community.openai.com/t/background-mode-responses-stuck-in-queued-indefinitely-never-scheduled-reproducible-with-minimal-requests/1394434) reports background responses stuck in `queued` for hours, an identical retry that finished in about a minute, and an OpenAI support reply that the issue was being looked into. These are operator reports. We did not find a matching incident write-up.

## Queue controls decide which rows wait

Provider limits are only one layer. The orchestrator controls how many rows run at once and who shares capacity.

- [Trigger.dev](https://trigger.dev/docs/queue-concurrency) counts only executing runs against concurrency. A `concurrencyKey` gives each tenant its own limit, and [`batchTrigger`](https://trigger.dev/docs/triggering) starts up to 1,000 runs per call.
- [Inngest](https://www.inngest.com/docs/guides/concurrency) limits concurrently executing steps, so a sleeping run uses no slot. Its [throttling](https://www.inngest.com/docs/guides/throttling) enqueues runs over a rate for later, in order, which suits a third-party search quota.
- [n8n concurrency control](https://docs.n8n.io/hosting/scaling/concurrency-control/) is off by default and applies only to production executions started by triggers or webhooks. Queued executions cannot be retried, and cancelling one removes it from the queue. [Queue mode](https://docs.n8n.io/hosting/scaling/queue-mode/) adds Redis and workers for scale.
- Clay manages provider rate limits when you use its credits. With your own key, its [AI tokens page](https://university.clay.com/docs/ai-tokens) asks for OpenAI Tier 2 or higher and Anthropic Tier 4 or higher for Claygent web research. OpenAI's current [rate limits guide](https://developers.openai.com/api/docs/guides/rate-limits) names its paid tiers Build, Launch and Grow, so that Clay page may be stale (inference).

A per-provider throttle in front of each search API, keyed by provider rather than by job, keeps two concurrent lists from sharing one quota blindly (inference).

## Partial success needs a row ledger

Every path returns some rows and loses others. What comes back and what is billed differ.

| Path | Failed or unfinished rows | Billing |
| --- | --- | --- |
| OpenAI Batch | Error file by `custom_id`, including `batch_expired` lines | Completed work billed, including in cancelled or expired batches |
| Anthropic Batches | Per-request `succeeded`, `errored`, `canceled`, `expired` | The last three are not billed |
| Parallel Task Group | Run states including `failed` and `action_required` | Failed runs not billed |
| Gemini Batch | Job states `SUCCEEDED`, `FAILED`, `CANCELLED`, `EXPIRED` | Uncited search queries still billed |
| Clay variable models | Stops when the balance hits zero, completed rows kept | Withholds the 75th-percentile estimate per row, then refunds or charges the difference |

Anthropic returns results in any order and keeps them for 29 days. OpenAI output files expire after 30 days by default, configurable from 1 hour, and cancellation can take up to 10 minutes. OpenAI's guide says to match results by `custom_id` and resubmit only failed requests. Clay's [AI pricing guide](https://university.clay.com/docs/ai-pricing) documents both its withholding rule and its balance protection.

Combining these gives a minimal handoff (inference). Keep one ledger row per input with a stable ID, stage, attempt count, provider job or run ID, status, cost and evidence URL. A retry reads the ledger and resubmits only rows without a terminal status. A row that fails twice moves to a review queue instead of a third paid attempt. `not_found` is a terminal answer, so it never retries automatically.

## Observability rarely ties the bill to the row

Clay has the most row-aware spend view. Its [credit usage dashboard](https://university.clay.com/docs/credit-usage) breaks a table's spend down by time, by column and by run, exports CSV, and has data from 5 November 2025. Run history lasts one month below Growth and six months on Growth, per the pricing page (plan-specific).

Model APIs report by account structure. Anthropic's [Usage and Cost API](https://platform.claude.com/docs/en/build-with-claude/usage-cost-api) groups tokens by API key, workspace, model and service tier, and marks that endpoint as legacy in favour of a newer analytics API. OpenAI lets you set a [hard monthly limit](https://developers.openai.com/api/docs/guides/spend-limits) per organization, project or API key. One key per list turns the provider dashboard into a per-job meter (inference). Parallel documents a [usage endpoint](https://docs.parallel.ai/service-api/usage/get-usage.md) that reports billed usage by product.

Two gaps matter for agents. Gemini says the billed query count can exceed the queries listed in the response, so per-row cost from metadata undercounts and needs reconciling with Cloud Billing ([documented](https://ai.google.dev/gemini-api/docs/google-search)). [Langfuse](https://langfuse.com/docs/observability/features/token-and-cost-tracking) records ingested costs or infers them from token usage and model price definitions. Search fees are not token usage, so they need to be ingested by your integration to appear (inference).

## Spend controls stop runs at different layers

| Layer | Control | What happens at the limit |
| --- | --- | --- |
| Anthropic organization | Monthly cap by tier, $500 Start, $1,000 Build | Requests return 429 until 00:00 UTC on the 1st, unless the limit is raised |
| OpenAI organization, project or key | Spend alert or hard limit | Hard limit returns 429. Enforcement is not instantaneous, so spend can slightly exceed it |
| OpenAI usage tier | Approved monthly usage, $500 on Build | Separate from limits you set |
| Exa Agent | Per-run cap, $5 default on `auto`, $20 on `ultra` | Usage is billed up to the cap |
| Clay workbook, table or workflow | Credit limits and budgets, Enterprise only | Executions stop at the budget |
| Clay balance | Data Credit balance | Rows not started stay unrun |

The figures come from Anthropic's [rate limits page](https://platform.claude.com/docs/en/api/rate-limits), OpenAI's [spend limits guide](https://developers.openai.com/api/docs/guides/spend-limits) and [rate limits guide](https://developers.openai.com/api/docs/guides/rate-limits), Exa's [pricing](https://exa.ai/docs/admin/pricing.md), and Clay's [credit spend limits FAQ](https://university.clay.com/docs/credit-spend-limits-faq) and [credit budgets](https://university.clay.com/docs/credit-budgets) pages. Clay workflows do not inherit the workspace default limit, so a new workflow runs uncapped until an admin sets one.

A 10,000-row research run with search across all rows costs about $650 in the model above. That exceeds both a new Anthropic organization's $500 Start cap and OpenAI's $500 Build usage tier. On a young account, the account cap can halt a list halfway through (inference, plan-specific).

Clay's Actions are a second meter with no top-up. Actions cannot be bought as one-time top-ups, only through a higher tier ([documented](https://university.clay.com/docs/actions-data-credits)). Data Credit top-ups carry a 30% premium. A Clay table with four billed steps per row uses 40,000 Actions for 10,000 rows, the whole monthly allowance of the Growth tier at its entry level (inference from listed allowances).

## What practitioners report

Clay's [11 March 2026 pricing change](https://clay.com/blog/introducing-clays-new-pricing) split credits into Data Credits and Actions, cut marketplace data prices by 50 to 90%, and said plans were designed so 90% of customers never hit the Actions limit. GTM Daily's [voice-of-customer analysis](https://gtmdaily.com/news/clay-2026-pricing-change-a-deep-dive-voice-of-the-customer-analysis/) two days later sorted the reaction into archetypes. Its agency archetype says one 10,000-row campaign uses 75% of a month's Actions. Steven Forth's [pricing essay](https://pricinginnovation.substack.com/p/what-clays-pricing-journey-teaches) (28 September 2026) quotes complaints about paying Actions on one's own API keys and relays Reddit users calling Actions forecasting "almost impossible" (operator-reported, secondhand).

On 23 June 2026 Clay [announced Audiences](https://www.clay.com/blog/announcing-audiences). The post says users had needed to split lists across tables to get around the 50,000-row table limit, and that Audiences searches without row limits and reuses enrichments across campaigns.

Migration accounts come mostly from sellers of the alternative. Agency founder Xavier Caffrey's [account](https://oneaway.io/blog/clay-alternative-claude-code) (20 April 2026) describes moving a stack to Claude Code and costs Clay Growth at $990 a month by adding $205 of Actions and $290 of Data Credits to the $495 plan. On the current pricing page, $205 and $290 are the prices of Growth's included 40,000 Actions and 6,000 Data Credits, and they sum to $495. The $990 figure appears to count them twice (inference). The same post still recommends Clay below about 500 contacts a month and for teams that want a visual builder.

Deepline's [migration guide](https://deepline.com/blog/migrate-clay-to-deepline) (24 April 2026) reports a 26-row test against Clay. It found email and job-function matches of at least 95%, and research answers that were specific in about 85% of rows. Most misses were name collisions, such as a domain resolving to an unrelated listed company. It estimates $0.15 to $0.22 per row on Claygent with Argon against about $0.03 for three Exa searches plus model synthesis. The sample is small and the author sells the alternative (operator-reported).

Across Clay's own guide, Jay Mount and Deepline, the shared practice is to test 2 to 10 rows with auto-update off, read the cited sources, then scale. Clay publishes no Claygent accuracy rate (unknown).

Dates need care. Leapforce's analysis carries a 14 December 2025 date but discusses the March 2026 plans, so the page was revised after its stated date. Several third-party Clay pricing pages disagree on allowances for the same reason.

## Exception paths for a 10,000-row run

These handoffs follow from the documented behavior above (inference).

1. **Before any paid call**, run filters, write the ledger and set a spend limit on a dedicated key or budget sized to the modelled cost plus a margin.
2. **Pilot 50 rows** on each path. Record tokens, searches, cost per answered row and the share of `yes` rows whose quote string-matches the page.
3. **Submit structured calls as one batch.** If the batch expires, resubmit only the `custom_id`s in the error file. Anthropic does not bill expired requests. OpenAI bills completed work, so nothing is paid twice.
4. **Escalate only `not_found` rows from the page step** to a search agent with a fixed processor, fixed effort or `max_uses`. Resubmit `pause_turn` results from Anthropic batches.
5. **If a quota caps throughput**, such as Gemini's 1,500 daily grounding requests or a provider's per-minute limit, throttle per provider and let the run span days. Splitting the list across accounts is not a documented workaround.
6. **If an account cap returns 429**, stop submitting, keep completed rows, and raise the limit or wait for the reset. Anthropic's message names the reset date.
7. **Route twice-failed rows and unmatched quotes to review.** Send only rows with a verified quote onward to the CRM or sequencer.

## What account access would settle

- **Clay.** How many Actions a typical four-column research table uses per row in the run view, whether auto-mode's per-row credits beat a fixed Helium column on the reference job, and whether workflows started from tables bill as documented.
- **OpenAI.** The queued-token limit for each tier, actual batch and `8h` background completion times for 10,000 requests, and whether web search calls inside background follow-ups get any discount.
- **Anthropic.** Whether the $10 per 1,000 search fee is discounted in batches, how often batched search turns end in `pause_turn`, and processing time for a 10,000-request batch on a Start-tier account.
- **Gemini.** Whether batch requests with Google Search count toward the 1,500 daily grounding limit, and how far billed query counts exceed response metadata on this job.
- **Parallel and Exa.** Cost and accuracy per answered row on the 2,400 hard rows at `base` against `core`, and at `low` against `medium`, scored against a hand-checked sample.
- **All paths.** Whether a 50-row pilot predicts the 10,000-row cost within 20%, and how much spend a cap overshoots before requests start failing.
