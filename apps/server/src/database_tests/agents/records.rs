//! A person in a terminal and an agent of somebody else, both at work on the same records.
use serde_json::{Value, json};

use super::door::Door;
use super::work::{agent, call};
use crate::database_tests::actions::{Server, joins};
use crate::database_tests::{Business, Person};
use crate::platform::Database;

/// Whoever types signed in from there.
pub(super) async fn in_a_terminal(db: &Database, who: &Person) {
    sqlx::query!(
        "UPDATE sessions SET kind = 'terminal' WHERE account_id = $1 AND kind = 'browser'",
        who.account
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_person_and_an_agent_change_one_contact() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let Business { owner, admin, .. } = &business;
    let theirs = agent(&door, admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, owner).await;
    let typed = async |line: &[&str]| server.typed(&owner.token, line).await;

    let nora = ["name=Nora Lind", "emails=Nora@Lind.example"];
    let added = typed(&[&["record", "add", "contact"], &nora[..]].concat()).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let (read, _) = call(&door, &theirs, "record_show", json!({ "record": id })).await;
    assert_eq!(read["record"]["name"], "Nora Lind");
    assert_eq!(read["record"]["emails"], json!(["Nora@Lind.example"]));

    // Both decide from the first version, about different fields.
    let renamed = ["record", "edit", id, "--version", "1", "name=Nora Berg"];
    let renamed = typed(&renamed).await;
    assert_eq!(renamed["records"][0]["version"], 2, "{renamed}");
    let change = |one: Value| {
        let mut one = one;
        one["id"] = id.into();
        json!({ "records": [one] })
    };
    let emails = change(json!({
        "version": 1, "add": { "emails": ["nora@berg.example"] },
        "remove": { "emails": ["nora@lind.example"] },
    }));
    let (changed, failed) = call(&door, &theirs, "record_edit", emails).await;
    assert!(!failed, "{changed}");
    assert_eq!(changed["records"][0]["version"], 3);
    assert_eq!(changed["records"][0]["name"], "Nora Berg", "as it is now");
    let replaced = changed["records"][0]["replaced"].as_array().unwrap();
    assert_eq!(replaced.len(), 3, "{changed}");

    // The same field, still from the first version, and one with it that would fit.
    let both = change(json!({
        "version": 1, "set": { "name": "Nora Holm" }, "add": { "emails": ["nora@holm.example"] },
    }));
    let (refused, failed) = call(&door, &theirs, "record_edit", both).await;
    assert!(failed, "{refused}");
    assert_eq!(refused["error"], "records_refused");
    let [problem] = &refused["problems"].as_array().unwrap()[..] else {
        panic!("Only the name is in the way: {refused}");
    };
    assert_eq!(
        [
            &problem["field"],
            &problem["saw"],
            &problem["want"],
            &problem["saved"]
        ],
        ["last_name", "Lind", "Holm", "Berg"]
    );
    let next = refused["next"].as_str().unwrap();
    assert!(next.contains("record_show"), "{next}");
    let now = typed(&["record", "show", id]).await;
    assert_eq!(now["record"]["version"], 3);
    assert_eq!(now["record"]["name"], "Nora Berg");
    assert_eq!(now["record"]["emails"], json!(["nora@berg.example"]));

    // Whoever has an address is named, but not in a sentence that an agent could take for ours.
    let again = json!({ "name": "N. Berg", "emails": ["NORA@berg.example"] });
    let again = json!({ "kind": "contact", "records": [again] });
    let (taken, failed) = call(&door, &theirs, "record_add", again).await;
    assert!(failed, "{taken}");
    assert_eq!(
        taken["problems"][0]["has"],
        json!({ "kind": "contact", "id": id, "name": "Nora Berg" })
    );
    for ours in ["message", "next"] {
        assert!(!taken[ours].as_str().unwrap().contains("Nora"), "{taken}");
    }

    // A version that nobody can have read, and a name that is no text.
    for (wrong, error) in [
        (
            json!({ "version": 9, "set": { "location": "Oslo" } }),
            "no_version",
        ),
        (
            json!({ "version": 3, "set": { "name": ["Nora", "Berg"] } }),
            "usage",
        ),
    ] {
        let (refused, failed) = call(&door, &theirs, "record_edit", change(wrong)).await;
        assert!(failed, "{refused}");
        assert_eq!(refused["error"], error, "{refused}");
    }
    let nobody =
        json!({ "kind": "contact", "records": [{ "name": 5, "emails": ["five@x.example"] }] });
    let (refused, _) = call(&door, &theirs, "record_add", nobody).await;
    assert_eq!(refused["error"], "usage", "{refused}");

    let more = change(json!({ "version": 3, "set": { "name": "Nora van Berg" } }));
    call(&door, &theirs, "record_edit", more).await;
    // Saying the same again changes nothing, and it is no mistake.
    let more = change(json!({ "version": 4, "set": { "name": "Nora van Berg" } }));
    let (same, failed) = call(&door, &theirs, "record_edit", more).await;
    assert!(!failed, "{same}");
    assert_eq!(same["records"][0]["version"], 4);
    assert!(same["records"][0]["replaced"].is_null(), "{same}");
    let told = typed(&["record", "history", id]).await;
    says_who_did_it(&told);
}

/// The agent did the last two in one go, and the person in the terminal the first two.
fn says_who_did_it(told: &Value) {
    let [last, before, renamed, added] = &told["entries"].as_array().unwrap()[..] else {
        panic!("Only what was saved is in it: {told}");
    };
    for one in [last, before] {
        assert_eq!(one["agent"], "Claude Code (snowblocks)");
        assert_eq!(one["source"], "agent");
        assert!(
            one["person"]["username"]
                .as_str()
                .unwrap()
                .starts_with("admin-")
        );
        assert!(one["run"].is_string() && one["run"] == last["run"], "{one}");
    }
    for one in [renamed, added] {
        assert_eq!(one["source"], "terminal");
        assert!(
            one["person"]["username"]
                .as_str()
                .unwrap()
                .starts_with("owner-")
        );
    }
    assert_eq!(
        renamed["fields"],
        json!([{ "field": "last_name", "before": "Lind", "after": "Berg" }])
    );
}

/// The route decides, and both ways say who may.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_viewer_changes_no_record_from_a_terminal_or_with_an_agent() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let owner = agent(&door, &business.owner).await;
    let nora = json!({ "kind": "contact", "records": [{ "name": "Nora Lind" }] });
    let (added, _) = call(&door, &owner, "record_add", nora).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let viewer = joins(&door.db, &business, "viewer").await;
    let theirs = agent(&door, &viewer).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &viewer).await;

    let lines: [(&[&str], &str, Value); 4] = [
        // They hear that they may not, and not how to write it so that they still may not.
        (
            &["record", "add", "deal", "company=Nowhere"],
            "record_add",
            json!({ "kind": "deal", "records": [{ "company": "Nowhere" }] }),
        ),
        (
            &["record", "add", "contact", "name=Omar"],
            "record_add",
            json!({ "kind": "contact", "records": [{ "name": "Omar" }] }),
        ),
        (
            &["record", "edit", id, "name=Omar"],
            "record_edit",
            json!({ "records": [{ "id": id, "set": { "name": "Omar" } }] }),
        ),
        (
            &["record", "remove", id],
            "record_remove",
            json!({ "records": [id] }),
        ),
    ];
    for (line, tool, given) in lines {
        let typed = server.typed(&viewer.token, line).await;
        let (called, failed) = call(&door, &theirs, tool, given).await;
        assert!(failed, "{called}");
        for answer in [typed, called] {
            assert_eq!(answer["error"], "forbidden", "{answer}");
            let who = "Only the Owner, Admins and Editors of a workspace can change its records.";
            assert_eq!(answer["message"], who);
        }
    }
    let list = server
        .typed(&viewer.token, &["record", "list", "contact"])
        .await;
    assert_eq!(list["count"], 1);
    assert_eq!(list["records"][0]["name"], "Nora Lind");
    // An ID that was never here, and something that is no ID.
    for unknown in ["00000000-0000-4000-8000-000000000001", "Nora"] {
        for action in ["show", "history"] {
            let answer = server
                .typed(&viewer.token, &["record", action, unknown])
                .await;
            assert_eq!(answer["error"], "no_record", "{action} {unknown}: {answer}");
        }
    }
}

