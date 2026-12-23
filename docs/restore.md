# Go back to a copy of the database

Snowblocks has no backup or restore command yet. This is what whoever replaces the database with an earlier copy has to do, and what a future command must do for them. The copy can be the data directory of a stopped PostgreSQL server or a dump loaded into an empty database.

A copied data directory only starts with the same major version of PostgreSQL that made it. A dump also loads into a newer one. Either way, use a build of Snowblocks that is at least as new as the one that last ran on the copy. A newer build migrates the copy when it starts, and an older one refuses to start.

1. **Stop Snowblocks** before you replace anything, and never run it on the old database and the copy at the same time. Both would claim to be the same instance.
2. **Replace the whole database**, every table together. See [Open the database while Snowblocks is stopped](#open-the-database-while-snowblocks-is-stopped). Blocks, layouts, positions and the changes behind them are only right with each other.
3. **End every session and whatever else lets someone in** in the copy before you start Snowblocks. A copy brings back sessions that ended after it was made, a code for the first setup that someone may still have, and links to join or to set a new password that were used, replaced or cancelled since. It also brings back email addresses that people gave up, perhaps because someone else reads them now. So nobody can reset a password by email until they confirm their address again:

   ```sql
   DELETE FROM sessions;
   UPDATE installation SET setup_code_hash = NULL, setup_expires_at = NULL;
   UPDATE invitations SET ended = 'revoked', ended_at = now() WHERE ended IS NULL;
   UPDATE password_resets SET ended = 'cancelled', ended_at = now() WHERE ended IS NULL;
   DELETE FROM address_codes;
   DELETE FROM invitation_emails WHERE account_id IS NOT NULL;
   UPDATE accounts SET email_confirmed_at = NULL;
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

   Then no password opens the account. Start Snowblocks, make a link for its owner under **Settings → Snowblocks instance** and hand it over. Nobody can make a link for an instance administrator. Replace their password with `just recover-admin`, also before you start Snowblocks. It needs only the database.

   The first line also removes the codes that desktop apps were about to exchange (`client_grants`). Everyone signs in again. Leave out a line if the copy comes from an earlier build and does not have that table or column yet. Without the line about `invitations`, whoever still has an old link could join once more until it expires. Invite again whoever has not joined yet. A link made after the copy is unknown to it and does not work either.

   That line also stops emails. A copy can hold an invitation that was waiting to be sent when the copy was made and has left since. Once its invitation is revoked it is not sent, and the address is erased. If you start Snowblocks without it, it sends such an email again, with a link that works. The limit on emails in 24 hours also goes back to what the copy counted.
4. **Start Snowblocks and check who has access.** The copy also brings back what these were when it was made:
   - passwords, including one that was replaced since because someone else knew it
   - memberships that were ended and roles that were lowered since. Whoever joined after the copy was made is gone, with the account they created to join
   - ownership that was transferred since. The former Owner is the Owner again, with every right that goes with it, and the member who took over has their earlier role
   - workspaces that were deleted since, with their blocks, rails and members. Nobody is told that one is back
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

   The copy also forgot which transfers, departures and deletions were already done. Nobody repeats one by accident, because everyone has to sign in again first.

## Open the database while Snowblocks is stopped

`just server` and `just dev` keep the database in `.data/postgres` and stop PostgreSQL when Snowblocks stops. A copy of that folder is only good if you make it after that. To go back to one, move the current folder away, keep it, and put the copy in its place.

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

## What needs no reset

**The history of blocks and rails.** Each committed change to them has a random mark, and every client names the marks it relies on with each request. After a restore the instance finds that it does not have them, even when its positions have long passed those the client knows. It then sends a new list, and refuses any change made from what is gone. Nothing depends on anyone remembering a step here. See [016_histories.sql](../apps/server/migrations/016_histories.sql).

Workspaces, memberships, roles and accounts have no such marks. A page reads them again when it hears of the restore, and shows whatever the copy says. Nobody is told what changed, so step 4 is yours to do.

Never copy single rows of `changes` between databases, write marks yourself or change `workspaces.sync_position`. A mark promises that everything before it is there too.

## What people see

Everyone has to sign in again, because step 3 ended their sessions. A page that was open goes back to signing in, and what someone was still typing or saving there is gone with it. Tell people to finish and save before you stop Snowblocks.

Without step 3 a page would stay open. It is built to survive that, for example when a database was replaced without following these steps: a page that has seen something the copy lacks changes to what is there now, and says that the workspace was restored. What someone was still saving stays with them, marked as not saved, and they decide whether to save it again. That includes a change that was saved just before, if the page had not yet read it back from the instance. An operation that the copy holds is recognised when it is repeated, and is not done twice.

A browser or desktop app that was closed may still have a copy of the list from before. It shows nothing of it until the instance confirms its history, and drops it when that fails.

What was saved after the copy was made is gone. No page puts it back, because it may no longer fit what is there.
