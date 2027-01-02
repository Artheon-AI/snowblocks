//! What an undo left as it was: remembered with each change that it takes back, and told at the end.
use serde::Serialize;
use serde_json::Value;
use sqlx::types::Json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::super::options::{self, KEPT, Returned};
use super::super::read::identity_of;
use super::super::request::Holder;
use super::super::whose::who_has;
use super::super::{Kept, Read, Stays, Undoes, What};
use super::Undone;
use crate::platform::{Failure, Write};
use crate::records::answer::{Reading, Record, Said};
use crate::records::kind::{Kind, Kinds, Loaded, find};
use crate::records::options::{ChangedOption, OptionName};
use crate::records::own::ShapeChange;
use crate::records::shape::Shape;

/// So many of those that stayed are in an answer.
const FEW: i64 = 20;

#[derive(Debug, Serialize, ToSchema)]
#[schema(as = StayedField)]
pub(super) struct Stayed {
    /// Such as `contact`, or `option` or `field` for a change to the shape.
    kind: String,
    #[schema(value_type = String)]
    id: Uuid,
    /// None if it is about the whole record.
    field: Option<String>,
    /// What the undo wanted there. None if it wanted nothing there.
    want: Option<Value>,
    /// What is there now.
    now: Option<Value>,
    because: Stays,
    #[serde(skip_serializing_if = "Option::is_none")]
    why: Option<String>,
    /// Who has the address now.
    has: Option<Holder>,
    /// The current name for a change to the field itself.
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    /// Which option it is.
    #[serde(skip_serializing_if = "Option::is_none")]
    option: Option<OptionName>,
}

/// Remember what stayed, for the answer. What an older change of the same run could put back after
/// all is no longer in it.
pub(super) async fn keep(
    write: &mut Write,
    workspace: Uuid,
    undoes: &Undoes,
    (read, returned): (&[Read<'_>], &Returned),
) -> Result<(), Failure> {
    let option = |id: Uuid, field: &str, want: Option<&Value>, because: Option<Stays>| {
        serde_json::json!({
            "kind": KEPT, "id": id, "field": field, "key": "", "want": want, "because": because,
        })
    };
    let fits = returned.fits.iter();
    let mut rows: Vec<_> = fits
        .map(|(id, field)| option(*id, field, None, None))
        .collect();
    let kept = returned.kept.iter();
    rows.extend(
        kept.map(|(id, field, want, because)| option(*id, field, want.as_ref(), Some(*because))),
    );
    rows.extend_from_slice(&returned.field_rows);
    for one in read {
        let row = |field: Option<&Kept>, name: &str, key: &str| {
            serde_json::json!({
                "kind": one.asked.kind.name(), "id": one.asked.id, "field": name, "key": key,
                "want": field.and_then(|kept| kept.want.as_ref()),
                "because": field.map(|kept| kept.because),
            })
        };
        if let What::Change(edits, _) = &one.what {
            let fits = edits.iter();
            let fits = fits.filter(|edit| {
                one.kept
                    .iter()
                    .all(|kept| kept.field.as_ref() != Some(&edit.field))
            });
            rows.extend(fits.map(|edit| row(None, &edit.field.name, &edit.field.key)));
        }
        if one.kept.iter().all(|kept| kept.field.is_some()) {
            rows.push(row(None, "", ""));
        }
        rows.extend(one.kept.iter().map(|kept| match &kept.field {
            Some(field) => row(Some(kept), &field.name, &field.key),
            None => row(Some(kept), "", ""),
        }));
    }
    if rows.is_empty() {
        return Ok(());
    }
    sqlx::query!(
        "WITH given AS (SELECT * FROM jsonb_to_recordset($3)
                AS g (kind text, id uuid, field text, key text, want jsonb, because text)),
            fits AS (DELETE FROM record_undo_kept k USING given g
                WHERE k.workspace_id = $1 AND k.run = $2 AND k.record_id = g.id
                    AND k.field = g.field AND k.key = g.key AND g.because IS NULL)
        INSERT INTO record_undo_kept
            AS k (workspace_id, run, kind, record_id, field, key, want, because, changes)
        SELECT $1, $2, g.kind, g.id, g.field, g.key,
            CASE WHEN g.field NOT LIKE 'own.%' OR f.id IS NOT NULL THEN g.want END,
            CASE WHEN g.field LIKE 'own.%' AND f.id IS NULL THEN 'erased'
                WHEN f.removed_at IS NOT NULL THEN 'trashed' ELSE g.because END, ARRAY[$4::bigint]
        FROM given g LEFT JOIN record_fields f ON f.workspace_id=$1 AND f.key=g.field
            AND NOT f.erasing AND (f.removed_at IS NULL OR f.removed_at > now() - interval '30 days')
        WHERE g.because IS NOT NULL
        ON CONFLICT (workspace_id, run, record_id, field, key)
            DO UPDATE SET want = excluded.want, because = excluded.because,
                changes = k.changes || excluded.changes",
        workspace,
        undoes.run,
        Value::Array(rows),
        undoes.revision,
    )
    .execute(write.db())
    .await?;
    Ok(())
}

struct Counts {
    saves: i64,
    changes: i64,
    records: i64,
    stayed: i64,
    change: Option<Uuid>,
}

async fn totals(reading: &mut Reading, run: Uuid) -> Result<Counts, Failure> {
    let counts = sqlx::query_as!(Counts,
        r#"SELECT (SELECT count(*) FROM record_changes u JOIN changed_records r
                ON r.workspace_id=$1 AND r.revision=u.undoes JOIN changed_records s
                ON s.workspace_id=$1 AND s.stretch=r.stretch AND s.stretch>0
                WHERE u.workspace_id=$1 AND u.run=$2) AS "saves!",
            (SELECT count(*) FROM record_changes
                WHERE workspace_id = $1 AND (run = $2 OR operation_id = $2::text)) AS "changes!",
            (SELECT count(*) FROM record_changes c JOIN changed_records r
                ON r.workspace_id = $1 AND r.revision = c.revision
                WHERE c.workspace_id = $1 AND (c.run = $2 OR c.operation_id = $2::text)) AS "records!",
            (SELECT count(*) FROM record_undo_kept
                WHERE workspace_id = $1 AND run = $2) AS "stayed!",
            (SELECT mark FROM record_changes
                WHERE workspace_id = $1 AND operation_id = $2::text) AS change"#,
        reading.workspace,
        run,
    )
    .fetch_one(reading.write.db())
    .await?;
    Ok(counts)
}

