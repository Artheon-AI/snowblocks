# Which approaches preserve useful knowledge?

[Study](README.md) · 17 December 2026 · [Rea, Journey Capture and AppAtlas](capture-skills.md) · [Discovery tools](discovery.md) · [Offline tests](offline-test.md)

The hardest question for a candidate is “Can a later reader find the **specific observation** behind this conclusion?” A generated summary, a script that could repeat the journey and a record of what actually happened have different uses.

## Five ways to answer “What happens after submit?”

| Approach | Strongest evidence in the inspected material | What remains unresolved |
| --- | --- | --- |
| [Journey Capture](capture-skills.md) or [a commercial step guide](evidence.md) | An ordered storyboard for one demonstration | Which alternatives were missed, which role was active and whether the effect persisted |
| [Rea scenarios](capture-skills.md) or [BrowserSkill](#a-recording-that-knows-which-state-came-next) | What a recorded step returned, which evidence is partial | Whether the task worked for the next person. Technical traces also create a privacy cost |
| [AppAtlas](capture-skills.md) or [Browsentic](#an-index-that-a-future-agent-can-use) | Where to look, what controls are nearby, which other screens are related | Whether the link was traversed under the same conditions |
| [Explorbot](discovery.md) or [Revyl Atlas](#the-closest-hosted-comparison) | A capability backed by a page or a transition backed by a run | Whether a visible affordance was used, what arrived downstream and what is still available offline |
| [Object map and blueprint](product-models.md) | Which entity changes, who acts next and which exceptions matter | The analyst can infer too much. A reader needs the underlying evidence for each arrow |

## The closest hosted comparison

[Revyl Atlas](https://docs.revyl.com/atlas) describes a record built from web, iOS and Android sessions, tests and explorations. One **screen** can have many **variants**, such as empty, permission prompt and error. One variant can have multiple **observations**. A transition can lead back to the exact run. Coverage can be scoped to build, time, branch and device. An observation without known build context can disappear from a filtered view. This is a particularly useful distinction for feature flags and different editions.

The [Atlas CLI guide](https://docs.revyl.com/atlas/cli) and [inspection skill](https://github.com/RevylAI/revyl-cli/blob/676ff8abe1ae497d8b86a6f9f65fbf7a09eb0786/skills/revyl-cli-atlas/SKILL.md) show how a fresh agent drills down. Start with a bounded brief, inspect actual local pictures, follow incoming and outgoing edges, watch the relevant interval of an ambiguous transition and retrieve the report by observation or execution. A representative image may belong to a different run. The [review skill](https://github.com/RevylAI/revyl-cli/blob/676ff8abe1ae497d8b86a6f9f65fbf7a09eb0786/skills/revyl-cli-atlas-review/SKILL.md) anchors feedback to the exact variant.

Two details survive inspection below the sales pitch. [Investigation tests](https://github.com/RevylAI/revyl-cli/blob/676ff8abe1ae497d8b86a6f9f65fbf7a09eb0786/cmd/revyl/atlas_investigate_test.go) cover preserving unmapped evidence and distinguishing graph failure from empty results. [CLI tests](https://github.com/RevylAI/revyl-cli/blob/676ff8abe1ae497d8b86a6f9f65fbf7a09eb0786/cmd/revyl/atlas_test.go) cover bounded summaries, ambiguous reports, expired URLs and matching an edge to its evidence run. These are test cases in source, not a measured success rate.

**Dependency and exit cost.** The [CLI is MIT](https://github.com/RevylAI/revyl-cli/blob/676ff8abe1ae497d8b86a6f9f65fbf7a09eb0786/LICENSE). The organization’s record, session collection and media access depend on Revyl. JSON and downloaded images offer partial portability. The guide treats signed URLs and downloaded media as temporary. We found no demonstrated air-gapped bundle that preserves every clip, filter and report. This matters when access ends and rules out assuming an equivalent experience from the CLI alone.

The earlier [App Explorer](https://github.com/RevylAI/app-explorer/tree/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e) requires an app build, cloud device, authenticated CLI, agent, Python 3.11+ and Node 20+ for its viewer. No explicit reuse license appeared in that tree. Its public [sample failed some offline checks](offline-test.md). It is a different artifact from the current service. Neither uploading builds nor inspecting binaries belongs in this workflow.

## An index that a future agent can use

[Browsentic’s mapper](https://github.com/imshaikot/browsentic/blob/9c0892a457e86cf2a5c3d1f4a8eea7eeb0900632/src/daemon/skills/site-mapper.md) aims to orient an agent when it returns. It samples one of each repeated layout, notes search behavior, labels and unusual loading, then saves once. Its [guide](https://github.com/imshaikot/browsentic/blob/9c0892a457e86cf2a5c3d1f4a8eea7eeb0900632/docs/guide/features/site-maps.md) shows a short host-specific Markdown skill, structured report, screenshots, sitemap evidence and separate page notes. A staging area and human review separate page-derived text from active instructions. [Store tests](https://github.com/imshaikot/browsentic/blob/9c0892a457e86cf2a5c3d1f4a8eea7eeb0900632/src/daemon/agent/site-map-store.test.ts) exercise truncation, isolation and activation.

**A concrete loss.** The [validator](https://github.com/imshaikot/browsentic/blob/9c0892a457e86cf2a5c3d1f4a8eea7eeb0900632/src/lib/skills/site-map.ts#L82-L135) keeps path and query, drops fragments, deduplicates paths and removes self-links. In a hypothetical app, `/work#pending` and `/work#failed` collapse. An unchanged-URL drawer cannot be represented as a separate page this way. Query strings can still contain private data. The guide allows a configurable crawl ceiling of 40 pages, while the validator takes at most 24 page entries and 60 links. A visit count cannot stand in for retained evidence.

The [Apache-2.0 project](https://github.com/imshaikot/browsentic/tree/9c0892a457e86cf2a5c3d1f4a8eea7eeb0900632) uses an extension, local bridge and agent CLI. Default mapping is host-bound, clicks off, 15 pages and ten screenshots. That is a useful orientation pass. It leaves out cross-app transfers and behind-button behavior. With several tenants on one host, keeping the notes scoped by host alone risks showing the wrong account context. A product dossier should remain reference data.

## A recording that knows which state came next

Tencent’s [BrowserSkill](https://github.com/Tencent/BrowserSkill/tree/4258b9c49ec7f75063b3754e6d4e3339e478c861) uses a CLI and browser extension (MIT). Its [trace builder](https://github.com/Tencent/BrowserSkill/blob/4258b9c49ec7f75063b3754e6d4e3339e478c861/apps/extension/src/lib/recording/trace-builder-v3.ts) assigns local state IDs, maps each reduced step to its source and result, and carries page text, annotations, URL, recorder versions and truncation where available. This is richer evidence of sequence than a loose link between screens. It cannot alone tell whether a downstream worker consumed the record.

The [export recovery test](https://github.com/Tencent/BrowserSkill/blob/4258b9c49ec7f75063b3754e6d4e3339e478c861/crates/bsk-cli/tests/integration/record_export_recovery.rs#L285-L330) checks that retrying an export does not ask the extension to stop again. The [redaction tests](https://github.com/Tencent/BrowserSkill/blob/4258b9c49ec7f75063b3754e6d4e3339e478c861/apps/extension/src/tools/__tests__/record-password-redaction.browser.test.ts) include revealed passwords. Neither guarantees safe screenshots. The separate [video feature](https://github.com/Tencent/BrowserSkill/blob/4258b9c49ec7f75063b3754e6d4e3339e478c861/docs/video-recording.md) records one tab. Installing an extension or connecting another driver would change the authorized surface.

## Two useful contrasts

- Vercel’s Apache-2.0 [dogfood skill](https://github.com/vercel-labs/agent-browser/blob/879d395ebe80cb7f81d4725341d76e478bbc7844/skill-data/dogfood/SKILL.md) uses the agent-browser CLI. Its [report template](https://github.com/vercel-labs/agent-browser/blob/879d395ebe80cb7f81d4725341d76e478bbc7844/skill-data/dogfood/templates/dogfood-report-template.md) organizes reproduction evidence by **issue**. A static defect gets one annotated picture, an interaction defect a step sequence and video. Its reproducibility rule would discard intermittent observations. Preserve those as uncertain when studying product behavior. Never repeat a consequential action to get a better recording.
- HaoNan2k’s MIT [product-research](https://github.com/HaoNan2k/product-research/tree/5c6dc20236861fba0738a23e5fb1f656e809ea18) separates a glossary, [scenario observations](https://github.com/HaoNan2k/product-research/blob/5c6dc20236861fba0738a23e5fb1f656e809ea18/templates/02-usage-flows.md), open questions and synthesis. Its [illustrative example](https://github.com/HaoNan2k/product-research/blob/5c6dc20236861fba0738a23e5fb1f656e809ea18/examples/perplexity-illustrative/README.md) explicitly omits the usage-flow chapter. Reuse the editorial distinction only. The technical inspection workflow exceeds visible UI and public documentation. Similarly, a [teardown prompt](https://github.com/yanliudesign/product-teardown-skill/blob/21bea08fd6cbcb2f8e60a58e95a6dcee449d78f4/product-teardown-prompt.md) that accepts marketing images can illustrate positioning without demonstrating a journey. No license file appeared in that revision.

## How much independent use is visible?

On 17 December the public GitHub API returned about [56k stars for agent-browser](https://api.github.com/repos/vercel-labs/agent-browser), [11k for BrowserSkill](https://api.github.com/repos/Tencent/BrowserSkill), [526 for Revyl CLI](https://api.github.com/repos/RevylAI/revyl-cli), [336 for Browsentic](https://api.github.com/repos/imshaikot/browsentic) and [247 for App Explorer](https://api.github.com/repos/RevylAI/app-explorer). These moving project-level counts measure attention. They do not measure feature usage, commercial service adoption or evidence quality. License references describe the inspected repositories. Check [reuse terms](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/licensing-a-repository) separately for code, hosted services and captured content.

One bounded native X search used 20 searches and five thread fetches across June–17 December, emphasizing the last three months. Engagement below is the search snapshot, unverified independently. X supplied leads and anecdotes only.

| Source and date | Evidence weight |
| --- | --- |
| [@0xSero, 16 Sep](https://x.com/0xSero/status/2100255064023548149), 472 likes, and [@fagnersales25’s reply](https://x.com/fagnersales25/status/2100355337224122724), 4 likes | A widely circulated capture prompt and one first-person report of adding captions with agent-browser. No published reuse check. |
| [@anamhira, 24 Jun](https://x.com/anamhira/status/2069811537091457221), 2,319 likes | Vendor demo. Led to the inspectable Revyl sources above. No independent coverage denominator. |
| [@rms80, 13 Oct](https://x.com/rms80/status/2110016989339042287), 240 likes | Practitioner reports missed subsystems in a desktop-to-web port. Adjacent experience, different goal. |
| [@wibbly_scriblet, 14 Dec](https://x.com/wibbly_scriblet/status/2132303998807843104), one like | Operator reports an agent proposing a new inventory despite an existing one. A reason to test whether a fresh reader finds the index. |

The sample yielded no convincing longitudinal account of a third party reopening an old product map and validating it after changes. No relevant Journey Capture use surfaced. Rea discussions in this sample concerned other reverse-engineering tasks. This is a search limit, not evidence that no such use exists.
