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

- The next step stays on the link. A change to a task needs no extra write to its deal.
- Losing 500 deals at once makes up to 500 tasks in the same save.
- Open tasks of a closed deal stay open. Only a person knows whether they still matter.
- A list that depends on the day says for which day it was worked out, so an open page asks again after midnight.

## Measured over HTTP

On 1 January 2027 we used the [large workspace](0019-lists-of-any-size.md#what-counts-as-fast-enough) with the release server and PostgreSQL 17 on two processors and 4 GB. Each cell gives the nineteenth fastest response in milliseconds for each of three groups of 20 requests. There were no other clients making requests.

| Request | Limit | Three rounds |
| --- | ---: | --- |
| My tasks | 100 ms | 57.8, 18.0, 19.6 |
| Everyone’s tasks | 100 ms | 32.0, 34.8, 41.7 |
| Open deals by next step | 100 ms | 68.6, 69.9, 93.4 |
| Next page in that order | 100 ms | 84.8, 79.1, 93.8 |
| Open deals without a next step | 100 ms | 78.3, 88.0, 88.8 |
| A company’s 12,000 open tasks | 100 ms | 70.2, 66.6, 73.5 |
| Finish a task | 50 ms | 22.3, 20.3, 19.4 |
| Save a note | 50 ms | 11.2, 11.9, 14.2 |
| Two people saving different lines together, both answers | 50 ms | 19.2, 20.6, 23.2 |
| Search in notes | 150 ms | 140.0, 126.1, 135.0 |
| Activity of a company | 100 ms | 55.9, 47.7, 51.5 |

With 50,000 notes the index by author used 448 KiB. Looking up the links by target and the authors in that index reduced a search for a common word from 276–297 ms to 126–140 ms. In a separate comparison over three rounds the middle time for 19 of 20 new notes changed from 22.6 to 20.1 ms, and for two people editing the same note together from 25.1 to 25.6 ms.

After each of two people saved a change to the same note, both read the first page again. At 5,000 and 50,000 notes the page took about 108 kB each time. Of 40 reads, 38 took at most 31.1 and 48.6 ms respectively.

In an earlier run the first pass over 20,000 closed deals took 12.0 seconds including server startup. The slowest of 51 saves during it took 25.1 ms.

On two fresh databases in `just speed`, the same search took 134.2 and **161.4 ms**. It still exceeds 150 ms in some runs. In a separate query plan, reading the authors took 10 ms and matching and counting notes took 134 ms. The search found 20,107 candidate IDs across notes and linked records. Checking which of those were notes left 12,635 rows.

For the company with 12,000 open tasks and no files, the files tab took 235–245 ms in three rounds. Each part of the view now uses the ID of the company, contact or deal that it joins. A filter by that ID can use the same index as the join. The file list took 35.7 ms in the repeat.

In the repeat, losing a deal with a reminder took 24.4 ms for 19 of 20 saves. Losing 500 with reminders in a single save took 439.9 ms.