async fn shapes_changed(reading: &mut Reading, run: Uuid) -> Result<Vec<ShapeChange>, Failure> {
    Ok(sqlx::query_scalar!(
        r#"SELECT shape AS "shape!: Json<ShapeChange>" FROM record_changes
            WHERE workspace_id=$1 AND run=$2 AND shape IS NOT NULL ORDER BY revision"#,
        reading.workspace,
        run
    )
    .fetch_all(reading.write.db())
    .await?
    .into_iter()
    .map(|Json(shape)| shape)
    .collect())
}

pub(super) async fn answer(
    reading: &mut Reading,
    kinds: Kinds,
    (left, gone): (usize, i64),
    run: Uuid,
) -> Result<Undone, Failure> {
    let counts = totals(reading, run).await?;
    let rows = sqlx::query!(
        r#"SELECT k.kind AS "kind!", k.record_id AS "record_id!", k.field AS "field!",
            k.key AS "key!", k.want AS "want?", k.because AS "because!",
            f.name AS "name?", CASE k.field
                WHEN 'name' THEN to_jsonb(f.name)
                WHEN 'ask' THEN to_jsonb(f.ask)
                WHEN 'removed' THEN to_jsonb(f.removed_at IS NOT NULL)
            END AS "now?"
        FROM record_undo_kept k LEFT JOIN record_fields f ON k.kind = 'field'
            AND f.workspace_id = k.workspace_id AND f.id = k.record_id
        WHERE k.workspace_id = $1 AND k.run = $2 ORDER BY k.record_id, k.field, k.key LIMIT $3"#,
        reading.workspace,
        run,
        FEW,
    )
    .fetch_all(reading.write.db())
    .await?;
    let ids: Vec<_> = rows.iter().map(|row| row.record_id).collect();
    let records = reading.records(kinds, &ids).await?;
    // Only a conflict over the document itself needs its current text. Linked records
    // always come from the same short rows as a list.
    let documents: Vec<_> = rows
        .iter()
        .filter(|row| document(kinds, &row.kind, &row.field))
        .map(|row| row.record_id)
        .collect();
    let whole = reading.load(kinds, &documents, true).await?;
    let of_options = rows.iter().filter(|row| row.kind == KEPT);
    let of_options: Vec<_> = of_options.map(|row| row.record_id).collect();
    let options = options::now(&mut reading.write, reading.workspace, &of_options).await?;
    let mut stayed = Vec::new();
    for row in rows {
        let current = whole
            .get(&row.record_id)
            .or_else(|| records.get(&row.record_id));
        let now = current.and_then(|(_, record)| {
            let mut all = record.fields.iter();
            all.find(|(field, _)| field.name == row.field && field.key == row.key)
        });
        let option = options.get(&row.record_id);
        let because =
            serde_json::from_value(row.because.into()).map_err(|_| Failure::Unavailable)?;
        let why = reason(current, because);
        stayed.push(Stayed {
            name: row.name,
            now: match option {
                _ if because == Stays::Erased => None,
                _ if row.kind == "field" => row.now,
                Some((_, option)) => option.said(&row.field),
                None => now.map(|(_, value)| value.clone()),
            },
            option: option.map(|(list, one)| OptionName {
                list: list.clone(),
                name: one.option.name.clone(),
            }),
            kind: row.kind,
            id: row.record_id,
            field: Some(row.field).filter(|field| !field.is_empty()),
            want: row.want,
            because,
            why,
            has: None,
        });
    }
    holders(reading, kinds, &mut stayed).await?;
    let values = stayed.iter().flat_map(|one| {
        let kind = find(kinds, &one.kind);
        let both = one.want.iter().chain(&one.now);
        both.filter_map(move |value| Some((kind?, one.field.as_deref()?, value)))
    });
    let values: Vec<Said<'_>> = values.collect();
    let shape = Shape::read(reading.write.db(), kinds, reading.workspace).await?;
    let known = records.keys().copied().collect();
    let mut linked = reading.linked(kinds, &shape, &values, &known).await?;
    linked.extend(
        records
            .values()
            .map(|(kind, one)| Record::new(&shape, *kind, one)),
    );
    Ok(Undone {
        job: None,
        undo: run,
        stretch: stretch(reading, run, counts.saves, counts.stayed).await?,
        options: options_changed(reading, run).await?,
        shapes: shapes_changed(reading, run).await?,
        changes: counts.changes,
        change: counts.change,
        records: counts.records,
        left: i64::try_from(left).unwrap_or(i64::MAX),
        erased: gone,
        people: reading.people(&shape, &values).await?,
        linked,
        not_returned: not_returned(reading, kinds, &shape, run, counts.stayed).await?,
        stayed_count: counts.stayed,
        stayed,
        revision: reading.revision,
        mark: reading.mark.clone(),
    })
}

