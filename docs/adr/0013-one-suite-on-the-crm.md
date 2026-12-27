# 13. Native blocks are one suite, and the CRM is its base

Date: 2026-12-27. Status: accepted.

## Context

[Native blocks](../../GLOSSARY.md) were meant to be independent apps that hand each other data by copy and paste, import and links. That lets a team take one and leave the rest. It also means that Booking, Outreach and Projects would each need their own idea of who a customer is, and that a founder has to connect them. Saving that work is why a small team buys a suite.

Nothing of this is built yet. This record guides the first native blocks, and it can change with what we learn from them. [ADR 14](0014-groundwork-of-native-blocks.md) says how it works underneath.

## Decision

**Contacts, companies and deals live in the CRM, and the CRM is in every workspace.** It cannot be removed or taken off the rail, and stands at the top of it. Every other native block is optional and works with the same contacts and companies. Someone who books a meeting is therefore found or added in the CRM, with the meeting on their page. What belongs to a block that is not there does not show.

**Leads are kept apart from contacts.** A list of thousands of strangers would bury the people a team knows. A lead becomes a contact after a real reply or a booking, or when a member adds it. The team can change when. An automatic answer, a bounce or an opt-out is not a reply. The lead stays in Leads, linked, with its source and research, and the contact holds the current details.

**Each block keeps its own records, and a contact has one timeline.** It shows the important moments from all blocks, also from the time as a lead.

**Removing an optional block stops its work and keeps its data.** The data goes only when someone deletes it on purpose. Adding the block again brings it back, and nothing is sent until someone says so.

**External and custom blocks stay as they are.** A team can keep another CRM. Its data then passes through the CRM of Snowblocks, and an [automation](../../GLOSSARY.md) or an import and export carries it over.

| Alternative | Why not |
| --- | --- |
| Independent blocks that people connect | Everyone builds the same connections, and each block has another copy of the same customer |
| A shared list of contacts below the blocks, and an optional CRM | Two places for the same people, and one more thing to explain. Without a CRM it would soon need what a CRM has |
| Any CRM can take the place of ours | Every block would have to work with the least that all of them can do |

## When something happens in one block

Blocks should work well together from the start. When something happens in one block and most teams would expect another to react, we build that in. Where sensible teams would disagree, it gets a switch, with a careful default. A team's own process, with waiting, branches, AI or other apps, is an automation. We respect what a person changed by hand, and the history shows what a block did by itself. This is a guide, and we can revisit it for each block.

For example:

- A reply stops the sequence. That is built in.
- A booking creates a deal. That is a switch, and it starts off.
- Someone who missed a meeting gets a message two days later. That is an automation.

## Settings of a block

Snowblocks should work well before anyone opens Settings. We choose a good default, and add a setting only where sensible teams differ or only the team knows the answer, such as its currency or sending days. The settings of a block apply to the whole workspace. The Owner and Admins change them, and everyone can see them. Personal choices stay with the person, and choices about one sequence or meeting type stay with it. Basic safety, such as respecting an opt-out, is not a setting.

## Consequences

- The CRM comes before the blocks that need contacts, and a change to its contacts and companies touches all of them.
- A workspace that wants only one other block has a CRM too. It has to be quiet when nobody uses it.
- An import, a copy or a match by email address can set off work in another block. Each block has to say what does, and never overwrites a contact silently.
- The [personal layout](../../GLOSSARY.md) gets one block that nobody can move.
