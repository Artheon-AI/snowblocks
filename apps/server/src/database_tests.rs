//! What only a real PostgreSQL can show. `just test-database` starts a disposable one and
//! runs these. They are left out everywhere else, so `just verify` needs no database.
//!
//! Each test makes a business of its own, so they can run side by side in one database.
mod race;
mod turn;

use std::time::Duration;

use serde_json::{Value, json};
use tokio::time::sleep;
use uuid::Uuid;

use crate::platform::{
    AccountContext, Change, Database, Failure, Operation, Recorded, Role, Taken, Turn,
    WorkspaceContext, digest, secret,
};

/// Connect like the server does. Each has connections of its own.
async fn connect() -> Database {
    let socket = std::env::var("SNOWBLOCKS_TEST_DATABASE")
        .expect("Run just test-database, which starts a disposable PostgreSQL");
    let db = Database::start(Some(socket.into()), |_| async {});
    while db.starting() {
        sleep(Duration::from_millis(5)).await;
    }
    db
}

/// Someone who is signed in and belongs to a business.
struct Person {
    account: Uuid,
    membership: Uuid,
    token: String,
    context: WorkspaceContext,
}

/// A new business with an Owner and an Admin.
struct Business {
    workspace: Uuid,
    owner: Person,
    admin: Person,
}

impl Business {
    async fn start(db: &Database) -> Self {
        let pool = db.pool().unwrap();
        let name = secret().unwrap();
        let mut accounts = Vec::new();
        for role in ["owner", "admin"] {
            let account = sqlx::query_scalar!(
                "INSERT INTO accounts (username, email, password_hash)
                VALUES ($1, $1 || '@example.test', 'none') RETURNING id",
                format!("{role}-{}", &name[..16]),
            )
            .fetch_one(pool)
            .await
            .unwrap();
            sign_in(db, account, &format!("{role} {name}")).await;
            accounts.push(account);
        }
        // Together, because PostgreSQL refuses a workspace without an Owner.
        let made = sqlx::query!(
            "WITH made AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
                VALUES ('Synthetic', $1, $3, false) RETURNING id)
            INSERT INTO memberships (workspace_id, account_id, role)
            SELECT made.id, person.account, person.role
            FROM made, (VALUES ($1::uuid, 'owner'), ($2::uuid, 'admin')) person (account, role)
            RETURNING workspace_id, id, role",
            accounts[0],
            accounts[1],
            name,
        )
        .fetch_all(pool)
        .await
        .unwrap();
        let workspace = made[0].workspace_id;
        let person = |role: &str, account: Uuid| {
            let membership = made.iter().find(|m| m.role == role).unwrap().id;
            Person {
                account,
                membership,
                token: format!("{role} {name}"),
                context: context(db.id().unwrap(), account, workspace, membership),
            }
        };
        Self {
            workspace,
            owner: person("owner", accounts[0]),
            admin: person("admin", accounts[1]),
        }
    }
}

fn context(
    installation: &str,
    account: Uuid,
    workspace: Uuid,
    membership: Uuid,
) -> WorkspaceContext {
    WorkspaceContext {
        actor: AccountContext {
            instance_id: installation.to_owned(),
            account_id: account.to_string(),
        },
        workspace_id: workspace.to_string(),
        membership_id: membership.to_string(),
    }
}

/// Give this account a session with this token, unless it still has it.
async fn sign_in(db: &Database, account: Uuid, token: &str) {
    sqlx::query!(
        "INSERT INTO sessions (account_id, token_hash, expires_at)
        VALUES ($1, $2, now() + interval '1 day') ON CONFLICT DO NOTHING",
        account,
        digest(token),
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
}

/// What the request to add a block looks like, here and for `change_block`.
fn adding(name: &str) -> Value {
    json!({ "add": {
        "name": name,
        "destination": "https://app.example/",
        "paint": "red",
        "glyph": null,
    }})
}

async fn insert_block(turn: &mut Turn, name: &str) -> Result<Value, sqlx::Error> {
    let (workspace, next) = (turn.workspace, turn.next);
    sqlx::query_scalar!(
        r#"INSERT INTO blocks AS b (workspace_id, added_at, version, name, destination, paint)
        VALUES ($1, $2, $2, $3, 'https://app.example/', 'red') RETURNING block_record(b) AS "b!""#,
        workspace,
        next,
        name,
    )
    .fetch_one(turn.db())
    .await
}

/// Add a block through a turn, as a feature does.
async fn add(db: &Database, who: &Person, id: &str) -> Result<Recorded, Failure> {
    let (request, seen) = (adding(id), json!([]));
    let operation = Operation {
        id,
        request: &request,
        seen: &seen,
        version: 0,
    };
    match Turn::take_for(db, &who.context, &who.token, Role::manages, &operation).await? {
        Taken::Repeated(recorded) => Ok(recorded),
        Taken::New(mut turn) => {
            let block = insert_block(&mut turn, id).await?;
            turn.record(&operation, Change::Block(&block)).await
        }
    }
}

/// The names of the blocks in a workspace, in their order.
async fn blocks(db: &Database, business: &Business) -> Vec<String> {
    sqlx::query_scalar!(
        "SELECT name FROM blocks WHERE workspace_id = $1 ORDER BY added_at",
        business.workspace,
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap()
}
