//! What only a real PostgreSQL can show. `just test-database` starts a disposable one and
//! runs these. They are left out everywhere else, so `cargo test` needs no database.
//!
//! Each test makes a business of its own, so they can run side by side in one database.
mod accounts;
mod actions;
mod address;
mod administrators;
mod agents;
mod fields;
mod invitations;
mod jobs;
mod links;
mod lists;
mod names;
mod native_blocks;
mod newcomers;
mod overlap;
mod ownership;
mod people;
mod pictures;
mod race;
mod records;
mod runs;
mod settings;
mod startup;
mod timeline;
mod trash;
mod turn;
mod typed;
mod undo;
mod versions;

use std::time::Duration;

use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use snowblocks_local::is_local_authority;
use tokio::time::sleep;
use uuid::Uuid;

use crate::platform::{
    AccountContext, Change, Database, Failure, Operation, Recorded, Role, Taken, Turn,
    WorkspaceContext, digest, secret, session_name,
};

/// What a browser sends to this address for whoever is signed in with this session.
fn cookie(db: &Database, host: &str, session: &str) -> String {
    let is_plain = is_local_authority("http", host);
    format!("{}={session}", session_name(db.id().unwrap(), is_plain))
}

/// Connect like the server does. Each has connections of its own.
pub(crate) async fn connect() -> Database {
    let socket = std::env::var("SNOWBLOCKS_TEST_DATABASE")
        .expect("Run just test-database, which starts a disposable PostgreSQL");
    let db = Database::start(Some(socket.into()), |_| async {}, |_| async {});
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

impl Person {
    /// A request of theirs, as it arrives. `more` is what it says beside who asks for what.
    fn asks<T: DeserializeOwned>(&self, more: Value) -> T {
        let WorkspaceContext {
            actor,
            workspace_id,
            membership_id,
        } = &self.context;
        let mut body = json!({ "workspace": {
            "actor": { "instance_id": actor.instance_id, "account_id": actor.account_id },
            "workspace_id": workspace_id,
            "membership_id": membership_id,
        }});
        let Value::Object(more) = more else {
            panic!("{more} is no body");
        };
        body.as_object_mut().unwrap().extend(more);
        serde_json::from_value(body).unwrap()
    }
}

/// Someone who is signed in and belongs nowhere.
struct Guest {
    username: String,
    account: Uuid,
    token: String,
}

impl Guest {
    async fn arrive(db: &Database) -> Self {
        let token = secret().unwrap();
        let username = format!("guest-{}", &token[..16]);
        let account = account(db, &username).await;
        sign_in(db, account, &token).await;
        Self {
            username,
            account,
            token,
        }
    }
}

/// An account that no password opens.
async fn account(db: &Database, username: &str) -> Uuid {
    sqlx::query_scalar!(
        "INSERT INTO accounts (username, name, email, password_hash)
        VALUES ($1, $1, $1 || '@example.test', 'none') RETURNING id",
        username,
    )
    .fetch_one(db.pool().unwrap())
    .await
    .unwrap()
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
            let account = account(db, &format!("{role}-{}", &name[..16])).await;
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
        "INSERT INTO sessions (account_id, token_hash, expires_at, kind)
        VALUES ($1, $2, now() + interval '1 day', 'browser') ON CONFLICT DO NOTHING",
        account,
        digest(token),
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
}

/// What the history keeps of a request to add a block.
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
        outline: None,
        seen: &seen,
        version: 0,
    };
    match Turn::take_for(db, &who.context, &who.token, Role::manages, &operation).await? {
        Taken::Repeated(_, recorded) => Ok(recorded),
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

/// Who belongs to a workspace, by role.
async fn team(db: &Database, business: &Business) -> Vec<(Uuid, String)> {
    sqlx::query!(
        "SELECT account_id, role FROM memberships WHERE workspace_id = $1
        ORDER BY array_position(ARRAY['owner','admin','editor','viewer'], role), account_id",
        business.workspace,
    )
    .fetch_all(db.pool().unwrap())
    .await
    .unwrap()
    .into_iter()
    .map(|member| (member.account_id, member.role))
    .collect()
}

fn marked(one: &Value) -> Value {
    let chars: Vec<_> = one["text"].as_str().unwrap().chars().collect();
    let mut end = 0;
    let mut quotes = Vec::new();
    for mark in one["marks"].as_array().unwrap() {
        let start = usize::try_from(mark["from"].as_u64().unwrap()).unwrap();
        assert!(start >= end);
        end = usize::try_from(mark["to"].as_u64().unwrap()).unwrap();
        assert!(end > start);
        quotes.push(chars[start..end].iter().collect::<String>());
    }
    assert_ne!(quotes, Vec::<String>::new());
    json!(quotes)
}
