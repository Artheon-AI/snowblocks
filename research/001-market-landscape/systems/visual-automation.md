# Visual automation builders: n8n, Make, Zapier, Activepieces

[Market survey](../README.md) · [Durable execution](durable-work.md) · [Agent graphs](agent-graphs.md) · [Self-hosting](../fieldwork/self-hosting.md)

*Research snapshot: 13 December 2026. Scope: how four established visual workflow builders behave when one real business flow runs through them. The flow is **inbound webhook → enrichment → human approval → write to a system of record**. The chapter covers self-host architecture and code (n8n in depth, Activepieces as the MIT-licensed counterpart), data mapping, debugging, versioning and partial failure. Dated practitioner evidence is from March to December 2026 where available.*

*Labels used below: **[doc]** vendor documentation, **[code]** source repository, **[advisory]** security advisory, **[anecdote]** one practitioner's report, **[inference]** this author's reading of the evidence, **[unknown]** not established from public sources. Prices are as shown on public pricing pages on the snapshot date.*

---

## 1. Status at a glance

| | **n8n** | **Make** | **Zapier** | **Activepieces** |
|---|---|---|---|---|
| Current line | 3.x stable since 3.4.1 (26 Nov 2026), latest 3.5.6 (10 Dec 2026); 2.x on security and critical fixes for 12 months after v3 stable; 1.x support ending ([docs](https://docs.n8n.io/changelog/v30-breaking-changes), [forum](https://community.n8n.io/t/announcing-n8n-version-3-0/324016), [releases](https://github.com/n8n-io/n8n/releases)) | SaaS only. Scenarios billed in **credits** ([pricing](https://www.make.com/en/pricing)). New *Make AI Agents* app since 11 Feb 2026, still labelled **Beta** ([timeline](https://help.make.com/2026), [pricing](https://www.make.com/en/pricing)) | SaaS only. **Classic Zaps** are GA. **Next Gen Zaps** were announced 23 Sep 2026 and are in **open beta** ([community](https://community.zapier.com/product-updates/the-next-generation-of-zaps-is-here-53832), [docs](https://docs.zapier.com/zaps/agentic-management-in-zaps.md)) | Latest tag `0.94.0-hotfix.1`, 1 Dec; 0.94.0 on 25 Nov ([releases](https://github.com/activepieces/activepieces/releases)). The release page omits the year; 2026 is inferred from adjacent October 2026 hotfixes |
| Licence and hosting | Sustainable Use License (source-available, "internal business purposes"); `.ee.` files under a separate Enterprise License ([LICENSE.md](https://github.com/n8n-io/n8n/blob/master/LICENSE.md)). Self-host (Docker only from v3) or Cloud | Proprietary SaaS | Proprietary SaaS. The Next Gen code SDK package `@zapier/zapier-durable` is MIT ([docs](https://docs.zapier.com/zaps/use-the-workflow-manager-to-build-and-view-your-zaps.md)) | MIT "Expat" outside `packages/ee/` and `packages/server/api/src/app/ee`, which are commercial ([LICENSE](https://github.com/activepieces/activepieces/blob/main/LICENSE)). Self-host or Cloud |
| Adoption signal | ~214k GitHub stars, 61.8k forks, 29.5k commits on master ([repo](https://github.com/n8n-io/n8n)) | n/a | n/a | 26.1k stars, 4.7k forks ([repo](https://github.com/activepieces/activepieces)) |
| Billing unit | One **execution** = one run of the whole workflow, whatever its size ([pricing](https://n8n.io/pricing/)) | One **credit** per module action, per bundle ([pricing](https://www.make.com/en/pricing), [operations](https://help.make.com/operations)) | One **task** per successful action step. Triggers, Filter, Formatter, Paths and Delay are free ([pricing](https://zapier.com/pricing)) | **Credits**: 1,000 free, 10k on Plus at $20, 50k on Team at $200 ([pricing](https://www.activepieces.com/pricing)) |
| Native approval step | Yes. *Send and Wait for Response* on Slack, Gmail and other nodes; *Human review* on AI-agent tools ([Slack approvals](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.slack/), [HITL](https://docs.n8n.io/advanced-ai/human-in-the-loop-tools/)) | **Not found** in help docs or the 2026 release timeline **[unknown]** | Yes. *Human in the Loop by Zapier*: *Request Approval* and *Collect Data* ([doc](https://help.zapier.com/hc/en-us/articles/38731463206029)) | Yes. **Waitpoints** with approval links ([doc](https://www.activepieces.com/docs/install/architecture/waitpoints.md)) |
| Retry after partial failure | *Retry with currently saved workflow* or *Retry with original workflow* ([doc](https://docs.n8n.io/workflows/executions/all-executions/)) | Incomplete executions with **Retry selected** or **Resolve** ([doc](https://help.make.com/manage-incomplete-executions.md)) | Replay *Errored steps* or *Entire Zap*; Autoreplay ([doc](https://help.zapier.com/hc/en-us/articles/8496241726989)) | *From failed step* or *On latest version* ([doc](https://www.activepieces.com/docs/flows/debugging-runs)) |
| AI repair of failed runs | *Self-healing workflows*, **preview**, review required ([blog, 1 Dec 2026](https://blog.n8n.io/introducing-self-healing-workflows/)) | None found | Next Gen *Healing*: *Off*, *Suggest fixes* or *Automatically fix* (the default for new workflows) ([doc](https://docs.zapier.com/zaps/agentic-management-in-zaps.md)) | None found |

Adjacent products not traced here: Pipedream signed a definitive agreement to be acquired by Workday on 19 Nov 2025, expected to close by 31 Jan 2026 ([Workday](https://newsroom.workday.com/2025-11-19-Workday-Signs-Definitive-Agreement-to-Acquire-Pipedream)); its post-close status was not verified **[unknown]**. Windmill appears in X roundups as a code-first alternative, but no first-hand 2026 failure or abandonment evidence was found for it (see §8).

---

## 2. The reference flow

The same four-stage job runs through every product:

1. **Webhook.** A website form or a third-party system POSTs a JSON lead.
2. **Enrichment.** An HTTP call to a data provider, plus an LLM summary of the company.
3. **Approval.** A person approves or rejects in Slack or email. That can take minutes or days.
4. **Write.** The record is created or updated in a CRM, and a row is appended to a sheet.

The flow stresses four things that marketing comparisons skip:

- **What the caller gets back** from the webhook.
- **Where a paused run lives** while it waits for a human.
- **Which version of the workflow** a retry runs against.
- **What happens to side effects** that already succeeded when a later step fails.

---

## 3. n8n

### 3.1 Product status and version churn

n8n now keeps three major lines alive at once:

- **2.0 (December 2025)** separated *Save* from *Publish* ([AlternativeTo, Dec 2025](https://alternativeto.net/news/2025/12/n8n-2-0-enhances-security-speeds-up-automation-workflows-and-simplifies-production-updates)). The *Activate/Deactivate* toggle became *Publish/Unpublish* buttons. The CLI `update:workflow` became `publish:workflow`/`unpublish:workflow`. Task runners for Code nodes became the default. `N8N_BLOCK_ENV_ACCESS_IN_NODE` now defaults to `true`. MySQL/MariaDB support was dropped. In-memory binary mode and `n8n --tunnel` were removed ([v2.0 breaking changes](https://docs.n8n.io/changelog/v20-breaking-changes)).
- **3.0** was announced on 23 Oct 2026 as a beta for 27 Oct, with "stable in early December" ([forum](https://community.n8n.io/t/announcing-n8n-version-3-0/324016)). Stable actually arrived with **3.4.1 on 26 Nov 2026** ([v3.0 breaking changes](https://docs.n8n.io/changelog/v30-breaking-changes)). A secondary account says the Docker `latest`/`stable` tags moved from 2.49.9 to 3.4.1 on 1 Dec ([dev.to, 7 Dec 2026](https://dev.to/alfazreviews/n8n-30-stable-is-out-what-changed-for-your-workflows-1ef5)). The forum shows a thread titled "Why was n8n 3.4.1 tagged as stable today without prior announcement?"; its body could not be retrieved.
- **3.0 is a reliability and security release, with no new features** ("v3 itself doesn't add big new features", [forum](https://community.n8n.io/t/announcing-n8n-version-3-0/324016)):
  - Self-host is **Docker-only**. "n8n 3.0 doesn't publish a runnable n8n package to npm."
  - `~/.n8n/binaryData` is renamed to `~/.n8n/storage` on first start, and n8n refuses to start if both exist.
  - **Encryption key rotation** is on by default.
  - Unverified community packages are off (`N8N_UNVERIFIED_PACKAGES_ENABLED=false`).
  - The Slack credential **requires a Signing Secret**. Published Slack Trigger workflows stop receiving events until one is added.
  - **37 legacy nodes are removed**, including Function, Function Item, Cron, Interval, Item Lists, AI Transform and the legacy OpenAI node. LangChain Code, Zep and SerpApi have no replacement. A published workflow that contains a removed node does not activate at startup.
  - `N8N_RUNNERS_TASK_TIMEOUT` drops from 300 to 60 seconds.
  - Internal-mode task runners are deprecated.
  - Several of these changes need prep before the upgrade. The *Migration Report* (Settings, 2.39+) auto-fixes some issues and saves each fix as a new workflow version ([v3.0 breaking changes](https://docs.n8n.io/changelog/v30-breaking-changes)).
- **Support end for 1.x is reported inconsistently.** The forum says 31 Dec 2026; a secondary source says it moved to 31 Jan 2027 ([dev.to](https://dev.to/alfazreviews/n8n-30-stable-is-out-what-changed-for-your-workflows-1ef5)) **[unknown which is current]**.

**[inference]** Two major versions inside twelve months turn a small self-hosted install into recurring migration work. Each upgrade carries default flips, and those flips change behaviour without any edit to the workflow: Slack triggers go silent, Code nodes lose env access, and community nodes stop loading.

### 3.2 Self-host architecture

**Processes** ([queue mode](https://docs.n8n.io/hosting/scaling/queue-mode/)):

| Role | Started with | Does |
|---|---|---|
| **main** | `n8n` | Editor/API, timers, pollers, receives webhooks (unless disabled), enqueues executions |
| **worker** | `n8n worker --concurrency=N` (default 10, docs recommend ≥5) | Pulls jobs from Redis and runs the workflow |
| **webhook processor** (optional) | `n8n webhook` | Receives `/webhook/*` and `/webhook-waiting/*` traffic and enqueues it. `/webhook-test/*` must still reach main |
| **task runner** sidecar | `n8nio/runners` image, same tag as `n8nio/n8n` | Runs Code-node JS/Python behind a broker on port 5679, authenticated by `N8N_RUNNERS_AUTH_TOKEN` ([task runners](https://docs.n8n.io/hosting/configuration/task-runners/)) |

**Queue mode:**

- Set `EXECUTIONS_MODE=queue` on every process.
- Redis is the broker, through Bull with the `QUEUE_BULL_REDIS_*` variables. Postgres is required, because SQLite is not supported in queue mode.
- `N8N_ENCRYPTION_KEY` must match across all processes.
- **Multi-main** (`N8N_MULTI_MAIN_SETUP_ENABLED`, leader election with a 10 s key TTL) is **self-hosted Enterprise only** and not available on Cloud. The leader alone runs at-most-once tasks: timers, pollers and pruning ([queue mode](https://docs.n8n.io/hosting/scaling/queue-mode/)).
- Large webhook responses relay through Redis up to 64 MiB, with an offload option from 2.34.0.

**Concurrency** ([doc](https://docs.n8n.io/hosting/scaling/concurrency-control/)):

- `N8N_CONCURRENCY_PRODUCTION_LIMIT` is off by default.
- When it is set, excess production executions wait in a FIFO queue.
- **Queued executions cannot be retried.**
- Manual, sub-workflow, error and CLI executions are exempt.

**Execution data** ([doc](https://docs.n8n.io/hosting/scaling/execution-data/)):

- Pruning is on by default, at 336 h (14 days) or 10,000 executions.
- Executions that are `new`, `running`, `waiting` or annotated are never pruned.
- What gets saved is controlled by `EXECUTIONS_DATA_SAVE_ON_ERROR`, `_ON_SUCCESS` and `_ON_PROGRESS`, which can be overridden per workflow.
- `EXECUTIONS_DATA_SAVE_ON_PROGRESS` defaults to `false`. A practitioner later pointed to this as the reason stuck runs look like engine hangs ([#36886](https://github.com/n8n-io/n8n/issues/36886)).

**Binary data** ([doc](https://docs.n8n.io/hosting/scaling/binary-data/)):

- `N8N_DEFAULT_BINARY_DATA_MODE` is `filesystem` in single-process mode and **`database` in queue mode**.
- `s3` and `azure` modes need a licence that includes external storage.
- Filesystem mode in queue setups needs one shared volume mounted on every process.

**Plan boundaries** ([pricing](https://n8n.io/pricing/)):

- **Community (self-host).** Free. Execution volume is unlimited.
- **Starter and Pro (Cloud).** €20 and €50 a month (billed annually) for 2.5k and 10k executions, with 5 and 20–50 concurrent executions and a 5 or 40 minute maximum run.
- **Business.** €667 a month, self-hosted only, for companies under 100 employees. Its licence key "must ping our license server daily".
- **Enterprise.** Adds log streaming, 365-day workflow history and multi-main.
- **The pricing page contradicts itself** on whether SSO and Git source control belong to Business or only to Enterprise; the plan card and the feature table differ.

### 3.3 Code paths that explain behaviour

These paths come from reading the `master` branch of [n8n-io/n8n](https://github.com/n8n-io/n8n). The monorepo has `packages/cli`, `core`, `workflow`, `nodes-base`, `frontend` and `@n8n/*`.

- **Execution engine.** `packages/core/src/execution-engine/workflow-execute.ts` is about 3.4k lines.
  - A run seeds a `nodeExecutionStack` with the start node and writes results into `resultData.runData`.
  - A node with several inputs is parked in `waitingExecution`/`waitingExecutionSource` until every input has data.
  - **[inference]** This is why a Merge node behind a branch that produced nothing can stall or skip. The engine waits on inputs, not on a graph-level "done" signal.
- **Partial execution.** `runPartialWorkflow2(...)` in the same file uses helpers from `partial-execution-utils/`. It walks a fixed sequence:
  1. Find the trigger, or the nearest parent that has run data.
  2. Filter out disabled nodes and find the subgraph.
  3. Clean stale run data and find the start nodes.
  4. Handle cycles.
  5. Rebuild the execution stack.

  This sequence is what powers "execute up to this node" during development. It reuses pinned and previous data for nodes that are not dirty.
- **Expressions.** `packages/workflow/src/expression.ts` selects an engine with `N8N_EXPRESSION_ENGINE`: `legacy`, `vm` (isolated-vm) or `quickjs`, through `@n8n/expression-runtime`.
  - A global denylist blocks `require`, `eval`, `Function`, `Proxy`, `Reflect` and `WebAssembly`.
  - "Safe" object wrappers block `defineProperty` and `setPrototypeOf`.
  - **[inference]** The 2026 advisory record shows how hard this boundary is to hold. Expression or sandbox escapes were published on 26 Nov 2026 ("Expression Sandbox Escape Allows Code Execution in the Main Process", High) and in several earlier batches (§3.9).

### 3.4 Trace: webhook → enrichment → approval → write

**Step 1: webhook** ([Webhook node](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.webhook/))

- The node shows a **Test URL** and a **Production URL**.
  - The test URL (`/webhook-test/...`) exists only while you click **Listen for test event** or **Execute workflow** on an unpublished workflow. Its data appears live in the editor.
  - The production URL (`/webhook/...`) is registered **when you publish**. Its runs do not appear in the editor. You find them in the workflow's **Executions** tab.
- **Respond** has four options:
  - **Immediately** returns "Workflow got started".
  - **When Last Node Finishes**.
  - **Using 'Respond to Webhook' Node**.
  - **Streaming response** (node v2.1+).
- **Authentication** options are Basic, Header, JWT, n8n User Auth (OAuth2) or None.
- Other node options include **IP(s) Allowlist**, which returns 403 to other IPs, and **Only Run If**, an expression gate that returns 200 without creating an execution.
- The payload cap is **16 MB**, adjustable with `N8N_PAYLOAD_SIZE_MAX`.
- In queue mode, main or a webhook processor accepts the request and enqueues the job; a worker runs it.
- **[inference]** With *When Last Node Finishes*, the caller's HTTP connection stays open across the whole enrichment chain. A slow enrichment API therefore becomes the caller's timeout.

**Step 2: enrichment.** HTTP Request and AI nodes do the work. Every node has a **Settings** tab ([nodes](https://docs.n8n.io/workflows/components/nodes/)):

- **Always Output Data** emits an empty item when the node returns nothing. The docs warn that on IF nodes this "could cause an infinite loop".
- **Execute Once** runs the node with the first item only.
- **Retry On Fail** reruns the node when it fails.
- **On Error** has three options:
  - **Stop Workflow**.
  - **Continue**, using the last valid data.
  - **Continue (using error output)**, which adds a second output carrying error details. This is how a failed enrichment can be routed to a fallback instead of killing the run.

**Mapping** ([reference data](https://docs.n8n.io/data/data-mapping/), [item linking](https://docs.n8n.io/data/data-mapping/data-item-linking/)):

- Dragging a field from the **Input** panel writes an expression such as `{{ $json.email }}`, or `{{ $('Webhook').item.json.body.email }}` for a non-adjacent node.
- That lookup depends on **paired items**: each output item records which input item produced it. When the lineage breaks, the editor shows one of three errors:
  - `Info for expression missing from previous node`. A Code node did not return pairing information.
  - `Multiple matching items for expression`. An Aggregate, Summarize or Merge combined items. The fix is `.first()`, `.last()` or `.all()[i]`.
  - `'<node>' is on another branch`.
- n8n 3.0 removes `$getPairedItem` ([v3 changes](https://docs.n8n.io/changelog/v30-breaking-changes)).
- **[inference]** Item linking is the main conceptual cost of n8n mapping. It is invisible until an aggregation or a Code node breaks it, and then the error appears in a node far downstream of the cause.

**Step 3: approval**

The Slack node operation is **Message > Send and Wait for Response** ([Slack](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.slack/)):

- **Response Type** can be **Approval**, **Free Text** or **Custom Form**.
- With *Approval*, **Advanced Interactivity** offers:
  - **Capture Who Responded**.
  - **Restrict Who Can Approve**.
  - **Unauthorized Reply**.
  - **After Decision**, which defaults to *Show Outcome and Remove Buttons*.
- Setup needs a publicly reachable HTTPS instance. Slack Interactivity must point at `https://<instance>/webhook-waiting-slack`, and the signing secret goes in the credential's **Signature Secret** field.
- The node outputs `{"data":{"approved":true,"respondedAt":…,"responder":{…}}}`. Link-button mode returns only `approved` and `respondedAt`.

The Gmail node equivalent is **Send and Wait for Approval** ([Gmail](https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-base.gmail/message-operations/)). Its **Type of Approval** is *Approve Only* (the default) or *Approve and Disapprove*, and the button labels and styles are editable.

AI-agent tool calls can instead be gated with **Human review** in the Tools panel. Reviewers can approve or deny across nine channels, including Chat, Slack, Teams, Telegram, Gmail, Outlook and WhatsApp ([HITL for tools](https://docs.n8n.io/advanced-ai/human-in-the-loop-tools/)).

**Where the paused run lives** ([Wait node](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.wait/)):

- A wait under 65 seconds stays in memory. Above that, "it offloads the execution data to the database". The execution sits in status `waiting`, which pruning skips.
- Resumption arrives through `/webhook-waiting/*`, or `$execution.resumeUrl` for the Wait node's *On Webhook Call* mode.
- **Limit Wait Time** sets an auto-resume deadline. No maximum wait is documented **[unknown]**.

**Step 4: write.** The CRM and Sheets nodes run in sequence. Suppose the CRM write succeeds and the Sheets append fails:

- If an **Error workflow** is set (**Settings > Error workflow**, starting with an **Error Trigger**), it receives `execution.id`, `url`, `lastNodeExecuted` and `error` ([error handling](https://docs.n8n.io/flow-logic/error-handling/)).
- Recovery happens from **Executions**, using **Retry execution** with one of two modes ([all executions](https://docs.n8n.io/workflows/executions/all-executions/)):
  - **Retry with currently saved workflow**.
  - **Retry with original workflow**.
- In either mode, "completed nodes keep their results" and **the failed node reprocesses all of its items**. Retrying an *Execute Sub-workflow* node reruns the entire sub-workflow.
- **[inference]** If the failing node had already written 7 of 10 items before item 8 failed, a retry sends all 10 again. Idempotency (an upsert key, or a dedupe lookup) is the builder's job. n8n has no idempotency-key primitive in these docs **[unknown whether one exists elsewhere]**.

### 3.5 Debugging

- **Debug in editor** (failed runs) and **Copy to editor** (successful runs) load a past execution's data into the canvas and pin it on the first node ([debug](https://docs.n8n.io/workflows/executions/debug/)). They are available on all Cloud plans, and self-hosted on Registered Community, Business and Enterprise.
- **Pin data** freezes a node's output for development, with limits ([pinning](https://docs.n8n.io/data/data-pinning/)):
  - Single-main-output nodes only.
  - Binary output cannot be pinned.
  - Never applied in production.
- The **Executions** list filters by status (*Failed*, *Running*, *Success*, *Waiting*) and by *Saved custom data* (set from a Code node; Cloud Pro and Enterprise only).
- **Gap [doc + anecdote].** Production runs never stream into the editor, and progress saving is off by default. A run hung on a blocked socket therefore shows "running" with empty `runData`.
  - In [#36886](https://github.com/n8n-io/n8n/issues/36886) (opened 23 Aug 2026, closed 16 Sep), a user spent three weeks on an 89-node webhook workflow that hung forever. They reproduced it across SQLite/Postgres, internal/external runners and queue mode.
  - The cause was "not an n8n bug": a Redis *credential* with a stale password after a server migration. `ioredis` retried auth silently, so the node never errored.
  - The maintainer's replies asked for the workflow and env vars, suggested removing the hosting layer (Coolify), and asked the reporter to stop posting AI-generated replies.

### 3.6 Versions and environments

- **Save vs publish** ([publish](https://docs.n8n.io/workflows/publish)):
  - Edits autosave within about 1–5 s, and each change creates a new version.
  - "Production executions always point to the currently published version."
  - **Publish** (Shift+P) applies only the triggers that changed. Unchanged triggers keep running.
  - Status can be **Published, partial** (some triggers failed to register) or **Failed to publish**.
  - Only one editor at a time; others see read-only mode.
- **Workflow history** ([history](https://docs.n8n.io/workflows/history/)):
  - All users get 24 hours of versions. Cloud Pro gets 5 days. The pricing table lists Enterprise at 365+ days.
  - **Named versions** are never pruned. They are available on Cloud Pro and Enterprise, and self-hosted Business and Enterprise.
  - Per-version actions are *Restore version*, *Clone to new workflow*, *Open version in new tab*, *Download* and *Name version*.
  - Settings changes do not create versions.
  - Versions live in the instance database, not in Git.
- **Source control / Environments (Classic)** ([docs](https://docs.n8n.io/source-control-environments/)) is on Cloud Enterprise and self-hosted Business/Enterprise.
  - **What gets pushed.** A push sends the **saved**, not the published, version. It includes:
    - The workflow with its tags and the owner's email.
    - **Credential stubs**: ID, name and type. Values are not pushed unless they are expressions.
    - **Variable stubs**, never values.
    - Data-table **schemas**, not rows.
  - **Conflicts.** n8n "can't detect conflicts on workflows".
  - **Pull permissions.** Project admins can push but cannot pull.
  - A newer *Environments* model is in **preview** from 2.47.0 for Enterprise.
- **[inference]** "What runs in production" has three different answers in n8n: the published version (live traffic), the saved version (what Git receives), and the version a retry chooses. Builders who do not track this distinction can retry an old failure against new logic, or push unpublished drafts to a production branch.

### 3.7 Self-healing (preview)

- Announced 1 Dec 2026 as a **preview** ([blog](https://blog.n8n.io/introducing-self-healing-workflows/)). The blog says from 2.50.5; the docs say Cloud rollout from 2.49.5 ([docs](https://docs.n8n.io/build/manage-workflows/self-healing-workflows)).
- **Trigger and output.** A *new production failure* of a published workflow triggers an n8n Assistant investigation. The result lands in an **Inbox** as *Fix ready*, *Needs attention* or *Could not fix*. A *Fix ready* item offers **Apply and publish** or **Discard and close**.
- **Constraints:**
  - It skips workflows that have unpublished saved changes.
  - One investigation per workflow at a time.
  - A 24-hour back-off after *Could not fix*.
  - It cannot create credentials.
  - It spends AI credits (Cloud) or your own model tokens (self-host) even when no fix results.
- **Availability.** Cloud Starter/Pro, and self-host Community, Registered Community and Business. **Not Enterprise.** Self-host needs `N8N_INSTANCE_AI_WORKFLOW_SUGGESTIONS_ENABLED=true`.
- The docs themselves say: "Avoid relying on self-healing for production recovery."
- **[anecdote, X lead, unverified author]** A no-code promoter on X (9 Dec 2026) said to review the diff before applying, keep Slack error alerts, avoid auto-edits on money or customer-email flows, and pin Docker tags because untagged pulls now get v3 ([post](https://x.com/bromo_bromius/status/2130801414678905257)).

### 3.8 What 2026 practitioners report

- **Waits stuck after upgrade [anecdote, community].** "Since 2.16 nodes are stuck in waiting" (opened 17 Apr 2026, 18 replies) reports executions, even debug ones, stuck on "Waiting nodes". One user logged a 9 h 25 m stall on a 5-second wait. Users reported it fixed on 2.18.0 (21 and 24 Apr), while one still saw it on 2.17.5. No staff reply was identified ([thread](https://community.n8n.io/t/since-2-16-nodes-are-stuck-in-waiting/288762)).
- **Slower queue mode after v2 [anecdote, community].** On 4 Apr 2026, on 2.13.2 with Postgres and Kubernetes, simple 5–10 node workflows went from seconds to 2–10 minutes, with "This execution failed to be processed too many times and will no longer retry." There was no resolution ([thread](https://community.n8n.io/t/simple-workflows-running-for-8-minutes-to-half-an-hour-queue-mode-after-updating-to-v2/284439)).
- **Moving to scripts and agents [anecdote, X].** One developer said they stopped using n8n in favour of AI-written scripts, or letting a model run the flow, and asked what they were missing (25 Nov 2026, [post](https://x.com/haltakov/status/2125650907647861004)). Another planned to move a Raspberry Pi n8n pipeline to Windmill without citing a failure (27 Oct 2026, [post](https://x.com/anitdotguru/status/2114920771554328709)). Both have low engagement.

### 3.9 Security record in 2026 (self-host exposure)

| Date | Item | Notes |
|---|---|---|
| 7 Jan 2026 | **CVE-2026-21858 "Ni8mare"**, CVSS 10.0 | Unauthenticated content-type confusion in Form/Webhook handling. Versions 1.65.0 to before 1.121.0 were affected; the fix is 1.121.0. A public PoC chains it with CVE-2025-68613 (expression injection). The disclosure batch also included CVE-2026-21877 (9.9) and CVE-2025-68668 "N8scape" (Pyodide sandbox bypass) ([Rapid7, 8 Jan 2026](https://www.rapid7.com/blog/post/etr-ni8mare-n8scape-flaws-multiple-critical-vulnerabilities-affecting-n8n/)) |
| Spring–summer 2026 | Prototype-pollution-to-RCE chains | Five advisories in the XML node, XML webhook body parser, GSuiteAdmin and HTTP Request pagination, plus a bypass of the XML fix: CVE-2026-33696, -42231, -42232, -44789, -44791 ([GHSA-hqr4-h3xv-9m3r](https://github.com/n8n-io/n8n/security/advisories/GHSA-hqr4-h3xv-9m3r), [GHSA-mxrg-77hm-89hv](https://github.com/advisories/GHSA-mxrg-77hm-89hv)) |
| 26 Nov 2026 | Expression sandbox escape to main-process code execution (High) | GHSA-w6f8-8qh4-h3j4 ([advisories](https://github.com/n8n-io/n8n/security/advisories)) |
| 10 Dec 2026 | Eight advisories (2 High) | Stored XSS through credential-field expressions; prototype pollution through item data paths letting members run code on the host; OAuth-callback padding oracle; and others. Fixed in **1.123.106 / 2.50.9 / 3.5.6 (stable) / 3.6.1 (beta)**. "Cloud … patched automatically" ([bulletin](https://community.n8n.io/t/security-update-10-december-2026/335101)) |

**[inference]** The bulletin is labelled bi-weekly, and fixes ship on three lines. A self-hoster who wants to stay patched has to track three version streams and redeploy roughly every two weeks. Many 2026 chains need only an *authenticated member*, not an admin. That makes "who can edit workflows" a host-security decision on self-hosted n8n.

---

## 4. Make

### 4.1 Status

- Make is SaaS only. Plans run Free ($0, 1,000 credits), Core $9, Pro $16, Teams $29 and Enterprise ([pricing](https://www.make.com/en/pricing)).
- A credit is "each module action". Error-handler modules and the Router cost nothing. The Make Code app costs 2 credits per second.
- The minimum schedule is 15 min on Free and 1 min on paid plans.
- Maximum run time is 5 min on Free and 40 min on paid plans.
- Execution logs are kept 7 days on Free, 30 days on Core/Pro/Teams and 60 days on Enterprise.
- 2026 changes ([timeline](https://help.make.com/2026)):
  - **Make AI Agents** app on 11 Feb, still "Beta" on the pricing page.
  - **Scenario recovery** on 18 Mar.
  - Module output search, raw data view and undo/redo on 25 May.
  - **Make Grid** connecting n8n, Claude Managed Agents and Relevance AI on 8 Jul.
  - Removal of **Cycles per run** on 1 Oct.
  - Version descriptions on all plans on 7 Oct.
  - A new module run panel on 12 Nov.

### 4.2 Trace

**Step 1: webhook** ([webhooks](https://help.make.com/webhooks.md))

- The module is **Webhooks > Custom webhook**, marked INSTANT.
- **Responses.** Without a *Webhook response* module, the caller gets **200 "Accepted"** once the item is queued. If the queue is full, it gets **400 "Queue is full"**. Over the rate limit, it gets **429**.
- **Rate limit.** "up to 300 incoming webhook requests per 10 second interval".
- **Queue size.** "For every 10,000 credits licensed per month … up to 667 items in each webhook's queue", with a maximum of 10,000. Data over the limit is rejected.
- **Out of credits.** Webhooks queue up to that limit and are processed when credits return ([pricing FAQ](https://www.make.com/en/pricing)).
- **Ordering.** Instant scenarios run **in parallel** by default. **Process data in order** serialises them.
- **Unlinked webhooks.** A webhook not attached to any scenario for 5 days is deactivated and returns **410 Gone**.
- **Logs.** Webhook logs are kept 3 days (30 on Enterprise).
- **Placement caveat.** A *Webhook response* module placed mid-scenario means later errors "won't deactivate the scenario".
- **[inference]** By default, the caller learns only that Make *queued* the lead, never whether it was processed. Anything the caller needs, such as a CRM ID, requires a *Webhook response* placed after the write, and the caller's connection must stay open for it.

**Step 2: enrichment**

- Each module runs **once per bundle**, and each run is a credit. A trigger check is one operation however many bundles it returns. Make's worked example turns 10 trigger bundles into 31 operations ([operations](https://help.make.com/operations)).
- Iterators turn arrays into bundles, and aggregators fold them back.
- **[inference]** Enrichment cost therefore scales with list length in Make. In n8n the run counts once.
- Mapping drags items from earlier modules' output bubbles into fields. Optional **data structures** define the expected webhook shape.

**Step 3: approval**

- No approval or human-in-the-loop module was found in the help centre or in the 2026 release timeline **[unknown]**.
- **[inference, common pattern]** Builders split the flow:
  - Scenario A posts a Slack message with a link to a second webhook, and keeps the pending lead in a **Data store**.
  - Scenario B receives the click and performs the write.
- That split breaks one business transaction into two scenario runs with separate histories, separate incomplete-execution queues and separate deactivation rules.

**Step 4: write and partial failure** ([error handling](https://help.make.com/Overview-of-error-handling.md), [handlers](https://help.make.com/error-handlers.md))

Handlers attach to a module's error route:

| Handler | Scenario stopped? | Final status |
|---|---|---|
| Skip/Ignore | No | Success |
| Retry/Break | No | Warning |
| Resume (substitute output) | No | Success |
| Commit | Yes | Warning |
| Rollback | Yes | Error |

- **Rollback** is the default when no handler is set and incomplete executions are off. It only reverts **ACID modules** that support transactions. Modules that "make changes immediately" cannot be rolled back ([directives](https://www.help.make.com/en/help/errors/directives-for-error-handling)).
- **Incomplete executions** are **off by default**. Turn on **Store incomplete executions** in Scenario settings, and Make stores the failed bundle with the remaining flow ([incomplete executions](https://help.make.com/incomplete-executions.md)).
  - With it on, "all scenario errors turn into warnings".
  - Make does not store an incomplete execution when the error is on the first module.
  - Storage size scales with the plan (10 MB per 10k credits, up to 2 GB, per the [pricing FAQ](https://www.make.com/en/pricing)).
- **Automatic retry** applies to `RateLimitError`, `ConnectionError` and `ModuleTimeoutError`. It backs off at 1 m, 10 m, 10 m, 30 m, 30 m, 30 m, 3 h and 3 h, for 8 attempts, with at most 3 in parallel per scenario ([auto retry](https://help.make.com/automatic-retry-of-incomplete-executions.md)).
  - The **Retry** handler defaults to 3 attempts, 15 minutes apart.
  - `RuntimeError` and `DataError` usually need manual resolution.
- **Two recovery modes** ([manage](https://help.make.com/manage-incomplete-executions.md)), which behave differently:
  - **Retry selected** replays with the **original module configuration**, which suits transient errors. The scenario must be active.
  - **Resolve** opens the failed run in the editor. You fix the module, **Save**, then **Run once**.
  - Resolved items auto-delete after 30 days. Deleted items "cannot be put back".
- **Deactivation.** **Errors before deactivation** defaults to 3, but **instant-trigger (webhook) scenarios deactivate on the first error**. `OperationsLimitExceededError` (out of credits) and `AccountValidationError` disable scheduling immediately ([settings](https://help.make.com/scenario-settings.md)).
- **When storage is full.** Make's two help pages disagree. One says Make disables the scenario unless *Enable data loss* is on. The settings page says *Discard data if storage is full* drops the data and keeps running **[doc conflict]**.
- **Confidential data.** **Keep data confidential** stops Make retaining payloads, and the docs warn that error-solving then becomes "very limited".

### 4.3 Versions

- **Save a version** (Ctrl/Cmd+Shift+S) takes an optional description. Versions are kept **60 days**, except the latest, which is kept until a newer one is saved ([version control](https://help.make.com/scenario-version-control.md)).
- **Restore version** loads the old version but "doesn't save the restored version automatically". You must click **Save**.
- **Recover unsaved changes?** restores an auto-saved blueprint, but the docs stress it "is not an autosave feature".
- No dev/prod environment, Git sync or draft-versus-live split was found **[unknown]**. Edits to an active scenario are live once saved **[inference]**.

### 4.4 What 2026 practitioners report

- **Queue stuck with no cause found [anecdote].** On 2 Apr 2026, a months-old webhook scenario stopped with "There are 1 records being run from the queue", while all history showed *Success*. A peer suggested force-stop and clearing the queue, which did not help. Re-authorising credentials (none had expired) appeared to fix it on 7 Apr. No root cause was given ([thread](https://community.make.com/t/webhook-triggers-waiting-in-the-queue/106870)).
- **Zone incident [anecdote, with a Make reply].** On 31 Mar 2026, a us2 zone incident delayed scheduled runs by about 10 minutes and left webhook queries "stuck and not being processed". A fix was deployed by 1 Apr. In the same thread, a scenario was auto-deactivated with "Connection provider 'openai-gpt-3' not found", which was not explained ([thread](https://community.make.com/t/scenario-stopped-working-and-ui-slowed/106752)).
- **Silent stops [anecdote, design gap].** A thread from 26 Sep 2026 (7+ replies, no Make response) describes scenarios that stay *active* but stop receiving data, after an upstream connection expired or a sender stopped calling. "Make only alerts on runs that start." Suggested workarounds were a heartbeat Data store with `last_received_at`, a separate watchdog scenario, and synthetic canary events ([thread](https://community.make.com/t/automation-workflows/115991)).
- **[inference]** The same gap exists in n8n and Activepieces. An error workflow or failure alert fires only for runs that exist.

---

## 5. Zapier

### 5.1 Status

- **Classic Zaps** are the GA product.
- **Next Gen Zaps** were unveiled at ZapConnect on 23 Sep 2026 ([community](https://community.zapier.com/product-updates/the-next-generation-of-zaps-is-here-53832)):
  - Features: no 500-item loop cap, branches that rejoin, nested loops, error handling "that keeps going", mid-run pauses, and "self-healing workflows where a monitoring agent … can apply or suggest a fix".
  - They are built and viewed in the **Workflow Manager**, or authored as TypeScript code with `defineDurable` ([docs](https://docs.zapier.com/zaps/use-the-workflow-manager-to-build-and-view-your-zaps.md)).
  - **Availability conflict.** The community post says paid plans and "request early access". The docs say "Available on all Zapier plans".
  - A press release headline of 1 Dec 2026 says "Zapier opens public beta of Zaps built and maintained by AI agents" ([PR Newswire via Morningstar](https://www.morningstar.com/news/pr-newswire/20261201ny08419/zapier-opens-public-beta-of-zaps-built-and-maintained-by-ai-agents)). Its body could not be retrieved.
- **Classic pricing** ([pricing](https://zapier.com/pricing)):
  - Free covers 100 tasks. Professional starts at 750 tasks for $19.99 annually ($29.99 monthly). Team starts at 2,000 tasks for $69 annually.
  - Polling runs every 15 min on Free, 2 min on Professional and 1 min on Team/Enterprise.
  - Overage costs 1.25× (annual) or 2.5× (monthly) the base rate, and usage pauses at 3× the subscription.
  - Zapier MCP calls are free until 5 Jan 2027, then 1 task each.

### 5.2 Trace (Classic Zap)

**Step 1: webhook** ([getting started](https://help.zapier.com/hc/en-us/articles/8496083355661-How-to-get-started-with-Webhooks-by-Zapier), [how webhooks work](https://help.zapier.com/hc/en-us/articles/51051555581581), [rate limits](https://help.zapier.com/hc/en-us/articles/29972220283789-Webhooks-by-Zapier-rate-limits))

- **Webhooks by Zapier** is a **premium app** (Professional and up). The trigger events are **Catch Hook**, **Catch Raw Hook** (2 MB, unparsed, with headers) or **Retrieve Poll**. Requests can be up to 10 MB.
- **Response.** The URL replies with a JSON/XML success body (`attempt`, `id`, `request_id`), or an empty body with `/silent`. **The response cannot otherwise be customised.**
- **Zap off.** When the Zap is off, the URL returns 404, with "a system update delay of up to several hours".
- **Arrays.** A top-level array fans out into **one Zap run per object**.
- **Rate limits.** 20,000 requests per 5 minutes per user, then 429. Under load, Zapier may return 200 and delay processing by minutes.
- **Flood protection.** 100+ events arriving at once are held until confirmed by email ([pricing](https://zapier.com/pricing)).
- **[inference]** Zapier's webhook is fire-and-forget. A form that needs a CRM ID back cannot get it from a Classic Zap.

**Step 2: enrichment**

- Action steps call the provider.
- **Formatter by Zapier** transforms data without counting as a task ([Formatter](https://help.zapier.com/hc/en-us/articles/8496212590093)).
- **Code by Zapier** gets 1 s of runtime on Free, 30 s on Professional/Team and 2 min on Enterprise. Extended runtime is billed in 30-second blocks ([pricing](https://zapier.com/pricing)).
- Mapping inserts fields from earlier steps' test data. **Line items** are "arrays of objects", and per-item processing needs a **Looping by Zapier** step ([field types](https://help.zapier.com/hc/en-us/articles/8496259603341)).
- **Testing touches live data.** **Test step** creates real records ("Test actions are live"). **Publish** stays disabled until the trigger, Filter and Paths steps are tested ([testing](https://help.zapier.com/hc/en-us/articles/18811411817741)).

**Step 3: approval.** **Human in the Loop by Zapier** offers **Request Approval** and **Collect Data**, on paid plans only ([Request Approval](https://help.zapier.com/hc/en-us/articles/38731463206029), [Collect Data](https://help.zapier.com/hc/en-us/articles/38731264910733), [overview](https://help.zapier.com/hc/en-us/articles/38733184458765)):

- **Reviewers** are "Specific members of my account" or "Anyone". On Pro, requests go only to yourself. **Send to** is Email, Slack or *Trigger a Zap*.
- **Let Reviewer edit content?** lets the approver change the payload before it continues.
- **On timeout** is *Skip and continue* or *End run*. The timeout unit can be minutes to weeks, and no maximum is stated.
- **Action if reviewer declines** is *Continue run* or *Stop run*.
- The output includes `Decision`, the edited content and a *Reviewer Note*. While waiting, the run shows **Needs review**.

**Step 4: write and partial failure**

- **Custom error handling** is on Professional and up ([doc](https://help.zapier.com/hc/en-us/articles/22495436062605-Set-up-custom-error-handling)):
  - Use the step's **⋯ > Add error handler** to split it into *Success* and *Error* paths, with the `Error Message` field mappable.
  - Handled runs show "Stopped/Handled" and send **no error email**.
  - Publishing a Zap with handlers **turns off autoreplay** for that Zap.
- **Autoreplay** (not on Free) retries an errored step up to **5 times**, at +5 m, +30 m, +1 h, +3 h and +6 h, so the final attempt comes about 10 h 35 m after the failure ([what is replay](https://help.zapier.com/hc/en-us/articles/19220226086797)).
  - Error emails wait until the last attempt fails.
  - Replays must happen within 60 days.
  - Filter and Paths steps never replay.
- **Manual replay** choices are **Errored steps** or **Entire Zap** ([replay](https://help.zapier.com/hc/en-us/articles/8496241726989)). Replaying the entire Zap re-counts its successful steps as tasks, and re-executes their side effects **[inference]**.
- **Run statuses** are *Delayed*, *Errored*, *Filtered*, *Handled error*, *On hold*, *Needs review*, *Running*, *Safely halted*, *Scheduled* and *Successful* ([statuses](https://help.zapier.com/hc/en-us/articles/20505304170637-Review-run-statuses-in-Classic-Zaps)).
- **Auto-off.** A Zap turns off when **95% of runs error over 7 days**, with a 24 h grace on Team and 72 h on Enterprise ([limits](https://help.zapier.com/hc/en-us/articles/8496181445261-Classic-Zap-limits)).

### 5.3 Versions

- **One draft at a time.** Publishing creates a new version. **Edit from this version** starts a draft from an old one ([drafts and versions](https://help.zapier.com/hc/en-us/articles/9693520498445-Create-Classic-Zap-drafts-and-versions)).
- **Retention** is none on Free, 1 month on Professional, 6 months on Team and 1 year on Enterprise. Comparing outlines is Enterprise only.
- Changes that "significantly" alter steps, such as reordering or swapping apps, stop older runs from replaying.

### 5.4 Next Gen Zaps: what changes in the trace

From the [agentic management](https://docs.zapier.com/zaps/agentic-management-in-zaps.md) and [Workflow Manager](https://docs.zapier.com/zaps/use-the-workflow-manager-to-build-and-view-your-zaps.md) docs:

- **Retries.** "By default, Zapier tries each step up to five times". After that, the run fails and the agent reviews the error.
- **Error blocks.** These are explicit blocks with *Try these steps*, *If a step fails* and *Always run* sections.
- **Held runs.** When an app connection expires, "Zapier holds the run instead of failing it". The user reconnects and clicks **Release**. If the *trigger's* connection expires, the whole workflow turns off.
- **Pauses.** **Delay** and **Callback** steps pause a run until another app responds.
- **Healing modes** are *Off*, *Suggest fixes* or *Automatically fix*. New workflows start on **Automatically fix**.
  - High-risk fixes always need approval: a changed target, a new or reconnected connection, or a change of purpose.
  - Fixes are drafted and tested "with real data and your app connections", then published as a new version.
  - "A test run … is not a sandbox."
- **Migration.** **Import a Classic Zap** gives webhook-triggered Zaps a **new URL**. Code by Zapier steps become placeholders, and a Zap that keeps one "stops with an error at that step". Zapier warns to cut over before publishing "so the original and the copy do not both run" ([import](https://docs.zapier.com/zaps/import-a-classic-zap.md)).
- **Critique [third-party review, 15 Nov 2026].** One review lists gaps it marks as "not supported or not confirmed": audit log, log streams, per-asset change history and publish approval requests. It also says the version history is the rollback path, but "someone has to know to look at it" ([TWIMCO](https://twimco.com/journal/zapier-next-gen-zaps-review/)).

### 5.5 What 2026 practitioners report

- See [automation exits](../fieldwork/automation-exits.md) for what happened when operators inventoried idle Zaps and replaced a small number of high-volume workflows.
- **Thin public discussion of the beta.** The Next Gen launch thread had **0 replies** on 13 Dec 2026 ([community](https://community.zapier.com/product-updates/the-next-generation-of-zaps-is-here-53832)), so that thread supplies no independent beta feedback.

---

## 6. Activepieces

### 6.1 Status and licence

- **Licence.** The Community Edition is MIT. Enterprise features in `packages/ee` are under a commercial licence ([LICENSE](https://github.com/activepieces/activepieces/blob/main/LICENSE)).
- **Integration count.** Claims vary by page: "200+ Pieces"/"280+" MCP in the README, "760+ apps" on the docs home, "770+ integrations" on pricing ([repo](https://github.com/activepieces/activepieces), [pricing](https://www.activepieces.com/pricing)).
- **Paid tiers** ([pricing](https://www.activepieces.com/pricing)):
  - **Team** ($200 a month) adds SSO.
  - **Ultimate** adds **Releases and Git Sync**, audit logs and secret managers.
  - The pricing FAQ says Community is "the automation core on its own".
- **Recent releases.**
  - **0.94.0** added *Process in Batches*, faster **Deno** code steps, graceful worker stop (with `stop_grace_period: 705s` in compose) and LiteLLM.
  - **0.93.0** fixed "a failing Return Response from crashing the API process".
  - A 0.92.3 hotfix fixed a crash from an illegal header name in Return Response ([releases](https://github.com/activepieces/activepieces/releases)).

### 6.2 Self-host architecture

Main components ([architecture](https://www.activepieces.com/docs/install/architecture/overview), [env vars](https://www.activepieces.com/docs/install/reference/environment-variables), [production setup](https://www.activepieces.com/docs/install/configure-operate/production-setup)):

- **Packages.** `packages/server/{api,worker,engine,sandbox,common}`, `web`, `ee`, `pieces` and `shared`.
- **Container roles.** `AP_CONTAINER_TYPE` = `APP`, `WORKER` or `WORKER_AND_APP` (the default).
- **Workers hold no database or Redis credentials.** They need only `AP_FRONTEND_URL` and `AP_WORKER_TOKEN`. **[inference]** This puts the blast radius of code execution in a different place than n8n, whose workers hold the DB connection and encryption key.
- **Storage and queue.** Postgres is the main store, with `PGLITE` as an embedded option. Redis runs the queue on **BullMQ**.
- **Sandboxing** (`AP_EXECUTION_MODE`) ([sandboxing](https://www.activepieces.com/docs/install/architecture/sandboxing)):
  - `UNSANDBOXED` is the **default**.
  - `SANDBOX_CODE_ONLY` uses V8 `isolated-vm` with 128 MB per isolate. It is the recommended production setting, with `AP_WORKER_CONCURRENCY=1` and `AP_REUSE_SANDBOX=true`.
  - `SANDBOX_PROCESS` uses the `isolate` binary and needs `CAP_SYS_ADMIN`.
  - `SANDBOX_CODE_AND_PROCESS` combines both.
- **Timeouts and retention:**
  - `AP_FLOW_TIMEOUT_SECONDS=600`.
  - `AP_WEBHOOK_TIMEOUT_SECONDS=30` ("note Cloudflare caps it at 30 seconds").
  - `AP_TRIGGER_DEFAULT_POLL_INTERVAL=5` (minutes).
  - `AP_EXECUTION_DATA_RETENTION_DAYS=30`.
  - `AP_PAUSED_FLOW_TIMEOUT_DAYS=30`, which must be at least a day shorter than retention.

### 6.3 Trace

**Step 1: webhook**

- Only published flows receive events. A disabled flow's webhook returns **404** and starts no run ([publishing](https://www.activepieces.com/docs/flows/publishing-flows.md)).
- **Synchronous responses.** A flow can answer synchronously through a **Return Response** action ([releases](https://github.com/activepieces/activepieces/releases)), or through `ctx.run.stop({response})` in piece code ([flow control](https://www.activepieces.com/docs/build-pieces/piece-reference/flow-control.md)).
- **Sync latency** is about 0.2 s warm and 2 s cold, with a 30 s timeout. The docs advise an async webhook plus callback for slow third parties ([latency](https://www.activepieces.com/docs/install/architecture/latency.md)).
- **Third-party webhook triggers** cannot be tested with *Test Flow*. You must publish and fire a real event ([webhook trigger](https://www.activepieces.com/docs/build-pieces/piece-reference/triggers/webhook-trigger.md)).

**Step 2: enrichment.** HTTP and AI pieces do the calls, and code steps run under the sandbox mode above. On a default install, a code step runs with the worker's privileges **[doc + inference]**.

**Step 3: approval.** **Waitpoints** handle the pause ([waitpoints](https://www.activepieces.com/docs/install/architecture/waitpoints.md), [flow control](https://www.activepieces.com/docs/build-pieces/piece-reference/flow-control.md)):

- **Types.** `ctx.run.createWaitpoint({type})` returns a `resumeUrl`. The types are `WEBHOOK`, `DELAY` and `BARRIER`.
- **Approval links.** Links hit `/v1/flow-runs/:id/waitpoints/:waitpointId/confirm`. A `GET` or `HEAD` **only shows Approve/Disapprove buttons and never resumes the run**; the buttons submit `?action=approve|disapprove`. **[inference]** This keeps email link scanners from approving by prefetch.
- **Sync resume.** A sync resume route (`…/sync`) returns whatever the resumed flow produces.
- **Expiry.** A paused `WEBHOOK` run fails after `AP_PAUSED_FLOW_TIMEOUT_DAYS` (30 by default). An over-long `DELAY` throws `PausedFlowTimeoutError`.
- **Gap.** The end-user *Approval* piece names, such as "Wait for Approval" and "Create Approval Links", were not found in current docs **[unknown]**.

**Step 4: write and partial failure** ([debugging runs](https://www.activepieces.com/docs/flows/debugging-runs))

- From **Runs**, the retry icon offers two options:
  - **From failed step** continues on **the version the run started on**.
  - **On latest version** starts a new run on the current published version with the same trigger data.
- Bulk **Retry** exists in the Runs table.
- Runs older than retention cannot be retried.
- **Retry-loop bug [issue].** In [#14621](https://github.com/activepieces/activepieces/issues/14621) (closed 9 Aug 2026), "Call Flow with Wait for Response + Retry on Failure re-invokes the subflow forever, parent run never fails".

### 6.4 Versions and promotion

- **Published versions are locked.** Editing creates a **draft**. To roll back, open **Versions**, choose **Use as Draft**, then **Overwrite**, which cannot be undone. A yellow dot marks the draft and a green dot the published version ([version history](https://www.activepieces.com/docs/flows/versioning.md)).
- **Publishing.** **Publish** turns the flow on by default (`AP_ENABLE_FLOW_ON_PUBLISH=true`) and keeps the webhook URL. A bad trigger config shows **Publish failed** and leaves the flow off ([publishing](https://www.activepieces.com/docs/flows/publishing-flows.md)).
- **Sensitive projects** (Environments plan) replace Publish with **Request approval** for non-admins. Admins and API keys bypass it. Pending items show in a **Pending approvals** tab, and every step is audit-logged ([flow approvals](https://www.activepieces.com/docs/flows/flow-approvals.md)).
- **Project Releases** come from **Git**, from another **Project**, or as a **Rollback** ([releases](https://www.activepieces.com/docs/admin-guide/guides/project-releases.md)):
  - Only published flows can be pushed.
  - Connections arrive as placeholders that must be reconnected.
  - Git needs an SSH remote with a passphrase-less key.

### 6.5 Reliability record (vendor postmortems and issues)

- **19 Mar 2026, Delay step infinite loop [postmortem].** A Delay change shipped with jobs carrying `executionType: BEGIN` instead of `RESUME`. Every resumed run restarted from the top and hit the Delay again. "Each loop looked like a new execution", so the per-execution timeout never fired. The loop overloaded Redis and delayed other flows. Customers reported it about 12 h after deploy, and it was fixed 2 h after that. "All affected executions were replayed … no data was lost." Alerting on queue depth was still "To do" ([postmortem](https://www.activepieces.com/docs/handbook/engineering/postmortems/2026-03-19-redis-and-delay-overload.md)).
- **20 Mar 2026, Redis QueueEvents overload [postmortem].** Adopting BullMQ `QueueEvents` made every instance subscribe to every event. Redis memory filled, workers crashed, and execution logs lagged up to **8 hours**. The change was reverted ([postmortem](https://www.activepieces.com/docs/handbook/engineering/postmortems/2026-03-redis-queue-events-overload.md)).
- **Issues [titles only; bodies not read]:**
  - [#15277](https://github.com/activepieces/activepieces/issues/15277) (closed 8 Sep 2026): a flow "cannot be disabled when its webhook trigger's onDisable cleanup is refused (stays ENABLED and keeps firing)".
  - [#15154](https://github.com/activepieces/activepieces/issues/15154) (closed 9 Dec 2026): approval links in embedded deployments used the wrong domain.
  - [#16568](https://github.com/activepieces/activepieces/issues/16568) (open since 15 Oct 2026): a piece-upgrade register moves flows *onto older pre-fix piece versions*, with 48 targets listed.
- **[inference]** Both March postmortems involve resume/pause state and the Redis queue. Those are exactly the layers the approval stage of the reference flow depends on.

---

## 7. Cross-product comparison on the reference flow

### 7.1 What the webhook caller can learn

| | Default reply | Can return processed result? | Over-limit behaviour |
|---|---|---|---|
| n8n | "Workflow got started" (*Immediately*) | Yes: *When Last Node Finishes* or *Respond to Webhook* | 16 MB payload cap. Throughput bounded by workers / `N8N_CONCURRENCY_PRODUCTION_LIMIT` |
| Make | 200 "Accepted" (queued) | Yes, with a *Webhook response* module (placement affects deactivation) | 429 over 300 per 10 s; 400 "Queue is full" |
| Zapier Classic | JSON success with request id, or empty with `/silent` | **No** customisation | 429 over 20k per 5 min per user; may 200 and delay |
| Activepieces | Async, unless a *Return Response* step is used | Yes, synchronously, up to 30 s | `AP_WEBHOOK_TIMEOUT_SECONDS` |

### 7.2 Where the approval pause lives

| | Primitive | Storage while paused | Expiry |
|---|---|---|---|
| n8n | Send-and-wait on app nodes; Wait node; tool *Human review* | DB once the wait passes 65 s; status `waiting` is never pruned | Optional *Limit Wait Time*. No documented maximum |
| Make | None found | n/a. Pattern: Data store plus a second scenario **[inference]** | n/a |
| Zapier | Human in the Loop | Zapier-hosted; run shows *Needs review* | Configurable *On timeout*: skip or end |
| Activepieces | `WEBHOOK` waitpoint plus approval link | Run paused in Postgres/queue **[inference from architecture]** | 30 days by default, then the run fails |

### 7.3 Which version does recovery run against?

This is the subtlest difference between the products, and the one most likely to surprise an operator mid-incident.

| | "Continue the broken run" | "Re-run with today's fix" |
|---|---|---|
| n8n | *Retry with original workflow* | *Retry with currently saved workflow*. Note: *saved*, which may differ from *published* |
| Make | **Retry selected** (original module configuration) | **Resolve**: edit, Save, **Run once** |
| Zapier Classic | Replay *Errored steps* | Not cleanly. Significantly changed Zaps stop replaying older runs |
| Activepieces | **From failed step** (start version) | **On latest version** (new run, same trigger data) |

### 7.4 Side effects on retry

- **n8n.** Completed nodes keep results, but the failed node reprocesses **all** its items.
- **Make.** Rollback reverts only ACID modules. *Retry* and *Break* store "the remaining scenario flow".
- **Zapier.** *Entire Zap* replays re-execute and re-bill successful steps.
- **Activepieces.** *From failed step* resumes at the failing step.
- **None of the four documents an idempotency key for outbound writes** **[unknown; inference from the docs read]**. Duplicate CRM records after a retry are prevented only by how the builder designs the write: an upsert on a natural key, or a lookup before the create.

### 7.5 Debugging surfaces

| | Live data while building | Inspecting production | Replay into editor |
|---|---|---|---|
| n8n | Test URL plus pinned data; partial execution | Executions list, status filters, custom data (paid) | **Debug in editor** / **Copy to editor** |
| Make | **Run once**; per-module bubbles with bundles | Scenario history; full-text log search (Pro+) | **Resolve** from incomplete executions |
| Zapier | **Test step** (live writes); *Data in*/*Data out* | Zap history with ten statuses | Replay only, no editor hydration found |
| Activepieces | Test step; third-party webhook triggers need a real publish | Runs page, per-step input/output | **From failed step** / **On latest version** |

### 7.6 Data ownership

- **Self-host (n8n, Activepieces).** Payloads, credentials and paused runs stay in the operator's Postgres and Redis. Retention is the operator's choice, defaulting to 14 days/10k executions in n8n and 30 days in Activepieces.
- **n8n Git sync** keeps credential *values* out of the repository.
- **Make and Zapier** hold every payload on their own infrastructure. Retention is tied to plan: Make logs run 7–60 days; Zapier replay lasts 60 days and version history 0–12 months.
- **Make's *Keep data confidential*** trades retention for debuggability.

---

## 8. Practitioner signals beyond the product docs

- **Cost-driven exits from Zapier [anecdote, X].** These are the strongest-engaged X items in the window: Noah Kagan, 15 Oct 2026, 232 likes and 162 bookmarks; and Jon Phillips, 27 Nov 2026, 238 likes and 63k views. Both describe replacing many small Zaps with AI-written scripts or features of tools they already pay for, rather than moving to another builder (§5.5).
- **Migration as an audit [anecdote, X, low engagement, seller of automations].** An operator moving studio booking from Make to n8n (10 Dec 2026) found latent bugs in the old flows: double confirmation emails, a workflow off for four days, and a schedule running at 15:00 instead of 08:00 ([post](https://x.com/rslespinosa/status/2130957000842621073)).
- **"Pick what your team can debug at 11 pm" [opinion, X, unknown account]** (15 Oct 2026, [post](https://x.com/oldmoneytapes/status/2110626728045613501)). This framing matches the doc evidence above: debuggability and recovery semantics differ more between the products than their connector catalogues do.
- **No dated 2026 first-hand reports were found** of operators abandoning Activepieces or Windmill after a failed run. Both appear in X repository roundups only.
- Older Hacker News discussion of n8n raised flaky parallel execution and weak version control ([HN, 2025](https://news.ycombinator.com/item?id=43879282)). No 2026 HN thread could be retrieved for this snapshot.

---

## 9. Unknowns and conflicts to re-check

- **n8n:**
  - 1.x end-of-support date: 31 Dec 2026 or 31 Jan 2027.
  - Whether SSO and Git belong to Business or only to Enterprise (the pricing page contradicts itself).
  - Self-healing start version: 2.49.5 in the docs, 2.50.5 in the blog.
  - Maximum wait duration for paused executions.
- **Make:**
  - Whether any native approval module exists.
  - Behaviour when incomplete-execution storage is full (two help pages disagree).
  - What happens to webhook queue items when a scenario is deactivated.
- **Zapier:**
  - Next Gen plan availability and post-1 Dec 2026 pricing (community post and docs conflict).
  - Human in the Loop maximum timeout.
  - Contents of the 1 Dec 2026 press release.
- **Activepieces:**
  - Release years on the GitHub releases page.
  - Current names and behaviour of the end-user Approval piece.
  - Contents of `packages/ee/LICENSE`.
- **Cross-product.** Whether any of the four offers a built-in idempotency key for outbound writes.
