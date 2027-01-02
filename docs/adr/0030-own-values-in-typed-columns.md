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

**The first places of each type stand first in the table.** PostgreSQL walks over every column before the one it reads, also the empty ones, and a field takes the lowest free place.

**One index has the company and all numbers of a contact.** Adding up numbers by a field of the company reads this index alone. One for companies saved nothing, so there is none.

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

## What the server took over HTTP

`just speed` measures these requests on their own before the load of eight people. Run `just speed --fields` for this part alone. PostgreSQL and the release server share two processors. We discard 20 warm-up requests, ask each question 200 times and repeat in reverse order. Each cell gives **median / 190th** in milliseconds, forward then reverse. Both 190th answers must meet the limit. A dash means there was no limit or no earlier measurement.

The workspace has 100,000 contacts, 20,000 companies and 25,000 deals. Two other workspaces share the tables. Each kind has a choice, number, day, text, person and several choices at each of 90%, 50% and 2% filled. The middle choice on contacts has 250 options. A page has 50 records and its count. The next page uses the cursor of the first. The three conditions are on choice, number and day. Search looks for the same letters in the name and an own text.

**Keep one table per kind.** We tried moving texts, links and several choices to a second table written in the same transaction. The first contact row shrank from 249 to 159 bytes on average. Grouping by a choice of the company and adding up a contact number still exceeded 100 ms. Combining text with a choice or ordering by text then number now required a join and exceeded 100 ms in both directions.

The first two sets of results used copies of the same data, which included two extra companies. The last used a fresh fill and the changes below. We ran without other suites, repeated measurements disturbed by builds and ran `VACUUM ANALYZE` after rewriting the tables. Statistics alone leave PostgreSQL checking the table for each entry of an otherwise index-only scan.

- A text condition skips missing values before removing accents. In PostgreSQL the count on a text filled to 2% took 37 ms instead of 162. At 90% it still had to fold about 90,000 texts and took 56 ms. The next page in that order compares the cursor with the same texts in alphabetical order.
- Search can check the names found by the search index separately and scan just the typed copy for own values. A query for the first matching IDs fell from 231 to 75 ms.
- The server parses a date in a condition or cursor once per comparison instead of once per row. The count took 32 ms instead of 52.
- The first places of each type stand first in the table. In PostgreSQL that saved 5 to 18% at the median in the six requests we compared.
- A sum by a choice of the company reads 100,000 contacts from the index with their company and numbers, less than half the size of the table. Together with the order of the columns it took 55/78 ms instead of 72/101, asked in turns with a server that had neither. A save and an import took as long as before.

When describing the fields, only a request for counts reads all the values, including those without a typed column. The count measurement adds 82 little-used number fields. The import creates 500 contacts at a time with five team fields in a separate workspace. Both run after the list measurements so they cannot change the size of the lists.

