//! The people and companies that Tidewell came to know today, and what two people and an agent changed
//! about them since. Everybody here is invented, and nobody can be reached at these numbers.
use serde::Deserialize;
use serde_json::{Value, json};
use snowblocks_cli::{Caller, Outcome, new_id, once};
use snowblocks_server::api::{EditField, SaveRecord, SaveRecords};

use super::Seed;
use super::agents::Agent;
use super::people::TIDEWELL;

/// The agent finds options and people by their names, as every agent does.
pub(super) async fn fill(seed: &Seed<'_>, agent: &Agent) -> Result<(), Outcome> {
    let (cafe, bakery) = (id()?, id()?);
    let (zoe, jiri, oscar) = (id()?, id()?, id()?);

    // The companies of Zoë and Łukasz come with their addresses.
    let known = vec![
        company(
            &cafe,
            &json!({
                "name": "Café Průhonice", "website": "https://pruhonice.example",
                "location": "Průhonice", "employees": 14,
            }),
        ),
        company(
            &bakery,
            &json!({
                "name": "Oatfield Bakery", "website": "https://oatfield.example",
                "domains": ["oatfield.example", "oatfield-shop.example"],
                "description": "Bread and pastry, in three shops and online.",
            }),
        ),
        contact(
            &zoe,
            &json!({
                "first_name": "Zoë", "last_name": "Lindgren",
                "emails": ["zoe@nordlys.example", "zoe.lindgren@nordlys.example", "zoe@lindgren.example"],
                "phones": ["+46 70 174 06 05", "+46 8 465 004 10"],
                "location": "Malmö",
            }),
        ),
        contact(
            &jiri,
            &json!({
                "first_name": "Jiří", "last_name": "Dvořák",
                "emails": ["jiri@pruhonice.example", "jiri@oatfield.example"],
                "companies": [
                    { "id": cafe, "job_title": "Owner" },
                    { "id": bakery, "job_title": "Adviser" },
                ],
            }),
        ),
        contact(
            &oscar,
            &json!({
                "first_name": "Oscar", "last_name": "Field", "emails": ["oscar@oatfield.example"],
                "phones": ["+44 7700 900142"],
            }),
        ),
        new(&json!({
            "first_name": "Łukasz", "last_name": "Żak", "emails": ["lukasz@wislaprint.example"],
        })),
        new(&json!({ "first_name": "María José", "last_name": "Núñez", "location": "Sevilla" })),
    ];
    save(seed, "nora", TIDEWELL, known).await?;

    let edits = vec![
        edit(&zoe, "phones", json!("+46 70 174 06 18")),
        edit(&jiri, "location", json!("Praha")),
    ];
    save(seed, "felix", TIDEWELL, edits).await?;
    let edits = json!({ "workspace": TIDEWELL, "records": [
        { "id": zoe, "version": 2, "set": { "source": "Event", "owner": "felix" } },
        { "id": oscar, "version": 1, "add": { "emails": ["orders@oatfield.example"] } },
        { "id": bakery, "version": 1, "set": { "status": "Customer", "owner": "adam" } },
    ] });
    agent.call("record_edit", edits).await?;

    // Somebody whom Félix added twice, by another address, and then deleted.
    let twice = id()?;
    let jiri = json!({
        "first_name": "Jirka", "last_name": "Dvořák", "emails": ["jirka@dvorak.example"],
        "companies": [],
    });
    save(seed, "felix", TIDEWELL, vec![contact(&twice, &jiri)]).await?;
    save(seed, "felix", TIDEWELL, vec![deleted(&twice)]).await?;
    Ok(())
}

pub(super) fn id() -> Result<String, Outcome> {
    new_id().map_err(Outcome::NotRun)
}

pub(super) fn record(kind: &str, id: Option<&str>, fields: &Value) -> SaveRecord {
    SaveRecord {
        kind: kind.to_owned(),
        id: id.map(str::to_owned),
        add: fields.as_object().cloned(),
        edit: None,
        trash: None,
        place: None,
        upload: None,
        finish: None,
        append: None,
        version: None,
    }
}

fn company(id: &str, fields: &Value) -> SaveRecord {
    record("company", Some(id), fields)
}

fn contact(id: &str, fields: &Value) -> SaveRecord {
    record("contact", Some(id), fields)
}

/// A contact that nothing here mentions again.
fn new(fields: &Value) -> SaveRecord {
    record("contact", None, fields)
}

/// Give a contact a value where there was none.
fn edit(id: &str, field: &str, want: Value) -> SaveRecord {
    edited("contact", id, vec![change(field, None, Some(want))])
}

pub(super) fn edited(kind: &str, id: &str, fields: Vec<EditField>) -> SaveRecord {
    SaveRecord {
        kind: kind.to_owned(),
        id: Some(id.to_owned()),
        add: None,
        edit: Some(fields),
        trash: None,
        place: None,
        upload: None,
        finish: None,
        append: None,
        version: None,
    }
}

pub(super) fn change(field: &str, saw: Option<Value>, want: Option<Value>) -> EditField {
    EditField {
        field: field.to_owned(),
        saw,
        want,
    }
}

fn deleted(id: &str) -> SaveRecord {
    SaveRecord {
        kind: "contact".to_owned(),
        id: Some(id.to_owned()),
        add: None,
        edit: None,
        trash: Some(true),
        place: None,
        upload: None,
        finish: None,
        append: None,
        version: None,
    }
}

/// What a save answers, as far as the seed needs it.
#[derive(Deserialize)]
struct Saved {
    mark: String,
}

/// Gives the mark by which people name this change.
pub(super) async fn save(
    seed: &Seed<'_>,
    person: &'static str,
    workspace: &'static str,
    records: Vec<SaveRecord>,
) -> Result<String, Outcome> {
    let caller = seed.ours.seat(seed.app, person).await?;
    save_as(
        seed,
        &caller,
        seed.within(person, workspace).await?,
        records,
        None,
    )
    .await
}

pub(super) async fn save_as(
    seed: &Seed<'_>,
    caller: &Caller,
    workspace: snowblocks_server::api::WorkspaceContext,
    records: Vec<SaveRecord>,
    agent: Option<String>,
) -> Result<String, Outcome> {
    let save = SaveRecords {
        workspace,
        operation_id: once().map_err(Outcome::NotRun)?,
        agent,
        records,
        worth: false,
    };
    let saved: Saved = seed.call_as("saveRecords", Some(caller), &save).await?;
    Ok(saved.mark)
}
