# Shared data

What a block has to do so that everyone sees the same and no business sees another one. It describes what blocks, personal rails, the name of the workspace, contacts, companies and deals do today. The checks at the end prove it, so extend those with a new block.

## The rules

1. **PostgreSQL decides.** A page shows its own change at once, but only the instance says that it is saved. Nothing on a device counts as saved, and only [a text that saves itself](#a-text-that-saves-itself) goes on without a connection.
2. **Every answer is from one snapshot.** The session, the membership, the role, the position and the data come from it. A check in one query and a read in the next can disagree. So an answer is one statement, or a transaction that only reads and is `REPEATABLE READ`, as a list of records is.
3. **A position has a place in one history.** Each change to a workspace takes the next position and gets a random mark. A page names the points it relies on, so it can tell a gap from a silence and a restored database from its own.
4. **What a reader may not see is counted and never described.** Someone else's rail takes a position, and the reader learns only that nothing there is for them. So does a change to someone else's personal block.
5. **An access that ended takes everything with it:** what is on screen, in memory, in unfinished work and on the device. Someone who comes back is a new member and starts with nothing. Only the words that they typed themselves and that were never saved are left, for them alone, to copy or discard.

## Read

Read the whole list with its position, then ask for the changes after that. [live.ts](../apps/web/src/sync/live.ts) does both for any list that has a position, and [changes.rs](../apps/server/src/blocks/changes.rs) answers. Do not poll, and do not read the list again after an ordinary edit.

- A changed record is told whole, never as a difference, so telling it twice does no harm.
- `announce` wakes whoever waits. It carries no data. The reader who wakes is checked like any other.
- Everything that belongs to a person or workspace has the instance, the account and the membership in its query key. An answer then cannot land anywhere else, however late it is.

## Edit

[queue.ts](../apps/web/src/sync/queue.ts) sends the changes to one record one after another, repeats a lost one under the same operation ID and keeps a refused one for the person. A new kind of record gives it `Rules`: whether an edit still fits what is saved, and what a refusal means. Blocks and rails are the two examples, in [work-queue.ts](../apps/web/src/sync/work-queue.ts) and [layout.ts](../apps/web/src/sync/layout.ts). The name of the workspace uses the rules of blocks, as a record with only a name.

On the server, a change [takes a turn](#write-through-a-turn). A client that gives up before the commit saves nothing, and sends the same operation again.

Decide for each kind of record:

| Question | Workspace blocks | Personal blocks | Name of the workspace | Personal rail |
| --- | --- | --- | --- | --- |
| Who may change it? | The Owner and Admins | The member it belongs to. Only as Owner or Admin may they give it to everyone | The Owner and Admins | The member it belongs to |
| Who is told? | Everyone in the workspace | That member | Everyone in the workspace, also while they have another one open | That member |
| What if two people change it? | Different fields merge. The same field is refused with both values | The same, between two devices of that member | The second name is refused with both values | Only one person can. Each act is applied to the newest rail |
| What if it was removed meanwhile? | The typed text stays, to copy | The same | It cannot be | The act has nothing left to do |

A rail is saved whole, in two parts: `entries` with the order and the folders, and `off` with the blocks its owner took off. A block in neither part is new and shown at the end, so a block somebody adds reaches every rail. A client must send both parts, and one that does not know `off` is refused instead of emptying it. If two devices change the place of the same block, what was saved first stays and the other device is told. Taking a block off is a change of its place.

A page never drops what someone typed without telling them, and never overwrites a value they have not seen. Before a reload or a closed tab takes such a change, the browser asks.

### A text that saves itself

The title and the text of a note have no button. [writing.ts](../apps/web/src/sync/records/writing.ts) saves both together, two seconds after the last key and when somebody leaves the note. Any kind can have such fields: it gives them their rules as `writes`, a [`Together`](../apps/web/src/sync/records/together.ts) for each. A line of text is put together by its value, and the text of a note [by its lines](../apps/web/src/features/native-blocks/notes/together.ts).

- **One save at a time.** After a lost answer the very same request goes out again under its old operation ID, and what was typed since waits. So nobody meets their own words as those of somebody else.
- **The server puts together, and the page does it too.** The server merges what two saves bring. The page merges what comes in with what somebody is typing at that moment, which the server cannot know. The page does it by words and the server by the place of a line, so the page asks less.
- **A line that both changed waits for its writer.** What was saved first stays saved, and what they wrote stays in their editor with the question below it. Every other line is saved meanwhile. Their answer is a new save.
- **What the server does not have is kept in the browser**, in `localStorage`, with the request that is on its way and the version it was written on. A reload or a new start of the browser goes on from there, and asks for that request again before it sends anything else. It is written before each save goes out. A text of up to 5,000 characters is written at each letter and a longer one four times a second.
- **The key names whose it is:** the instance, the account, the workspace, the membership, the page that is open and the record. [writings.ts](../apps/web/src/sync/records/writings.ts) is the only part that reads it. Two windows never write over each other, and what a closed one leaves is taken over once, by one that is open. Each holds a lock under its name for that, and where a browser has no locks they ask each other. Nothing that another account wrote is shown, counted or removed.
- **Only logging out removes it.** A session that ends by itself leaves it for the same person. Once an access ended nothing of it is sent any more, and its writer finds it as **What you wrote in a note** wherever they land, until they discard it.
- **Each save names the version on which its oldest words were written**, also when the page took in newer ones since. The server refuses a text from before an erase, and its writer looks through it. Of a new note the server cannot know that. So before one goes out after a wait, the page reads whoever it is about or mentions, and asks its writer if somebody was erased. A name that was only typed cannot be found that way.
- **A window for a new record keeps what was typed in the same place**, as a [draft](../apps/web/src/sync/records/draft.ts) that is never sent. The next window that opens has it, and adding it makes it a text that waits like any other.
- **A refusal keeps the text on the page**, to copy. Once the note is in the trash or erased, the page of the record and the page with all notes show what they wrote in it, and a note that comes back takes it.

[windows.test.ts](../apps/web/test/records/windows.test.ts) lets two windows of one browser close, crash and come back while the connection fails. [together.test.ts](../apps/web/test/native-blocks/notes/together.test.ts) lets two people type, save, lose answers and choose at random, and looks for every word.

### What only one member may see

A personal block is the example, and [ADR 9](adr/0009-personal-blocks.md) says why it works this way. Four things make it one:

- **The record says whose it is.** `blocks.membership_id` is empty for a workspace block. Every query that reads blocks compares it with the member who asks, and leaves out the block of anyone else. Leaving deletes it.
- **The history never says what it is.** It is kept for good, so it has only the member and the block's random ID. `Change::Personal` writes such a row, and an operation keeps only an outline of itself, also no digest. The feed reads what the block is now from `blocks`.
- **Nobody learns that it exists.** Whoever asks for the ID of someone else's gets the answer for an ID that was never used. Compare with that answer in the test, not with a code you expect.
- **An operator with access to the database can read it**, in `blocks` and in every backup. Nothing in the app hides it from them.

The Owner and Admins can give everyone a personal block of theirs. That is one ordinary change, `Change::Block`, which has the whole block as it is then. It has the same ID, and to the others it is new. So it gets a new place at the end of the list, and `advance` puts it there too. Three things keep its past to its former owner:

- Its rows from before stay as they are. The feed still tells them to that member only, and nothing of what they were is in the history.
- Whoever was away hears of the earlier changes with the block as it is now, already as everyone's. A client skips those, because the change that gave it to everyone follows.
- A block that no layout names stands at the end, also for the person who shares it. So their client saves its place first, and shares only then. That is a change of its own, and it does no harm if the second one never happens.

Nothing in the API makes it personal again. The history is told to everyone from there on.

A change is told as the block is now, so an older state of it is never told. An edit from an older version is refused, and the page reads the block again, merges what does not conflict and sends it once more. If everyone has the block by then, it asks the person first.

[personal.mts](../apps/web/test/personal.mts) searches what everyone else is told and the whole history for the name and the address, also for those that a shared block had before. An index holds nothing that its table does not. `converge.mts` does the same for blocks that people add at random.

### Write through a turn

[turn.rs](../apps/server/src/platform/turn.rs) locks the workspace, checks the session and the role under that lock, recognises a repeated operation and gives out the position. The feature adds only its own rules and statements. [ADR 5](adr/0005-database-access-and-writes.md) says why it works this way.

```rust
let operation = Operation { id: &operation_id, request: &request, seen: &seen, version };
let mut turn = match Turn::take_for(db, &workspace, token, Role::manages, &operation).await? {
    Taken::New(turn) => turn,
    // Saved before. Read the answer through the turn, and drop it.
    Taken::Repeated(turn, recorded) => return earlier(turn, recorded).await,
};
let saved = sqlx::query!("...", turn.workspace, turn.next).fetch_optional(turn.db()).await?;
let block = decide(saved, &request)?; // The rules, as a plain function without a database.
// ... write it through turn.db() ...
let recorded = turn.record(&operation, Change::Block(&block)).await?;
```

- A change that is not in the history, such as one to the team, uses `Turn::take` and ends with `commit`. [members.rs](../apps/server/src/workspaces/members.rs) is the example to copy, and [external.rs](../apps/server/src/blocks/external.rs) the one for a change that is.
- Whoever joins has no membership to take a turn with. `Write::holding` locks the workspace for them and checks nobody. Read what decides in a new statement after it. [joining.rs](../apps/server/src/workspaces/invitations/joining.rs) does that.
- Take the turn with the `Database`, and hold no other connection then. While it is open, hash no password and call no other service. Everyone who changes this workspace waits.
- Returning early takes everything back. A refusal that has to save something commits first and then refuses.
- `?` on a database error answers that the outcome is unknown, and the client repeats the operation. Ask for a conflict you expect with `ON CONFLICT DO NOTHING RETURNING`, and refuse when no row comes back.
- Look for an ID from a request with `id()`. One that cannot be read then finds nothing, like one that does not exist.
- Use `clock_timestamp()` for the time. `now()` is when the turn began to wait.
- After `workspaces`, sessions and memberships, lock your own rows, always in the same order.

SQLx checks each query when the server is compiled, against data saved in `apps/server/.sqlx`. After a change to a query or a migration run `just prepare-queries` and commit that folder. It starts a PostgreSQL of its own. Until then the compiler says that there is no cached data for the query. If branches conflict there, take either side and run it again. A migration that changes blocks or layouts takes positions and writes to `changes` like a turn, and `just check-sql` refuses one that does not. In a query with an outer join, say for each column whether it can be empty, as in `AS "name?"` or `AS "id!"`.

### Add another kind of record

The name of the workspace is the smallest example. [name.rs](../apps/server/src/workspaces/name.rs) is all it needs of its own on the server. The rest goes in these places, in this order:

1. A column in `changes` with the others in its `num_nonnulls` check, so that a change is about one thing. Give `Change` in [turn.rs](../apps/server/src/platform/turn.rs) a variant for it.
2. `Effect` in [records.rs](../apps/server/src/blocks/records.rs), and both queries in [changes.rs](../apps/server/src/blocks/changes.rs): the list has the record with its version, and the changes after it have it whole.
3. `advance` in [live.ts](../apps/web/src/sync/live.ts) puts a change into the list. `savedAt` and `confirm` in [edits.ts](../apps/web/src/sync/edits.ts) find the record an edit is about.
4. What a device keeps, in [kept.ts](../apps/web/src/sync/kept.ts). Raise `FORMAT`, so that a copy without the record is not read.
5. The form. `useEditForm` in [edit-form.tsx](../apps/web/src/features/blocks/edit-form.tsx) handles the conflict, the lost answer and the end of access for any record with a name.
6. `way` in [way.rs](../apps/desktop/src/host/way.rs), for each new request that the page sends. The desktop app refuses any other, and the page then takes it for a lost answer. One that the page does not send goes into the list in [forwarded.rs](../apps/desktop/tests/sign_in/forwarded.rs). `cargo test -p snowblocks-desktop` notices one that is in neither. `just check` does not run it.

A page follows the history of the workspace it has open and no other. What people see of their other workspaces, as names and roles, is in `people_mark` in the migrations. When that changes for someone, their page reads its list of workspaces again. It needs a trigger that wakes them too, such as `announce_name`.

The agents of a person are no history either. `people_mark` has the IDs of the reader’s own, a trigger on `agents` wakes the pages of that person, and `peopleChanged` reads the list again.

### Add a setting of a workspace

A value that everybody sees and the Owner and Admins change, such as the currency, needs no history either. It is a column of `workspaces`, or of the table of its block, such as `crm_settings`. Put it into `people_mark` and give its table a trigger that wakes the workspace, such as `announce_name`. `peopleChanged` then reads it again on every open page. For a setting of a native block, [station.tsx](../apps/web/src/features/shell/station.tsx) hands in where the page keeps it. [settings.rs](../apps/server/src/workspaces/settings.rs) is the example to copy where two people can choose different values: it takes the ones that somebody saw, and refuses to replace another one. So does [rates.rs](../apps/server/src/native_blocks/crm/rates.rs) for another currency. A switch needs no such check, as in [the settings of the CRM](../apps/server/src/native_blocks/crm/settings.rs).

### Name a person

The name of a person belongs to their account and not to a workspace, so it is in no history. `people_mark` has it for whoever may see it: every member of a workspace of that person. Only for the Owner and Admins it also has who made and accepted an invitation. `announce_person` wakes the workspaces of that person. Their pages then read the lists of people again. The email address goes the same way.

- An answer names a person with `Person`, which has `username` and `name`. A list with a person in each row has both fields there. Never send one without the other, and send no name to someone who may not see the person. [names.rs](../apps/server/src/accounts/names.rs) has the type and the rules for a name.
- Somebody who left has no membership any more. A record or its history still names them with `Person`, and with no address, photo or role.
- Compare and look up by the username or an ID. Two people can have the same name, and it can change at any time.
- A page shows a person with [person.tsx](../apps/web/src/components/person.tsx): `PersonName` on a line of its own, `called` in a sentence and in the name of a control, and `PersonPicture` where there is little room. The command line has [person.rs](../crates/actions/src/person.rs). Both put the username beside the name.
- On everything about records the name stands alone, see [ADR 4](adr/0004-accounts-and-sign-in.md#what-people-are-called-is-a-third-thing). There `PersonName` gets `people`, and `calledAmong` takes the place of `called`. They add the username if another one of `people` has the same name. `useSource().people` has the members and everybody else whom an answer about records named, also in the history. Somebody who left and whom no answer named yet is not among them, because a page hears of them only where a record or its history names them.
- A list that names people is read again in `peopleChanged`, in [queries.ts](../apps/web/src/features/team/queries.ts). If a new kind of record names its author, add who may see that to `people_mark`.

One value can then arrive in two ways, here in the list of blocks and in the list of workspaces. Show it from one of them. Otherwise a late answer puts the earlier value back for a moment.

### Show a picture

The photo of a person goes where their name goes, as an ID in `photo`, and the picture of a workspace as an ID in `picture`. Both are in `people_mark`, and `announce_picture` wakes whoever sees them. A picture never changes: a new one has a new ID. So a page keeps what it loaded, until the session ends.

- `loadPicture` decides again for each person who asks. Someone who may not see it hears the same as for a picture that never was. A new place that shows one needs no address of its own.
- A page shows them with `PersonPicture` and `WorkspacePicture`, inside a `PictureSource` that says who asks and where.
- Whatever takes in a file goes through [receiving.rs](../apps/server/src/pictures/receiving.rs) and [reading.rs](../apps/server/src/pictures/reading.rs). They have the limits and the reason for each.

## Recover

A page needs no code of its own for any of these. It has to use the two files above, or [the engine of records](#when-there-is-a-lot-of-it), and keep nothing beside them.

| What happened | What the page does |
| --- | --- |
| Offline, asleep, hidden, or the instance was down | Asks for the changes after the last one it has |
| A change is missing in between, or more than 200 concern this reader | Reads the list again |
| The answer to an edit was lost | Shows it as unconfirmed and repeats the same operation. It is done once |
| The database went back to a copy | Drops what is gone, says so, and leaves every change that the copy lacks to the person, also one that was saved just before. It repeats none by itself |
| The same, for the records of the CRM | Drops all that it has of them and reads what is on screen again. What was not saved stays in its cell, and its person decides. A change that was saved and is not in the copy is gone, and the notice says that some are |
| Access ended | Forgets the workspace, on the device too, with its tabs, recent places and open folders. Whoever comes back is a new member and starts at Home. What they wrote in a note and was not saved is shown once more, to copy, and only this page has it |
| The password changed on another device, or was reset | The session is over. The page goes back to signing in and forgets the account's workspaces, with changes that were not saved. Whoever changes it is told before. What they wrote in a note stays in this tab, for the same account alone |
| Another installation answers at the address | Sends nothing private and asks the person, but only once no form is open. What the device keeps stays until they decide |
| Someone signs out here, forgets a connection or gives it another address | Says first how many changes may not be saved, because the device forgets them |

## When there is a lot of it

The sync engine is for the records of every block, as [ADR 3](adr/0003-synchronize-working-data.md) says. What is described above is for lists that a page holds whole, with one position for all changes in a workspace. 100 blocks are about 15 KB. Contacts, leads and messages do not fit that, for three reasons: changes in a workspace are written one at a time, each one wakes everyone who has it open, and a page that is more than 200 changes behind reads everything again.

So the engine has a second part for them, in [records](../apps/web/src/sync/records/records.ts) on the page and [records](../apps/server/src/records.rs) on the server.

- PostgreSQL makes the list, sorts and counts it. The page holds each record once, whichever lists show it, and has those that are open or about to be. [ADR 19](adr/0019-lists-of-any-size.md) says how it hears of changes.
- An edit shows at once and follows the same rules as today. It names its operation, and for each field the value that it replaces.
- Every kind of record has [one way to be saved](adr/0018-how-records-are-saved.md), for people, agents, imports and automations. It takes a revision and no position, and does not hold up anyone who changes something else.
- An answer with `runs` says of each record what agents changed there, as long as somebody has a line about it, so the line asks for nothing by itself. The news say which runs those are and what the newest one of the reader did, with a mark that changes with it. [runs.rs](../apps/server/src/records/runs.rs) and the functions in the migration decide it, and [runs.ts](../apps/web/src/sync/records/runs.ts) keeps it on the page.
- An open list follows the changes of others, and holds still while someone selects or edits in it.
- An answer comes in at one place, `take` in [store.ts](../apps/web/src/sync/records/store.ts). Of two versions of a record the higher one counts, and an answer without the record counts only if its revision is not older. For a record that the page let go because of some news, no answer from before that news counts.
- The page asks for news once it has its first record. The news name records, and the page reads those that somebody looks at. After an import it hears only which kinds changed, and reads no more than that either.
- All of it belongs to one membership and is in its [work](../apps/web/src/sync/work.ts), so it goes when the access ends. A device keeps none of it.

- A list can have an order, conditions and a search, on the page, in a terminal and through an agent. [query.rs](../apps/server/src/records/query.rs) builds the statement from the descriptions of the fields, so a field of a team needs nothing of its own. [condition.rs](../crates/actions/src/record/condition.rs) reads a condition that somebody wrote.
- With `named` a list finds what somebody already knows by name: each word begins a word of the name, and names that begin with the first one stand first, before every other order. [named.rs](../apps/server/src/records/query/named.rs) uses the index of the search. [whom.ts](../apps/web/src/features/native-blocks/notes/whom.ts) asks this way for an "@" in a note, and never moves a row that somebody sees.
- An answer says under `depends_on` which kinds of records decide what is in the list, and the page runs it again only after one of those changed.
- An answer in which today decides anything says under `for_day` for which day of the workspace it was worked out. [today.ts](../apps/web/src/lib/today.ts) is the only clock of a page, and [new-day.ts](../apps/web/src/sync/records/new-day.ts) the only place that asks again once a day is over: at midnight each page at another moment of the first minute, and after a sleep at once. If the server is still in the day before, the page asks nine more times within about two hours and then stops. Whatever draws a word from the day calls `useToday`, and what somebody does asks for the day when they do it.
- Rows of a new day do not move while a pointer is about to press, or while something is open or ticked in the table. They come once that is over, and **Update rows** shows them earlier.
- A date is a day of the workspace, also in a search. A moment is on a day of whoever looks.

What it does not do yet:

- Another name of a person does not run a list again that is sorted by them. The next change or a reload does.
- `contains` reads the whole text of every record in a field that the search does not look in. With 20,000 descriptions of 220 characters that took 17 to 29 ms. With 5,000 characters each we expect more than a second, and a statement ends after four.
- `contains` with accents in the domain of an email address compares the domain as somebody typed it.

**Later, a copy on the device** of what stays small enough, such as contacts, companies and deals. Lists then open at once, also on a bad connection. Leads, messages and timelines stay with the server, except for what was opened. Measure with the real CRM before building it.

### Add a kind of record to the CRM

The engine saves, lists, tells and remembers every kind the same way, and names none. [contacts.rs](../apps/server/src/native_blocks/crm/contacts.rs) is the example to copy for what a kind brings along:

1. Its table, with `version`, `own` and `trashed_at`, and the function that makes one row of it, such as `contact_row`. What it has several of is in tables of their own.
2. Its `Kind`, with a `Description` for each field and the SQL that locks, reads, writes, lists and erases it. Lock with `FOR NO KEY UPDATE`, in the order of the IDs. `load` also gives those in the trash, and a list leaves them out. If it has links to others, `linked_to` and `left_by` find those of this kind that link to a record, and `let_go` empties the link before that record is erased and says what was there, for the history. Without them, undoing can take away a company that somebody still needs. `goes_on_without` counts those that stay when that record goes to the trash. If the kind is a person, `person` says which of its fields name them and what stands there once they are erased. A kind that is about people names all that it ever had to do with them in `once_about`, and the engine then takes them out of its texts and its history. What it keeps in a table of its own beside its fields it gives with `texts`, and takes back with `rewrite`. `alike` lets a terminal find it by its name, and [migrate.rs](../apps/server/src/platform/migrate.rs) works that out again for each table after another version of ICU. `joined` names the records whose changes are in its history too, as a company has those of its contacts and deals. It names those that are linked now, so a deal takes its earlier changes to another company. `settle` is where it refuses what does not fit together, and fills in what follows from the rest: `Around` says there what an option means and what a linked record is called. What a kind remembers beside its fields, such as since when a deal is in its stage, it writes in `follow`, which each save calls once its history is there, also an undo. If a change of one record changes another one, `follows_from` names that record and what it says then, the save locks it in its turn, and both are one change with one undo. `still_so` says what such an undo leaves because of something else, and `goes_with` which fields go back only together. A field with `.follows()` is worked out on reading and is in no history. [deals.rs](../apps/server/src/native_blocks/crm/deals.rs) shows both, and links in one field and in several. Try undoing and bringing back as well. A save can call `settle` even for an unrelated field or a check for duplicates. Keep it free of writes.
   A kind whose records can go to another member when somebody leaves declares its table and person field with `assigned!`. For a kind with `completion`, give it the field with the time as well. The handover locks companions with their source and changes their owner explicitly, so they count once and keep that assignment.
   A field for a person who has to do something says `edits`, as the owner of a task does. The engine then gives it only to somebody who can edit, and the command line, the agent tools and the app offer nobody else. Without it the field takes every member.

3. Its place in [crm.rs](../apps/server/src/native_blocks/crm.rs), which gives the engine all kinds. Their order there is the order of the locks, and a kind that others link to stands before them.
4. The kind in `record.rs` of [crates/actions](../crates/actions/src/record.rs), which is one group of commands and tools for all of them. They learn its fields from the server.
5. Its cells for the page, beside [contacts.ts](../apps/web/src/features/native-blocks/crm/contacts.ts). They follow from the description of the fields, as [columns.ts](../apps/web/src/sync/records/columns.ts) says: what each one shows, on which fields it can conflict, and what an edit sends. Write one yourself only where it shows something else than one field, such as a name in two parts. `links` names the fields with other records in them, so that the page reads those again when they change, and `joins` the kinds that `joined` can name. `follows` names the kinds that a worked-out field of this one is about, as the open deals of a company are. The page then reads its lists again when one of those changes. `words` are the sentences for a change that the name of its field does not make, such as a move to a stage. What a link says needs nothing here either: the page takes its words, its control and its order from the `Part` of the server. The table, the conflicts, the news, undoing and Recent changes follow from that.
6. Its place in the app. Give the kind a line in [lib/kinds.ts](../apps/web/src/lib/kinds.ts), which says what it has: a `table`, a `page` of its own and a `window` for adding one. A kind can have none of them. `just typecheck` then names every place that has something to say about it. Each kind needs its words, its look and its cells in [kinds.ts](../apps/web/src/features/native-blocks/crm/kinds.ts), and the trash, Recent changes, the window about an agent run and the messages follow from these. A `table` also asks for its address in `recordPages` in [place.ts](../apps/web/src/lib/place.ts), its first columns and its other tabs, a `page` for its head, and a `window` for how people add one. The list of pages, the menus and the search follow from that. The name of a record without a page leads nowhere, and nothing asks which kinds these are: use `kindsWith` and `hasPage`. There a kind also says what only some have. `views` are the tabs of its page, each with its conditions, first columns and order, and [deal-views.ts](../apps/web/src/features/native-blocks/crm/deal-views.ts) is the example. A condition names what an option means, because a team can rename the option. The device keeps the order and the columns of each tab by itself, as `deal/won`. `counts` says which records the number beside the page counts, and without it all do. `above` are the fields that the head of its page says, so its details leave them out, and `told` those that stand there only once they say something. `among` is the tab in which one stands that somebody opened from elsewhere. `aside` in its cells is what a value says beside itself, such as that it is late. `only` in its cells names those that nobody changes unless the record is so, such as why a deal was lost, and the words for whoever tries. `needed` are cells that nobody can empty, `ahead` days that have to lie ahead, and `together` fields of which one has to say something. `brings` of its `board` is what else a record says after a move to another option, until the server answered, such as the day on which a deal closed. The server decides all of that by itself, and the page only offers nothing that it would refuse. How people add one is its `Making` in [draft.ts](../apps/web/src/features/native-blocks/crm/draft.ts): what it starts with where a list is filtered, what a typed name means, what it is called and which fields it sends. Its window stands in `windows` in [forms.tsx](../apps/web/src/features/native-blocks/crm/forms.tsx), and most kinds only give `AddRecord` their fields. The buttons, the letter N, the plus of the CRM and the search follow from that. A kind with a `line` also has a line under its table that adds one from a name alone. By hand comes only a list of the new kind on the page of another one, as a company has its contacts. Nothing asks for a kind by its name, as in `kind === "company"`, because that takes every later kind for the other one. `just lint` refuses it.

   Opening its page, opening it beside its list and coming back to that list need nothing. [peek.tsx](../apps/web/src/features/records/peek.tsx) and [way-back.ts](../apps/web/src/features/records/way-back.ts) know no kind, and the address says what is open. The tabs of its page are a [PartRow](../apps/web/src/features/records/part-row.tsx), which has room for any number of them. A list that is no table, such as cards in columns, marks each box that scrolls with `data-keeps` and each thing that can have the keyboard with `data-spot`, as [use-scene.ts](../apps/web/src/features/records/use-scene.ts) says, and has [beside-button.tsx](../apps/web/src/features/records/beside-button.tsx) as its icon.
7. Its options and examples in [every_field.rs](../apps/server/src/database_tests/lists/every_field.rs), which compares each order and each filter with a list that is worked out in the simplest way. Its writers in [race/records.rs](../apps/server/src/database_tests/race/records.rs), and what it does while a workspace is deleted in [overlap.rs](../apps/server/src/database_tests/overlap.rs).

Before giving a kind to people, check the places that know how it differs from the others.

- [Tasks](../apps/server/src/native_blocks/crm/tasks.rs) keep the day, the person and the two fields of `completion`. Finish and reopen them together. The next step of a deal is worked out from its open tasks. Check that the client names the dependency in `follows`. Try finishing the first task from a second session with the board open. A reload can hide a missing dependency.
- When a change also makes a later record, see [reminders.rs](../apps/server/src/native_blocks/crm/deals/reminders.rs). The source says what it `watches`. With the source locked, `companions` finds the records to lock in their turn. Then `following` sees the settled values once. A change it makes cannot start another rule. Keep what the reminder was made for separately from what a person can edit. Try an undo, a repeated save, an owner who left and a restart partway through [existing records](../apps/server/src/native_blocks/crm/first.rs).
- [Files](../apps/server/src/native_blocks/crm/files.rs) say `needs_upload`. An upload may be waiting for its record. Check who can claim it, that a retry cannot use it twice and that cleanup leaves it alone until its deadline. Erase the last record that names the contents, and try deleting the whole workspace too. That goes through a database cascade. Check the disk after each, including after a restart. [How files are kept](adr/0017-files.md) also matters to setup, updates and Compose.
- The table has a `name` for lookups and order even if the person edits a different field. A [note](../apps/server/src/native_blocks/crm/notes.rs) keeps the optional title and generates a name for it. Keep `Kind::title` in step with that column. A generated `alike` also needs a line in `reorder` when the version of ICU changes.
- A title can be useful for finding a record without suggesting a duplicate. Give such a kind `titled` for a name lookup and `close` for a misspelling. Its `alike` gives nothing. In [find.rs](../crates/actions/src/record/find.rs) ask for it by `called`.
- For a long text, keep its first words beside it. The row function that a list calls and `Kind::summary` give only those words in `excerpt` and set `partial` to true. A direct read and a save use `load` and get the text. With `short` a read gives the same as a list. A field marked `document()` is read and written in [one Markdown format](../crates/actions/src/note/format.md). Save its first words as plain pieces and mention IDs. Resolve names in the workspace at read time, in the activity and on the lines about agent runs as well. After the lock, [documents.rs](../apps/server/src/records/save/documents.rs) merges changes to different lines. A disputed line stays as saved. The reply keeps all three versions of that line even if nothing else changed, so that a lost answer can be sent again. Erasing clears the lines and the request digest. Check those answers after editing the text, since a new record has no old values to give away. The page keeps such a record apart from a whole one. `lacks` says that a cell has a text that is not there yet, and `showWhole` reads it. `Place` and an edit do both by themselves. Never show `excerpt` as the text.
- A page about a whole kind can ask a list for more than its rows. With `overall` the answer also counts all records of the kind and names everybody who added one, whatever the filter leaves out, and `by` keeps those of one writer. With `lines` it says of each row what its text says where a search found it. All of it comes from the same moment. `records/subjects` finds what records of a kind can be about, first those that have some. [notes-page.tsx](../apps/web/src/features/native-blocks/notes/notes-page.tsx) is the example.
- A link to several kinds uses `Link::to_any`. Each value has both `kind` and `id`. Give the row one foreign key per kind and check that exactly one is filled. [About](../apps/server/src/native_blocks/crm/about.rs) also shows how to search, sort, filter and let go of those links. Each key begins with the workspace, and each needs an index. Check the predicate too if the index covers only some rows. Use `about::links!` for these links. The default methods of `Kind` know none of them. Try erasing the only subject, one of two, and a former subject. Check both the current text and earlier versions.
- Add a list page to `PAGES` in [answer.rs](../apps/server/src/agents/answer.rs) if it has one. Check `the_page` for one record too. Open the link in the app. A note has its own address, a task leads to the list and a file has neither. Check the help, the introduction and the size of the tools in [tools.rs](../apps/server/src/agents/tools.rs). Add the kind to `every_link_to_a_record_has_an_index` and give the [seed](../apps/cli-dev/src/seed/records.rs) an example for a second member to read. Try a change through an agent and check [what the person sees](../apps/web/src/features/records/run-line.tsx). Put the commands and tool arguments in the [feature map](../.agents/skills/verify-snowblocks/features/README.md).
- For a new request, give its action the operation or say why there is none in [without.rs](../crates/actions/src/without.rs). Run `just generate-api`. Check [what the desktop app forwards](../apps/desktop/src/host/way.rs) and run `just desktop-check`. If it needs longer, compare `patience` in [router.rs](../apps/server/src/router.rs) with `removes_much` in the desktop app. A client can give up while the server is still working.

Never write `record_revisions`, `record_changes` or `changed_records` yourself. `just check-sql` lets only [save.rs](../apps/server/src/records/save.rs) do that, and [forget.rs](../apps/server/src/records/save/erase/forget.rs) empty them, and `just check-rust` refuses an engine that names a kind. For the page `just lint` refuses an engine that imports a block, and a comparison with the name of a kind anywhere. The history has the ID of another record and never its name. A new table with something about a record has to lose it when the record is erased. `nothing_is_left_of_what_was_erased` looks through every column of every table for what it saved, so save one of the new kind there. A key to a record needs an index of its own that begins with its columns, or erasing reads a whole table. `every_link_to_a_record_has_an_index` finds one without.

**To show or change a value** anywhere in the client, use what is in [features/records](../apps/web/src/features/records), inside a `RecordsProvider` and once `useFields` has the fields of the kind. `FieldLine` is one field on a page with all its values, or with the first of them where people choose them together, `Place` is one value on a page, `Editor` is the bare control for a cell of a table, and `Value` only shows it. `Activity` is what happened, to a record, to some of its fields, in a run or everywhere, and `Did` is one change as a sentence. A kind that the [timeline](adr/0025-the-timeline-points-to-entries.md) points to brings its line and, if it opens, its look as `OnTimeline`, see [on-timeline.ts](../apps/web/src/features/records/on-timeline.ts), and [joined.ts](../apps/web/src/features/shell/joined.ts) says in which order "What shows" has them. A new type of field gets its control in [editor.tsx](../apps/web/src/features/records/editor.tsx), its look in [value.tsx](../apps/web/src/features/records/value.tsx) and its sentence for a refused value in [notice.tsx](../apps/web/src/features/records/notice.tsx).

**When a value needs more than itself**, such as the reason for a loss, the block says so in one place, and no control has a rule of its own. The provider takes a `block` with `choose`, which hears every choice before it is saved, wherever somebody made it, and gives true if it sees to it. [of-deals.tsx](../apps/web/src/features/native-blocks/crm/deals/of-deals.tsx) opens a window for a loss there, and [ending.ts](../apps/web/src/features/native-blocks/crm/deals/ending.ts) has the ways. What the window asked goes with the move as `also`, so the option and the reason are one save, one undo and one message. `card` and `words` are the messages that a block has for its own acts. A save that also changed another record says so in `follows`, and one that asked for `worth` has in `sums` what its records are worth together. A page never guesses either.

**A new field** is a column, its line in the function of the row, and its `Description`. The `Type` there decides how a value is checked, compared and shown, whether it identifies somebody, and what an agent reads about it. So the save, the history, the commands and the tools need nothing more. [field.rs](../apps/server/src/records/field.rs) has the types. A field of a team is a row in `record_fields` instead, and its value is in `own`.

**The [typed columns](adr/0030-own-values-in-typed-columns.md)** beside a kind let PostgreSQL select a page without opening every record. The triggers on the table copy a whole statement at a time, including the name and the time of deletion. A foreign key removes the copy on erase. A new kind with own fields needs the table, both triggers and its line in `rebuild_typed_values`. Its writers only write the record.

To check and repair the copy, run `SELECT * FROM rebuild_typed_values();` in PostgreSQL. Each row names the workspace, kind and record it repaired. No rows means everything agreed. Writes wait during the repair. Give it a workspace ID as its argument to compare just that workspace.

- **A field with money** has one value with its parts and their `total`, all exact texts and never numbers of JSON. The page and the actions read what somebody typed, by the [examples](../crates/actions/src/amount/examples.json) that both are tested with, and the server takes only the exact texts. A new example goes into that file and nowhere else.
- **A sum of deals** comes from [worth.rs](../apps/server/src/native_blocks/crm/deals/worth.rs), which alone knows what a deal is worth, and `Query::sums` adds up those that fit a filter. The database adds, compares and rounds. A page only writes the amounts out, with [amounts.ts](../apps/web/src/lib/amounts.ts).
- **What others add up to**, such as the open deals of a company, is a field that is worked out on reading. It is in no history. Its join adds up everything once, for a list that sorts or filters by it, and `of_few` is the same for an answer about a few records, which reads only theirs.
- **Since when something is so** is `Type::Days`. A record says `since`, the moment, and how many `days` that is ago in the time zone of the workspace. A list compares and sorts by the days. A page counts them from `since`, because the number of an answer from yesterday is wrong today, and `useToday` draws it again once the day is over. A deal also says `before`: how many days it was in each earlier stage.
- **A day of a record** is a `date` in its column. Its field names both with `Elsewhere::day`, so that a filter compares days and can use an index, and everybody else reads a text.
- **A board** is a kind with a `Board`: the field of its columns, their order without a hand, and the key of the order by hand. [board.rs](../apps/server/src/records/board.rs) reads any of them, and the kind keeps its own orders in `arrange`. In the client [board.ts](../apps/web/src/sync/records/board.ts) reads and follows it like a list, and `board` of the kind in [kinds.ts](../apps/web/src/features/native-blocks/crm/kinds.ts) names the field of the columns.
- **A rate** comes from `rates_of` in the database, for every currency that the workspace or the bank knows, and `factors_of` leads what closed deals kept to the currency of today. Nothing else multiplies. [bank.rs](../apps/server/src/bank.rs) only fetches what the bank published. A kind that keeps something in the currency of the workspace follows another one in `follow_currency`.
- **A field with a choice** has its options in `record_options`, for each workspace. The migration that adds the field gives them to every workspace, and `first_options` to each new one. `means` marks the one that the code has to find, whatever a team calls it. `Start::First` gives a new record the first one. A list that a field shares or that has another name than its key is named with `Description::choice_of`. If a team can change the list, the kind names it in `lists`, with a [`List`](../apps/server/src/records/options.rs) for its rules, and `having` finds the records that say an option. [save/options.rs](../apps/server/src/records/save/options.rs) does the rest, such as the move of the records of an option that goes, and its undo. [stages.rs](../apps/server/src/native_blocks/crm/stages.rs) shows a list with numbers and options that stay.
- **A link** is `Type::Link`, and [link.rs](../apps/server/src/records/field/link.rs) says what the engine does with it. `Link::to` has the kind that it leads to and a `Part` for each thing that it says about both ends, such as the job title of a contact at a company: a line of text or a choice, with its words. `.adds("new_company")` lets somebody add the other record with the link, and is the word for it in commands and tools. In a save the value is then `{"new"}` with the name in the place of `{"id"}`, and [newcomers.rs](../apps/server/src/records/save/newcomers.rs) finds the record or adds it in the same change. Its kind says in `called` what a name makes of it, also from who brings it, and in `close` whose names are almost the same. `.several` on the field allows more than one, and `.in_order()` on the link keeps them in the order in which they were added. The value is `{"id"}` with the ID of the other record, its parts by their own key, and a `place` if there is an order, also in the row. The field and each part need an `Elsewhere` that joins the other table, to sort by its name and to leave it out while it is in the trash. A field with one link gets the ID and each part as columns, and one with several has a table of its own. [contacts.rs](../apps/server/src/native_blocks/crm/contacts.rs) shows several links, and [visits.rs](../apps/server/src/database_tests/links/visits.rs), a kind that only the tests have, both. Its foreign key must not delete the record together with what it links to. An answer brings the records that it links to in `linked`, and the people that it names in `people`, so nobody asks twice.
- **What says who somebody is** is in `identities`, which only the save writes. What a record in the trash remembers has `trashed` there. A query that asks who has an address leaves it out. [ADR 20](adr/0020-who-somebody-is.md) has the rules.

## Prove it

```sh
just test-database
```

It races turns against a real PostgreSQL: many writers repeat operations and get cut off while people lose their role or their session. Nothing may be saved twice or after access ended, nothing may replace what its writer did not see, and the list has to be what its history makes. Add the writes of a new block to [race.rs](../apps/server/src/database_tests/race.rs), and what it refuses beside [turn.rs](../apps/server/src/database_tests/turn.rs). [overlap.rs](../apps/server/src/database_tests/overlap.rs) changes teams in two workspaces from many devices at once. A write that takes its locks in another order fails there, so add one that locks more than its workspace.

```sh
just test-all apart converge
```

It runs two journeys through the real page against two instances with the same workspace names:

- [apart.mts](../apps/web/test/apart.mts) follows four clients through edits, switches, a removal, a sign-out and an instance that stops. After each step it checks the rail, the contacts, Home, search, tabs, the open page, direct requests, every answer and what the browser kept.
- [converge.mts](../apps/web/test/converge.mts) lets several clients and an agent edit blocks and contacts at random while requests are lost, late or repeated, and something larger goes wrong in the middle. In the end each client has to equal a fresh read, and every edit has to be saved, or refused where its author can see it.

Both also break the instance on purpose, and pass only if they notice. `SNOWBLOCKS_SEEDS=100-200 just journey converge-browser` runs other sequences, each from its own seed. A run with a restore judges what was seen before it and after it separately, so nothing is excused because the database went back. A failure prints its seed. Chance also lies in how fast the browsers are, so repeat a seed a few times before you call it fixed. Moving the cards of a board has a journey of its own, `converge-board`, which is short and part of the full suite.

For a new block, add its records to what `converge.mts` edits and compares, to `follow` in [blocks.mts](../apps/web/test/blocks.mts), and to the places where `apart.mts` looks. For a new kind of record, add its fields to what [contacts.mts](../apps/web/test/contacts.mts) changes and reads, and its tables to `recordCopies` there. Then break its rule for conflicts and its check of access once, and see both fail. `just test-desktop` covers what happens at one instance while another is on screen.
