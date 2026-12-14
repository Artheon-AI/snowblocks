# What makes Linear feel fast?

13 December 2026 · [Earlier Linear comparison](../001-market-landscape/experience/linear.md) · [Local-first software](../001-market-landscape/systems/local-first.md)

**A status change can appear immediately on your laptop while your teammate still sees the previous value.** Linear says the client can navigate, create an issue and change its status using a [local database](https://linear.app/now/rebuilding-delta-sync-read-path). Its [offline documentation](https://linear.app/docs/get-the-app) warns that an edit sent later can overwrite someone else’s work. For Snowblocks, this matters the moment a user edits a brief and asks an agent on another machine to act on it. Which version does the agent read?

This chapter checks the earlier study against first-party sources. The performance figures are Linear’s own. We did not benchmark the app.

## What happens between selecting a row and sharing a change?

1. **Find the row.** In Linear, `Cmd/Ctrl F` searches titles in the current view, `O I` opens recent issues or looks one up by ID or title, and `/` searches the workspace, including comments. These are different scopes. The [search guide](https://linear.app/docs/search) leaves open which searches require a network request.
2. **Act in place.** In [Triage](https://linear.app/docs/triage), `1` accepts the selected issue and `H` snoozes it. As early as [October 2019](https://linear.app/changelog/2019-10-07-contextual-command-menu), Linear let a click on a property open the same searchable, keyboard-operated menu beside that property. This saves the user a trip to a detail screen even on a perfect connection.
3. **Show the edit.** The client updates locally. In June 2026, cofounder Tuomas Artman [described the usual delay](https://news.ycombinator.com/item?id=48438202) as a few hundred milliseconds for an operation to apply. He said the client signals trouble when it detects disconnection or after about four seconds, and [rolls back changes the server rejects](https://news.ycombinator.com/item?id=48438164). These are informal descriptions. The [product guide](https://linear.app/docs/get-the-app) describes a pending count for slow or backed-up writes without promising a fixed threshold.
4. **Recover after disconnection.** The client retains pending writes across restarts and retries them. Linear [warns](https://linear.app/docs/get-the-app) that it does not check when each change was created. If the server accepts an old status or description, it can overwrite a newer value without triggering a rollback.

## What changed as workspaces grew?

| Date and evidence | What the result tells us |
| --- | --- |
| [March 2021 startup work](https://linear.app/changelog/2021-03-31-startup-performance-improvements) | Linear changed data loading, deferred infrequently used code and data, and split bundles. With roughly 4,000 issues already stored locally, opening a large backlog was 82% faster in Safari and 60–65% faster elsewhere. The separate cold-cache page-load improvement was 10–30%. Neither result measures the time to sync a new device. |
| [January 2024 architecture](https://cloud.google.com/blog/products/databases/product-workflow-tool-linear-uses-google-cloud-databases) and [incident](https://linear.app/now/linear-incident-on-jan-24th-2024) | Web and desktop used real-time connections to WebSocket servers. A migration deleted rows without generating the application’s sync events. Clients kept showing cached data. Restoring a backup moved the change ID backwards, breaking a cursor cached by the sync service. |
| [March 2026 incident](https://linear.app/now/linear-incident-on-mar-24th-2026) | A permission-filtering error meant private team records could reach local databases even when the interface hid them. Linear counted around 7,000 full web and desktop client initialisations during the incident. How many received unauthorised records is unclear. Linear forced cache resets. |
| [August 2026 rendering profiles](https://linear.app/now/styling-linear-for-the-future-stylex) | Moving style generation out of React rendering with StyleX cut main-thread CPU work by about 20–35% on pages with many views. Linear reported about 30% faster performance on a mid-range machine and cautioned that other optimisations overlapped. This narrows the earlier study’s unverified speed claim. |
| [December 2026 documents](https://linear.app/now/documents) | Linear says documents open in under a second on desktop and web. It gives no cache state, percentile, document size or definition of when editing becomes possible. |

### How a returning client catches up

In [August 2026](https://linear.app/now/rebuilding-delta-sync-read-path), Linear described an ordered log of changes per workspace. A client reports the last change it applied. The server intersects newer changes with both the user’s permissions and the client’s subscriptions. Access determines what the user may see. Subscriptions narrow that to what the client needs. A local database can therefore hold a useful subset of a workspace.

At nearly a million changes a day in some workspaces, scanning history in Postgres discarded too many rows. Linear now indexes routing metadata in turbopuffer. The server filters IDs first, then fetches only the matching payloads from Postgres. The index trails commits by about a second at the median. **That second measures index lag.** Postgres also serves the newest changes on every request. The ranges overlap and the server removes duplicate IDs. Linear [compared the exact IDs returned by both paths](https://linear.app/now/rebuilding-delta-sync-read-path) before switching traffic and retained a Postgres fallback.

**Inference for Snowblocks.** A self-hosted installation can test the same catch-up behaviour with one database. The useful test is whether a returning client sees the same permitted records as a fresh client after both finish syncing. Linear gives no evidence that a small team needs a separate index service.

## What the host adds

**Browser and desktop.** Linear’s [2019 Mac release](https://linear.app/changelog/2019-04-25-linear-desktop-app) wrapped the React web app in Electron. The [2024 redesign](https://linear.app/now/how-we-redesigned-the-linear-ui) still used Electron and made tabs, history and navigation controls removable for browsers. The [current guide](https://linear.app/docs/get-the-app) lists macOS and Windows clients, directs Linux users to the browser and includes offline support on the web. Desktop adds OS notifications, badges, fewer shortcut collisions and `linear://` links. Linear [doesn’t accept new browser push subscriptions](https://linear.app/docs/notifications).

**Phone.** Linear offers a [mobile PWA](https://linear.app/docs/get-the-app) alongside [Swift and Kotlin apps](https://linear.app/mobile). The native apps emphasise capture and inbox actions. By [November 2026](https://linear.app/now/mobile-diffs), a reviewer could mark individual files as viewed on the phone and resume on desktop. A [September Android fix](https://linear.app/changelog/2026-09-24-new-controls-for-linear-coding-agent) mentions WebView crashes. The release leaves open which screens embed web content.

**Limits of the evidence.** A [Linear engineering vacancy](https://linear.app/careers/cd5ae036-0223-427a-b038-ba16ef9dcb32) names React, MobX and WebSocket sync. It also still lists styled-components after the [documented migration](https://linear.app/now/styling-linear-for-the-future-stylex). Treat stack lists as snapshots. The sources checked here leave the current desktop runtime version, exact storage schema, mobile offline coverage and code sharing unresolved. [Document history](https://linear.app/docs/documents) confirms that edits can be restored. It does not settle the merge algorithm for text or prove a universal last-writer-wins policy for records.

## Three experiments for Snowblocks

These are proposed tests. They assume no particular client framework or sync product.

1. **Work through a queue.** Find an item, change its status, open its linked brief and return to the same selection. Compare keyboard and pointer in a browser and desktop shell. Repeat with an empty cache, a warm cache and the host disconnected. Record time to first editable row, input to paint, local persistence, host acknowledgement and visibility on a second device separately. Check whether a late result moves focus.
2. **Send the latest brief to an agent.** Linear [fixed a bug](https://linear.app/changelog/2026-09-24-new-controls-for-linear-coding-agent) where AI messages could omit recent description edits. Add a distinctive final line, immediately delegate, disconnect and restart. Compare passing an explicit snapshot with waiting for the host to confirm the revision. Verify which text the agent saw, whether the user could tell delivery was pending and whether retry created a second run.
3. **Resume after the host changes.** Leave a phone offline with a pending edit. On the host, change the same field, revoke access to a different item and, in a separate run, restore an older backup. Reconnect and compare with a fresh authorised client. Inspect stored records as well as visible rows. Check for silent overwrites, lost drafts, inaccessible records still cached and a cursor that never advances.
