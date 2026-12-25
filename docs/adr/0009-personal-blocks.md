# 9. A personal block is told only to its member

Date: 2026-12-25. Status: accepted.

## Context

People use apps that are nobody else's business: their own mailbox, a tool they try, a site for their travels. They want them beside the apps of the workspace, on all their devices. Even the name of an app can say something private.

The [history of a workspace](0003-synchronize-working-data.md) tells every client what changed, with the whole record, and it is kept for good. A block that only one person may see does not belong in it.

## Decision

**A block belongs to the workspace or to one membership.** Every member adds, edits and removes their own, whatever their role. For everyone else it does not exist, also not for the Owner. It goes with the membership.

**The history says only whose block changed, and which by its random ID.** It has no name, address, app or picture, also not in the stored request of an operation, and no digest of them, because names are easy to guess. What the block is now stands in one place, the block itself. Its member is told that, or that it is gone. A constraint in the database refuses a personal block in the part of the history that everyone is told.

**Someone else who names its ID gets the answer for an ID that does not exist.** The Owner and Admins learn that there is no such block. An Editor or a Viewer learns that they may not change it, as with every block that is not their own.

**The Owner and Admins can give everyone a block of theirs, and nobody can take that back.** From that change on the history tells of it like of any other. It says nothing of what the block was before, because it never had that. The way back would leave a personal block in the part of the history that everyone is told.

| Alternative | Why not |
| --- | --- |
| Keep the whole block in the history and filter it when it is read | It stays there after the block and its member are gone, and one forgotten filter tells everyone |
| A history of its own for each member | A page would follow two, and a rail with blocks from both could name one that it does not have yet |
| Encrypt it on the device | The member would need a key on each device and could lose it. The command line and the server could not check an address |
| Keep it only on one device | It would not follow the member to another one |

## Consequences

- **An operator with access to the database can read personal blocks**, in the database and in its backups. A backup from before a removal still has the block. Personal means that no other member sees it, and not that it is secret from whoever runs the instance.
- A change to one takes a position in the workspace. So another member can tell that something happened that is not for them, as with a rail, and nothing about what or whose it was.
- There are no earlier states of a personal block. An edit from an older version is always refused as a conflict. The app then compares the fields itself, and merges them or shows both values.
- A repeated operation answers with the block as it is now. An operation ID that is used again for something else is noticed only while the block is still as that operation left it.
- A block keeps its ID when it is shared. An operator can tell from the history whose it was and how often it had changed. No member can.
- After the block was removed, its ID stays in the history, with that of the membership.
