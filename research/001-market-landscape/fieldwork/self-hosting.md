# Self-hosting after install: storage growth, upgrades, backups and licenses

[Market survey](../README.md) · [Visual automation](../systems/visual-automation.md) · [Automation migrations](automation-exits.md) · [Sandboxes](../systems/sandboxes.md)

*Research snapshot: 13 December 2026. Fieldwork window for dated threads: 13 March to 13 December 2026. Subjects: n8n, LibreChat, Open WebUI, Coolify, and Daytona's move from open source to a managed product.*

Most self-hosting guides stop when the first container comes up. This chapter starts at that point. It follows five established projects through the jobs a small team or agency inherits next: watching what fills the disk, taking a backup that can actually be restored, upgrading across a schema migration, choosing what to delete and when, and understanding who owns the code and the managed services underneath. Each section traces the documented path step by step, then sets it against dated issue reports, forum threads and practitioner writing.

**How to read the evidence.** *Documented* means the vendor's own docs, license file or release notes state it. *Issue report* means a dated GitHub issue, usually with logs. *Forum anecdote* means a community post without independent confirmation. *Inference* is our reading of the documented mechanics. *Unknown* marks questions the public record does not settle. X posts surfaced during discovery are used only as leads and are labelled as unverified anecdotes; a separate digest covers them in full.

---

## Projects at a glance

