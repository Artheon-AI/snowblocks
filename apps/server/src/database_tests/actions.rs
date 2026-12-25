//! The same actions on blocks, run inside the server and by the command line over HTTP.
//!
//! Two businesses start alike. Everything that someone does in the one through the command line, the
//! same person does in the other inside the server, so both have to end alike as well.
use std::collections::HashMap;
use std::sync::Arc;

use axum::Router;
use http::{HeaderMap, HeaderValue, header};
use serde_json::{Value, json};
use snowblocks_actions::{Outcome, Values, action, operations};
use snowblocks_cli::{App, Call, Caller, KeptIn, Problem, Program, Session, Store, Words};
use tokio::net::TcpListener;
use uuid::Uuid;

use super::{Business, Person, account, connect, context, sign_in};
use crate::actions::Inside;
use crate::config::ServerConfig;
use crate::origin::Origins;
use crate::platform::{Database, secret};
use crate::router::{openapi_document, router};
use crate::versions::Versions;

mod groups;

/// One server, as both ways reach it.
struct Server {
    router: Router,
    operations: Arc<[snowblocks_actions::Operation]>,
    address: String,
}

impl Server {
    async fn start(db: &Database) -> Self {
        // Until then an instance says of nobody who they are.
        sqlx::query!("UPDATE installation SET claimed = true")
            .execute(db.pool().unwrap())
            .await
            .unwrap();
        let config = ServerConfig::from_vars(|_| None).unwrap();
        let origins = Origins::new(None, None);
        let router = router(&config, origins, Versions::new(&config), db.clone());
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap().to_string();
        let served = router.clone();
        tokio::spawn(async move { axum::serve(listener, served).await });
        let document = serde_json::to_value(openapi_document()).unwrap();
        Self {
            router,
            operations: operations(&document).into(),
            address,
        }
    }

    /// Run it inside the server, for whoever has this session.
    async fn inside(&self, token: &str, name: &str, given: &Value) -> Value {
        let mut asked = HeaderMap::new();
        asked.insert(header::HOST, self.address.parse().unwrap());
        let token = HeaderValue::from_str(&format!("Bearer {token}")).unwrap();
        asked.insert(header::AUTHORIZATION, token);
        // As it is on the request of an agent, whose body is about something else.
        asked.insert(header::CONTENT_LENGTH, 7.into());
        let client = Inside::new(self.router.clone(), Arc::clone(&self.operations), &asked);
        let given: Values = given.as_object().unwrap().clone();
        let action = action::find(name).unwrap();
        plain(snowblocks_actions::run(&client, action, &given).await)
    }

    /// Type it in a terminal where the person with this session is signed in.
    async fn typed(&self, token: &str, line: &[&str]) -> Value {
        let program = Terminal(token.to_owned());
        let document = snowblocks_cli::document().unwrap();
        let operations = snowblocks_cli::operations(&document);
        let on = ["--on", &self.address];
        let typed = snowblocks_cli::command(&WORDS, &operations)
            .try_get_matches_from([&["snowblocks"][..], line, &on].concat())
            .unwrap();
        // Nobody can be asked for anything.
        let mut call = Call::default();
        call.json = true;
        let ran = snowblocks_cli::run(&program, operations, &typed, &mut call).await;
        plain(ran.unwrap_or_else(Outcome::from))
    }
}

/// What a person sees of it, without what only one of the two says: how to go on from there in its
/// own words, and where it was. The rest has to be the same.
fn plain(outcome: Outcome) -> Value {
    let mut output = outcome.output(None);
    for own in ["next", "where", "repeat", "command", "next_command"] {
        output.as_object_mut().unwrap().remove(own);
    }
    // An argument is an option there.
    if let Some(message) = output["message"].as_str() {
        output["message"] = message.replace(" --", " ").into();
    }
    output
}

/// The same with every ID replaced by its place in the order in which they appear.
fn alike(output: &Value) -> Value {
    fn replace(value: &mut Value, seen: &mut HashMap<String, usize>) {
        match value {
            Value::String(text) if Uuid::parse_str(text).is_ok() => {
                let next = seen.len();
                *text = format!("ID {}", seen.entry(text.clone()).or_insert(next));
            }
            Value::Array(all) => all.iter_mut().for_each(|one| replace(one, seen)),
            Value::Object(all) => all.values_mut().for_each(|one| replace(one, seen)),
            _ => {}
        }
    }
    let mut output = output.clone();
    replace(&mut output, &mut HashMap::new());
    output
}

/// The released program, as someone uses it who signed in with this session.
struct Terminal(String);

const WORDS: Words = Words {
    name: "snowblocks",
    nothing_answers: "",
    nobody_acts: "",
    session_ended: "",
    someone_else: "Ask someone who may.",
};

