//! Whom the records of a kind can be about, for whoever wants to see only those about one: first
//! the ones that have some, then all others.
use std::collections::HashSet;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::{Reading, Record, Somebody, values};
use super::field::{Description, find as described};
use super::kind::{Kind, Kinds, Loaded, find};
use super::query::{Asked, OnBoard, Query};
use super::shape::Shape;
use crate::platform::{Database, Failure, WorkspaceContext};

/// So many are enough to choose from. Whoever needs another one types its name.
const MOST: usize = 60;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct FindSubjects {
    pub(super) workspace: WorkspaceContext,
    /// The kind that is about others, such as `note`.
    kind: String,
    /// Words that all have to be in what they are found by, as in a list.
    #[serde(default)]
    #[schema(max_length = 200)]
    search: Option<String>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = RecordSubjects)]
pub(crate) struct Subjects {
    revision: i64,
    mark: String,
    /// How many of these have something, a company also through its contacts and deals. They come
    /// first.
    having: usize,
    /// Up to 60, the ones with something and the others each by name, whatever kind they are.
    records: Vec<Record>,
    /// The records that those link to.
    linked: Vec<Record>,
    /// Everybody whom the fields of the records name.
    people: Vec<Somebody>,
}

pub(super) async fn subjects(
    db: &Database,
    kinds: Kinds,
    input: &FindSubjects,
    token: &str,
) -> Result<Subjects, Failure> {
    let mut reading = Reading::open(db, &input.workspace, token).await?;
    let kind = find(kinds, &input.kind).ok_or(Failure::InvalidRequest)?;
    let about = kind.about().ok_or(Failure::InvalidRequest)?;
    let link = described(kind.fields(), about).and_then(Description::link);
    let link = link.ok_or(Failure::InvalidRequest)?;
    let workspace = reading.workspace;
    let shape = Shape::read(reading.write.db(), kinds, workspace).await?;
    let having = kind.subjects(reading.write.db(), workspace).await?;
    let is_having: HashSet<_> = having.iter().copied().collect();
    let mut records: Vec<(&'static dyn Kind, Loaded)> = Vec::new();
    for name in link.kinds() {
        let of = find(kinds, name).ok_or(Failure::Unavailable)?;
        let asked = |among| Asked {
            search: input.search.as_deref(),
            named: None,
            shown: &[],
            time_zone: None,
            sort: &[],
            conditions: &[],
            any: &[],
            trash: false,
            by: None,
            board: OnBoard {
                among,
                ..OnBoard::default()
            },
        };
        let db = reading.write.db();
        let fields = (of, shape.of(of));
        let first = Query::read(db, workspace, fields, asked(Some(&having))).await?;
        let first = first.ids(db, workspace, None, limit(MOST)?).await?.rows;
        let others = if first.len() < MOST {
            // Not more of them than these can stand before the ones without anything.
            let all = Query::read(db, workspace, fields, asked(None)).await?;
            let most = limit(MOST + is_having.len())?;
            all.ids(db, workspace, None, most).await?.rows
        } else {
            Vec::new()
        };
        let others = others.into_iter().filter(|id| !is_having.contains(id));
        let ids: Vec<Uuid> = first.into_iter().chain(others.take(MOST)).collect();
        let loaded = of.summary(db, workspace, &ids).await?;
        records.extend(loaded.into_iter().map(|record| (of, record)));
    }
    let (ids, names): (Vec<_>, Vec<_>) = records
        .iter()
        .map(|(kind, record)| (record.id, kind.title(&record.fields)))
        .unzip();
    let order = sqlx::query_scalar!(
        r#"SELECT o.id AS "id!" FROM unnest($1::uuid[], $2::text[]) o (id, name)
        ORDER BY o.id = ANY($3) DESC, o.name COLLATE neutral, o.id LIMIT $4"#,
        &ids,
        &names,
        &having,
        limit(MOST)?,
    )
    .fetch_all(reading.write.db())
    .await?;
    let place = |id: Uuid| order.iter().position(|one| *one == id);
    records.retain(|(_, record)| place(record.id).is_some());
    records.sort_by_key(|(_, record)| place(record.id));
    let known = order.iter().copied().collect();
    let all = values(&records);
    Ok(Subjects {
        having: order.iter().filter(|id| is_having.contains(id)).count(),
        people: reading.people(&shape, &all).await?,
        linked: reading.linked(kinds, &shape, &all, &known).await?,
        records: records
            .iter()
            .map(|(kind, one)| Record::new(&shape, *kind, one))
            .collect(),
        revision: reading.revision,
        mark: reading.mark,
    })
}

fn limit(most: usize) -> Result<i64, Failure> {
    i64::try_from(most).map_err(|_| Failure::Unavailable)
}
