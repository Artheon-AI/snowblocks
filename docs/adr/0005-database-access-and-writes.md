# 5. Database access and writes

Date: 2026-12-23. Status: accepted.

## Context

Everything that changes a workspace or an account ran in about twenty database functions. They were safe, but the compiler never saw them, and each new block would have added more. SQLx checks a query against the real schema when the server is compiled.

The functions gave us three things that are easy to lose in Rust. People see changes in the order they were saved. Nothing is saved once access has ended. A repeated request is saved once. We read how Linear, Replicache, Zero, Electric, Zed, Matrix servers and several event stores handle this, and tried our design against PostgreSQL with many writers, cut connections and access taken away at the same moment.

## Decision

**Every write is a Rust transaction with queries that SQLx checks.** PostgreSQL keeps what it guards best: constraints such as exactly one Owner and unique operation IDs, the triggers that announce a change, and small read functions that many queries share.

| Alternative | Why not |
| --- | --- |
| Keep the database functions | Faster, and nothing can freeze halfway. But no compiler checks them, they are hard to test in parts, and every block would add more |
| `SERIALIZABLE` with retries | It does not make positions follow the order of commits. Zed left it because queries were very slow |
| A database sequence for positions | Numbers become visible out of order. Marten, an event store, has fixed skipped events since 2021 and still does |
| Order from PostgreSQL's replication log | Writers never wait for each other. But every founder who hosts Snowblocks would run a replication slot, and a lost slot is its own failure |
| An ORM or a query builder | It hides the locks and the statements that this decision is about |

### One shared turn

A workspace counts its shared changes. Whoever changes something takes a turn, and the count goes up by one.

1. The first statement locks the workspace and waits for whoever has it.
2. The second reads the session, the membership, its role and an earlier copy of the operation. It sees what was committed during the wait, and it locks the session and the membership, so that signing out or losing a role waits until this write is done. An ended session is reported before missing access.
3. The block makes its change.
4. The last statement writes the change to the history at its position, and the turn commits both.

The number is given out under the lock and the lock ends with the commit. So positions have no holes, and a client that counts one knows that it missed something. Without the second read, changes were saved after access had ended. The same happened without the lock on the session.

A block receives the turn and never a connection of its own. Changes to an account work in the same way with the account's row. Locks are always taken in one order: workspace, account, session, membership, then everything else.

### What the turn takes care of

- **It runs at `READ COMMITTED`.** Only at this level does the second statement see what changed during the wait. An operator can set another default, so every connection of the server asks for this one.
- **It proves that the transaction still works before it commits.** After a failed statement PostgreSQL answers a commit with a rollback, and SQLx reports success. So one more statement has to succeed first.
- **A database error is never a refusal.** The client is told that the outcome is unknown and sends the same operation again. The server itself repeats nothing. A refusal is an answer that our own code decided on.
- **A refusal that has to save something commits first.** A wrong proof from a desktop app still uses up its code.
- **One workspace cannot hold up the others.** At most two writers of a workspace have a database connection, one that works and one that is next. The others wait inside the server. Without this, one frozen write took all eight connections, and other workspaces waited until PostgreSQL ended it after two seconds.

### Data that changes outside a turn

A migration or a repair by hand that changes blocks or layouts must take positions and write to the history like a turn. Otherwise no open page and no saved copy ever learns of it. Nothing else may write to the history.

### Reads

What belongs together is read in one statement, so it comes from one moment. That holds only if no function in it is `VOLATILE`, because such a function looks at the database again. Functions that stay are `STABLE` or `IMMUTABLE`.

### What a check enforces

| Rule | Check |
| --- | --- |
| Queries fit the schema | The compiler, with saved query data. CI writes that data again from an empty database and expects no difference |
| No unchecked query, and nobody begins or commits outside the turn | Clippy |
| A column from an outer join says whether it can be empty, because SQLx is often wrong about it | A script that reads the saved query data |
| Only the turn writes to the history | The same script |
| No `VOLATILE` function except triggers | A query in the database tests |
| The second read is there | A race test against PostgreSQL that fails without it |

## Consequences

- **The strongest argument against this:** the lock on the workspace is now held while our server talks to the database, about five times for each write. One slow query in one block delays every shared change of that business. A database function could not pause there. And the guarantees now depend on code in our server, so someone who writes to the database directly goes around them.
- We measured about 5,000 new blocks a second in one workspace on one computer, and about 100 when each trip to the database took two milliseconds. The functions managed about 7,900 and 1,970. That is plenty for people who click, and too little for a machine that writes single records over a network.
- So only what people arrange and share live takes positions. Records in large numbers, such as leads or messages, will not lock the workspace. They still lock the session and the membership, and they carry an operation ID. We build that with the first block that needs it.
- PostgreSQL also commits transactions that announce something one after another, across all workspaces. That is one more reason not to announce every imported record.

We would change this if people in one workspace noticeably waited for each other, if a database across a network became a setup we support, or if machines had to write records that take positions. The first step would be fewer trips, by joining statements or moving one hot write back into a function. The next would be a position that readers may only trust up to a point, as Matrix servers do it.
