# Contacts

The people a workspace knows, which a person keeps from a terminal and an agent keeps with its tools, both at the same time. There is no screen for them yet.

## Sub-features

- **Adding** a contact with a name, several email addresses, or both. The first address is the main one.
- **An address belongs to one contact.** A second one with it is refused, with the ID and the name of the one that has it.
- **Editing** says what it replaced. Different fields merge. The same field, changed since the version that somebody read, is refused with both values, and nothing of that edit is saved.
- **The list** is by name, 50 at a time, with the number of all.
- **The history** tells who changed what and when, with the agent and its run if an agent did it.
- **Roles:** every member reads. The Owner, Admins and Editors change.
- **Following:** a request that waits for changes hears of a changed record by its kind and ID.

## How to get to it

In a terminal, or through an agent. The app shows none of it yet.

## Commands and tools

| Command | Tool |
| --- | --- |
| `record list` | `record_list` |
| `record show` | `record_show` |
| `record add` | `record_add` |
| `record edit` | `record_edit` |
| `record history` | `record_history` |

## Driving it

```sh
ID=$(just snowblocks record add contact --name "Ida Falk" --email ida@falk.example -w Tidewell --as felix | jq -r .record.id)
just snowblocks record edit "$ID" --version 1 --name "Ida Storm" -w Tidewell --as adam
just snowblocks record edit "$ID" --version 1 --add-email ida@storm.example -w Tidewell --as nora
just snowblocks record edit "$ID" --version 1 --name "Ida Holm" -w Tidewell --as nora
just snowblocks record add contact --name "I. Falk" --email IDA@storm.example -w Tidewell --as nora
just snowblocks record show "$ID" -w Tidewell --as mia
just snowblocks record history "$ID" -w Tidewell --as mia
just snowblocks record list contact -w Tidewell --as mia
```

Adam and Nora both decide from version 1, and both are saved, as versions 2 and 3. Nora's new name is refused with `records_refused` and the reason `changed`: she saw `Falk`, wants `Holm`, and it says `Storm` now. The second contact is refused with the reason `taken`, and `has` is Ida Storm, although the address was typed in other letters. Mia sees version 3 with both addresses, and three entries by Nora, Adam and Félix. The contact stays until the next `just fresh`, because nothing removes one yet.

```sh
just snowblocks record edit "$ID" --name "Ida Lund" -w Tidewell --as mia
just snowblocks record show "$ID" -w Tidewell --as oscar
```

Both are refused with `forbidden`. Mia is a Viewer, and Oscar is no member.

```sh
SEEN=$(just snowblocks api listRecordIds --kind contact -w Tidewell --as mia | jq -c '{mark, revision}')
just snowblocks record edit "$ID" --name "Ida Lund" -w Tidewell --as felix
just snowblocks api followBlocks --wait true --records "$SEEN" -w Tidewell --as mia
just snowblocks api followBlocks --wait true --records '{"mark":"00000000-0000-4000-8000-000000000001","revision":1}' -w Tidewell --as mia
```

The first answer comes at once, with the ID of Ida under `records.changed` and nothing of what she is called. The second has a mark that this workspace never had, and says `"known": false`.

`just journey agent-tools` runs an agent beside a person. To see an agent in the history, connect one as [Agents](agents.md) shows, or let it use a terminal that is [signed in](command-line.md). Ask for two changes: both entries have its name and the same `run`.

## Gotchas

- With `--as` the entry says `browser` and names no agent, also when an agent types it. Only a terminal that a person signed in says which agent is at work.
- Without `--version` an edit is compared with what the command read a moment before. It then replaces what somebody else saved since the person looked.
- An edit that changes nothing succeeds, has nothing under `replaced` and leaves no entry.