/// Everything that a record can have several of, from both, in names and not in IDs.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_contact_with_several_of_everything_goes_through_the_terminal_and_an_agent() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let Business { owner, admin, .. } = &business;
    let theirs = agent(&door, admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, owner).await;
    let typed = async |line: &[&str]| server.typed(&owner.token, line).await;
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await;

    let mut companies = Vec::new();
    for name in ["Berg Studio", "Lind s.r.o."] {
        let added = typed(&["record", "add", "company", &format!("name={name}")]).await;
        companies.push(added["records"][0]["id"].clone());
    }
    let nora = json!({
        "name": "Nora Lind",
        "emails": ["nora@berg.example", "nora@lind.example", "nora@home.example"],
        "phones": ["+420 777 123 456", "+420 222 333 444"],
        "companies": [{ "company": "berg studio", "job_title": "Adviser" }, "Lind"],
        "owner": "nobody-else", "source": "referral",
    });
    let add = |nora: &Value| json!({ "kind": "contact", "records": [nora] });
    // Nobody is guessed, and nothing is saved until every name stands for somebody.
    let (refused, failed) = tool("record_add", add(&nora)).await;
    assert!(failed, "{refused}");
    assert_eq!(refused["error"], "unknown_name", "{refused}");
    let mut nora = nora;
    let (team, _) = tool("member_list", json!({})).await;
    let members = team["members"].as_array().unwrap().iter();
    let mut members = members.map(|one| &one["username"]);
    let username = members.find(|one| one.as_str().unwrap().starts_with("owner-"));
    nora["owner"] = username.unwrap().clone();
    let (added, failed) = tool("record_add", add(&nora)).await;
    assert!(!failed, "{added}");
    let added = &added["records"][0];
    let both = json!([
        { "id": companies[0], "name": "Berg Studio", "job_title": "Adviser" },
        { "id": companies[1], "name": "Lind s.r.o." },
    ]);
    let companies_now = added["companies"].as_array().unwrap();
    assert_eq!(companies_now.len(), 2);
    let both = both.as_array().unwrap();
    assert!(
        both.iter().all(|one| companies_now.contains(one)),
        "{added}"
    );
    assert_eq!(added["owner"]["username"], nora["owner"]);
    assert_eq!(
        [&added["source"], &added["status"]],
        ["Referral", "Prospect"]
    );

    let id = added["id"].as_str().unwrap();
    let edit = [
        "record",
        "edit",
        id,
        "--version",
        "1",
        "main_phone=+420 222 333 444",
        "owner=",
        "phones-=777 123 456",
        "emails-=nora@berg.example",
        "emails+=n.lind@home.example",
        "companies-=Berg Studio",
        r#"companies+={"company":"Lind","job_title":"Buyer"}"#,
    ];
    let edited = typed(&edit).await;
    assert_eq!(edited["records"][0]["version"], 2, "{edited}");
    let (now, _) = tool("record_show", json!({ "record": id })).await;
    let now = &now["record"];
    let emails = json!([
        "n.lind@home.example",
        "nora@home.example",
        "nora@lind.example"
    ]);
    assert_eq!(now["emails"], emails);
    // The main ones are gone, so another one is the main one in the same change.
    assert!(
        emails.as_array().unwrap().contains(&now["main_email"]),
        "{now}"
    );
    assert_eq!(now["phones"], json!(["+420 222 333 444"]));
    let lind = json!({ "id": companies[1], "name": "Lind s.r.o.", "job_title": "Buyer" });
    assert_eq!(now["companies"], json!([lind]));
    assert_eq!(
        now["main_company"],
        json!({ "id": companies[1], "name": "Lind s.r.o." })
    );
    assert!(now["owner"].is_null(), "{now}");

    says_what_is_wrong(&typed, id).await;

    // The status is that of the company, for whoever reads it and whoever wants to change it.
    let company = companies[1].as_str().unwrap();
    typed(&["record", "edit", company, "status=customer"]).await;
    let now = typed(&["record", "show", id]).await;
    assert_eq!(now["record"]["status"], "Customer");
    let one = json!({ "id": id, "version": 2, "set": { "status": "Partner" } });
    let (refused, _) = tool("record_edit", json!({ "records": [one] })).await;
    assert_eq!(refused["error"], "status_of_company", "{refused}");
    assert_eq!(refused["company"]["id"], companies[1]);

    let told = typed(&["record", "history", id]).await;
    let changed = told["entries"][0]["fields"].as_array().unwrap();
    let owner = changed.iter().find(|one| one["field"] == "owner").unwrap();
    assert_eq!(owner["before"]["username"], nora["owner"]);
}

