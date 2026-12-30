//! One record of a run goes back alone, also one that the agent added, deleted or brought back.
use serde_json::{Value, json};

use super::{Lines, says};
use crate::database_tests::undo::{agent, contact, edit, undo};

impl Lines {
    /// Take back what the run did to this record, and give the change and what stayed.
    async fn gives_back(&self, run: &Value, id: &Value) -> [Value; 2] {
        let part = json!({ "record": id });
        let undone = self.takes_back(self.admin(), run, part).await;
        [undone["change"].clone(), undone["stayed"].clone()]
    }

    async fn is_trashed(&self, id: &Value) -> bool {
        let read = self.office.read(self.owner(), id.as_str().unwrap()).await;
        read["trashed_at"].is_string()
    }
}

fn trash(id: &Value, trash: bool) -> Value {
    json!({ "kind": "contact", "id": id, "trash": trash })
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_record_that_an_agent_added_goes_to_the_trash_alone() {
    let lines = Lines::open().await;
    let (office, owner) = (&lines.office, lines.owner());
    let new = |name: &str| contact(json!({ "first_name": name, "companies": [] }));
    let saved = agent(office, owner, json!([new("Ida"), new("Ole"), new("Pia")])).await;
    let run = lines.run(&saved).await;
    let [ida, ole, pia] = [0, 1, 2].map(|at| saved["records"][at]["id"].clone());
    // The agent went on with one of them, and somebody else with another one.
    let oslo = |id: &Value| json!([edit(id, json!([{ "field": "location", "want": "Oslo" }]))]);
    agent(office, owner, oslo(&ida)).await;
    office.save(lines.admin(), oslo(&ole)).await;

    let [change, stayed] = lines.gives_back(&run, &ida).await;
    assert_eq!(stayed, json!([]));
    assert!(lines.is_trashed(&ida).await);
    assert!(!lines.is_trashed(&pia).await);
    // It is a change of its own, and whoever takes that back finds all of the record.
    undo(office, owner, &change).await;
    assert!(!lines.is_trashed(&ida).await);
    assert_eq!(lines.says(&ida, "location").await, "Oslo");
    let [again, _] = lines.gives_back(&run, &ida).await;
    assert!(again.is_string() && lines.is_trashed(&ida).await);

    let [change, stayed] = lines.gives_back(&run, &ole).await;
    assert_eq!(
        (&change, &stayed[0]["because"]),
        (&Value::Null, &"changed".into())
    );
    assert!(!lines.is_trashed(&ole).await);
}

/// Whoever others were linked to since stays, as after an undo of all of it.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_that_somebody_joined_stays() {
    let lines = Lines::open().await;
    let (office, owner) = (&lines.office, lines.owner());
    let berg = json!([{ "kind": "company", "add": { "name": "Berg" } }]);
    let saved = agent(office, owner, berg).await;
    let (run, berg) = (lines.run(&saved).await, &saved["records"][0]["id"]);
    let joins = json!([{ "field": "companies", "want": { "id": berg } }]);
    let joined = office
        .save(lines.admin(), json!([edit(&lines.nora, joins)]))
        .await;
    let [change, stayed] = lines.gives_back(&run, berg).await;
    assert_eq!(
        (&change, &stayed[0]["because"]),
        (&Value::Null, &"linked".into())
    );
    undo(office, owner, &joined["mark"]).await;
    lines.gives_back(&run, berg).await;
    assert!(lines.is_trashed(berg).await);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_record_goes_back_to_where_it_was_with_what_it_said() {
    let lines = Lines::open().await;
    let (office, owner) = (&lines.office, lines.owner());
    office
        .save(lines.admin(), json!([trash(&lines.omar, true)]))
        .await;
    let run = lines.moves().await;
    let both = json!([trash(&lines.nora, true), trash(&lines.omar, false)]);
    agent(office, owner, both).await;
    let rome = json!([edit(&lines.omar, json!([says("location", "Oslo", "Rome")]))]);
    agent(office, owner, rome).await;
    for id in [&lines.nora, &lines.omar] {
        let [change, stayed] = lines.gives_back(&run, id).await;
        assert_eq!((change.is_string(), stayed), (true, json!([])));
        assert_eq!(lines.says(id, "location").await, "Oslo");
    }
    assert!(!lines.is_trashed(&lines.nora).await);
    assert!(lines.is_trashed(&lines.omar).await);
    assert_eq!(lines.says(&lines.nora, "last_name").await, "Lind");
}

/// What a record came back without is found again by whoever brings it back later.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_record_that_goes_back_to_the_trash_has_all_its_addresses_there() {
    let lines = Lines::open().await;
    let (office, owner) = (&lines.office, lines.owner());
    let new = |name: &str| {
        let emails = ["ida@berg.example"];
        json!([contact(
            json!({ "first_name": name, "emails": emails, "companies": [] })
        )])
    };
    let ida = office.save(owner, new("Ida")).await["records"][0]["id"].clone();
    office.save(owner, json!([trash(&ida, true)])).await;
    let ole = office.save(owner, new("Ole")).await["records"][0]["id"].clone();
    let back = agent(office, owner, json!([trash(&ida, false)])).await;
    let run = lines.run(&back).await;
    assert_eq!(lines.says(&ida, "emails").await, Value::Null);

    let [change, _] = lines.gives_back(&run, &ida).await;
    assert!(change.is_string() && lines.is_trashed(&ida).await);
    office.save(owner, json!([trash(&ole, true)])).await;
    office.save(owner, json!([trash(&ida, false)])).await;
    assert_eq!(
        lines.says(&ida, "emails").await,
        json!(["ida@berg.example"])
    );
}
