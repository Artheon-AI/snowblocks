# Move Snowblocks or go back to a copy

Snowblocks has no backup or restore command yet. This is what whoever replaces the database with an earlier copy has to do, and what a future command must do for them. The copy can be the data directory of a stopped PostgreSQL server or a dump loaded into an empty database.

**A backup is complete only with the database and the folder of files.** The database knows the names and who may read each file. The folder holds the contents. Keep both private, together and away from this machine.

## Make a copy or move to another machine

1. Ask everyone to save, then stop Snowblocks. Check notes for **Not saved yet**. Copy any waiting text somewhere safe before logging out or changing machines. Use `snowblocks server stop` on a server from setup, **Stop** for a server of your own on a Mac, or `just stop` in a checkout. For Docker use [the Compose commands](compose.md#copy-or-move-it).
2. Copy the stopped `postgres` folder **first**, or make a dump with PostgreSQL running alone. **Then** copy the whole `files` folder, including hidden files. Use `cp -a` into a new, private folder for each backup. A file added in between can then only be extra. In the other order the database can name a file that never made it into the copy. Also save `web` if you keep certificates.
3. For a move, set up the destination in private and stop it. Keep the original stopped, also after a restart. On a server from setup, run `snowblocks server autostart off` there. Set aside the destination's empty database and folder of files. Put the copied database in place first, then its own copy of `files`. Keep permissions and give each folder to its account below. Never point two copies at the same folder, even briefly. Both copies have the same mark, so Snowblocks cannot tell them apart. A deletion in one could lose a file in the other.
4. For a move of the latest data with no changes since the copy, start only the destination. Sign in and check a note and a task with its day. Download a file and compare it with the original (`sha256sum` on Linux, `shasum -a 256` on a Mac). Add a file and open it before retiring the source. For an earlier copy, follow the steps below **before starting Snowblocks**.

| Installation | Folder containing `postgres` and `files` | Owner of `postgres` | Owner of `files` |
| --- | --- | --- | --- |
| Linux | `/var/lib/snowblocks` | `snowblocks-database` | `snowblocks` |
| Mac, system services | `/Library/Application Support/Snowblocks/data` | `_snowblocks_database` | `_snowblocks` |
| Mac, this person only | `~/Library/Application Support/ai.artheon.snowblocks.own/data` | You | You |
| Checkout | `.data` | You | You |

For an external database use its dump and the folder named by `SNOWBLOCKS_FILES`. For a backup from before Snowblocks supported files there is only the database.

## If the folder of files is wrong

Keep the hidden `.snowblocks` file with the folder when you move it. It says which instance owns the folder. Snowblocks writes it once, on first use of an empty folder with a database that has no files. After that, even a new empty folder can mean a missing disk. Never copy just the mark.

The folder has to be on a disk of this machine, or on one that is attached to it like a disk. It can be a link to a folder on another disk, except in a checkout. A folder shared over the network, such as NFS, was not tried: Snowblocks locks the folder and renames in it, and not every share allows that.

The server stays ready. Records still work and people can open files that are there. Snowblocks takes no uploads and removes nothing from a missing, empty, unmarked, unreadable, foreign or read-only folder. See `snowblocks server status` and `snowblocks server logs`, or [the Compose commands](compose.md#if-files-are-unavailable). With less than 1 GB available to the server, including room reserved for uploads in progress, it refuses new files but still clears expired ones.

1. Check the disk, mount, owner and permissions above. Bring the original folder back or restore it in full from a backup. Check that the service sees the mount. If necessary restart the service after mounting it.
2. **Only if the files really are lost**, keep a copy of what remains and prepare a private replacement folder at the same path, mode `0700`, owned by the account above. Check that it is on the intended disk. A folder still used by another instance must stay with that instance.
3. While Snowblocks runs, use `snowblocks server go-on-without-files`. For one person on a Mac use `SNOWBLOCKS_OWN_SERVER=ai.artheon.snowblocks.own snowblocks server go-on-without-files`. For Docker use `docker compose exec snowblocks snowblocks-server --go-on-without-files`.
4. Read how many entries are in the folder, how many files the database names and how many are missing. Press Enter to cancel. Type `go-on` only if you mean to use this folder. In a script pass `--confirm go-on`. The command marks the folder, deletes nothing and leaves a correct mark alone. Marking another instance's folder takes it away from that instance. Normal cleanup resumes, so save any contents you need elsewhere first.
5. Add and open a file. No restart is needed after marking. The old records stay. Opening one whose contents are gone says “This file is missing”.

## Go back to a copy of the database

A copied data directory only starts with the same major version of PostgreSQL that made it. A dump also loads into a newer one. Either way, use a build of Snowblocks that is at least as new as the one that last ran on the copy. A newer build migrates the copy when it starts, and an older one refuses to start. A copy from before the first release cannot be used any more.

1. **Stop Snowblocks** before you replace anything, and never run it on the old database and the copy at the same time. Both would claim to be the same instance.
2. **Replace the whole database**, every table together. See [Open the database while Snowblocks is stopped](#open-the-database-while-snowblocks-is-stopped). Blocks, layouts, records, positions and the changes behind them are only right with each other. If the one that you replace still opens, first ask it who changed their password since, as in step 3, and [who was erased since](#erase-again-who-was-erased-since). Once it is moved away, you would have to put it back for that.

   **Then put the matching folder of files in place.** First set the current one aside and keep it. If all you have is the database from before an update, leave the current folder in place. A version from before files ignores it. Keep it for the next update.

   - **Older folder.** The database lists files added in between, but they will not open. A matching mark says nothing about the date. Look for a later copy before you go on.
   - **Newer folder.** Files added in between have no records in the copy. What somebody took out of the trash with **Erase now** is missing, even on the same day. Files that left the trash after their 30 days are there for 15 more, so going back further than that can lose them too. Keep a separate copy of the folder with each database backup.

   The first time the restored database sees extra contents, a **15-day window** starts for those contents, even if they are years old. Save them elsewhere within that time. The server cannot recover their names or links. A copy made between an upload and its save knows it as an unfinished upload. **Keep a separate copy of the files before starting Snowblocks.** Cleanup can remove an unfinished upload after the server has run for a day or once 15 days have passed since the upload, whichever comes first. With an older backup that can be the first cleanup after startup. A removal already committed in the copy can finish immediately. A deadline already in the copy does not start again.

   After its 30 days in the trash a file's contents wait another 15 days. Contents of a deleted workspace wait 15 days from the next inspection. Cleanup runs hourly. If the server warns about the folder, [check the mount and the copy](#if-the-folder-of-files-is-wrong) before accepting a replacement.

3. **End every session and whatever else lets someone in** in the copy before you start Snowblocks. A copy brings back sessions that ended after it was made, a code for the first setup that someone may still have, and links to join or to set a new password that were used, replaced or cancelled since:

   ```sql
   DELETE FROM sessions;
   UPDATE installation SET setup_code_hash = NULL, setup_expires_at = NULL;
   UPDATE invitations SET ended = 'revoked', ended_at = now() WHERE ended IS NULL;
   UPDATE password_resets SET ended = 'cancelled', ended_at = now() WHERE ended IS NULL;
   DELETE FROM terminal_requests;
   DELETE FROM agent_requests;
   DELETE FROM agents;
   ```

   **Passwords go back too.** Each account has the password it had when the copy was made, and a newer one is not known any more. Nothing in the copy says who changed theirs since. If you still have the database you replaced, ask it with the time of the copy:

   ```text
   SELECT DISTINCT a.username FROM account_events e JOIN accounts a ON a.id = e.account_id
   WHERE e.what LIKE 'password_%' AND e.at > 'TIME_OF_THE_COPY';
   ```

   Tell these people to sign in with their earlier password and to change it at once under **Settings → You**. If an earlier password is one that someone else knew, end it before you start Snowblocks. It would work until its owner sets another one, also while a link for them is open:

   ```sql
   UPDATE accounts SET password_hash = '' WHERE username = 'THEIR_USERNAME';
   ```

   Then no password opens the account. Start Snowblocks, make a link for its owner under **Settings → Snowblocks instance** and hand it over. If nobody else is an instance administrator, replace the password of the one there is with `snowblocks server recover`, or `just recover-admin` in a checkout, also before you start Snowblocks. It needs only the database.

   The first line also removes the codes that desktop apps were about to exchange (`client_grants`). The last three end pending sign-ins and disconnect agents. Deleting sessions alone leaves agents able to renew their access. Deleting the agents also ends their unused file transfers. If a copy predates terminals or agents, skip only the lines for tables it does not have. Everyone signs in again and connects their agents again. Invite again whoever has not joined yet. A link made after the copy is unknown to it and does not work either.

4. **Check who has access before starting Snowblocks.** The copy also brings back what these were when it was made:
   - passwords, including one that was replaced since because someone else knew it
   - memberships that were ended and roles that were lowered since. Whoever joined after the copy was made is gone, with the account they created to join
   - who was an instance administrator then. Whoever was removed since is one again, and whoever became one since is not
   - ownership that was transferred since. The former Owner is the Owner again, with every right that goes with it, and the member who took over has their earlier role
   - workspaces that were deleted since, with their blocks, rails and members. Nobody is told that one is back
   - contacts, companies, deals, tasks, notes and files that were erased since. [Erase them again](#erase-again-who-was-erased-since)
   - the domain of the instance. If you open the copy at an IP address, new links lead to that domain, so look at it under **Settings → Snowblocks instance**. Otherwise it does not count
   - the first setup, if the copy is older than the claim. Then whoever has a new setup code can claim the instance, so keep it private until you have.

   This lists every workspace of the copy with its Owner and then its other members, one person and their role to a line. Run it before you start Snowblocks, and compare it with what people know:

   ```sql
   SELECT w.name, w.id, w.created_at::date AS created, a.username, m.role
   FROM workspaces w
   JOIN memberships m ON m.workspace_id = w.id
   JOIN accounts a ON a.id = m.account_id
   ORDER BY w.name, w.created_at, w.id, m.role <> 'owner', a.username;
   ```

   Usually it is enough to ask each Owner who is one again to repeat in **Settings → Workspace** what they did before: transfer ownership, or delete the workspace. If a former Owner must not get in again, settle it before you start Snowblocks. A transfer is these two changes, in this order and together. PostgreSQL refuses to save anything that leaves a workspace with no Owner or with two:

   ```sql
   BEGIN;
   UPDATE memberships SET role = 'admin'
   WHERE role = 'owner' AND workspace_id = 'WORKSPACE_ID';
   UPDATE memberships SET role = 'owner' WHERE workspace_id = 'WORKSPACE_ID'
     AND account_id = (SELECT id FROM accounts WHERE username = 'NEW_OWNER');
   COMMIT;
   ```

   `DELETE FROM workspaces WHERE id = 'WORKSPACE_ID';` deletes a workspace with everything in it.

   Once it is safe, start Snowblocks. The copy also forgot which transfers, departures and deletions were already done. Nobody repeats one by accident, because everyone has to sign in again first.

## Erase again who was erased since

Somebody who was erased after the copy was made is back with everything about them, and nobody is told. If you still have the database you replaced, it knows their IDs and nothing else about them. Ask it with the time of the copy:

```sql
SELECT w.name AS workspace, w.id AS workspace_id, r.kind, r.record_id FROM changed_records r
JOIN record_changes c ON c.workspace_id = r.workspace_id AND c.revision = r.revision
JOIN workspaces w ON w.id = r.workspace_id
WHERE r.what = 'erased' AND c.at > 'TIME_OF_THE_COPY'
ORDER BY w.name, r.kind;
```

It also lists what the server erased by itself after 30 days in the trash. The Owner or an Admin of the workspace then does it again, once Snowblocks runs. For a contact, company or deal, open the link of the record, `?page=record-contact-ID`, `?page=record-company-ID` or `?page=record-deal-ID`, choose **Delete** in its menu and then **Erase now**. For tasks, notes, files or several records, use a terminal:

```sh
snowblocks record remove ID -w WORKSPACE
snowblocks record erase ID -w WORKSPACE
```

`WORKSPACE` is the name or the ID, and two workspaces can have the same name. Both commands take up to 500 IDs. The second one asks for the name first, or for several for their number, such as `2 records`. A script gives it with `--confirm`. A task, note or file only about the person goes with them. Check the ones that stay. Snowblocks never looks inside their files. A contact goes out of their deals again as well, with their name, addresses and numbers. What somebody corrected by hand before, such as a first name alone, is back in the copy too. The question lists these texts again, and a script with `--confirm` does not see them.

If one ID is answered with `no_record`, nothing is done with the others either. That record was added after the copy was made and is not in it, so leave it out. Without the old database, only the people who asked for it know whom to erase. Every other copy that you keep has them too, until you delete it.

## Open the database while Snowblocks is stopped

`just server` and `just dev` keep the database in `.data/postgres` and stop PostgreSQL when Snowblocks stops. A copy of that folder is only good if you make it after that. To go back to one, set aside the current folders and put back `.data/postgres` first, then `.data/files`.

Then start PostgreSQL alone, in the same checkout. Set `bin` to the folder with `pg_ctl` for the version in `.data/postgres/PG_VERSION`, such as `/usr/lib/postgresql/16/bin` on Debian or Ubuntu, or `/opt/homebrew/opt/postgresql@17/bin` with Homebrew.

```sh
bin=/usr/lib/postgresql/16/bin
export SNOWBLOCKS_DATABASE_SOCKET="$(mktemp -d /tmp/snowblocks-sql.XXXXXX)"
"$bin/pg_ctl" -D .data/postgres -w -l "$SNOWBLOCKS_DATABASE_SOCKET/log" -o "-k $SNOWBLOCKS_DATABASE_SOCKET -h '' -p 5432" start
"$bin/psql" -h "$SNOWBLOCKS_DATABASE_SOCKET" -U snowblocks snowblocks
```

The SQL on this page goes into `psql`. `just recover-admin` works in this terminal too. To load a dump made with `pg_dump` in place of the current database, before the SQL:

```sh
"$bin/psql" -h "$SNOWBLOCKS_DATABASE_SOCKET" -U snowblocks postgres \
  -c 'ALTER DATABASE snowblocks RENAME TO replaced' -c 'CREATE DATABASE snowblocks'
"$bin/psql" -h "$SNOWBLOCKS_DATABASE_SOCKET" -U snowblocks -v ON_ERROR_STOP=1 snowblocks -f DUMP.sql
```

Stop PostgreSQL before you start Snowblocks again:

```sh
"$bin/pg_ctl" -D .data/postgres -m fast stop
unset SNOWBLOCKS_DATABASE_SOCKET
```

### On a server that setup made

Stop everything and start only the database:

```sh
snowblocks server stop
# On Linux:
sudo systemctl start snowblocks-database
# On a Mac:
sudo launchctl bootstrap system /Library/LaunchDaemons/ai.artheon.snowblocks.server.database.plist
# On a Mac where it does not start by itself:
sudo launchctl bootstrap system '/Library/Application Support/Snowblocks/resting/ai.artheon.snowblocks.server.database.plist'
```

The package of Snowblocks has no `psql`. Install it with `sudo apt-get install postgresql-client` on Debian or Ubuntu, or with `brew install libpq` on a Mac, which puts it into `/opt/homebrew/opt/libpq/bin`. The database knows people by their account on the machine, so run it as that of Snowblocks:

```sh
# On Linux:
sudo -u snowblocks psql -h /run/snowblocks snowblocks
# On a Mac:
sudo -u _snowblocks /opt/homebrew/opt/libpq/bin/psql -h '/Library/Application Support/Snowblocks/run' -U snowblocks snowblocks
```

Afterwards `snowblocks server start` starts the rest.

To go back to a copy of the folder with the data, stop the database too, move `postgres` in that folder away and keep it, and put the copy in its place with `sudo cp -a`, which keeps the account that it belongs to. If that is another one now, give it to `snowblocks-database`, on a Mac `_snowblocks_database`, with `sudo chown -R`. Then put back `files` the same way, owned by `snowblocks` or `_snowblocks`, unless you are keeping the current folder. Only its owner should have access (`0700`). Start only the database again for the SQL on this page. Do not run `snowblocks setup` before that. It starts Snowblocks as well, and whoever had a session in the copy is signed in again.

To load a dump instead, let the account of the database make an empty one, and load it as Snowblocks. On Linux:

```sh
sudo -u snowblocks-database psql -h /run/snowblocks -U postgres postgres \
  -c 'ALTER DATABASE snowblocks RENAME TO replaced' -c 'CREATE DATABASE snowblocks OWNER snowblocks'
sudo -u snowblocks psql -h /run/snowblocks -v ON_ERROR_STOP=1 snowblocks <DUMP.sql
```

With [Docker Compose](compose.md#copy-or-move-it), `docker compose stop snowblocks` leaves the database running, and `docker compose exec database psql -U snowblocks snowblocks` opens it.

## What needs no reset

**The history of blocks, rails and workspace names.** Each committed change to them has a random mark, and every client names the marks it relies on with each request. After a restore the instance finds that it does not have them, even when its positions have long passed those the client knows. It then sends a new list, and refuses any change made from what is gone. Nothing depends on anyone remembering a step here. See [003_blocks.sql](../apps/server/migrations/003_blocks.sql).

**The history of records**, such as contacts. Each save of them has a revision with a random mark, and it works in the same way. A page that knows a revision which the copy lacks hears of it with its next request and reads its records again. That includes a copy from before Snowblocks had records: they are there and empty after the first start.

**The order of names.** It comes from ICU, a library that PostgreSQL uses, and another machine or another package can have another version of it. Snowblocks notices that when it starts and builds the indexes that depend on it again.

Memberships, roles and accounts have no such marks, and neither has a workspace that was created or deleted. A page reads them again when it hears of the restore, and shows whatever the copy says. Nobody is told what changed, so step 4 is yours to do.

Never copy single rows of `changes` or `record_changes` between databases, write marks yourself or change `workspaces.sync_position` or `record_revisions`. A mark promises that everything before it is there too.

## What people see

Everyone has to sign in again, because step 3 ended their sessions. A page that was open goes back to signing in, and what someone was still typing or saving there is gone with it. Tell people to finish and save before you stop Snowblocks. A draft kept in a browser is outside the backup.

Without step 3 a page would stay open. It is built to survive that, for example when a database was replaced without following these steps: a page that has seen something the copy lacks changes to what is there now, and says that the workspace was restored. What someone was still saving stays with them, marked as not saved, and they decide whether to save it again. That includes a change that was saved just before, if the page had not yet read it back from the instance. What they were just typing in a contact or a company stays with them the same way. An operation that the copy holds is recognised when it is repeated, and is not done twice.

A browser or desktop app that was closed may still have a copy of the list from before. It shows nothing of it until the instance confirms its history, and drops it when that fails.

What was saved after the copy was made is gone. No page puts it back, because it may no longer fit what is there.