/// Somebody who looks the same is added, and whoever added them hears of it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn whoever_adds_a_look_alike_is_told_why() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, &business.owner).await;
    let add = async |phone: &str| {
        let line = ["record", "add", "contact", "name=Nora Lind", phone];
        server.typed(&business.owner.token, &line).await["records"][0].take()
    };
    let nora = add("phones=+420 222 333 444").await;
    assert!(nora["similar"].is_null(), "{nora}");
    let again = add("phones=222333444").await;
    let because = json!([{ "id": nora["id"], "name": "Nora Lind", "because": ["name", "phone"] }]);
    assert_eq!(again["similar"], because);
}

/// Each refusal comes before anything is sent.
async fn says_what_is_wrong(typed: &impl AsyncFn(&[&str]) -> Value, id: &str) {
    for (change, error) in [
        ("emails=nora@other.example", "usage"),
        ("status+=Customer", "usage"),
        ("shoes=42", "no_field"),
        ("source=Rumour", "unknown_name"),
        ("companies+=Nowhere", "unknown_name"),
        ("phones-=999 999", "no_value"),
    ] {
        let refused = typed(&["record", "edit", id, change]).await;
        assert_eq!(refused["error"], error, "{change}: {refused}");
    }
    let refused = typed(&["record", "edit", id, "shoes=42"]).await;
    let fields = refused["choices"].as_array().unwrap();
    assert!(
        fields.iter().any(|one| one["name"] == "emails"),
        "{refused}"
    );
    let now = typed(&["record", "show", id]).await;
    assert_eq!(now["record"]["version"], 2);
}

