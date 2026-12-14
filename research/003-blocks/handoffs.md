# What happens if I send the same 20 leads twice?

13 December 2026 · First-party documentation, reviewed without running the apps.

**A person can already be in the CRM and still need adding to the follow-up list.** A transfer that checks only for duplicate contacts can either miss that person or put them on the list twice.

## What survives the transfer?

**Paste a selection.** [Coda](https://help.coda.io/hc/en-us/articles/39555813570189-Import-a-table-manually-into-Coda) turns a copied spreadsheet range into a table. It guesses headers and column types. You can promote a row to headers or undo the inferred formats while keeping the text. A formula arrives as its current value. A pasted lead score can therefore go stale even if the original spreadsheet keeps recalculating it.

**Link to the original.** Coda also lets you [copy a link to a specific row](https://help.coda.io/hc/en-us/articles/39555783749133-Add-links-to-docs-pages-tables-and-headings), optionally opening it expanded. A link beside a copied score gives someone with access a way to check the latest value. The copy stays independent.

**Preview a merge.** [Airtable’s CSV import extension](https://support.airtable.com/articles/3067164948-csv-import-extension) remembers column mappings for repeat imports with identical headers. Pick a field to match on and it previews new, changed and unchanged records. The same email twice in the file means only the first row counts. The same email twice in the destination means both records get updated. A blank match field creates a record. Airtable recommends a snapshot before importing.

**Match people and list entries separately.** [Attio](https://attio.com/help/reference/imports-exports/csv-imports/import-data-into-attio-via-csv) can match people by email. For lists, it separately asks whether to add another entry or update an existing one. If a person has several entries, [updating a specific one requires its entry ID](https://attio.com/help/reference/imports-exports/csv-imports/troubleshooting-csv-imports). Attio’s preview estimates new records because it compares incoming rows with stored records before merging duplicates within the file.

## A test for Snowblocks

Let any block offer selected rows with column names and optional source links. Let the receiving block interpret them, whether they arrive by paste, CSV or **Send to**. Each block needs to understand its own fields. The sender can stay independent of the CRM’s rules.

Suppose 15 leads are new, three are known and two share a mailbox. One known person is already on the list. Map work email to email, show any omitted fields and leave existing contact details alone.

| Action | Expected result |
| --- | --- |
| Send once | Create 15 people. Add 17 list entries. Keep one existing entry. Hold the two rows sharing an email for review. |
| Repeat unchanged | Create nothing. Show 18 already listed and the same two unresolved rows. |
| Undo the first transfer | Remove the 17 additions. Offer to delete only newly created contacts still untouched and unused elsewhere. Preserve the original entry. |

This assumes one entry per person on this list. A second sales opportunity could legitimately need a second entry. If the destination cannot check membership or reverse changes, say so before confirmation. Saving a column mapping alone gives neither guarantee.
