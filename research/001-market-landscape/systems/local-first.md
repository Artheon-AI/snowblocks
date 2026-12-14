# Local-first systems: offline edits, sharing and conflicts in shipped products, and the engines, shells and languages behind them

[Market survey](../README.md) · [Linear](../experience/linear.md) · [Remote clients](remote-clients.md) · [Custom apps](../experience/builders.md)

Retrieved 2026-12-13. This chapter traces what happens in popular products when people edit offline, share work and hit conflicts. It then covers the sync engines, desktop shells, UI layers and systems languages that shipped apps use as of December 2026.

**Method and labels**

- Repo figures (stars, license, last push, release tags) come from the GitHub API on 2026-12-13. npm versions come from the npm registry on the same day.
- **Anecdote** means one person's report. **Inference** means my reading across sources. **Unknown** means I looked and found nothing reliable.
- *(secondhand)* marks a claim I could only see in a search-index summary, not on a page I read in full.
- Forum threads were read through Discourse's JSON endpoints, so their post dates are exact.

---

## 1. Product journeys

### 1.1 Obsidian Sync: one person, several devices, then a shared vault

**Setup and plan limits.** Obsidian Sync is a paid add-on to a local folder of Markdown files.

| | Sync Standard | Sync Plus |
|---|---|---|
| Synced vaults | 1 | 10 |
| Maximum file size | 5 MB | 200 MB |
| Total storage | 1 GB | 10 GB, buyable up to 100 GB |
| Version history | 1 month | 12 months |
| Devices | Unlimited | Unlimited |

- Storage is one account-wide pool, and version history counts toward it.
- When the pool is full, "the Sync plugin will cease syncing files". The user then goes to **Settings → Sync → View largest files**, deletes files and presses **Prune**.

