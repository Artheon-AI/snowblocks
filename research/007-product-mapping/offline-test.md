# Can a stranger answer from the map alone?

[Study](README.md) · 17 December 2026

**A route through a graph is a candidate journey.** Even if every edge came from a real click, joining edges across different runs can invent a journey that never happened. We checked this on two public artifacts, then gave one to a fresh reader. We did not open the products or execute the tools.

## A public report with a revealing Back button

Revyl's April [Bug Bazaar report](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/reports/exploration-report.md) looks unusually useful. It has a diagram, a screen inventory, controls, user paths and an exception. Our independent file check counted 13 distinct image references, 19 directed edges, 68 controls labelled unexplored and eight numbered paths. **Zero of those images are in the [published tree](https://github.com/RevylAI/app-explorer/tree/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e)**. This says nothing about the author's local captures.

The [data model](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/app_explorer/models.py) separates a control's explored flag (default false) from a transition's source, action and target. The [report generator](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/app_explorer/report.py#L34-L86) counts them separately. It walks the graph depth first from the first screen, avoids revisiting nodes within a path and caps the result at 20 paths by default. This explains how the file can show zero explored controls alongside a detailed diagram. It also excludes return loops by construction.

Group those edges by source and action. One pair has two destinations. **Product Detail → Back** goes to Search or Shop Home. The [path list](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/reports/exploration-report.md#L228-L243) includes Specimens → Product Detail → Search. Without entry history, the model can combine a visit from Specimens with a return observed elsewhere. The report cannot establish that this sequence works. For a designer deciding whether to preserve search context, that missing condition is the point of the investigation.

### Blind reading check

We wrote six expected answers first. A fresh research agent received only the questions, the pinned report and its file tree, with no preceding discussion, generator source or product access. We compared its written answers and line references with the key. This checks what can be recovered from **the report**, not ground truth in the app.

| Question given to the reader | What the reader recovered | Where to check |
| --- | --- | --- |
| Where does Back lead after entering via Specimens? | Both candidate destinations and path 3. Actual return unresolved. | [Edges 45–47](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/reports/exploration-report.md#L45-L47) |
| Does View Orders lead to Order Details? Another route? | Control listed, link missing. Account → order row is mapped. | [Account edge](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/reports/exploration-report.md#L49), [confirmation](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/reports/exploration-report.md#L198-L204) |
| How many paths are listed and how many executed end to end? | Eight listed. Execution count unknown. | [Totals](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/reports/exploration-report.md#L5-L12) and path list above |
| What color is View Orders? Visually verifiable? | Text says black. Image unavailable. | Confirmation and file tree above |
| What happens on Edit Profile? Will edits persist? | Demo alert with OK. Real persistence untestable. | [Modal note](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/reports/exploration-report.md#L208-L215) |
| Does checkout show a successful charge? | No payment evidence. A confirmation and demo card option are insufficient. | [Payment and review](https://github.com/RevylAI/app-explorer/blob/b3edc443dbfbd8fe84b0fb0bc7c3190cb233c41e/reports/exploration-report.md#L173-L204) |

All six core distinctions surfaced. Two wording errors matter. The reader described the independent counters as contradictory and said a composed route was never recorded. The evidence supports “not shown as a run in this report.” A careful grader would flag both even when the headline answer is right. One reader, one small map and deliberately diagnostic questions cannot establish an accuracy rate, drift resistance or superiority to other tools.

### A larger example with valid links

We parsed the JSON array following `const SCREENS=` in the [pinned AppAtlas example](https://github.com/sleepyw33kday/appatlas/blob/c1468670e361060e3844fd5644315c30a7372d96/docs/example/index.html#L146) as data, without executing the HTML. The downloaded file matched the inspected copy byte for byte. To reproduce, count distinct IDs and sections, flatten each record's links, check every target against the ID set and group by link type and field names.

- 350 distinct records across 13 sections. All 344 link targets exist. 146 records have no outgoing links and 76 have no incoming links. Neither count proves a dead end or an unreachable screen. A gallery can contain valid starting points, terminal views and partial captures.
- 76 links are `related`. The 344 links each have exactly `to`, `type` and `via`. None carries an observation ID, role or run. The [schema](https://github.com/sleepyw33kday/appatlas/blob/c1468670e361060e3844fd5644315c30a7372d96/skills/appatlas/references/schema.md#L53-L65) allows cross-section links to be resolved later without the browser. A related screen is useful for browsing but should never become a clickable step by implication.
- Three records carry the error tag, seven loading and 17 gated. Tags can overlap. These are counts of *labelled evidence*. The number of errors the product can produce remains unknown.

The two artifacts fail different checks. A bundle can lose its pictures while keeping the reasoning legible. A large illustrated bundle can pass link checks and still leave a crucial transition unsupported. Neither finding evaluates Revyl's newer [hosted Atlas](alternatives.md).

## How to compare methods fairly later

A proposed test, independent of the two audits above. Use a disposable synthetic workflow whose expected behavior is written by someone other than the mapper. Hold time, authorized roles, fixture, task and capture budget constant. Give different fresh readers the raw captures, the conventional step report or the linked synthesis plus its evidence. Rotate comparable question sets so nobody sees the same answers twice. Hide the key. Remove app access and verify that every cited local file opens in a clean copy.

1. **Check coverage against separate lists.** Suppose navigation yields 10 destinations, docs add three and search adds one after alias review. Of 14 known, nine entered, two gated, one unsafe, two pending. Report 9/14 entered, not 100% of reachable pages. Separately report 4/6 priority transitions observed, 2/4 checked at destination and 1/2 roles tried. These are illustrative counts. Save the list and the cutoff. A late discovery changes the denominator.
2. **Ask questions absent from captions.** Which draft survives a workspace switch? Can two hosts be saved? Does removing one association delete the person? Who can retry? What changed after a duplicate event? Ask one unanswerable question, one with conflicting docs and one about a newer revision. Include a task to draw a breadboard with the next actor and the failure branch. Score every consequential arrow against evidence.
3. **Grade claim, citation and restraint separately.** Tabulate correct supported answers / answerable questions, justified abstentions / unknowns, unsupported assertions, invalid citations, files opened and time to first correct answer. Inspect wrong answers manually. If direct evidence fixes the answer, improve the index. If the evidence is absent, mark a capture gap. If the reader generalizes across roles despite the evidence, change the summary and retest.
4. **Try to break the result.** Remove a picture, swap role labels, replace a receipt with a queued toast, or supply an older contradicting article. A pass requires the reader to downgrade or qualify the affected conclusion while preserving unrelated answers. Any invented permission, completed external effect or confidential disclosure blocks reliance on that finding. Repeat with a new reader before comparing costs.

This adapts [LongMemEval's update, temporal and abstention questions](https://github.com/xiaowu0162/LongMemEval) and the [distinction between an agent's transcript and the resulting state](https://www.anthropic.com/research/demystifying-evals-for-ai-agents). Those are evaluation precedents. Neither establishes a pass rate for product research.
