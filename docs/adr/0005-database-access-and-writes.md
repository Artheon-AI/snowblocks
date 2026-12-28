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
- **A write holds its workspace for two seconds at most.** Then PostgreSQL ends it, nothing of it is saved, and the next one goes on. Only deleting a workspace, erasing records and counting for the statistics of PostgreSQL have 30 seconds, because they take longer the more records there are. The time counts from when it has the workspace, so whoever waits is not ended with it. PostgreSQL 16 can only limit each statement and each pause in between. The log names each request whose write took longer than half a second.

### Migrations

SQLx applies the files in `apps/server/migrations` at startup, on a connection of its own that may take ten minutes, while an ordinary statement has four seconds. Each file is saved together with the row that says so.

We look at the database before SQLx does. SQLx makes its table first and compares then, so it would write into a database that belongs to something else. A database that does not fit stays as it is, and the log says what to do. The files were written anew before the first release, with no way over from the ones before.

### Connections

We use the pool and the listener of SQLx. The pool has an open report that it can lose a place when someone goes away at the wrong moment ([launchbadge/sqlx#4349](https://github.com/launchbadge/sqlx/issues/4349)). We tried that with our settings and a Unix socket: 36,000 requests, a third of them given up halfway, while PostgreSQL ended about 3,200 connections. All eight places were left. A shorter run of this stays in the database tests.

One way remains. SQLx asks a connection whether it still works before it takes it back, and waits for the answer without a limit. A process of PostgreSQL that stands still keeps its place until it goes on, and then gives it back. On one machine that takes someone who stops the process. Across a network a connection can end without anyone hearing of it, and its place would be gone for long. So before Snowblocks supports a database on another machine, this answer needs a limit.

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
| A migration changes blocks and layouts together with their history, empties no table and says which rows it changes | The script that checks the history |
| The second read is there | A race test against PostgreSQL that fails without it |

## Consequences

- **The strongest argument against this:** the lock on the workspace is now held while our server talks to the database, about five times for each write. One slow query in one block delays every shared change of that business, for two seconds at most. A slow query in a database function did that too, but a function could not pause between its statements. And the guarantees now depend on code in our server, so someone who writes to the database directly goes around them.
- We measured about 5,000 new blocks a second in one workspace on one machine, and about 100 when each trip to the database took two milliseconds. The functions managed about 7,900 and 1,970. That is plenty for people who click, and too little for a machine that writes single records over a network.
- In the finished server, over HTTP and with the same person adding, a block takes 0.21 ms in the middle and 0.50 ms for the slowest one in a hundred. With the functions it was 0.18 and 0.30 ms. Seven at once in one workspace add about 5,700 blocks a second, and 7,900 with the functions. Each then takes 1.2 ms in the middle, up from 0.4 ms, because they wait for each other. The slowest one in a hundred went down from 6.7 to 1.7 ms. Nobody notices any of this.
- So records in large numbers, such as contacts, leads or messages, take no turn. [They are saved in a way of their own](0018-how-records-are-saved.md), which counts its revisions apart from these positions and takes the number last. It still locks the session and the membership, and carries an operation ID. They belong to the same [sync engine](0003-synchronize-working-data.md) and follow its rules for edits, access and conflicts. The engine learns to hold them [with the CRM](0019-lists-of-any-size.md).
- PostgreSQL also commits transactions that announce something one after another, across all workspaces. That is one more reason not to announce every imported record.

We would change this if people in one workspace noticeably waited for each other, if a database across a network became a setup we support, or if machines had to write records that take positions. The first step would be fewer trips, by joining statements or moving one hot write back into a function. The next would be a position that readers may only trust up to a point, as Matrix servers do it.