[Obsidian Help source: Plans and storage limits](https://github.com/obsidianmd/obsidian-help/blob/master/en/Obsidian%20Sync/Plans%20and%20storage%20limits.md)

**How conflicts are handled.** A conflict means the same file changed on two devices before they synced.

- **Markdown:** merged with Google's diff-match-patch.
- **Canvases and all other files:** "last modified wins".
- **Settings JSON:** local keys are applied over remote keys.
- **Policy choice:** Since 1.9.7, each device picks **Automatically merge** (the default) or **Create conflict file**.
  - Conflict files are named `name (Conflicted copy <device> <YYYYMMDDHHMM>).md`. The original file keeps the remote version.
  - The docs warn that auto-merge "may sometimes create duplicate text or formatting problems".
  - The setting is per device. Two devices can therefore follow different policies on the same vault.

[Troubleshoot Obsidian Sync → Conflict resolution](https://github.com/obsidianmd/obsidian-help/blob/master/en/Obsidian%20Sync/Troubleshoot%20Obsidian%20Sync.md)

**Startup race.** Some notes are created automatically on startup, for example by Daily notes or Templater.

- If Sync downloads a remote copy of such a note "within a couple of minutes", it keeps the remote copy without merging. The local text then has to be recovered from **File recovery**.
- The same page names two common causes of vanishing files: running a second sync tool on the vault ("double-syncing") and Windows Defender quarantine.

[same page](https://github.com/obsidianmd/obsidian-help/blob/master/en/Obsidian%20Sync/Troubleshoot%20Obsidian%20Sync.md)

**Sharing with a team.** The steps are **Settings → Sync → Remote vault: Manage → Manage sharing → Invite user** (by email).

- Every collaborator needs their own Sync subscription.
- There are no fine-grained permissions. Every collaborator gets the owner's rights, except that only the owner can invite.
- There is no live co-editing. Others' edits "will only appear once the changes are synced", and simultaneous edits are merged by the same algorithm.
- A shared vault allows at most 20 collaborators. The file-size cap follows the host's plan.

[Collaborate on a shared vault](https://github.com/obsidianmd/obsidian-help/blob/master/en/Obsidian%20Sync/Collaborate%20on%20a%20shared%20vault.md)

- **1.15.1 (2026-11-03):** Shared vaults "no longer sync main settings, appearance, themes, snippets, or hotkeys by default when you first connect". The same release fixed top-level folders named `constructor` that never synced, and Sync settings that reverted when changed just before quitting. [Obsidian 1.15.1 changelog](https://obsidian.md/changelog/2026-11-03-desktop-v1.15.1/)
- **1.13.0 (2026-05-28):** Added a warning when syncing community plugins through Sync. It also removed the spinning status-bar icon because it drained battery while idle. [Obsidian 1.13.0 changelog](https://obsidian.md/changelog/2026-05-28-desktop-v1.13.0/)

**Encryption upgrade: a destructive handoff.**

- The Sync v3 encryption (2025-08-22) needs app 1.8.3 or later on every device.
- The migration assistant ("Upgrade vault") deletes the remote data and "all version history" before the vault is uploaded again. Every other device then has to reconnect.

[Upgrade Sync encryption](https://github.com/obsidianmd/obsidian-help/blob/master/en/Obsidian%20Sync/Upgrade%20Sync%20encryption.md)

- **Anecdote, 2026-11-26:** After the upgrade on a PC, a user re-entered the password on their phone, and the phone was "stuck in what appears to be a sync loop". It recovered only after they uninstalled the app, deleted the local files and reconnected. [Forum: Having issues with paid Obsidian sync after updating](https://forum.obsidian.md/t/having-issues-with-paid-obsidian-sync-after-updating/122260)

**Headless Sync (open beta).** Announced on 2026-02-27, it runs from the command line.

- Install with `npm install -g obsidian-headless`. Commands include `ob login`, `ob sync-setup --vault`, `ob sync` and `ob sync --continuous`.
- It is meant for CI pipelines and agents, and it uses the same end-to-end encryption as the app.
- The docs warn against running desktop Sync and Headless Sync on the same device, "as it can cause data conflicts".

[Obsidian changelog 2026-02-27](https://obsidian.md/changelog/2026-02-27-sync), [Headless Sync docs](https://github.com/obsidianmd/obsidian-help/blob/master/en/Obsidian%20Sync/Headless%20Sync.md)

**Dissent: merge quality, dated.**

- **Duplicating sections (still open):** The thread "Obsidian Sync incorrectly duplicates sections of files" has run from January 2025 to at least 2026-05-26 (115+ posts).
  - 2026-03-25: a user shows two list items merged into one garbled line ("dog-cat").
  - 2026-05-18: a user reports the problem in 1.12.7, describing it as a "round-trip self-sync conflict" while typing.
  - 2026-05-26: a user had **Create conflict file** turned on, yet a phone-to-computer push was still "accepted without conflict" and duplicated sections.
  - A staff moderator replied that the team is small and "change can be slow". [Forum thread](https://forum.obsidian.md/t/obsidian-sync-incorrectly-duplicates-sections-of-files/94732)
- **Staff view on merging (2026-01-07):** A staff member wrote that independent edits on two devices make auto-merge produce "undesirable outputs" and "there is no way really to fix this". The next day another staff member noted that Sync reports conflicts only in an activity log that "is cleared when the app restarts". The suggested workaround was to bookmark a search for `File:"conflicted copy"`. [Forum: Sync intermittently merging files from myself, loses data](https://forum.obsidian.md/t/sync-intermittently-merging-files-from-myself-loses-data/97564)

### 1.2 Obsidian on third-party file sync: iCloud and Self-hosted LiveSync

**iCloud Drive.** Two 2026 threads show the same mechanism.

- **2026-04-22:** On a Mac and an iPhone, a long note came back empty after the user switched devices. The note was overwritten by the phone's stale copy "with no warning".
- **2026-10-17:** On macOS 27, notes "just deleted". The user found that the vault had been evicted to online-only storage.
- **Staff fix in both cases:** Right-click the vault in Finder or Files and choose **Keep Downloaded**. "Obsidian needs this to work properly."

[Forum: iCloud data loss / sync conflict handling](https://forum.obsidian.md/t/icloud-data-loss-issue-sync-conflict-handling/113584), [Forum: Note contents disappearing?](https://forum.obsidian.md/t/note-contents-disappearing/119522)

**Self-hosted LiveSync.** This is the main open-source alternative: the community plugin `vrtmrz/obsidian-livesync`, which syncs through CouchDB or object storage. It is MIT-licensed, has 13.2k stars and was last pushed on 2026-12-13. [repo](https://github.com/vrtmrz/obsidian-livesync)

- **Anecdote, 2026-01-11 to 13:** A user on LiveSync with a NAS reported a whole vault gone and later recovered. They then reported a new note emptied after restarting the app. A staff member suspected "your NAS or Livesync or encryption methods before Obsidian". The cause was never established. [Forum thread](https://forum.obsidian.md/t/catastrophic-data-loss-entire-vault-contents-gone-wtaf/109823)

**Inference.** On file-based tools, most documented losses come from interactions between layers, not from the merge algorithm alone:

- OS-level eviction (iCloud, Dropbox File Provider)
- A second sync tool
- Auto-created notes at startup

### 1.3 Dropbox: the file is the unit, and conflicts become files

**Conflicted copies.** Dropbox does not merge file contents. Its help page lists three triggers:

- Two users change the same file at once.
- Someone edits offline while someone else edits.
- A file is left open on another user's computer, so an app's auto-save counts as a new edit.

The rules that follow:

- "The last version saved will always appear as the conflicted copy." The filename gains the editor's name, "conflicted copy" and the date.
- Dropbox's recommended fix is to "compare both versions and merge them manually".
- Its advice for prevention: edit in real time with Paper or Office Online, move the file out of Dropbox while editing, or create an "In Use" folder.

[Dropbox Help: What's a conflicted copy? (updated 2025-05-15)](https://help.dropbox.com/organize/conflicted-copy)

**macOS File Provider changes what "offline" means.** Dropbox on Apple's File Provider API (macOS 12.5+) is optional but recommended.

- The Dropbox folder moves to `~/Library/CloudStorage`, and its location cannot be changed. External-drive support is rolling out to some users.
- macOS controls sync speed. Sync may slow down on low battery, when unplugged, or when the Mac runs hot.
- Files not marked **Make available offline** "may be automatically set to online-only when your hard drive is low on disk space".
- Photos libraries, Final Cut Pro libraries and InDesign `.idlk` lock files are no longer allowed.
- LAN sync is unsupported.
- Running more than one Dropbox app version "may cause syncing issues".

[Dropbox Help: Expected changes with Dropbox on File Provider (updated 2025-03-14)](https://help.dropbox.com/installs/macos-support-for-expected-changes)

**Inference.** The OS deciding what stays local is the same class of failure as the iCloud reports in §1.2. A local-first app that stores its data inside a cloud-provider folder inherits that provider's eviction policy.

**Anecdote, 2026:** A Dropbox Community user on macOS 26.2 has shared Word documents and Zoom videos with three colleagues since 2012. They report permission prompts on every restart and a suspected clash with iCloud. They ask whether moving from the legacy client to File Provider would help, noting that others reported being "unable to revert". No official answer appears on the page. [Dropbox Community thread](https://www.dropboxforum.com/discussions/101001016/differences-between-legacy-and-file-provider/854127)

**Engine history.** Dropbox spent four years rewriting its desktop sync engine as Nucleus (Rust) and shipped it to all users in 2020.

- **Classic engine:** It recorded a move as a delete plus an add, so a lost add made a file vanish on other devices. For two concurrent folder moves, it duplicated and merged the trees.
- **Nucleus:** It keeps the original directories, and the final layout depends on which client uploads its move first.
- **Why rewrite:** The old data model was too permissive. Stress tests "couldn't check much", because many bad outcomes were still legal states.

[Dropbox Tech: Rewriting the heart of our sync engine](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine)

*(Secondhand)* The infrastructure index of Dropbox's engineering blog lists no desktop-sync posts in 2026. The recent posts cover AI infrastructure and storage. [dropbox.tech/infrastructure](https://dropbox.tech/infrastructure)

### 1.4 Figma: server-ordered multiplayer, little offline

**Model**

- The server defines event order, so last-writer-wins needs no clocks.
- Edits to different properties of the same object both survive. Only edits to the same property conflict.
- Clients embed their client ID in new object IDs, so objects can be created without a server round trip.
- After a disconnect, the client downloads a fresh document, reapplies its offline edits on top and reconnects.
- Each document gets its own server process.

[Figma blog: How Figma's multiplayer technology works (2019)](https://www.figma.com/blog/how-figmas-multiplayer-technology-works/)

**Offline in practice**

- Figma's help center says there is no dedicated offline version. Autosave is "a safeguard ... not a fully-featured offline mode".
- Offline changes sit in the app or browser cache, and clearing that cache can lose them.
- Forum requests for a real offline mode were still open in January and May 2026.

[Figma Help](https://help.figma.com/hc/en-us/articles/360040328553-What-can-I-do-offline-in-Figma), [Forum: offline feature](https://forum.figma.com/suggest-a-feature-11/offline-feature-53906)

- *(Secondhand)* A staff reply of unknown date says there are "no plans to support a fully-featured offline mode". [forum.figma.com](https://forum.figma.com/t/working-locally/40822)

**Unknown:** The current help page documents offline behavior. The implementation evidence for multiplayer is historical.

### 1.5 Notion: opt-in offline pages, migrated to CRDT on demand

**How it works**

- Offline Mode launched in August 2025.
- Pages marked available offline are migrated on the fly to a CRDT data model for conflict resolution.
- A page that might be incomplete is never shown offline. Notion judged that a half-missing page is worse than one that cannot open.
- On reconnect, each client compares a per-page `lastDownloadedTimestamp` with the server's `lastUpdatedTime` and fetches only pages that are newer on the server.

[Notion Tech: How we made Notion available offline (2025-12-11)](https://www.notion.com/blog/how-we-made-notion-available-offline)

**Limits**

- Desktop and mobile apps only.
- A downloaded database brings "the first 50 rows of the first view". Users are told to make the first view the one they use offline.
- Subpages have to be downloaded individually.
- On non-text fields: "if two people update a select property in a database while they're offline, only one update can ultimately be saved".

[Notion Help: Use pages offline](https://www.notion.com/help/use-pages-offline)

**Unknown:** I found no 2026 change that raised the 50-row limit or added offline support in browsers.

### 1.6 Linear: offline as a failsafe

The [Download Linear guide](https://linear.app/docs/get-the-app) describes a queue that survives a restart. The client shows pending changes under *Syncing*. A change made offline can overwrite a teammate’s newer edit because the original edit times are not compared. See [Linear’s interaction model](../experience/linear.md) for the user-visible sequence.

Internals come from a reverse-engineering study, which Linear's CTO publicly praised:

- A MobX object graph persisted to IndexedDB
- Queued transactions
- Delta packets from the server

[wzhudev/reverse-linear-sync-engine](https://github.com/wzhudev/reverse-linear-sync-engine). Linear's own public material is the 2023 talk. [Scaling the Linear Sync Engine (2023-06-29)](https://linear.app/now/scaling-the-linear-sync-engine)

### 1.7 Anytype: device-first, and a settings write that changed network mode

**Stack and licenses**

- **any-sync protocol:** MIT. [any-sync](https://github.com/anyproto/any-sync)
- **anytype-heart (core):** mostly Go. [anytype-heart](https://github.com/anyproto/anytype-heart)
- **anytype-ts (desktop):** Electron, React and MobX, 9.2k stars, last pushed 2026-12-11.
- **License of the client repos:** "Any Source Available License 1.0". It permits use "only (a) for Non-Commercial Use, or (b) for Commercial Use in Allowed Networks". [anytype-ts LICENSE](https://github.com/anyproto/anytype-ts/blob/main/LICENSE.md)

**Post-mortem (topic opened 2026-02-20)**

- **What happened:** The settings write was not flushed to disk before the file was replaced. If the app was killed during an auto-update, the file could be left empty, and no backup existed. The app then fell back to defaults, whose network mode syncs to the Any network. Local-only spaces therefore started syncing (still end-to-end encrypted).
- **Fix:** Atomic flush-then-replace, a backup copy, and restore on corruption.

[Anytype Community: Post-mortem](https://community.anytype.io/t/port-mortem-local-only-mode-and-sync-bug/30158)

### 1.8 Logseq: split into a file app and a database app

**The split.** On 2026-04-24 Logseq announced two products:

- **Logseq OG:** file graphs, with "no forced migration".
- **Logseq:** database graphs.

Both can be installed side by side. [Logseq: Big update: Logseq is splitting into two versions](https://logseq.io/p/e3YDyX5AYr)

**Sync on DB graphs.** The 2026 changelogs center on making sync "easier to trust".

- **2026-04-26:** Custom self-hosted sync server URLs, better recovery when encryption keys are missing or stale, and fewer "broken sync loops". [What's new, Apr 26 2026](https://discuss.logseq.com/t/whats-new-with-logseq-db-april-26-2026/34977)
- **2026-05-16:** "Markdown Mirror" writes a plain-Markdown projection of a DB graph to disk so backups, `grep` and version control still work. New Sync testing opened to Open Collective sponsors. [What's new, May 16 2026](https://discuss.logseq.com/t/whats-new-with-logseq-db-may-16th-2026/35020)

**Release status and repo**

- *(Secondhand)* The DB version's public beta, 2.0.1, came on 2026-07-13, and 2.0.2 followed on 2026-10-07.
- The repo is AGPL-3.0, with 45.9k stars, last pushed 2026-12-13. [logseq](https://github.com/logseq/logseq)

**File graphs.** These rely on outside sync.

- Syncthing writes `.sync-conflict` files that users often miss. [Logseq forum](https://discuss.logseq.com/t/syncthing-sync-support-automatically-merge-sync-conflicts/26717)
- Logseq's iCloud guidance is to avoid editing on several devices at once. [Logseq forum FAQ](https://discuss.logseq.com/t/im-using-logseq-with-icloud-but-experiencing-data-loss-or-file-conflict-errors-whats-going-on/13393)

### 1.9 What the journeys show

| Product | Offline scope | Authority | Text conflicts | Structured or other fields | Where the user notices a conflict |
|---|---|---|---|---|---|
| Obsidian Sync | Whole vault | Files on device; service relays | diff-match-patch merge or conflict file (per device) | Last modified wins | Activity log, cleared on restart |
| Dropbox | Whole folder, but the OS may evict to online-only | Server filesystem | None; conflicted-copy file | Same | A new file in the folder |
| Figma | Files already open | Server orders events | n/a | Last writer per property | Not shown |
| Notion | Opt-in pages; first 50 rows of first view | Server | CRDT on offline pages | One write wins | Not documented |
| Linear | Automatic failsafe | Server | Overwrite risk documented | Overwrite | Not documented |
| Anytype | Whole space | Device + any-sync nodes | CRDT objects | CRDT | n/a |
| Logseq DB | Whole graph | Logseq sync or a self-hosted server | Built-in sync | Built-in sync | n/a |

- **Structured fields:** Every product that merges text still uses a single winner for structured fields. Examples are Figma properties, Notion selects, Obsidian canvases and attachments, and Linear fields.
- **Partial offline:** In cloud products, "offline" means a chosen or prefetched subset. Full-replica offline appears only in file-based or device-first tools.
- **Where losses come from:** The documented losses in 2026 cluster around the merge, not inside it:
  - Notification that is easy to miss (Obsidian's log is cleared on restart)
  - OS eviction (iCloud, File Provider)
  - Settings writes during updates (Anytype)
  - Destructive encryption migrations (Obsidian)
  - A second sync tool on the same folder (Obsidian, Logseq)
- **Discourse lead (anecdote, X, 2026-12-08):** A widely bookmarked reply to Obsidian's CEO argued that a folder of Markdown works for one person offline but not for multi-user access control, conflicts, shared search or backups. [x.com/nanditmehra](https://x.com/nanditmehra/status/2130200387793924176)

---

## 2. Sync engines, state at 2026-12-13

| Engine | License | Stars / last push | Model | Offline writes | Current release and 2026 events |
|---|---|---|---|---|---|
| Yjs | MIT¹ | 23.2k / 12-09 | CRDT, any transport | Yes | npm `yjs` 13.6.33 (09-23). v14 ships as `@y/y`, `beta` tag rc.30 (11-14) |
| Automerge | MIT | 6.8k / 12-13 | CRDT with full history, Rust core | Yes | `@automerge/automerge` 3.5.0 (09-16); 3.6.0-alpha.0 (12-01) |
| Loro | MIT | 6.4k / 12-13 | CRDT, Rust, movable tree | Yes | `loro-crdt` 1.20.0 (12-04) |
| Zero (Rocicorp) | Apache-2.0 | 3.5k / 12-11 | Query-driven partial sync, authoritative server | **No** | GA Mar 2026; `@rocicorp/zero` 1.13.0 (12-11) |
| PowerSync | Service Apache-2.0 since v1.28.0 (11-03); SDKs Apache-2.0 | Service 411 / 12-11 | Postgres/MongoDB/MySQL → client SQLite, upload queue | Yes | `@powersync/web` 2.7.2 (12-09) |
| Electric | Apache-2.0 | 10.4k / 12-12 | Read-path sync out of Postgres | Bring your own | `@electric-sql/client` 1.5.28 (09-09); repo now `neondatabase/electric` |
| TanStack DB | MIT | 4.0k / 12-13 | Client collections over any sync source | Depends on source | 1.0.0-rc.1 line (10-29 → 12-10) |
| Jazz | MIT | new repo (created 2026-01) | Local-first relational DB with permissions | Yes | 2.0.0-beta.0 (11-22); Jazz Cloud deprecated for new apps |
| LiveStore | Apache-2.0 | 3.8k / 11-25 | Event-sourced SQLite per client | Yes | 0.5.1 (11-23) |
| InstantDB | Apache-2.0 | 10.6k / 11-05 | Hosted relational sync | Yes | n/a |
| Triplit | AGPL-3.0 | 3.1k / 2026-01-19 | Full-stack TS database | Yes | Quiet since Jan 2026 |
| cr-sqlite | MIT | 3.8k / 2026-08-10 | CRDT extension for SQLite | Yes | Slow |

¹ GitHub reports the Yjs license as NOASSERTION. The package declares MIT.

Repo and registry figures: GitHub API and npm registry, 2026-12-13.

### Yjs

- Stable npm is still v13.
- v14 is published under a new package name, `@y/y`. Its `latest` tag points to rc.7 (2026-03-27) and its `beta` tag to rc.30 (2026-11-14). So `npm i yjs` still installs v13, and `npm i @y/y` does not install the newest RC. [npm: @y/y](https://www.npmjs.com/package/@y/y), [yjs releases](https://github.com/yjs/yjs/releases)
- **Early v14 adopters:**
  - BlockNote added `@y/prosemirror` v2 and v14 support. [FOSDEM 2026 talk](https://archive.fosdem.org/2026/schedule/event/8VKQXR-blocknote-yjs-prosemirror/)
  - Lexical v0.54.0 ships an experimental `@lexical/y` binding. [Lexical v0.54.0](https://newreleases.io/project/github/meta/lexical/release/v0.54.0)
- **Rust ports:**
  - AppFlowy-Collab pins `yrs 0.25`. [Cargo.toml](https://github.com/AppFlowy-IO/AppFlowy-Collab/blob/main/Cargo.toml)
  - AFFiNE describes `y-octo` as its native, thread-safe Yjs engine. [AFFiNE README](https://github.com/toeverything/AFFiNE)

### Automerge and Loro

- **Automerge 3.0** keeps the compressed history in memory. Pasting *Moby Dick* went from 700 MB in v2 to 1.3 MB. A document that had not loaded after 17 hours loads in 9 seconds. The file format is unchanged, and the old `Text` API was removed. [Automerge 3.0](https://automerge.org/blog/automerge-3/)
- **Loro's movable tree** prevents cycles after concurrent moves. That is the folder-move case that Dropbox's Classic engine handled with duplication. [Loro: Movable tree](https://loro.dev/blog/movable-tree)

### Zero

**Status**

- Zero has been GA and "fully-supported" since March 2026. 1.0 was "symbolic", with no breaking changes from 0.26.2.
- Releases through 1.13 focus on reliability: replication monitoring, failover, "Sturdier Client Storage" and high-availability replication.

[Status](https://zero.rocicorp.dev/docs/status), [Release notes](https://zero.rocicorp.dev/docs/release-notes)

**Self-declared limits**

- "Zero is not local-first. It's a client-server system with an authoritative server."
- "Zero doesn't support offline writes."
- It supports TypeScript clients only.
- It is recommended for datasets under about 100 GB, because zero-cache keeps a SQLite replica on fast local disk.

[When to use Zero](https://zero.rocicorp.dev/docs/when-to-use)

**Lineage:** The standalone `rocicorp/replicache` GitHub repo is archived. Replicache users are pointed to Zero. [replicache.dev](https://replicache.dev/)

### PowerSync

**How writes work**

- Reads and writes hit local SQLite first. Writes go into an upload queue.
- The developer writes an upload function that sends queued writes to their own backend, where business logic runs before Postgres. [PowerSync](https://powersync.com/)
- This is the opposite split from Zero: PowerSync allows offline writes and leaves write validation to the app's backend.

**License and recent service releases**

- The PowerSync Service moved from FSL to Apache-2.0 in v1.28.0 (2026-11-03): "The Service is now fully open source." [PowerSync Service release notes](https://releases.powersync.com/announcements/powersync-service)
- The GitHub API now reports Apache-2.0.
- **Inference:** The GitHub org page still describes the Service as FSL source-available, so it is likely stale.
- v1.28.3 upgraded Node for TLS and HTTP/2 security fixes, with the note "If you self-host, upgrade now".

### Electric

- **Read path only:** Electric "does read-path sync" out of Postgres and "does not do write-path sync". The docs list four write patterns, in rising complexity: online writes, optimistic state, shared persistent optimistic state, and through-the-database sync with PGlite. [Electric: Writes](https://electric-sql.com/docs/guides/writes)
- **Durable Streams:** Electric spun out its delivery layer as Durable Streams (0.2 in Jan 2026). [Electric blog](https://electric-sql.com/blog/2026/01/22/announcing-hosted-durable-streams)
- **Ownership:** Databricks folded Electric into Neon in August 2026, and the repo now redirects to `neondatabase/electric`. Neon says the open-source products stay open. [Neon blog](https://neon.com/blog/electric-joins-neon)

### Jazz

- **Repository:** The current `garden-co/jazz` repo was created in January 2026, and GitHub reports its language as Rust. It describes Jazz as "a database with tables, blobs, durable streams, collaborative rich text, permissions and more" that "runs in your existing cloud as part of your backend".
- **2.0 release path:**
  - alpha.60 (2026-11-07): "Jazz on SQLite: the first step towards serverless and self-hosting"
  - alpha.65 (2026-11-16): "Jazz Cloud deprecated for new apps"
  - alpha.68 (2026-11-20): runs on Cloudflare Durable Objects
  - 2.0.0-beta.0 (2026-11-22)

[Jazz changelog](https://jazz.tools/llms-full.txt), [garden-co/jazz](https://github.com/garden-co/jazz)

**Inference:** The vendor is moving from a hosted sync service to self-hosted or in-your-cloud deployment.

### Practitioner accounts (March–December 2026)

- **johnny.sh, 2026-03-09 (first-hand, solo developer of a multiplayer font editor):** Four engines in turn.
  - **Triplit:** Dropped. It didn't work with better-auth, and its team was "acqui-hired" by Supabase in August 2025, leaving the project community-maintained.
  - **Electric:** Dropped after about two months, with the strongest dissent in this chapter: "electric is radioactive waste that should be avoided at all costs".
  - **LiveStore:** Praised for its architecture and its Cloudflare D1 deployment, but dropped because its per-user SQLite model made sharing awkward.
  - **Zero:** Chosen.
  [Choosing a Sync Engine for Local-First in 2026](https://johnny.sh/blog/choosing-a-sync-engine-in-2026/)
- **Durgesh Pawar, Smashing Magazine, 2026-05-06 (first-hand):**
  - He tried Electric in production in February 2026 and hit "rough edges (particularly around shape management and reconnection behavior)", so he chose PowerSync.
  - Dropping a column that older clients still wrote to caused "silent sync failures for about 200 users over a weekend".
  - His remedy for semantic conflicts such as a double-booked meeting slot: the server validates during write-back. Violations go into a table rather than being silently rejected, and they expire after 72 hours. He calls this "not elegant. But it works".
  [The Architecture Of Local-First Web Development](https://www.smashingmagazine.com/2026/05/architecture-local-first-web-development/)
- **Martin Kleppmann, 2026:** He reframed local-first as resilience against geopolitical and cloud-dependency risk. The QCon London keynote was in March; the Local-First Conf Berlin keynote, "Local-first in an unstable world", was on 2026-07-12.
  - At QCon he said local-first suits file editing and productivity tools but not systems that manage physical resources such as bank accounts, where a central authority remains appropriate.
  [Talk page](https://martin.kleppmann.com/2026/07/12/local-first-conf.html), [InfoQ on QCon keynote](https://www.infoq.com/news/2026/03/qcon-local-first-sovereignty)

**Inference.** The 2026 practitioner accounts converge on a hybrid: a local store for instant UI, plus an authoritative server that validates domain rules. The disagreement is mainly whether offline writes are allowed at all. Zero says no. PowerSync, Jazz and the CRDT libraries say yes.

---

## 3. Desktop shells

### 3.1 Release state

| Shell | License / stars | Stable | Preview | Rendering |
|---|---|---|---|---|
| Electron | MIT / 124.3k | 45.7.0 (12-09); 44.x and 43.x still patched 12-08 | 46.0.0-beta.3 (12-10) | Bundled Chromium + Node |
| Tauri | Apache-2.0 / 113.6k | 2.13.1 (12-12) | 3.0.0-alpha.7, with `tauri-runtime-cef` 3.0.0-alpha.8 (12-13) | System webview (v2); choice of system webview or CEF (v3) |
| Wails | MIT / 37.3k | v3.0.0 (2026-10-26), v3.1.0 (11-01); v2.17.1 | v3.2 nightlies | System webview, Go backend |
| Electrobun | MIT / 13.1k | 2.0.x (2.0.8, 12-01) | 2.0.9 betas | Bun + Zig/native, system webview |

Sources: GitHub releases for [electron](https://github.com/electron/electron/releases), [tauri](https://github.com/tauri-apps/tauri/releases), [wails](https://github.com/wailsapp/wails/releases), [electrobun](https://github.com/blackboardsh/electrobun/releases).

**Tauri 3 and Chromium.** Tauri 3.0.0-alpha.0 was published on 2026-09-13.

- The webview runtime is chosen when building the app. The app depends on `tauri-runtime-wry` (system webview) or `tauri-runtime-cef` (Chromium Embedded Framework) and passes it to `tauri::Builder::runtime`.
- Runtime-specific APIs moved into extension traits. If the app runs on a different runtime, these return `RuntimeTypeMismatch`.
- The CEF runtime is on alpha.8 (2026-12-13). That release bumped CEF to 156 and fixed when Chromium's sandbox is kept inside a Linux AppImage.

[tauri-v3.0.0-alpha.0](https://github.com/tauri-apps/tauri/releases/tag/tauri-v3.0.0-alpha.0), [tauri-runtime-cef-v3.0.0-alpha.8](https://github.com/tauri-apps/tauri/releases/tag/tauri-runtime-cef-v3.0.0-alpha.8)


Tauri offers a CEF runtime in alpha.

### 3.2 Migration accounts, dated

**OpenCode: Tauri → Electron → its own Rust framework**

- **Apr 2026, to Electron:** An OpenCode engineer explained the move. Tauri's WebKit on macOS and Linux had "worse performance than Chromium when rendering our app" and "minor inconsistencies ... especially around styles". Launching the bundled CLI as a sidecar slowed startup and "occasionally just failed". Moving from Bun to Node made it attractive to run the server inside Electron's Node process.
  - On Rust: Tauri performance needs app logic in Rust, but "OpenCode is all written in TypeScript".
  - On bundle size: "Yeah, it's a trade-off we're willing to make."
  [Moving OpenCode Desktop to Electron](https://dev.to/brendonovich/moving-opencode-desktop-to-electron-4hip)
- **2026-11-27/28, to Rust:** OpenCode published an early build of **OpenCode Rune**, rebuilt in Rust on its own "Rune" UI framework with "no electron". Its vendor-claimed features:
  - 10–100× lighter
  - No Chromium at startup; a CEF sidecar is fetched lazily when a browser pane is needed
  - GPU text rendering
  - A Ghostty-VT terminal
  - A WebGPU build for browsers
  [PC Watch (2026-11-30)](https://pc.watch.impress.co.jp/docs/news/2160554.html)
- GitHub now reports the `anomalyco/opencode` repo language as Rust (232.8k stars, MIT). TypeScript releases (v2.5.1, 12-09) continue alongside `cli-rs` previews. [anomalyco/opencode](https://github.com/anomalyco/opencode)

**Paseo: Tauri → Electron (2026-05-28, first-hand)**

- On Linux, WebKitGTK meant "debugging rendering behavior across distros, GPU setups, and Wayland/X11 differences". The bindings were "too old", and some screens "had real layout differences".
- The author: "I made that choice more by vibes than by looking at the tradeoffs objectively."

[I was wrong about Electron](https://paseo.sh/blog/i-was-wrong-about-electron)

**dreamcoder RFC #174, Tauri → Electron (2026-10-24/25)**

This is a small project: 517 stars and no license file.

- **Measurement:** Layout per streaming flush took ~19–20 ms median and ~265 ms at p95 in WKWebView, against ~1 ms and ~2.4 ms in Chrome. Mounting a 200–1000-message session took 0.7–3.2 s against 40–80 ms.
- **Electron 45 spike:** It matched Chrome. Memory was "not higher by the Activity Monitor metric". The installer grew from 46.2 MB to 152.7 MB.
- **Decision:** "go".
- **Updates:** No bridge release was needed, because the Tauri updater had never been configured.

[GoDiao/dreamcoder#174](https://github.com/GoDiao/dreamcoder/issues/174)

**Fluxzy: Electron → Tauri (lived, about five months after its v2 release in Dec 2025)**

- **Gains:** The Windows installer went from about 190 MB to 55 MB, and memory dropped on macOS and Linux.
- **Updates:** Electron's `autoUpdater` users "will never see" the Tauri updater, so a bridge was needed.
- **Windows signing:** Authenticode rewrites the binary after Tauri's minisign signature is made. Sign in the wrong order and "the updater rejects every release, and your auto-update silently breaks".
- **Verdict:** The author has "no urge to go back".

[Fluxzy](https://www.fluxzy.io/resources/blogs/electron-to-tauri-migration-fluxzy-desktop)

**Tauri's own docs** acknowledge Linux trouble: on some setups, "most often NVIDIA GPUs, WebKitGTK and the graphics driver disagree". The documented workaround disables the DMABUF renderer. [Tauri: Linux graphics issues](https://v2.tauri.app/develop/debug/linux-graphics/)

**Inference.** In every 2026 account the deciding costs are the same three:

- One rendering engine versus three (WebKit on macOS and Linux)
- Linux WebKitGTK
- The update and signing pipeline

Installer size changes a lot. Idle memory changes little once measured with `phys_footprint` rather than summed RSS. Tauri 3's CEF runtime and OpenCode's lazily fetched CEF are both attempts to keep a small default shell and still get Chromium when needed.

---

## 4. UI layer: React and shadcn vs Solid

### React

- **Foundation:** The React Foundation launched on 2026-02-24 under the Linux Foundation. "React, React Native, and supporting projects like JSX are no longer owned by Meta." The eight Platinum founding members are Amazon, Callstack, Expo, Huawei, Meta, Microsoft, Software Mansion and Vercel. [React blog](https://react.dev/blog/2026/02/24/the-react-foundation)
- **Repo:** The core repo now lives at `react/react` (MIT, 252.6k stars). The old `facebook/react` path returns a redirect.
- **Compiler:** React Compiler 1.0 shipped in October 2025. [React Compiler v1.0](https://react.dev/blog/2025/10/07/react-compiler-1)
- **In shipped local-first clients:** The clients I could inspect pair React with a mutable observable store or CRDT.
  - Anytype: React 18 + MobX. [package.json](https://github.com/anyproto/anytype-ts/blob/main/package.json)
  - AFFiNE: React 19 + Yjs. [package.json](https://github.com/toeverything/AFFiNE/blob/canary/packages/frontend/core/package.json)
  - Linear: React + MobX (reverse-engineered).

### shadcn/ui

shadcn/ui is copy-in component source, not a runtime dependency (MIT, 130.5k stars; `shadcn@4.24.1`, 2026-12-04). It went through three changes in 2026:

1. **CLI v4 (March 2026):** Added `--base` to start a project on Radix or Base UI.
2. **July 2026:** Base UI became the default for new projects. Existing projects keep their base, and Radix is "still fully supported". React Aria was added as a third base (`--base aria`).
3. **Ongoing:** Updates ship for every base, except components that exist only in Base UI.

[shadcn changelog: Base UI default](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default), [React Aria](https://ui.shadcn.com/docs/changelog/2026-07-react-aria), [CLI v4](https://ui.shadcn.com/docs/changelog/2026-03-cli-v4)

Both underlying libraries are active: Radix Primitives (19.8k stars) and Base UI (11.6k) were both pushed on 2026-12-13.

### Solid

- **Solid 2.0 is stable.** The [release announcement](https://www.solidjs.com/blog/solid-2-0-the-long-hold/) is dated 2026-11-16. Version 2.0.5 followed on 2026-12-06. The 1.x line still gets patches (1.9.21, 2026-12-12).
- **What changed:** Async now lives inside the reactive graph, and server functions moved into core. `createResource`, `batch`, `startTransition` and `createMutable` were removed. *(Per AlternativeTo's summary of the release notes)* SolidStart was retired in favor of core primitives and framework-agnostic Vite plugins, only two months after the SolidStart v2 release reported by InfoQ in September 2026.

[AlternativeTo (2026-11-19)](https://alternativeto.net/news/2026/11/solid-2-0-reaches-stable-after-five-years-rebuilding-async-into-its-reactive-core/), [solid releases](https://github.com/solidjs/solid/releases), [InfoQ: SolidStart v2](https://www.infoq.com/news/2026/09/solid-start-v2/)

- **Shipped desktop use:**
  - *(Secondhand)* OpenCode's Tauri desktop was a SolidJS frontend. That app has since moved to Electron and now to Rune. [DeepWiki snapshot](https://deepwiki.com/tencent-source/opencode/2.3.2-desktop-application)
  - Zero ships first-party SolidJS bindings next to React.
- **Unknown:** I found no shipped local-first desktop client in production on Solid 2.0.

**Inference.** For a local-first client the UI framework is rarely the bottleneck. In the dreamcoder measurement, React work per flush was 1–3 ms, while WebKit layout was 20–100× slower than Chromium. The shell's engine mattered more than React versus Solid.

---

## 5. Go and Rust in shipped sync and desktop software

### Rust

**Sync cores**

- **Dropbox Nucleus:**
  - Almost all logic runs on one deterministic "Control thread". Network, hashing and filesystem I/O go to dedicated threads.
  - Seeded random simulation runs "millions of scenarios every day", and any failure can be replayed from its seed.
  - Dropbox calls Rust "a force multiplier", because invariants can be written into the type system.
  [Dropbox Tech](https://dropbox.tech/infrastructure/rewriting-the-heart-of-our-sync-engine)
- **Figma multiplayer:** Figma moved only the performance-sensitive server part from TypeScript to a Rust child process, to remove latency spikes from a garbage-collected runtime. It found Rust "less mature than expected". [Figma: Rust in production](https://www.figma.com/blog/rust-in-production-at-figma/)
- **CRDT libraries:**
  - Automerge and Loro are Rust compiled to WASM.
  - Yrs backs AppFlowy, and y-octo backs AFFiNE.
  - The new Jazz repo reports Rust as its main language.
  - Turso (MIT, 25.6k stars) is a Rust rewrite of SQLite.

**Desktop**

- **Zed:** Rust, 96.7k stars.
- **Tauri:** The framework itself is Rust.
- **OpenCode Rune (Nov 2026):** a full Rust rewrite of a TypeScript product's desktop client.
- **Caveat:** The OpenCode account warns that Rust speeds up a desktop app only when the app logic is in Rust. A Tauri wrapper around a TypeScript server gains little.

### Go

- **Syncthing:** MPL-2.0, 91.7k stars, active on 2026-12-13. It is the peer-to-peer file sync behind many Obsidian and Logseq setups and writes the `.sync-conflict` files described above. [syncthing](https://github.com/syncthing/syncthing)
- **Anytype:** Its core, `anytype-heart`, is mostly Go behind an Electron/React client. [anytype-heart](https://github.com/anyproto/anytype-heart)
- **Wails:** v3.0.0 reached stable on 2026-10-26 and v3.1.0 followed on 2026-11-01. It gives Go a Tauri-like system-webview shell. v2 is still maintained (2.17.1).

### TypeScript remains the default server for sync engines

- Zero's server is TypeScript-only. [When to use Zero](https://zero.rocicorp.dev/docs/when-to-use)
- The PowerSync Service is TypeScript.
- OpenCode's own server was TypeScript, which was the stated reason Tauri's Rust gave it no speedup.

**Inference.** Rust appears where a team owns a hot path: a file-sync engine, a CRDT, a database or a renderer. Go appears in daemons and peer-to-peer cores. TypeScript stays where product logic changes quickly.

---

## 6. Gaps and unknowns

- **Obsidian:** No first-party changelog entry says the section-duplication bug is fixed. The thread was still active in May 2026.
- **Figma:** The [offline guide](https://help.figma.com/hc/en-us/articles/360040328553-What-can-I-do-offline-in-Figma) covers behavior, while the implementation evidence is older. A 2026-04-21 Figma engineering post on game-engine influences is known only from a third-party summary.
- **Linear:** The [current guide](https://linear.app/docs/get-the-app) confirms offline behavior. The engine internals rely on reverse engineering and a 2023 talk.
- **Notion:** No 2026 change to the 50-row offline database limit was found.
- **Dropbox:** No 2026 engineering post on desktop sync. A University of Michigan IT note about duplicate root folders on macOS from 2026-04-27 was seen only in a search snippet and is not used above.
- **Loro's "CRDTs are not enough" post:** Could not be fetched, so its argument about readiness rules on top of CRDTs is not used here.
- **Logseq DB beta dates and sync tier pricing:** The sources disagree ($5 vs $15 a month) and are *(secondhand)*.
- **Tauri on Linux:** No systematic data on WebKitGTK regressions; the evidence is per app. The CEF runtime is alpha, and I found no production app shipping it.
