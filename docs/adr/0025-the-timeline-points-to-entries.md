# 25. The timeline points to entries, and a page gathers them

Date: 2026-12-30. Status: accepted.

## Context

[ADR 14](0014-groundwork-of-native-blocks.md) says that the timeline of a contact points to records, and that until the first block has something to point to, it is the history. Notes, finished tasks and files are the first. Mail, meetings, calls and what other blocks do come later, and all of them will use what is decided here.

A company shows what happened with its contacts and deals. A contact can move to another company, two records can be merged, and mail has its own rules for who may read it.

## Decision

**One table says which entry stands on which record, and when it happened.** An entry is the kind and the ID of a note, a task or a file. The record is a contact, a company or a deal, with a foreign key for each kind. The row also says why the entry stands there: it is about the record, or it mentions it. Both can be true, and taking one away leaves the other. There is no text, no name and no right in it. It is written in the same save as the entry, and can be made again from the entries at any time.

**The time is when it happened, not when it was saved.** A note stands where it was written, a task where it was finished, a file where it was added. A mail that is synced a week later stands where it was sent. A task that is opened again leaves the timeline, and comes back with its new time.

**The history stays where it is.** A page reads two streams side by side and always takes the newer of the two next: the changes of the records by revision, and the pointers by time. Each has an order without ties. The place between two pages is one token that holds the position in both, so nothing is skipped or comes twice, also when two things happened at the same moment.

**A company gathers when somebody reads.** The page asks for the entries of the contacts and deals that are linked to the company now. An entry that gets there in several ways stands there once.

**The block that owns an entry says who may read it, inside the same query.** Whoever may not read one gets no gap and no number that gives it away. One in the trash is left out until it is restored.

**The history of a note, a task or a file is its own.** Nobody needs to read on the page of a contact that a note was corrected. "Added a note" from the history never stands beside the entry.

| Alternative | Why not |
| --- | --- |
| Copy each entry to every record it concerns, also the company | A contact who moves on leaves entries with a company that they have nothing to do with any more. Merging has to find and move them all |
| Copy the text into the timeline | It has to be changed, hidden and erased in two places, and one of them gets forgotten |
| Write the history into the same table | Hundreds of thousands of changes are saved twice, to save one merge |
| Read each kind from its own table | Every new kind is one more stream for each of hundreds of linked records |
| Order the history by time too | It needs another index on the largest table, and two servers can disagree about the time |

## Consequences

- For a company with 600 linked records, 35,000 changes and 12,000 entries, the slowest group of ordinary pages took 64.4 ms for 19 of 20 over HTTP. [How we measured](#reading-a-large-company) is below.
- The entries of a contact who moves on leave the company with them. What is about the company as well stays.
- An entry that is saved late, with a time above the place where somebody reads, is seen when the page is opened again.
- A new kind of entry says in its save what it points to and who may read it. The page needs a sentence for it.

## Reading a large company

A change is ordered by descending revision and then ascending place in the save. Pointers come before changes at the same instant, then sort by kind and ID. The cursor keeps both positions at database precision. Removing an entry leaves the boundary intact. A later completion above that boundary appears on a reload. The server signs the positions together with the record, selection, membership and the mark of the revision where the walk began.

Count all matching changes in the index and keep the latest matching revision of each record. On a page of 25, a record cannot appear if 25 other records each have a newer change. Keep all records tied at the cutoff because place decides within a save. Only then take up to a page of keys per remaining record. In the large company below that reduced the final sort from 15,001 keys to 625. In 20 comparisons on the same database, the nineteenth execution fell from 27.0 to 15.6 ms.

Look up each target in one query, apply the permission of the kind, and remove duplicate pointers before counting. One set of rows supplies the choices, the count for the selection and the page. Only the page needs the entries themselves. With stale statistics, asking for all targets with `ANY` led PostgreSQL to scan the primary key by kind. The pointer query took 173 ms. A lateral lookup per target used the target index even then and took 36 ms on the same data.

On 31 December 2026 we measured the optimised server over HTTP with PostgreSQL 17 sharing two CPUs and 4 GB. The workspace had 100,000 contacts before the erase exercise, 20,000 companies, 25,000 deals, over a million changes and 517,000 pointers. One company gathered 500 contacts, 100 deals, 35,000 changes and 12,000 distinct entries. Of these, 4,000 reached it twice. Each page had 25 entries. We ran `VACUUM ANALYZE` before reading. Only the server restarted.

Before limiting the records by revision, the nineteenth first page took 106.2 ms. In a repeat it took 104.6 ms even though all the queries in that group found their blocks in memory and wrote none. A forced checkpoint after four rounds did not make the next four faster. The cost followed first use of a connection. After a restart, seven other connections each parsed 20 statements. In three traces, parsing and binding averaged 19.1 ms on first use and 7.2 ms on reuse. We include these requests. There is no wait or warmup between the restarts and the page measurements.

On 1 January 2027 we repeated the measurement in `just speed` with the [large workspace](0019-lists-of-any-size.md#what-counts-as-fast-enough), including 400,000 tasks, 50,000 notes and 20,000 files. The same company still had 47,000 items in its activity, with a second company for the list of 12,000 tasks. We ran `VACUUM ANALYZE` and read the activity before the mixed load with tasks and the erase exercise.

Times are milliseconds for 20 requests per row, with the host’s one-minute load before and after. The nineteenth fastest must be within 100 ms in **each** group of ordinary pages. Every first response after a restart must be within 300 ms. Each save must finish within two seconds. We test both orders and then alternate the two pages.

| Request | Median | 19th | Slowest | Load |
| --- | ---: | ---: | ---: | --- |
| First after restarting the server | 62.9 | 76.7 | 87.5 | 1.20–1.49 |
| First page, round 1 | 50.3 | 64.4 | 67.3 | 1.49–1.45 |
| Second page, round 1 | 45.0 | 60.8 | 63.3 | 1.45–1.45 |
| Second page, round 2 | 47.0 | 60.4 | 61.8 | 1.45–1.45 |
| First page, round 2 | 42.0 | 55.7 | 56.0 | 1.45–1.45 |
| First page, alternating | 39.0 | 56.0 | 58.3 | 1.45–1.45 |
| Second page, alternating | 40.6 | 53.0 | 54.3 | 1.45–1.45 |
| Move 500 tasks | 152.8 | 210.3 | 255.0 | 1.45–1.42 |

The page asks once when it opens, and the answer has the first words of each entry with it. Later the same day we measured what it asks with each choice of "What shows", and the newest six for the overview, in the same way. The whole activity took as long as above.

| Request | Median | 19th | Slowest | Load |
| --- | ---: | ---: | ---: | --- |
| Changes, first page | 36.0 | 39.9 | 40.9 | 1.22–1.22 |
| Changes, second page | 38.6 | 44.7 | 45.9 | 1.22–1.22 |
| Notes, first page | 26.2 | 36.5 | 38.2 | 1.22–1.22 |
| Notes, second page | 28.9 | 39.8 | 41.1 | 1.22–1.22 |
| Finished tasks, first page | 26.6 | 41.1 | 42.7 | 1.22–1.20 |
| Finished tasks, second page | 26.5 | 34.5 | 39.1 | 1.20–1.20 |
| Files, first page | 25.7 | 32.4 | 35.8 | 1.20–1.20 |
| Files, second page | 24.8 | 29.0 | 29.1 | 1.20–1.20 |
| The newest six | 37.4 | 41.8 | 43.5 | 1.20–1.20 |

The two processors were too busy to meet the limits [under concurrent load](0019-lists-of-any-size.md#what-counts-as-fast-enough).
