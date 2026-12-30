//! Finds what is left to a person before somebody is erased. What names them for sure goes by itself,
//! and a first or a last name alone may be anybody's.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::Reading;
use super::kind::{Kind, Kinds, Loaded};
use super::shape::Shape;
use super::traces::known;
use crate::platform::{Database, Failure, Role, WorkspaceContext, id};

const MOST: usize = 500;
/// Nobody corrects more than these before they go on. `count` says how many there are.
const MOST_LISTED: usize = 50;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct FindMentions {
    pub(super) workspace: WorkspaceContext,
    /// Of any kinds. What is not in the trash is passed over.
    #[schema(min_items = 1, max_items = 500)]
    ids: Vec<String>,
}

/// The texts that would still have a part of a name.
#[derive(Debug, Serialize, ToSchema)]
pub(crate) struct Mentions {
    /// The first 50.
    mentions: Vec<Mention>,
    count: usize,
}

/// A text of a record that stays.
#[derive(Debug, Serialize, ToSchema)]
struct Mention {
    kind: String,
    #[schema(value_type = String)]
    id: Uuid,
    /// What the record is called.
    name: String,
    trashed: bool,
    /// The key of the field that says it.
    field: String,
    text: String,
    /// The words in it that may name somebody who is erased, as they stand there.
    words: Vec<String>,
}

pub(crate) async fn find(
    db: &Database,
    kinds: Kinds,
    input: &FindMentions,
    token: &str,
) -> Result<Mentions, Failure> {
    let workspace = &input.workspace;
    workspace.allows(db, token, Role::manages).await?;
    let ids: Option<Vec<_>> = input.ids.iter().map(|one| id(one)).collect();
    let ids = ids
        .filter(|ids| (1..=MOST).contains(&ids.len()))
        .ok_or(Failure::InvalidRequest)?;
    let mut reading = Reading::open(db, workspace, token).await?;
    let at = reading.workspace;
    let shape = Shape::read(reading.write.db(), kinds, at).await?;
    let mut found = Vec::new();
    for of in kinds {
        let Some(person) = of.person() else {
            continue;
        };
        let mut these = of.load(reading.write.db(), at, &ids).await?;
        these.retain(|one| one.trashed_at.is_some());
        if these.is_empty() {
            continue;
        }
        let who = (*of, &person);
        let people = known(reading.write.db(), at, who, shape.of(*of), &these).await?;
        let who: Vec<_> = people.keys().copied().collect();
        for kind in kinds {
            let about = kind.once_about(reading.write.db(), at, &who).await?;
            let records: Vec<_> = about.iter().map(|(record, _)| *record).collect();
            // What goes as well is no text to correct.
            let mut records = kind.load(reading.write.db(), at, &records).await?;
            records.retain(|one| one.trashed_at.is_none() || !ids.contains(&one.id));
            for record in &records {
                let of = about.iter().filter(|(id, _)| *id == record.id);
                let people: Vec<_> = of.filter_map(|(_, person)| people.get(person)).collect();
                found.extend(in_record(*kind, record, &shape, |text| {
                    let mut words: Vec<_> = people.iter().flat_map(|one| one.alone(text)).collect();
                    words.sort();
                    words.dedup();
                    words
                }));
            }
        }
    }
    // What people work with comes before what is in the trash.
    found.sort_by(|a, b| (a.trashed, &a.name, a.id).cmp(&(b.trashed, &b.name, b.id)));
    let count = found.len();
    found.truncate(MOST_LISTED);
    Ok(Mentions {
        mentions: found,
        count,
    })
}

fn in_record(
    kind: &dyn Kind,
    record: &Loaded,
    shape: &Shape,
    words: impl Fn(&str) -> Vec<String>,
) -> Vec<Mention> {
    let typed = shape.of(kind).iter().filter(|of| of.is_typed());
    let said = typed.filter_map(|of| {
        let text = record
            .fields
            .get(&of.field(String::new()))
            .and_then(Value::as_str)?;
        let words = words(text);
        (!words.is_empty()).then(|| Mention {
            kind: kind.name().to_owned(),
            id: record.id,
            name: kind.title(&record.fields),
            trashed: record.trashed_at.is_some(),
            field: of.key.to_string(),
            text: text.to_owned(),
            words,
        })
    });
    said.collect()
}