impl Program for Terminal {
    fn words(&self) -> &'static Words {
        &WORDS
    }

    fn caller<'a>(&'a self, _: &'a App<'_>) -> snowblocks_cli::Pending<'a, Option<Caller>> {
        Box::pin(async {
            Ok(Some(Caller {
                name: "someone".to_owned(),
                session: Session::Token(self.0.clone()),
                option: None,
                kept_in: KeptIn::Keychain,
            }))
        })
    }

    fn store(&self) -> Result<Store, Problem> {
        Err(Problem::new("no_store", "Nothing is kept.", ""))
    }

    fn keep(&self, _: &App<'_>, _: &str, _: &str) -> Result<(), Problem> {
        Ok(())
    }
}

/// Someone new in this business.
pub(super) async fn joins(db: &Database, business: &Business, role: &str) -> Person {
    let token = secret().unwrap();
    let account = account(db, &format!("{role}-{}", &token[..16])).await;
    sign_in(db, account, &token).await;
    let pool = db.pool().unwrap();
    sqlx::query!(
        "INSERT INTO memberships (workspace_id, account_id, role) VALUES ($1, $2, $3)",
        business.workspace,
        account,
        role,
    )
    .execute(pool)
    .await
    .unwrap();
    let membership = sqlx::query_scalar!(
        "SELECT id FROM memberships WHERE workspace_id = $1 AND account_id = $2",
        business.workspace,
        account,
    )
    .fetch_one(pool)
    .await
    .unwrap();
    Person {
        account,
        membership,
        context: context(db.id().unwrap(), account, business.workspace, membership),
        token,
    }
}

/// What a person types, what an agent gives for it, and what the instance has to say.
type Step = (&'static [&'static str], Value, &'static str);

/// Everything someone can do with blocks who may not change those of everyone.
fn steps() -> Vec<Step> {
    vec![
        (&["block", "list"], json!({}), ""),
        (&["block", "apps", "CRM"], json!({ "words": ["CRM"] }), ""),
        (
            &["block", "add", "Notion"],
            json!({ "app": "Notion" }),
            "forbidden",
        ),
        // Nobody is asked for more before they hear that they may not do it.
        (
            &["block", "add", "Salesforce"],
            json!({ "app": "Salesforce" }),
            "forbidden",
        ),
        (
            &["block", "add", "GoHighLevel"],
            json!({ "app": "GoHighLevel" }),
            "unknown_name",
        ),
        (
            &["block", "add", "Gmail", "--personal"],
            json!({ "app": "Gmail", "personal": true }),
            "",
        ),
        (
            &["block", "add", "Bad", "ftp://mail.example", "--personal"],
            json!({ "app": "Bad", "address": "ftp://mail.example", "personal": true }),
            "invalid_destination",
        ),
        (
            &[
                "block", "edit", "Gmail", "--name", "My mail", "--icon", "none",
            ],
            json!({ "block": "Gmail", "name": "My mail", "icon": "none" }),
            "",
        ),
        (
            &["block", "edit", "Docs", "--colour", "red"],
            json!({ "block": "Docs", "colour": "red" }),
            "forbidden",
        ),
        (
            &["block", "edit", "Docs"],
            json!({ "block": "Docs" }),
            "usage",
        ),
        (
            &["block", "remove", "Docs"],
            json!({ "block": "Docs" }),
            "forbidden",
        ),
        (
            &["block", "share", "My mail", "--confirm", "My mail"],
            json!({ "block": "My mail" }),
            "forbidden",
        ),
        (
            &["block", "arrange", "Docs", "My mail", "--folder", "Mine"],
            json!({ "things": ["Docs", "My mail"], "folder": "Mine" }),
            "",
        ),
        (
            &["block", "arrange", "Mine", "--first"],
            json!({ "things": ["Mine"], "first": true }),
            "",
        ),
        (
            &["block", "arrange", "My mail", "--off"],
            json!({ "things": ["My mail"], "off": true }),
            "wrong_place",
        ),
        (
            &["block", "arrange", "Docs", "--off"],
            json!({ "things": ["Docs"], "off": true }),
            "",
        ),
        (&["block", "list"], json!({}), ""),
        (
            &["block", "remove", "My mail"],
            json!({ "block": "My mail" }),
            "",
        ),
        (
            &["block", "arrange", "--reset"],
            json!({ "reset": true }),
            "",
        ),
        (&["block", "list"], json!({}), ""),
        (
            &["block", "list", "-w", "Elsewhere"],
            json!({ "workspace": "Elsewhere" }),
            "unknown_name",
        ),
    ]
}

