//! What of a run still counts as the work of the agent once others went on with its records.
use serde_json::{Value, json};

use super::{Lines, counted, fields, says};
use crate::database_tests::undo::{agent, contact, edit, undo};

fn trash(id: &Value, trash: bool) -> Value {
    json!([{ "kind": "contact", "id": id, "trash": trash }])
}

/// Somebody types what the agent had typed. From then on it is theirs.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_value_is_no_longer_of_the_agent_once_somebody_changed_it() {
    let lines = Lines::open().await;
    let office = &lines.office;
    let run = lines.moves().await;
    let pisa = json!([edit(&lines.nora, json!([says("location", "Rome", "Pisa")]))]);
    let pisa = office.save(lines.admin(), pisa).await;
    let marks = async || fields(&lines.on(lines.admin(), &lines.nora).await[0]);
    let mixed = [("last_name".into(), true), ("location".into(), false)];
    assert_eq!(marks().await, mixed);
    // Whoever takes that back leaves it to the agent again.
    let undone = undo(office, lines.admin(), &pisa["mark"]).await;
    let all = [("last_name".into(), true), ("location".into(), true)];
    assert_eq!(marks().await, all);
    undo(office, lines.admin(), &undone["undo"]).await;
    let rome = json!([edit(&lines.nora, json!([says("location", "Pisa", "Rome")]))]);
    office.save(lines.admin(), rome).await;
    assert_eq!(marks().await, mixed);
    let part = json!({ "record": lines.nora });
    lines.takes_back(lines.owner(), &run, part).await;
    assert_eq!(lines.says(&lines.nora, "location").await, "Rome");
    assert_eq!(lines.says(&lines.nora, "last_name").await, "Lind");
}

/// The agent can also change its mind, and then there is nothing to see or to take back.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn what_an_agent_took_back_itself_is_nothing_that_it_did() {
    let lines = Lines::open().await;
    let (office, owner) = (&lines.office, lines.owner());
    lines.moves().await;
    let back = json!([
        says("location", "Rome", "Oslo"),
        says("last_name", "Berg", "Lind")
    ]);
    let more = json!([
        edit(&lines.nora, back),
        contact(json!({ "first_name": "Ida", "companies": [] })),
    ]);
    let saved = agent(office, owner, more).await;
    let ida = saved["records"][1]["id"].clone();
    // Somebody typing another value since does not bring the first one back.
    let pisa = json!([edit(&lines.nora, json!([says("location", "Oslo", "Pisa")]))]);
    office.save(lines.admin(), pisa).await;
    assert_eq!(lines.own(owner).await["did"], counted("contact", 0, 0, 1));
    agent(office, owner, trash(&ida, true)).await;
    agent(office, owner, trash(&lines.omar, true)).await;
    agent(office, owner, trash(&lines.omar, false)).await;
    let run = lines.run(&saved).await;
    let left = office.ok(owner, "records/run", json!({ "run": run })).await;
    assert_eq!([&left["did"], &left["records"]], [&json!([]), &json!([])]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_record_in_the_trash_has_no_values_of_an_agent() {
    let lines = Lines::open().await;
    let (office, owner) = (&lines.office, lines.owner());
    lines.moves().await;
    let gone = office.save(lines.admin(), trash(&lines.nora, true)).await;
    assert_eq!(lines.own(owner).await, Value::Null);
    assert_eq!(lines.on(owner, &lines.nora).await, [] as [Value; 0]);
    undo(office, lines.admin(), &gone["mark"]).await;
    assert_eq!(lines.own(owner).await["did"], counted("contact", 2, 1, 0));
    assert_eq!(lines.on(owner, &lines.nora).await.len(), 1);
}