/// Somebody copies the address of a page from their browser. It never shows another record.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_link_of_a_page_shows_its_record() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.owner).await;
    let nora = json!({ "kind": "contact", "records": [{ "name": "Nora Lind" }] });
    let (added, _) = call(&door, &theirs, "record_add", nora).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let place = added["workspace"]["workspace_id"].as_str().unwrap();
    let instance = door.db.id().unwrap();
    let show =
        async |link: String| call(&door, &theirs, "record_show", json!({ "record": link })).await;
    let link = |instance: &str, place: &str, page: &str| {
        format!("https://blocks.example/instances/{instance}/workspaces/{place}?page={page}-{id}")
    };

    let (shown, failed) = show(link(instance, place, "record-contact")).await;
    assert!(!failed, "{shown}");
    assert_eq!(shown["record"]["name"], "Nora Lind");
    let other = "00000000-0000-4000-8000-000000000001";
    for (link, error) in [
        (link(other, place, "record-contact"), "another_instance"),
        (link(instance, other, "record-contact"), "another_workspace"),
        // Nothing is at these addresses in the app either.
        (link(instance, place, "record-company"), "no_record"),
        (link(instance, place, "block"), "no_record"),
        (link(instance, place, "record-contact") + "0", "no_record"),
    ] {
        let (refused, failed) = show(link.clone()).await;
        assert!(failed, "{link}: {refused}");
        assert_eq!(refused["error"], error, "{link}: {refused}");
    }
}

/// An answer about many costs an agent little.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn many_new_contacts_come_back_as_ids_and_names() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.owner).await;
    let new = |at: usize| json!({ "name": format!("Person {at}"), "emails": [format!("p{at}@many.example")] });
    let many: Vec<_> = (0..40).map(new).collect();
    let given = json!({ "kind": "contact", "records": many });
    let (added, failed) = call(&door, &theirs, "record_add", given).await;
    assert!(!failed, "{added}");
    let records = added["records"].as_array().unwrap();
    assert_eq!(records.len(), 40);
    let last = records[39].as_object().unwrap();
    assert_eq!(last.len(), 3, "{last:?}");
    // The next change of it asks for the version.
    assert_eq!(
        (&last["name"], &last["version"]),
        (&"Person 39".into(), &1.into())
    );
    let [company] = &added["also"].as_array().unwrap()[..] else {
        panic!("All of them have the same company: {}", added["also"]);
    };
    assert_eq!([&company["kind"], &company["name"]], ["company", "Many"]);
}

