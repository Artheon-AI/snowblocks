# Tasks

Give someone a task for a day and link it to the people and deals they need.

## Sub-features

- A task needs a title of up to 400 characters. It can have a due day and one owner. Without a choice it goes to the person adding it. An empty owner leaves it unassigned.
- Only somebody who can edit can be given a task, so no Viewer. Whoever becomes one keeps what they have, and all else about those tasks can still change. An undo that would give one back to a Viewer leaves that out and says so.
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

After `just fresh`, open **Everyone’s** in Tidewell. In **Today**, “Answer Callum on quarterly billing” comes before “Write up what Ruben asked about billing”. The latter names Halden Robotics first and Ruben de Wit second. **Show done** opens four tasks. The newest is “Reply to Kestrel about security”. The pilot at Halden has a next step and Tarn Outdoor has none.

As Nora, switch to Oatfield Bakery. Oscar has “Send prislisten til Bjørn” for today.

Run the commands below in one shell, in order, without resetting the checkout. Do the handover last.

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

The list finds the task. Its page in the terminal names both records and Nora. The history starts with the return from the trash. The deal and contact stay. Keep the task until the erase below.

### A line with a day and a person

In the app a task is one line that says what, about whom and when: "Send proposal to Halden, Friday". What was understood stands at the end of the line before Enter.

- The day is at the end or the beginning, or behind "on", "by" or "until". "Slides for Friday" keeps its words and still gets the day. A line that says no day has none.
- A name counts with a capital letter. Of several with that name one with an open deal comes first, and the mark and the name at the end say which one it is.
- Whatever somebody chooses there wins over the words. A day that they take off stays in the words.
- Whoever presses Enter before the name was looked for waits for nothing: the line is free, and the task is saved once the answer is here. Without an answer it comes back below the line and is not saved, because nobody guesses.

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

Use the deal from above.

```sh
just snowblocks record edit "Harbour visit" stage=Lost lost_because=Price try_again_on=2040-03-01 -w Tidewell --as nora
just snowblocks record list task --where "about is Harbour visit" -w Tidewell --as felix
just snowblocks record edit "Harbour visit" stage=Meeting -w Tidewell --as nora
just snowblocks record show "Try Harbour visit again" -w Tidewell --as nora
```

Look under `also` in the first answer. The task has `purpose: "try_again"` in its `effect`. The list gives it 1 March 2040. Opening the deal again finishes the task. Losing it again with that same day makes another one.

### Renewals and existing deals

```sh
just snowblocks record add deal name="Yearly berth" contacts="Ada West" value="600/month for 12 months" stage=Won -w Tidewell --as nora
just snowblocks record show "Renew: Yearly berth" -w Tidewell --as felix
```

Look for `renew` in the first answer. The task belongs to Nora and falls one calendar month before the end, or today if that day has passed. Finish it and extend the contract by a month. There is a new task. [What moves a reminder](../../../../docs/adr/0026-tasks-and-the-next-step.md) also covers changes by hand.

On the first start with deals from before tasks, check a future day to try again and a contract still running. Once the first pass reaches them, each has one task **Added by Snowblocks**. Restart and check again for duplicates. A deal in the trash during that pass gets no task on restore alone.

### The task list

```sh
just snowblocks record add task "Call the port" due=today owner=nora about="Ada West" -w Tidewell --as felix
just snowblocks record list task --where "finished_at is empty" --where "owner is nora" --sort due -w Tidewell --as nora
```

