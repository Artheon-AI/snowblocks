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

- We measured a company with 600 linked contacts and deals, 35,714 changes and 12,000 entries, on PostgreSQL alone in a workspace with a million changes. A page and the number of older entries took about 85 ms once the data was in memory. The history alone took 100 ms the first time.
- The entries of a contact who moves on leave the company with them. What is about the company as well stays.
- An entry that is saved late, with a time above the place where somebody reads, is seen when the page is opened again.
- A new kind of entry says in its save what it points to and who may read it. The page needs a sentence for it.

## Reading a large company

A change is ordered by descending revision and then ascending place in the save. Pointers come before changes at the same instant, then sort by kind and ID. The cursor keeps both positions at database precision. Removing an entry leaves the boundary intact. A later completion above that boundary appears on a reload. The server signs the positions together with the record, selection, membership and the mark of the revision where the walk began.

Count the changes in the index. Only the first page of keys from each current record can reach the result. For pointers, look up each target in one query, apply the permission of the kind, and remove duplicates before counting. One set of rows supplies the choices, the count for the selection and the page. Only the page needs the entries themselves.

On 31 December 2026 we measured the optimised server over HTTP with PostgreSQL 17 sharing two CPUs and 4 GB. The workspace had 100,000 contacts before the erase exercise, 20,000 companies, 25,000 deals, over a million changes and 517,000 pointers. One company gathered 500 contacts, 100 deals, 35,000 changes and 12,000 distinct entries. Of these, 4,000 reached it twice. Each page had 25 entries. We ran `VACUUM ANALYZE` before reading. Only the server restarted.

Times in ms for 20 requests each, with the host’s one-minute load before and after.

| Work before the measurement | Request | 19th | Slowest | Load |
| --- | --- | ---: | ---: | --- |
| Full `just speed` | First after a server restart | 114.6 | 119.2 | 1.41–1.79 |
| Full | First page | 106.2 | 108.9 | 1.79–1.73 |
| Full | Second page | 85.7 | 91.1 | 1.73–1.73 |
| Full | Move 500 finished tasks | 229.6 | 268.5 | 1.73–1.67 |
| `just speed --activity` | First after a server restart | 98.1 | 99.6 | 1.07–1.88 |
| Activity alone | First page | 78.4 | 80.7 | 1.88–1.81 |
| Activity alone | Second page | 76.8 | 77.4 | 1.81–1.81 |
| Activity alone | Move 500 finished tasks | 221.4 | 241.4 | 1.81–2.07 |

The first page missed the 100 ms limit in the full run. The separate run met it. The first request after a server restart stayed within 300 ms in both. The full run followed an import into another workspace and the long-history exercise, including 5,000 erased contacts.

With stale statistics, asking for all targets with `ANY` led PostgreSQL to scan the primary key by kind. The pointer query took 173 ms. A lateral lookup per target used the target index even then and took 36 ms on the same data. The history query counted and sorted all 35,000 keys in a window at first. Counting separately and limiting each record reduced its mean execution time from 27 to 21 ms. Parsing the cursor time once and counting by kind together also saved work on the next page.