/// Deleting is the same in both, and what is in the trash shows nowhere else.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_person_and_an_agent_delete_records() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let Business { owner, admin, .. } = &business;
    let theirs = agent(&door, admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, owner).await;
    let typed = async |line: &[&str]| server.typed(&owner.token, line).await;
    let tool = async |tool: &str, given: Value| call(&door, &theirs, tool, given).await;

    let nora = [
        "name=Nora Lind",
        "emails=nora@lind.example",
        "status=Partner",
    ];
    let added = typed(&[&["record", "add", "contact"], &nora[..]].concat()).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let lind = added["also"][0]["id"].as_str().unwrap();
    typed(&["record", "edit", lind, "status=Customer"]).await;
    let (shown, _) = tool("record_show", json!({ "record": id })).await;
    assert_eq!(shown["record"]["status"], "Customer");

    let (deleted, failed) = tool("record_remove", json!({ "records": [lind] })).await;
    assert!(!failed, "{deleted}");
    let company = json!([{ "kind": "company", "id": lind, "name": "Lind" }]);
    assert_eq!(deleted["records"], company);
    let shown = typed(&["record", "show", lind]).await;
    assert!(shown["record"]["trashed_at"].is_string(), "{shown}");
    // Its contact shows as one without a company, and has a status of their own then.
    let shown = typed(&["record", "show", id]).await;
    assert_eq!(shown["record"]["companies"], json!([]), "{shown}");
    assert_eq!(shown["record"]["main_company"], Value::Null);
    assert_eq!(shown["record"]["status"], "Partner");
    let edited = typed(&["record", "edit", id, "status=Prospect"]).await;
    assert_eq!(edited["records"][0]["version"], 2, "{edited}");
    let joining = ["record", "add", "contact", "name=Omar", "companies=Lind"];
    assert_eq!(typed(&joining).await["error"], "unknown_name");

    let deleted = typed(&["record", "remove", id]).await;
    assert_eq!(deleted["records"][0]["name"], "Nora Lind", "{deleted}");
    let change = json!({ "records": [{ "id": id, "set": { "name": "Ina" } }] });
    let (refused, failed) = tool("record_edit", change).await;
    assert!(failed, "{refused}");
    assert_eq!(refused["problems"][0]["reason"], "trashed");
    let message = "This record is in the trash, so nothing was saved.";
    assert_eq!(refused["message"], message);
    let list = typed(&["record", "list", "contact"]).await;
    assert_eq!(list["count"], 0);
    let trash = typed(&["record", "list", "contact", "--trash"]).await;
    assert_eq!(trash["records"][0]["id"], id, "{trash}");
    let (listed, _) = tool("record_list", json!({ "kind": "contact", "trash": true })).await;
    assert_eq!(
        listed["records"][0]["trashed_at"],
        trash["records"][0]["trashed_at"]
    );
    let nowhere = json!({ "records": [id, "00000000-0000-4000-8000-000000000001"] });
    let (refused, _) = tool("record_remove", nowhere).await;
    assert_eq!(refused["error"], "no_record");
    assert_eq!(refused["id"], "00000000-0000-4000-8000-000000000001");
    let (told, _) = tool("record_history", json!({ "record": id })).await;
    assert_eq!(told["entries"][0]["what"], "deleted");
}

