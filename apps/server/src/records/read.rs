//! Reads some records by their ID, as they are now or as they were at a version.
use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::{Reading, Record, Somebody, values};
use super::field::{LONGEST_NAME, Made, find as described};
use super::kind::{Field, Fields, Kind, Kinds, Loaded};
use super::lines::Lines;
use super::query::{Each, Valued, each};
use super::runs::{RunOnRecord, RunsOfRecords, said};
use super::save::Replaced;
use super::shape::Shape;
use crate::platform::{Database, Failure, WorkspaceContext, Write, id};

const MOST_READ: usize = 100;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
#[expect(
    clippy::struct_excessive_bools,
    reason = "each says one more thing, on its own"
)]
pub(crate) struct ReadRecords {
    pub(super) workspace: WorkspaceContext,
    /// Of any kinds.
    #[schema(min_items = 1, max_items = 100)]
    ids: Vec<String>,
    /// How each of them was at this version. None for how it is now.
    #[schema(minimum = 1)]
    version: Option<i64>,
    /// Whether the first words of a long text are enough, as in a list. Not together with a version.
    #[serde(default)]
    short: bool,
    /// Whether to say what they are worth now, for a kind that has a value in money.
    #[serde(default)]
    worth: bool,
    /// Whether to say what agents changed on them, for the line on each.
    #[serde(default)]
    runs: bool,
    /// What somebody looks for, or an empty text, to say what the line about a long text is, as in a
    /// list.
    #[serde(default)]
    #[schema(max_length = 200)]
    lines: Option<String>,
    /// Whether to say what goes on without those that are in the trash.
    #[serde(default)]
    stays: bool,
}

#[derive(Debug, Serialize, ToSchema)]
#[schema(as = Records)]
pub(crate) struct Found {
    revision: i64,
    mark: String,
    /// Those that are there or in the trash, in the order of the request. One that is missing was
    /// never here.
    pub(crate) records: Vec<Record>,
    /// What each is worth in the currency of the workspace, by its ID, if somebody asked for it. One
    /// is left out if it has no value, or if nobody knows the rate for its currency.
    #[serde(skip_serializing_if = "Each::is_empty")]
    #[schema(required = false)]
    worth: Each,
    /// What agents changed on these records, if somebody asked for it. Only what a line is still about.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    #[schema(required = false)]
    runs: BTreeMap<String, Vec<RunOnRecord>>,
    /// The lines about these records, by their ID, as in a list.
    #[serde(skip_serializing_if = "Lines::is_empty")]
    #[schema(required = false, value_type = BTreeMap<String, String>)]
    lines: Lines,
    /// How many of each kind go on without a record in the trash that they link to, by its ID, if
    /// somebody asked for it. A deal that is over is not in it.
    #[serde(skip_serializing_if = "Option::is_none")]
    stays: Option<BTreeMap<String, BTreeMap<String, i64>>>,
    /// The records that those link to, as they are now.
    linked: Vec<Record>,
    /// Everybody whom the fields of the records name.
    people: Vec<Somebody>,
}

pub(crate) async fn read(
    db: &Database,
    kinds: Kinds,
    input: &ReadRecords,
    token: &str,
) -> Result<Found, Failure> {
    let ReadRecords { workspace, ids, .. } = input;
    if ids.is_empty()
        || ids.len() > MOST_READ
        || input
            .version
            .is_some_and(|version| version < 1 || input.short || input.lines.is_some())
        || input
            .lines
            .as_ref()
            .is_some_and(|search| search.chars().count() > LONGEST_NAME)
    {
        workspace.allows(db, token, |_| true).await?;
        return Err(Failure::InvalidRequest);
    }
    let ids: Vec<_> = ids.iter().filter_map(|one| id(one)).collect();
    let mut reading = Reading::open(db, workspace, token).await?;
    let at = reading.workspace;
    let mut records = reading.load(kinds, &ids, !input.short).await?;
    if let Some(version) = input.version {
        roll_back(&mut reading.write, at, version, &mut records).await?;
    }
    let records: Vec<_> = ids.iter().filter_map(|id| records.remove(id)).collect();
    let known = records.iter().map(|(_, record)| record.id).collect();
    let shape = Shape::read(reading.write.db(), kinds, at).await?;
    let mut worth = Valued::default();
    if input.worth {
        for kind in kinds {
            let ids = records.iter().filter(|(of, _)| of.name() == kind.name());
            let ids = ids.map(|(_, record)| record.id).collect();
            worth.extend(each(reading.write.db(), at, *kind, ids).await?);
        }
    }
    let mut runs = RunsOfRecords::new();
    if input.runs && input.version.is_none() {
        let ids: Vec<_> = records.iter().map(|(_, record)| record.id).collect();
        runs = reading.runs(kinds, &ids).await?;
    }
    let mut lines = Lines::new();
    if let Some(search) = &input.lines {
        for kind in kinds {
            let ids = records.iter().filter(|(of, _)| of.name() == kind.name());
            let ids: Vec<_> = ids.map(|(_, record)| record.id).collect();
            lines.extend(reading.lines(*kind, &ids, search).await?);
        }
    }
    let stays = if input.stays {
        Some(without(&mut reading, kinds, &records).await?)
    } else {
        None
    };
    let mut all = values(&records);
    all.extend(said(&runs, |id| {
        let mut of = records.iter().filter(|(_, one)| one.id.to_string() == id);
        of.next().map(|(kind, _)| *kind)
    }));
    let mut shown: Vec<_> = records
        .iter()
        .map(|(kind, one)| worth.on(Record::new(&shape, *kind, one)))
        .collect();
    reading.with_names(kinds, &mut shown).await?;
    Ok(Found {
        people: reading.people(&shape, &all).await?,
        linked: reading.linked(kinds, &shape, &all, &known).await?,
        runs,
        lines,
        stays,
        records: shown,
        worth: worth.each,
        revision: reading.revision,
        mark: reading.mark,
    })
}

