//! The other groups of actions, side by side like the blocks: whatever someone does in a terminal in
//! the one business, their agent does inside the server in the other. Both get the same answer, and
//! the same people are refused.
use serde_json::{Value, json};
use snowblocks_actions::action::{self, Run};

use super::{Server, alike, joins};
use crate::database_tests::{Business, Database, Guest, connect};
use crate::platform::secret;

/// The same person in both businesses, and their sessions.
struct Both {
    typist: String,
    agent: String,
}

/// Two businesses with the same four people.
struct Sides {
    server: Server,
    db: Database,
    here: Business,
    there: Business,
}

impl Sides {
    async fn start() -> Self {
        let db = connect().await;
        Self {
            server: Server::start(&db).await,
            here: Business::start(&db).await,
            there: Business::start(&db).await,
            db,
        }
    }

    fn owner(&self) -> Both {
        both(&self.here.owner.token, &self.there.owner.token)
    }

    fn admin(&self) -> Both {
        both(&self.here.admin.token, &self.there.admin.token)
    }

    /// Someone in no workspace who administers the instance, and is a different person on each side.
    async fn administrator(&self) -> Both {
        let both = [Guest::arrive(&self.db).await, Guest::arrive(&self.db).await];
        for one in &both {
            sqlx::query!(
                "UPDATE accounts SET instance_admin = true WHERE id = $1",
                one.account
            )
            .execute(self.db.pool().unwrap())
            .await
            .unwrap();
        }
        self::both(&both[0].token, &both[1].token)
    }

    /// Someone new with this role, and what they are called on each side.
    async fn joins(&self, role: &str) -> (Both, [String; 2]) {
        let here = joins(&self.db, &self.here, role).await;
        let there = joins(&self.db, &self.there, role).await;
        let name = |token: &str| format!("{role}-{}", &token[..16]);
        let names = [name(&here.token), name(&there.token)];
        (both(&here.token, &there.token), names)
    }

    /// Do it on both sides. `line` and `given` have `<name>` where the name for each side stands. The
    /// answer is the one from inside. `refusal` is empty if it has to be done.
    async fn step(
        &self,
        who: &Both,
        line: &[&str],
        given: Value,
        names: &[String; 2],
        refusal: &str,
    ) -> Value {
        let typed: Vec<_> = line
            .iter()
            .map(|word| word.replace("<name>", &names[0]))
            .collect();
        let typed: Vec<_> = typed.iter().map(String::as_str).collect();
        let given = given.to_string().replace("<name>", &names[1]);
        let given: Value = serde_json::from_str(&given).unwrap();
        let typed = self.server.typed(&who.typist, &typed).await;
        let action = line[..2].join(" ");
        let run = action::find(&action).unwrap().run;
        assert!(!matches!(run, Run::InATerminal(_)), "{action}");
        let inside = self.server.inside(&who.agent, &action, &given).await;
        assert_eq!(anyone(&inside), anyone(&typed), "{line:?}");
        let expected = if refusal.is_empty() {
            Value::Null
        } else {
            refusal.into()
        };
        assert_eq!(inside["error"], expected, "{line:?}: {inside}");
        inside
    }

    /// Make someone an Admin, which only people do. An agent is refused, and then its person types
    /// it, so that both sides are the same again.
    async fn by_the_person(
        &self,
        who: &Both,
        line: &[&str],
        given: Value,
        names: &[String; 2],
        refusal: &str,
    ) {
        let asked = given.to_string().replace("<name>", &names[1]);
        let asked: Value = serde_json::from_str(&asked).unwrap();
        let action = line[..2].join(" ");
        let inside = self.server.inside(&who.agent, &action, &asked).await;
        assert_eq!(inside["error"], "only_the_person", "{line:?}: {inside}");
        for (token, name) in [&who.typist, &who.agent].into_iter().zip(names) {
            let typed: Vec<_> = line
                .iter()
                .map(|word| word.replace("<name>", name))
                .collect();
            let typed: Vec<_> = typed.iter().map(String::as_str).collect();
            let typed = self.server.typed(token, &typed).await;
            let error = typed["error"].as_str().unwrap_or_default();
            assert_eq!(error, refusal, "{line:?}: {typed}");
        }
    }
}

