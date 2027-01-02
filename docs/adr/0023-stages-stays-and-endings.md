# 23. A deal remembers its stages and every ending

Date: 2026-12-29. Status: accepted. Changed on 2027-01-02: Editors change the options of own fields and lists, and views follow a removed option.

## Context

Results ask how many deals were won, where they get lost and how long they stay in a stage. Meanwhile a team renames, moves and removes its stages, deals are opened again, and moves are undone. What was not saved at that time cannot be worked out later.

## Decision

### Stages

**Stages are options of the workspace**, like the reasons for losing, the types of a deal and the roles of its contacts, as [ADR 21](0021-fields-and-values.md) describes them. A stage also has a chance and the most days a deal should stay in it. Two of them have a meaning, won and lost. They can get another name, and always exist once each. Beside them there is always an open stage, and a new deal starts in the first one.

**Removing a stage asks where its deals go, and is one change with one undo.** Deals in the trash move with the others, so one that comes back has a stage. Whoever moves a deal into that stage at the same moment hears that it was removed. The deals begin a new stay. The undo brings back the stage and the deals that nobody moved since. Reasons, types and roles work the same way. An undo never puts an option that was removed in the place of one that is offered. Where nothing stands by now, it puts the removed one back, because its name says more than an empty field.

**A removal is a save like that of anybody who moves these deals by hand.** The server makes one edit of each deal and gives all of them to the code that every save goes through, [in parts](0031-changes-of-many-records.md) if there are more than 500. So the stays, the versions, the history, the columns of the board and the news to open pages cannot differ from those of single moves. Only the pause differs: a move by hand ends it, and a removal leaves it, because nobody did anything with that deal.

**A change remembers what it did to an option, field by field, beside the records in it.** The undo goes by that as it does [with a record](0018-how-records-are-saved.md#take-it-back). A field goes back only if it still has the value that the change gave it. So the undo of a rename leaves a later name alone and says so. An option that somebody added goes again, unless a record got it since or it is the last one. If it stays, the records that have it keep it. One that was removed always comes back, also if there are 20 others or another one has its name by now, because the deals need it. An option keeps its place while it is removed, and so finds it again.

**Only the Owner and Admins change the options of our fields, and only they take that back.** An undo that contains such a change is refused as a whole for an Editor, or half of it would be done. The options of an own field and the stages of a [list](0028-lists-and-their-entries.md) belong to every Editor, who makes the field or the list as well.

**Shared views follow a removed option in the same change.** A filter that asked for it asks for the one that the records get. If they get none, the option falls out of the filter, as [ADR 29](0029-views-and-filters.md#a-filter) says. The option remembers which one took its place.

**A change can say what its author saw.** If somebody else changed that field meanwhile, it is refused and says who it was, as it does with a record. The app always says it. A terminal and an agent leave it out, and the last one counts.

**Stages and reasons have no two of one name, whether in capitals or not.** People and agents call them by their names, and could not say which one they mean. There are up to 20 stages in a list and 20 open ones for deals, and up to 250 options of everything else. A choice of countries has about 200.

**A removed option keeps its row.** It is offered nowhere, and the history can still name it.

### Stays

**Each time a deal enters a stage is a row, a stay, and only its start is saved.** It ends where the next one begins. So two stays never overlap and none is negative.

- The time is that of the server at the save, and never before the start of the last stay. A move that was made without a connection counts from when it arrives.
- An undone move takes its stay out of the count, and the one before goes on as if nothing had happened. Undoing the undo puts it back with its first start, if no later one counts. Otherwise the deal was elsewhere since, and only a new stay begins.
- Won and Lost are stays too.
- A pause does not stop the days. It ends by itself on its day.

### Endings

**Every way to lose a deal needs a reason, and the server asks for it,** in the app, the command line and for agents. Without one the statistic about lost deals says nothing. Only an import may bring deals without one.

**A won deal makes its company a customer in the same save,** whoever wins it and wherever. So does a deal that is won already and gets a company, or another one, because somebody corrects it. A workspace can turn that off. The undo leaves the status alone if somebody changed it since, or if another deal of the company was won since.

**The day on which a deal closed can be corrected, but not to one that lies ahead.** A deal won on Friday and entered on Monday would otherwise count in the wrong month for good. The correction changes no stay and no rate, and stands in the history like any other.

**A closed deal can be opened again, or go straight from lost to won. The ending that it had is kept as a row of its own:** won or lost, the day, the stage it was lost in, the reason and the note, the day to try again, the value and [its rate](0022-money-and-rates.md). The deal itself holds only its present ending. A lost deal goes back to the stage it was lost in, a won one to the last open stage. If that stage is gone, it goes to the first one, because the last would make the expected total too high. The company stays a customer.

**Undoing is not reopening.** It takes the ending away as if it had never been, as far as nobody changed anything since. The day, the reason and what else belongs to an ending go or stay together with the stage. For a win the undo then does this:

| Changed since the win | Goes back | Stays |
| --- | --- | --- |
| Nothing | The stage, the place, the days, the pause and the status of the company. The day it closed and its rate go | |
| The rate of the day or a typed one | All of that | The deal follows the new rate |
| The value | All of that | The new value |
| The day it closed was corrected | All of that, and the day goes | |
| Somebody gave the company another status | The deal | The status |
| Another deal of the company was won | The deal | Customer |
| The setting for customers | All of that | The setting |
| The deal was moved or opened again | The status of the company, unless another deal of it was won since | The deal |
| The old stage was removed | The deal, into the first open stage | |
| The company is in the trash or erased | The deal | The company |

A pause whose day has passed does not come back.

| Alternative | Why not |
| --- | --- |
| Work out the stays from the history | An import brings old stages without a history, and erasing a person empties parts of it |
| Save the end of a stay too | Two moments that can contradict each other after an undo |
| Refuse to remove a stage that holds deals | Somebody moves 40 deals by hand first, also those in the trash that they do not see |
| Leave these deals without a stage | They are on no board and in no result |
| Ask for the reason only in the app | A command, an agent or a later form would go around it |
| Fix the names of Won and Lost | A team says "Signed", and the meaning does not depend on the word |

## Consequences

- A column of the board counts from the last time a deal entered it, and a stage behind it adds up all stays.
- The value and the owner at the time of a move are not saved with the stay. The history has them. Whom a result counts for once somebody else owns the deal is decided with the results.
- What later blocks need is a saved fact: each move, each ending, the day to try again and the day on which a won deal ends. An import can give older days for them.
- Removing a stage can change more than the 500 records of a [save](0018-how-records-are-saved.md). It is one change all the same, because half of the deals in a stage that is gone would be in no stage. With 5,000 deals in the stage, of 25,000, it took 1.6 to 2.1 seconds in twelve rounds, and its undo 1.7 to 2.0, while four to six others saved and another program was compiled on the same machine. Half of the other saves took under 20 ms. The longest wait was 0.5 seconds as long as nobody needed that stage or its deals. Once somebody edited one of these deals and somebody else added deals without naming a stage, it was up to 1.3 seconds for everybody, because the saves that wait take [the two places in which a workspace writes](0005-database-access-and-writes.md).
