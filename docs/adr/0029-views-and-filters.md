# 29. A view is shared or personal, and its filter never widens by itself

Date: 2027-01-02. Status: accepted.

## Context

A [view](../../GLOSSARY.md) keeps a filter, an order, columns, a group, calculations, a layout and what cards show. Several people use one at the same time, and agents and large changes start from it. A condition that gets lost shows too many records. Whoever then changes "all of them" changes the wrong ones.

## Decision

### Whose it is

**A shared view is changed through [the save of records](0018-how-records-are-saved.md), and a personal one is not.** A shared view has a history and an undo, and every Editor changes it. A personal one belongs to a membership and goes with it. Viewers have them too. What an agent adds is personal unless its person asks for a shared one.

**Nobody learns of somebody else's personal view.** No history, message, question or result of a job names one or counts them. An operator with access to the database can read them. Sharing a view and taking it back keep its address.

**What somebody changed and did not save is kept for them on the server,** beside the view, and only where it differs. It follows them to another machine. Nobody else sees it until they save.

### Two people change one view

**A view has parts: filter, order, columns, group, calculations, layout and cards.** Somebody else's save reaches everybody at once in the parts that they did not change. Where both changed the same part, one sees who did and chooses between saving their own for everyone, saving it as a new view and dropping it. Filters are not merged, because two halves of a filter find what neither person asked for. A view that somebody deletes stays open with what was not saved.

### A filter

**A filter is a row of chips joined by "and" or "or".** A chip is a condition, or one group of conditions joined by the other word. There are at most 20 conditions. A condition looks at the record, or one step away: at its company, its contacts, or its entry in the open list. This is enough for what teams ask, and can still be read at a glance.

**What several contacts of a deal say counts together.** "Is" fits if one of them has the value, "is not" if none has it, and "is empty" if none has any. So a deal without contacts fits the last two.

**A filter keeps IDs and a version of its form.** Commands and agents give names, which become IDs before anything is saved. Renaming a field or an option changes no filter.

**"Me" is a value.** It is whoever looks, for an agent its person, and for a job whoever started it.

**A condition on something gone stops the filter.** It shows no rows, no count and no sums, and says what is missing and who can bring it back. Commands, agents and large changes are refused. If only an option is gone, it falls out while others are left in the condition. Order, columns, groups and calculations of a field that is gone rest and come back with it.

**A personal view follows a removed option only when it is read.** It keeps the option that it asked for, and the option says which one took its place. So nothing about the view is written anywhere, and after an undo it asks for the first option again. The same holds for changes that are not saved.

**Whoever names a view and adds conditions gets less, never more.** The view and the added conditions both have to fit, also where the view joins its own by "or".

| Alternative | Why not |
| --- | --- |
| Leave out a condition that no longer works | The list shows everybody, and looks right |
| Groups within groups | Few filters need it, and nobody reads one without drawing it |
| Save each change of a view at once | Somebody who looks something up changes what the whole team sees |
| Keep unsaved changes in the browser | They are missing on the next machine, and an agent cannot use them |
| The last save of a view wins as a whole | A new column undoes the filter of a colleague |

## Consequences

- An [erase](0018-how-records-are-saved.md#trash-and-erasing) reaches the names of shared views and the texts in their filters, also in the history. A filter that loses its text stops.
- In personal views an erase replaces whole names, addresses and numbers. A last name alone stays. The window before every erase says this, so it does not tell that such a view exists.
- Other blocks take the same form of a filter. A change to it needs a new version and a migration of the old one.