| Request and % filled | Limit (ms) | One table before | Two tables | One table after |
| --- | ---: | --- | --- | --- |
| Filter choice 90 | 100 | 40/52 · 43/62 | 34/45 · 34/49 | 38/53 · 38/56 |
| Filter number 90 | 100 | 55/74 · 59/87 | 49/64 · 50/58 | 50/71 · 50/76 |
| Filter day 90 | 100 | 81/97 · 82/118 | 73/92 · 74/88 | 47/66 · 48/71 |
| Filter text 90 | 100 | 92/121 · 96/124 | 76/94 · 76/99.9 | 67/94 · 61/76 |
| Filter several choices 90 | 100 | 67/82 · 64/88 | 43/65 · 45/61 | 52/74 · 51/66 |
| Three conditions | 100 | 53/69 · 50/69 | 46/57 · 49/61 | 40/49 · 40/50 |
| Text and choice | 100 | 59/73 · 60/76 | 115/141 · 112/132 | 50/74 · 48/58 |
| By text then number | 100 | 60/75 · 61/82 | 115/141 · 115/151 | 53/78 · 52/62 |
| By number 90 | 100 | 48/62 · 48/60 | 42/50 · 44/64 | 40/53 · 39/52 |
| Next number 90 | 100 | 54/66 · 54/74 | 48/62 · 51/74 | 44/58 · 44/56 |
| By text 90 | 100 | 59/72 · 58/80 | 39/47 · 43/64 | 51/72 · 50/65 |
| Next text 90 | 100 | 70/88 · 71/94 | 49/71 · 51/73 | 62/83 · 59/76 |
| By day 90 | 100 | 49/62 · 45/58 | 42/53 · 44/64 | 43/64 · 41/52 |
| Next day 90 | 100 | 76/97 · 76/91 | 68/87 · 70/84 | 45/66 · 45/63 |
| By choice 90 | 100 | 46/58 · 45/60 | 38/44 · 39/51 | 42/59 · 41/52 |
| Next choice 90 | 100 | 51/66 · 49/58 | 44/52 · 45/65 | 47/68 · 45/65 |
| Group by choice and sum 90 | 100 | 48/60 · 47/58 | 44/56 · 43/53 | 44/53 · 42/52 |
| Filter by company choice 90 | 100 | 41/53 · 44/59 | 41/56 · 40/53 | 40/60 · 40/49 |
| Filter deals by contact choice 90 | 100 | 62/82 · 57/67 | 53/67 · 51/64 | 55/67 · 54/67 |
| Filter choice 2 | 100 | 34/46 · 33/42 | 29/39 · 30/41 | 32/42 · 31/38 |
| Filter number 2 | 100 | 39/53 · 36/48 | 34/42 · 38/50 | 33/47 · 33/40 |
| Filter day 2 | 100 | 67/83 · 67/80 | 62/78 · 64/86 | 34/47 · 35/45 |
| Filter text 2 | 100 | 183/215 · 188/234 | 177/216 · 173/222 | 44/60 · 44/66 |
| Filter several choices 2 | 100 | 55/63 · 53/66 | 32/41 · 33/46 | 40/55 · 40/50 |
| By number 2 | 100 | 47/64 · 49/67 | 42/52 · 46/65 | 38/54 · 37/46 |
| Next number 2 | 100 | 49/58 · 52/72 | 45/55 · 48/71 | 38/52 · 39/53 |
| By text 2 | 100 | 50/66 · 55/69 | 37/48 · 38/55 | 46/61 · 50/70 |
| Next text 2 | 100 | 56/80 · 60/76 | 38/47 · 40/57 | 48/70 · 47/60 |
| By day 2 | 100 | 49/65 · 50/63 | 45/59 · 47/68 | 43/52 · 44/64 |
| Next day 2 | 100 | 79/100.5 · 75/99.1 | 77/119 · 75/99 | 46/56 · 45/65 |
| By choice 2 | 100 | 46/63 · 45/58 | 43/60 · 44/60 | 44/59 · 44/59 |
| Next choice 2 | 100 | 51/68 · 49/70 | 48/67 · 50/70 | 50/70 · 49/71 |
| Group by choice and sum 2 | 100 | 37/44 · 42/50 | 38/57 · 41/57 | 37/55 · 36/50 |
| Filter by company choice 2 | 100 | 31/42 · 31/38 | 34/46 · 34/46 | 31/44 · 32/45 |
| Filter deals by contact choice 2 | 100 | 44/52 · 46/62 | 43/58 · 44/59 | 44/56 · 43/51 |
| By company employees | 100 | 63/80 · 65/79 | 68/99.7 · 65/92 | 62/79 · 62/71 |
| By own number of company | 100 | 56/76 · 53/72 | 61/90 · 58/84 | 56/81 · 52/66 |
| Group by company choice and sum | 100 | 72/88 · 76/96 | 74/116 · 74/109 | 55/78 · 54/65 |
| Company headings | 100 | 62/81 · 65/82 | 66/86 · 67/85 | 64/81 · 60/75 |
| Search name and own text | 150 | 233/276 · 240/288 | 221/264 · 222/255 | 64/84 · 66/85 |
| Fields with 250 options | – | 4.1/5.4 · 4.5/6.2 | 4.3/5.5 · 4.5/6.3 | 5.0/6.6 · 4.9/6.6 |
| Edit | 50 | 9.2/12 · 9.8/12 | 11/14 · 10/13 | 10/13 · 9.0/11 |
| Import 500 | – | 164/233 · 177/231 | 179/237 · 191/256 | 165/222 · 191/242 |
| Counts for 100 fields | – | – | – | 938/1002 · 947/1022 |

## Consequences

- All requests meet their limit. The closest is a text filter at 90% filled, with 94 ms at the 190th.
- Counting 100 fields takes about a second. A page that only needs the field definitions leaves counts out.
- In a list of 50,000 entries a filter by a field of the record takes 116 to 147 ms. Up to 10,000 it stays below 100. Measurements over HTTP for entries follow with the lists.
