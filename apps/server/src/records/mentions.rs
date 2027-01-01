//! Finds what is left to a person before somebody is erased. What names them for sure goes by itself,
//! and a first or a last name alone may be anybody's.
use futures_util::TryStreamExt as _;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use snowblocks_actions::document::Said;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ops::Range;
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::Reading;
use super::kind::{Kind, Kinds, Loaded};
use super::shape::Shape;
use super::traces::{Identifiers, Traces, known};
use crate::platform::{Database, Failure, Role, WorkspaceContext, id};

pub(crate) struct Passage {
    pub(crate) id: Uuid,
    pub(crate) name: String,
    pub(crate) trashed: bool,
    pub(crate) heading: Option<&'static str>,
    pub(crate) body: Option<(&'static str, Said)>,
    /// A link has a text only while both ends stay.
    pub(crate) requires: Option<Uuid>,
}

pub(crate) type Passages =
    for<'a> fn(
        &'a mut sqlx::PgConnection,
        Uuid,
        &'a [String],
    ) -> futures_util::stream::BoxStream<'a, Result<Passage, sqlx::Error>>;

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

/// The texts that a person should check before erasing.
#[derive(Debug, Serialize, ToSchema)]
pub(crate) struct Mentions {
    /// The first 50.
    #[serde(rename = "mentions")]
    passages: Vec<Mention>,
    count: usize,
    /// Full names, email addresses, phone numbers and profile links in unrelated texts. These stay.
    elsewhere: Elsewhere,
    /// Records that would be erased with the requested ones, by kind.
    along: BTreeMap<String, usize>,
    /// Uploads that also belong to other records. A person should check their contents.
    shared: Vec<SharedUpload>,
    /// Stands for exactly what would go and which uploads would stay. Whoever gives it to
    /// `eraseRecords` as `saw` erases nothing else.
    goes: String,
}

#[derive(Debug, Default, Serialize, ToSchema)]
#[schema(as = MentionsElsewhere)]
struct Elsewhere {
    /// The first 50 passages, in the same order as the first group.
    mentions: Vec<Mention>,
    count: usize,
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
    /// What stays, in order, without overlap. Offsets count Unicode scalar values in
    /// `text`, including a leading ellipsis.
    #[schema(min_items = 1)]
    marks: Vec<MentionMark>,
}

#[derive(Debug, Serialize, ToSchema)]
struct MentionMark {
    from: usize,
    /// The first character after the mark.
    to: usize,
}

impl FindMentions {
    async fn open(&self, db: &Database, token: &str) -> Result<(Reading, Vec<Uuid>), Failure> {
        let workspace = &self.workspace;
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
        let ids: Option<Vec<_>> = self.ids.iter().map(|one| id(one)).collect();
        let ids = ids
            .filter(|ids| (1..=MOST).contains(&ids.len()))
            .ok_or(Failure::InvalidRequest)?;
        Ok((reading, ids))
    }
}

