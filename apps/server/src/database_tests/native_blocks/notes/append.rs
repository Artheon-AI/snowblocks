use super::super::super::{
    records::saving,
    undo::{agent, at_a_terminal},
};
use super::{Office, undo};
use serde_json::json;

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn append_is_one_paragraph_or_another_item_and_repeating_adds_nothing() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":"First"}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let append = |text: &str| json!([{"kind":"note","id":id,"append":text}]);
    let request = saving(append("1. One"));
    let first = office.ok(owner, "records/save", request.clone()).await;
    assert_eq!(first["records"][0]["replaced"], json!([]));
    office.save(owner, append("1. Two")).await;
    assert_eq!(office.ok(owner, "records/save", request).await, first);
    let text = "First\n\n1. One\n2. Two";
    assert_eq!(office.read(owner, id).await["text"], text);
    let problem = office.refused(owner, append(&"ř".repeat(50_000))).await;
    let left = 50_000 - text.len() - 2;
    assert_eq!(
        problem[0]["message"],
        format!("There is room for {left} more characters.")
    );
    assert_eq!(office.read(owner, id).await["text"], text);
    office.save(owner, append(&"ř".repeat(left))).await;
    assert_eq!(
        office.read(owner, id).await["text"]
            .as_str()
            .unwrap()
            .chars()
            .count(),
        50_000
    );
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn undoing_an_agent_run_takes_only_its_lines() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    at_a_terminal(&office, owner).await;
    let made = office
        .save(owner, json!([{"kind":"note","add":{"text":"First"}}]))
        .await;
    let id = made["records"][0]["id"].as_str().unwrap();
    let append = |text: &str| json!([{"kind":"note","id":id,"append":text}]);
    let write = |saw: &str, want: &str| json!([{"kind":"note","id":id,"edit":[{"field":"text","saw":saw,"want":want}]}]);
    tokio::join!(
        agent(&office, owner, append("Second")),
        office.save(owner, write("First", "Mine"))
    );
    assert_eq!(office.read(owner, id).await["text"], "Mine\n\nSecond");
    agent(&office, owner, append("Third")).await;
    let history = office.history(owner, id).await;
    assert!(history[0]["run"].is_string());
    assert_eq!(
        history
            .iter()
            .filter(|r| r["run"] == history[0]["run"])
            .count(),
        2
    );
    office.save(owner, append("More")).await;
    undo(&office, owner, &history[0]["run"]).await;
    assert_eq!(office.read(owner, id).await["text"], "Mine\n\nMore");
}
