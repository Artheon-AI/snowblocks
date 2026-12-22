# Go back to a copy of the database

Snowblocks has no backup or restore command yet. This is what whoever replaces the database with an earlier copy has to do, and what a future command must do for them. The copy can be the data directory of a stopped PostgreSQL server or a dump loaded into an empty database.

1. **Stop Snowblocks** before you replace anything, and never run it on the old database and the copy at the same time. Both would claim to be the same instance.
2. **Replace the whole database**, every table together. Blocks, layouts, positions and the changes behind them are only right with each other.
3. **End every session** in the copy before you start Snowblocks. A copy brings back sessions that were signed out or revoked after it was made:

   ```sql
   DELETE FROM sessions;
   ```

   This also removes the codes that desktop apps were about to exchange (`client_grants`). Everyone signs in again.
4. **Start Snowblocks and check who has access.** The copy also brings back what these were when it was made:
   - passwords, including one that was replaced since because someone else knew it
   - memberships that were ended and roles that were lowered since
   - the first setup, if the copy is older than the claim. Then anyone with a valid setup code can claim the instance, so keep it private until you have.

## What needs no reset

**The history.** Each committed change has a random mark, and every client names the marks it relies on with each request. After a restore the instance finds that it does not have them, even when its positions have long passed those the client knows. It then sends a new list, and refuses any change made from what is gone. Nothing depends on anyone remembering a step here. See [016_histories.sql](../apps/server/migrations/016_histories.sql).

Never copy single rows of `changes` between databases, write marks yourself or change `workspaces.sync_position`. A mark promises that everything before it is there too.

## What people see

An open page that has seen something the copy lacks changes to what is there now, and says that the workspace was restored. What someone was still saving stays with them, marked as not saved, and they decide whether to save it again. An operation that the copy holds is recognised when it is repeated, and is not done twice.

A browser or desktop app that was closed may still have a copy of the list from before. It shows nothing of it until the instance confirms its history, and drops it when that fails.

What was saved after the copy was made is gone. No page puts it back, because it may no longer fit what is there.