pub(crate) async fn find(
    db: &Database,
    kinds: Kinds,
    input: &FindMentions,
    token: &str,
) -> Result<Mentions, Failure> {
    let (mut reading, ids) = input.open(db, token).await?;
    let at = reading.workspace;
    let db = reading.write.db();
    let shape = Shape::read(db, kinds, at).await?;
    let mut people = HashMap::new();
    let mut gone = HashSet::new();
    let mut along = BTreeMap::new();
    let mut shared = Vec::new();
    let mut found = Vec::new();
    let mut count = 0;
    for kind in kinds {
        let mut these = kind.load(db, at, &ids).await?;
        these.retain(|one| one.trashed_at.is_some());
        gone.extend(these.iter().map(|one| one.id));
        if let Some(person) = kind.person()
            && !these.is_empty()
        {
            people.extend(known(db, at, (*kind, &person), shape.of(*kind), &these).await?);
        }
    }
    let details = Identifiers::of(&people);
    let mut elsewhere = Elsewhere::default();
    let who: Vec<_> = people.keys().copied().collect();
    for kind in kinds {
        if let Some(field) = kind.about() {
            let ids: Vec<_> = gone.iter().copied().collect();
            let linked = kind.left_by(db, at, &ids).await?;
            let mut count = 0;
            for record in kind.summary(db, at, &linked).await? {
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
        for (record, person) in kind.once_about(db, at, &who).await? {
            if !gone.contains(&record) {
                about.entry(record).or_default().push(person);
            }
        }
        let ids: Vec<_> = about.keys().copied().collect();
        for batch in ids.chunks(250) {
            for record in kind.load(db, at, batch).await? {
                let these: Vec<_> = about[&record.id]
                    .iter()
                    .filter_map(|id| people.get(id))
                    .collect();
                count += in_record(*kind, &record, &shape, &these, &mut found);
                if found.len() > MOST_LISTED * 2 {
                    first(&mut found);
                }
            }
        }
        if !details.is_empty()
            && let Some(passages) = kind.passages()
        {
            let mut rows = passages(db, at, &details.patterns);
            while let Some(row) = rows.try_next().await? {
                // A buffered row can be ready without yielding. Give other requests
                // and the timeout a turn even during a long scan.
                crate::platform::consume_budget().await;
                if gone.contains(&row.id) || row.requires.is_some_and(|id| gone.contains(&id)) {
                    continue;
                }
                let skip = about.get(&row.id).map_or(&[][..], Vec::as_slice);
                elsewhere.look(*kind, &row, &details, skip);
            }
        }
    }
    first(&mut elsewhere.mentions);
    shared.sort_by(|a, b| (&a.name, a.id).cmp(&(&b.name, b.id)));
    first(&mut found);
    Ok(Mentions {
        passages: found,
        count,
        elsewhere,
        along,
        goes: super::save::what_goes(gone, shared.iter().map(|one| one.id)),
        shared,
    })
}

impl Elsewhere {
    fn look(&mut self, kind: &dyn Kind, row: &Passage, details: &Identifiers<'_>, skip: &[Uuid]) {
        let mut add = |field: &str, text: &str, places: &[Range<usize>]| {
            for group in groups(text, places) {
                self.count += 1;
                // Once we have the first fifty, a later record can only increase the count.
                if self.mentions.len() >= MOST_LISTED
                    && (row.trashed, &row.name, row.id) >= self.mentions[MOST_LISTED - 1].order()
                {
                    continue;
                }
                let (text, marks) = passage(text, group);
                self.mentions.push(Mention {
                    kind: kind.name().to_owned(),
                    id: row.id,
                    name: row.name.clone(),
                    trashed: row.trashed,
                    field: field.to_owned(),
                    text,
                    marks,
                });
                if self.mentions.len() >= MOST_LISTED {
                    first(&mut self.mentions);
                }
            }
        };
        if let Some(field) = row.heading {
            add(
                field,
                &row.name,
                &details.find(&row.name, skip, kind.needs_upload()),
            );
        }
        if let Some((field, body)) = &row.body {
            for (text, places) in body.find(|text| details.find(text, skip, false)) {
                add(field, text, &places);
            }
        }
    }
}

impl Mention {
    fn order(&self) -> (bool, &String, Uuid) {
        (self.trashed, &self.name, self.id)
    }
}

fn first(found: &mut Vec<Mention>) {
    found.sort_by(|a, b| a.order().cmp(&b.order()));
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
        let said = if of.document {
            Said::document(text)
        } else {
            Said::plain(text.to_owned())
        };
        let found_in = said.find(|text| {
            if kind.needs_upload() {
                Traces::in_name(text, people).uncertain
            } else {
                Traces::uncertain(text, people)
            }
        });
        let all = found_in
            .iter()
            .flat_map(|(text, places)| groups(text, places).map(|group| (*text, group)));
        for (i, (text, group)) in all.enumerate() {
            count += 1;
            if i >= MOST_LISTED {
                continue;
            }
            let (text, marks) = passage(text, group);
            found.push(Mention {
                kind: kind.name().to_owned(),
                id: record.id,
                name: kind.title(&record.fields),
                trashed: record.trashed_at.is_some(),
                field: of.key.to_string(),
                text,
                marks,
            });
        }
    }
    count
}

/// Nearby words share a passage. Measure in characters, while keeping byte offsets
/// into the original so the list can quote exactly what somebody typed.
fn groups<'a>(
    text: &'a str,
    mut places: &'a [Range<usize>],
) -> impl Iterator<Item = &'a [Range<usize>]> {
    std::iter::from_fn(move || {
        let first = places.first()?;
        let nearby = places[1..]
            .iter()
            .take_while(|r| text[first.start..r.end].chars().take(81).count() <= 80)
            .count();
        let (group, rest) = places.split_at(1 + nearby);
        places = rest;
        Some(group)
    })
}

/// Keep the entire match, even for an unusually long name. A cut through a name
/// in the surrounding text must never turn it into a first name by itself.
fn passage(text: &str, group: &[Range<usize>]) -> (String, Vec<MentionMark>) {
    let start = text[..group[0].start]
        .char_indices()
        .rev()
        .nth(47)
        .map_or(0, |(i, _)| i);
    let mut at = start;
    let mut offset = usize::from(start != 0);
    let mut marks: Vec<MentionMark> = Vec::new();
    for place in group {
        if place.end <= at {
            continue;
        }
        let next = offset + text[at..place.end].chars().count();
        if let Some(last) = marks.last_mut().filter(|_| place.start < at) {
            last.to = next;
        } else {
            let from = offset + text[at..place.start].chars().count();
            marks.push(MentionMark { from, to: next });
        }
        at = place.end;
        offset = next;
    }
    let end = text[at..]
        .char_indices()
        .nth(48)
        .map_or(text.len(), |(i, _)| at + i);
    let mut part = text[start..end].to_owned();
    if start != 0 {
        part.insert(0, '…');
    }
    if end != text.len() {
        part.push('…');
    }
    (part, marks)
}
