# 18. Every record is saved in one way, and can be taken back

Date: 2026-12-27. Status: accepted. Changed on 2026-12-30: a save can add and finish other records, a long text is joined and merged, and the records of somebody who left can go to another person. Changed on 2027-01-02: fields and shared views are saved in the same way, a change of more than 500 records is a job, also when records are handed over, and a person can have a run.

## Context

Contacts, companies, leads and messages come in large numbers. People change them, and so do agents, imports and later mailboxes and automations. [ADR 5](0005-database-access-and-writes.md) keeps them out of the shared turn, because a turn locks the workspace. [ADR 14](0014-groundwork-of-native-blocks.md#taking-something-back) promises that a change, a whole import and a deletion can be taken back.

The first records set the pattern for all blocks, so we tried this against PostgreSQL with 100,000 contacts, eight editors and two imports at once.

## Decision

**`Save` stands beside `Turn`, and everything that changes a record goes through it.** One save holds up to 500 records of any kinds, and all of them are saved or none. A contact with its email addresses and its companies is one record, and so is a deal with its contacts.

1. It locks the row of the workspace only against deletion, then the session and the membership, and checks the role. A turn and a save do not wait for each other, with one exception: whoever changes the [currencies](0022-money-and-rates.md) of the workspace waits for the saves that began, and later ones wait for that change. All saves hold the currencies together, before they read or lock anything else. So no deal gets an amount in a currency that goes at the same moment, or closes with a rate to one that the workspace no longer has.
2. It locks the records by their kind and ID, companies before contacts and contacts before deals, then the [identities](0020-who-somebody-is.md) by their text, and then the records that a new link leads to, those only against erasing. A card that gets a place on a board, or a record that is erased, then needs the [orders of its columns](0024-the-order-on-the-board.md), by the ID of the column. The order is always the same.
3. The kind of record applies its rules, as plain functions without a database.
4. The last statements take the next revision of the workspace, and write the change and its history.

**A rule can change a record that nobody named.** A won deal makes its company a customer, in the app, in a terminal and for an agent. If each of them had to ask for that, one would forget it. So the server adds the company to the save and locks it in its turn. Both are one change, with one undo.

**The list of a choice is changed in a save as well.** Whoever removes a stage moves its deals in the same change, up to 500 of them. With more it is [a job](0031-changes-of-many-records.md). Own fields and [shared views](0029-views-and-filters.md) are changed in a save too, so a removed option and the filters that follow it are one change with one undo. A save that gives a record an option and one that removes this option wait for each other. This lock comes after the membership and before any record: many who give the option hold it together, and whoever removes it holds it alone. So a move into a stage that is removed at the same moment either comes first and goes along, or hears that the stage was removed. Moves between other stages go on meanwhile. A save that leaves the choice of an option to the server, such as a new deal without a stage, waits for every change of options, and so does an undo. The undo of a change of options holds all of them alone, after the place where those wait who take back the same change. A removal reads the records before it locks anything, and under the lock only those again that somebody changed since.

**A link can name a record that nobody has yet.** Somebody types the company of a contact, and nobody has it. The contact and the company are then added in one change, with one undo. If a record of exactly that name is there, the link leads to it. A name identifies nobody, so nothing in PostgreSQL stops two companies with one name. So a save with such a name waits for every save that adds a record in this workspace, and they wait for it, before any record is locked. When two people name the same new company in the same moment, the second one gets the company of the first, and nothing is refused.

**Who acts is given to a save.** It is a person with a session, or the server itself when it empties the trash. An import, a mailbox or an automation becomes one more case. Nothing in a save may assume that there is a session.

**A workspace counts the revisions of its records in a row of their own.** It is one number for all kinds, without holes, and each has a random mark like a position has. The row is taken last. Only the history comes behind it, and what a kind keeps with the number of the change, such as [the stays of deals](0023-stages-stays-and-endings.md#stays). Moving 500 deals, the most in one request, held the row for about 40 ms, half of it for the stays.

**A save keeps the own values that it does not know.** A page or a command may be older than a field. It sends what it changed, and every other value stays.

**A client may choose the ID of a new record.** Repeating a lost request then creates nothing twice. An ID is never used again, also not after the record was erased.

**Everything that does not fit is named at once.** When a save of 200 records is refused, the answer lists each record that stands in the way and why.

| Alternative | Why not |
| --- | --- |
| Records take a turn as well | One import would hold up everyone in the workspace |
| The number of the revision in the row of the workspace | A save would wait for each turn, and a turn for each save |
| Take the revision first | While two imports ran, an edit took 24 ms in the middle, and 1.8 ms with the revision last |
| Lock what comes first | Eight writers that shared 40 addresses ended each other all the time. In a fixed order none was ended |

### Two people change one record

**An edit says for each field what its person saw and what they want.** The server compares only that field. If it still has what they saw, the new value is saved. If it has what they want already, there is nothing to do. Otherwise nothing of the edit is saved, and the answer has both values. So two people who change different fields never hear of each other. The text of a note is the one field that is compared [line by line](0027-notes-that-several-people-write.md).

**Each address, number and company of a contact is a field of its own, found by its value.** Two people can add one each at the same moment. Which one is the main one is a field too. Whoever removes the main one leaves the choice to the server, which takes the next in the same change.

### One history for all blocks

**A change is one row, and each record in it another.** The change has the revision, the person, the agent with its name, where it came from, its run, the time, and the change that it takes back. The row of a record says what happened to it, with the value before and after for each field that changed. A new record has no values there, because it has them itself. The random mark of a change is also its ID, with which people and agents name it.

**The history names another record by its ID and never by its name.** Otherwise a name would stay in it after its record was erased.

**A save can add, change or finish another record that follows from it,** as a lost deal gets [a task to try again](0026-tasks-and-the-next-step.md). Both are one change with one undo. What follows never sets off something else.

**The texts of a note stand once for each stretch of writing.** [ADR 27](0027-notes-that-several-people-write.md) says how. Each save still has its own row, revision and mark.

**What an agent does in one go is a run.** A new one starts after the agent changed nothing for ten minutes. The change keeps the name of the agent, also when the person disconnects it later. An agent that works in a terminal is named as well, by what the command line recognises. That name is a claim, like the one with which an agent registers. A person has a run as well when they change [more than 500 records at once](0031-changes-of-many-records.md): all parts of that job are one.

**In the list of everything a run stands once, at its newest change,** with how many changes it has and how many of them still count. Otherwise an import would fill the list, and so would its undo. The run has its own list with each change, and a change of many records can be read with all of them. A run that goes on while somebody reads stays where it was when they began, so they meet it once.

### Take it back

**Undo is a change of its own.** Every Editor can undo what anyone did, and undo the undo. A field goes back only if it still has the value that the change gave it, and the answer says which fields stayed, why, and what they have now. A record that was added goes to the trash, unless it changed since. A deleted one comes back.

**A change is in force until a change that is in force takes it back.** A record changed since a change if a later one of it is in force and is not an undo. Nothing else is marked: undoing an undo puts the first change in force again, and whatever has to know whether a change counts asks `in_force`. Whoever takes back a change waits for anyone who takes back the same one or an undo of it. They cannot wait at its records, because these may be erased.

**A company that others joined stays.** An agent adds somebody and their company, and a colleague adds a second contact there. Undoing the agent then leaves the company and names it, or the second contact would lose it. The same holds for a company that somebody added by its name in a link, and for one that was changed since.

**A run is undone change by change, from the newest.** Whoever does it first sees what is in it, and can take back single changes instead.

**One request undoes a part of a run and says what is left.** It goes on until it has touched 500 records, and does at least one change. Each change is undone in a save of its own. So a request that stops halfway leaves whole changes behind, and repeating it goes on with the next one that is still in force. An undo that found nothing to put back is written down too, or the next request would try it again. The history then says of the change that it was taken back and that its values stayed, and open pages hear of it like of any change. An undo never belongs to the run that it takes back, also when the same agent does it. What that agent does after the undo began is a new run, and is not taken back.

**A person is told what their agent changed, until they are done with it.** Agents work while nobody looks, so the newest run of each person has a line over their pages, and each record that it changed has one for everybody. Only the newest counts, or the lines would pile up. An older run never has one again, also when the newer one is undone. The server decides when a line goes, for both lines in one place: when the person keeps the changes, when a newer run of theirs begins, when nothing is left as the agent made it, and on a record after seven days. A value is no longer the agent's once anybody changed it, also when they come to the same value later. Otherwise the line would name an agent for what a colleague decided, and its Undo would take that back. That they were kept is saved with the run, so it holds on every machine. What the agent does after that is a new run, or nobody would be told of it. An agent cannot keep its own changes, or it could take away the look that a person should have.

**A part of a run can go back alone, and that is an ordinary change.** Somebody undoes one value or one record in the list of what an agent changed. The change of the agent stays in force, because the rest of it still counts. So the undo of a part restores only what still is as the agent left it. That can be the whole record: one that the agent added goes to the trash, and one that it deleted comes back. The undo stands in the history as a change of its own, and can be undone by itself.

**An undo has the ID of its first request.** Whoever repeats it with that ID goes on with it and hears what it did in all, so a lost answer costs nothing. What stayed is kept beside the history for this, and goes when the record is erased.

**Undo compares values and not who wrote them.** Somebody sets a field from A to B, somebody else to C, and a third person to B again. Undoing the first change then sets it to A, although the third person wanted B. We accept that. A stricter rule would undo a change only while it is the last one of its field. Then a run that changed one field twice could not be undone: taking back its second change is itself a newer change, and would block the first.

### Somebody leaves

**Their access ends first, and then their records go to somebody else.** Whoever removes a member chooses who gets their records and open tasks. Whoever removed them is who hands over. More than 500 records are [a job](0031-changes-of-many-records.md) with one undo, and it can be done later too. If it came first, the person could work on and take new records meanwhile. Without a choice everything stays with whoever left, marked as such. An undo gives nothing back to somebody who is not a member any more. It says so, and the records can be handed on again. The accounts know nothing of the kinds of records: each kind says which of its fields goes over. Closed deals go too, and [past results count for the current owner](0023-stages-stays-and-endings.md#consequences).

### Trash and erasing

**Every Editor can delete a record and bring it back for 30 days.** After that the server erases it, in batches, once an hour, with the notes, tasks and files that are about nothing else. The page of a deleted record says so, because nobody is asked then. A batch that does not fit into the time for a write is halved, and a workspace where something fails holds up no other.

**Only the Owner and Admins erase something earlier, and only from the trash. No agent can**, as with [handing over a workspace](0011-agents.md#what-it-can-never-do).

**Erasing removes the record, its addresses, every value of it in the history, and the digests of the changes it was in.** What stays is its random ID, and who changed and erased it and when. A digest could tell whether somebody with a certain address was in a change. Without it, repeating that change is refused and saves nothing. The digest has only the ID of a record that a save named and left as it was, because no change of that record leads to it.

**Erasing a company changes a contact only if they have another one.** That becomes the main one, with a line in their history. Whoever had only this company sees no difference, because nobody was shown a company in the trash.

**Erasing a contact leaves their deals and takes the person out of them.** Results of the past count these deals. A deal is often named after a person, so the whole name, the addresses and the numbers of the contact become "Removed contact" in the name and the note of every deal that they are or were in, also in [earlier endings](0023-stages-stays-and-endings.md#endings). Only whole words are replaced, so that removing Mark leaves "market" alone. Where a text is too full for these two words, "…" stands for the person, so that nobody else's words have to go. The history of these deals loses the old texts of both fields, and an undo that is still open can no longer bring them back. Nobody can correct the note of an earlier ending, so there a first or a last name alone goes too, with or without capitals. The deals of an erased company keep their names, because a company is no person, and get a line in their history.

**A first or last name alone in today's text can mean somebody else.** "Erase now" lists these passages for a person to correct first. In tasks, notes and file names that are or were about the contact, and in notes that mentioned them, older texts lose that name too. This includes both ends of a stretch of writing and what an undo wanted to put back. The word must have the capitals of the name, or start with a capital if the name was saved in small letters. Erasing May Hill takes out "May" and leaves "may". Accents make no difference.

**The latest value of each field in the history still has to agree with the record.** An undo compares it with what is there now, and the next writer can start from it. Changing a title leaves the latest version of the body in place. If somebody corrects a name only after the erase, the version just before that correction still has it.

**A separate list shows what stays in texts that were never about the contact.** It finds full names, email addresses, phone numbers and profile links, including earlier ones, in tasks, notes, file names, deals and their earlier losses, company names and descriptions, and job titles. It looks inside links too. These passages may mean somebody else, so changing one never holds up the erase.

**A deal can lose its last contact or company that way, and goes on.** It then shows its name alone. It can still be edited, moved, won and lost, and nobody has to name a new company first, because the deal was real. Only a person who takes away the last one by hand is refused. A contact or company in the trash is hidden and still counts as there, so a restored one is back in its deals.

**Erasing locks the records and all contacts and deals of their companies first, and then what identifies them, like every save.** A save that adds a contact by its address holds the domain before it reaches the company. If it met somebody who erases that company, each could wait for the other. PostgreSQL would then end one of them after a second. Nothing of that one is saved, and repeating it works. It does not come to that as long as only a record in the trash is erased, because such a record holds no domain any more. A save that names the erased company by its ID waits, fails, and hears that it is not there when it is repeated.

## Consequences

- **The strongest argument against this:** two ways to write are more to learn than one. A block with a few shared things, such as its settings, uses a turn. Whatever people keep many of is a record.
- One edit takes 0.3 ms in PostgreSQL. A batch of 500 new contacts takes 21 ms while others work.
- Whoever adds a contact to a company waits for an import of 500 contacts into the same company. With 60,000 contacts that is 18 ms in the middle and 84 ms at most, and 1 ms beside an import into other companies. In an instance that was empty a minute ago it was 320 ms, because PostgreSQL did not know the size of its tables yet.
- The history is never shortened. An edit of one record takes about 550 bytes, and each further record of the same change 220.
- Whoever is erased by the server after 30 days can still stand in a current text by their first or last name alone, because nobody sees the list then. What somebody leaves in the separate list of contact details stays there and in earlier versions in the history.
- A name is found as it was written, with or without accents. Another case of it, as in Czech, a name without the middle one and "ue" for "ü" stay, and so does a number with the prefix of another country.
- A copy of the database still has whoever was erased after it was made. [The page about copies](../restore.md) says how to erase them again.
- Erasing a company with 20,000 contacts takes under three seconds, and whoever changes one of these waits for it.
- Erasing many records can take [longer than two seconds](0019-lists-of-any-size.md#erasing-many-records) where the history is not in memory. Saves of other records go on meanwhile, at most two seconds later. A save of a record that names one of the erased is given up after two seconds and the app sends it again until the erase is over. What somebody typed into a note stays, and they look through it before it is saved. On the command line it ends with "Nobody knows whether this was done", and nothing was saved.
- A test races writers that share records and addresses, also while others undo, delete, bring back and erase. It fails when the fixed order is gone.
