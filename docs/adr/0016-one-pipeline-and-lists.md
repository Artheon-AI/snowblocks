# 16. Deals have one pipeline, and lists follow everything else

Date: 2026-12-27. Status: accepted. Changed on 2027-01-02: only a note says which list it came from.

## Context

A team follows more than sales: partners, guests of an event, customers to win back, investors. Each could get a pipeline of deals of its own, or deals keep one set of stages and something else holds the rest.

## Decision

**A workspace has one pipeline for its deals.** A renewal or an extension is a deal of another type, with a saved view.

**A list follows everything else.** It holds contacts, companies or deals that somebody picked, and it can have stages and fields of its own. The same record can be in several lists. A company keeps its fields wherever it is, and what a list adds stays in the list. [ADR 28](0028-lists-and-their-entries.md) says how.

The rule for people is short: what you can win or lose for money is a deal, and everything else is a list.

**Won and Lost are always there.** Snowblocks knows what they mean, so results are right without any setup. A team names all stages, and can give these two another name, but neither move nor remove them. Neither is final: a closed deal can be opened again, and [every ending is kept](0023-stages-stays-and-endings.md#endings). A lost one can carry a date to try again. Its owner gets a [task](0026-tasks-and-the-next-step.md) on that day.

**A deal can be in another currency than the workspace.** It shows its own, and every sum is in the one of the workspace. The rate comes once a day from the European Central Bank, and a team can type its own. A deal that is won or lost keeps the one that counted then, so that results of the past do not move. [ADR 22](0022-money-and-rates.md) says how.

**A won deal that ends reminds its owner.** A month before the last of its months, they get a task to renew it.

| Alternative | Why not |
| --- | --- |
| Several pipelines | Thirty guests of a dinner are not thirty deals. Groups picked by hand would need something else beside it |
| Stages that a team defines completely | Nothing knows which stage means won, so results are wrong until somebody says it |
| Tags instead of lists | A tag has no stage, no owner and no date |

## Consequences

- There are three things to tell apart: a list is picked by hand, a view is a filter, and a pipeline is for deals. The app has to make that clear without explaining it.
- A note that somebody adds from a list belongs to the record and says which list it came from, also after the list was deleted. A task says only what it is about.
- Currencies that the bank does not list, and an instance without internet, need a rate that somebody types.
- A team that runs two kinds of sale with different stages has to share one set. If many need that, we look at this again.
