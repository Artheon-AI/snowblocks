//! Find the records of an edit as its writer read them.
use std::collections::{BTreeMap, HashMap, HashSet};

use serde_json::{Map, Value};

use super::{Names, PART, about, all, read};
use crate::outcome::{Outcome, Problem};
use crate::record::{KINDS, find};
use crate::text;
use crate::work::{Place, Work};

/// The same with the ID of each record that somebody gave by its name, its address or its link.
pub(super) async fn meant(
    work: &mut Work<'_>,
    place: &Place,
    given: &[Value],
) -> Result<Vec<Value>, Outcome> {
    let mut seen = HashSet::new();
    let mut meant = Vec::new();
    let mut names = Names::new(place);
    for (at, one) in given.iter().enumerate() {
        let wanted = text(&one["id"]);
        let mut id = find::found(work, place, KINDS, wanted).await;
        // A deal without a name is called like its company, and only one of them has a stage.
        if let Err(Outcome::NotRun(problem)) = &id
            && problem.error == "ambiguous_name"
        {
            let kinds = saying(work, &mut names, one).await?;
            if !kinds.is_empty() && kinds.len() < KINDS.len() {
                id = find::found(work, place, &kinds, wanted).await;
            }
        }
        let (id, _) = id.map_err(|outcome| about(outcome, at, given))?;
        if !seen.insert(id.clone()) {
            return Err(about(twice().into(), at, given));
        }
        let mut one = one.clone();
        one["id"] = id.into();
        meant.push(one);
    }
    Ok(meant)
}

/// The kinds that have all fields of this edit.
async fn saying(
    work: &mut Work<'_>,
    names: &mut Names<'_>,
    edit: &Value,
) -> Result<Vec<&'static str>, Outcome> {
    let parts = ["set", "add", "remove"].into_iter();
    let parts = parts.filter_map(|part| edit[part].as_object());
    let fields: Vec<_> = parts.flat_map(Map::keys).collect();
    let mut kinds = Vec::new();
    for kind in KINDS {
        names.describe(work, kind).await?;
        let has = |key: &&String| {
            *key == "name" || names.adds(kind, key).is_some() || names.known(kind, key).is_ok()
        };
        if fields.iter().all(has) {
            kinds.push(*kind);
        }
    }
    Ok(kinds)
}

fn twice() -> Problem {
    let next = "Name each record once, with at least one field.";
    Problem::new("usage", "The same record is there twice.", next)
}

/// Each record as it was when somebody decided to change it.
pub(super) async fn decided_from(
    work: &mut Work<'_>,
    place: &Place,
    names: &mut Names<'_>,
    given: &[Value],
) -> Result<HashMap<String, Value>, Outcome> {
    let mut versions: BTreeMap<Option<u64>, Vec<&Value>> = BTreeMap::new();
    for one in given {
        let version = one["version"].as_u64();
        versions.entry(version).or_default().push(&one["id"]);
    }
    let mut before = HashMap::new();
    for (version, ids) in versions {
        for ids in ids.chunks(PART) {
            let found = read(work, place, ids, version).await?;
            names.learn(&found);
            if version.is_some() && all(&found["records"]).len() != ids.len() {
                return Err(Problem::new(
                    "no_version",
                    "This version is unavailable, so nothing was saved.",
                    work.said("Read the current version with {record show}."),
                )
                .into());
            }
            for one in all(&found["records"]) {
                // The instance gives the last one before it, and nobody can have read this one.
                if version.is_some_and(|version| one["version"].as_u64() < Some(version)) {
                    let message = "This record has no such version, so nothing was saved.";
                    let next = work.said("Look at it with {record show}, which has its version.");
                    let problem = Problem::new("no_version", message, next);
                    return Err(problem.with("id", one["id"].clone()).into());
                }
                before.insert(text(&one["id"]).to_owned(), one.clone());
            }
        }
    }
    Ok(before)
}