/// Taking back, bringing back and erasing, by a person in a terminal and by an agent beside them.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_person_and_an_agent_take_back_what_was_done() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let Business { owner, admin, .. } = &business;
    let theirs = agent(&door, admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, owner).await;
    let typed = async |line: &[&str]| server.typed(&owner.token, line).await;
    let tool = async |tool: &str, given: Value| {
        let (answer, failed) = call(&door, &theirs, tool, given).await;
        assert!(!failed, "{tool}: {answer}");
        answer
    };

    // The agent adds somebody and changes them, all in one run.
    let new = json!([{ "name": "Nora Lind", "emails": ["nora@lind.example"] }]);
    let added = tool("record_add", json!({ "kind": "contact", "records": new })).await;
    let id = added["records"][0]["id"].as_str().unwrap();
    let change = json!([{ "id": id, "version": 1, "set": { "name": "Nora Berg" } }]);
    let edited = tool("record_edit", json!({ "records": change })).await;
    let told = tool("record_history", json!({ "record": id })).await;
    let run = told["entries"][0]["run"].as_str().unwrap();
    // Each answer names its change, so that nobody has to look for it.
    let changes = [&edited["change"], &added["change"]];
    assert_eq!(
        changes,
        [&told["entries"][0]["id"], &told["entries"][1]["id"]]
    );
    assert_eq!(told["entries"][1]["run"], run);
    // The company says whose entry it is, and in the words of a contact.
    let companies = tool("record_list", json!({ "kind": "company" })).await;
    let lind = &companies["records"][0]["id"];
    let told = tool("record_history", json!({ "record": lind })).await;
    let named = json!({ "id": id, "kind": "contact", "name": "Nora Berg" });
    assert_eq!(told["entries"][0]["record"], named, "{told}");
    assert_eq!(told["entries"][2].get("record"), None);

    // It takes back its own run. The company stays in the trash with the contact.
    let undone = tool("record_undo", json!({ "id": run })).await;
    assert_eq!([&undone["changes"], &undone["left"]], [2, 0], "{undone}");
    assert_eq!(undone["stayed"], json!([]));
    assert_eq!(typed(&["record", "list", "contact"]).await["count"], 0);
    let told = typed(&["record", "history", run]).await;
    let entries = told["entries"].as_array().unwrap();
    assert!(entries.len() == 2 && entries.iter().all(|one| one["taken_back"] == true));
    assert_eq!(entries[1]["records"][0]["name"], "Nora Lind", "{told}");

    // Their person takes that back, and changes of others are named.
    let undo = undone["undo"].as_str().unwrap();
    let back = typed(&["record", "undo", undo]).await;
    assert_eq!(back["changes"], 2, "{back}");
    let shown = typed(&["record", "show", id]).await;
    assert_eq!(shown["record"]["name"], "Nora Berg");
    typed(&["record", "edit", id, "name=Nora Holm"]).await;
    let edited = told["entries"][0]["id"].as_str().unwrap();
    let undone = tool("record_undo", json!({ "id": edited })).await;
    let stayed = &undone["stayed"][0];
    assert_eq!(
        [
            &stayed["name"],
            &stayed["field"],
            &stayed["want"],
            &stayed["now"],
            &stayed["because"]
        ],
        ["Nora Holm", "last_name", "Lind", "Holm", "changed"]
    );
    let wrong = json!({ "id": id });
    let (refused, failed) = call(&door, &theirs, "record_undo", wrong).await;
    assert!(failed && refused["error"] == "change_unknown", "{refused}");

    // Somebody new has the address by the time it comes back.
    typed(&["record", "remove", id]).await;
    let omar = json!([{ "name": "Omar", "emails": ["nora@lind.example"] }]);
    let added = tool("record_add", json!({ "kind": "contact", "records": omar })).await;
    let similar = json!([{ "id": id, "name": "Nora Holm", "because": ["email"],
        "trashed_at": added["records"][0]["similar"][0]["trashed_at"] }]);
    assert_eq!(added["records"][0]["similar"], similar);
    assert!(similar[0]["trashed_at"].is_string(), "{added}");
    let back = tool("record_restore", json!({ "records": [id] })).await;
    let taken = &back["records"][0]["taken"][0];
    assert_eq!(
        [&taken["value"], &taken["has"]["name"]],
        ["nora@lind.example", "Omar"]
    );

    // Only a person erases, and only what is in the trash.
    let (refused, failed) = call(&door, &theirs, "record_erase", json!({ "records": [id] })).await;
    assert!(failed && refused["error"] == "only_the_person", "{refused}");
    let erase = ["record", "erase", id, "--confirm", "Nora Holm"];
    assert_eq!(typed(&erase).await["problems"][0]["reason"], "not_trashed");
    typed(&["record", "remove", id]).await;
    let asked = typed(&["record", "erase", id]).await;
    assert_eq!(asked["error"], "not_confirmed", "{asked}");
    let erased = typed(&erase).await;
    assert_eq!(erased["records"][0]["name"], "Nora Holm", "{erased}");
    assert_eq!(typed(&["record", "show", id]).await["error"], "no_record");
    // An agent hears of each of its changes that nothing of it is left, and takes none back.
    let told = tool("record_history", json!({})).await;
    let entries = told["entries"].as_array().unwrap();
    let is_own = |one: &&Value| one["record"]["id"] == *id && one["what"] == "edited";
    let gone = entries.iter().find(is_own).unwrap();
    assert_eq!([&gone["count"], &gone["erased"]], [1, 1], "{gone}");
    let again = json!({ "id": gone["id"] });
    let (refused, failed) = call(&door, &theirs, "record_undo", again).await;
    assert!(failed && refused["error"] == "change_unknown", "{refused}");
}

