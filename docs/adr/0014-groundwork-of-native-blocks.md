# 14. How native blocks keep their records and work together

Date: 2026-12-27. Status: accepted.

## Context

[ADR 13](0013-one-suite-on-the-crm.md) makes the native blocks one suite with the CRM as its base. This record says how that works underneath: where records live, how blocks tell each other what happened, and what a person can take back.

Contacts and companies are saved, listed and remembered as it says here. Every other part arrives with the first feature that uses it, so it is tried on something real, and it can change with what we learn.

## Decision

**Every block uses the same sync engine.** Changes show at once and reach everyone who has them open. The engine holds lists of any size, and later keeps contacts, companies and deals on the device. [ADR 18](0018-how-records-are-saved.md) says how a record is saved, and [ADR 19](0019-lists-of-any-size.md) how a page keeps up with many.

**A lead and its contact are two linked records.** Leads keeps what was found, with its source. The CRM keeps the contact. When a lead becomes a contact, the CRM finds or creates the contact, and the lead points to it from then on and shows its current details. Nothing is copied back and forth.

**Our fields are columns, and a team's own fields sit beside them.** The values of its own fields are in one JSON column of the record, and one table describes the fields. Every block [does it the same way](0021-fields-and-values.md). A team cannot make its own kinds of records yet.

**An email address or a LinkedIn profile [says who somebody is](0020-who-somebody-is.md).** A person can have several addresses, and each belongs to one contact or company. A company is found by its web domain, never by that of a free mail service. The same phone number or name only suggests a duplicate, also in an import. A contact can belong to several companies, each with its own job title. One of them is the main one.

**What a person typed wins.** Information that arrives by itself fills empty fields and updates what the same source wrote before. Someone who starts an import can choose to overwrite.

**Blocks call the CRM directly, because it is always there.** Everything else that happens is saved as a fact, such as "a reply arrived", together with the change itself. One list in the code says what follows from each fact, and the compiler complains when a new one is missing there. Each reaction is a job of its own that can be tried again. Automations start from the same facts. Outreach also checks for a reply or an opt-out right before each message goes out.

**Work in the background waits in a table in PostgreSQL.** An instance needs no other service for it. The table comes with the first job that somebody waits for, a change of many records at once. What only has to happen some time, such as emptying the trash, is done once an hour as today.

**The timeline of a contact points to records.** Each block keeps the content, so a message or a meeting exists once and its own rules of access apply. Until the first block has something to point to, the timeline is the [history](0018-how-records-are-saved.md#one-history-for-all-blocks). It is told from the start as a mixed list in the order of time, where each entry says what it is. The timeline of a company has the entries of the contacts that are linked to it now too.

**What belongs to one native block is in a folder `native_blocks`, and nothing else is.** This holds on the server, in the actions, in the command line and for the tests of a block, and as `features/native-blocks` in the web client. The name is long because both halves mean something else alone: a block is any app on the rail, and native is the desktop app. What all blocks need to keep records, such as saving, history, lists and fields, is in a folder `records` that knows none of them. The actions for records are [one group for all kinds](0010-one-table-of-actions.md). Migrations are one history for the whole server, because other blocks link to the tables of the CRM. The settings of a block are saved for each workspace.

**A block uses the records and the CRM, and no other block.** On the server it may use what the CRM offers to others, and the CRM uses no block. In the web client no block imports another one, also not the CRM, and only the shell brings them together. That can change for the CRM once a block needs a part of its screens. Checks find each block by its folder, so a new one is covered without being named anywhere.

**In Rust a block is a folder and not a crate of its own.** In December 2026, with 25,000 lines in the server, `cargo check` took 1.1 seconds after an edit, so a crate would save next to nothing. It would first need the platform, the records and a part of the accounts as crates below it. We look again when that check takes more than 5 seconds. To measure it, add a function to the end of `records/save.rs` and time `cargo check --locked -p snowblocks-server`, three times in a row on a machine that does nothing else. A block that uses only the platform, the records and the CRM can become a crate then.

| Alternative | Why not |
| --- | --- |
| A ready-made sync engine, such as Zero | One more service for everyone who hosts Snowblocks |
| One record for a person, as a lead and as a contact | Thousands of strangers in every list, search and permission of the CRM, or a filter that nobody may forget |
| Two copies of a person that keep each other up to date | They come to differ, and nobody knows which one is right |
| A table or a column for each field that a team adds | The database changes while people work, in every workspace differently |
| Each block listens for the others by itself | Nobody can see in one place what a reply sets off |
| Native blocks beside everything else in the code | With ten of them nobody sees what is a block and what is Snowblocks itself, and a check needs a list that somebody keeps by hand |

## Taking something back

The history of a record names the person, import or block behind each change. If an agent did it for a person, it names both.

- **A change** can be undone, one or a whole bulk edit or import at a time. What somebody changed since stays.
- **Merging** keeps one record, and links to the other lead there. A preview shows which values win, and a filled value beats an empty one. A merge can be undone until somebody changes the record that was kept. After that nobody can say to whom the newer values belong, and undoing it would lose them.
- **Deleting** moves something to the trash for 30 days, also a list, a note, a task or a file. The same person can be added again meanwhile. "Erase now" is for privacy requests. It removes the person from every block at once, and keeps only the address of someone who opted out, so that nobody writes to them again.

When two people change the same field, the second one sees both values and chooses, as today.

A block that comes back after it was removed holds overdue messages until someone has looked at them. A reply or an opt-out counts also while the block is off.

## Consequences

- Everyone in the workspace sees all records of the CRM. Synced email is the exception, as [ADR 15](0015-mail-and-calendar.md#who-sees-what) says.
- The first records of the CRM set the pattern for all blocks. They need a version on every record, an ID that is never used again, and one way to save each kind of record. Those are hard to add later.
- Lists, imports and searches work in pages and batches, so that a workspace can grow to millions of records. We do not test or tune for that size yet.
- A lead that became a contact needs its link in every list that shows it. If most leads became contacts, or lists of leads were small, one record would be simpler and we would look at it again.
- A conversation in Outreach is with a lead or a contact, and is the one place that has to handle both.