fn both(typist: &str, agent: &str) -> Both {
    Both {
        typist: typist.to_owned(),
        agent: agent.to_owned(),
    }
}

/// Without what differs between two businesses that did the same: IDs, the random ends of names and
/// secrets, and the time.
fn anyone(output: &Value) -> Value {
    fn replace(value: &mut Value) {
        match value {
            Value::String(text) => {
                let random = |part: &str| {
                    part.len() >= 8 && part.bytes().all(|byte| byte.is_ascii_hexdigit())
                };
                let parts: Vec<_> = text
                    .split_inclusive(|c: char| !c.is_ascii_alphanumeric())
                    .map(|part| {
                        let end = part.trim_end_matches(|c: char| !c.is_ascii_alphanumeric());
                        let rest = &part[end.len()..];
                        if random(end) {
                            format!("…{rest}")
                        } else {
                            part.to_owned()
                        }
                    })
                    .collect();
                *text = parts.concat();
            }
            Value::Array(all) => all.iter_mut().for_each(replace),
            Value::Object(all) => {
                for (name, value) in all {
                    if name.ends_with("_at") && value.is_string() {
                        *value = "then".into();
                    }
                    replace(value);
                }
            }
            _ => {}
        }
    }
    let mut output = alike(output);
    replace(&mut output);
    output
}

