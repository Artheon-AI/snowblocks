# Deals

What the team hopes to sell, to which company or contact, and how far it is. People change deals in a terminal and agents with their tools. What every kind of record can do is on the page about [contacts and companies](contacts.md), and here is only what is different.

## Sub-features

- **A deal is about somebody:** a company, a contact or both, up to 50 contacts. Without anybody it is refused, and so is taking away the last one. Once both were erased, it can still be changed and moved.
- **The name** is that of the company or else of the first contact, until somebody gives it one. A deal whose name is emptied gets that name again, and keeps the one it has if all of them are in the trash. A contact without a name goes by the address.
- **A company or a contact that nobody has** comes with the deal, with `new_company=` and `new_contact=`, as one change. A new contact then works at the company of the deal.
- **What a contact does in a deal** is their role there: Decides, Signs, Uses it, On our side or Introduced us. It has a history and an undo like every value.
- **The stage** is New, Meeting, Proposal or Negotiation, and a new deal starts in the first. Won and Lost are refused in every way, with the words that this comes later. An unknown stage, type or role is refused with those that there are.
- **Since when** a deal is in its stage is kept for each stage that it was in. An undone move does not count, and the stay before it goes on as if nothing had happened.
- **Two people who move one deal** to two stages: the first one counts, and the second hears who moved it where, with their agent if it was one.
- **Searching** finds a deal by its name, its company and its contacts, but not by those in the trash.
- **Two deals with one name** are look-alikes only at the same company. A name that fits several is refused with the company of each, and the list in a terminal says the stage and the company behind each ID.
- **In the app** no list, menu or search leads to a deal. Recent changes and the trash name them, and a press there or the link in an answer to an agent opens one.
- **Whoever is in the trash** is not shown in a deal, without a word about it, and stands there again once they are back.
- **Roles:** every member reads. The Owner, Admins and Editors change.

## How to get to it

In a terminal or through an agent, with the [commands and tools](contacts.md#commands-and-tools) of every record. In the app from **Recent changes** and the **Trash** of the CRM. The address of one ends in `?page=record-deal-<ID>`.

## Driving it

### From a terminal

```sh
DEAL=$(just snowblocks record add deal name=Pilot new_company=Fjellpost new_contact='{"contact":"Ines Moreau","role":"Decides"}' expected_close=2030-05-31 type="New business" -w Tidewell --as felix | jq -r '.records[0].id')
just snowblocks record list deal --search ines -w Tidewell --as mia
MOVE=$(just snowblocks record edit "$DEAL" --version 1 stage=Proposal -w Tidewell --as nora | jq -r .change)
just snowblocks record edit "$DEAL" --version 1 stage=Meeting -w Tidewell --as adam
just snowblocks record undo "$MOVE" -w Tidewell --as nora
just snowblocks record remove "$DEAL" -w Tidewell --as nora
just snowblocks record restore "$DEAL" -w Tidewell --as nora
just snowblocks record history "$DEAL" -w Tidewell --as mia
```

The first answer has Fjellpost and Ines Moreau under `also`. Mia finds Pilot by the name of its contact, in the stage New. Adam is refused with `records_refused` and the reason `changed`: he wants `Meeting`, it says `Proposal`, and `changed` names Nora. The history has five entries, and the one with the move says `taken_back`.

```sh
just snowblocks record add deal name=Nobody -w Tidewell --as nora
just snowblocks record edit "$DEAL" stage=Won -w Tidewell --as nora
just snowblocks record edit "$DEAL" stage=Offer -w Tidewell --as nora
just snowblocks record edit "$DEAL" company= -w Tidewell --as nora
just snowblocks record edit "$DEAL" contacts-="Ines Moreau" -w Tidewell --as nora
just snowblocks record edit "$DEAL" stage=Meeting -w Tidewell --as mia
```

All but the fourth are refused: with `Choose a company or a contact.`, because winning comes later, with the six stages under `choices`, because Ines is the last one, and with `forbidden`, because Mia is a Viewer. Afterwards Pilot, Fjellpost and Ines Moreau stay. Move them to the trash with `record remove`.

### What a deal is worth

Nothing here yet.

### Currencies and rates

Nothing here yet.

### Won, lost, open again and paused

Nothing here yet.

### The pipeline in one answer

Nothing here yet.

### Many deals

Nothing here yet.

### Stages and reasons

Nothing here yet.

### The tables of deals

Nothing here yet.

### The board

Nothing here yet.

### A card

Nothing here yet.

### Changing deals in a table

Nothing here yet.

### Moving cards

Nothing here yet.

### The page of a deal

Nothing here yet.

### Contacts with roles, and the deals of a company or a contact

Nothing here yet.

### Adding a deal in the app

Nothing here yet.

### Winning, losing and pausing in the app

Nothing here yet.

### The settings of the pipeline

Nothing here yet.

### What an agent changed

Nothing here yet.

### Erasing somebody who is in a deal

Nothing here yet.

## Gotchas

- A deal that is called like its company makes that name fit two records. `record show Fjellpost` then answers with both IDs. A company in a field, such as `company=Fjellpost`, is not in doubt.
- A deal keeps its name after the company or the contact with that name was erased.