/// What goes on without those of these that are in the trash. No list says it, because nobody is
/// found by what is in there.
async fn without(
    reading: &mut Reading,
    kinds: Kinds,
    records: &[(&'static dyn Kind, Loaded)],
) -> Result<BTreeMap<String, BTreeMap<String, i64>>, Failure> {
    let mut all = BTreeMap::new();
    for (_, record) in records.iter().filter(|(_, one)| one.trashed_at.is_some()) {
        let mut stay = BTreeMap::new();
        for kind in kinds {
            let db = reading.write.db();
            let count = kind.goes_on_without(db, reading.workspace, record.id);
            stay.insert(kind.name().to_owned(), count.await?);
        }
        all.insert(record.id.to_string(), stay);
    }
    Ok(all)
}

/// Take back what changed since a version, from the newest. The history has what was there before.
async fn roll_back(
    reading: &mut Write,
    workspace: Uuid,
    version: i64,
    records: &mut HashMap<Uuid, (&'static dyn Kind, Loaded)>,
) -> Result<(), Failure> {
    let ids: Vec<_> = records.keys().copied().collect();
    let changes = sqlx::query!(
        r#"SELECT r.record_id, r.version, r.what, r.fields,
            (r.joined_into IS NOT NULL OR (r.stretch IS NOT DISTINCT FROM 0 AND EXISTS (
                SELECT FROM changed_records earlier WHERE earlier.workspace_id=$1
                    AND earlier.record_id=r.record_id AND earlier.revision<r.revision
                    AND earlier.joined_into>r.revision))) AS "intermediate!",
            CASE r.what WHEN 'restored' THEN
            (SELECT moment(c.at) FROM changed_records d JOIN record_changes c
                ON c.workspace_id = $1 AND c.revision = d.revision
                WHERE d.workspace_id = $1 AND d.record_id = r.record_id
                    AND d.revision < r.revision AND d.what = 'deleted'
                ORDER BY d.revision DESC LIMIT 1) END AS trashed_at
        FROM changed_records r
        WHERE r.workspace_id = $1 AND r.record_id = ANY($2) AND r.version >= $3
        ORDER BY r.revision DESC"#,
        workspace,
        &ids,
        version,
    )
    .fetch_all(reading.db())
    .await?;
    for change in changes {
        if change.version == version {
            // Using the words at either end as the base of an edit made in the middle
            // could silently replace lines its writer never saw.
            if change.intermediate {
                records.remove(&change.record_id);
            }
            continue;
        }
        let Some((kind, record)) = records.get_mut(&change.record_id) else {
            continue;
        };
        match &*change.what {
            "deleted" => record.trashed_at = None,
            "restored" => record.trashed_at = change.trashed_at,
            _ => {}
        }
        let replaced: Option<Vec<Replaced>> = change
            .fields
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| Failure::Unavailable)?;
        for one in replaced.unwrap_or_default() {
            put_back(*kind, &mut record.fields, &one);
        }
        record.version = change.version - 1;
        // Nobody kept what is only worked out.
        let kept = |field: &Field| {
            described(kind.fields(), &field.name).is_none_or(|of| of.made != Some(Made::Read))
        };
        record.fields.retain(|field, _| kept(field));
    }
    Ok(())
}

fn put_back(kind: &dyn Kind, fields: &mut Fields, replaced: &Replaced) {
    let of = described(kind.fields(), &replaced.field).filter(|of| of.most.is_some());
    let place = |value: &Value| match of {
        Some(of) => Some(of.read(kind.fields(), value).ok()?.0),
        // It has only one, whatever that says. Its option may be gone by now.
        None => Some(Field {
            name: replaced.field.clone().into(),
            key: String::new(),
        }),
    };
    if let Some(field) = replaced.after.as_ref().and_then(place) {
        fields.remove(&field);
    }
    if let Some((field, value)) = replaced.before.as_ref().and_then(|v| Some((place(v)?, v))) {
        fields.insert(field, value.clone());
    }
}
