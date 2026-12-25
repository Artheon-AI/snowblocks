# 8. The list of ready-made apps comes with each version

Date: 2026-12-25. Status: accepted.

## Context

To add an app, someone had to look up its address and choose a letter or a symbol for it. Most teams use the same few dozen apps, and people recognize an app by its logo faster than by any letter.

An instance can be cut off from the internet, and it should tell nobody which apps a team uses. The desktop app shows only pictures that come with it.

## Decision

**Snowblocks ships a list of apps with their addresses and logos, in [catalog](../../catalog/README.md).** The server, the web client and the command line read the same file, each as a part of itself. The list changes only with a new version.

| Alternative | Why not |
| --- | --- |
| Load the list or the logos from a service of ours | Every instance would depend on it, and it would learn which apps a team uses |
| Fetch the icon of whatever address someone types | The server would connect to wherever a person tells it to, and most sites have only a small icon |
| Keep the list in the database | Every version would have to change data that nobody in the instance made |

**A block remembers the ID of its app, and that it shows the logo.** The name and the address are the block's own, so a team can change both, and have two blocks for one app. The app never changes. The logo is a choice beside the first letter and the symbols, and the block keeps the way back to it. A team's own app has no ID and no logo.

**An ID and a logo that shipped stay for good.** An app that we no longer offer cannot be added, and its blocks go on as before. The server refuses to add an app that its list does not offer, or to show a logo on a block without an app. It never judges what is already saved.

### Clients and servers with different lists

A client shows the first letter for an app or a symbol that it does not know. So a longer list needs no new API level, and an app that only a newer version knows still opens.

Clients from before this list fail on a block with a logo, and servers from before it take no app. So this change raised the API level, and neither works with the other side from before.

A page in a browser can stay open while its server is updated. Those from before this list would go blank at the first logo. So a page says its level from now on, and the server refuses the blocks and their changes to one that is too old or says none. A page from before keeps what it shows and says that it may be out of date. Any later one asks for a reload.

## Consequences

- An app that is missing takes a new version, or a block with its own name and address.
- A new address for an app, or a new logo, reaches the blocks in different ways. The logo changes with the version. The address that a block has stays until someone edits it.
- `just check-catalog` fails when an ID or a logo that shipped is missing.
- The logos belong to their owners. [Where each is from](../../catalog/README.md#where-the-logos-are-from) is written down.
