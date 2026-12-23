# Shared data

What a block has to do so that everyone sees the same and no business sees another one. It describes what blocks and personal rails do today. The checks at the end prove it, so extend those with a new block.

## The rules

1. **PostgreSQL decides.** A page shows its own change at once, but only the instance says that it is saved. Nothing on a device counts as saved, and there is no work offline.
2. **Every answer is one statement.** The session, the membership, the role, the position and the data come from the same snapshot. A check in one query and a read in the next can disagree.
3. **A position has a place in one history.** Each change to a workspace takes the next position and gets a random mark. A page names the points it relies on, so it can tell a gap from a silence and a restored database from its own.
4. **What a reader may not see is counted and never described.** Someone else's rail takes a position, and the reader learns only that nothing there is for them.
5. **An access that ended takes everything with it:** what is on screen, in memory, in unfinished work and on the device. Someone who comes back is a new member and starts with nothing.

## Read

Read the whole list with its position, then ask for the changes after that. [live.ts](../apps/web/src/components/station/live.ts) does both for any list that has a position, and [changes.rs](../apps/server/src/blocks/changes.rs) answers. Do not poll, and do not read the list again after an ordinary edit.

- A changed record is told whole, never as a difference, so telling it twice does no harm.
- `announce` wakes whoever waits. It carries no data. The reader who wakes is checked like any other.
- Everything that belongs to a person or workspace has the instance, the account and the membership in its query key. An answer then cannot land anywhere else, however late it is.

## Edit

[queue.ts](../apps/web/src/components/station/queue.ts) sends the changes to one record one after another, repeats a lost one under the same operation ID and keeps a refused one for the person. A new kind of record gives it `Rules`: whether an edit still fits what is saved, and what a refusal means. Blocks and rails are the two examples, in [pending.ts](../apps/web/src/components/station/pending.ts) and [layout.ts](../apps/web/src/components/station/layout.ts).

On the server, `begin_change` checks access, locks the workspace, recognises a repeated operation and gives out the position. `record_change` writes it. Both run in the transaction that changes the record.

Decide for each kind of record:

| Question | Blocks | Personal rail |
| --- | --- | --- |
| Who may change it? | The Owner and Admins | The member it belongs to |
| Who is told? | Everyone in the workspace | That member |
| What if two people change it? | Different fields merge. The same field is refused with both values | Only one person can. Each act is applied to the newest rail |
| What if it was removed meanwhile? | The typed text stays, to copy | The act has nothing left to do |

A page never drops what someone typed without telling them, and never overwrites a value they have not seen.

## Recover

A page needs no code of its own for any of these. It has to use the two files above and keep nothing beside them.

| What happened | What the page does |
| --- | --- |
| Offline, asleep, hidden, or the instance was down | Asks for the changes after the last one it has |
| A change is missing in between, or more than 200 concern this reader | Reads the list again |
| The answer to an edit was lost | Shows it as unconfirmed and repeats the same operation. It is done once |
| The database went back to a copy | Drops what is gone, says so, and leaves every change that the copy lacks to the person, also one that was saved just before. It repeats none by itself |
| Access ended | Forgets the workspace, on the device too, with its tabs, recent places, open folders and theme. Whoever comes back is a new member and starts at Home |
| The password changed on another device, or was reset | The session is over. The page goes back to signing in and forgets the account's workspaces, with changes that were not saved. Whoever changes it is told before |
| Another installation answers at the address | Sends nothing private and asks the person, but only once no form is open. What the device keeps stays until they decide |
| Someone signs out here, forgets a connection or gives it another address | Says first how many changes may not be saved, because the device forgets them |

## When there is a lot of it

A workspace has one position for all its changes, and a page holds the whole list. That fits what people make by hand and everyone has on screen. 100 blocks are about 15 KB. It does not fit messages, orders or anything a machine writes, for three reasons: changes in a workspace are written one at a time, each one wakes everyone who has it open, and a page that is more than 200 changes behind reads everything again.

Such records stay on the server:

- The page asks for what it shows, a page at a time. Searching, sorting, filtering and counting happen in PostgreSQL, with the same check of access in the same statement.
- They do not take positions in the workspace. Only what belongs in the rail, on Home or in the tabs of everyone does.
- This device keeps none of them.
- An edit still names its operation and the version it was made from.

How a page of such records hears of changes is not built. Decide it with the first block that needs it, and measure it there.

## Prove it

```sh
just test-shared-data
```

It runs three journeys through the real page against two instances with the same workspace names:

- [apart.mts](../apps/web/test/apart.mts) follows four clients through edits, switches, a removal, a sign-out and an instance that stops. After each step it checks the rail, Home, search, tabs, the open page, direct requests, every answer and what the browser kept.
- [converge.mts](../apps/web/test/converge.mts) lets several clients edit at random while requests are lost, late or repeated, and something larger goes wrong in the middle. In the end each client has to equal a fresh read, and every edit has to be saved, or refused where its author can see it.
- [pace.mts](../apps/web/test/pace.mts) measures how long changes take and what a page asks for.

The first two also break the instance on purpose, and pass only if they notice. `SNOWBLOCKS_SEEDS=100-200 just test-converge` runs other sequences, each from its own seed. A run with a restore judges what was seen before it and after it separately, so nothing is excused because the database went back. A failure prints its seed. Chance also lies in how fast the browsers are, so repeat a seed a few times before you call it fixed.

For a new block, add its records to what `converge.mts` edits and compares, and to the places where `apart.mts` looks. Then break its rule for conflicts and its check of access once, and see both fail. `just test-desktop` covers what happens at one instance while another is on screen.
