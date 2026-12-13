# From error to agent to shipped fix: the startup bug loop in December 2026

[Market survey](../README.md) · [Linear](../experience/linear.md) · [Software delivery](../blocks/software-delivery.md) · [Remote clients](../systems/remote-clients.md)

Researched 13 December 2026. This chapter follows one concrete bug from a developer's laptop to production and back. It follows the screens, controls and handoffs between Sentry, Linear, GitHub and Vercel. It also checks what Linear announced at Orbit on 9 December 2026 and what Sentry shipped in the same week, and separates what you can use today from what is only announced.

General Linear interaction design (keyboard grammar, triage, views, the agent session protocol up to November) is covered in the [Linear teardown](../experience/linear.md). This chapter covers only the issue-to-agent path.

**Source labels.**

- **[docs]**: current vendor documentation. It carries no date, so it describes behavior as of December 2026.
- **[changelog]**: a dated vendor release note.
- **[blog]**: a dated vendor post.
- **[repo]**: GitHub metadata read through the API on 13 December 2026.
- **[3p]**: third-party coverage.
- **[X]**: a post on X. These were found through a separate X sweep and are used as dated anecdotes, not as product facts.
- **Inference** and **Unknown** are marked inline.

---

## 1. What shipped and what is only announced

Both vendors announced a lot in early December, and their own pages do not always agree on status. The table records the label each primary source gives.

