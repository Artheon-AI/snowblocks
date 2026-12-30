# 22. Money is exact, and a closed deal keeps its rate

Date: 2026-12-29. Status: accepted.

## Context

[ADR 16](0016-one-pipeline-and-lists.md) lets a deal be in another currency than the workspace. The same deals are counted above a column, below a table, on a company, for an agent and later in results, and all of these have to agree. Results of a past month must not move when a rate does.

## Decision

### What a deal is worth

**The value of a deal is one value with four parts:** an amount once, an amount each month, the number of months, and the currency. Two people who change parts of it at once get both values to choose from, and never a mix. An amount that somebody gives without a currency is in that of the amount it replaces, in the app as in a command. Without one before, it is in the currency of the workspace.

**Amounts have six decimals, and a deal is rounded to cents once, in its total.** "10,000 a year" is saved as 833.333333 a month, so that twelve months are 10,000.00 again.

**The server works out every sum, in one place.** It knows what a deal is worth in the currency of the workspace and which deals fit a filter, and answers with their number, total, expected total and how many have no rate. Each deal is converted and rounded to cents before it is added, so the parts always make up the whole. A page adds nothing itself, except for a card that was just dropped, until the answer is there.

**An amount that somebody types is read by one rule, or refused.** The app and the command line share one table of examples, which both are tested with.

- With a point and a comma, the last one is the decimal sign, and the other has to stand in groups of three.
- With only one of them, once, three digits behind it mean thousands, and one or two mean cents. So `1,250` and `1.250` are the same amount. The same sign several times means thousands.
- `0,125` is refused, and so is anything else that could be read in two ways.

### Rates

**The server asks the [European Central Bank](https://www.ecb.europa.eu/stats/policy_and_exchange_rates/euro_reference_exchange_rates/html/index.en.html) once a day**, and only if a workspace uses a second currency. The request says nothing about the instance or its workspaces, and the operator can turn it off. It asks when the first one comes, and then after about 16:15 in Frankfurt on each working day. If it fails, the server tries again each hour and the last rates stay in use. All of them are kept for good. A rate between two other currencies goes through the euro.

**A rate that somebody types counts for the workspace until they go back to that of the day.**

**A deal without a rate is saved like any other.** Sums leave it out and say so. Nobody is kept from writing down a sale because a bank was not reached.

**A deal that is won or lost keeps the rate that counted at that moment,** the newest that the bank had published. On a Saturday that is the one of Friday, so closing a deal does not change what it is worth. The day of the rate is saved with it, the currency it leads to, and whether somebody typed it.

- A deal in the currency of the workspace itself keeps the rate 1, which neither the bank nor a person gave. Without it, it would look like one that closed without a rate, and take a new one once the workspace has another currency.
- A later correction of the amount uses the same rate, also if the amount was empty or in another currency in between.
- Another currency on a closed deal takes the rate of today, and keeps that.
- A deal that closed without a rate takes the first one that arrives, once. Very many of them, as after an import, get it in parts within ten minutes, because everybody else waits while one save writes.
- A deal that is opened again follows the rates of the day.

**Another currency for the workspace changes no deal.** Each keeps its amount and its currency. Without a rate between the old currency and the new one it asks for one first, unless nothing in the workspace has a value yet.

- For the rates that closed deals kept, the workspace saves one factor for each currency that it ever had: what one of it was worth in the first of them, when it came. Once a deal closed in that currency, its factor never changes. So whoever goes back to it gets the first numbers to the cent, whichever way they went and whatever the rates are by then. Until then the workspace takes the rate of today each time it comes there, so a rate that somebody mistyped can still be corrected.
- The old currency joins the others, unless nothing had a value yet.
- Typed rates led to the old currency. Each becomes the rate of the day where the bank has one, and is worked out for the new currency where it has none. Dropping it there would lose what those deals are worth.
- An open deal follows the rates of today before and after.

**A currency that open deals use can only be removed if the bank lists it.** Otherwise their worth would be lost. Deals in a removed currency count with the rate of the day. An undo brings an amount back in its currency, also when that was removed meanwhile, and without a rate the deal counts as one without.

| Alternative | Why not |
| --- | --- |
| Amounts in whole cents | A price for a year is not twelve times a whole number of cents |
| The rate of the day on which a deal closed | On that day it is often not published yet, so the worth would change a second time |
| Every sum with the rates of today | A month that is over has another result each time somebody looks |
| Convert the kept rate of each closed deal | Twenty thousand records change, and going back to the first currency does not give the first numbers |
| Each page adds up what it holds | It holds the cards it shows and not all, and two pages would disagree |
| A service with more currencies | An account or a key for everyone who hosts Snowblocks |

## Consequences

- Results by month need nothing more than the closed deals.
- A sum over many currencies can differ by some cents from the sum of the unrounded amounts. The parts agree with the whole instead.
- A currency that the bank does not list and an instance without internet need a rate that somebody types.
- Someone who types `1.250` and means one and a quarter gets a thousand times as much. The field shows what it understood.
