//! Optional examples for a team trying its own fields. Only in Tidewell,
//! leaving the ordinary seed with no fields of its own.
use std::collections::BTreeMap;

use clap::Command;
use serde::Deserialize;
use serde_json::{Value, json};
use snowblocks_cli::{App, Outcome, Problem, once};
use snowblocks_server::api::Workspace;

use super::{
    Seed,
    choices::Choices,
    past::Past,
    people::TIDEWELL,
    records::{change, edited, save},
};
use crate::ours::Ours;

pub(crate) const NAME: &str = "seed-fields";
const PERSON: &str = "nora";
const FIELDS: &[(&str, &str, &[&str])] = &[
    ("Tier", "choice", &["Gold", "Silver"]),
    ("Fleet size", "number", &[]),
    ("Budget", "money", &[]),
    ("Renews on", "date", &[]),
    ("Markets", "several", &["Nordics", "DACH", "Benelux"]),
    ("Strategic", "yes_no", &[]),
    ("Careers page", "link", &[]),
    ("Sponsor", "person", &[]),
    ("Fit", "rating", &[]),
    ("Nickname", "text", &[]),
];

pub(crate) fn command() -> Command {
    Command::new(NAME).about(
        "Adds examples of all ten field types to the companies of Tidewell after a fresh start.",
    )
}

pub(crate) async fn run(app: &App<'_>, ours: &Ours) -> Result<Outcome, Problem> {
    let mut seed = Seed::new(app, ours, String::new());
    Ok(match fill(&mut seed).await {
        Ok(answer) => Outcome::Done(answer),
        Err(outcome) => outcome,
    })
}

#[derive(Deserialize)]
struct Directory {
    workspaces: Vec<Workspace>,
}

fn missing() -> Outcome {
    Outcome::NotRun(Problem::new(
        "no_examples",
        "The example companies of Tidewell are missing.",
        "Start with just fresh.",
    ))
}

async fn fill(seed: &mut Seed<'_>) -> Result<Value, Outcome> {
    let asked = json!({"actor":seed.actor(PERSON).await?});
    let there: Directory = seed.call("listWorkspaces", Some(PERSON), &asked).await?;
    let place = there
        .workspaces
        .into_iter()
        .find(|one| one.name == TIDEWELL)
        .ok_or_else(missing)?;
    let day = Past::of(&place)?.day(15)?;
    seed.places.insert((PERSON, TIDEWELL), place);
    let workspace = seed.within(PERSON, TIDEWELL).await?;
    let query = json!({"workspace":workspace,"kind":"company"});
    let fields: Value = seed.call("describeFields", Some(PERSON), &query).await?;
    if fields["fields"]
        .as_array()
        .into_iter()
        .flatten()
        .any(|f| f["own_type"].is_string())
    {
        return Ok(
            json!({"changed":false,"message":"Tidewell already has company fields of its own."}),
        );
    }
    let companies: Value = seed.call("listRecords", Some(PERSON), &query).await?;
    let id = |name: &str| {
        companies["records"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|one| one["name"] == name)
            .and_then(|one| one["id"].as_str())
            .ok_or_else(missing)
    };
    let kestrel = id("Kestrel Payments")?;
    let lumen = id("Lumen & Rye")?;
    let mut keys = BTreeMap::new();
    for &(name, of, options) in FIELDS {
        let options: Vec<_> = options.iter().map(|name| json!({"name":name})).collect();
        let add = json!({"workspace":workspace,"operation_id":once()?,"kind":"company",
            "add":{"name":name,"type":of,"options":options}});
        let answer: Value = seed.call("changeField", Some(PERSON), &add).await?;
        keys.insert(
            name,
            answer["field"]["key"]
                .as_str()
                .ok_or_else(missing)?
                .to_owned(),
        );
    }
    let choices = Choices::read(seed, PERSON, TIDEWELL).await?;
    let value = |name: &str, want: Value| change(&keys[name], None, Some(want));
    let choice = |name: &str, option: &str| {
        choices
            .id("company", &keys[name], option)
            .map(|id| value(name, id))
    };
    let first = vec![
        choice("Tier", "Gold")?,
        value("Fleet size", json!(1250.5)),
        value("Budget", json!({"once":"12000"})),
        value("Renews on", day.into()),
        choice("Markets", "Nordics")?,
        choice("Markets", "DACH")?,
        value("Careers page", "https://kestrel.example/jobs/".into()),
        value("Sponsor", json!(workspace.actor.account_id)),
        value("Fit", json!(4)),
        value("Nickname", "The hawks".into()),
    ];
    let second = vec![
        choice("Tier", "Silver")?,
        value("Fleet size", json!(12)),
        value("Strategic", true.into()),
    ];
    let records = vec![
        edited("company", kestrel, first),
        edited("company", lumen, second),
    ];
    let change = save(seed, PERSON, TIDEWELL, records).await?;
    Ok(json!({"changed":true,"fields":keys,"change":change}))
}