/// The size of an answer does not grow with what it did.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn an_agent_takes_back_a_long_run_in_short_answers() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let theirs = agent(&door, &business.owner).await;
    // Five of these changes are more than one call takes back. Each is small, because a save may take
    // two seconds, also here where every test runs at once.
    let far = "A long way from here. ".repeat(10);
    let new = |at: usize| json!({ "name": format!("Person {at}"), "location": far });
    let mut ids = Vec::new();
    let mut run = Value::Null;
    for _ in 0..5 {
        let many: Vec<_> = (0..101).map(new).collect();
        let given = json!({ "kind": "contact", "records": many });
        let (added, _) = call(&door, &theirs, "record_add", given).await;
        let first = added["records"][0]["id"].clone();
        let (told, _) = call(&door, &theirs, "record_history", json!({ "record": first })).await;
        run = told["entries"][0]["run"].clone();
        ids.extend(
            added["records"]
                .as_array()
                .unwrap()
                .iter()
                .map(|one| one["id"].clone()),
        );
    }
    // Forty of them were changed by somebody else, so they stay.
    let changes: Vec<_> = ids[..40]
        .iter()
        .map(|id| json!({ "kind": "contact", "id": id, "edit": [{ "field": "location", "saw": far, "want": "Oslo" }] }))
        .collect();
    let request = business
        .admin
        .asks(json!({ "operation_id": "late", "records": changes }));
    let admin = &business.admin;
    crate::records::save(
        &crate::uploads::Store::default(),
        &door.db,
        crate::native_blocks::crm::KINDS,
        request,
        &admin.token,
        &admin.context.workspace_id,
    )
    .await
    .unwrap();
    let mut given = json!({ "id": run });
    let mut calls = 0;
    let last = loop {
        let (undone, failed) = call(&door, &theirs, "record_undo", given.clone()).await;
        assert!(!failed && undone.to_string().len() < 8000, "{undone}");
        calls += 1;
        if undone["left"] == 0 {
            break undone;
        }
        assert!(undone["next"].is_string());
        given["undo"] = undone["undo"].clone();
    };
    assert_eq!(calls, 2);
    assert_eq!(
        [&last["changes"], &last["records"], &last["stayed_count"]],
        [5, 465, 40]
    );
    assert_eq!(last["stayed"].as_array().unwrap().len(), 20);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_agent_and_terminal_read_the_same_timeline() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let Business { owner, admin, .. } = &business;
    let theirs = agent(&door, admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, owner).await;
    let typed = async |line: &[&str]| server.typed(&owner.token, line).await;
    let company = typed(&["record", "add", "company", "name=Reed"]).await;
    let id = company["records"][0]["id"].as_str().unwrap();
    let added = typed(&["record", "add", "note", "A visit", "about=Reed"]).await;
    let notes = typed(&["record", "history", id, "--show", "note"]).await;
    let (page, failed) = call(
        &door,
        &theirs,
        "record_history",
        json!({"record":id,"show":"note"}),
    )
    .await;
    assert!(!failed, "{page}");
    // Only the terminal also says what is empty, such as the agent of what a person did alone.
    let mut read = notes["entries"].clone();
    let entry = read[0].as_object_mut().unwrap();
    entry.retain(|_, value| !value.is_null());
    assert_eq!(page["entries"], read);
    assert_eq!(page["entries"][0]["id"], added["records"][0]["id"]);
    assert_eq!(page["entries"][0]["name"], "A visit");
    assert_eq!(page["record"]["kind"], "company");
    assert_eq!(page["older"], 0);
    assert_eq!(page["available"], json!(["change", "note"]));
    let empty = typed(&["record", "history", id, "--show", "file"]).await;
    assert_eq!(empty["entries"], json!([]));
}

