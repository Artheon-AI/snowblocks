# How long is the trial? When a wiki and its table disagree

[All studies](../README.md) · [Knowledge survey](../001-market-landscape/blocks/knowledge.md) · 13 December 2026

Sales sees 14 days in a table. Support reads 30 days in the handbook. Both are looking at the same Markdown file.

**Four choices can vary independently.** Who maintains the explanation? What does a row represent? Where do edits and their history live? Who can read the evidence and the answer? A small team can give an agent responsibility for the first without settling the other three.

## What survives the next question?

In [Andrej Karpathy’s LLM Wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f), a person selects sources and the agent leaves the originals untouched. As each source arrives, the agent revises linked Markdown pages, flags contradictions, updates an index and logs the work. It answers questions with citations and can save a useful answer for next time. Periodic checks look for stale claims and missing links.

Karpathy calls the instructions for that work a *schema*. They tell the agent how to maintain the wiki. A rule like “cite the approved policy for each trial length” still depends on someone checking the evidence.

## What changes when someone edits a cell?

In [Obsidian Bases](https://obsidian.md/help/bases), one row represents one file. A founder can filter policy notes by owner and edit the `trial_days` property in a table. That value lives in the note. The `.base` file describes the view. A second view can show the same property, while a sentence repeating the number can drift out of date.

Now suppose the founder wants to track every trial extension. In Baserow, they can [create a table](https://baserow.io/user-docs/create-a-table) for extensions and [link rows](https://baserow.io/user-docs/how-to-make-new-rows) to customers. Three extensions for one customer can be three records without anyone writing three notes. [Multiple views](https://baserow.io/user-docs/create-custom-views-of-your-data) still share those records. The difference is clearest when adding a row. In Bases, a separate row for each extension would require a separate file for each one.

## What should the support team tell customers?

We ran a synthetic example with [`git merge-file -p`](https://git-scm.com/docs/git-merge-file) in Git 2.56.0. The original note said seven days in both its properties and its body. Sales changed the property to 14. A writer changed the sentence to 30 and cited a draft.

| Concurrent edits | Observed result |
| --- | --- |
| Property and sentence several lines apart | Git returned 0 and kept both numbers. |
| Both editors changed the same property line | Git returned 1 and marked the conflict. |

Suppose the approved handbook (1 June, §2) says 14 days and a restricted proposal (8 June, §1) suggests 30. The reviewer can correct the sentence to “The trial lasts 14 days (Handbook, 1 June, §2)” and record the discrepancy alongside the private proposal. A [GitHub permalink](https://docs.github.com/en/repositories/working-with-files/using-files/getting-permanent-links-to-files) points to the exact handbook revision the reviewer checked. The proposal’s later date alone says nothing about approval.

The same editorial work is possible in a server-managed wiki. [Outline’s MCP server](https://docs.getoutline.com/s/guide/doc/mcp-6j9jtENNKL) lets an authenticated agent search and edit documents on hosted or self-hosted installations. [Collection permissions](https://docs.getoutline.com/s/guide/doc/collections-l9o3LD22sV) let a team give support read access to the handbook and keep proposals private. An editor with access to both can still copy restricted text into a shared answer. Check that support can open the citation and that the answer reveals only approved terms.

We tested the Git merges locally. The product comparisons follow public documentation. We did not test signed-in access or measure how reliably an agent catches contradictions.
