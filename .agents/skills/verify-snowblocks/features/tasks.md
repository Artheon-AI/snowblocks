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
