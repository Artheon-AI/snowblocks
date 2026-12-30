# 24. The order of a column is not part of its deals

Date: 2026-12-29. Status: accepted.

## Context

People put the cards of a column in order by hand, and the whole workspace sees the same order. Usually a card then has a number for its place. The first drop has to give one to every card of the column, which changes deals that nobody touched: each gets a new version, and somebody who has one open meets a conflict about nothing.

## Decision

**Each column keeps its order as one list of IDs, in one row beside the deals.** The first drop writes the whole column as it stands, and each later one changes the list. No deal changes for it.

**A page says between which cards one was dropped, and the server finds the place.** Two drops into one column wait for each other, and both count. When two people place the same card, the last one counts. A move to another stage and the place there are one save. If the other card is gone, hidden or in another column by then, the dropped one goes on top, and nothing is lost.

**Without an order by hand a column has one by rule:** paused deals last, then the new ones of today first, then the expected close, then the name. A deal that nobody placed stands above those that somebody did. So a new deal is seen, and nobody has to sort anything.

**A deal that leaves a column keeps its place in the old list for 30 days,** and one in the trash as long as it is there. Undoing the move then brings it back to where it was. If somebody moves it back without choosing a place, it goes on top like a new one. That is its place from then on, also for whoever undoes both moves after that.

**The order is not in the history.** It says nothing about a deal, and would fill the activity of each. Still a drop takes a revision, so that open pages hear which column has another order, and nothing else about it. It belongs to no run of an agent, and `undo` does not know it.

**A drop is taken back by another drop.** The answer to each says beside which card it stood before, and a page sends that as the new place. What others did in the column meanwhile stays. Several cards go back from the top one down. The page remembers where its last 50 moves took their cards from, and shows them there as soon as somebody takes the move back. The answer of the server then counts.

**On a filtered board a card lands directly below the one that its person sees above it,** or directly above the first one that they see. Deals that the filter hides come after it.

**Two people who move one card to two stages do not both win.** The first save counts. The second person sees who moved it where, and can move it again. This is the [conflict of a field](0018-how-records-are-saved.md#two-people-change-one-record) and needs nothing of its own.

We measured it with 5,000 open and 20,000 closed deals, 2,000 of them in one column, on PostgreSQL alone and without other load:

| | Time | Written |
| --- | --- | --- |
| The first drop in the column | 3.5 ms | one row of 32 KB |
| Each later drop | 1 ms | the same row |
| A row for each card instead, the first drop | 4.4 ms | 2,000 rows |

| Alternative | Why not |
| --- | --- |
| A number for the place in each deal | A drop changes the version of deals that nobody touched |
| A row beside each deal for its place | As fast, but 2,000 rows where one is enough |
| A place between two others, such as a fraction | The cards without a place still need one at the first drop, and the numbers get longer with each |
| An order for each person | The board is what a team looks at together |
| Only sorting by a field | What to do first is often in no field |

## Consequences

- Over HTTP a move takes 10 to 22 ms for 19 of 20 answers on a quiet server. Under [the load of `just speed`](0019-lists-of-any-size.md#consequences) half of them took 51 and 75 ms on four slower processors, and 19 of 20 took 627 and 503 ms, with a limit of 50 ms. A place among 2,000 cards took half of the moves 72 ms, and one without a place 27 ms.
- The board sorts a column by a list and not by an index. With 2,000 cards in it this is part of what [the whole board](0019-lists-of-any-size.md#what-counts-as-fast-enough) takes.
- The list keeps the IDs of deals that left for up to 30 days, and longer until the next drop writes it anew. Erasing a deal takes it out at once. A stage that is removed keeps its list, so its cards stand where they stood once somebody takes that back. An ID says nothing about its deal.
- Won and Lost have no order by hand. They stand by the day on which they closed.
- A page that places a card within its column says which stage it saw. Otherwise nobody would tell it that a colleague moved the card away meanwhile.
- An agent and the command line place a card in the same way, by the name of the one above it.