const NOBODY: [String; 2] = [String::new(), String::new()];

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn members_are_the_same_inside_as_over_http() {
    let sides = Sides::start().await;
    let (owner, admin) = (sides.owner(), sides.admin());
    let (viewer, name) = sides.joins("viewer").await;

    let list = &["member", "list"][..];
    for who in [&admin, &viewer] {
        let team = sides.step(who, list, json!({}), &NOBODY, "").await;
        assert_eq!(team["members"].as_array().unwrap().len(), 3);
    }

    let role = |to| {
        (
            ["member", "role", "<name>", to],
            json!({ "member": "<name>", "role": to }),
        )
    };
    let (line, given) = role("editor");
    sides
        .step(&viewer, &line, given.clone(), &name, "forbidden")
        .await;
    let changed = sides.step(&admin, &line, given, &name, "").await;
    assert_eq!(changed["was"]["role"], "viewer");
    // Only the Owner makes someone an Admin.
    let (line, given) = role("admin");
    sides
        .by_the_person(&admin, &line, given.clone(), &name, "forbidden")
        .await;
    sides.by_the_person(&owner, &line, given, &name, "").await;

    let given = json!({ "member": secret().unwrap() });
    let line = ["member", "remove", given["member"].as_str().unwrap()];
    sides
        .step(&owner, &line, given.clone(), &NOBODY, "unknown_name")
        .await;
    // An agent is asked by its own app, and has nothing to confirm here.
    let line = ["member", "remove", "<name>", "--confirm", "<name>"];
    let gone = json!({ "member": "<name>" });
    sides
        .step(&admin, &line, gone.clone(), &name, "forbidden")
        .await;
    sides.step(&owner, &line, gone, &name, "").await;
    let team = sides.step(&owner, list, json!({}), &NOBODY, "").await;
    assert_eq!(team["members"].as_array().unwrap().len(), 2);
    let blocks = ["block", "list"];
    sides
        .step(&viewer, &blocks, json!({}), &NOBODY, "no_workspace")
        .await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn workspaces_are_the_same_inside_as_over_http() {
    let sides = Sides::start().await;
    let (owner, admin) = (sides.owner(), sides.admin());
    let (viewer, name) = sides.joins("viewer").await;

    let list = ["workspace", "list"];
    let mine = sides.step(&viewer, &list, json!({}), &NOBODY, "").await;
    assert_eq!(mine["workspaces"][0]["role"], "viewer");
    // Nobody here administers the instance.
    let create = ["workspace", "create", "East"];
    let given = json!({ "name": "East" });
    sides
        .step(&owner, &create, given, &NOBODY, "forbidden")
        .await;

    let rename = ["workspace", "rename", "North"];
    let given = json!({ "name": "North" });
    sides
        .step(&viewer, &rename, given.clone(), &NOBODY, "forbidden")
        .await;
    let renamed = sides.step(&admin, &rename, given, &NOBODY, "").await;
    assert_eq!(renamed["workspace"]["name"], "North");

    let edit = ["workspace", "edit", "--time-zone", "Europe/Prague"];
    let given = json!({ "time_zone": "Europe/Prague" });
    sides
        .step(&viewer, &edit, given.clone(), &NOBODY, "forbidden")
        .await;
    let edited = sides.step(&admin, &edit, given, &NOBODY, "").await;
    assert_eq!(edited["was"]["time_zone"], "UTC");
    for (option, name, refusal) in [
        ("--time-zone", "time_zone", "invalid_time_zone"),
        ("--currency", "currency", "invalid_currency"),
    ] {
        let line = ["workspace", "edit", option, "Nowhere"];
        let given = json!({ name: "Nowhere" });
        sides.step(&owner, &line, given, &NOBODY, refusal).await;
    }
    let line = ["workspace", "edit", "--currency", "CZK"];
    sides
        .step(&owner, &line, json!({ "currency": "CZK" }), &NOBODY, "")
        .await;
    let mine = sides.step(&viewer, &list, json!({}), &NOBODY, "").await;
    let mine = &mine["workspaces"][0];
    assert_eq!(
        (&mine["time_zone"], &mine["currency"]),
        (&"Europe/Prague".into(), &"CZK".into())
    );

    let leave = ["workspace", "leave", "--confirm", "North"];
    let transfer = ["workspace", "transfer", "<name>", "--confirm", "North"];
    let delete = ["workspace", "delete", "--confirm", "North"];
    let to = json!({ "member": "<name>" });
    sides
        .step(&admin, &transfer, to.clone(), &name, "forbidden")
        .await;
    sides
        .step(&owner, &leave, json!({}), &NOBODY, "owner_must_transfer")
        .await;
    let given = sides.step(&owner, &transfer, to, &name, "").await;
    assert_eq!(given["workspace"]["role"], "admin");

    // From now on the two have changed places.
    let (before, owner) = (owner, viewer);
    sides
        .step(&before, &delete, json!({}), &NOBODY, "forbidden")
        .await;
    sides.step(&before, &leave, json!({}), &NOBODY, "").await;
    sides
        .step(&before, &delete, json!({}), &NOBODY, "no_workspace")
        .await;
    sides.step(&owner, &delete, json!({}), &NOBODY, "").await;
    let none = sides.step(&owner, &list, json!({}), &NOBODY, "").await;
    assert_eq!(none["workspaces"], json!([]));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_settings_of_the_crm_are_the_same_inside_as_over_http() {
    let sides = Sides::start().await;
    let (viewer, _) = sides.joins("viewer").await;
    let companies = async |wanted: &str| {
        let show = ["crm", "show"];
        let shown = sides.step(&viewer, &show, json!({}), &NOBODY, "").await;
        assert_eq!(shown["crm"]["create_companies"], wanted);
    };
    companies("on").await;
    let edit = ["crm", "edit", "--create-companies", "off"];
    let given = json!({ "create_companies": "off" });
    sides
        .step(&viewer, &edit, given.clone(), &NOBODY, "forbidden")
        .await;
    let admin = sides.admin();
    sides.step(&admin, &edit, given, &NOBODY, "").await;
    companies("off").await;

    let rate = async |who, currency: &str, rate: &str, refused: &str| {
        let line = ["crm", "edit", "--currency", currency, "--rate", rate];
        let given = json!({ "currency": currency, "rate": rate });
        sides.step(who, &line, given, &NOBODY, refused).await
    };
    rate(&viewer, "ISK", "0.007", "forbidden").await;
    let added = rate(&admin, "isk", "0,007", "").await;
    let expected = json!([{ "currency": "ISK", "rate": "0.007", "typed": true, "old": false }]);
    assert_eq!(added["crm"]["other_currencies"], expected);
    assert_eq!(added["changed"], "ISK");
    rate(&admin, "ISK", "cheap", "usage").await;
    rate(&admin, "EUR", "2", "invalid_currency").await;
    let lone = ["crm", "edit", "--currency", "ISK"];
    let given = json!({ "currency": "ISK" });
    sides.step(&admin, &lone, given, &NOBODY, "usage").await;
    // A deal in it on both sides, and one in a currency that nobody added.
    let add = async |value: &str, refused: &str| {
        let deal = json!([{ "new_company": "Berg", "value": value }]);
        let given = json!({ "kind": "deal", "records": deal });
        for token in [&admin.typist, &admin.agent] {
            let added = sides.server.inside(token, "record add", &given).await;
            assert_eq!(
                added["error"].as_str().unwrap_or_default(),
                refused,
                "{added}"
            );
        }
    };
    add("5000 KWD", "records_refused").await;
    add("5000 ISK", "").await;
    let list = async |more: &str| {
        let given = json!({ "kind": "deal", "where": [more] });
        sides
            .server
            .inside(&admin.agent, "record list", &given)
            .await
    };
    let found = list("value more_than 30").await;
    assert_eq!(found["sums"]["total"], "35", "{found}");
    let value = &found["records"][0]["value"];
    let says = [
        &value["total"],
        &value["currency"],
        &value["worth"],
        &value["worth_in"],
    ];
    assert_eq!(says, ["5000", "ISK", "35", "EUR"]);
    assert_eq!(list("value more_than 30 ISK").await["error"], "usage");
    rate(&admin, "ISK", "daily", "").await;
    assert_eq!(list("value filled").await["sums"]["without_rate"], 1);
    let used = rate(&admin, "ISK", "none", "currency_used").await;
    assert_eq!(used["deals"], 1);

    // The workspace itself.
    let whole = ["workspace", "edit", "--currency", "ISK"];
    let given = json!({ "currency": "ISK" });
    sides
        .step(&admin, &whole, given.clone(), &NOBODY, "no_rate")
        .await;
    rate(&admin, "ISK", "0.007", "").await;
    sides.step(&admin, &whole, given, &NOBODY, "").await;
    let shown = sides
        .step(&viewer, &["crm", "show"], json!({}), &NOBODY, "")
        .await;
    assert_eq!(shown["crm"]["currency"], "ISK");
    let old =
        json!([{ "currency": "EUR", "rate": "142.857142857143", "typed": true, "old": false }]);
    assert_eq!(shown["crm"]["other_currencies"], old);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn invitations_are_the_same_inside_as_over_http() {
    let sides = Sides::start().await;
    let (owner, admin) = (sides.owner(), sides.admin());
    let (editor, _) = sides.joins("editor").await;

    let create = |role| (["invite", "create", role], json!({ "role": role }));
    let (line, given) = create("viewer");
    sides
        .step(&editor, &line, given.clone(), &NOBODY, "forbidden")
        .await;
    let made = sides.step(&admin, &line, given, &NOBODY, "").await;
    assert_eq!(made["invitation"]["role"], "viewer");
    let first = made["link"].as_str().unwrap().to_owned();
    // Only the Owner invites an Admin.
    let (line, given) = create("admin");
    sides
        .by_the_person(&admin, &line, given.clone(), &NOBODY, "forbidden")
        .await;

    let list = ["invite", "list"];
    sides
        .step(&editor, &list, json!({}), &NOBODY, "forbidden")
        .await;
    sides.step(&admin, &list, json!({}), &NOBODY, "").await;
    let ids = [
        sides.server.typed(&admin.typist, &list).await,
        sides
            .server
            .inside(&admin.agent, "invite list", &json!({}))
            .await,
    ]
    .map(|known| {
        known["invitations"][0]["invitation_id"]
            .as_str()
            .unwrap()
            .to_owned()
    });
    let which = json!({ "invitation": "<name>" });

    let renew = ["invite", "renew", "<name>"];
    sides
        .step(&editor, &renew, which.clone(), &ids, "forbidden")
        .await;
    let renewed = sides.step(&admin, &renew, which.clone(), &ids, "").await;
    assert_ne!(renewed["link"], first);
    // Only the new one works, and only for someone who may join. A terminal reads the link from
    // standard input, so the suite of the command line has that half.
    let accept = async |token: &str, link: &str| {
        let given = json!({ "link": link });
        sides.server.inside(token, "invite accept", &given).await
    };
    let guest = Business::start(&sides.db).await.owner.token;
    assert_eq!(accept(&guest, &first).await["error"], "invitation_replaced");
    let message = format!("Join us: {}. Nora", renewed["link"].as_str().unwrap());
    let joined = accept(&guest, &message).await;
    assert_eq!(joined["joined"], true, "{joined}");
    assert_eq!(joined["workspace"]["role"], "viewer");
    let elsewhere = format!("https://trick.example/join#{}.{}", ids[0], "ab".repeat(16));
    let refused = accept(&guest, &elsewhere).await;
    assert_eq!(refused["error"], "other_instance");

    sides.by_the_person(&owner, &line, given, &NOBODY, "").await;
    let ids = [
        sides.server.typed(&owner.typist, &list).await,
        sides
            .server
            .inside(&owner.agent, "invite list", &json!({}))
            .await,
    ]
    .map(|known| {
        let mut all = known["invitations"].as_array().unwrap().iter();
        let one = all.find(|one| one["role"] == "admin").unwrap();
        one["invitation_id"].as_str().unwrap().to_owned()
    });
    let revoke = ["invite", "revoke", "<name>"];
    sides
        .step(&admin, &revoke, which.clone(), &ids, "forbidden")
        .await;
    sides.step(&owner, &revoke, which, &ids, "").await;
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn accounts_are_the_same_inside_as_over_http() {
    let sides = Sides::start().await;
    let (viewer, _) = sides.joins("viewer").await;
    let show = ["account", "show"];
    let own = sides.step(&viewer, &show, json!({}), &NOBODY, "").await;
    assert!(own["username"].as_str().unwrap().starts_with("viewer-"));

    let name = |to: &'static str| (["account", "name", to], json!({ "name": to }));
    let (line, given) = name("Nora Berg");
    let named = sides.step(&viewer, &line, given, &NOBODY, "").await;
    assert_eq!(named["name"], "Nora Berg");
    let (line, given) = name("\u{202e}Nora");
    sides
        .step(&viewer, &line, given, &NOBODY, "invalid_name")
        .await;
    let own = sides.step(&viewer, &show, json!({}), &NOBODY, "").await;
    assert_eq!(own["name"], "Nora Berg");

    let list = ["account", "sessions"];
    let mine = sides.step(&viewer, &list, json!({}), &NOBODY, "").await;
    assert_eq!(mine["username"], own["username"]);
    let sessions = mine["sessions"].as_array().unwrap();
    assert_eq!(sessions.len(), 1);
    let end = ["account", "end", "Firefox"];
    let given = json!({ "session": "Firefox" });
    sides
        .step(&viewer, &end, given, &NOBODY, "unknown_name")
        .await;
    // A terminal signs out in place of ending its own, so the suite of the command line has that.
    let given = json!({ "session": sessions[0]["id"] });
    let ended = sides
        .server
        .inside(&viewer.agent, "account end", &given)
        .await;
    assert_eq!(ended["ended"]["id"], sessions[0]["id"]);
    let gone = sides
        .server
        .inside(&viewer.agent, "account show", &json!({}))
        .await;
    assert_eq!(gone["error"], "unauthorized");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn administrators_see_the_same_inside_as_over_http() {
    let sides = Sides::start().await;
    let administrator = sides.administrator().await;
    let list = ["admin", "list"];
    sides
        .step(&sides.owner(), &list, json!({}), &NOBODY, "forbidden")
        .await;

    // Both see the whole instance, and each finds themselves in it. Other tests change accounts of
    // their own meanwhile.
    let everyone = [
        sides.server.typed(&administrator.typist, &list).await,
        sides
            .server
            .inside(&administrator.agent, "admin list", &json!({}))
            .await,
    ];
    let ours = [&sides.here.owner, &sides.there.admin].map(|one| one.account.to_string());
    let [typed, inside] = everyone.map(|mut answer| {
        let Value::Array(all) = answer["accounts"].take() else {
            panic!("{answer}");
        };
        let me: Vec<_> = all.iter().filter(|one| one["current"] == true).collect();
        assert_eq!(me.len(), 1);
        assert_eq!(me[0]["instance_admin"], true);
        let me = me[0]["account_id"].clone();
        let ours = |one: &Value| ours.iter().any(|id| one["account_id"] == id.as_str());
        (me, all.into_iter().filter(ours).collect::<Vec<_>>())
    });
    assert_ne!(typed.0, inside.0);
    assert_eq!(typed.1.len(), 2);
    assert_eq!(typed.1, inside.1);

    // Whoever administers the instance can create a workspace.
    let create = ["workspace", "create", "East"];
    let given = json!({ "name": "East" });
    let made = sides
        .step(&administrator, &create, given, &NOBODY, "")
        .await;
    assert_eq!(made["workspace"]["name"], "East");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn addresses_are_the_same_inside_as_over_http() {
    let sides = Sides::start().await;
    let (owner, administrator) = (sides.owner(), sides.administrator().await);
    let show = ["address", "show"];
    let known = sides.step(&owner, &show, json!({}), &NOBODY, "").await;
    assert_eq!(known["domain"], Value::Null);
    // Only an instance at an IP address has a domain, so there is none to remove. The suite of the
    // command line has one that is.
    let remove = ["address", "remove"];
    let none = sides
        .step(&administrator, &remove, json!({}), &NOBODY, "")
        .await;
    assert_eq!(none["was"], Value::Null);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_handover_command_and_tool_remove_first_and_can_resume_after_a_leave() {
    let sides = Sides::start().await;
    let admin = sides.admin();
    // A terminal can name the program that runs it. Only a terminal session may do so.
    sqlx::query!(
        "UPDATE sessions SET kind = 'terminal' WHERE account_id = $1",
        sides.here.admin.account
    )
    .execute(sides.db.pool().unwrap())
    .await
    .unwrap();
    for later in [false, true] {
        let (editor, name) = sides.joins("editor").await;
        for token in [&editor.typist, &editor.agent] {
            let added = sides
                .server
                .inside(
                    token,
                    "record add",
                    &json!({"kind":"contact","records":[{"first_name":"Ira"}]}),
                )
                .await;
            assert!(added["error"].is_null(), "{added}");
        }
        let count = sides
            .step(
                &admin,
                &["member", "list", "--records-of", "<name>"],
                json!({"records_of":"<name>"}),
                &name,
                "",
            )
            .await;
        assert_eq!(count["counts"]["contact"], 1);
        let given = json!({"member":"<name>","records_to":"me"});
        if later {
            let left = sides
                .server
                .inside(&admin.agent, "member remove", &json!({"member":name[1]}))
                .await;
            assert_eq!(left["left"]["contact"], 1);
            let left = sides
                .server
                .typed(
                    &admin.typist,
                    &["member", "remove", &name[0], "--confirm", &name[0]],
                )
                .await;
            assert_eq!(left["left"]["contact"], 1);
        }
        let mut line = vec!["member", "remove", "<name>", "--records-to", "me"];
        if !later {
            line.extend(["--confirm", "<name>"]);
        }
        let answer = sides.step(&admin, &line, given, &name, "").await;
        assert_eq!(answer["already_left"], later);
        assert_eq!(answer["moved"]["contact"], 1);
        assert_eq!(answer["left"]["contact"], 0);
        let team = sides
            .step(&admin, &["member", "list"], json!({}), &NOBODY, "")
            .await;
        assert_eq!(team["members"].as_array().unwrap().len(), 2);
    }
}