[Call the tools](agents.md#call-a-tool) with `kind` set to `task`. For `task_finish` and `task_reopen` give `{"tasks":["Call the port"]}`. Read the task after each call. Finishing sets `finished_at` and `finished_by` together, reopening clears both.

As Nora open **Tasks**. Under **Whose tasks** choose **Yours** or **Everyone’s**. The new task stands in the group **Today**, and the number at **Tasks** in the menu is one higher without a reload.

- **Finish Call the port** is the round box. A double click or a double tap finishes this one alone, although the next line moves under the pointer. The line goes, and the message says "Done: Call the port". **Undo** brings it back to its place.
- **Show done** opens the last group. There the box is called **Reopen Call the port**.
- Point at a line, or give it the keyboard, for **Delete Call the port** and **Select Call the port**.
- J, K and the arrows go from line to line. X ticks a line, and Shift with X all from the last one. Escape clears that. Enter opens the record of the task, and Space shows it beside the page. D finishes the task that has the keyboard.

As Mia, who only reads, the page has no button but **Show done**, and neither N nor T does anything.

### Adding and changing a task

As Nora open **Tasks** and press N.

- Type `Call Ada West, tomorrow`. Ada West and **Tomorrow** stand at the end. Enter adds it, and the line is empty and keeps the keyboard. Type the next one at once.
- **Not about Ada West** and **No date** take one off. **Add a contact, company or deal** and **Add a date** choose another one. Esc empties the line.
- Press the title of a task. It is a field with "Call Ada West, Tomorrow", all of it selected. Enter and leaving it save both as one change, Esc leaves it as it was, and Ctrl+Z takes back both. Without the day in it the task has none.
- Press the day for the small window: type a day, or choose one. Press the picture for the members who can edit, and whoever has the task now. A task about nothing has a plus once somebody points at it or its line has the keyboard.
- T opens **New task** on every page of the CRM without a record, about the card or the task with the keyboard. On a record it leads to the line of that record. A task about a deal begins with the owner of the deal, or with you if that is a Viewer. **Task** under **New in CRM** and **New task** in Cmd+K open it empty or about that record. **Open** in the message leads to the record of the new task.
- With a record beside the page N opens that window too.
- **New deal** has **Next step** as its last field. The deal and its step are one save: one line in Recent changes, one Undo, and the task belongs to the owner of the deal, or to you if that is a Viewer.

What is not saved stays: a task that was refused stands below the line with the reason and **Edit**, one without an answer has **Try again** and is never added twice. If a colleague changed the same words, the line asks whose count. If they deleted the task, the words stand above the list.

### Going through tasks and changing several

As Nora open **Tasks**. **Go through** counts what is overdue and due today among the tasks shown, and is **Go through it** for one. Without any it is not there.

- The task stands on the left with the list of all of them, and its record on the right with its whole page. That set stays as it was at the start, also over midnight.
- D finishes the task and goes on. J and K go forward and back, Esc leads to the list. T and C work on the record beside, and N opens an empty **New task**.
- Finish the only open task of an open deal. **What is the next step?** takes a line such as `Send proposal, Friday` for the owner of the finished task, or for you if that is a Viewer. **Skip** goes on, and Ctrl+Z in the empty line takes the finish back.
- **Tomorrow**, **Next week** and **Another date** move the task and go on. The title is a field that reads no day.
- The end says how many are done, moved and still open. **Back to open tasks** goes to the first one that is.
- Sign in as Félix in a second browser and finish the task that Nora is at. She reads "Félix finished this task" and only **Done and next**. A later task that he finishes or deletes is passed over with his name.
- Go offline and press D. After four seconds the next task comes, the list says **Not saved**, and the end counts the task as not saved with **Try again**.
- Another page and back leads to the same task. A reload begins at the list.

Tick two lines, or one and with Shift another one for all between them. The bar at the foot has **Done**, **Postpone**, **Assign** and **Delete**, each of them one change with one **Undo**.

- The message counts what changed. Tasks that were done before keep their day and who finished them.
- A ticked task that a colleague finishes, opens again, deletes or gives away leaves the count.
- With more than 500 the bar says "Up to 500 can be changed at once" and its buttons are off.
- On a phone the boxes come with **Select several**, and the walk has no list.

### Tasks on a record

As Nora open the pilot at Halden. **Next steps** in its overview has up to four open tasks and a line for the next one. A contact and a company call it **To do**. **All 6** leads to the tab **Tasks**, which has every open task, the line and what is done. The number at the tab is that of the open ones.

- A company also has the tasks of its contacts and deals, each once and with that record at its line. A contact who leaves takes theirs along within seconds. In a terminal it is `just snowblocks record list task --where "around is Halden Robotics" -w Tidewell --as nora`.
- **Task** at the top and T lead to the line, from another tab to **Tasks** first. With a record beside the page they are for that one. On a deal the task belongs to the owner of the deal unless that is a Viewer, elsewhere to whoever types it.
- D finishes the task that has the keyboard. J and K still go to the next record.
- Finish the last open task of an open deal. The line asks **What comes next?** and has the cursor. Type a step, press Enter, then Shift+Tab and D, and it asks again.
- Undo, or Ctrl+Z in the empty line, takes the question back with the finish. So does a step that Félix adds in a second browser, and what Nora typed stays.
- Finish the last step on **Tasks**, on the company, in a table or for several at once. Nothing is asked there. The page of the deal asks when Nora opens it next. **Skip** while going through tasks is an answer too.
- While somebody types elsewhere, or another record lies over the page, the line asks without taking the cursor.
- In the side view and on a phone a line has no record at its end. In the trash a record shows its tasks and changes none. Mia sees no line, no button and no empty part.

### Next steps on cards and in tables

Follow [The next step](deals.md#the-next-step) on the same deal. Finish a step on its card and read the new one in **Open deals**.

### A new day

Keep **Tasks** open over midnight in the workspace. An unfinished task due today moves to **Overdue**, one due tomorrow to **Today**. Check again after waking the machine. Run `just journey new-day-browser` to do it with a clock you can move.

### Trash and erasing

Move the restored task above to the trash again. As Nora, erase it by ID. A Viewer can read the trash but cannot restore or erase. Agents cannot erase. In the app, **Trash** has the task with **Restore** and **Erase now**, which asks once.

```sh
just snowblocks record remove "$TASK" -w Tidewell --as nora
just snowblocks record list task --trash -w Tidewell --as mia
just snowblocks record erase "$TASK" --confirm "Call Ada" -w Tidewell --as nora
```

### Activity

A finished task stands in **Activity** of each record that it is about, and of the company of those, as **Félix Moreau finished Send the offer**, at the time when somebody finished it. It names who did that and not the owner. Nothing there opens it or takes it back. Reopened or in the trash, its line is gone, and finished again it stands at the new time. That somebody added or changed a task is not told there.

```sh
TASK=$(just snowblocks record add task "Send the offer" about="Marta Queirós" -w Tidewell --as nora | jq -r '.records[0].id')
just snowblocks task finish "$TASK" -w Tidewell --as felix
just snowblocks task reopen "$TASK" -w Tidewell --as felix
```

### Handing over open tasks

[Hand over records](invitations-and-members.md#hand-over-records) after trying the commands as Félix. Compare the open task count with `moved.task`. His finished tasks keep their owner.

## Gotchas

- While the pointer moves over a line, no line moves away from under it. What others change shows about three seconds after it rests, or once it leaves the lines.
- Only the lines in sight are in the page. Scroll before you look for one far below.
- "Today" is the day in the time zone of the workspace.
- Give a title containing an equals sign as `title=VALUE`.
