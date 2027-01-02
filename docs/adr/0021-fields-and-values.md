# 21. One description for every field, ours and a team's

Date: 2026-12-27. Status: accepted. Changed on 2027-01-02: teams add fields, and their values are copied into typed columns.

## Context

[ADR 14](0014-groundwork-of-native-blocks.md) keeps our fields in columns and the fields that a team adds in one JSON column. Tables, filters, forms, imports, the history and agents all have to know what a field is, whichever of the two it is. Forms are not built yet.

## Decision

**Each field has one description: its key, name, type and what may be done with it.** Ours are in the code and a team's in a table. The type decides how a value is checked, shown, filtered, sorted and told to an agent. Nothing outside the description asks whose field it is.

**A field with one value has it, and a field with several has a list.** Each value of a list is changed by itself, as [ADR 18](0018-how-records-are-saved.md#two-people-change-one-record) says. A field such as `main_email` says which of them is the main one.

**A field of a team has a key that never changes.** The server makes it from the first name and a few random characters, and never gives it to another field. The name can change at any time, and the type never. Commands and agents can use the name.

**A choice saves the ID of its option.** Options are rows with a name, a colour and an order, so renaming one changes no record. An option can have a meaning that Snowblocks knows, such as the status that a won deal gives. That one can be renamed and not removed. An option of the stages also has a chance and the most days a deal should stay there.

**An option that was removed keeps its row and its name.** It is offered nowhere. Records that have it get another one in the same change, and the history can still say what they had.

**A team adds fields to contacts, companies, deals and [the entries of a list](0028-lists-and-their-entries.md).** There are ten types: text, number, money, date, choice, several choices, yes or no, link, person and rating. A kind has at most 100 own fields, and a list 50. Every Editor adds, changes and deletes them, in a table or on a record. In the settings only the Owner and Admins do, and the others read the page.

**Deleting a field changes no record.** It waits in the trash for 30 days, and comes back with its values, its options and its places in views. After that the server clears its values in parts. A new field of the same name begins empty.

**An own amount keeps its currency** when somebody types only a number. A new one has the currency of the workspace.

### Values

- **A date is a day** without a time, such as `2026-12-27`, and the same everywhere.
- **A moment is kept in UTC** and shown in the time zone of whoever looks.
- **Money is an exact decimal with its currency.** It travels as a text, because a number in JavaScript loses digits. The value of a deal is one value with an amount once, one each month, the months and the currency. [ADR 22](0022-money-and-rates.md) says how it is read, rounded and added up.
- **A link can say something about both ends**, such as the job title of a contact at a company, or the role of a contact in a deal. The description of the link says which, with its words, so the engine, the commands and the page name none of them. A link can lead to records of several kinds, as what a [task](0026-tasks-and-the-next-step.md) is about.
- **A workspace has a time zone and a currency.** The time zone is under **Settings → Workspace**, and the currency under **Settings → CRM**, whose amounts it is for. Everyone's filter "added since 1 December" then finds the same records. A new workspace takes the time zone of the browser and the euro.
- **A contact has a first and a last name**, shown and typed as one. The first space divides them, and a person can correct it. The last name can be empty.

| Alternative | Why not |
| --- | --- |
| The name of an option in each record | Renaming it changes thousands of records, and their history |
| A currency for each block | A deal and an invoice would disagree about what the team counts in |
| One field for the whole name | An email begins with a first name, and other tools ask for both when they take over contacts |

## Consequences

- PostgreSQL is too slow at reading own values from JSON in lists of 100,000. So they stand a second time in [typed columns](0030-own-values-in-typed-columns.md).
- Some names are divided wrongly, such as those with two first names or with the family name first. The name that shows is still what was typed.
