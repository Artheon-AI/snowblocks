# Can an agent map a product well enough to answer questions later?

[Study](README.md) · 17 December 2026

A designer working offline might ask where can a member export users. What happens after they save an empty form? Which screens did the mapper never reach, and why? This chapter covers public tools and research that explore a web app on their own and leave an artifact that can answer those questions. It leaves out general browser drivers, and the journey capture and media covered in other chapters.

**The strongest documentation example in this group is Explorbot.** It separates visible support from hypotheses and accounts for skipped pages. Its own example also illustrates the limit. A search box is offered as proof of search capability. It cannot prove which records are returned. The [worked output](https://github.com/testomatio/explorbot/blob/cc091e94762eced12fd221f9be57d57766a46473/docs/doc-collection/basics.md#L121-L142) and [independent artifact checks](offline-test.md) show why a control, a transition and a verified result deserve separate counts.

## Four alternatives with inspectable output

The four entries below point to pinned source or examples. We did not run any of them. Star counts were taken on 17 December 2026 and say little about quality. The small repositories have little public star activity. Actual usage is unknown.

| Project (pinned) | What explores | Artifact a later reader gets | How it decides “same state” | License, activity |
| --- | --- | --- | --- | --- |
| [Explorbot doc collector](https://github.com/testomatio/explorbot/blob/cc091e94762eced12fd221f9be57d57766a46473/docs/doc-collection/basics.md) | An LLM researcher crawls same-origin pages. [Interactive mode](https://github.com/testomatio/explorbot/blob/cc091e94762eced12fd221f9be57d57766a46473/docs/doc-collection/interactive-mode.md) clicks tabs and up to three primary actions per page | `index.md` with run stats, `state-diagram.mmd`, one page file each with *Purpose*, *User Can* (each with proof and a screenshot), *User Might* (signal only), *Navigation* and *State Transitions*, plus the skipped pages with reasons | IDs and UUIDs collapse into one URL template. A page whose ARIA role tree (without text) is ≥90% similar to a documented page is skipped as a [template clone](https://github.com/testomatio/explorbot/blob/cc091e94762eced12fd221f9be57d57766a46473/docs/doc-collection/crawling.md) | [Elastic License 2.0](https://github.com/testomatio/explorbot/blob/cc091e94762eced12fd221f9be57d57766a46473/LICENSE) (source-available, not OSI). 119 stars, v0.7.3 on 16 Dec 2026, Bun/CodeceptJS/Playwright/Vercel AI SDK |
| [Playwright FieldKit](https://github.com/AgentTooling/playwright-fieldkit/blob/eed19972c5e6622d3529356abbf7f9a2d885ba64/.agents/skills/pw-playwright-fieldkit/references/workflows/pw-explore-site.md) (agent skill) | Deterministic `crawl.mjs`: breadth-first links seeded from `sitemap.xml`/`robots.txt`, with optional SPA click discovery. The agent only reads the report | `report.md` with eight sections (problems, site map, forms and widgets, possibly gated features, performance and others). [`compare.mjs`](https://github.com/AgentTooling/playwright-fieldkit/blob/eed19972c5e6622d3529356abbf7f9a2d885ba64/.agents/skills/pw-playwright-fieldkit/references/workflows/pw-discover-features.md) compares a signed-out crawl with a signed-in or per-role crawl | By URL. No layout-level deduplication | MIT. 1 star, created Jul 2026, last push 12 Dec 2026 |
| [nandcello `setup-verification`](https://github.com/nandcello/skills/blob/5aba8d472970f021a207e73ed8642dd22d918a14/skills/setup-verification/references/app-map.md) (agent skill) | The agent traces source code and the running app by hand. It is an instruction set, not a crawler | [`app-flows.json`](https://github.com/nandcello/skills/blob/5aba8d472970f021a207e73ed8642dd22d918a14/skills/setup-verification/assets/app-flows.example.json) with nodes, edges (`action`, `role`, `outcome`, `kind: normal or boundary`, `observed`, `evidence`), journeys and linked test IDs, checked by `validate_flows.py` | The agent decides. The skill asks for “a directed graph of states and transitions, not a bag of pages” | No license file. 0 stars, Nov 2026 |
| [WebLinker](https://github.com/QMMMS/WebLinker/blob/fd1978c0239495e664da0cb5473ef99854ec8a30/common/FORMAT.md) ([paper, 8 Dec 2026](https://arxiv.org/abs/2612.13085)) | LLM explorer episodes by topic on WebArena sites, then trial-and-error densification | `nodes.json` (one representative accessibility tree, URL and summary per state), `graph.csv` (`prev, action, intention, after, record`) and the full before/after records | BM25 finds the top-k candidate states, then [`build_graph.py`](https://github.com/QMMMS/WebLinker/blob/fd1978c0239495e664da0cb5473ef99854ec8a30/discovery/build_graph.py) merges a candidate when its symmetric element difference is below a threshold the user sets | Apache-2.0. Requires a separate WebArena checkout. 0 stars |

[QA-Core Agent](https://github.com/sprintsynergyio/qa-core-agent/blob/a0046e3f88fff30b378e4eb971db1135d5b86e5a/README.md) (MIT, 27 stars) and [AutoE2E](https://github.com/parsaalian/autoe2e) ([ICSE 2025](https://arxiv.org/abs/2408.01894)) also explore, but they produce tests or a feature database, not a map. QA-Core lists pages from SRS URLs, explicit URLs, the sitemap or a polite crawl, stopping at depth 2 or 15 pages. AutoE2E stores actions and features in MongoDB Atlas and has had no push since October 2024.

The nandcello fixture is especially useful to read alongside the example from Explorbot. The fictional task form has both a saved-after-reload outcome and a rejected-empty-title outcome. All three example edges say `observed: false`. Structural validation can accept a well-described graph without establishing a single execution. FieldKit’s role comparison likewise identifies a difference in visible pages or forms. It cannot separate permission from a different fixture, plan or workflow state without controls. Its documented Node and Playwright workflow uses saved authentication state, which is outside the proposed shared-browser approach.

## Which later questions each artifact answers

| Question a designer asks offline | Explorbot spec | FieldKit report | nandcello flows | WebLinker graph |
| --- | --- | --- | --- | --- |
| What is this page for, and what can a user do here? | Visible controls and page evidence | Forms and widgets only | Only states the agent chose to record | A one-line summary per state |
| What happens after an action? | For the few clicks tried per page | No | Yes, with `outcome` and `kind` | Yes, the before/after accessibility tree for every edge |
| How do I get from A to B? | Navigation links and a Mermaid map | Site map tree | Ordered journeys | Graph paths |
| What differs by role or sign-in? | Only per saved session | Yes, as an automated diff | `role` on each edge | No |
| What did the mapper skip or fail to reach, and why? | Yes, a skipped list with reasons | Problems section and visited/discovered counts | Explicit omissions are required | Failed actions stay in the raw logs |
| Is this claim observed or assumed? | *User Can* vs *User Might* | Visible differences, gate labels are hypotheses | `observed` flag plus requirement, source or runtime evidence | Recorded steps, inferred intentions and groupings |

No artifact answers everything. The useful pattern is to combine Explorbot's proof/assumption split and skipped list, nandcello's typed edges with outcomes, and FieldKit's role diffs.

## Deciding when two screens are the same state

This is the main design decision, and the research shows how sensitive it is.

- **Thresholds depend on the app.** [Yandrapally, Stocco and Mesbah (ICSE 2020)](https://people.ece.ubc.ca/amesbah/resources/papers/icse20.pdf) compared 10 near-duplicate detectors on nine web apps and proposed a systematic way to choose thresholds. [Their follow-up](https://arxiv.org/abs/2110.14043) argues that whole-page thresholds fail on modern apps and compares page fragments instead. [Crawljax](https://github.com/crawljax/crawljax), the classic state-flow-graph crawler, is a useful baseline for that research.
- **The abstraction must match the explorer.** In a [June 2026 empirical study](https://arxiv.org/html/2606.16650v1), strict, fine-grained abstractions helped model-based crawlers, while compact ones helped reinforcement-learning explorers. Changing only the abstraction moved Crawljax's average coverage by 14.79% as reported. For LLM explorers, giving a functionality-level history raised coverage 15.92% over giving none. Code coverage correlated weakly with failures found. The subjects were six open-source apps from 2018–2019, so these results are a caution, not a benchmark for modern SaaS.
- **Practical tools use layout signatures.** Explorbot compares ARIA role trees without text, and WebLinker compares element sets. Explorbot's own [region-states design (29 Aug 2026)](https://github.com/testomatio/explorbot/blob/cc091e94762eced12fd221f9be57d57766a46473/docs/superpowers/specs/2026-08-29-region-states-design.md) describes the then-current runtime state key as `url + h1 + h2`. Drawers without a dialog role and SPA content swaps that keep the URL are invisible. Open/close cycles of a modal escape its dead-loop detector.
- **Ambiguity is a signal to probe further.** [ScreenSearch (May 2026, desktop)](https://arxiv.org/abs/2605.16024) treats two similar screens as unresolved when the same action leads to different next states. It keeps one deduplicated graph shared across workers, collecting more than 30K states from over 1M screenshots.

## Failure modes in the evidence

- **Loops and stalls.** Explorbot fixed a mode that [kept returning to the same page](https://github.com/testomatio/explorbot/issues/238), and added a [time budget that still writes the spec](https://github.com/testomatio/explorbot/issues/326) because killed CI runs left nothing behind.
- **Invented credentials.** The navigator [made up logins](https://github.com/testomatio/explorbot/issues/263) on sign-in pages until it was told to stop and name what was missing.
- **Destructive clicks.** Explorbot’s [path filters](https://github.com/testomatio/explorbot/blob/cc091e94762eced12fd221f9be57d57766a46473/docs/doc-collection/crawling.md) show how easy it is to misread safeguards. Setting a nonempty `includePaths` replaces its exclusions. Even a permitted path can trigger an external action.
- **Client-rendered SPAs.** A plain link crawl can stall after one or two pages. FieldKit (`--spa`) and QA-Core then fall back to reading or clicking the rendered DOM.
- **Drift.** [Learning Reliable GUI Agents under Imperfect Priors (Sep 2026)](https://arxiv.org/abs/2609.39547) explains why a mapped graph goes stale: version updates, promotions, A/B tests and personalization. Each map should record its revision and capture date, and later readers should treat it as possibly stale.
- **Shallow coverage by design.** By default [Explorbot](https://github.com/testomatio/explorbot/blob/cc091e94762eced12fd221f9be57d57766a46473/docs/doc-collection/interactive-mode.md) tries at most five interactions per page and does not explore inside open overlays. Its static mode skips locator validation to save cost.

## Research worth borrowing from

- **Several projects reuse exploration graphs.** WebLinker and [Explorer (ACL Findings 2025)](https://arxiv.org/abs/2502.11357) synthesize web tasks from exploration. On mobile, [UI-KOBE (May 2026)](https://arxiv.org/abs/2605.29534) and [SEE (Jul 2026)](https://arxiv.org/abs/2607.18046) build transition graphs once and plan over them later. [AppAgent](https://github.com/TencentQQGYLab/AppAgent) (MIT, about 6.9K stars) writes documentation for each element during exploration. [DroidBot](https://github.com/honeynet/droidbot) (MIT) has produced inspectable UI transition graphs for Android.
- **Selective model calls can reduce cost in mobile testing.** [LLM-Explorer (2025)](https://arxiv.org/abs/2505.10593) reports more than 148 times lower cost than the best LLM-driven baseline. [GraphDroid (Sep 2026)](https://arxiv.org/abs/2609.10031) clusters visited states to find functionality nobody has covered yet.
- **Evaluation gap.** These papers measure code coverage, unique screens or trained-agent success. None measures whether someone can answer product questions from the map offline. That is the measure Snowblocks would need to build.

## What Snowblocks could take

- **Compare** Explorbot's split between proven and assumed capabilities, its skipped list with reasons, and template collapsing by structure. Add nandcello-style typed edges (`action`, `role`, `outcome`, `observed`, `evidence`) and FieldKit-style comparison between roles.
- **Group cautiously.** Use layout similarity to suggest groups. Split variants when available actions, role, owner, status, history or destination differ, even at the same URL. Keep source records so a bad merge can be undone.
- **Omit:** Bulk crawls of production apps with write access. Explorbot's own deny lists show how much one stray click could cost.
- **Test the choice** with [held-out questions and negative controls](offline-test.md). Count substantiated answers and correct abstentions separately.

Evidence that a maintained project supports retrieval on unfamiliar questions, with inspectable outcomes, would weigh more than another crawl-size record.

## Method and limits

Public web search, arXiv abstracts and HTML, and static reading of repositories through the GitHub API on 17 December 2026. We did not install or run any tool, open any app or use a browser. Claims about behavior come from the projects' own docs and code, not from observation. Star counts and activity are rough signals. The 2026 papers are preprints unless a venue is named.
