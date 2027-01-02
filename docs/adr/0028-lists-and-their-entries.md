# 28. An entry says what a list knows about a record

Date: 2027-01-02. Status: accepted.

## Context

[ADR 16](0016-one-pipeline-and-lists.md) gives a list stages and fields of its own. The same contact can be a guest of one event and a speaker at another. So what a list says about somebody cannot stand in the contact.

## Decision

**A list and an entry are kinds of record.** They are saved, listed, undone and put in the trash like [every other](0018-how-records-are-saved.md). An entry has an ID of its own, its list, one contact, company or deal, its stage with the day it came there, the fields of the list and who added it. It has no page, tasks, notes or files, because those belong to the contact, company or deal.

**A record is in a list once.** Whoever adds it again within 30 days gets the same entry back with its fields, in the first stage or in the one where they dropped it. The message says so. Undoing the removal brings back the stage too. After 30 days the entry is erased, and a new one begins empty.

**An entry is seen as long as its list and its record are.** A record in the trash, or a deleted list, hides its entries and changes none of them. So bringing either back needs no work on thousands of entries. Erasing the record erases its entries. A list that is erased, after 30 days or by hand, takes its entries, their history, its fields and its views with it, in parts if there are many. Its records stay.

**An entry that was taken out has no line in the trash.** It comes back by undo or from Recent changes. A second place to bring back something that is still in the CRM would only ask which one is right.

**A field of a list is a field of the kind entry that belongs to this list.** It works like [any own field](0021-fields-and-values.md). The stages of a list are its options, with colours and an order, and none of them means won or lost.

**The activity of a contact says that it was added to a list or taken out.** Its stages and values there stand in the history of the entry. Otherwise one event would fill the activity of everybody who was invited.

| Alternative | Why not |
| --- | --- |
| The stage and the fields in the record | Two lists would overwrite each other, and a list that is deleted leaves its fields everywhere |
| Only a link between list and record | No history, no undo and no filter of its own. All three would be built a second time |
| An entry for each time that somebody is added | Nobody can say which of two rows of one guest counts |

## Consequences

- Deleting and restoring a list is one change of one record, however many entries it has.
- A filter takes one step from the contact, company or deal, and never a second one from the entry.
- How long an entry stood in an earlier stage is only in its history. Lists have no statistics about stages.
- With leads an entry gets one more kind of record to point to.