| Project | License, Dec 2026 | What the operator runs | Where state lives | Downgrade after a migration | Adoption and cadence |
| :-- | :-- | :-- | :-- | :-- | :-- |
| **n8n** | Sustainable Use License plus n8n Enterprise License for `.ee.` files ([LICENSE.md](https://github.com/n8n-io/n8n/blob/master/LICENSE.md)) | One container on SQLite, or main + workers + Redis + Postgres in queue mode ([database docs](https://docs.n8n.io/deploy/host-n8n/configure-n8n/choose-n8ns-database)) | `~/.n8n` (encryption key, SQLite file, filesystem binary data) plus Postgres and any S3 bucket ([backup docs](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore)) | Not supported from 3.x to 2.x. Restore a backup ([3.0 announcement](https://blog.n8n.io/introducing-n8n-v3/)) | About 214k GitHub stars. Three release lines (1.x, 2.x, 3.x) all patched on 10 December 2026 ([releases](https://github.com/n8n-io/n8n/releases)) |
| **LibreChat** | MIT ([repo](https://github.com/LibreChat-AI/LibreChat)). Owned by ClickHouse since November 2025 ([ClickHouse](https://clickhouse.com/blog/clickhouse-acquires-librechat)) | API, admin panel, MongoDB, Meilisearch, pgvector, RAG API ([compose file](https://github.com/LibreChat-AI/LibreChat/blob/main/docker-compose.yml)) | MongoDB, local `uploads/` and `images/`, pgvector, Meilisearch index, `.env` keys | Older releases cannot read data written in the new formats ([upgrade guide](https://www.librechat.ai/docs/configuration/upgrade)) | About 48k stars. 18 GitHub releases since 13 March, all marked pre-release |
| **Open WebUI** | Open WebUI License: BSD-3 text plus a branding clause above 50 users, since v0.6.6 ([LICENSE](https://github.com/open-webui/open-webui/blob/main/LICENSE)) | One container, or replicas with Postgres, Redis, a vector database and object storage ([scaling](https://docs.openwebui.com/getting-started/advanced-topics/scaling)) | `/app/backend/data`: `webui.db`, embedded ChromaDB, uploads ([updating](https://docs.openwebui.com/getting-started/updating)) | "Database migrations are one-way." Restore a backup ([updating](https://docs.openwebui.com/getting-started/updating)) | About 161k stars. 30 releases since 13 March. v0.14.0 on 7 December |
| **Coolify** | Apache-2.0 ([repo](https://github.com/coollabsio/coolify)) | Control plane (Laravel app, its own Postgres, proxy) managing your servers over SSH ([comparison](https://coolify.io/docs/core/selfhosted-cloud-comparison)) | `coolify-db` Postgres, `/data/coolify/source/.env` holding `APP_KEY`, plus every workload's own volumes ([instance backup](https://coolify.io/docs/core/backup-and-recovery/instance-backup)) | Terminal only. A downgrade does not restore the earlier database state ([downgrade](https://coolify.io/docs/core/instance-management/downgrade)) | About 68k stars. 65 releases since 13 March. v4.7.10 stable, v4.8.0-rc.1 on 29 November |
| **Daytona** | Public repo frozen under AGPL-3.0 at v0.190.0. Production code private since June 2026 ([announcement](https://www.daytona.io/dotfiles/updates/daytona-is-going-closed-source)) | Managed control plane. "Custom regions" run Daytona runners on your machines ([BYOC docs](https://www.daytona.io/docs/en/bring-your-own-compute/)) | Daytona's managed Postgres and caches. Snapshots and sandboxes in its regions or yours | Not applicable: the operator no longer runs the control plane | 71k stars at freeze. Repo archived and read-only ([repo](https://github.com/daytonaio/daytona)) |

Star counts, release counts and archive flags were read from the GitHub API on 13 December 2026.

---

## 1. n8n: execution history as a storage liability

### What fills the database

n8n stores one record per workflow run. By default it keeps every run, successful or not. `EXECUTIONS_DATA_SAVE_ON_SUCCESS` and `EXECUTIONS_DATA_SAVE_ON_ERROR` both default to `all`, and per-node progress saving is off ([executions variables](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/executions)). Retention is bounded by pruning, which is on by default. A finished run qualifies once it is older than `EXECUTIONS_DATA_MAX_AGE` (336 hours, or 14 days) or once the instance holds more than `EXECUTIONS_DATA_PRUNE_MAX_COUNT` runs (10,000). Pruning first soft-deletes. A separate hard-delete pass runs every 15 minutes, and a one-hour buffer protects recent runs while someone is debugging ([manage execution data](https://docs.n8n.io/deploy/host-n8n/configure-n8n/scaling/manage-execution-data); [variables](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/executions)).

Three documented exceptions matter for growth. Runs in the `new`, `running` or `waiting` state are never pruned. Annotated runs (tagged or rated) are never pruned. And `MAX_COUNT` "may not strictly prune back down to the exact max count" ([manage execution data](https://docs.n8n.io/deploy/host-n8n/configure-n8n/scaling/manage-execution-data)). Saving can also be narrowed per workflow in **Workflow settings**, for example to errors only.

**Inference.** With defaults, a workflow polling every minute produces 1,440 runs a day and reaches the 10,000-run cap in about a week. A database that keeps growing past that point needs one of these conditions: large payloads per run, pruning switched off or `MAX_COUNT=0`, runs stuck in a non-prunable state, or a pruning job that has stopped. One X lead from 12 December describes an exited MSP founder whose Postgres reached 80 GB after successful production runs were saved for one-minute polls, crashing the host on a Sunday ([@Patch_m8](https://x.com/Patch_m8/status/2131708642420232533), unverified anecdote; no logs or settings were posted). The figure cannot be checked. The mechanism it names is the documented default.

### Why deleting rows does not free the disk

On SQLite, "the disk space of any pruned data isn't automatically freed up but rather reused." The operator sets `DB_SQLITE_VACUUM_ON_STARTUP` or runs `VACUUM` by hand ([manage execution data](https://docs.n8n.io/deploy/host-n8n/configure-n8n/scaling/manage-execution-data)). Postgres behaves the same way through MVCC dead tuples: autovacuum makes space reusable, but only `VACUUM FULL` or a rebuild shrinks the files, and `VACUUM FULL` holds an exclusive lock for the whole rewrite.

That gap shows up in other parts of n8n too. In an October 2026 forum thread, a self-hosted 2.1.4 instance on Postgres kept reporting "50 / 50MB of data tables storage used" after the user deleted most rows, and Get/Update operations kept failing. Respondents explained that the quota check reads physical table size, not row count. They pointed to `N8N_DATA_TABLES_MAX_SIZE_BYTES` to raise the limit and to `VACUUM FULL` on the data table's own tables. Another respondent warned against running `VACUUM FULL` on `execution_entity` while debugging a quota warning ([forum, 17–19 Oct 2026](https://community.n8n.io/t/data-table-size-validation-fails-after-deleting-data/322205); forum anecdote, not confirmed by n8n staff in the thread).

A Railway user's thread from late 2025, just outside this window, shows the managed-database variant. The Postgres volume passed 50 GB, mostly in `execution_entity`, `execution_data` and `binary_data`. The platform gave no shell or SQL console, so the user could not run `TRUNCATE` or `VACUUM FULL`. The suggested workaround was a temporary admin container using the database URL ([Railway Central Station](https://station.railway.com/questions/n8n-on-railway-how-to-safely-clean-exec-43de2666); forum anecdote).

### When the cleanup job stops

n8n now documents pruning as one of several "system tasks", alongside insights compaction, stale-record cleanup and license renewal. The docs state the failure mode plainly: "When one of them stops running, nothing fails: your database just keeps growing, or your insights data goes stale" ([system tasks](https://docs.n8n.io/deploy/host-n8n/configure-n8n/system-tasks)). Tasks run in one of three modes. A *leader timer* runs on the leader main instance, and a run that falls due while that instance is down does not happen. An *instance timer* runs in every targeted process. A *durable* task runs from the database-backed scheduler and survives restarts. Since 2.51.0, tasks that support durable mode use it by default. Mixing versions during a rolling deploy can run a task twice, and rolling back to 2.41–2.50 without the right scheduler flags makes those tasks stop silently ([system tasks](https://docs.n8n.io/deploy/host-n8n/configure-n8n/system-tasks)). Health is visible only if the operator turns on `N8N_METRICS` and `N8N_METRICS_INCLUDE_SYSTEM_TASK_METRICS` and scrapes the Prometheus endpoint. n8n publishes a Grafana dashboard for it.

### Binary data and the plan boundary

Files that pass through workflows are stored outside the main execution tables. n8n 3.0 removed the in-memory binary mode, leaving the filesystem or external storage ([3.0 announcement](https://blog.n8n.io/introducing-n8n-v3/)). S3 and Azure Blob storage are available only on self-hosted Business and Enterprise. n8n refuses to start in `s3` mode without a valid license key ([external storage](https://docs.n8n.io/deploy/host-n8n/configure-n8n/scaling/use-external-storage)). In S3 mode, n8n leaves pruning to the bucket: "setting a lifecycle configuration is required unless you want to preserve binary data indefinitely." Pruning also follows only the *active* mode. After a switch from S3 to filesystem, older S3 objects are no longer pruned by n8n ([external storage](https://docs.n8n.io/deploy/host-n8n/configure-n8n/scaling/use-external-storage)). From 2.6.4, a region value containing an underscore makes startup fail with connection errors, even where it worked before.

### A day on a small VPS

A 5 December thread shows how these pieces combine on modest hardware. A self-hosted 3.4.4 instance on an 8 GB VPS ran about 30 workflows on the free license. Hourly dispatcher rounds of about 55 sub-executions had left roughly 925 unpruned runs. The owner moved it to queue mode (main, worker, Redis, Postgres) on 4 December and applied pruning settings. On 5 December `/healthz` stopped answering, then alternated between 200 and timeouts after the host's support team restarted Docker and Traefik ([forum, 5–6 Dec 2026](https://community.n8n.io/t/self-hosted-3-4-4-queue-mode-completely-unresponsive-even-healthz-returns-nothing/333841); forum anecdote). Replies pointed to OOM kills on the worker, Redis reconnect loops and a long first prune after weeks of growth. One respondent confirmed the free license places no cap on executions or concurrency. No root cause was posted.

The managed product hits database limits too. In August a Pro-plan n8n Cloud instance could not write for more than eight hours, leaving 83 workflows down. Staff explained that every Cloud write passes through one SQLite write connection behind a 30-second mutex. The Pro-1 tier has 640 MiB of RAM, and Pro prunes at 25,000 runs or 30 days. On 23 October an engineer reported one root cause: after a failed write, a failed reopen kept the lock held. Fixes were backported to both 1.x and 2.x ([forum, 19 Aug–23 Oct 2026](https://community.n8n.io/t/cloud-instance-fully-write-locked-8h-sqlitewriteconnectionmutex-dashboard-restart-stalled/308463); issue resolution confirmed by staff in thread).

### Backup and restore

The backup page separates two kinds of copy ([backup and restore](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore)):

1. **A full backup** is the `.n8n` folder plus the external database. The folder's `config` file holds the credential encryption key. On SQLite it also holds the database, and in filesystem modes the binary and execution data. n8n must be stopped before the folder is copied, or a snapshot-consistent tool used. Custom-node directories set in `N8N_CUSTOM_EXTENSIONS` and any S3 or Azure storage must be copied as well.
2. **A CLI export** (`n8n export:workflow --backup`, `n8n export:credentials --backup`) contains workflows and credentials only. It leaves out users and roles, execution history, variables and instance settings, including the key. After an import into a fresh instance, the owner setup screen appears again "and the first person to complete it becomes the owner." In Docker, an export written inside the container disappears when the container is recreated unless a host directory is mounted. One open bug makes `import:credentials --separate` fail when the folder also contains workflow files ([n8n #37814](https://github.com/n8n-io/n8n/issues/37814)).

Credentials stay encrypted in the database and on disk. A restore without the original key, or without the same `N8N_ENCRYPTION_KEY`, cannot decrypt them. The alternative is an export with `--decrypted`, which writes every credential in plain text ([backup and restore](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore)).

Forum users rehearsing the 3.0 upgrade reported a hazard the docs do not mention: **a restored copy is a second production instance.** It has the same credentials and published workflows, so its triggers fire as soon as it starts. One user found six workflows still published in a restored copy and ran `n8n unpublish:workflow --all` before starting it again. They also reported that `n8n list:workflow --active=true` returned nothing on 2.42.5 ([forum, 28 Nov 2026](https://community.n8n.io/t/n8n-1-x-support-ends-december-31-what-i-check-before-upgrading-to-2-x-or-3-x/331577); forum anecdote).

### Upgrades: the 3.0 transition

n8n follows semantic versioning. It shipped more than 45 releases between 2.0 (December 2025) and the 3.0 beta on 27 October 2026, roughly one a week ([3.0 announcement](https://blog.n8n.io/introducing-n8n-v3/)). Version 3.0 became stable with 3.4.1 on 26 November 2026 ([breaking changes](https://docs.n8n.io/changelog/v30-breaking-changes)). The support terms are stated in the announcement FAQ:

- Moving to 3.x is one way. "Can I roll back? No. Take a full backup before upgrading; going back means restoring it."
- 2.x gets security and critical fixes for 12 months after the stable release.
- 1.x support ends on 31 December 2026. 1.x users must move to 2.x first, since there is no direct path to 3.x.

The breaking changes reach operations as well as workflows. Self-hosted 3.0 requires Docker, and `npm` and `npx n8n` installs are no longer supported or published. More than 30 legacy nodes are removed. A published workflow that uses one "doesn't activate when n8n 3.0 starts, so its triggers stop firing" ([breaking changes](https://docs.n8n.io/changelog/v30-breaking-changes)). The default Code node timeout drops from 5 minutes to 1. Encryption key rotation is always on ([3.0 announcement](https://blog.n8n.io/introducing-n8n-v3/)). On instances from 2.39, **Settings › Migration Report** lists affected workflows and settings, auto-fixes some as new workflow versions, suggests an owner and exports a CSV. From 3.5.0, 3.x instances no longer show it.

The documented rollback for queue mode is manual and easy to get wrong ([update docs](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/update-n8n)):

1. Before updating, record the newest row in the `migrations` table, accounting for `DB_TABLE_PREFIX` or `DB_POSTGRESDB_SCHEMA`.
2. To roll back, stop every main, worker, webhook process and external task runner.
3. Run `n8n db:revert` from the *newer* image, which reverts one migration per run. The command "exits with status 0" even when its output says `Cancelled command` or that it could not find the migration code, so scripts cannot trust the exit status.
4. If a migration cannot be reverted, restore the backup, because "reverting a migration changes the database structure back, but it doesn't always bring back data the migration removed."

Main processes, workers and the `n8nio/runners` image must all run the same version. On Postgres, migration locking (from 2.33.0) serializes startup migrations but "doesn't guarantee that processes on different n8n versions work together."

**Practitioner dissent and praise.** On 1 December a user objected that 3.4.1 had been tagged `stable` "without prior announcement," after the only communicated date was "early December," and called this a risk for anyone auto-updating from `stable`. Another replied that they "will never pin to stable" and pin exact versions instead. The original poster explained they track `stable` in development so security patches arrive automatically ([forum, 1–2 Dec 2026](https://community.n8n.io/t/why-was-n8n-3-4-1-tagged-as-stable-today-without-prior-announcement/332754)). A user who tested going back found that 2.42.5 did start on a copy of data upgraded to the 3.0 release candidate, and still would not rely on it ([forum, 25–28 Nov 2026](https://community.n8n.io/t/n8n-3-0-has-no-undo-button/330998)). Not all experience was negative. A Coolify user running n8n v2 with Postgres on a budget VPS called upgrades "a 1 click-button process." A reply noted that the current Coolify template pins a fixed 2.x tag while older templates had no tag at all ([forum, 23 Nov 2026](https://community.n8n.io/t/n8n-v3-and-coolify/330348)).

### Postgres as a dependency with its own clock

n8n supports the two newest Postgres majors plus one older major for compatibility: 17 and 18, plus 16, as of July 2026. Support for 16 ends when Postgres 19.1 ships, expected in February 2027. The window shifts once a year, usually in November. Aurora is experimental. AlloyDB, CockroachDB and YugabyteDB are unsupported ([database docs](https://docs.n8n.io/deploy/host-n8n/configure-n8n/choose-n8ns-database)). A Postgres major upgrade is a separate operation from an n8n upgrade, with its own dump-and-restore or `pg_upgrade` step.

### License and plan boundaries

The Sustainable Use License allows use "only for your own internal business purposes or for non-commercial or personal use" ([LICENSE.md](https://github.com/n8n-io/n8n/blob/master/LICENSE.md)). n8n's FAQ turns this into concrete agency cases ([license FAQ](https://docs.n8n.io/n8n-community-license/community-license/license-faq)):

- **Allowed:** building automations for clients on your own instance "as long as your clients do not have the possibility to create or edit them"; charging for setup, maintenance, training and consulting; running several instances; using n8n invisibly behind your own product.
- **Not allowed:** hosting n8n so clients build workflows; letting external users configure workflows "via a custom UI, our API, MCP, or an AI agent acting on the user's behalf"; forking it into a competing product; white-labelling it.

The free Community edition also leaves out features that small teams often assume come with self-hosting: Git version control, environments, external secrets, external binary storage, SSO, multi-main mode, team projects and workflow or credential sharing. Registering an email unlocks folders, debug-in-editor and custom execution data ([editions](https://docs.n8n.io/deploy/host-n8n/community-edition-features)).

---

## 2. LibreChat: a six-service stack that tracks `main` by default

### Ownership and status

ClickHouse acquired LibreChat on 4 November 2025 and brought founder Danny Avila and his team in-house. It said that "for existing LibreChat deployments, operations continue unchanged with ongoing investment in the open-source project" ([ClickHouse](https://clickhouse.com/blog/clickhouse-acquires-librechat)). The repository now lives at `LibreChat-AI/LibreChat`, remains MIT-licensed and was pushed to on 13 December 2026. Every GitHub release in 2026 through v0.8.9 (17 November) is flagged as a pre-release ([releases](https://github.com/LibreChat-AI/LibreChat/releases)). A Metabase engineer's account calls it "a fast-moving, early-beta OSS AI product" ([Metabase, 20 Jul 2026](https://www.metabase.com/blog/librechat-self-hosted)).

### What the default compose file runs

The default `docker-compose.yml` starts six services ([compose file](https://github.com/LibreChat-AI/LibreChat/blob/main/docker-compose.yml)):

- `api`, using `registry.librechat.ai/librechat-ai/librechat-dev:latest`, with bind mounts for `.env`, `images/`, `uploads/`, `logs/` and `skill/`, plus a `librechat-data` volume;
- `admin-panel`, which refuses to start without `ADMIN_PANEL_SESSION_SECRET`;
- `mongodb`, pinned to `mongo:8.0.20` and started with `mongod --noauth`;
- `meilisearch` v1.35.1, with its data in a version-named directory, `./meili_data_v1.35.1`;
- `vectordb`, using `pgvector/pgvector:0.8.0-pg15` with placeholder credentials;
- `rag_api`, using a `-dev-lite` image.

The `dev` image is built "after each push to main." Running tagged releases instead means editing the image line, and the remote-Linux guide warns that "you won't benefit from the latest feature as soon as they come" ([Docker on Linux guide](https://www.librechat.ai/docs/remote/docker_linux)). A version-named Meilisearch directory means a Meilisearch upgrade starts on an empty index. LibreChat documents a reset script (`npm run reset-meili-sync`) that clears sync flags in MongoDB so conversations are re-indexed ([Meilisearch docs](https://www.librechat.ai/docs/configuration/meilisearch)). The search index can be rebuilt. MongoDB is the record that matters.

An X lead from 6–7 December fits this default: a solo operator installed what they described as an unstable dev build, found it misbehaving, and after an update could not start LibreChat until a second AI assistant helped fix it within minutes ([@xKOPFx](https://x.com/xKOPFx/status/2129734841201819690); unverified anecdote, near-zero engagement).

### The update path

The documented Docker update is `docker compose down`, remove LibreChat images, `git pull`, `docker compose pull`, `docker compose up`. A helper, `npm run update:docker`, needs Compose v2.15.0 or newer, and "a failed pull leaves the running containers and existing images untouched" ([Docker docs](https://www.librechat.ai/docs/local/docker)). The API container has `stop_grace_period: 75s`, because LibreChat drains in-flight provider streams for up to 60 seconds on shutdown. Docker's default 10 seconds would cut runs off mid-stream.

The v0.8.9 upgrade guide is long and written for operators running several replicas ([upgrade guide](https://www.librechat.ai/docs/configuration/upgrade)). Its key points:

- Back up MongoDB, `librechat.yaml` and the encryption credentials. "Keep `CREDS_KEY` and `CREDS_IV`; replacing them is not a migration."
- Stored user credentials now use a `v3` write format with a random IV per value. While older replicas remain, set `credentials.writeFormat: legacy`. "Changing a write-format switch back does **not** convert already stored data. An older release cannot read credentials saved as v3." Two-factor backup codes follow the same pattern.
- MCP name reservations move to a per-tenant unique index. The procedure has five steps. Block MCP create and delete plus account erasure *at your deployment edge*, because "this gate is operational, not a built-in toggle." Upgrade every writer. Run `npm run migrate:mcp-reservations -- --writers-upgraded`, where the flag acknowledges that "the command cannot discover or fence old replicas." Check the indexes with `db.mcpnames.getIndexes()`. Only then reopen writes. "MongoDB tests and a dry run do not establish DocumentDB compatibility."

### What broke in practice (issue reports)

- **rc1 → rc2 on DocumentDB (3 Sep 2026).** After moving from 0.8.8-rc1 to rc2, LibreChat would not start. It was stuck on "Existing index build in progress on the same collection" for the `AgentTriggerDelivery` index, and restarting DocumentDB 5.0 did not help ([#15556](https://github.com/LibreChat-AI/LibreChat/issues/15556)).
- **Idle cost after v0.8.8 (10 Oct 2026).** A single-user Railway deployment with MongoDB Atlas M0 saw idle egress rise from about 2 MB to 10–15 MB per graph interval. Atlas queries went from roughly zero to 0.4–0.5 per second, and connections climbed from about 10 to 37. Pinning rc1, which predates globally started durable trigger workers, restored the baseline. A fix landed on 25 November ([#16970](https://github.com/LibreChat-AI/LibreChat/issues/16970)).
- **Duplicate vectors after upgrade (6 Oct 2026).** Files embedded under 0.8.7 got a second `provision-*` copy in pgvector on their first `file_search` under 0.8.8, so every passage came back twice. The fix stopped new duplicates, but "existing duplicate vectors are not automatically removed" ([#16843](https://github.com/LibreChat-AI/LibreChat/issues/16843)).
- **Memory leak and collateral OOM (25 Nov 2026).** On an instance with about 150 users, the API heap grew by 0.3–0.7 GB per working day, against 0.07 GB before. Within a week the kernel OOM-killed MongoDB and Meilisearch on the 8 GB host. The maintainer traced it to an abort-signal change first shipped in rc2 and said it was fixed in the v0.8.8 release ([#18919](https://github.com/LibreChat-AI/LibreChat/issues/18919)).

**Inference.** The last case shows a property of single-host stacks: one service's leak takes down the stateful dependencies it shares a kernel with.

### Retention: what expires and what never does

LibreChat ties chat retention to MongoDB TTL indexes ([data retention](https://www.librechat.ai/docs/configuration/data_retention)). `interface.retentionMode` takes three values:

| Mode | What expires | Visible until deletion | Users can opt out |
| :-- | :-- | :-- | :-- |
| `temporary` (default) | Only chats a user marks temporary | Regular chats yes, temporary chats no | Yes |
| `all` | Every chat, file and shared link | Yes | No |
| `ephemeral` | Every chat, hidden from history and search, no titles | No | No, the toggle is locked on and enforced by the server |

Lifetimes run from 1 to 8,760 hours. Temporary chats default to 720 hours. Each save of a conversation pushes its deadline forward, so an active chat is not deleted. Each message keeps the deadline it got when saved. Conversations, messages and shared links are deleted by the TTL monitor, "usually within about a minute of the deadline." Files are removed by a separate periodic sweep that deletes the stored object and then its record. **Memories "have no expiry and are not affected by any mode."** A mode change applies only to records written afterwards. Leaving `all` does not cancel deadlines already set. The docs give a `mongosh` `updateMany` to unset `expiredAt`, and note that superseded indexes stay until dropped by hand. A separate background sweep removes up to 100 expired Meilisearch documents per index per minute ([Meilisearch docs](https://www.librechat.ai/docs/configuration/meilisearch)).

By default, regular chats never expire. That is a deliberate policy setting rather than a bug, but it means MongoDB grows until the operator picks a mode.

### Backups

The docs say to back up MongoDB, `librechat.yaml` and the credential keys before every version change ([upgrade guide](https://www.librechat.ai/docs/configuration/upgrade)). In the full documentation export we did not find a dedicated backup-and-restore page covering `uploads/`, `images/`, pgvector and `.env` together (*unknown*; the search covered the complete docs text as of 13 December 2026). File upload depends on the RAG API and pgvector, so a MongoDB-only backup restores chat text without the vectors behind file search.

### Practitioner view: operability won

Metabase's Cloud team compared LibreChat, LobeChat and Open WebUI for company-wide use. Their first criterion was "Ease of deployment and management. This is something we have to *run*, indefinitely." LibreChat won on a Helm-based GitOps deployment, where adding an MCP server became "open a PR, CI redeploys," and on native Anthropic and OpenAI support. Their list of problems: file uploads broken until the RAG API and pgvector were deployed; CSV uploads failing when embedding providers hit rate limits or ran out of credit; a 128-tool ceiling once the Linear MCP was added; OAuth MCP refresh bugs they fixed and upstreamed; and a memory bug they "had to patch by hand in the database." Their summary: "you become a contributor whether you planned to or not" ([Metabase, 20 Jul 2026](https://www.metabase.com/blog/librechat-self-hosted); vendor engineering blog, firsthand).

---

## 3. Open WebUI: one volume until you scale, then one-way choices

### License history

Open WebUI was BSD-3-licensed through v0.6.5 (14 April 2025). A commit on 18 April 2025 titled "license 'branding' clause" ([60d84a3](https://github.com/open-webui/open-webui/commit/60d84a3aae9802339705826e9095e272e3c83623)) introduced the Open WebUI License, first released in v0.6.6 on 5 May 2025. The license keeps BSD-3 wording but adds a clause that bars "altering, removing, obscuring, or replacing any 'Open WebUI' branding." There are three exceptions: deployments with no more than 50 end users in any rolling 30-day window, written permission, or an enterprise license. Contributors sign a CLA. Code from before the commit stays under BSD-3 per `LICENSE_HISTORY` ([LICENSE](https://github.com/open-webui/open-webui/blob/main/LICENSE); [LICENSE_HISTORY](https://github.com/open-webui/open-webui/blob/main/LICENSE_HISTORY)). GitHub's license detector reports it as `NOASSERTION`, so it does not appear as an OSI license in automated inventories.

**Inference.** For an agency, the 50-user threshold counts end users per deployment, not per client. A rebranded shared instance serving several small clients can cross the line where separate single-client instances would not.

### Where everything lives

A default Docker install keeps everything under `/app/backend/data`: the SQLite `webui.db`, an embedded ChromaDB (itself SQLite) for embeddings, and local uploads ([scaling](https://docs.openwebui.com/getting-started/advanced-topics/scaling); [updating](https://docs.openwebui.com/getting-started/updating)). Backup is a tar of the named volume. Restore runs `rm -rf /data/*` and extracts the archive, and the docs warn that restore "deletes everything in the volume before extracting" ([updating](https://docs.openwebui.com/getting-started/updating)).

One documented trap sits just outside that folder. Without a fixed `WEBUI_SECRET_KEY`, recreating the container generates a new key and signs everyone out. The generated key is saved in `/app/backend/.webui_secret_key`, outside the data volume. Users who mounted `./backend:/app/backend` find updates have no effect, because the mount hides the new code. Moving the mount to the data folder then signs everyone out unless the key is copied first ([updating](https://docs.openwebui.com/getting-started/updating)).

### The update journey

The updating page asks the operator to choose a tracking strategy first ([updating](https://docs.openwebui.com/getting-started/updating)):

| Scenario | Documented approach |
| :-- | :-- |
| Personal or homelab | `:main`, pulled manually |
| Shared or team instance | Pinned `:vX.Y.Z` plus Diun notifications |
| Production | Pinned, release notes read, staging first |
| Testing the next release | `:dev` on a second instance with its own volume |

`:main` "can include breaking changes without warning." **Settings › General › Check for updates** queries `update.openwebui.com`, and `OFFLINE_MODE=true` turns that off. On auto-updaters, the docs say the original `containrrr/watchtower` "is unmaintained and fails with Docker 29+" and point to a fork, with a warning that automated updates "can break your deployment if a release includes breaking changes or database migrations."

Recent release notes show how much an update can do on first start. Examples from the current page: v0.13.5 moves every chat's messages into a new `chat_message` table, 100 chats at a time, resuming if interrupted ("Back up the database first, and update every instance that shares the database together"). Image-generation environment variables are read once, turned into "image connections" open to all users, and then ignored. Arena models become router models. Tool methods must be `async def` or the tool is switched off the first time it fails to load. Several event names used by webhooks change ([updating](https://docs.openwebui.com/getting-started/updating)).

Rollback means pinning the old tag. But "if the version you updated to ran a database migration, the migration stays in place after you roll back the container," so the path back is a pre-update backup. With several replicas, "rolling updates are not supported across a release that changes the database schema": stop all replicas, let one migrate, restart the rest ([updating](https://docs.openwebui.com/getting-started/updating)).

### Scaling turns defaults into decisions

Adding replicas requires Postgres, Redis, a client-server vector database and shared object storage ([scaling](https://docs.openwebui.com/getting-started/advanced-topics/scaling)). Three documented constraints are hard to reverse:

- "Open WebUI does not migrate data between databases, so plan this before you have production data in SQLite."
- SQLite on NFS, CephFS, Azure Files or network-backed Kubernetes volumes "works at low load and then fails under concurrency," and "no setting fixes this while SQLite stays on network storage."
- Without Redis, a session token stays valid after sign-out until it expires, by default after four weeks.

### Issue reports in the window

- **Database error after an update (31 Aug 2026, v0.11.2).** The container failed with a SQLAlchemy `ProgrammingError` and was closed as a duplicate of an earlier report ([#29300](https://github.com/open-webui/open-webui/issues/29300)).
- **Cancelled writes locking SQLite (19 Oct 2026).** A chat message write that was cancelled could hang and leave SQLite locked ([#32741](https://github.com/open-webui/open-webui/issues/32741)).
- **Silent file-descriptor leaks (14 Nov and 4 Dec 2026).** On v0.13.3, about 520 descriptors on `webui.db` and `webui.db-wal` piled up over 2.5 days until the 1,024 limit was hit and outbound calls failed. "The journal was completely silent" ([#34417](https://github.com/open-webui/open-webui/issues/34417)). On v0.13.5, saving **Admin Settings › Connections** leaked about 1,000 descriptors per save when the model list changed. A maintainer reproduced it, and it was closed 7 December ([#35638](https://github.com/open-webui/open-webui/issues/35638)).
- **Write amplification from agent chats (10 Nov 2026).** While a terminal coding agent replied, Open WebUI rewrote the entire chat about once a second: 0.03 MB/s for a new chat, 10.5 MB/s for a 4.4 MB chat. A normal model reply saves four times in total. Fixed the next day ([#34062](https://github.com/open-webui/open-webui/issues/34062)).

**Inference.** None of these cost data. All four sit on the single-file SQLite default and surface as availability or disk-wear problems that do not appear in logs until a limit is hit.

### Retention and export

Users can export and import chats in **Settings › Data Controls** ([files, import and export](https://docs.openwebui.com/features/chat/files-import-export)). We found no documented setting that expires all chats across a deployment, comparable to LibreChat's `retentionMode` (*unknown*; based on a search of the complete docs export on 13 December 2026). The enterprise material treats retention as something operators do to their own database.

### Practitioner view

Metabase's evaluation gave Open WebUI "a genuine deployment and a couple of weeks of tire-kicking" and found it "polished, with all the enterprise-y admin knobs you'd want." It was rejected because reaching Anthropic needed a community "function," "literally a chunk of Python someone wrote" ([Metabase, 20 Jul 2026](https://www.metabase.com/blog/librechat-self-hosted); this describes the product at evaluation time and may be outdated). An October X lead called it "quite good" for research but "a pain to setup" ([@richgel999](https://x.com/richgel999/status/2106065251372327059); unverified anecdote).

---

## 4. Coolify: the control plane is a second system to back up

### The responsibility boundary

Coolify manages applications and databases on servers you connect over SSH. Cloud and self-hosted versions use the same open-source codebase and feature set. The difference is who runs the control plane. Coolify Cloud costs from $5 a month for two connected servers, plus $3 per extra server. Under both options "you manage... application data, database data, and a tested backup and restore strategy" ([comparison](https://coolify.io/docs/core/selfhosted-cloud-comparison)).

### Backing up Coolify itself

An instance backup covers projects, resources, settings and deployment history. It "does not back up data stored inside your applications, databases, or volumes" ([instance backup](https://coolify.io/docs/core/backup-and-recovery/instance-backup)). The documented path:

1. Open **Settings › Backup**. If backups are disabled, validate the Coolify server first. **Configure backup** creates a daily schedule (`0 0 * * *`).
2. Save the `APP_KEY` line from `/data/coolify/source/.env` somewhere else. "A database backup does not include this file," and S3 copies hold only the database dump.
3. Set local and S3 retention. Each has three independent limits (backups, days, GB), and `0` means unlimited. "Delete after S3 upload" keeps the local copy if any destination fails and marks the run **S3 warning**.
4. Or run `pg_dump --format=custom` against `coolify-db` from the terminal.

**Backup before update** is on by default, and a failed backup blocks the update. It only runs when the recurring backup is configured and *enabled*. "A paused backup is skipped," and running `upgrade.sh` directly skips it too ([instance backup](https://coolify.io/docs/core/backup-and-recovery/instance-backup); [update](https://coolify.io/docs/core/instance-management/update)).

### Updates and the auto-update default

**Settings › Updates** offers Stable (default, moving `latest`), Preview, Nightly and Custom image channels. Nightly can include "database changes that a stable release does not expect." When automatic updates are on, Coolify installs new releases daily at midnight by default and checks the versions file hourly. `AUTOUPDATE` in `.env` overrides the dashboard. Updates restart the control plane only, "usually for less than a minute," and do not touch the workloads ([update](https://coolify.io/docs/core/instance-management/update)). A downgrade needs the terminal, needs auto-update turned off first so the instance does not upgrade itself again, and comes with a warning: "Changing the version does not restore the earlier database state" ([downgrade](https://coolify.io/docs/core/instance-management/downgrade)).

### Security cadence as an operational input

Coolify's GitHub advisory page lists 70 advisories published in 2026: 16 in January, 11 in June, 34 in July and 9 on 1 December. Eighteen are rated critical. They include authenticated remote code execution to host root through command injection, a missing check on terminal websocket routes, and several cross-team or cross-tenant IDORs, including a December advisory on "incomplete Docker Compose validation [that] allows host compromise and cross-tenant access" ([security advisories](https://github.com/coollabsio/coolify/security/advisories)). Counts are as published through the GitHub API on 13 December 2026.

**Inference.** For a small operator this sets up a real tension. Auto-update narrows the window during which those advisories apply. Pinning protects against a release that breaks the control plane. The docs offer the backup-before-update gate as the mechanism that reconciles the two, and it only works while a backup schedule is enabled.

### Backing up what Coolify deploys (issue reports)

Coolify can schedule database dumps and, more recently, volume backups to S3, SFTP, FTPS or WebDAV ([storage backups](https://coolify.io/docs/core/persistent-storage/storage-mounts/backups)). Issues in the window show where these jobs fail quietly or produce dumps that cannot be restored:

- **MongoDB "all databases" stopped mid-dump with no error (29 Aug 2026).** The run reported `Location: N/A, 0 B` after about six seconds. Closed 23 October ([#11549](https://github.com/coollabsio/coolify/issues/11549)).
- **Postgres dumps unusable for Supabase (20 Oct 2026).** Coolify ran `pg_dump --no-acl --no-owner`, so a restore lost the grants Supabase's roles depend on, and GoTrue and PostgREST failed afterwards ([#12244](https://github.com/coollabsio/coolify/issues/12244)).
- **Instance backup actions refused (9 Nov 2026, v4.7.1–4.7.2).** Enabling S3 returned "This action is unauthorized" and downloading returned "Team not found" for the root team owner ([#12505](https://github.com/coollabsio/coolify/issues/12505)).
- **Volume backups to S3 Object Lock buckets failed (19 Oct 2026)** because the pipe sent no `Content-MD5` ([#12211](https://github.com/coollabsio/coolify/issues/12211)).

### Leaving Coolify

Cory Dransfeldt described moving personal infrastructure off Coolify in March 2026. He called it "an excellent tool" that helped while learning, but wanted to remove the abstraction once comfortable. His steps: inventory containers; write one consolidated `docker-compose.yml` per server; create new volumes with readable names in place of Coolify's generated IDs such as `rccw4kock44w0g0kgckkww0o_forgejo-data`; copy data with a throwaway Alpine container; test with a non-critical service; then cut over. Git-push deploys previously handled by Coolify webhooks were rebuilt with `adnanh/webhook` on the host behind Caddy ([coryd.dev, 27 Mar 2026](https://www.coryd.dev/posts/2026/migrating-infrastructure-off-coolify); firsthand blog). The exit worked because workloads were ordinary Docker containers and volumes. The cost was rebuilding the routing, certificates and deploy hooks that Coolify had been providing.

A 10 December X lead from a solo founder in Germany lists Ollama, Open WebUI, n8n, Nextcloud and Coolify, and adds that free "still means a small server, updates, and backups" ([@Rachiiiid](https://x.com/Rachiiiid/status/2130951634431639565); unverified anecdote).

---

## 5. Daytona: when the self-hostable option goes away

### Timeline (verified against primary sources)

- **11 June 2026.** Daytona announced it was moving its "production codebase to closed source," citing security as "the only reason that matters to us." The post argues that AI systems can now search public isolation code for exploitable flaws faster than defenders can respond, and that "for infrastructure whose only purpose is to contain hostile code," an open codebase is "an unacceptable" risk. The existing repository "will stay public," with no further maintenance ([Daytona](https://www.daytona.io/dotfiles/updates/daytona-is-going-closed-source)).
- **23 June 2026.** v0.190.0, the last release, shipped together with a "daytona maintenance notice" commit. The README now reads: "This repository is no longer maintained… It remains public and free to use, fork, and build on under the LICENSE, as is and without support or warranty." The linked LICENSE at that tag is AGPL-3.0 ([repo](https://github.com/daytonaio/daytona); [LICENSE at v0.190.0](https://github.com/daytonaio/daytona/blob/v0.190.0/LICENSE)).
- **By December 2026.** The repository is archived (read-only) and holds only `README.md` and `assets/`. The last push was on 24 July. The exact archive date is not exposed by the API (*unknown*; one third-party review gives 3 October). SDKs, guides and integrations now sit in a separate `github.com/daytona` organization. The `skills`, `guides` and `integrations` repos are Apache-2.0. The `clients` repo shows no detected license.

The earlier self-hosting deployment docs return 404. The current docs offer **Bring Your Own Compute**: a "custom region" where your runner nodes, and optionally a regional sandbox proxy and snapshot manager, connect through a reverse tunnel to "Daytona's control plane." BYOC "must be enabled for your organization," and the docs now point to a "Daytona v2" documentation site ([BYOC](https://www.daytona.io/docs/en/bring-your-own-compute/); [regions](https://www.daytona.io/docs/en/regions/)). **Inference.** Data locality is available. Running the control plane yourself is not.

### Reaction

The Hacker News thread on the announcement was short and critical. "Security by obscurity is not the answer," one commenter wrote. Another called it "a lame excuse," since vulnerabilities "will still easily be found without the source." A third wondered "how common this will become" ([HN, 12 Jun 2026](https://news.ycombinator.com/item?id=48509317)). Six months later, an engineer replying to Daytona's CEO on X said they dropped Daytona from a sandbox evaluation because using open source to raise and then closing it "kills dev trust" ([@subhajitsh, 12 Dec 2026](https://x.com/subhajitsh/status/2131671970542719136); unverified anecdote).

### The managed side's own failure mode

Two months before the license change, Daytona disclosed that its default snapshot shipped with passwordless sudo while the CLI and SDK held the API credential in a sandbox process's memory. Anyone with a shell in the sandbox could read the key and act as the launching account, across the organization's sandboxes. Daytona patched all regions within five hours of the 9 April report, moving credential stripping to the proxy. It added the caveat that "a successful exploit would look identical to normal API traffic in our logs, so we can't actually prove the negative," and told affected users to rotate keys ([Daytona advisory, 13 Apr 2026](https://www.daytona.io/dotfiles/updates/security-advisory-api-credential-exposure-in-sandboxes)). **Inference.** With a managed dependency, the operator learns of an incident when the vendor publishes it, and can check exposure only with logs the vendor admits cannot settle the question.

The sibling chapter on sandboxes covers Daytona's runtime classes, pricing and lifecycle API ([systems/sandboxes.md](../systems/sandboxes.md)).

---

## 6. Cross-cutting patterns

### The key is never in the dump

Every project in this study encrypts secrets with a key kept outside its main datastore. In every case, a database backup without the key restores data that cannot be read:

| Project | Key | Where it lives | Documented consequence of loss |
| :-- | :-- | :-- | :-- |
| n8n | `config` in `.n8n`, or `N8N_ENCRYPTION_KEY` | User folder or environment | Restored credentials "can't be decrypted" ([n8n](https://docs.n8n.io/deploy/host-n8n/keep-n8n-running/backup-and-restore)) |
| LibreChat | `CREDS_KEY`, `CREDS_IV` | `.env` | "Replacing them is not a migration" ([LibreChat](https://www.librechat.ai/docs/configuration/upgrade)) |
| Open WebUI | `WEBUI_SECRET_KEY`, or `/app/backend/.webui_secret_key` | Environment, or outside the data volume | All sessions invalidated ([Open WebUI](https://docs.openwebui.com/getting-started/updating)) |
| Coolify | `APP_KEY` | `/data/coolify/source/.env` | "Restored secrets cannot be read" ([Coolify](https://coolify.io/docs/core/backup-and-recovery/instance-backup)) |

### Migrations run forward only

All four self-hosted projects run schema migrations automatically at startup, and none documents a general downgrade. n8n offers `db:revert` one migration at a time, with an exit code that cannot be trusted. LibreChat makes new data formats unreadable to older releases. Open WebUI and Coolify both say an image rollback leaves the newer schema in place. In each case the documented rollback is restoring a backup taken just before the update. That makes the backup a precondition of upgrading. Coolify alone enforces this, and only while its schedule is enabled.

### The default image tag decides how often surprises arrive

n8n's `stable` and `latest`, LibreChat's default `librechat-dev:latest`, Open WebUI's `:main` and Coolify's Stable channel with daily auto-update all move without the operator acting. Each project's docs recommend pinning for production. The forum and issue record shows operators split between pinning, for predictability, and tracking, for security patches. In n8n and Open WebUI, multi-process deployments must also keep every process on the same version.

### Deleting data is not reclaiming disk

n8n (SQLite and Postgres), n8n Data Tables, and LibreChat's pgvector duplicates all show the same pattern: rows go but space stays, and some quota checks read physical size. Reclaiming space takes `VACUUM`, `VACUUM FULL` with an exclusive lock, or a rebuild. On managed Postgres without shell access, those may not be available at all.

### Retention defaults differ widely

| Project | Default retention | Where it is set |
| :-- | :-- | :-- |
| n8n | Finished runs pruned at 14 days or 10,000 runs; annotated and waiting runs kept; S3 binaries kept until a bucket lifecycle rule removes them | Environment variables, per-workflow settings, S3 lifecycle |
| LibreChat | Regular chats never expire; temporary chats 30 days; memories never | `interface.retentionMode` in `librechat.yaml` |
| Open WebUI | No deployment-wide chat expiry found in docs | User exports and admin actions |
| Coolify backups | Unlimited unless a count, age or size limit is set | **Settings › Backup › Retention** |

### Managed dependencies have their own lifecycles

Each stack depends on other databases with their own upgrade rules. n8n follows a moving window of Postgres majors, and support for Postgres 16 ends around February 2027. LibreChat pins MongoDB 8.0.20 without authentication on a private Docker network, keeps Meilisearch in a version-named directory that must be rebuilt after upgrades, and runs pgvector on Postgres 15. Open WebUI at scale adds Redis or a Redis-compatible server; it names Valkey and Dragonfly as workable but untested, and Dragonfly's cluster mode lacks the pub/sub it needs. Managed versions of these services remove the shell access that some documented maintenance steps assume, as the Railway thread shows.

### Ownership moved in 2025–2026

Between April 2025 and June 2026, one project was acquired (LibreChat, by ClickHouse), one tightened its license with a branding clause (Open WebUI), and one closed its source entirely (Daytona). n8n's license has been source-available since 2022, with agency-relevant limits stated in its FAQ. Coolify remains Apache-2.0 and its Cloud tier runs the same codebase. In each case, existing deployments kept running. What changed was the right to modify, rebrand, resell or keep receiving fixes.

---

## 7. Unknowns and gaps

- **Scale of n8n execution bloat.** The 80 GB figure comes from one unverified post. We found no in-window incident report with table sizes and settings that would separate default retention from disabled pruning or a stopped system task.
- **LibreChat backup guidance.** No consolidated backup-and-restore procedure covering MongoDB, uploads, pgvector and keys appeared in the docs export. Operators may rely on community guides not reviewed here.
- **Open WebUI deployment-wide retention.** The docs searched contain no global chat-expiry setting. Admin-panel controls not described in the docs may exist.
- **Daytona archive date and any community fork.** The GitHub API does not expose when the repo was archived. We did not find an active, adopted fork of the AGPL code in the window.
- **Coolify advisory exposure.** The advisories list affected versions, but we found no public data on how many self-hosted instances ran vulnerable versions or for how long.
- **Survivorship.** Forum and issue threads overrepresent failures and the people able to describe them. Operators whose upgrades simply worked rarely post. The positive accounts here (one-click n8n upgrades on Coolify, Metabase's LibreChat rollout) are single sources.
