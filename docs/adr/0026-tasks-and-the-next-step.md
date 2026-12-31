# 26. Tasks, the next step, and the tasks that Snowblocks makes

Date: 2026-12-30. Status: accepted.

## Context

Everybody should see in the morning what they have to do, and every open deal should have a next step. A lost deal can say when to try again, and a won one ends some day. [ADR 16](0016-one-pipeline-and-lists.md) promises a task for both.

Tools that make such tasks usually do it with a rule that somebody builds. The rule does not know which deal its task stood for, so tasks come twice, or stay after the deal has changed.

## Decision

**A task is a record of the CRM.** It has a title, a day, one person and what it is about. There is no time of day, because "Friday" is Friday everywhere. The time zone of the workspace says what is late.

**A task, a note and a file can be about several contacts, companies and deals, or about nothing.** It is one field, and its links can lead to records of several kinds. Each link has a foreign key to its record. Another block adds its own kind to the same field.

**The next step of a deal is worked out and never saved on it.** It is the open task with the earliest day, then those without a day, then the one that was made first. To make this fast, the link between a task and a deal also keeps the day and whether the task is open. One place writes that copy, in the same save, and a test compares it with the tasks.

**Snowblocks makes its tasks in the same save as the change of the deal.** So they come however the deal changes: in the app, from the command line, by an agent or through an undo. There is one for trying again and one for renewing, a month before the last month ends. If the end is closer than that, it is for the day on which it is made. If it has passed, there is none.

**A made task belongs to one loss or one win.** A row beside the [stay](0023-stages-stays-and-endings.md#stays) of the deal says which task was made, and for which day. It outlives the task, so one that somebody finished or deleted never comes back by itself. A deal that is lost a second time gets another one.

**While it is open, a made task follows its deal.**

| What happens to the deal | What happens to the task |
| --- | --- |
| Another day to try again, or another end | It gets the new day. A day that somebody changed on the task by hand stays, unless they choose a new day to try again |
| No day to try again, or no end any more | It goes to the trash, and comes back if the day does |
| Another owner or name | It follows, unless somebody changed that on the task by hand |
| It is opened again | The task to try again is finished, the one to renew goes to the trash |
| The change that made the task is undone | The task goes with it |
| The end moves a month or more past the one that the last task was made for, and that task was finished or deleted | Another task to renew |

A renewal day set by hand stays until the end moves at least a calendar month past the end for which the task was made or its day was last moved by Snowblocks, and both 30 and 31 March put the reminder on the last day of February.

**On the first start one pass makes them for deals that are there already,** for days that lie ahead. Nobody did that, so such a task says "Added by Snowblocks". If the owner of the deal has left, it has no person until somebody takes it.

| Alternative | Why not |
| --- | --- |
| A time as well as a day | A task for today would be late the minute it is made, or at another hour for a colleague elsewhere |
| Save the next step on the deal | Every way to change a task has to keep it right, and two people who finish two tasks at once can leave it wrong |
| A job that looks for missing tasks every hour | The task comes late, an undo knows nothing of it, and it has to remember what somebody deleted anyway |
| Ask whether such a task exists | Once the deleted one is erased, it would come again |
| Show the days of deals between the tasks | Nobody could give one to a colleague, move it or finish it |

## Consequences

- Sorting 100,000 deals by their next step took 43 to 50 ms on PostgreSQL alone with the copy at the link, 200 to 240 ms without it, and under 1 ms if it were saved on the deal. We look again if the list misses its [limit](0019-lists-of-any-size.md#what-counts-as-fast-enough).
- Losing 500 deals at once makes up to 500 tasks in the same save.
- Open tasks of a closed deal stay open. Only a person knows whether they still matter.
- A list that depends on the day says for which day it was worked out, so an open page asks again after midnight.