fn document(kinds: Kinds, kind: &str, field: &str) -> bool {
    find(kinds, kind)
        .and_then(|kind| crate::records::field::find(kind.fields(), field))
        .is_some_and(|field| field.document)
}

fn reason(current: Option<&(&dyn Kind, Loaded)>, because: Stays) -> Option<String> {
    let (kind, record) = current?;
    let person = kind.person().filter(|_| because == Stays::About)?;
    Some(format!(
        "{} stayed. {}",
        kind.title(&record.fields),
        person.kept_by_entries
    ))
}

/// A stretch that began with the record has no text before it, so the record itself goes.
async fn stretch(
    reading: &mut Reading,
    run: Uuid,
    saves: i64,
    stayed: i64,
) -> Result<Option<String>, Failure> {
    if saves < 2 {
        return Ok(None);
    }
    let trashed = sqlx::query_scalar!(
        "SELECT r.kind FROM record_changes c JOIN changed_records r
            ON r.workspace_id = $1 AND r.revision = c.revision
            WHERE c.workspace_id = $1 AND (c.run = $2 OR c.operation_id = $2::text)
                AND r.what = 'deleted' LIMIT 1",
        reading.workspace,
        run,
    )
    .fetch_optional(reading.write.db())
    .await?;
    Ok(Some(if let Some(kind) = trashed {
        format!(
            "This took back a stretch of {saves} saves, which began with the {kind} itself. \
             The {kind} is in the trash. To bring it back, undo this undo or restore it."
        )
    } else if stayed > 0 {
        format!("The undo covered a stretch of {saves} saves. Some changes stayed.")
    } else {
        format!("This took back a stretch of {saves} saves.")
    }))
}

async fn holders(
    reading: &mut Reading,
    kinds: Kinds,
    stayed: &mut [Stayed],
) -> Result<(), Failure> {
    let taken = stayed.iter_mut().filter_map(|one| {
        let (field, want) = (one.field.as_ref()?, one.want.as_ref()?);
        let identity = identity_of(find(kinds, &one.kind)?, field, want)?;
        (one.because == Stays::Taken).then_some((identity, &mut one.has))
    });
    let mut taken: Vec<_> = taken.collect();
    let identities = taken.iter().map(|(identity, _)| identity.clone()).collect();
    let has = who_has(&mut reading.write, reading.workspace, kinds, identities).await?;
    for (identity, holder) in &mut taken {
        **holder = has.get(identity).cloned();
    }
    Ok(())
}

async fn options_changed(reading: &mut Reading, run: Uuid) -> Result<Vec<ChangedOption>, Failure> {
    let did = sqlx::query_scalar!(
        r#"SELECT options AS "options!: Json<Vec<ChangedOption>>" FROM record_changes
        WHERE workspace_id = $1 AND run = $2 AND options IS NOT NULL ORDER BY revision"#,
        reading.workspace,
        run,
    )
    .fetch_all(reading.write.db())
    .await?;
    Ok(did.into_iter().flat_map(|Json(all)| all).collect())
}

