# 30. Own values are copied into typed columns

Date: 2027-01-02. Status: accepted.

## Context

[ADR 21](0021-fields-and-values.md) keeps the values of a team's own fields in one JSON column. To filter or sort by one, PostgreSQL has to unpack that column for every record. With 100,000 contacts and 18 own fields this misses [the 100 ms for the first rows](0019-lists-of-any-size.md#what-counts-as-fast-enough).

## Decision

**A table beside each kind has the own values again, in columns with a type.** Filters, orders, groups and calculations read it. The JSON column stays the truth, and every way that writes it writes the copy in the same transaction.

**A field gets a free column of its type when it is added.** Each kind, and each list for its entries, has 20 for choices, people and yes or no, 20 for numbers, amounts and ratings, 10 for days, 15 for texts and links, and 10 for several choices. A field without a column gives the same answers, only slower.

**The place of a field stays taken while the field is in the trash.** Before another field gets it, it is emptied. Otherwise the new field would begin with the values of the old one.

**One command makes the copy again and says what differed.** So a mistake in the copy can be found and repaired, and costs no value.

**The copy has the company of a contact and of a deal beside the values.** It is one value of that record, and the same save writes it. A sum grouped by a field of the company then reads each contact once. Whatever can be several, such as the contacts of a deal, is not copied. So a deal can be filtered by its contacts, and not ordered or grouped by them.

**An amount is copied with its currency** and converted when it is read. A new rate changes no row.

We measured the first rows with the count, in PostgreSQL alone, with 100,000 contacts. The number is the nineteenth of 20 answers.

| | From JSON | From typed columns |
| --- | --- | --- |
| A filter by one own field | 102 to 163 ms | 41 to 78 ms |
| An order by one own field | 129 to 158 ms | 78 to 79 ms |
| Groups with a sum | 263 ms | 54 ms |

| Alternative | Why not |
| --- | --- |
| An index for each own field | Fast for an order by that field. Of no use for several conditions, groups and sums |
| A row for each value | Each condition is one more join, and an import writes 18 rows for a contact |
| A real column for each own field | Adding a field changes a table that all workspaces share |

## Consequences

- An import takes about a fifth longer.
- An order by a field of the company took 121 to 164 ms as it is today. We have not measured it with typed columns yet. It is part of the measurement over HTTP.
- In a list of 50,000 entries a filter by a field of the record takes 116 to 147 ms. Up to 10,000 it stays below 100.
- The numbers over HTTP follow with the code, before anything else is built on these columns. Those of entries follow with the lists, for 10,000 and for 50,000 in one.
