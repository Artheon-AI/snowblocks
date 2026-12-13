# Agent graphs: Sim, Dify, LangGraph / Deep Agents, Langflow

[Market survey](../README.md) · [Visual automation](visual-automation.md) · [Durable execution](durable-work.md) · [Supervised work](ai-coworkers.md)

*Research snapshot: December 13, 2026. This chapter is one part of a neutral market reference. It describes what four agent-graph systems do. It does not recommend any of them or propose requirements.*

**Scope.** The chapter follows one journey through each system. A small team builds an app that retrieves from a knowledge base and calls a side-effecting tool, such as sending an email or issuing a refund. A human approval step then interrupts a run. While the run waits, someone edits the input or the graph, or the knowledge base changes. The run then resumes, and the team checks traces and evaluations. Each step names the screens, controls and APIs involved, and quotes the source code where code explains behavior. The four systems are:

- **Sim** (`simstudioai/sim`): a visual workflow canvas with an AI copilot, open-source core.
- **Dify** (`langgenius/dify`): a visual Workflow/Chatflow builder with an integrated knowledge base, under a modified Apache licence.
- **LangGraph and Deep Agents** (`langchain-ai/langgraph`, `langchain-ai/deepagents`): code-first libraries. The visual and operational layer is LangSmith (Studio, Agent Server, tracing, evaluation).
- **Langflow** (`langflow-ai/langflow`): a visual component graph, included because 1.11–1.14 added durable human-in-the-loop (HITL) and built-in evaluations.

**Evidence labels.** *Doc* means the vendor's documentation. *Code* means source read at the default branch on the snapshot date. *Issue* means a dated GitHub issue or PR. *Anecdote* means a single practitioner report that was not independently verified. *Inference* means a conclusion drawn from code or docs that the vendor does not state. *Unknown* means not established.

---

## 1. Status, licence and activity

