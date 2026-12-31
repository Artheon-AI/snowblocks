# Tasks

Give someone a task for a day and link it to the people and deals they need.

## Sub-features

- A task needs a title of up to 400 characters. It can have a due day and one owner. Without a choice it goes to the person adding it. An empty owner leaves it unassigned.
- About takes up to 50 contacts, companies and deals together. It can stay empty.
- Two tasks can have the same title. Give an ID when more than one fits.
- Every member reads. Editors, Admins and the Owner can change each other's tasks.

## How to get to it

In the terminal use the kind `task`. An agent uses the same kind.

## Commands and tools

Use the [commands and tools of all records](contacts.md#commands-and-tools).

| Command | Tool |
| --- | --- |
| `task finish` | `task_finish` |
| `task reopen` | `task_reopen` |

## Driving it

```sh
DEAL=$(just snowblocks record add deal name="Harbour visit" new_contact="Ada West" -w Tidewell --as nora | jq -r '.records[0].id')
TASK=$(just snowblocks record add task "Call Ada" due=2030-03-04 about="Ada West" about="$DEAL" -w Tidewell --as nora | jq -r '.records[0].id')
just snowblocks record list task --where "about is Ada West" -w Tidewell --as felix
just snowblocks record show "$TASK" -w Tidewell --as felix
CHANGE=$(just snowblocks record edit "$TASK" --version 1 owner= due= -w Tidewell --as felix | jq -r '.change')
just snowblocks record undo "$CHANGE" -w Tidewell --as nora
just snowblocks record remove "$TASK" -w Tidewell --as nora
just snowblocks record restore "$TASK" -w Tidewell --as nora
just snowblocks record history "$TASK" -w Tidewell --as nora
```

The list finds the task. Its page in the terminal names both records and Nora. The history starts with the return from the trash. The task, deal and contact stay.

### A line with a day and a person

### Finishing, reopening and the next step

```sh
just snowblocks record edit "$TASK" due=friday -w Tidewell --as nora
just snowblocks record list deal --where "next_step is filled in" --sort next_step -w Tidewell --as nora
just snowblocks task finish "$TASK" -w Tidewell --as felix
just snowblocks task finish "$TASK" -w Tidewell --as nora
just snowblocks task reopen "$TASK" -w Tidewell --as nora
```

The edit names the date of the next Friday in the workspace. The deal shows Call Ada. Only the first finish names Harbour visit as a deal left without a next step. Reopening brings the step back.

### Trying again after a loss

### Renewals and existing deals

### The task list

### Adding and changing a task

### Going through tasks and changing several

### Tasks on a record

### Next steps on cards and in tables

### A new day

### Handing over open tasks

### Activity, trash and erasing

## Gotchas

Give a title containing an equals sign as `title=VALUE`.
