//! What an agent hears for each role of its person. The rules are those of the routes, and this
//! table says them once more, in the words of the tools.
use serde_json::{Value, json};

use super::work::{agent, call};
use super::{Access, Door, administers};
use crate::database_tests::actions::joins;
use crate::database_tests::{Business, Person};
use crate::origin::PublicOrigin;

const OK: &str = "";
const NO: &str = "forbidden";
/// What the Owner, an Admin, an Editor and a Viewer get.
type Expected = [&'static str; 4];

const EVERYONE: Expected = [OK, OK, OK, OK];
const MANAGERS: Expected = [OK, OK, NO, NO];
const OWNER: Expected = [OK, NO, NO, NO];
/// All of these are members, and none of them administers the instance.
const NOBODY_HERE: Expected = [NO, NO, NO, NO];

/// One after the other, so that each finds what the ones before left. `member` and the
/// `invitations` belong to the workspace.
fn steps(member: &Person, invitations: &[Value]) -> Vec<(&'static str, Value, Expected)> {
    let member = member.membership.to_string();
    let own = |app: &str| json!({ "app": app, "address": "own.example", "personal": true });
    vec![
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
        ("member_list", json!({}), MANAGERS),
        (
            "member_role",
            json!({ "member": member, "role": "viewer" }),
            MANAGERS,
        ),
        (
            "member_role",
            json!({ "member": member, "role": "admin" }),
            OWNER,
        ),
        ("member_remove", json!({ "member": member }), MANAGERS),
        ("invite_list", json!({}), MANAGERS),
        ("invite_create", json!({ "role": "editor" }), MANAGERS),
        ("invite_create", json!({ "role": "admin" }), OWNER),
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
        ("workspace_create", json!({ "name": "East" }), NOBODY_HERE),
        ("account_show", json!({}), EVERYONE),
        ("account_name", json!({ "name": "Someone" }), EVERYONE),
        ("account_sessions", json!({}), EVERYONE),
        ("agent_list", json!({}), EVERYONE),
        ("address_show", json!({}), EVERYONE),
        ("address_remove", json!({}), NOBODY_HERE),
        ("admin_list", json!({}), NOBODY_HERE),
        ("version_show", json!({}), NOBODY_HERE),
        ("version_check", json!({}), NOBODY_HERE),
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
    let door = Door::at(Some("https://203.0.113.24")).await;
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
        let invitations = invited(&door, &owner).await;

        for (tool, given, expected) in steps(&member, &invitations) {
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
        for tool in ["workspace_transfer", "workspace_delete", "workspace_leave"] {
            let given = match tool {
                "workspace_transfer" => json!({ "member": business.owner.membership.to_string() }),
                _ => json!({}),
            };
            // The Owner cannot leave, and what they can do ends their role. So those come apart.
            let expected = match (tool, *role) {
                ("workspace_leave", "owner") => "owner_must_transfer",
                ("workspace_leave", _) => OK,
                (_, "owner") => continue,
                _ => NO,
            };
            let (answer, _) = call(&door, &access, tool, given).await;
            let error = answer["error"].as_str().unwrap_or_default();
            assert_eq!(error, expected, "{role}: {tool} {answer}");
            if error == NO {
                refused(role, tool, &answer);
            }
        }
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

/// Handing over and deleting end what the Owner can do, so these come last.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_owner_hands_a_workspace_over_and_the_new_one_deletes_it() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let before = agent(&door, &business.owner).await;
    let after = agent(&door, &business.admin).await;

    let to = json!({ "member": business.admin.membership.to_string() });
    let (handed, failed) = call(&door, &before, "workspace_transfer", to).await;
    assert!(!failed, "{handed}");
    assert_eq!(handed["workspace"]["role"], "admin");
    let (kept, _) = call(&door, &before, "workspace_delete", json!({})).await;
    assert_eq!(kept["error"], NO);
    let (gone, failed) = call(&door, &after, "workspace_delete", json!({})).await;
    assert!(!failed, "{gone}");
    assert_eq!(gone["deleted"]["name"], "Synthetic");
    let (none, _) = call(&door, &after, "workspace_list", json!({})).await;
    assert_eq!(none["workspaces"], json!([]));
    let (lost, failed) = call(&door, &after, "block_list", json!({})).await;
    assert!(failed, "{lost}");
    assert_eq!(lost["error"], "no_workspace");
}
