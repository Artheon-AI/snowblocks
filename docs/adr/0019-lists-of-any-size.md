# 19. PostgreSQL makes the lists, and a page holds what it shows

Date: 2026-12-27. Status: accepted.

## Context

A page holds all [blocks of a workspace](../shared-data.md) and hears of each change. That does not work for 100,000 contacts. People still expect that a list opens at once, scrolls to any place, sorts by any field, and shows what a colleague just changed.

We measured on a server with two processors and 100,000 contacts in 20,000 companies.

## Decision

### A list

**PostgreSQL filters, searches, sorts and counts, in the statement that checks the access.** A request names the kind of record, the filter, the search, the order, a limit and a cursor. The answer has the IDs in their order, the first rows whole, the exact count and the next cursor. The cursor holds the values of the last row and its ID, so a record that somebody adds moves nothing. Empty values come last in both directions.

**A save keeps how many records of each kind there are**, in the transaction that takes the next revision. So a list without a filter or a search knows its count at once, and only the others count.

**An order can have several fields**, up to ten. The next one decides between records that are the same by the one before, and the ID comes last.

**A search in a table names the cells that have the text**, and leaves the rows where they are. The answer has their exact number and the first 1,000 records in the order of the list, each with the fields that say it. The others follow once somebody goes behind these, 10,000 at a time. A page knows only the rows it has read, so it could neither count them nor go to the next one by itself. The same search can also leave out all other rows, as it does for an agent and in a terminal.

**The first rows come first, and the IDs follow**, up to 10,000 of them. With the IDs a page knows how long the list is and can scroll to any place. It loads the rows it is about to show.

**A page holds each record once.** A row names the records it is linked to by ID, such as the company of a contact, and the answer brings these along. A company that gets another name has it everywhere at once.

**A filter is a list of conditions**, each with a field, an operator and a value. All of `where` have to fit, and beside them one of `any`, if there are some. So a page that keeps the conditions of its tab can still ask for one or the other. One condition can have several values, of which one has to fit, and can let in the records that say nothing there. A period such as `this month` is worked out by the server, in the time zone of the workspace. [ADR 29](0029-views-and-filters.md) says how views save it, with groups and a step to linked records. An agent and the command line write a condition as a text, such as `status is customer`. It becomes the same form before it is sent, and a text that cannot be read is refused with what would fit.

**Names sort and are found the same way in every language.** `Čapek` stands beside `Capek`, and searching for either finds both. The order is the neutral one of ICU. Text for the search is kept without accents and capital letters, with an index of its trigrams. PostgreSQL brings all three, also in our own packages. The server builds these indexes again when it starts with another version of ICU.

**PostgreSQL neither compiles a list nor gives it several processes.** It compiles a statement that looks expensive, each time anew. For a search in a table that took half a second, ten times as long as the search. Several processes for one list take more time together, and everybody else waits for them.

**The server has PostgreSQL count again soon after much was saved.** PostgreSQL plans each list from what it last counted in a table, and by itself it counts up to a minute late. Until then it reads a workspace that was just filled as if it were empty, which took seconds. So the server looks every five seconds, beside all saves, and runs `ANALYZE` on each table of which 500 rows and 2 percent changed.

### A board