| Product | Vendor label (source) | Date | Plan | Cost model |
|---|---|---|---|---|
| Linear **Workbench** | "opt-in beta", enabled under Preferences → Workbench → Enable Workbench ([docs](https://linear.app/docs/workbench)); "Join the beta" ([page](https://linear.app/workbench)) | Announced 9 Dec ([X, @linear](https://x.com/linear/status/2130790323647631450)) | Chat "is included in your plan" ([docs](https://linear.app/docs/workbench)). Third-party coverage says all plans, Free included ([3p, OpenTools](https://opentools.ai/news/linear-ai-workbench-review-agent-pricing-beta-guide)) | Local runs use your own Codex or Claude Code subscription. Cloud runs use Linear AI credits |
| **Linear Code** (cloud coding agent) | No status label on the product or docs page ([page](https://linear.app/code); [docs](https://linear.app/docs/linear-cloud-coding-agent)) | Builds on June coding sessions | "available on all plans and requires AI credits" ([docs](https://linear.app/docs/linear-cloud-coding-agent)) | Model tokens at provider rates "with no markup", plus sandbox runtime billed in 5-minute blocks ([docs, AI credits](https://linear.app/docs/ai-credits)) |
| Linear **review agent** | No label on Linear's pages. One secondary source calls it beta ([3p, i10x](https://i10x.ai/news/linear-workbench-linear-code-review-agent-ai-credits-pricing)) | 9 Dec | Review interface on paid plans, but each review is charged separately | $0.98 Standard, $2.60 Deep (the default). Failed or canceled reviews are free. "Supports private repositories only" ([docs](https://linear.app/docs/review-agent)) |
| Linear **Signals** | No label. Coverage reports a waitlist ([3p, OpenTools](https://opentools.ai/news/linear-ai-workbench-review-agent-pricing-beta-guide)) | 9 Dec | Unknown | Unknown |
| Linear **Autopilot** | "Coming soon" ([releases page](https://linear.app/releases/2026)) | Not shipped | — | — |
| Linear **Documents** | Shipped ([changelog, 3 Dec](https://linear.app/changelog/2026-12-03-linear-documents)) | 3 Dec | — | — |
| Sentry **Seer Agent** | GA per Sentry's 8 Dec post ([Releasebot copy of the blog](https://releasebot.io/updates/sentry); [devfeed listing](https://devfeed.tech/articles/babysitting-the-software-factory-with-sentry-177376)). Sentry's own docs page still says "currently in open beta" ([docs, updated 8 Dec](https://docs.sentry.io/product/ai-in-sentry/seer/)) | Beta 28 Apr ([blog](https://blog.sentry.io/introducing-seer-agent/)), GA 8 Dec | Paid plans include "$5 in Seer credit each billing cycle" ([docs, pricing](https://docs.sentry.io/pricing/)) | Usage-based Seer credit, billed separately from PAYG |
| **`sentry local`** (Sentry CLI v4) | No beta label ([docs](https://cli.sentry.dev/commands/local/)) | `cli@4.0.0` tagged 4 Dec, announced 9 Dec, `cli@4.8.0` on 10 Dec ([repo releases](https://github.com/getsentry/toolkit/releases); [changelog](https://sentry.io/changelog/sentry-cli-4/)) | "No account needed" | Free. Source-available under FSL-1.1-Apache-2.0 |
| Vercel **Agent** (code review, investigations, chat) | "Public Beta on Enterprise and Pro plans" ([docs](https://vercel.com/docs/agent)) | — | Investigations also need Observability Plus ([docs](https://vercel.com/docs/agent/investigation)) | Provider tokens with no markup "plus the Vercel Token Rate of $0.25 per million tokens" |

Three status points matter for anyone reading launch coverage:

1. **Most of Orbit is not generally available yet.** Workbench is opt-in, Signals has no public access path on its page, and Autopilot is only announced. Linear's launch post listed all of them in one sentence ([X, @linear, 9 Dec](https://x.com/linear/status/2130790323647631450)), and several news write-ups repeated that framing.
2. **Seer Agent's status depends on which Sentry page you read.** The GA post and the docs page were both updated on 8 December and disagree.
3. **Linear's changelog does not list the Orbit products.** The only December entry is Documents (3 Dec). Workbench, Linear Code, the review agent and Signals are documented on product and docs pages and on the releases page, which links an "Orbit 2026 Product Keynote" video and gives no date ([releases page](https://linear.app/releases/2026)). The 9 December date comes from Linear's X post and dated news coverage ([3p, Sulat, 10 Dec](https://news.sulat.com/2026/12/10/linear-workbench/)).

---

## 2. The loop, step by step

The scenario: a small team runs a Next.js app on Vercel, tracks work in Linear, keeps code on GitHub and reports errors to Sentry. A checkout page throws in production.

### Step 0. Before production: errors on the laptop

**What happens.** Sentry CLI v4 adds `sentry local`. It runs a local receiver for the same SDK data that would normally go to sentry.io. `sentry local run --session web -- npm run dev` wraps the dev server and injects `SENTRY_SPOTLIGHT`, `SENTRY_TRACES_SAMPLE_RATE=1` and `SENTRY_RELEASE=sentry-cli-local` unless they are already set ([docs](https://cli.sentry.dev/commands/local/)). Output can be filtered with `-f error|transaction|log|ai` and emitted as NDJSON with `--format json`. A person can watch the same session in the hosted viewer at `local.sentry.dev`.

**Data ownership.** "No authentication required." With no DSN, events "flow **only** to the local server", and session data "stays in memory for the duration of the server; nothing is sent to sentry.io unless a DSN is configured." Named sessions keep up to 500 envelopes by default (configurable from 1 to 50,000) for three hours after closing ([docs](https://cli.sentry.dev/commands/local/)). Nothing is written to disk according to the docs. Inference: the hosted viewer at `local.sentry.dev` reads from `localhost:8969`, so a browser page served by Sentry displays data that stays on the machine.

**How an agent reads it.** Through the CLI, not MCP: "`sentry local` has no MCP server. Agents use the CLI and its JSON output instead." The documented pattern is to start a named session and have the agent run `sentry local event list web --json` ([migration guide](https://cli.sentry.dev/migrating-from-spotlight/)). Wes Bos recommended telling the agent to turn it on and watch, and a reply in his thread pointed out that it is not self-hosted Sentry ([X, @wesbos, 10 Dec](https://x.com/wesbos/status/2131026451948593355); anecdote).

**Failure and edge cases** ([migration guide](https://cli.sentry.dev/migrating-from-spotlight/)):

- App stdout and stderr pass through to the terminal but are not captured as logs unless you add `--capture-output`.
- `-f error` also returns `captureMessage` calls and Python logging records.
- Session replays and browser trace headers need a placeholder DSN.
- `run --timeout` exits with code 124, which matters when an agent runs it unattended.

### Step 1. Production: the error arrives

The Sentry SDK in the deployed app sends the exception to sentry.io, and Sentry groups it into an issue. Two parallel signals may fire at the same time:

- **A Sentry alert rule**, which can create a Linear issue directly (Step 3).
- **A Vercel anomaly alert**, if the team pays for Observability Plus. Vercel Agent investigates Medium and High alerts automatically when "Investigate anomalies automatically" is on. Low-severity alerts do not trigger it, and there is a manual **Investigate** button on the alert page. The agent "queries your logs and metrics around the time of the alert" and writes a summary on the alert page, with **Investigate Again** to rerun ([docs](https://vercel.com/docs/agent/investigation)). It is "read-only by default". Changes to Vercel resources require it to present "a scoped plan" and wait for approval ([docs](https://vercel.com/docs/agent)).

Inference: at this point the team has two AI investigations of the same incident in two dashboards, Sentry's on the code path and Vercel's on the platform, and neither page documents a link to the other.

### Step 2. Investigate inside Sentry with Seer

**Entry points.** Press `Cmd + /` or the **Ask Seer** button on any Sentry page, mention `@Sentry` in Slack, or press **Fix with Seer** on a Slack alert, which "kicks off the full Autofix workflow" ([blog, 28 Apr](https://blog.sentry.io/introducing-seer-agent/)). The Slack alert also shows **Resolve** and **Archive** ([blog, 2 Oct](https://blog.sentry.io/seer-mcp-cli-or-coding-agent/)).

**Autofix flow** ([docs, Autofix](https://docs.sentry.io/product/ai-in-sentry/seer/autofix/); [blog, 2 Oct](https://blog.sentry.io/seer-mcp-cli-or-coding-agent/)):

1. Click **Start Analysis**. Seer produces a root cause.
2. Seer produces a plan.
3. At the Code Generation step, choose **Create PR**, **Checkout locally**, or hand the plan to a coding agent. The handoff targets are Claude Agent (Claude Code), Cursor Cloud Agent and GitHub Copilot Cloud Agent. Handoff works only with GitHub repositories, and Linear is not a handoff target ([docs](https://docs.sentry.io/product/ai-in-sentry/seer/)). The agent receives the diagnosis "as a structured prompt" and runs in its own cloud environment, returning "a branch or draft PR".

**Automatic runs.** Automatic Autofix on new issues is **Enterprise only**. It triggers on issues with "10 or more events in the last 14 days and a sufficient fixability score", and project settings can stop it "after Root Cause", "after Plan" or "after PR Drafted" ([docs, Autofix](https://docs.sentry.io/product/ai-in-sentry/seer/autofix/)). Unknown: the docs do not say whether a human must approve before an automatic run opens a PR under the last setting.

**What Seer Agent adds at GA.** Sentry's 8 December post describes the agent cleaning up the issue stream (stale, low-impact and duplicate issues, prompted with "Show me the list first"), flagging noisy and duplicate alerts, and correlating a `ReadTimeout` spike with an overloaded LLM backend on an infrastructure dashboard. It also includes a case that was solved only after a teammate watched a session replay. On permissions, it says Seer "never borrows your full credentials", gets "a short-lived token that works only for your organization" for each action, and "will always ask first" if it needs more access ([blog text via Releasebot](https://releasebot.io/updates/sentry)). The docs list archiving issues and creating dashboards, monitors and alerts as actions ([docs](https://docs.sentry.io/product/ai-in-sentry/seer/)).

**Plan and access boundaries** ([docs](https://docs.sentry.io/product/ai-in-sentry/seer/)):

- Seer Agent is unavailable if Open Team Membership is turned off, because it "makes org-wide queries on your data, and does not have finer-grained access controls yet."
- Its Linear connection, announced 4 December, is **read-only** ("issues, projects, and comments"). Supabase, Datadog, Google Cloud and Grafana are also read-only context sources.

**Cost** ([docs, pricing](https://docs.sentry.io/pricing/); [docs, Seer budget](https://docs.sentry.io/pricing/quotas/manage-seer-budget.md)):

- $5 of credit per billing cycle on paid plans. The free Developer plan is not mentioned.
- Credit is listed at $0.01 per unit. Inference: one credit equals one cent.
- Auto-reload tops up when the balance is at or below $5.
- A daily limit pauses Seer "for the day" and resets at 00:00 UTC.
- Purchased credit expires 12 months after purchase. The pricing page words this two different ways.
- Root cause analysis, the issue fix and Seer Agent conversations all consume credit, billed "as its own monthly charge".

### Step 3. Sentry issue → Linear issue

This handoff has not changed in December. The new products sit on either side of it.

**Manual.** In the Sentry issue's right sidebar, choose **Create Linear issue**. Sentry pre-fills the description, and you set title, team, assignee and priority. **Link Linear issue** searches existing Linear issues "by ID or title" ([Linear docs](https://linear.app/docs/sentry); [Sentry docs](https://docs.sentry.io/organization/integrations/issue-tracking/linear/)).

**Automatic.** In a Sentry alert rule, choose "Linear" under "Select an action" and fill in team, assignee, label and priority in the **Linear Settings** modal. This works for issue, event and metric alerts ([Sentry docs](https://docs.sentry.io/organization/integrations/issue-tracking/linear/)). Linear sends issues created by integrations to the team's Triage inbox if the team uses triage ([Linear teardown §4](../experience/linear.md)).

**Sync is one-way in the direction that matters** ([Linear docs](https://linear.app/docs/sentry)):

- "When a Linear issue is completed, any linked Sentry issues will be automatically resolved."
- Reassigning in Linear updates the Sentry assignee only if both accounts use the same email.
- Neither vendor documents Sentry resolution moving the Linear issue.

**Hard limits** ([Linear docs](https://linear.app/docs/sentry); [Sentry docs](https://docs.sentry.io/organization/integrations/issue-tracking/linear/)):

- Private Linear teams "aren't supported".
- Self-hosted Sentry does not work.
- Only one Sentry organization can connect to a Linear workspace.
- Installing needs Sentry owner, manager or admin rights.

### Step 4. Linear issue → agent: four doors in December

From the issue, the team now has four ways to send the work to an agent. They differ in where code runs, who pays, and who owns the session.

**Door A: Build → Workbench, local.**

- *Setup.* Install the Linear desktop app "on the computer where you want the agent to run". In Workbench, open **…** → **Local agent settings** → **Sign in** for Codex or Claude Code → **Add folder**.
- *Starting a run.* Click **Build** on the issue, or go to **Workbench → New chat… → Code**, choose **Local**, then pick the device and repository. Attach issues with `@` and an ID or title, or with **+ → Context**.
- *Billing and limits.* The run uses "your existing subscription", "Your provider's limits and charges still apply", and those subscriptions "don't apply to cloud coding."
- *Interruptions.* "Local coding pauses when your computer goes to sleep. When it wakes, the agent reconnects and resumes." A local chat can be started from the Linear mobile app, but the agent still runs on the computer.

Source for Door A: [docs, Workbench](https://linear.app/docs/workbench).

**Door B: Build → Workbench, cloud.**

- *Agents.* Choose Linear Code, or "Bring Codex, Cursor, Devin, or an agent you built" ([page](https://linear.app/workbench)). Cloud runs continue "even when your computer is off".
- *Preview.* Linear Code can show a live preview once a development server is configured with a start command, working directory and port. The command "must keep running in the foreground". Open it from **Preview** in the conversation header ([docs](https://linear.app/docs/linear-cloud-coding-agent)).
- *Pull request.* The agent opens a draft PR when asked.
- *Sandbox pricing.* Runtime is billed per 5 minutes: Small (1 vCPU, 8 GB) $0.03125, Medium $0.0625, Large $0.125, XL (8 vCPU, 64 GB) $0.25 ([docs, AI credits](https://linear.app/docs/ai-credits)). This replaced the flat "$0.25 per 20-minute block" announced in August ([changelog, 20 Aug](https://linear.app/changelog/2026-08-20-coding-environments)).
- *Bring your own key.* Model usage goes to the provider, but "Sandbox runtime still uses Linear AI credits" ([docs, AI credits](https://linear.app/docs/ai-credits)).
- *Funding.* Credits are an opt-in, prepaid, workspace-wide dollar balance: a $10 minimum top-up, a $50 minimum auto-reload, admin-only purchase, and 12-month expiry. At zero, features "will not be able to begin new work", and an agent already working "can finish its current turn" ([docs, AI credits](https://linear.app/docs/ai-credits); [docs, Workbench](https://linear.app/docs/workbench)).

**Door C: open in an external coding tool.**

- *What it does.* Since 26 February, an issue opens in Claude Code, Codex, Conductor, Cursor, GitHub Copilot, OpenCode, Replit, v0 or Zed "with a prefilled prompt" containing "the issue ID and all relevant context: description, comments, updates, linked references, and images". Prompt templates can add standing instructions ([changelog, 26 Feb](https://linear.app/changelog/2026-02-26-deeplink-to-ai-coding-tools)). T3 Code was added later, on a date we could not see ([changelog index](https://linear.app/changelog)).
- *Controls.* `Cmd Option .` launches the last-used tool, `W` then `O` picks from enabled tools, or click the button next to the issue identifier.
- *Settings.* Tools are chosen under Settings → Account → Code & reviews → External tools. That page also allows "custom links to open issues in any tool that accepts a URL, and custom scripts to run a local command with issue context." Terminal tools need the desktop app ([docs](https://linear.app/docs/code-and-reviews)).

**Door D: delegate.** Assign the issue to an agent app (Cursor, Codex, Devin and others). The agent becomes the `delegate` and a human stays the assignee. See the [Linear teardown §9](../experience/linear.md).

**Ownership and privacy differ by door.**

- **Doors A and B.** A coding chat started with **Build** "is private even when the issue is shared", and cloud coding "is private by default" ([docs, Workbench](https://linear.app/docs/workbench)). In June, Linear described coding sessions as belonging "to the organisation rather than to the person who started it" ([Linear teardown §9.3](../experience/linear.md)). Unknown: whether a private Workbench chat stays visible to admins, or to the team after its starter leaves.
- **Door C.** The session lives in the external tool, and Linear keeps only the issue.
- **Stopping a run.** We found no documented stop or cancel control for a Workbench run. The chat menu offers **Pin**, **Snooze** (`Shift H`), **Mark as done**, **Archive** and **Move to project**. Workbench marketing says you can "take over in the terminal" ([page](https://linear.app/workbench); [docs](https://linear.app/docs/workbench)). Unknown whether **Snooze** or **Archive** stops compute.

### Step 5. Branch, PR, preview

**Branch and status automation** ([docs](https://linear.app/docs/github)):

- *Branch name.* `Cmd/Ctrl Shift .` copies a branch name containing the issue ID.
- *Closing words.* `Fixes ENG-123` and the other closing words (close, resolve, complete, implement and their variants) link the PR and mark it as closing.
- *Non-closing words.* `ref`, `part of` and `towards` link without closing. `Ignore ENG-123` opts out.
- *Status rules.* These are set per team under Team settings → Issues → Rules → Pull request and commit automations. By default an issue moves to "In Progress" when a PR opens and to "Done" when it merges. If several PRs are linked, the status changes only "when the final linked PR moves to the required state".
- *Ready for merge.* The "Ready for merge" rule fires only if GitHub has review or check requirements.

**Preview** ([docs](https://vercel.com/docs/deployments/environments)):

- *URLs.* Vercel builds a preview for every push to a non-production branch and every PR. Each preview gets a **branch URL** that always points to the latest commit on the branch, and a **commit URL** for that exact deployment. Links appear as PR comments.
- *Linear.* Linear detects Vercel's comments and shows them as preview links on the issue ([docs](https://linear.app/docs/github)).
- *Protection.* New projects start with Standard Protection and Vercel Authentication, so a visitor needs a Vercel login with project access unless someone sends a **Shareable Link**.
- *Two kinds of preview.* After Orbit, an issue can show both a Linear Code live preview of the agent's sandbox and a Vercel preview of the pushed branch. These are different builds in different environments. Inference: a customer-facing teammate opening "the preview" may need to know which one they are looking at, and the Vercel one may sit behind a login wall.

**GitHub-native alternative.** Copilot's cloud agent starts from an issue, a PR, the **Agents** tab or github.com/copilot. It works on "one branch at a time" and opens "one pull request per task". Sessions on GitHub Actions stop after 59 minutes, and it works only on GitHub-hosted repositories. Without write access, the session is read-only ([docs](https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent)).

### Step 6. Review

By December up to four automated reviewers can comment on the same PR:

- **Linear's review agent** looks for changes that conflict with "product expectations, past decisions, or work happening elsewhere in your workspace". It is turned on at Settings → Reviews → **Review agent** → **Review pull requests** ([docs](https://linear.app/docs/review-agent)).
- **Vercel Agent Code Review** checks GitHub PRs "for security vulnerabilities, logic errors, and performance issues" ([docs](https://vercel.com/docs/agent)).
- **Seer** can iterate on PRs it opened through the GitHub-only **Auto-Iterate on PRs** setting ([docs, Autofix](https://docs.sentry.io/product/ai-in-sentry/seer/autofix/)).
- **Copilot or another review bot** may also be installed.

Each is billed separately: per review at Linear, per token at Vercel, and from the Seer credit balance at Sentry. Inference: on a small team, the cost and noise of overlapping reviewers is a real trade-off, and none of the vendors' docs addresses deduplication across them.

The strongest evidence about review as a control comes from Linear itself. Its own share of PRs merged with no second human reviewer rose from about 1–4% in the first half of 2026 to 53% in October. Auth, infrastructure and deploy configuration still require a human ([Linear teardown §9.4](../experience/linear.md)).

### Step 7. Merge, deploy, verify

1. **Merge.** The PR merges, Linear moves the issue to Done, and the linked Sentry issue is "automatically resolved" ([docs](https://linear.app/docs/sentry)).
2. **Deploy.** Vercel builds production from the production branch. A preview can also be promoted with **Promote to Production**, which rebuilds with production environment variables ([docs](https://vercel.com/docs/deployments/environments)).
3. **Verify.** If the error comes back after Sentry marked it resolved, Sentry treats it as a regression. Inference: with Linear's defaults, the Sentry issue is resolved when the PR merges, which can be before the deploy finishes or before the fix has met real traffic. Sentry's CLI offers a release-scoped alternative, `sentry issue resolve FRONT-ABC --in @next` ([blog, 2 Oct](https://blog.sentry.io/seer-mcp-cli-or-coding-agent/)). The integration docs do not say whether Linear-triggered resolution is release-scoped. Unknown.

**Recovery when the fix is wrong** ([docs, instant rollback](https://vercel.com/docs/instant-rollback)):

- *Rolling back.* **Instant Rollback** on the production deployment tile points domains back to an earlier deployment "instantaneous[ly]". Hobby can roll back only to the previous deployment. Pro and Enterprise can choose any earlier production deployment.
- *Side effect.* "After a rollback, Vercel turns off auto-assignment of production domains", so the next merge builds but does not go live.
- *Restoring normal deploys.* Use **Manage** → select deployment → **Confirm**, or `vercel promote <id>`. Either one turns auto-assignment back on.
- *Other limits.* Environment variables are not rolled back. Only one rollback or promotion can run per project at a time (the API returns `409 Conflict`). A deployment removed by retention can no longer be a rollback target.

Inference: a team whose agent opens a follow-up fix after a rollback can merge it and see Linear show Done while production still serves the rolled-back build.

---

## 3. Where the loop breaks

Failure points found in documentation, ordered by where they occur:

| Stage | Failure | Evidence |
|---|---|---|
| Laptop | Agent sees no logs because stdout isn't captured without `--capture-output` | [docs](https://cli.sentry.dev/migrating-from-spotlight/) |
| Laptop | Spotlight's MCP server is gone, so agent setups that used it must switch to CLI JSON | [docs](https://cli.sentry.dev/migrating-from-spotlight/); [Spotlight README](https://github.com/getsentry/spotlight) |
| Sentry | Seer Agent unavailable with closed team membership. No fine-grained access control | [docs](https://docs.sentry.io/product/ai-in-sentry/seer/) |
| Sentry | Daily Seer limit pauses all Seer work until 00:00 UTC | [docs](https://docs.sentry.io/pricing/quotas/manage-seer-budget.md) |
| Sentry → Linear | Private Linear teams can't receive Sentry issues. Self-hosted Sentry is unsupported | [docs](https://docs.sentry.io/organization/integrations/issue-tracking/linear/) |
| Linear → agent | Local agent pauses when the laptop sleeps | [docs](https://linear.app/docs/workbench) |
| Linear → agent | Consumer subscriptions don't cover cloud runs. BYOK still pays Linear for sandbox | [docs](https://linear.app/docs/ai-credits) |
| Linear → agent | No documented stop control for Workbench runs | [docs](https://linear.app/docs/workbench) |
| Linear → agent | Zero credit balance blocks new cloud work | [docs](https://linear.app/docs/ai-credits) |
| Review | Linear review agent works on private repositories only | [docs](https://linear.app/docs/review-agent) |
| PR → status | Multi-PR issues stay open until the last PR merges | [docs](https://linear.app/docs/github) |
| Preview | Vercel previews require a Vercel login by default | [docs](https://vercel.com/docs/deployments/environments) |
| Ship | Sentry resolves on Linear completion, which may come before deploy (inference) | [docs](https://linear.app/docs/sentry) |
| Rollback | Auto-assignment off after rollback, so merged fixes don't go live | [docs](https://vercel.com/docs/instant-rollback) |

---

## 4. Displaced scripts and workflows

New built-in paths in December displaced several user-built or earlier paths.

**Custom "send to agent" scripts in Linear.** Linear's Code & reviews settings still support "custom scripts to run a local command with issue context" ([docs](https://linear.app/docs/code-and-reviews)). On 12 December one user reported that a custom "send ticket to agent" script lost its visible button. The issue menu now defaulted to Linear's **Build** actions, and the script was reachable only by keyboard shortcut ([X, @NickyHajal, 12 Dec](https://x.com/NickyHajal/status/2131793737323892807); anecdote, 0 likes, unverified). Linear's docs and the Workbench FAQ both present **Build** as the way to start coding from an issue ([docs](https://linear.app/docs/linear-cloud-coding-agent)). Unknown: whether the external-tool button was removed, moved or just ranked lower. The documented shortcuts (`Cmd Option .`, `W O`) remain in the February changelog.

**Spotlight → `sentry local`.** Spotlight's README now says it "has moved to `sentry local` in Sentry CLI v4" and that "Spotlight 4.x gets no more updates" ([repo](https://github.com/getsentry/spotlight)). Three changes come with the move ([migration guide](https://cli.sentry.dev/migrating-from-spotlight/)):

- **Viewer.** The desktop app and `localhost:8969` UI give way to the hosted viewer, although the receiver keeps port 8969.
- **Agent access.** The MCP server is gone, and agents use CLI JSON instead.
- **License.** The standalone Spotlight repository's `LICENSE` is Apache 2.0. The CLI now lives in `getsentry/toolkit` under FSL-1.1-Apache-2.0, which converts each release to Apache 2.0 after two years ([repo LICENSE](https://github.com/getsentry/toolkit/blob/main/LICENSE.md)).

Activity in `getsentry/toolkit` on 13 December: 991 stars, 196 forks, 504 open issues, last push 12 December, and nine CLI releases between 4 and 10 December. The old `getsentry/cli` repository was archived on 23 October ([repo](https://github.com/getsentry/toolkit)). Open toolkit issues from November and December show Sentry moving the MCP server onto the same command surface as the CLI, for example "Make the command surface the default and delete the MCP catalog" ([#1911](https://github.com/getsentry/toolkit/issues/1911)) and "Add a permission class and an MCP exposure to every CLI command" ([#1880](https://github.com/getsentry/toolkit/issues/1880)).

**`sentry-cli` → `sentry`.** CLI v4 is "a ground-up rewrite ... now in TypeScript, and the command is just `sentry`". The post warns that "v4 has breaking changes" and links a v3 migration guide ([changelog, 9 Dec](https://sentry.io/changelog/sentry-cli-4/)). Inference: CI scripts that upload releases or source maps with the old binary need checking before they upgrade. We did not read the v3 migration guide.

**Flat sandbox price → tiered runtime.** Linear's August price of $0.25 per 20 minutes has been replaced by four machine sizes billed per 5 minutes ([docs, AI credits](https://linear.app/docs/ai-credits)). Arithmetic: the old rate was $0.0125 per minute. Small now costs $0.00625 per minute, half the old rate, and XL costs $0.05 per minute, four times the old rate.

---

## 5. What practitioners said

Most posts are from the four days after Orbit. They are anecdotes, and engagement counts are snapshots.

**Dissent.**

- *Subscriptions.* A reply to the Orbit post called it useless if he cannot use his own model subscriptions, contrasting a claimed ~$10k bill with ~$200 a month ([X, @tobias_poertner, 10 Dec](https://x.com/tobias_poertner/status/2130949347441508536)). Linear answered the next day that local agents in Workbench run "on subscriptions you already pay for" ([X, @linear, 11 Dec](https://x.com/linear/status/2131410699670962434)). The documented limit stands: subscriptions cover local runs only, and the laptop must stay awake.
- *Bloat.* A long-time user said Linear was good "when the product did little" and called the additions a bloated mess ([X, @pushonfridays, 12 Dec](https://x.com/pushonfridays/status/2131721997470093569); 5 likes). The displaced-script report above came as a reply agreeing with this.
- *Skipped steps.* A widely shared post argued that vibe-coded apps skip Docker, CI and staging and go from GitHub straight to Vercel "Deploy to Production" ([X, @cheaf25master, 13 Nov](https://x.com/cheaf25master/status/2121219017885327638); 838 likes). Inference: the loop in §2 assumes a team uses previews and review rules, and these posts suggest many do not.
- *Signal quality, from inside Sentry.* Sentry's own GA post concedes that "agents can't really discern good signal from bad signal" and argues for narrow, high-quality triggers over pointing agents at every alert ([blog via Releasebot, 8 Dec](https://releasebot.io/updates/sentry)). Sentry's co-founder described asking an agent to search errors, feedback and traces for bugs that would otherwise be missed, and said this is not an automatic factory ([X, @zeeg, 12 Dec](https://x.com/zeeg/status/2131560069447950566); vendor staff).

**Praise.**

- A multi-year Linear user praised keyboard-first use and filter views that work "like SQL selects", and asked the founders to leave the core alone ([X, @alex_n_kahn, 11 Dec](https://x.com/alex_n_kahn/status/2131493365208514978)). That is praise for the old surface, not the new one.
- Wes Bos's `sentry local` post drew 642 likes and 621 bookmarks within days ([X, @wesbos, 10 Dec](https://x.com/wesbos/status/2131026451948593355)). It is the most-saved practitioner post on this loop that we found.

**Little discussion elsewhere.** The only Hacker News submission of Linear's release page, "The New Linear", had 2 points and 1 comment two days after launch, and the comment was praise from someone building a similar tool ([HN](https://news.ycombinator.com/item?id=50839412)). We found no Reddit threads about Workbench. Linear's March "Issue tracking is dead" thread drew 45 points and 24 comments ([Linear teardown §13](../experience/linear.md)).

**Vendor framing to weigh against this.** Vercel's CEO described agents shipping feature-flagged code, verifying on push, then watching metrics through CLI commands ([X, @rauchg, 14 Nov](https://x.com/rauchg/status/2121711321347715093)). That is a vendor vision, not a measured workflow.

---

## 6. Patterns across vendors

These are descriptive observations, not recommendations.

1. **Every vendor now hosts an agent at its own step of the loop.** Sentry hosts one at the error, Vercel at the alert and the PR, Linear at the issue and the PR, and GitHub at the issue and the branch. Each has its own credit balance, review surface and permission model. Seer can hand off to Claude, Cursor or Copilot but not to Linear, and Linear can read Sentry through coding sessions but Seer can only read Linear.
2. **Two billing models compete for the same task.** Consumer subscriptions (Claude Code, Codex) bound to a local machine sit beside per-token, per-sandbox and per-review credits in the cloud. Linear's Workbench is the first place we found that offers both models from one button, and the choice decides whether the run survives a closed laptop lid.
3. **Status changes trigger other status changes across products, with no check on production.** Merge moves Linear to Done, Done resolves Sentry, and rollback silently freezes production. None of these links checks whether the fix reached users.
4. **Local developer data stays local, while production data feeds agents org-wide.** `sentry local` keeps data in memory with no account. Seer Agent queries the whole organization without fine-grained controls.

## 7. Unknowns

- **Signals.** Data sources beyond "support and sales channels", access path, and price.
- **Autopilot.** Scope and date.
- **Workbench runs.** Stop or cancel semantics. Whether **Snooze** or **Archive** halts compute. Admin visibility of private Build chats. How local diffs become PRs.
- **Seer Agent.** Which status is correct, GA (blog) or open beta (docs). Whether automatic Autofix can open a PR without human approval.
- **Sentry resolution from Linear.** Whether resolution triggered by Linear completion is tied to a release.
- **Linear review agent.** A source date for its "beta" status, which only secondary coverage gives.
- **The displaced script.** Whether Linear moved the external-tool button as a deliberate change. Only a single anecdote supports it.
