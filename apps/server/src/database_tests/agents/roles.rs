//! What an agent hears for each role of its person. The rules are those of the routes, and this
//! table says them once more, in the words of the tools.
use serde_json::{Value, json};

use super::administers;
use super::door::{Access, Door};
use super::work::{agent, call};
use crate::database_tests::actions::joins;
use crate::database_tests::{Business, Person};
use crate::origin::PublicOrigin;

const OK: &str = "";
const NO: &str = "forbidden";
/// What the Owner, an Admin, an Editor and a Viewer get.
type Expected = [&'static str; 4];

const EVERYONE: Expected = [OK, OK, OK, OK];
const EDITORS: Expected = [OK, OK, OK, NO];
const MANAGERS: Expected = [OK, OK, NO, NO];
/// All of these are members, and none of them administers the instance.
const NOBODY_HERE: Expected = [NO, NO, NO, NO];

/// One after the other, so that each finds what the ones before left. `member` and the
/// `invitations` belong to the workspace, and so does the `contact`, which
/// the change `added` made.
fn steps(
    member: &Person,
    invitations: &[Value],
    contact: &Value,
    added: &Value,
) -> Vec<(&'static str, Value, Expected)> {
    let member = member.membership.to_string();
    let own = |app: &str| json!({ "app": app, "address": "own.example", "personal": true });
    let mut all = vec![
        ("workspace_list", json!({}), EVERYONE),
        ("block_list", json!({}), EVERYONE),
        ("block_apps", json!({}), EVERYONE),
        (
            "block_add",
            json!({ "app": "Wiki", "address": "wiki.example" }),
            MANAGERS,
        ),
        (
            "block_edit",
            json!({ "block": "Docs", "colour": "red" }),
            MANAGERS,
        ),
        ("block_add", own("Diary"), EVERYONE),
        ("block_add", own("Notes"), EVERYONE),
        (
            "block_edit",
            json!({ "block": "Diary", "name": "Journal" }),
            EVERYONE,
        ),
        (
            "block_arrange",
            json!({ "things": ["Docs", "Notes"], "folder": "Mine" }),
            EVERYONE,
        ),
        ("block_share", json!({ "block": "Notes" }), MANAGERS),
        ("block_remove", json!({ "block": "Journal" }), EVERYONE),
        ("block_remove", json!({ "block": "Docs" }), MANAGERS),
        ("record_list", json!({ "kind": "contact" }), EVERYONE),
        ("record_show", json!({ "record": contact }), EVERYONE),
        ("record_history", json!({ "record": contact }), EVERYONE),
        ("record_fields", json!({ "kind": "company" }), EVERYONE),
    ];
    all.extend(field_steps());
    all.extend([
        (
            "record_add",
            json!({ "kind": "contact", "records": [{ "name": "Omar" }] }),
            EDITORS,
        ),
        (
            "record_edit",
            json!({ "records": [{ "id": contact, "version": 1, "set": { "name": "Nina" } }] }),
            EDITORS,
        ),
        (
            "record_change",
            json!({"kind":"contact","ids":[contact],"set":{"location":"Rome"},"count":1}),
            EDITORS,
        ),
        ("file_add", json!({"name":"Offer","about":contact}), EDITORS),
        ("file_get", json!({"file":"Terms.pdf"}), EVERYONE),
        ("record_remove", json!({ "records": [contact] }), EDITORS),
        ("record_restore", json!({ "records": [contact] }), EDITORS),
        ("record_undo", json!({ "id": added }), EDITORS),
        (
            "record_add",
            json!({"kind":"task","records":[{"title":"Call"}]}),
            EDITORS,
        ),
        ("task_finish", json!({"tasks":["Call"]}), EDITORS),
        ("task_reopen", json!({"tasks":["Call"]}), EDITORS),
        ("member_list", json!({}), EVERYONE),
        (
            "member_role",
            json!({ "member": member, "role": "viewer" }),
            MANAGERS,
        ),
        ("member_remove", json!({ "member": member }), MANAGERS),
        ("invite_list", json!({}), MANAGERS),
        ("invite_create", json!({ "role": "editor" }), MANAGERS),
        (
            "invite_renew",
            json!({ "invitation": invitations[0] }),
            MANAGERS,
        ),
        (
            "invite_revoke",
            json!({ "invitation": invitations[1] }),
            MANAGERS,
        ),
        ("workspace_rename", json!({ "name": "South" }), MANAGERS),
        ("workspace_edit", json!({ "currency": "CZK" }), MANAGERS),
        ("workspace_create", json!({ "name": "East" }), NOBODY_HERE),
        ("crm_show", json!({}), EVERYONE),
        ("crm_edit", json!({ "create_companies": "off" }), MANAGERS),
        ("account_show", json!({}), EVERYONE),
        ("account_name", json!({ "name": "Someone" }), EVERYONE),
        ("account_sessions", json!({}), EVERYONE),
        ("agent_list", json!({}), EVERYONE),
        ("address_show", json!({}), EVERYONE),
        ("address_remove", json!({}), NOBODY_HERE),
        ("admin_list", json!({}), NOBODY_HERE),
        ("version_show", json!({}), NOBODY_HERE),
        ("version_check", json!({}), NOBODY_HERE),
    ]);
    all
}

fn field_steps() -> [(&'static str, Value, Expected); 4] {
    [
        (
            "field_add",
            json!({"kind":"company","name":"Tier","type":"choice","options":"Gold, Silver","ask":true}),
            EDITORS,
        ),
        (
            "field_edit",
            json!({"kind":"company","field":"Tier","name":"Segment"}),
            EDITORS,
        ),
        (
            "field_remove",
            json!({"kind":"company","field":"Segment","count":0}),
            EDITORS,
        ),
        (
            "field_restore",
            json!({"kind":"company","field":"Segment"}),
            EDITORS,
        ),
    ]
}

/// Two open invitations of the Owner, by the IDs that a list shows.
async fn invited(door: &Door, owner: &Access) -> Vec<Value> {
    let mut invitations = Vec::new();
    for _ in 0..2 {
        let given = json!({ "role": "viewer" });
        let (made, failed) = call(door, owner, "invite_create", given).await;
        assert!(!failed, "{made}");
        invitations.push(made["invitation"]["invitation_id"].clone());
    }
    invitations
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn each_role_gets_its_refusals_with_a_next_step() {
    let dir = tempfile::tempdir().unwrap();
    let door = Door::configured(Some("https://203.0.113.24"), Some(dir.path().to_owned())).await;
    // Without a domain there would be nothing to refuse.
    let domain = PublicOrigin::of_domain("blocks.example.com");
    door.origins.set_domain(domain);
    for (at, role) in ["owner", "admin", "editor", "viewer"].iter().enumerate() {
        let business = Business::start(&door.db).await;
        let owner = agent(&door, &business.owner).await;
        let member = joins(&door.db, &business, "editor").await;
        let joined;
        let person = match *role {
            "owner" => &business.owner,
            "admin" => &business.admin,
            role => {
                joined = joins(&door.db, &business, role).await;
                &joined
            }
        };
        let access = agent(&door, person).await;
        let docs = json!({ "app": "Docs", "address": "docs.example" });
        call(&door, &owner, "block_add", docs).await;
        let nora = json!({ "kind": "contact", "records": [{ "name": "Nora" }] });
        let (nora, _) = call(&door, &owner, "record_add", nora).await;
        let terms =
            json!({"name":"Terms.pdf","about":nora["records"][0]["id"],"text":"%PDF-terms"});
        let (_, failed) = call(&door, &owner, "file_add", terms).await;
        assert!(!failed);
        let invitations = invited(&door, &owner).await;
        for count in [Value::Null, json!(2)] {
            let mut request = json!({"kind":"contact","where":["name contains Nora","owner is me"],"set":{"location":"Paris"}});
            if !count.is_null() {
                request["count"] = count;
            }
            let (answer, failed) = call(&door, &owner, "record_change", request).await;
            assert!(failed, "{answer}");
        }
        let (one,failed)=call(&door,&owner,"record_change",json!({"kind":"contact","where":["name contains Nora","owner is me"],"set":{"first_name":"Nora"},"count":1})).await;
        assert!(!failed, "{one}");
        let (job, failed) = call(&door, &access, "job_show", json!({"id":one["id"]})).await;
        assert!(!failed, "{job}");
        let (stopped, failed) = call(&door, &access, "job_stop", json!({"id":one["id"]})).await;
        assert_eq!(failed, at >= 2, "{role} {stopped}");
        let (title, failed) = call(&door,&owner,"record_change",json!({
            "kind":"contact","where":["name contains Nora"],"set":{"companies.job_title":"Buyer"},"count":1
        })).await;
        assert!(!failed, "{title}");
        assert_eq!(title["reasons"][0]["reason"], "nowhere");

        for (tool, given, expected) in steps(
            &member,
            &invitations,
            &nora["records"][0]["id"],
            &nora["change"],
        ) {
            let (answer, failed) = call(&door, &access, tool, given).await;
            assert_eq!(
                answer["error"].as_str().unwrap_or_default(),
                expected[at],
                "{role}: {tool} {answer}"
            );
            assert_eq!(failed, expected[at] == NO, "{role}: {tool} {answer}");
            if failed {
                refused(role, tool, &answer);
            }
        }
        // It ends their role, so it comes last. The Owner cannot leave.
        let (left, _) = call(&door, &access, "workspace_leave", json!({})).await;
        let expected = if *role == "owner" {
            "owner_must_transfer"
        } else {
            OK
        };
        let error = left["error"].as_str().unwrap_or_default();
        assert_eq!(error, expected, "{role}: {left}");
    }
}

/// Who administers the instance needs no role for what is about it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_administrator_of_the_instance_hears_which_version_runs() {
    let door = Door::open().await;
    let owner = Business::start(&door.db).await.owner;
    administers(&door.db, &owner).await;
    let access = agent(&door, &owner).await;
    let (shown, failed) = call(&door, &access, "version_show", json!({})).await;
    assert!(!failed, "{shown}");
    assert_eq!(shown["running"], env!("CARGO_PKG_VERSION"));
    // This one came from no release, and says so instead of who may.
    let (checked, _) = call(&door, &access, "version_check", json!({})).await;
    assert_eq!(checked["error"], "no_updater", "{checked}");
}

/// It says who may, who the person is here, and what is left to do.
fn refused(role: &str, tool: &str, answer: &Value) {
    let message = answer["message"].as_str().unwrap();
    assert!(message.contains(" can "), "{tool}: {message}");
    let next = answer["next"].as_str().unwrap();
    // What only an instance administrator may do has nothing to do with a role.
    let of_the_instance = ["workspace_create", "address_remove", "admin_list"].contains(&tool)
        || tool.starts_with("version_");
    let standing = match role {
        _ if of_the_instance => "",
        "admin" => "You are an Admin in this workspace. ",
        "editor" => "You are an Editor in this workspace. ",
        "viewer" => "You are a Viewer in this workspace. ",
        _ => panic!("The Owner is refused {tool}: {answer}"),
    };
    let ask = "Tell the person, who can ask someone who may.";
    assert_eq!(next, format!("{standing}{ask}"), "{role}: {tool}");
}

/// A text that an agent reads can mislead it, and its person could not take these two back alone.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_agent_says_where_its_person_hands_over_or_deletes_a_workspace() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let owner = agent(&door, &business.owner).await;
    let place = |action: &str| {
        format!(
            "the person does it in Settings in the app, or with snowblocks workspace {action} in a \
             terminal"
        )
    };
    // A program can still know them from before, or guess.
    let to = json!({ "member": business.admin.membership.to_string() });
    for (action, given) in [("transfer", to), ("delete", json!({}))] {
        let tool = format!("workspace_{action}");
        let (answer, failed) = call(&door, &owner, &tool, given).await;
        assert!(failed, "{answer}");
        assert_eq!(answer["error"], "only_the_person", "{answer}");
        let next = answer["next"].as_str().unwrap();
        assert!(next.contains(&place(action)), "{next}");
    }
    let (kept, _) = call(&door, &owner, "workspace_list", json!({})).await;
    assert_eq!(kept["workspaces"][0]["role"], "owner", "{kept}");
    let contact = json!({ "kind": "contact", "records": [{ "name": "Nora" }] });
    let (contact, _) = call(&door, &owner, "record_add", contact).await;
    let contact = json!([contact["records"][0]["id"]]);
    call(
        &door,
        &owner,
        "record_remove",
        json!({ "records": contact }),
    )
    .await;
    let given = json!({ "records": contact });
    let (answer, _) = call(&door, &owner, "record_erase", given).await;
    let next = answer["next"].as_str().unwrap();
    let trash = "in the Trash in the app, or with snowblocks record erase in a terminal";
    assert!(next.contains(trash), "{next}");
    // Whatever else leads there says the same, and names no tool that is not there.
    let own = json!({ "member": business.owner.membership.to_string(), "role": "viewer" });
    for (tool, given) in [("workspace_leave", json!({})), ("member_role", own)] {
        let (answer, failed) = call(&door, &owner, tool, given).await;
        assert!(failed, "{answer}");
        let next = answer["next"].as_str().unwrap();
        assert!(next.contains(&place("transfer")), "{tool}: {next}");
        assert!(!next.contains("workspace_"), "{tool}: {next}");
    }
}

/// An Admin can let in others, so each way to make one stays with the person.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn no_agent_makes_someone_an_admin() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let member = joins(&door.db, &business, "editor").await;
    let owner = agent(&door, &business.owner).await;
    let invitations = invited(&door, &owner).await;
    // As if the person had made it.
    sqlx::query!(
        "UPDATE invitations SET role = 'admin' WHERE workspace_id = $1",
        business.workspace
    )
    .execute(door.db.pool().unwrap())
    .await
    .unwrap();
    let before = call(&door, &owner, "invite_list", json!({})).await.0;
    let member = member.membership.to_string();
    for (tool, given) in [
        ("invite_create", json!({ "role": "admin" })),
        ("invite_renew", json!({ "invitation": invitations[0] })),
        ("member_role", json!({ "member": member, "role": "admin" })),
    ] {
        let (answer, failed) = call(&door, &owner, tool, given).await;
        assert!(failed, "{tool}: {answer}");
        assert_eq!(answer["error"], "only_the_person", "{tool}: {answer}");
        let command = format!("snowblocks {} in a terminal", tool.replacen('_', " ", 1));
        let next = answer["next"].as_str().unwrap();
        assert!(next.contains(&command), "{tool}: {next}");
        assert!(answer["link"].is_null(), "{tool}: {answer}");
    }
    let after = call(&door, &owner, "invite_list", json!({})).await.0;
    assert_eq!(after["invitations"], before["invitations"]);
    let team = call(&door, &owner, "member_list", json!({})).await.0;
    let team = team["members"].as_array().unwrap();
    let theirs = team.iter().find(|one| one["membership_id"] == member);
    assert_eq!(theirs.unwrap()["role"], "editor");
}
