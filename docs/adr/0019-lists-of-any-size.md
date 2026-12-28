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

**A filter is a list of conditions**, each with a field, an operator and a value. All of them have to fit. One can have several values, of which one has to fit, and can let in the records that say nothing there. A period such as `this month` is worked out by the server, in the time zone of the workspace. The same form is in the API and later in saved views. An agent and the command line write a condition as a text, such as `status is customer`. It becomes the same form before it is sent, and a text that cannot be read is refused with what would fit.

**Names sort and are found the same way in every language.** `Čapek` stands beside `Capek`, and searching for either finds both. The order is the neutral one of ICU. Text for the search is kept without accents and capital letters, with an index of its trigrams. PostgreSQL brings all three, also in our own packages. The server builds these indexes again when it starts with another version of ICU.

**The server has PostgreSQL count again soon after much was saved.** PostgreSQL plans each list from what it last counted in a table, and by itself it counts up to a minute late. Until then it reads a workspace that was just filled as if it were empty, which took seconds. So the server looks every five seconds, beside all saves, and runs `ANALYZE` on each table of which 500 rows and 2 percent changed.

### What changed

**The request with which a page waits for changes also carries the revision of the records**, [with its mark](0018-how-records-are-saved.md). The answer lists up to 200 changed records by kind and ID, or says that there were many, and of which kinds. It never has their content. The page reads again what it has open, and after such an answer waits a second before it asks again. A page that slept asks from its last revision. It also names the later revisions that its reads and saves were answered from, because a copy of the database can be from in between. If the server does not know one of the marks, the database went back to a copy. The page then drops its records and reads again, and leaves unsaved edits to their person.

**A changed record shows at once, and its place and the count follow.** The page runs the list again at the earliest after two seconds, and after ten times as long as the last run took. So an expensive list costs little while an import runs.

**Nothing moves under the hands of a person.** While somebody has a cell selected, rows ticked or a menu open, the order waits until they ask for it. Without that it follows by itself, and the first row they see stays in its place. A record that they add from the line below the table comes in at once where the order and the filter put it. If it is out of their sight there, a message says that it was added, with an Undo.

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

With 100,000 contacts, 20,000 companies and the load described below, on a server and a PostgreSQL that share two processors and 4 GB, 19 of 20 answers over HTTP take less than this:

| Request | Limit |
| --- | --- |
| The first rows and the count | 100 ms |
| 10,000 IDs in any order | 250 ms |
| A search | 150 ms |
| Save an edit, or open a record | 50 ms |

The load is 29 requests a second beside an import of 2,500 contacts a second. Half of the first rows are sorted by name, as the table opens, and the rest are in nine other orders and filters. **The limits hold for this mix as a whole, not for each order by itself.** `just speed` measures it.

In a browser on the same machine rows show within 300 ms after a click or the last key of a search. An edit shows in the next frame, no frame takes longer than 50 ms while somebody scrolls, and a colleague sees a change within 1.5 seconds. A script measures it by hand. In CI it would fail by chance. A limit that cannot be met is reported with its numbers and does not move.

## Consequences

- Beyond 10,000 a page loads more IDs when somebody scrolls there.
- A list by a field without an index reads all records of the workspace. With 100,000 that takes about 40 ms, and with a million it would not do.
- With 29 requests a second and an import of 2,500 contacts a second beside them, the slowest one in twenty took 16 ms for the first rows and the count, 47 ms for 10,000 IDs sorted by company, 34 ms for a search and 3 ms for an edit. That is the time in PostgreSQL alone.
- Over HTTP, in three runs of two minutes on 28 December 2026, 19 of 20 answers took less than this:

  | Request | Limit | Three runs |
  | --- | --- | --- |
  | The first rows and the count | 100 ms | 82, 89 and 87 ms |
  | 10,000 IDs in any order | 250 ms | 126, 142 and 125 ms |
  | A search | 150 ms | 122, 123 and 122 ms |
  | Open a record | 50 ms | 8, 8 and 8 ms |
  | Save an edit | 50 ms | 14, 15 and 14 ms |

- In a browser beside the same load, in three runs with 30 of each on 28 December 2026, 19 of 20 times the rows showed within this:

  | What somebody does | Limit | Three runs |
  | --- | --- | --- |
  | Sort by name | 300 ms | 64, 58 and 60 ms |
  | Sort by the ones created last | 300 ms | 128, 156 and 135 ms |
  | Filter by status | 300 ms | 151, 134 and 117 ms |
  | Sort by company | 300 ms | 156, 154 and 127 ms |
  | Search, from the last key | 300 ms | 237, 235 and 294 ms |

  Each edit showed in the next frame. The longest frame while scrolling took 50, 33 and 17 ms. A search has the least room, because 100 ms of it are the pause after the last key. One of 90 took 343 ms. `just speed --browser` measures it.
- One more run on the finished code met every limit too. The rows came within 65 ms by name, 141 ms by the ones created last, 107 ms by status, 228 ms by company and 219 ms after a search, and no frame took longer than 33 ms.
- With only a quarter of the first rows by name they took 98, 96 and 90 ms, so there is little room.
- Under this load some orders go over 100 ms by themselves. The ones created last took 110, 242 and 89 ms, but that rests on 40, 44 and 32 requests, so on the slowest two of each run. Without other requests none of 219 orders and filters goes over.
- Our own package of PostgreSQL needs `pg_trgm`, `unaccent` and ICU. It has them on Linux with both processors and on a Mac, and the account of Snowblocks may create them without being an administrator of the database. The test of a release starts the server on that package, so a missing one stops it.