/// A later decision to put the record in the trash still stands, even though
/// the record looks just as it did after the deletion we are taking back.
pub(super) async fn later_deletions(
    write: &mut Write,
    workspace: Uuid,
    since: i64,
    own: &[i64],
    read: &mut [Read<'_>],
) -> Result<(), Failure> {
    let returning: Vec<_> = read
        .iter()
        .filter(|one| matches!(one.what, What::Change(_, Some(super::Move::Back))))
        .filter_map(|one| one.asked.id)
        .collect();
    if returning.is_empty() {
        return Ok(());
    }
    let later = sqlx::query_scalar!(
        "SELECT DISTINCT r.record_id FROM changed_records r
        JOIN record_changes c ON c.workspace_id=$1 AND c.revision=r.revision
        WHERE r.workspace_id=$1 AND r.record_id=ANY($2) AND r.revision > $3
            AND r.revision <> ALL($4) AND r.what='deleted' AND r.effect IS NULL
            AND c.undoes IS NULL AND c.part_of IS NULL AND in_force($1,r.revision)",
        workspace,
        &returning,
        since,
        own
    )
    .fetch_all(write.db())
    .await?;
    for one in read {
        if one.asked.id.is_some_and(|id| later.contains(&id)) {
            one.stays(Stays::Changed);
        }
    }
    Ok(())
}

#[derive(Debug, Serialize, ToSchema)]
pub(in crate::records::save) struct NotReturned {
    #[serde(flatten)]
    pub(in crate::records::save) person: crate::records::Somebody,
    pub(in crate::records::save) count: i64,
}

/// Count the whole undo, including earlier requests of a run. Only fields for
/// people can name an account. A missing link must never reveal one.
async fn not_returned(
    reading: &mut Reading,
    kinds: Kinds,
    shape: &Shape,
    run: Uuid,
    stayed: i64,
) -> Result<Vec<NotReturned>, Failure> {
    if stayed == 0 {
        return Ok(Vec::new());
    }
    let rows = sqlx::query!(
        r#"SELECT kind, field, want AS "want!", count(*) AS "count!"
        FROM record_undo_kept WHERE workspace_id=$1 AND run=$2 AND because='missing'
            AND want IS NOT NULL GROUP BY kind,field,want"#,
        reading.workspace,
        run
    )
    .fetch_all(reading.write.db())
    .await?;
    let mut counts = std::collections::HashMap::new();
    let mut values = Vec::new();
    for row in &rows {
        let Some(kind) = find(kinds, &row.kind) else {
            continue;
        };
        let field = crate::records::field::find(shape.of(kind), &row.field);
        if field.is_some_and(|field| matches!(field.is, crate::records::Type::Person { .. }))
            && let Some(id) = crate::records::field::id_in(&row.want)
        {
            values.push((kind, row.field.as_str(), &row.want));
            *counts.entry(id).or_insert(0) += row.count;
        }
    }
    let people = reading.people(shape, &values).await?;
    Ok(people
        .into_iter()
        .map(|person| NotReturned {
            count: counts[&person.account_id],
            person,
        })
        .collect())
}

/// The per-record outcome of a part, including history cleared by erasure.
pub(super) async fn backed(
    write: &mut Write,
    workspace: Uuid,
    undoes: &Undoes,
    read: &[Read<'_>],
    done: &[super::Done],
    said: &[super::SaidOf],
) -> Result<super::Backed, Failure> {
    let changed = done
        .iter()
        .filter(|one| one.changes())
        .map(|one| one.record.id)
        .collect();
    let mut stayed: std::collections::HashMap<_, _> = read
        .iter()
        .filter_map(|one| Some((one.asked.id?, one.kept.first()?.because)))
        .collect();
    // keep() also knows whether a missing team field is in the trash
    // or erased. Use the same reason here as in the detailed answer.
    if stayed.values().any(|why| *why == Stays::Invalid) {
        let ids = stayed.keys().copied().collect::<Vec<_>>();
        let fields = sqlx::query!(
            "SELECT record_id, because FROM record_undo_kept
                WHERE workspace_id=$1 AND run=$2 AND record_id=ANY($3)
                    AND field LIKE 'own.%' AND because IN ('erased','trashed')",
            workspace,
            undoes.run,
            &ids
        )
        .fetch_all(write.db())
        .await?;
        for field in fields {
            stayed.insert(
                field.record_id,
                if field.because == "erased" {
                    Stays::Erased
                } else {
                    Stays::Trashed
                },
            );
        }
    }
    for row in said {
        if row.what == "edited"
            && row
                .fields
                .as_ref()
                .and_then(Value::as_array)
                .is_some_and(Vec::is_empty)
        {
            stayed.insert(row.record_id, Stays::Erased);
        }
    }
    Ok(super::Backed { changed, stayed })
}
