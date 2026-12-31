# Tasks

Give someone a task for a day and link it to the people and deals they need.

## Sub-features

- A task needs a title of up to 400 characters. It can have a due day and one owner. Without a choice it goes to the person adding it. An empty owner leaves it unassigned.
- About takes up to 50 contacts, companies and deals together. It can stay empty.
- Two tasks can have the same title. Give an ID when more than one fits.
- All tasks stand on one page in five groups: Overdue, Today, Upcoming, No date and Done. The earliest day is first, and of one day the task that was added first. Done is folded, with the last one finished at the top.
- The page shows your own tasks, or those of everyone. A task without a person is only among those of everyone. The number in the menu always counts your own open tasks.
- On an open page the tasks change their group at midnight in the workspace, also after the machine slept. `just journey new-day-browser` goes over a night with the clock of the browser.
- A line finishes, reopens and deletes its task, and Undo takes that back. It leaves its group at once, and stays away while nobody knows whether the server got it. A message says so.
- Every member reads. Editors, Admins and the Owner can change each other's tasks.

## How to get to it

In the app open the CRM and choose **Tasks** in its list, or press Ctrl and K and type "tasks". The address ends in `?page=crm-tasks`. A single task has no page of its own.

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

After `just fresh`, open **Everyone’s** in Tidewell. In **Today**, “Answer Callum on quarterly billing” comes before “Write up what Ruben asked about billing”. The latter names Halden Robotics first and Ruben de Wit second. **Show done** opens four tasks. The newest is “Reply to Kestrel about security”. The pilot at Halden has a next step and Tarn Outdoor has none.

As Nora, switch to Oatfield Bakery. Oscar has “Send prislisten til Bjørn” for today.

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

```sh
just snowblocks record add task "Call the port" due=today owner=nora about="Ada West" -w Tidewell --as felix
just snowblocks record list task --where "finished_at is empty" --where "owner is Nora Berg" --sort due -w Tidewell --as nora
```

As Nora open **Tasks**. Under **Whose tasks** choose **Yours** or **Everyone’s**. The new task stands in the group **Today**, and the number at **Tasks** in the menu is one higher without a reload.

- **Finish Call the port** is the round box. The line goes, and the message says "Done: Call the port". **Undo** brings it back to its place.
- **Show done** opens the last group. There the box is called **Reopen Call the port**.
- Point at a line, or give it the keyboard, for **Delete Call the port** and **Select Call the port**.
- J, K and the arrows go from line to line. X ticks a line, and Shift with X all from the last one. Escape clears that. Enter opens the record of the task, and Space shows it beside the page. No key finishes a task.

As Mia, who only reads, the page has no button but **Show done**.

### Adding and changing a task

### Going through tasks and changing several

### Tasks on a record

### Next steps on cards and in tables

### A new day

### Handing over open tasks

### Activity, trash and erasing

## Gotchas

- While the pointer moves over a line, no line moves away from under it. What others change shows about three seconds after it rests, or once it leaves the lines.
- Only the lines in sight are in the page. Scroll before you look for one far below.
- "Today" is the day in the time zone of the workspace.

Give a title containing an equals sign as `title=VALUE`.