**One request brings the whole board:** for each stage the number, the total, the expected total and the first cards. The rest of a column comes while somebody scrolls, and no column has an end that hides cards. A page goes on behind the last card that it has, also when somebody put others above it. The numbers count every deal that fits the filter and the search, and not only those on the screen. They come from [the one place that makes sums](0022-money-and-rates.md#what-a-deal-is-worth).

**Won and Lost show what closed in the last 91 days**, the newest first, with the number and the sum of this month beside it. The number of all that ever closed is there too. A condition that leaves out these stages does not count for the two columns, because they are what somebody wants to see beside the open ones.

**The order of a column by hand [is kept beside the deals](0024-the-order-on-the-board.md).** Changing it takes a revision and tells pages that this column has another order. The answer to a waiting page lists the IDs of such columns as `arranged`. It names no record and leaves nothing in the history.

### What changed

**The request with which a page waits for changes also carries the revision of the records**, [with its mark](0018-how-records-are-saved.md). The answer lists up to 200 changed records by kind and ID, or says that there were many, and of which kinds. It never has their content. The page reads again what it has open, and after such an answer waits a second before it asks again. A page that slept asks from its last revision. It also names the later revisions that its reads and saves were answered from, because a copy of the database can be from in between. If the server does not know one of the marks, the database went back to a copy. The page then drops its records and reads again, and leaves unsaved edits to their person.

**A changed record shows at once, and its place and the count follow.** The page runs the list again at the earliest after two seconds, and after ten times as long as the last run took. So an expensive list costs little while an import runs.

**Nothing moves under the hands of a person.** While somebody has a cell selected, rows ticked or a menu open, the order waits until they ask for it. A board stands still while somebody drags a card, and what others did follows once it is dropped. A selected cell stays with its record in another order. Where that record is not among the known rows, no cell is selected, so no key changes somebody else. Without a selected cell the order follows by itself, and the first row they see stays in its place. A record that they add from the line below the table comes in at once where the order and the filter put it. If it is out of their sight there, a message says that it was added, with an Undo.

**Of two answers about one record, the one with the higher version counts**, however late the other arrives.

**What a device keeps names a record by its kind and ID.** Tabs, recent places and links take the name from the record each time. So a new name is right everywhere, and no name stays behind on the device after a record was erased or an access ended.

**A list says which kinds of records it depends on.** The description of a field names the kinds that it reads. The answer collects them from its filter, order and search. A list of contacts that is sorted by company runs again when a company changes, and one that is sorted by job title does not.

**A value that Snowblocks works out tells pages without filling the history.** The last contact with somebody will change with each mail. Such a save takes a revision and leaves a row that says only that the record was touched. The next one takes its place, so there is at most one for each record. Nobody sees it in the history.

| Alternative | Why not |
| --- | --- |
| Pages with numbers | Somebody adds a contact, and one row shows twice and another never |
| Send the change itself | Each reader would need every record of an import, also those that they do not have open |
| An event for each record, over a connection that stays open | An import of 10,000 wakes everyone 10,000 times |
| A search engine beside the database | One more service for everyone who hosts Snowblocks. PostgreSQL finds a name among 100,000 in 25 ms, also by its company |
| The order of the language of the team | Each language needs an index of its own. It can still come as a setting |
| All records on the device | [Later](../shared-data.md#when-there-is-a-lot-of-it), once we have measured the real CRM |

## What counts as fast enough

These are the targets over HTTP for 19 of 20 requests with 100,000 contacts, 20,000 companies and the load below. PostgreSQL and the server share two processors and 4 GB.

| Request | Limit |
| --- | --- |
| The first rows and the count | 100 ms |
| 10,000 IDs in any order | 250 ms |
| A search, or where it stands in the table | 150 ms |
| Save an edit, or open a record | 50 ms |
| Tasks for one person or everyone, deals by next step, or a page of activity | 100 ms |
| Finish a task or save a note | 50 ms |
| Search in notes | 150 ms |
| The board in any order | 100 ms |
| Move a card | 50 ms |
| List the passages before erasing a person or a company, with nobody else at work | 1 s |
| The same for 500 people | 3 s |

On 1 January 2027 the release server and PostgreSQL 17 shared two processors and 4 GB. The client ran on other processors. The workspace held 5,000 open and 20,000 closed deals, with 2,000 cards in one column. The server with tasks also had 400,000 tasks, 100,000 of them open, 50,000 notes and 20,000 files.

We alternated the server before tasks and the server with tasks for five rounds on the same deals. Each round started a fresh server and collected new database statistics. We sent each request 20 times without other traffic. Each cell gives the median of the five nineteenth-fastest replies in milliseconds. The Pipeline tab adds a condition on open stages. The first two columns omit it.

| Order and condition | Before tasks | With tasks | Tab before tasks | Tab with tasks |
| --- | ---: | ---: | ---: | ---: |
| Order by hand | 103.9 | 85.2 | 95.4 | 70.8 |
| Days in stage, no owner | 132.7 | 72.9 | 128.0 | 73.6 |
| Value over 5,000 | 113.2 | 92.0 | 109.7 | 75.8 |
| Expected close within 30 days | 74.3 | 71.2 | 75.8 | 81.8 |
| Name, one owner | 71.8 | 67.1 | 66.4 | 62.3 |

The target is 100 ms in each order. The server with tasks met it in 49 of 50 groups. By value without the tab condition it took **101.1**, 75.9, 92.0, 75.0 and 93.5 ms. The host load rose later in the first pair, during a different order. We repeated the pair and kept the original results above. In the repeat all ten groups with tasks were within 100 ms, including 91.7 ms by value.

One snapshot supplies the first cards, the sums for open and recently closed stages and the counts over all time. Counting one closed stage at a time let PostgreSQL use the index by stage even with a filter by value. For days in stage the board looks up the last stay of each matching deal. It builds cursors only for the first cards of a stage, reads those cards with their amounts and reads their linked records in one statement. The next step is read only for open cards.

A fresh `just speed` run on another database gave these nineteenth-fastest replies in milliseconds.

| Order | Board | Pipeline tab |
| --- | ---: | ---: |
| Order by hand | 84.5 | 89.1 |
| Days in stage | 66.0 | 67.3 |
| Value | 72.4 | 77.4 |
| Expected close | 68.3 | 68.5 |
| Name | 65.9 | 60.3 |

A board with a search took 85.1 ms against 150 ms. Moving a card took 24.5 ms against 50 ms.

The load starts with 29 requests a second beside an import of 2,500 contacts a second. Half of the first rows are sorted by name, as the table opens, and the rest are in twelve other orders and filters. The limits apply to the mix as a whole. `just speed` measures it. Deals add six requests a second for boards, moves, lists with sums, the page of a company and companies with their open deals. Tasks, notes and activity add another six requests a second. A pair of people saving the same note sends two writes together.

We alternated three runs of the original load with deals on each server, with 20 seconds of arrivals per run. Both processors were at least 98% busy together. Of 300 batches of 500 contacts, 179 succeeded before tasks and 188 with tasks. Both servers returned errors, so equal import throughput is unproved. Among successful requests the middle of the three 95th percentiles for the first rows was 1,708 ms before tasks and 1,215 ms with tasks. For a search it was 1,217 and 1,133 ms respectively. **Both servers missed the limits under this load.**

The fresh `just speed` run sent 20 requests for each of the other 415 orders and filters. The nineteenth reply exceeded 100 ms for 58 of them. In ten batches of 500 contacts, the slowest erase took 1,489.4 ms against 2,000 ms.

In a browser on the same machine rows show within 300 ms after a click or the last key of a search. An edit shows in the next frame, no frame takes longer than 50 ms while somebody scrolls, and a colleague sees a change within 1.5 seconds. A script measures it by hand. In CI it would fail by chance. A limit that cannot be met is reported with its numbers and does not move.

### Erasing many records

**500 contacts at once miss two seconds where their history is not in memory. We accept that for now, and the limit stays.** On a fresh database all ten batches were within it.

In five alternating rounds of ten erases with fresh servers and separate database copies, 39 of 50 batches exceeded two seconds before this change and 24 of 50 afterwards. The slowest took 8,967 and 12,807 ms respectively, and it was not always the first. In two extra rounds after the host load rose, 19 of 20 batches still missed.

An erase clears what the history says about somebody, so it reads each change that they were in. After a switch between databases those pages come from the disk. In a trace, locking 6,166 changes took 2.6 seconds and clearing them 1.9, and with the pages in memory the same statements took about 0.06 and 0.08. It looks up the sources of effects as a set, so that PostgreSQL uses their index, and handles the erased records and the effects on others separately.

The erase holds what it touches while it reads, and not the workspace. [What others notice](0018-how-records-are-saved.md#consequences) is a save that names one of the erased. The next step is to read what the erase needs once before it takes a lock, so that the slow part holds up nobody.

## Consequences

- Beyond 10,000 a page loads more IDs when somebody scrolls there.
- A list by a field without an index reads all records of the workspace. With 100,000 that takes about 40 ms, and with a million it would not do.
- The orders that need more of each record than its name, such as its owner, its status or its open deals, find that in one index for each kind and not in the records. On 30 December 2026 the first rows of 100,000 contacts came over HTTP within this, in three rounds of 35 answers, on a server with 16 processors and none of the load above. The server before and the one after answered by turns:

  | Order | Limit | Before, 19 of 20 | After, 19 of 20 |
  | --- | --- | --- | --- |
  | By open deals | 100 ms | 118 to 121 ms | 74 to 84 ms |
  | By status, which contacts have from their company | 100 ms | 139 to 147 ms | 73 to 86 ms |
  | By owner | 100 ms | 81 to 92 ms | 59 to 62 ms |

  `just speed` has all three in its load since.
- With 29 requests a second and an import of 2,500 contacts a second beside them, the slowest one in twenty took 16 ms for the first rows and the count, 47 ms for 10,000 IDs sorted by company, 34 ms for a search and 3 ms for an edit. That is the time in PostgreSQL alone.
- Over HTTP 19 of 20 answers took less than this on 28 December 2026. The first run was two minutes long, the second one six minutes beside a browser, and the third two minutes again with a new database:

  | Request | Limit | Three runs |
  | --- | --- | --- |
  | The first rows and the count | 100 ms | 77, 81 and 75 ms |
  | 10,000 IDs in any order | 250 ms | 93, 131 and 123 ms |
  | Only the rows that a search finds | 150 ms | 119, 117 and **155 ms** |
  | Where a search stands | 150 ms | 137, **152** and **158 ms** |
  | Open a record | 50 ms | 6, 8 and 8 ms |
  | Save an edit | 50 ms | 12, 26 and 12 ms |

- **So the limit of a search does not hold in every run.** What takes long are one or two letters, for which there is no index: `n` alone took 211, 277 and 256 ms. Half of the answers came within 56 ms. The words from three letters on that only this workspace has took 6 to 57 ms. The index covers all workspaces, so a word that is also in every second contact of the import takes longer. With the import the table grows from 200,000 to over a million rows during a run.
- In a browser beside the same load, with 30 of each on the same day, 19 of 20 times the rows showed within this:

  | What somebody does | Limit | Took |
  | --- | --- | --- |
  | Sort by name | 300 ms | 34 ms |
  | Sort by the ones created last | 300 ms | 122 ms |
  | Filter by status | 300 ms | 218 ms |
  | Sort by company | 300 ms | 131 ms |
  | Search, from the last key to the cell that was found | 300 ms | 261 ms |

  The page has the list by name already. Each edit showed in the next frame, and no frame took longer than 50 ms while scrolling. Of the search 100 ms are the pause after the last key. A run before the last improvement took 305 ms. `just speed --browser` measures it.
- With only a quarter of the first rows by name they took 72 ms.
- Under this load some orders go over 100 ms by themselves, such as 113 ms by company and 124 ms by status and then name. Each rests on 14 to 39 requests, so on the slowest one or two. Without other requests none of 222 orders and filters went over on that machine.
- **With deals the limits still hold on such a machine, but for a search with one or two letters.** On 30 December 2026 `just speed` ran on a quiet Mac with an M4, twice for a minute with the server before there were deals, and twice with this one. 19 of 20 answers took this long, in brackets half of them:

  | Request | Limit | Before there were deals | With deals |
  | --- | --- | --- | --- |
  | The first rows and the count | 100 ms | 77 and 79 (29, 28) | 87 and 91 (26, 33) |
  | 10,000 IDs in any order | 250 ms | 115 and 106 (59, 61) | 130 and 153 (66, 68) |
  | Only the rows that a search finds | 150 ms | 112 and 101 (52, 49) | 118 and 126 (49, 48) |
  | Where a search stands | 150 ms | 144 and 143 (43, 54) | **156** and **189** (53, 64) |
  | Open a record | 50 ms | 7 and 7 (3, 3) | 9 and 9 (3, 3) |
  | Save an edit | 50 ms | 12 and 11 (5, 5) | 16 and 15 (6, 6) |
  | The board in its own order | 100 ms | | 69 and 77 (36, 35) |
  | The board in another order, with a filter | 100 ms | | 83 and 97 (44, 39) |
  | The board with a search | 150 ms | | 135 and **191** (50, 59) |
  | Move a card | 50 ms | | 22 and 25 (9, 10) |
  | The first deals and their sums | 100 ms | | 77 and 86 (38, 37) |
  | The page of a company | 100 ms | | 25 and 25 (12, 13) |
  | Companies and their open deals | 100 ms | | 57 and 50 (25, 25) |

  Over the limit are `n` and `no`, which took 151 to 336 ms and have no index, as before. A third run gave 152 ms for where a search stands and 110 ms for the board with one.
- In a browser beside that load, in one run, the lists of contacts showed within 61 to 242 ms of 300, and a search within 359. An edit showed within 19 ms, a card in its new place within 34 and back after an undo within 45, without an answer of the server. 3 of 543 frames took longer than 50 ms. With the browser on the same machine some answers of the server went over: the board took 116 ms, and a move 67 ms.
- **On a server with slower processors the limits do not hold under this load, with deals or without them.** On four of 16 shared processors of a rented server the first rows took 486 and 579 ms before there were deals, and 446 and 569 ms with them. A save took 124 and 215 ms before and 436 and 724 ms after, and the board 454 and 506 ms. On two of them the load was more than they could do. With the deals in the database, but nobody who asks for them, contacts took what they took before. So the deals themselves cost contacts nothing measurable, and the 6 more requests a second do.
- Without other requests, none of 411 orders and filters goes over 100 ms on the Mac, and 121 do on two of these slower processors. The first rows by name take 19 ms, and all orders of deals stay below 100 ms but three: by the days in a stage up to 124 ms, by contact and by role up to 208 ms. A window of a run with 10,000 records takes up to 440 ms.
- Docker without root passes each connection through a network of its own, which on that server held back about half of the answers by 200 ms. `just speed` goes around it there. Whoever measures by hand has to do the same.
- Our own package of PostgreSQL needs `pg_trgm`, `unaccent` and ICU. It has them on Linux with both processors and on a Mac, and the account of Snowblocks may create them without being an administrator of the database. The test of a release starts the server on that package, so a missing one stops it.
