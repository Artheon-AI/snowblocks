# Published practice

[All studies](../README.md) · Read 26 December 2026

What teams and studies say about instructions for agents, checks, CI and read me files. Each section gives facts first, then **our reading**, which is judgment. Most studies are preprints on small, public tasks. Company posts describe one company and may sell something.

## 1. Instruction files

**What the vendors say**

- Anthropic: under [200 lines per file](https://code.claude.com/docs/en/memory). Leave out what the agent [can find and would look for](https://code.claude.com/docs/en/best-practices), such as the file layout. Rules without exceptions belong in hooks or checks.
- OpenAI: a [short, accurate file](https://developers.openai.com/codex/learn/best-practices) beats a long, vague one. Add a rule after a repeated mistake. Codex stops adding files at [32 KiB together](https://learn.chatgpt.com/docs/agent-configuration/agents-md).
- The [AGENTS.md project](https://agents.md) prescribes no sections. The file closest to the edited code wins, and agents run the checks it lists.
- An OpenAI team that writes no code by hand tried one big file, and it failed. It now keeps [about 100 lines as a table of contents](https://openai.com/index/harness-engineering/) and the knowledge in `docs/` (11 February 2026).

**What was measured**

| Study | Result |
| --- | --- |
| [ETH Zurich, 138 tasks in 12 repositories](https://arxiv.org/abs/2602.11988) (v3, 29 September 2026) | Files written by developers: +2.4% solved, not significant, and up to 19% more cost. Generated files: no gain, 20 to 23% more cost. Instructions are followed. Overviews of the repository do not help. Length made no difference; the files averaged 641 words. |
| [124 pull requests, 10 repositories](https://arxiv.org/abs/2601.20404) (v2, 30 March 2026) | With the file, median time was 29% lower and output 17% smaller. |
| [1,650 Claude Code sessions](https://arxiv.org/abs/2605.10039) (11 May 2026) | File size, position and splitting had no detectable effect on obeying one trivial rule. |
| [500 instructions at once](https://arxiv.org/abs/2507.11538) (15 July 2025) | The best model followed 68%. Earlier ones were favoured. |
| [Vercel, new Next.js APIs](https://vercel.com/blog/agents-md-outperforms-skills-in-our-agent-evals) (27 January 2026) | A skill was not opened in 56% of cases. Naming it in AGENTS.md raised success from 53% to 79%. An 8 KB index in the file reached 100%. |
| [82 tasks, one file against a root with pointers](https://arxiv.org/abs/2606.11543) (10 June 2026) | Pointers: 4.1% more passed. Weaker where exact formats or limits decide. |
| [Reading long documents](https://arxiv.org/abs/2607.17598) (20 July 2026) | One level of pointers is enough. A second never helped. |

**Where they disagree.** Vendors say long files are obeyed less. The two studies that looked at length found no effect, but the largest file tried had [500 lines](https://arxiv.org/abs/2605.10039), and one rule is not thirty. Two studies also contradict each other on cost.

**One file or several.** Claude Code loads nested files [when it reads there](https://code.claude.com/docs/en/large-codebases). Codex reads only [from the root to the folder it started in](https://learn.chatgpt.com/docs/agent-configuration/agents-md). Imports [save no context](https://code.claude.com/docs/en/memory). n8n's whole file has [238 words](https://github.com/n8n-io/n8n/blob/9afb6e50e2a942f10a6cd2a9fb1f402a9c0e50fd/AGENTS.md) and leaves mechanical rules to linters. Immich's has [328](https://github.com/immich-app/immich/blob/18a49e627ffde727216f720b693f501db71f21a5/AGENTS.md) and tells agents to read the file of each folder.

**Our reading**

- The case for a short file is attention, upkeep and cost. No study proves better code.
- Keep commands, traps, decisions and pointers. Drop overviews and rules that a check already explains when it fails.
- A pointer must name the moment to open it. One level only.

## 2. Verification by agents

**During the work**

- Agents need [something that passes or fails](https://code.claude.com/docs/en/best-practices), and should show the output as evidence.
- An agent that knew which tests a change touches broke [70% fewer tests](https://arxiv.org/abs/2603.17973). Telling it to work test-first without that made things worse, 9.9% against 6.1%. Small open models, 19 March 2026.
- Fowler's site compared test-first and ordinary sessions. Test-first took [about three times the tokens or more](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html) and showed no better tests or design. Few sessions.
- For repair loops, [three to four rounds](https://arxiv.org/abs/2607.05197) bring most of the gain (6 July 2026).

**Tests written by agents**

- Telling four models to write more or fewer tests changed solved tasks by [0 to 13 of 500](https://arxiv.org/abs/2602.07900), not significant, while cost differed a lot for three (v3, 9 November 2026). This says nothing about regressions months later.
- In 1.2 million commits, agents changed tests in [23% of commits against 13%](https://arxiv.org/abs/2602.00409) for others, and added mocks more often, 36% against 26% (30 January 2026).

**At the end, and in the browser**

- Anthropic first let an evaluator judge every sprint through a browser. With a stronger model it moved to [one pass at the end](https://www.anthropic.com/engineering/harness-design-long-running-apps). It pays when a task is beyond what the model does reliably alone (24 March 2026). It found real faults in the running apps.
- In 90 builds of one app, a browser testing tool cost [42 to 68% more](https://arxiv.org/abs/2607.02436) without better function. More reasoning effort did help (5 September 2026).

**Reviewers**

- A fresh reviewer helps because it [has not seen the reasoning](https://code.claude.com/docs/en/best-practices). Asked for problems, it always finds some, and fixing all of them adds needless layers and tests.
- GitHub: two model families found [66.2% of critical bugs against 61.3%](https://github.blog/ai-and-ml/github-copilot/more-agents-fewer-blind-spots-inside-github-copilot-code-review/) for the best single one at the same price. Repeats fade after the third run (30 November 2026).
- 1,800 reviews: Claude is lenient, GPT and Gemini strict but [quick to reject good code](https://arxiv.org/abs/2611.33639). High effort was not shown better than medium. No setting was a reliable gate (6 December 2026).
- One clean review beat [every version with more rounds](https://arxiv.org/abs/2603.16244). Later rounds invented findings: 62% more false alarms. 30 documents with planted errors, not only code (17 March 2026).
- Cloudflare sorts by risk: [two agents for up to 10 lines, seven or more for large or sensitive changes](https://blog.cloudflare.com/ai-code-review), with a judge that drops weak findings (20 April 2026).

**Where they disagree.** OpenAI's team repeats reviews [until all reviewers are satisfied](https://openai.com/index/harness-engineering/). The measurements favour one round.

**Our reading**

- In each step: lint, types and the tests of the change. Whole suites and use of the app once at the end.
- Open the browser for what people see, or when a task is new for the model.
- Reviewers from several providers in parallel, one judge, one round of fixes, then a look only at the fixes.
- Test where losing data, access or an answer would hurt. Prefer the real thing over a mock.

## 3. CI on trunk with few people

**Before or after the merge**

- OpenAI's team keeps [minimal blocking gates](https://openai.com/index/harness-engineering/) and often reruns a flaky test: "corrections are cheap, and waiting is expensive". It adds that this would be irresponsible at low throughput.
- exe.dev argues the reverse: agents forget, so [every test runs before the merge](https://blog.exe.dev/replace-your-ci), in one script that agents can also run without merging (7 June 2026).
- Trunk-based development: small teams may push to trunk if each runs [the full build first and it is fast](https://trunkbaseddevelopment.com/committing-straight-to-the-trunk/). One minute is fast, ten is slow. Three or four people may repair instead of revert.

**Merge queues**

- Mergify sells one and still calls it [optional below about fifteen engineers](https://mergify.com/blog/state-of-merge-queues-2026). With two to five, a green change broke main once in about 130 merges (27 July 2026).
- GitHub's queue is available to [public repositories of an organization](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) and aims at many merges a day by many people.

**Local checks as proof**

- 37signals moved CI [back to developer machines](https://world.hey.com/dhh/we-re-moving-continuous-integration-back-to-developer-machines-3ac6c611) (29 April 2024). [gh-signoff](https://github.com/basecamp/gh-signoff) marks a commit green after a local run.
- Modern Treasury runs the same checks locally, for people and agents, and [keeps the cloud run](https://moderntreasury.com/journal/reducing-feedback-latency-with-local-ci-for-developers-and-ai-agents) because machines differ from servers (30 June 2026).

**Speed and flaky tests**

- Anthropic runs [only the tests a change affects](https://claude.com/blog/agentic-coding-is-straining-ci-heres-how-we-scaled-test-impact-analysis-at-anthropic) (14 September 2026). Linear moved to faster machines and cut repeated setup, and pull requests still wait [about five minutes](https://linear.app/now/ci-bottleneck-reworked) (21 September 2026).
- A required workflow skipped by a path filter [blocks the merge](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/collaborating-on-repositories-with-code-quality-features/troubleshooting-required-status-checks). A skipped job counts as passed.
- At Google, [84% of changes from pass to fail](https://testing.googleblog.com/2016/05/flaky-tests-at-google-and-how-we.html) involved a flaky test (May 2016). People then ignore real failures.
- GitLab parks a flaky test for [at most a week, twice](https://handbook.gitlab.com/handbook/engineering/testing/quarantine-process/). Then it is deleted or moved to a lower level (8 December 2026). Fowler: quarantine [with a limit](https://martinfowler.com/articles/nonDeterminism.html), such as eight tests.

**Our reading**

- For one person: the full local run on the exact commit is the gate. One Linux job covers what a Mac cannot show. No merge queue.
- Whether that job runs before or after the merge is open. Published advice fits both, if somebody repairs trunk next.
- A flaky test that no product fault explains is fixed the same day, moved to a lower level or deleted.

## 4. Read me files

We counted 14 projects on their default branch. The count leaves out code blocks, badges, pictures and link addresses.

[Umami](https://github.com/umami-software/umami/blob/71b7be542490e6b7b342e4cf6873af592fbc1833/README.md) 230, [Immich](https://github.com/immich-app/immich/blob/18a49e627ffde727216f720b693f501db71f21a5/README.md) 255, [Zed](https://github.com/zed-industries/zed/blob/653d9b9fb1201edc55902db5996e190e260f720c/README.md) 281, [Tailscale](https://github.com/tailscale/tailscale/blob/b3c6c81757947c70eb17104a2c5403dfbf3580a5/README.md) 312, [Twenty](https://github.com/twentyhq/twenty/blob/f5b9b753230566e69a96720022de68c44e2c4b96/README.md) 320, [n8n](https://github.com/n8n-io/n8n/blob/9afb6e50e2a942f10a6cd2a9fb1f402a9c0e50fd/README.md) 441, [uv](https://github.com/astral-sh/uv/blob/26bb5c78b06c26b55bf29f766eeb5ab703ad0f1d/README.md) 617, [Vaultwarden](https://github.com/dani-garcia/vaultwarden/blob/7a10c27a9591567906f90071b7bf0f6370a3a64f/README.md) 617, [Coolify](https://github.com/coollabsio/coolify/blob/e3e8348ef09fa51fa2ab730847435c3d0d8c5875/README.md) 691, [PocketBase](https://github.com/pocketbase/pocketbase/blob/7f2773ec234b62d0b80ca47c508397cb3d0da3ea/README.md) 729, [Documenso](https://github.com/documenso/documenso/blob/1af80278910157ec04783552cfeafd2ce017fbad/README.md) 777, [Postiz](https://github.com/gitroomhq/postiz-app/blob/aaa3f5566e93981aeb57de89ee4e128dd694e443/README.md) 793, [Caddy](https://github.com/caddyserver/caddy/blob/5d7ae8cad6598afddddab8fe68dcae058d67b0d6/README.md) 1,197, [Plausible](https://github.com/plausible/analytics/blob/d763379c577ae33cad7c6fd57d3fa9d28d07468e/README.md) 1,517.

- The median is **617 words**. [Ours at `a31701df`](https://github.com/Artheon-AI/snowblocks/blob/a31701df/README.md) has 9,733 by the same count, 16 times as many.
- The usual order: one sentence, a picture, what it does, one way to start, links to the documentation, contributing, license.
- None explains its screens one by one. That lives in the documentation.
- Zed, Twenty, Immich and n8n only link to the setup for developers. Ten of the 14 have a `CONTRIBUTING.md` at the root.

**Our reading.** About 400 to 600 words for someone who wants to know what this is and try it. Development, operation and each feature go to `docs/`.
