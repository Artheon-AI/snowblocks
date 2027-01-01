//! Finds what is left to a person before somebody is erased. What names them for sure goes by itself,
//! and a first or a last name alone may be anybody's.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use snowblocks_actions::document;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::Reading;
use super::kind::{Kind, Kinds, Loaded};
use super::shape::Shape;
use super::traces::{Traces, known};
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
    #[serde(rename = "mentions")]
    passages: Vec<Mention>,
    count: usize,
    /// Records that would be erased with the requested ones, by kind.
    along: BTreeMap<String, usize>,
    /// Uploads that also belong to other records. A person should check their contents.
    shared: Vec<SharedUpload>,
    /// Stands for exactly what would go and which uploads would stay. Whoever gives it to
    /// `eraseRecords` as `saw` erases nothing else.
    goes: String,
}

#[derive(Debug, Serialize, ToSchema)]
struct SharedUpload {
    #[schema(value_type=String)]
    id: Uuid,
    name: String,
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
    let mut reading = Reading::open(db, workspace, token).await?;
    let at = reading.workspace;
    let role = sqlx::query_scalar!(
        r#"SELECT role AS "role: Role" FROM memberships WHERE workspace_id=$1 AND id=$2"#,
        at,
        id(&workspace.membership_id)
    )
    .fetch_optional(reading.write.db())
    .await?;
    if !role.is_some_and(Role::manages) {
        return Err(Failure::Forbidden);
    }
    let ids: Option<Vec<_>> = input.ids.iter().map(|one| id(one)).collect();
    let ids = ids
        .filter(|ids| (1..=MOST).contains(&ids.len()))
        .ok_or(Failure::InvalidRequest)?;
    let shape = Shape::read(reading.write.db(), kinds, at).await?;
    let mut people = HashMap::new();
    let mut gone = HashSet::new();
    let mut along = BTreeMap::new();
    let mut shared = Vec::new();
    let mut found = Vec::new();
    let mut count = 0;
    for kind in kinds {
        let mut these = kind.load(reading.write.db(), at, &ids).await?;
        these.retain(|one| one.trashed_at.is_some());
        gone.extend(these.iter().map(|one| one.id));
        if let Some(person) = kind.person()
            && !these.is_empty()
        {
            people.extend(
                known(
                    reading.write.db(),
                    at,
                    (*kind, &person),
                    shape.of(*kind),
                    &these,
                )
                .await?,
            );
        }
    }
    let who: Vec<_> = people.keys().copied().collect();
    for kind in kinds {
        if let Some(field) = kind.about() {
            let ids: Vec<_> = gone.iter().copied().collect();
            let linked = kind.left_by(reading.write.db(), at, &ids).await?;
            let mut count = 0;
            for record in kind.summary(reading.write.db(), at, &linked).await? {
                if gone.contains(&record.id) {
                    continue;
                }
                if super::save::only_about(&record, field, &gone) {
                    count += 1;
                    gone.insert(record.id);
                } else if kind.needs_upload() {
                    shared.push(SharedUpload {
                        id: record.id,
                        name: kind.title(&record.fields),
                    });
                }
            }
            along.insert(kind.name().to_owned(), count);
        }
        if who.is_empty() {
            continue;
        }
        let mut about: HashMap<_, Vec<_>> = HashMap::new();
        for (record, person) in kind.once_about(reading.write.db(), at, &who).await? {
            if !gone.contains(&record) {
                about.entry(record).or_default().extend(people.get(&person));
            }
        }
        let ids: Vec<_> = about.keys().copied().collect();
        for batch in ids.chunks(250) {
            for record in kind.load(reading.write.db(), at, batch).await? {
                count += in_record(*kind, &record, &shape, &about[&record.id], &mut found);
                if found.len() > MOST_LISTED * 2 {
                    first(&mut found);
                }
            }
        }
    }
    shared.sort_by(|a, b| (&a.name, a.id).cmp(&(&b.name, b.id)));
    first(&mut found);
    Ok(Mentions {
        passages: found,
        count,
        along,
        goes: super::save::what_goes(gone, shared.iter().map(|one| one.id)),
        shared,
    })
}

fn first(found: &mut Vec<Mention>) {
    found.sort_by(|a, b| (a.trashed, &a.name, a.id).cmp(&(b.trashed, &b.name, b.id)));
    found.truncate(MOST_LISTED);
}

fn in_record(
    kind: &dyn Kind,
    record: &Loaded,
    shape: &Shape,
    people: &[&Traces],
    found: &mut Vec<Mention>,
) -> usize {
    let mut count = 0;
    for of in shape.of(kind).iter().filter(|of| of.is_typed()) {
        let Some(text) = record
            .fields
            .get(&of.field(String::new()))
            .and_then(Value::as_str)
        else {
            continue;
        };
        let plain;
        let text = if of.document {
            plain = document::words(&document::read(text)).search;
            &plain
        } else {
            text
        };
        let mut places: Vec<_> = people.iter().flat_map(|one| one.uncertain(text)).collect();
        places.sort_by_key(|r| r.start);
        places.dedup();
        let mut groups: Vec<Range<usize>> = Vec::new();
        for place in places {
            if let Some(group) = groups.last_mut()
                && text[group.start..place.end].chars().take(81).count() <= 80
            {
                group.end = place.end;
            } else {
                groups.push(place);
            }
        }
        count += groups.len();
        for group in groups.into_iter().take(MOST_LISTED) {
            let part = passage(text, group);
            let mut words: Vec<_> = people.iter().flat_map(|one| one.alone(&part)).collect();
            words.sort();
            words.dedup();
            found.push(Mention {
                kind: kind.name().to_owned(),
                id: record.id,
                name: kind.title(&record.fields),
                trashed: record.trashed_at.is_some(),
                field: of.key.to_string(),
                text: part,
                words,
            });
        }
    }
    count
}

fn passage(text: &str, range: Range<usize>) -> String {
    let start = text[..range.start]
        .char_indices()
        .rev()
        .nth(47)
        .map_or(0, |(i, _)| i);
    let end = text[range.end..]
        .char_indices()
        .nth(48)
        .map_or(text.len(), |(i, _)| range.end + i);
    let mut part: String = text[start..end].chars().take(176).collect();
    if start != 0 {
        part.insert(0, '…');
    }
    if end != text.len() {
        part.push('…');
    }
    part
}