| | Sim | Dify | LangGraph | Deep Agents | Langflow |
|---|---|---|---|---|---|
| Latest release (date) | v0.9.79 (Dec 10, 2026) ([releases](https://github.com/simstudioai/sim/releases)) | 1.21.0 (Dec 11, 2026) ([release](https://github.com/langgenius/dify/releases/tag/1.21.0)) | 1.3.3 (Dec 12, 2026) ([PyPI](https://pypi.org/project/langgraph/)) | 0.7.49 (Dec 10, 2026) ([PyPI](https://pypi.org/project/deepagents/)) | 1.14.0 (Dec 8, 2026) ([release](https://github.com/langflow-ai/langflow/releases/tag/v1.14.0)) |
| Licence | Apache-2.0 core; `apps/sim/ee/` under a separate "Sim Enterprise License" that allows only development, testing and internal non-production use without a subscription ([ee/LICENSE](https://github.com/simstudioai/sim/blob/main/apps/sim/ee/LICENSE)) | "Modified Apache 2.0": running a multi-tenant service and removing the console logo or copyright need a commercial licence ([LICENSE](https://github.com/langgenius/dify/blob/main/LICENSE)) | MIT ([repo](https://github.com/langchain-ai/langgraph)) | MIT ([repo](https://github.com/langchain-ai/deepagents)) | MIT ([repo](https://github.com/langflow-ai/langflow)) |
| GitHub stars / forks (Dec 13, 2026) | ~30.3k / 4.0k | ~163.0k / 25.8k | ~46.3k / 8.0k | ~32.0k / 4.5k | ~157.3k / 10.5k |
| Commits, last 52 weeks (GitHub participation stats) | 7,142 | 7,994 | 994 | 4,967 | 3,094 |
| Other adoption signal | Show HN, Dec 11, 2025: 240 points, 61 comments ([HN](https://news.ycombinator.com/item?id=46234186), outside the window) | Largest star count in this set | ~62.6M PyPI downloads in the last month ([pypistats](https://pypistats.org/packages/langgraph)) | ~11.1M PyPI downloads in the last month ([pypistats](https://pypistats.org/packages/deepagents)) | ~37k PyPI downloads in the last month ([pypistats](https://pypistats.org/packages/langflow)). Most installs are likely Docker or Desktop (*inference*). |

Stars and commit counts were read from the GitHub API on the snapshot date. Stars measure attention, not production use. Commit counts depend on each project's merge practice: Sim and Dify land many small PRs. LangGraph's lower count reflects a mature core library. Most new LangChain surface area now ships in `deepagents` and in LangSmith.

**Enterprise-only boundaries.** Each project keeps some capabilities outside its open licence:
- **Sim.** SSO, SCIM, audit logs, access control, data retention, data drains, custom blocks and workspace forking live under `ee/` ([tree](https://github.com/simstudioai/sim/tree/main/apps/sim/ee)).
- **Dify.** Dataset-level evaluations are documented only in the Enterprise docs ([run evaluations](https://enterprise-docs.dify.ai/en/use/evaluate/run-evaluations)). Invocation logs across workspaces and audit logs are Enterprise features too ([logs](https://docs.dify.ai/en/self-host/use-dify/monitor/logs.md)).
- **LangChain.** The libraries are MIT. Studio, Agent Server, the "double-texting" concurrency strategies, online evaluators and thread search are LangSmith platform features ([double texting](https://docs.langchain.com/langsmith/double-texting): "not available in the LangGraph open source framework").
- **Langflow.** The open-source server includes HITL, traces and evaluations. Evaluations need a server with a database: `lfx serve` has none ([evaluations](https://docs.langflow.org/evaluations)).

---

## 2. The reference journey

The same seven steps apply to every system:

1. **Build.** A retrieval step (knowledge base or vector search) feeds an agent or LLM step, which proposes a side-effecting tool call.
2. **Gate.** A human-approval step sits before the side effect.
3. **Interrupt.** A run pauses at the gate. The approver may take minutes or days.
4. **Edit input.** Someone corrects the proposed tool arguments or upstream values. The edit may happen inside the paused run or by re-running from a point in the past.
5. **Change while paused.** The author edits the graph, publishes a new version, or updates the knowledge base before the paused run resumes.
6. **Resume.** The run continues. The questions are which graph definition it uses, which state it uses, and whether earlier steps re-execute.
7. **Inspect and evaluate.** The team reads the trace of the paused-and-resumed run and scores the app on a test set.

Step 5 is where the systems differ most, and documentation usually describes it least. The table below summarises what each system freezes at the pause. The rest of the chapter gives the evidence.

| At resume, the run uses… | Sim | Dify | LangGraph | Langflow |
|---|---|---|---|---|
| Graph definition | The workflow captured in the pause's execution snapshot. A deployed run is also pinned to its deployment version (*code*). | The workflow row recorded on the run. A published version is immutable. Draft (debug) runs use the mutable draft row (*code + inference*). | **The latest deployed code**, by design (*doc*) | The `flow_payload` stored in the checkpoint (*code*; whether it is always preferred over the saved flow is *unknown*) |
| Completed steps | Not re-executed; state is restored from the snapshot (*code*) | Not re-executed; state is restored from the serialized runtime state (*code*) | Not re-executed, **but the interrupted node restarts from its first line** (*doc*) | Not re-executed: "built vertices are restored, not re-executed" (*doc*) |
| External facts (KB, prices, records) | Live. Deployment does not freeze tables, files, secrets or external services (*doc*). | Live. Retrieval nodes after the pause query the current index (*inference*). | Live. The docs tell authors to re-read external state after a long interrupt (*doc*). | Live (*inference*) |

---

## 3. Sim

### 3.1 Build: canvas, Knowledge block, Agent block

Sim builds workflows from blocks on a canvas. A block runs "as soon as" the active upstream blocks it depends on have finished. Independent branches run in parallel. Condition and Router blocks choose a single path, and a skipped block "produces no output". A call chain through Workflow blocks, MCP tools and API blocks is rejected at 25 hops ([how workflows run](https://docs.sim.ai/workflows/how-it-runs)).

Retrieval uses a Knowledge block that returns a `results` array with these fields: `content`, `documentName`, `chunkIndex`, `rank`, `rankScore`, `similarity` and `rerankerScore`. A document is searchable only once its `processingStatus` is `completed`. "An upload or sync request can succeed before indexing finishes" ([debugging retrieval](https://docs.sim.ai/knowledgebase/debugging-retrieval)). The same page gives tuning steps:
- Try Hybrid (full-text plus vector) search for exact identifiers.
- Narrow the search with tag filters.
- Raise Number of Results.
- Enable Rerank Results.
- Compare 256–512-token chunks against the default 1,024 tokens. The default overlap is 200 tokens.

Each run has a hard time limit, set by plan:

| Plan | Synchronous run | Asynchronous run |
|---|---|---|
| Community | 5 min | 90 min |
| Pro / Max / Team | 50 min | 90 min |
| Enterprise | 50 min | 90 min, configurable up to 7 days |

Billing-disabled self-hosted deployments have no plan-based timeout ([how workflows run](https://docs.sim.ai/workflows/how-it-runs)). Background execution runs on Trigger.dev tasks: `resume-execution.ts` imports `task` from `@trigger.dev/sdk` ([code](https://github.com/simstudioai/sim/blob/main/apps/sim/background/resume-execution.ts)).

### 3.2 Gate and interrupt: the Human block

The **Human** block (`human_in_the_loop`) pauses a run. It has three configuration areas:
- **Display Data**: the context the approver sees, built from upstream references.
- **Notification (Send URL)**: alerts sent through Slack, Gmail, Microsoft Teams, Twilio SMS or Webhook.
- **Resume Form**: typed fields the approver submits, such as `approved` (boolean) and `comments` (string).

The block's outputs are `<approval.url>`, `<approval.resumeEndpoint>`, `<approval.submission>`, `<approval.submittedAt>` and the individual form fields ([Human block](https://docs.sim.ai/workflows/blocks/human-in-the-loop)). The docs make two points explicit:

- "The pause has no automatic response timeout; it remains pending until resumed or cancelled."
- "Resuming a Human block does not itself approve the action." Approval is modelled as a downstream Condition on `<approval.approved> === true`.

Over the API, an execute call returns `data.status: "paused"` with `paused.runId` and `paused.points[].contextId`. The client resumes with `POST /api/v2/workflows/{id}/runs/{runId}/resume` and `{contextId, input}`. Synchronous runs wait for the resumed result. Async and originally-streaming runs return `202` and a `statusUrl` to poll. A later Human block can pause the resumed run again, and `paused.runId` then names "the run you resumed, not the attempt's own runId". The legacy `/api/resume/{workflowId}/{executionId}/{contextId}` route keeps the old SSE behaviour ([Human block](https://docs.sim.ai/workflows/blocks/human-in-the-loop)).

**Concurrency in code.** The pause manager writes resume attempts to a `resumeQueue` table. A second submission for the same execution is marked `queued` behind a `claimed` one ([human-in-the-loop-manager.ts](https://github.com/simstudioai/sim/blob/main/apps/sim/lib/workflows/executor/human-in-the-loop-manager.ts)). One case is specific to Sim: when the paused run belongs to a table cell and the user pressed "Stop all", the resume job reads the cell, sees that it was cancelled, and refuses to resume. The code comment says "the cancel write is authoritative" ([resume-execution.ts](https://github.com/simstudioai/sim/blob/main/apps/sim/background/resume-execution.ts)).

### 3.3 Edit input

Sim offers three ways to change an input, and none of them edits the paused run's state in place:

- **Through the Resume Form.** The documented pattern for "Review extracted data" shows the Agent's extracted fields. The reviewer corrects them in the form before a Function block processes the submitted values ([Human block](https://docs.sim.ai/workflows/blocks/human-in-the-loop)).
- **In the editor.** Right-click a block and choose **Run from block** ("Run upstream blocks first to supply required outputs") or **Run until block**. Neither works for blocks inside subflows ([quick reference](https://docs.sim.ai/quick-reference)).
- **From the logs.** Open **Logs → Log Details → View Snapshot** to compare the saved workflow structure with the current draft ([run logs](https://docs.sim.ai/logs-debugging/logging)).

*Unknown:* whether a cached block output can be hand-edited before **Run from block**. The docs describe only running upstream blocks first.

### 3.4 Change while paused: what is frozen

Sim separates the editable draft from deployed snapshots. "Editor runs use the draft. API, chat, MCP, and automatic trigger runs normally use a deployed snapshot." Each **Deploy** or **Update** creates a numbered, immutable version. **Promote to live** reactivates an old snapshot without creating a new version. **Load deployment** overwrites the draft ([deploy workflows](https://docs.sim.ai/workflows/deployment)). The same page states the boundary: "Referenced tables, files, secrets, and external services remain separate resources; deployment does not freeze their contents."

The code freezes more than the deployment model alone. The `ExecutionSnapshot` class carries `metadata`, `workflow`, `input`, `workflowVariables`, `selectedOutputs` and `state` ([snapshot.ts](https://github.com/simstudioai/sim/blob/main/apps/sim/executor/execution/snapshot.ts)). On resume, the manager builds a new snapshot from `baseSnapshot.workflow`, the workflow captured at pause time, and then runs `requireResumeDeploymentVersion(useDraftState, deploymentVersionId)`. That check rejects a draft run that claims a deployment version ("Paused draft execution cannot resume from a deployment version"). It also rejects a deployed run that lacks one ([manager](https://github.com/simstudioai/sim/blob/main/apps/sim/lib/workflows/executor/human-in-the-loop-manager.ts)).

*Inference:* a paused run continues on the graph it paused with, even after the author edits the draft, deploys a new version or rolls back. Knowledge-base content, tables and external records are read live when post-pause blocks run.

### 3.5 Traces and evaluation

**Traces.** Each run records an execution ID, trigger, status, duration and cost in credits. The **Trace** tab shows timed spans for blocks, nested workflows, model requests and tool calls. Each span has collapsible **Input** (resolved values), **Output**/**Error** and **Thinking** sections. Protected secret values are masked ([logs](https://docs.sim.ai/logs-debugging)). Other details:
- Logs can be searched by run ID with structured filters, such as `status:error workflow:"Support" duration:>5s`. Free text inside inputs is not searched ([run logs](https://docs.sim.ai/logs-debugging/logging)).
- Retention on Sim Cloud Free defaults to 30 days. Paid plans and billing-disabled deployments have no plan-based expiry.
- **Troubleshoot in Chat** hands the failed run to Sim's own assistant.

**Evaluation.** Sim documents an in-graph **Evaluator** block, not a dataset or experiment runner. The block asks a model to score named metrics, such as Accuracy on a 1–5 scale, and the score can gate a Condition ([Evaluator](https://docs.sim.ai/workflows/blocks/evaluator)). The docs list its limits:
- Sim "does not clamp every returned score to" the range.
- "A missing score or unparseable response can produce `0` without failing the block."
- Malformed values "can produce `NaN`".

The repository also contains `api/organizations/[id]/benchmarks` routes behind `requireBenchmarkOperator`. Their grading code concerns "reconstruction" of blanked specs ([route](https://github.com/simstudioai/sim/blob/main/apps/sim/app/api/organizations/%5Bid%5D/benchmarks/route.ts)). *Inference:* this is an operator-facing internal tool, not a documented user evaluation suite.

### 3.6 Failure and recovery (dated)

These issues and PRs were filed in 2026 and are all closed:
- **Resume racing pause persistence.** Resume requests failed with "Paused execution not found" ([#3081](https://github.com/simstudioai/sim/issues/3081), opened Jan 30, 2026). A later fix publishes a pause "only after its run log is finalized" ([#8446](https://github.com/simstudioai/sim/pull/8446), Sep 30).
- **Repeated pauses.** Later submissions after repeated human pauses could not resume until [#7798](https://github.com/simstudioai/sim/pull/7798) (Sep 13) kept them attached to the original durable execution.
- **Stop-after targets.** "Stop-after" targets were not honoured on resume ([#8661](https://github.com/simstudioai/sim/issues/8661), Oct 6).
- **Stale status.** A run whose resume failed was still reported as paused ([#9924](https://github.com/simstudioai/sim/pull/9924), Nov 12).
- **Slow resume page.** The resume page loaded the full execution snapshot, which slowed it down ([#10104](https://github.com/simstudioai/sim/pull/10104), Nov 17).

The pattern is many fixes to pause/resume bookkeeping in the second half of 2026, mostly by one maintainer. *Inference:* the feature is actively hardened, and edge cases still surfaced through Q4.

### 3.7 Plans and boundaries

1 credit is $0.005. Each run costs at least 1 credit ("Base run") ([costs](https://docs.sim.ai/platform/costs)).

| Plan | Price | Credits |
|---|---|---|
| Free | $0 | 1,000 one-time |
| Pro | $25 per seat | 6,000/month, plus 2,000/week refresh |
| Max | $100 per seat | 25,000/month, plus 4,000/week refresh |

Annual billing is 15% cheaper. On Free, Sim-hosted models and tools are unavailable and runs need your own provider keys (BYOK). Paid usage stops at the included allowance unless on-demand billing is enabled. Self-hosting is documented for Docker and Kubernetes ([self-hosting](https://docs.sim.ai/platform/self-hosting)). Enterprise identity, retention and governance features need the separate `ee` licence in production.

---

## 4. Dify

### 4.1 Build: Knowledge Retrieval node, Agent node, Workflow vs Chatflow

Dify apps come in two graph types. A **Workflow** is single-run and API- or trigger-driven. A **Chatflow** is conversational. Retrieval uses a **Knowledge Retrieval** node over Dify-managed knowledge bases. Content can come from uploads, Notion or website sync, or a "Knowledge Pipeline". External knowledge bases connect through a documented API ([docs index](https://docs.dify.ai/llms.txt)).

Recent releases changed the build surface:
- **1.16.0 (Jul 17, 2026)** added "Dify Agent (Beta)", a Linux-sandboxed agent built from Skills and files. It can be inlined in a workflow node. The release says to provide it "only to trusted, non-malicious users" ([1.16.0](https://github.com/langgenius/dify/releases/tag/1.16.0)).
- **1.17.0 (Aug 25)** added E2B as an agent sandbox backend, build-time "Home Snapshots" of the agent's home directory, and context-aware history compaction ([1.17.0](https://github.com/langgenius/dify/releases/tag/1.17.0)).
- **1.18.0 (Oct 23)** added Agent **Output Routes**: the agent picks the next workflow branch ([1.18.0](https://github.com/langgenius/dify/releases/tag/1.18.0)).
- **1.21.0 (Dec 11)** added per-tool call limits and opt-in "External Agents (BYOA)" over A2A ([1.21.0](https://github.com/langgenius/dify/releases/tag/1.21.0)).

### 4.2 Gate and interrupt: the Human Input node (old and "New HITL")

Dify has two Human Input node versions. **New HITL** became the default in 1.20.0 (Nov 18, 2026) with `NEXT_PUBLIC_ENABLE_HITL_IM=true`. Existing workflows migrate to it by opt-in ([1.20.0](https://github.com/langgenius/dify/releases/tag/1.20.0)). The node's configuration ([Human Input](https://docs.dify.ai/en/self-host/use-dify/nodes/human-input.md)):

- **Recipients.** A recipient can be a workspace Contact, the whole workspace, a typed email address, a variable holding one address, or the **Initiator**. The Initiator is unavailable for trigger-started workflows. "The first response decides: the request then closes for everyone else." If no recipient can be reached, the run fails at the node.
- **Delivery.** Requests go by email, and to workspace members in Slack, Feishu/Lark, Microsoft Teams, DingTalk or WeCom, as interactive cards or link messages. A form with a file field falls back to a link.
- **Form.** The form is Markdown content with inline fields: Paragraph (can be pre-filled from a variable, such as an LLM draft to refine), Select, Single File and File List. **User Actions** are buttons, and each button gets its own branch. Downstream nodes read the field values, `__action_id`, `__action_value` and `__rendered_content`.
- **Timeout.** Each node has a **Timeout** with its own branch. Each run also has a **global limit of 7 days by default**, counted from run start (`HUMAN_INPUT_GLOBAL_TIMEOUT_SECONDS`). The docs warn that a later node may have less time left than its own timeout: if someone answers the first of two nodes after 5 days, the second node's 3-day **Timeout** branch "never runs".
- **Testing.** "Test runs from the editor send real requests to your recipients." **Debug Mode** routes the request only to the tester's bound IM identity. **Run this step** shows the form without sending anything.

Pause and resume run through Celery workers, with events streamed over Redis Pub/Sub. The 1.13.0 release notes say that queue is required for "all resume flows (e.g., HITL)" ([1.13.0 discussion](https://github.com/langgenius/dify/discussions/32245)).

### 4.3 Edit input

Dify has the most direct visual tooling of the four for editing input during development:

- **Single-node testing and Last run.** Any node except Answer and End can run alone with test input. "Last run" shows that node's most recent inputs, outputs and timing ([single node](https://docs.dify.ai/en/self-host/use-dify/debug/step-run.md)).
- **Variable Inspector.** Outputs from step-by-step runs are cached in a bottom panel, and "you can edit most variable values". Downstream nodes then use the edited values without re-running upstream ones. Edits do not change the producing node's "Last run" record. Secret variables cannot be reset ([variable inspector](https://docs.dify.ai/en/self-host/use-dify/debug/variable-inspect.md)).
- **From production logs.** **Test With Params** on a logged run re-runs it in the editor with the same inputs ([logs](https://docs.dify.ai/en/self-host/use-dify/monitor/logs.md)).
- **Inside a live pause.** A Paragraph field pre-filled with the LLM draft lets the approver rewrite it before the workflow continues ([Human Input](https://docs.dify.ai/en/self-host/use-dify/nodes/human-input.md)).

One gap is documented as an issue: single-step debugging inside Loop/Iteration nodes "does not persist resumable Human Input checkpoints", because those entry points pass `pause_state_config=None` ([#44923](https://github.com/langgenius/dify/issues/44923), opened Oct 28, 2026, open).

### 4.4 Change while paused: what is frozen

Dify's version control has three states ([version control](https://docs.dify.ai/en/self-host/use-dify/build/version-control.md)):
- **Current Draft**: where the author edits; not live.
- **Latest Version**: the live published version.
- **Previous Versions**: older published versions. A previous version can be restored into the draft, which "replaces your current draft completely".

The code shows what a paused run resumes against. The resume task loads the pause entity and deserializes the `WorkflowResumptionContext`, which holds the serialized graph runtime state and generate entity. It then loads `Workflow` by `workflow_run.workflow_id`, the workflow row the run started on, not the app's current version ([workflow_execute_task.py](https://github.com/langgenius/dify/blob/main/api/tasks/app_generate/workflow_execute_task.py)). The runner rebuilds the graph from that row's `graph_dict` and plugs in the restored runtime state ([app_runner.py](https://github.com/langgenius/dify/blob/main/api/core/app/apps/workflow/app_runner.py)).

*Inference:*
- A run from a published app resumes on the version it started with, even if a newer version has been published since.
- A paused draft (debug) run references the mutable draft row, so draft edits saved during the pause would likely apply on resume. This is *unverified*.
- Knowledge Retrieval nodes after the pause query the live index. The resume task is built with a `knowledge_retrieval` dependency rather than a frozen result.

**Upgrading the platform while runs are paused is a separate risk.** On Dec 13, 2026 a user reported that workflow runs paused on 1.13.x "cannot be resumed after upgrade" because `VariablePool()` no longer accepts legacy bootstrap inputs ([#48457](https://github.com/langgenius/dify/issues/48457), open). The pause-state layer has explicit upgrade shims for older snapshot formats, such as `_upgrade_legacy_external_waits` for runtime version "3.0" and graph execution "2.0" ([pause_state_persist_layer.py](https://github.com/langgenius/dify/blob/main/api/core/app/layers/pause_state_persist_layer.py)). The issue suggests coverage is incomplete. A proposal for durable pause/resume during rolling updates appeared in mid-2026 ([PR #39706](https://github.com/langgenius/dify/pull/39706)); its merge status was not verified.

### 4.5 Traces and evaluation

**Traces.** There are three surfaces:
- **In the editor.** Run History has **Result**, **Detail** and **Tracing** tabs. A workflow tool called from a Tool node appears as one node, and you click **TRACING** on it to expand it ([run history](https://docs.dify.ai/en/self-host/use-dify/debug/history-and-logs.md)).
- **In production.** The **Logs** tab shows conversations and runs with token spend, latency, a node-by-node trace, end-user ratings (**User Rate**) and team ratings (**Op. Rate**). Owners and Admins can export CSV. Editor test runs are excluded for Chatflow and Workflow apps ([logs](https://docs.dify.ai/en/self-host/use-dify/monitor/logs.md)).
- **External.** 1.17.0 added opt-in provider-neutral "unified tracing", which assembles the span tree once and ships Phoenix and LangSmith adapters. 1.19.0 (Nov 4) nests Workflow Tool steps under the invoking Tool span in external traces; historical traces are not backfilled ([1.19.0](https://github.com/langgenius/dify/releases/tag/1.19.0)). 1.20.0 added export to any OpenTelemetry collector and kept Langfuse working after Langfuse retired its legacy ingestion endpoint ([1.20.0](https://github.com/langgenius/dify/releases/tag/1.20.0)).

**Evaluation.**
- *Open source.* **Annotations** let a team pair a question with a curated reply that bypasses generation above a similarity threshold, with hit tracking ([annotations](https://docs.dify.ai/en/self-host/use-dify/monitor/annotation-reply.md)). This is a response-override mechanism, not a test harness. The open-source docs refer test-set evaluation to Enterprise ([single node](https://docs.dify.ai/en/self-host/use-dify/debug/step-run.md)).
- *Enterprise.* An evaluation runs an XLSX/CSV test set, up to 500 rows by default (`EVALUATION_MAX_DATASET_ROWS`), against a **published** Workflow app, snippet, knowledge base or Agent: "An evaluation runs the published version, not the draft." A judge model scores the chosen metrics, and **Judgment Conditions** decide pass or fail, for example Faithfulness ≥ 0.8. Evaluations are off until an administrator enables them ([run evaluations](https://enterprise-docs.dify.ai/en/use/evaluate/run-evaluations)).

### 4.6 Failure and recovery (dated)

These Human Input issues were filed in the window:
- **Duplicate run after resume.** The WebApp re-triggered a full workflow run after a Human Input resume, which showed "Stopped by user" ([#39686](https://github.com/langgenius/dify/issues/39686), Jul 28, closed). A related fix ignores stale terminal events from the original stream ([PR #44383](https://github.com/langgenius/dify/pull/44383)).
- **Parallel submissions.** Two parallel Human Input submissions can leave a run paused ([#42103](https://github.com/langgenius/dify/issues/42103), Sep 10, open).
- **Second form on resume.** Resuming a 1.15 v1 pause opens a second form ([#48362](https://github.com/langgenius/dify/issues/48362), Dec 11, open).
- **Overwritten outcome.** A form read failure can overwrite an already completed outcome ([#48383](https://github.com/langgenius/dify/issues/48383), Dec 11, open).
- **Timeout check on PostgreSQL.** The timeout auto-resume (`check_and_resume`) fails on every run because a varchar column is compared with a uuid ([#48456](https://github.com/langgenius/dify/issues/48456), Dec 13, open).

Self-hosted upgrades also carry operational risk outside HITL. 1.17.1 (Sep 10) warns that the bundled Weaviate jumps from 1.27.0 to 1.39.2, that skipping minors "is unsupported", and that a pull-and-restart "can silently and permanently break vector search" ([1.17.1](https://github.com/langgenius/dify/releases/tag/1.17.1)). 1.21.0 makes Agent control-plane authentication fail closed (HTTP 503 when `DIFY_AGENT_API_TOKEN` is unset) and pins MySQL to `READ COMMITTED` ([1.21.0](https://github.com/langgenius/dify/releases/tag/1.21.0)).

### 4.7 Plans and boundaries

Dify Cloud costs per workspace ([pricing](https://dify.ai/pricing)):

| Plan | Annual price | Members | Message credits | Knowledge docs / storage |
|---|---|---|---|---|
| Professional | $590/year | 3 | 5,000/month | 500 / 5 GB |
| Team | $1,590/year | 50 | 10,000/month | 1,000 / 20 GB |

Third-party tables list the monthly equivalents as $59 and $159. The pricing page announces plan changes "starting December 17", so these figures may change days after this snapshot. The modified licence forbids running a multi-tenant service from the source without written permission. The logo and copyright restriction applies only to the `web/` frontend ([LICENSE](https://github.com/langgenius/dify/blob/main/LICENSE)).

---

## 5. LangGraph and Deep Agents (with LangSmith)

### 5.1 Build: code-first graphs and the Deep Agents harness

LangGraph has no canvas for building. A developer writes a `StateGraph` with typed state, nodes and edges, compiles it with a **checkpointer**, and runs it under a `thread_id`. "Reusing it resumes the same checkpoint; using a new value starts a brand-new thread" ([interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)). Retrieval is ordinary code: a retriever tool or node, as in LangChain's RAG tutorial ([RAG](https://docs.langchain.com/oss/python/langchain/rag)).

**Deep Agents** is an opinionated harness on top of LangGraph. It adds filesystem tools, context compression, subagents, memory, skills and optional sandboxes ([overview](https://docs.langchain.com/oss/python/deepagents/overview)). An independent review from Dec 4, 2026 measured the fixed per-call overhead with a recording fake model and tiktoken `o200k_base`:
- `deepagents` 0.6.12: 6,087 tokens.
- 0.7.44 with the Sonnet 4.6 profile: 2,762 tokens.
- 0.7.44 with a model that has no built-in profile: 2,487 tokens, because such a model gets "no harness system prompt at all".

The review also counted "nine patch releases in 22 days" ([Wavect](https://wavect.io/blog/langchain-deep-agents-review/), first published Aug 23, reviewed Dec 4, 2026; vendor-adjacent consultancy, so read as *expert writing, one source*).

### 5.2 Gate and interrupt: `interrupt()` and `interrupt_on`

**LangGraph core.** A node calls `interrupt(payload)`. The checkpointer saves state, and the graph "waits indefinitely". The client resumes with `graph.invoke(Command(resume=value), config)` ([interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts)). The 2026 docs add:
- a `response_schema` (Pydantic model, TypedDict or dataclass) that validates resume values and lets clients render typed forms;
- `version="v2"` invocation, which returns `GraphOutput` with `.interrupts`;
- an ID-to-value map for resuming parallel interrupts.

The core semantic is in the docs' **Rules of interrupts**: "the runtime restarts the entire node from the beginning — it does not resume from the exact line where `interrupt` was called." Three consequences follow:
- Side effects before `interrupt` must be idempotent.
- Multiple interrupts in one node are matched "strictly index-based", so reordering breaks them.
- A `while True` loop that calls `interrupt` replays all previous iterations on each resume.

The same section includes a stale-state rule: "After a long interrupt, re-read external state (price, inventory, policy) before the mutating side effect. Do not assume the pre-pause world is still valid."

**Deep Agents.** `create_deep_agent(..., interrupt_on={...}, checkpointer=...)` adds `HumanInTheLoopMiddleware`, and the checkpointer is "REQUIRED" ([Deep Agents HITL](https://docs.langchain.com/oss/python/deepagents/human-in-the-loop)). Each tool gets an `allowed_decisions` list from `approve`, `edit`, `reject` and `respond`. For example, `notify_email` might allow only approve and reject, and a critical operation only approve. Conditional rules can inspect arguments, such as a file path. The docs add:
- `respond` should not be used to deny a side-effecting tool, "because its message may be treated by the model as a successful tool result".
- Edits should be conservative: "Significant modifications to the original arguments may cause the model to re-evaluate its approach and potentially execute the tool multiple times."

**Concurrency** is a platform feature. On Agent Server, a second message to a busy thread is handled by one of four double-texting strategies: **Enqueue** (default), **Reject**, **Interrupt** (keeps the last checkpoint and starts a new run, and "a tool call may have been initiated but not yet completed") or **Rollback** ([double texting](https://docs.langchain.com/langsmith/double-texting)). Open-source LangGraph has none of these.

### 5.3 Edit input: Studio forks, `update_state`, time travel

On paper, LangGraph has the richest state-editing model of the four. Two features in Studio's **Graph** mode ([use Studio](https://docs.langchain.com/langsmith/use-studio)):
- **Edit node state**, then **Fork**, creates "a new forked run from the checkpoint of the selected node".
- **Re-run from here** forks without editing, for example to try a different assistant.

**Chat** mode lets a user edit an earlier human message, which creates a fork, or retry an AI message. The **Interrupt** control sets breakpoints before or after any node.

In code, the same operations are `get_state_history(config)`, `update_state(checkpoint_config, values, as_node=...)` and `invoke(None, fork_config)`. The docs warn that `update_state` "does not roll back a thread. It creates a new checkpoint that branches from the specified point", and that replay "re-executes nodes — it doesn't just read from cache. LLM calls, API requests, and interrupts fire again" ([time travel](https://docs.langchain.com/oss/python/langgraph/use-time-travel)).

Practitioners report that the edit path and the pending-interrupt path interact badly:

- **Updating a paused thread can drop the pause.** "`update_state` during `interrupt()` clears `StateSnapshot.interrupts` and breaks resume-by-id" ([#9076](https://github.com/langchain-ai/langgraph/issues/9076), Sep 25, 2026, open). This repeats a forum report from late 2025 about migrating message history on interrupted threads ([forum](https://forum.langchain.com/t/how-to-update-graph-state-while-preserving-interrupts/1655), outside the window).
- **Time travel can ignore the new decision.** "Time-travel `Command(resume=...)` on a superseded checkpoint silently ignores the new decision, re-executes the old approval, scrambles multi-interrupts, and corrupts history" ([#10154](https://github.com/langchain-ai/langgraph/issues/10154), Dec 13, 2026, open). Related reports: "Time travel to an interrupt reapplies the `Command(update=...)` of the old branch" ([#9491](https://github.com/langchain-ai/langgraph/issues/9491), Oct 30) and "Consumed resume values are re-delivered to later interrupts" ([#8837](https://github.com/langchain-ai/langgraph/issues/8837), Sep 7).
- **Caching can leak resume values.** "CachePolicy caches resumed `interrupt()` writes, causing other threads to bypass interrupts" ([#10148](https://github.com/langchain-ai/langgraph/issues/10148), Dec 12).
- **Deep Agents.** Resuming a HITL interrupt raised inside `eval` "re-executes the whole eval body against the already-mutated REPL" ([deepagents #4833](https://github.com/langchain-ai/deepagents/issues/4833), Jul 17). A guest `try/catch` around `task()` "swallows a propagated `GraphInterrupt`, so a HITL gate inside a dispatched subagent is silently skipped" ([#4832](https://github.com/langchain-ai/deepagents/issues/4832), Jul 17).

These are open issue reports. Some may be fixed in unreleased code, and severity was not independently reproduced.

### 5.4 Change while paused: latest code applies to every thread

LangGraph's documented contract is the opposite of a pinned workflow engine:

> "Unlike workflow engines that pin a run to the version of code it started with, LangGraph applies the latest graph immediately to *every* thread, both new threads and threads that resume from a checkpoint." ([backward compatibility](https://docs.langchain.com/oss/langgraph/backward-compatibility))

The page sorts the consequences into three groups:
- **Technical.** Renaming or removing a node where threads are paused makes resume fail ("a missing node has nowhere to resume from"). Removing or tightening a state key breaks old checkpoints. Edge topology is not persisted, so rerouting edges is safe.
- **Business.** To keep old threads on old logic, the recommended pattern is to stamp a `flow_version` field into state at thread start and branch on it.
- **Non-determinism** (Functional API). Adding or reordering `@task` or `interrupt` calls before the resume point shifts positional matching.

To find threads parked on code about to change, LangSmith thread search filters by `status` (`idle`, `busy`, `interrupted`, `error`). Open-source LangGraph "does not maintain a search index over thread state".

A related open issue: "`interrupt_before` re-interrupts forever after a state key is removed" ([#9001](https://github.com/langchain-ai/langgraph/issues/9001), Sep 19).

### 5.5 Traces and evaluation

LangSmith is where this stack has the deepest tooling of the four. Studio ([observability in Studio](https://docs.langchain.com/langsmith/observability-studio)) can:
- open any LangSmith trace with **Run in Studio**, attached to its deployment and thread;
- **Clone thread locally** into a local agent, which must contain the same nodes;
- **Add to Dataset** from selected nodes, so individual steps can be evaluated;
- **Run experiment** over a dataset or split, with evaluators attached to the dataset.

**Online evaluators** (LLM-as-judge) run on production traces with filters, sampling rates, backfill rules and a spend limit. They extend trace retention by default ([online evaluations](https://docs.langchain.com/langsmith/online-evaluations)).

**Platform boundary** ([pricing](https://www.langchain.com/pricing)): billing is in LangChain Standard Units (LSU, $1.00 each).

| Plan | Price | Base traces/month | Other |
|---|---|---|---|
| Developer | $0, 1 seat | 5k | — |
| Plus | $39 per seat | 10k | One small serverless Agent Server included |
| Enterprise | Custom | Custom | Self-hosted or hybrid hosting |

Extra Agent Servers are metered at 0.0675 LSU/vCPU-hr for runtime compute and 0.177 LSU/vCPU-hr for database compute. The pricing page also lists newer products: Managed Agents (free for new users through Dec 31), Engine (automated failure clustering and fix suggestions), Fleet (no-code agents), Sandboxes and an LLM Gateway. Their maturity was not assessed here.

---

## 6. Langflow

### 6.1 Build and gate

Langflow builds flows from components: Chat Input, retrieval through Knowledge Base or vector-store components, Agent, and Chat Output. Version 1.11 introduced HITL along with A2A and AG-UI streaming ([1.11 blog](https://langflow.org/blog/langflow-1-11)). There are two gates ([HITL](https://docs.langflow.org/human-in-the-loop), [Human Input](https://docs.langflow.org/human-input)):

- **Human Input component** (Flow Controls). Its **Form Content** is shown to the reviewer. Each **User Action** (Approve, Reject, custom) becomes an output branch, and each action label maps to a stable `action_id` such as `request_changes`. **Enable Fallback** adds a **Timeout** and a Fallback output.
- **Agent tool approval.** Turning on **Requires approval** for one tool pauses the run when the agent tries to call that tool. It adds no branch.

The design document "Durable Background Execution + HITL" (generated Jun 23, 2026, status "Draft") describes the mechanics ([design doc](https://github.com/langflow-ai/langflow/blob/main/docs/features/durable-execution-hitl.md)):
- The pause is checkpointed to the database and survives a process restart.
- The job moves to `SUSPENDED`.
- Resume is single-flight, through an atomic `SUSPENDED → IN_PROGRESS` claim; a duplicate gets `NOT_RESUMABLE`.
- Built vertices are restored, not re-executed: "no LLM re-billing, no re-fired tools".
- HITL inside nested flows is rejected with an explicit error.
- Agent tool approvals carry `{node_id}:{run_id}:{interrupt_id}`, so "a stale resume for approval N is rejected during approval N+1".

### 6.2 Change while paused

The `GraphCheckpoint` model stores `flow_payload` along with run queues, vertex results, inactivated branches, `pause_context` and `human_input_decisions` ([schema.py](https://github.com/langflow-ai/langflow/blob/main/src/lfx/src/lfx/graph/checkpoint/schema.py)). *Inference:* the resumed graph is rebuilt from the flow as it was at the pause. Whether this holds on every resume path is *unknown*.

Langflow is also explicit about one stale-pause case. If the same user submits a new run of the flow in the same session, the older `SUSPENDED` run is cancelled and its chat card is stamped "Superseded by a new run" ([design doc](https://github.com/langflow-ai/langflow/blob/main/docs/features/durable-execution-hitl.md)).

Across server upgrades, Langflow uses a component compatibility contract ([LFX compatibility](https://docs.langflow.org/lfx-compatibility)). `lfx upgrade` and `langflow upgrade-check` label each saved node `[OK]`, `[SAFE]`, `[BREAKING]`, `[BLOCKED]`, `[CUSTOMIZED]` or `[RETIRED]`. 1.14.0 retired the ALTK Agent, Chroma Vector Store and Local DB components. Saved flows that use them fail at run time until someone replaces them by hand ([1.14.0](https://github.com/langflow-ai/langflow/releases/tag/v1.14.0)).

### 6.3 Traces and evaluation

**Traces.** Native traces are on by default and stored in Langflow's own `trace` and `span` tables ([traces](https://docs.langflow.org/traces)). They cover flow-level traces, component spans, LangChain chain, tool, retriever and LLM spans with token counts, and a **"Human In The Loop: Approved/Rejected"** gate span inside the same trace as the rest of the run. **Flow Activity** lists runs, **Trace Details** shows spans, and `/monitor/traces` serves them over the API.

**Evaluation.** Evaluations are on by default from 1.14.0 ([evaluations](https://docs.langflow.org/evaluations)):
- **Setup.** Click **Evaluate** on the canvas and pick a dataset (entered manually or by CSV import, up to 5,000 rows per import). **Scoring** offers Exact match (the default), Contains, Similarity, LLM judge and safety checks, with a pass threshold that defaults to 0.5. **Compare with other models** runs 2–8 flow versions.
- **Version pinning.** **Flow version** selects "Latest (current saved draft)" or a snapshot from version history. "Edits made after the evaluation run starts do not change that run."
- **Limits.** A flow that pauses for human approval cannot be evaluated. Project export omits datasets and evaluations. A run stops after 3 identical consecutive row failures by default.

---

## 7. Cross-system contrasts

### 7.1 Where the approval UI lives

| | Approver surface | Who may respond | Timeout semantics |
|---|---|---|---|
| Sim | A portal at `<block.url>`, plus notifications via Slack, Gmail, Teams, SMS or webhook. Webhook receivers must call the resume API themselves. | Subject to the workflow's authorization requirements ([doc](https://docs.sim.ai/workflows/blocks/human-in-the-loop)) | None on the pause. Plan limits apply to the resumed execution ([doc](https://docs.sim.ai/workflows/how-it-runs)). |
| Dify | Email, IM cards (five platforms), a standalone form with Dify login or email code, the in-app form for the Initiator, or the Service API | Named recipients only; the first response wins | Per-node Timeout branch, plus a 7-day global run limit by default |
| LangGraph | None in the open-source library. Clients render `Interrupt.value` and `response_schema`; Studio offers **Continue** | Application-defined | None; waits "indefinitely" |
| Langflow | Playground approval pane, chat cards, canvas badge, trace bar, `/api/v2/workflows/{job_id}/resume` | Run owner, by session | Optional Fallback output after a Timeout |

### 7.2 Editing versus forking

Sim and Dify treat "edit input" as a **development-time** operation on a draft: Run from block in Sim, Variable Inspector plus single-node run in Dify. In live paused runs they allow only form-mediated corrections. LangGraph and Studio treat it as a **thread-level fork** that also works on production threads through **Run in Studio** and **Clone thread locally**, at the cost of the replay and interrupt interactions listed in §5.3. Langflow's documented live-edit path is the HITL decision plus `values`. A rerun in the same session supersedes the pending pause rather than editing it.

### 7.3 Pinning versus latest-code

The systems answer "what does a resumed run execute" in two ways:
- **Snapshot or pinned version:** Sim (snapshot plus deployment version), Dify (the run's workflow row), Langflow (`flow_payload` in the checkpoint). Graph edits made during a pause do not reach the paused run (*code plus inference*).
- **Current graph code at resume:** LangGraph, when the same deployment is updated in place. Bug fixes reach paused threads immediately, but renaming a node breaks them. Business continuity is left to explicit `flow_version` state fields ([doc](https://docs.langchain.com/oss/langgraph/backward-compatibility)).

None of the four automatically refreshes **external facts** captured before the pause. Only LangGraph's docs tell authors to re-read them, and Sim's docs state that deployments do not freeze external resources. A practitioner on X described a billing example that refunded twice after a multi-day approval because the ledger was not re-read ([@ranjankumar, Dec 13, 2026](https://x.com/ranjankumar/status/2131998949011841198); *anecdote*, consistent with the LangGraph rule quoted above).

### 7.4 Traces and evaluations

| | Pause visible in trace? | Snapshot of graph that ran | Dataset evaluation | In-graph scoring |
|---|---|---|---|---|
| Sim | Runs show paused status; the v2 API lists paused runs and points ([release notes](https://github.com/simstudioai/sim/releases)) | **View Snapshot** on a log | Not documented for users | Evaluator block, with documented `0`/`NaN` caveats |
| Dify | The pause is part of Run History; external traces are nested from 1.19 | Implicit through the version list | Enterprise only, published version only | — (Annotations are an override, not a score) |
| LangGraph / LangSmith | Threads carry `interrupted` status; checkpoints are browsable in Studio | Checkpoint history, not graph code | LangSmith datasets, experiments and online evaluators (paid usage) | Any node can call an evaluator (application code) |
| Langflow | Explicit approved/rejected gate span in the same trace | Flow version history | Built in (1.14), but excludes flows that pause | — |

---

## 8. Practitioner signals (March 13 – December 13, 2026)

- **Pause/resume bugs are the most common class of Q4 issues** in both Dify and LangGraph. For Dify, five open or recent Human Input issues were filed between Sep 10 and Dec 13 (§4.6). For LangGraph, at least eight open interrupt, time-travel or checkpoint issues were filed between Aug 23 and Dec 13, including [#8693](https://github.com/langchain-ai/langgraph/issues/8693) (resume dict misclassified as an interrupt map, 7 comments), [#9749](https://github.com/langchain-ai/langgraph/issues/9749) (node retry reruns a completed `@task`, 12 comments) and [#10077](https://github.com/langchain-ai/langgraph/issues/10077) (PostgreSQL savers keep stale special-channel writes, 8 comments). *Inference:* durable HITL is maturing in all four systems at once, and the edges show up in multi-pause, parallel-pause, upgrade and time-travel paths.
- **Durability modes versus HITL payloads.** A LangChain forum user found that payloads persisted alongside an interrupt were reliable only with `durability="exit"`, which gives up progressive persistence ([forum](https://forum.langchain.com/t/persisting-hitl-payloads/2950), Feb 14 – Apr 20, 2026). An open issue reports that `durability="exit"` persists untracked values and unsanitized `Send` payloads on interrupt ([#10149](https://github.com/langchain-ai/langgraph/issues/10149), Dec 12).
- **Deep Agents praise and caveats.** The Wavect review rates the runtime as production-capable. It says an application is production-ready only after "identity, tenant isolation, tool permissions, sandbox, approvals, evaluation, budgets and recovery pass your own tests", and it warns about release cadence ([Wavect](https://wavect.io/blog/langchain-deep-agents-review/)). Feature requests point to approval UX: an approval policy file for fine-grained auto-approval ([deepagents #4844](https://github.com/langchain-ai/deepagents/issues/4844), Jul 18, 14 comments).
- **Choosing a durable engine for long coding agents.** On X, an operator wrote that after two months, Temporal-style replay and LangGraph checkpointers fit poorly with hour-long agents whose effects are shell commands and files. They reverted to marking crashed work as interrupted and verifying disk and git state before continuing ([@moji_ai_btc, Dec 13, 2026](https://x.com/moji_ai_btc/status/2132008944369602930); *anecdote*, low engagement).
- **Sim's licence is its most cited advantage.** Product Hunt and HN commenters single out Apache-2.0 and self-hosting. The HN launch is dated Dec 11, 2025, just outside the window ([HN](https://news.ycombinator.com/item?id=46234186)). Much third-party "comparison" content about Sim is published on Sim's own domains. Sim's release notes even record cleanup of "Sim-first rankings" and "stale Sim facts" in its own library ([releases](https://github.com/simstudioai/sim/releases)). Independent hands-on reviews of Sim's HITL were not found.
- **Dify self-host upgrades.** The vendor itself flags these as high-risk: the Weaviate staged upgrade, fail-closed tokens, MySQL isolation and Python 3.13 for source installs (§4.6–4.7). The paused-run-after-upgrade report [#48457](https://github.com/langgenius/dify/issues/48457) connects the upgrade path and the HITL path directly.

---

## 9. Unknowns and limits of this chapter

- **Dify draft-run resume.** Whether a debug run paused in the editor picks up draft edits saved during the pause is inferred from the code path that loads the draft `Workflow` row by ID. It was not tested.
- **Langflow resume source.** Whether resume always rebuilds from the checkpoint's `flow_payload` rather than the currently saved flow was not traced through `build_resumed_graph_and_get_order`.
- **Sim cached-output editing.** Whether Sim lets a user hand-edit a block's cached output before **Run from block**, comparable to Dify's Variable Inspector, is not documented.
- **LangSmith newer products.** Managed Agents, Engine and Fleet were listed on the pricing page on the snapshot date. They were not exercised here, and their maturity is unknown.
- **Issue status.** All issue counts and states are as of Dec 13, 2026. Several Dify and LangGraph issues were filed within 48 hours of the snapshot and have not been triaged.
- **Popularity numbers.** Star counts, PyPI downloads and commit counts measure attention and development activity, not production usage. No independent production-usage figures were found for any of the four.
