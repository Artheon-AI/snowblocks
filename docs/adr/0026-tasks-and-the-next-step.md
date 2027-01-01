# 26. Tasks, the next step, and the tasks that Snowblocks makes

Date: 2026-12-30. Status: accepted.

## Context

Everybody should see in the morning what they have to do, and every open deal should have a next step. A lost deal can say when to try again, and a won one ends some day. [ADR 16](0016-one-pipeline-and-lists.md) promises a task for both.

Tools that make such tasks usually do it with a rule that somebody builds. The rule does not know which deal its task stood for, so tasks come twice, or stay after the deal has changed.

## Decision

**A task is a record of the CRM.** It has a title, a day, one person and what it is about. There is no time of day, because "Friday" is Friday everywhere. The time zone of the workspace says what is late.

**Only somebody who can edit can be given a task,** because a Viewer could not finish it. The instance refuses it from everyone alike, and says who can have it. Whoever becomes a Viewer keeps their tasks until somebody gives them to another person. Every other change to those goes through, and they can be deleted and brought back. An undo gives no task back to a Viewer, and says that this stayed. The fields for the owner of a deal or a contact still take a Viewer, because nothing there waits to be done.

**A task, a note and a file can be about several contacts, companies and deals, or about nothing.** It is one field, and its links can lead to records of several kinds. Each link has a foreign key to its record. Another block adds its own kind to the same field.

**The next step of a deal is worked out and never saved on it.** It is the open task with the earliest day, then those without a day, then the one that was made first. To make this fast, the link between a task and a deal also keeps the day and whether the task is open. One place writes that copy, in the same save, and a test compares it with the tasks.

**Snowblocks makes its tasks in the same save as the change of the deal.** So they come however the deal changes: in the app, from the command line, by an agent or through an undo. There is one for trying again and one for renewing, a month before the last month ends. If the end is closer than that, it is for the day on which it is made. If it has passed, there is none.

**A made task belongs to one loss or one win.** A row beside the [stay](0023-stages-stays-and-endings.md#stays) of the deal says which task was made, and for which day. It outlives the task, so one that somebody finished or deleted never comes back by itself. One that Snowblocks put away, because its day was gone, is made again even after it was erased. A deal that is lost a second time gets another one.

**While it is open, a made task follows its deal.**

| What happens to the deal | What happens to the task |
| --- | --- |
| Another day to try again, or another end | It gets the new day. A day that somebody changed on the task by hand stays, unless they choose a new day to try again |
| No day to try again, or no end any more | It goes to the trash, and comes back if the day does |
| Another owner or name | It follows, unless somebody changed that on the task by hand. Where the new owner is a Viewer, whoever saves gets it, and it goes on to the next owner who can edit |
| It is opened again | The task to try again is finished, the one to renew goes to the trash |
| The change that made the task is undone | The task goes with it |
| The end moves a month or more past the one that the last task was made for, and that task was finished or deleted | Another task to renew |

**The task of a deal that a Viewer has belongs to whoever saves the change,** and an agent saves for its person. Nobody has to choose for it. A Viewer who had the task before they became one keeps it until the deal goes to somebody else.

**Whoever changes the deal and its task in one save decides what they say of the task, and the rest follows.** Where they say what Snowblocks would say, the task goes on following. So after a handover of both, the task still goes to whoever gets the deal next. If a colleague only gets the task, it stays with them.

**An undo of the deal brings its owner and its name to the task, and never the day.** A task made since the change that is taken back has the day of a later decision.

**A task that somebody had already put on the new day is for that day.** Nothing about it changes, and once they finish it, no second one comes for the same day.

A renewal day set by hand stays until the end moves at least a calendar month past the end for which the task was made or its day was last moved by Snowblocks, and both 30 and 31 March put the reminder on the last day of February.

**On the first start one pass makes them for deals that are there already,** for days that lie ahead. Nobody did that, so such a task says "Added by Snowblocks". If the owner of the deal has left or is a Viewer, it has no person until somebody takes it.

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

On 1 January 2027 we used the [large workspace](0019-lists-of-any-size.md#what-counts-as-fast-enough) with the release server and PostgreSQL 17 on two processors and 4 GB. Each row gives the nineteenth fastest of 20 replies in milliseconds on a fresh database in `just speed`. There were no other clients making requests.

| Request | Limit | 19th |
| --- | ---: | ---: |
| Tasks for one person | 100 ms | 21.6 |
| Tasks for everyone | 100 ms | 32.7 |
| Open deals by next step | 100 ms | 71.5 |
| Next page by next step | 100 ms | 82.8 |
| Open deals without a next step | 100 ms | 89.0 |
| Company with 12,000 tasks | 100 ms | 80.9 |
| Finish a task | 50 ms | 11.2 |
| Save a note | 50 ms | 6.8 |
| Two people saving different lines together, both answers | 50 ms | 15.7 |
| Search in notes | 150 ms | 103.2 |
| Company activity | 100 ms | 42.3 |

A search by a linked name now selects note IDs before combining them with matches in the text. In five alternating rounds with a fresh server and new statistics each time, the nineteenth reply for a common word took 159.9, 214.5, 196.0, 200.0 and 166.6 ms before the change. It took 136.9, 153.6, 150.6, 143.9 and 150.4 ms afterwards. The middle fell from 196.0 to **150.4 ms**, still over 150 ms. **So a search in notes misses its limit by a little on a full database that is not in memory. We accept that for now, and the limit stays.** In two additional pairs after load rose during erases, the new search took 163.3 and 147.9 ms.

The index by author used 448 KiB in an earlier run. The indexes for finding notes and files by the records they link to used 4.5 and 1.8 MiB respectively in the comparison. The middle of five nineteenth-fastest saves of a note with a link changed from 22.9 to 22.0 ms. For a statement inserting 500 file links it changed from 31.9 to 26.3 ms. This measures the links alone, excluding the upload and commit.

After each of two people saved a change to the same note, both read the first page again. At 5,000 and 50,000 notes the page took about 108 kB each time. Of 40 reads, 38 took at most 31.1 and 48.6 ms respectively.

In an earlier run the first pass over 20,000 closed deals took 12.0 seconds including server startup. The slowest of 51 saves during it took 25.1 ms.

The Files and Notes tabs ask for the newest entries first and include a count. A company also has the entries of its live contacts and deals. With 500 contacts and 100 deals, the company had 4,000 files and 4,000 notes. The middle of five nineteenth-fastest replies was 57.1 ms for Files and 40.6 ms for Notes. For the files of a contact and a deal it was 13.1 and 17.1 ms. The slowest group reached 83.2 ms against 100 ms.

Losing one deal with a reminder took 22.2 ms for 19 of 20 saves. Losing 500 with reminders in a single save took 404.0 ms.
