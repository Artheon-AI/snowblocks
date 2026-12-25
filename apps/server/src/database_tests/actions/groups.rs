//! The other groups of actions, side by side like the blocks: whatever someone does in a terminal in
//! the one business, their agent does inside the server in the other. Both get the same answer, and
//! the same people are refused.
use serde_json::{Value, json};
use snowblocks_actions::action;

use super::{Server, alike, joins};
use crate::database_tests::{Business, Database, connect};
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
        assert_eq!(action::find(&action).unwrap().without_tool(), None);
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
    sides
        .step(&viewer, list, json!({}), &NOBODY, "forbidden")
        .await;
    let team = sides.step(&admin, list, json!({}), &NOBODY, "").await;
    assert_eq!(team["members"].as_array().unwrap().len(), 3);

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
        .step(&admin, &line, given.clone(), &name, "forbidden")
        .await;
    sides.step(&owner, &line, given, &name, "").await;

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