/// The names of the blocks on someone's rail.
fn names(list: &Value) -> Vec<&str> {
    let blocks = list["blocks"].as_array().unwrap().iter();
    blocks
        .map(|block| block["name"].as_str().unwrap())
        .collect()
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_viewer_and_an_editor_can_do_the_same_inside_as_over_http() {
    let db = connect().await;
    let server = Server::start(&db).await;
    for role in ["viewer", "editor"] {
        let (here, there) = (Business::start(&db).await, Business::start(&db).await);
        for business in [&here, &there] {
            for name in ["CRM", "Docs"] {
                let given = json!({ "app": name, "address": "app.example" });
                let added = server.inside(&business.owner.token, "block add", &given);
                assert_eq!(added.await["block"]["name"], name);
            }
        }
        let (typist, agent) = (
            joins(&db, &here, role).await.token,
            joins(&db, &there, role).await.token,
        );
        let mut lists = Vec::new();
        for (line, given, refusal) in steps() {
            let typed = server.typed(&typist, line).await;
            let inside = server.inside(&agent, &line[..2].join(" "), &given).await;
            let mut typed = alike(&typed);
            if typed["message"] == "My mail is a personal block." {
                // A name that someone typed is no part of a sentence for an agent.
                typed["message"] = "One of these is a personal block.".into();
            }
            assert_eq!(alike(&inside), typed, "{role}: {line:?}");
            let expected = if refusal.is_empty() {
                Value::Null
            } else {
                refusal.into()
            };
            assert_eq!(inside["error"], expected, "{role}: {line:?} {inside}");
            if refusal == "forbidden" && line[1] == "remove" {
                assert_eq!(inside["status"], 403, "{inside}");
            }
            if line == ["block", "list"] {
                lists.push(inside);
            }
        }
        // What was refused changed nothing, and the rest did.
        let [before, meanwhile, after] = &lists[..] else {
            panic!("{lists:?}");
        };
        assert_eq!(names(before), ["CRM", "Docs"]);
        assert_eq!(names(meanwhile), ["My mail", "CRM"]);
        assert_eq!(meanwhile["blocks"][0]["folder"]["name"], "Mine");
        assert_eq!(meanwhile["off_rail"][0]["name"], "Docs");
        assert_eq!(names(after), ["CRM", "Docs"]);

        // A session that ended opens nothing, whichever way someone comes.
        let ended = secret().unwrap();
        let typed = server.typed(&ended, &["block", "list"]).await;
        let inside = server.inside(&ended, "block list", &json!({})).await;
        assert_eq!(alike(&inside), alike(&typed));
        assert_eq!(inside["error"], "unauthorized", "{inside}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_name_that_fits_twice_changes_nothing_and_lists_both() {
    let db = connect().await;
    let server = Server::start(&db).await;
    let business = Business::start(&db).await;
    let owner = &business.owner.token;
    let mut ids = Vec::new();
    for address in ["one.example", "two.example"] {
        let given = json!({ "app": "CRM", "address": address });
        let added = server.inside(owner, "block add", &given).await;
        ids.push(added["block"]["block_id"].clone());
    }
    let before = server.inside(owner, "block list", &json!({})).await;
    for (line, given) in [
        (
            &["block", "edit", "CRM", "--name", "Sales"][..],
            json!({ "block": "CRM", "name": "Sales" }),
        ),
        (&["block", "remove", "CRM"], json!({ "block": "CRM" })),
        (&["block", "share", "CRM"], json!({ "block": "CRM" })),
        (
            &["block", "arrange", "CRM", "--off"],
            json!({ "things": ["CRM"], "off": true }),
        ),
    ] {
        let inside = server.inside(owner, &line[..2].join(" "), &given).await;
        assert_eq!(inside, server.typed(owner, line).await, "{line:?}");
        assert_eq!(inside["outcome"], "not_run", "{inside}");
        assert_eq!(inside["error"], "ambiguous_name", "{inside}");
        let choices = inside["choices"].as_array().unwrap().iter();
        let choices: Vec<_> = choices.map(|choice| choice["id"].clone()).collect();
        assert_eq!(choices, ids, "{line:?}");
    }
    let after = server.inside(owner, "block list", &json!({})).await;
    assert_eq!(after, before);
    // The ID of one of them says which.
    let given = json!({ "block": ids[1] });
    let removed = server.inside(owner, "block remove", &given).await;
    assert_eq!(removed["removed"]["destination"], "https://two.example/");
}

/// What a browser sends from another page is refused by the guards of the API.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_page_from_elsewhere_reaches_nothing_inside_either() {
    let db = connect().await;
    let server = Server::start(&db).await;
    let business = Business::start(&db).await;
    let cookie = format!(
        "{}={}",
        crate::platform::session_name(db.id().unwrap()),
        business.admin.token
    );
    for (origin, refused) in [(None, false), (Some("https://elsewhere.example"), true)] {
        let mut asked = HeaderMap::new();
        asked.insert(header::HOST, server.address.parse().unwrap());
        asked.insert(header::COOKIE, cookie.parse().unwrap());
        if let Some(origin) = origin {
            asked.insert(header::ORIGIN, HeaderValue::from_static(origin));
        }
        let client = Inside::new(
            server.router.clone(),
            Arc::clone(&server.operations),
            &asked,
        );
        let list = action::find("block list").unwrap();
        let answer = plain(snowblocks_actions::run(&client, list, &Values::new()).await);
        assert_eq!(answer["error"].is_string(), refused, "{answer}");
    }
}
