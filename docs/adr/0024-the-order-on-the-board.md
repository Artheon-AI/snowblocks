# 24. The order of a column is not part of its deals

Date: 2026-12-29. Status: accepted.

## Context

People put the cards of a column in order by hand, and the whole workspace sees the same order. Usually a card then has a number for its place. The first drop has to give one to every card of the column, which changes deals that nobody touched: each gets a new version, and somebody who has one open meets a conflict about nothing.

## Decision

**Each column keeps its order as one list of IDs, in one row beside the deals.** The first drop writes the whole column as it stands, and each later one changes the list. No deal changes for it.

**A page says between which cards one was dropped, and the server finds the place.** Two drops into one column wait for each other for about a millisecond, and both count. When two people place the same card, the last one counts. A move to another stage and the place there are one save.

**Without an order by hand a column has one by rule:** paused deals last, then the new ones of today first, then the expected close, then the name. A deal that nobody placed stands above those that somebody did. So a new deal is seen, and nobody has to sort anything.

**A deal that leaves a column keeps its place in the old list.** Undoing the move then brings it back to where it was. If somebody moves it back without choosing a place, it goes on top like a new one.

**The order is not in the history.** It says nothing about a deal, and would fill the activity of each. ⌘Z still takes back a drop of one's own.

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

- The board sorts a column by a list and not by an index. With 2,000 cards in it this is part of the 9 ms that [the whole board](0019-lists-of-any-size.md#a-board) takes.
- The list keeps the IDs of deals that left, until they are erased or the list is written anew. An ID says nothing about its deal.
- Won and Lost have no order by hand. They stand by the day on which they closed.
- An agent and the command line place a card in the same way, by the name of the one above it.