/// The task says only which person finished it. The change that did it says with which agent.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn the_timeline_names_the_agent_that_finished_a_task() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let Business { owner, admin, .. } = &business;
    let theirs = agent(&door, admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, owner).await;
    let typed = async |line: &[&str]| server.typed(&owner.token, line).await;
    let company = typed(&["record", "add", "company", "name=Reed"]).await;
    let id = company["records"][0]["id"].as_str().unwrap();
    let added = typed(&["record", "add", "task", "Call them", "about=Reed"]).await;
    let task = added["records"][0]["id"].as_str().unwrap();
    let done = async || {
        let page = typed(&["record", "history", id, "--show", "task"]).await;
        let [one] = page["entries"].as_array().unwrap().as_slice() else {
            panic!("{page}");
        };
        (one["person"]["username"].clone(), one["agent"].clone())
    };
    let (finished, failed) = call(&door, &theirs, "task_finish", json!({"tasks":[task]})).await;
    assert!(!failed, "{finished}");
    let with_agent = done().await;
    assert_eq!(with_agent.1, "Claude Code (snowblocks)");
    let reopened = typed(&["task", "reopen", task]).await;
    let change = reopened["change"].as_str().unwrap();
    typed(&["record", "undo", change]).await;
    assert_eq!(done().await, with_agent);
    typed(&["task", "reopen", task]).await;
    typed(&["task", "finish", task]).await;
    let by_hand = done().await;
    assert_ne!(by_hand.0, with_agent.0);
    // A person in a terminal is named with the program that they typed in.
    assert_ne!(by_hand.1, with_agent.1);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn both_can_append_and_read_a_version() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let Business { owner, admin, .. } = &business;
    let theirs = agent(&door, admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, owner).await;
    let typed = async |line: &[&str]| server.typed(&owner.token, line).await;
    let made = typed(&["record", "add", "note", "Meeting", "text=First"]).await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let (answer, failed) = call(
        &door,
        &theirs,
        "note_append",
        json!({"note":id,"text":"Next"}),
    )
    .await;
    assert!(!failed, "{answer}");
    assert_eq!(answer["record"]["version"], 2);
    let appended = typed(&["note", "append", "Meeting", "Last"]).await;
    assert_eq!(appended["record"]["version"], 3);
    let then = typed(&["record", "show", id, "--version", "2"]).await;
    assert_eq!(then["record"]["text"], "First\n\nNext");
    let (before, failed) = call(
        &door,
        &theirs,
        "record_show",
        json!({"record":id,"version":1}),
    )
    .await;
    assert!(!failed, "{before}");
    assert_eq!(before["record"]["text"], "First");
    assert_eq!(
        typed(&["record", "show", id]).await["record"]["text"],
        "First\n\nNext\n\nLast"
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn one_field_of_a_run_goes_back_by_name_with_every_choice() {
    let door = Door::open().await;
    let business = Business::start(&door.db).await;
    let owner = &business.owner;
    let theirs = agent(&door, &business.admin).await;
    let server = Server::start(&door.db).await;
    in_a_terminal(&door.db, owner).await;
    let typed = async |line: &[&str]| server.typed(&owner.token, line).await;
    let tool = async |tool: &str, given: Value| {
        let (answer, failed) = call(&door, &theirs, tool, given).await;
        assert!(!failed, "{tool}: {answer}");
        answer
    };
    let company = typed(&["record", "add", "company", "name=Orchid"]).await;
    let id = company["records"][0]["id"].as_str().unwrap();
    let add = json!({"kind":"company","name":"Area","type":"several","options":"North, South"});
    let added = tool("field_add", add).await;
    let key = added["field"]["key"].as_str().unwrap();
    let edit = json!({"id":id,"version":1,"add":{"Area":["North","South"]}});
    tool("record_edit", json!({"records":[edit]})).await;
    let told = tool("record_history", json!({"record":added["change"]})).await;
    let run = told["entries"][0]["run"].as_str().unwrap();
    let read = || tool("record_show", json!({"record":id}));
    assert_eq!(read().await["record"][key].as_array().unwrap().len(), 2);
    let undone = typed(&["record", "undo", run, "--record", id, "--field", "Area"]).await;
    assert_eq!(undone["records"], 1, "{undone}");
    assert!(read().await["record"].get(key).is_none());
    let back = tool("record_undo", json!({"id":run})).await;
    assert_eq!(back["changes"], 2);
    assert_eq!(back["shapes"][0]["fields"][0]["key"], key);
}
