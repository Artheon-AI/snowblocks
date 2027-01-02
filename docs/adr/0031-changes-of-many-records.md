# 31. A change of more than 500 records is a job

Date: 2027-01-02. Status: accepted.

## Context

[A save](0018-how-records-are-saved.md) holds up to 500 records, and all of them or none. People also want to change 12,000 contacts at once. In one transaction 25,000 deals held up everybody else for 5 seconds, and two of their saves failed.

## Decision

**A larger change is a job, and a job is many ordinary saves.** The server notes which records it is about, with their versions, when somebody asks for it, also if it then waits for another one. What fits the filter later is not part of it, and what somebody changes while it waits counts as changed since. The request sends the filter that its person sees and the number of records they expect. An agent whose number is wrong is refused.

**A part has 250 records, or 100 where deals change their stage.** Parts of 500 held up others longer and finished no sooner. Each workspace runs one job at a time, and the next ones wait.

**A record that cannot be changed is skipped and named, with the reason.** Its part is saved again without it. A record that somebody changed after the start keeps their value in the same field and is skipped too.

**A job goes on without its page.** It survives a restart of the server and goes on behind the last part that was saved. Whoever started it, the Owner and Admins can stop it, and what is done stays. It ends by itself when its person may no longer edit.

**All parts are one [run](0018-how-records-are-saved.md#one-history-for-all-blocks), and are undone as one.** That undo is a job as well, and leaves alone what somebody changed since. Every Editor can start it. If it also takes back an option of one of our fields, only the Owner and Admins can, [as with every undo](0023-stages-stays-and-endings.md#stages).

**Removing an option with more than 500 records is a job too.** From its start nobody can choose the option. The records move in parts, and the option goes with the last one. If the job is stopped, the option is offered again and the rest of the records still have it. An undo brings back the option before the records.

**Handing over the records of somebody who left is a job too,** if there are more than 500. It holds several kinds of records. Their access ends first, and whoever hands over is the one who started it.

**Open pages hear of the progress at most every two seconds,** and read their lists again at most every five. Everybody sees who changes how many records. A personal view is never named there.

| Alternative | Why not |
| --- | --- |
| One transaction | Everybody waits for it, and a mistake in one record loses all |
| The page sends one part after another | It stops when somebody closes the laptop |
| Run the filter again for each part | Records that the job changed leave the filter, and others come in |

## Consequences

- 25,000 records took 8 seconds and their undo 10.5. 100,000 took 31 and 70.
- Beside a job of 25,000 the edit of somebody else took 30 ms in the nineteenth of 20, and beside one of 100,000 it took 82, over the limit of 50. Lists took 180 to 260 ms, where they take 90 to 134 otherwise. We accept that for as long as the job runs.
- While a job runs, some records have the new value and some the old one.
