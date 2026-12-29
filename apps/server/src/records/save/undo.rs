//! Takes back a change, or everything in a run. An undo is a save like any other, with what a
//! change replaced as its edits. What does not fit any more stays, and the answer names it.
//!
//! Nothing marks what was taken back. A change is in force until one that is in force undoes it,
//! see `in_force` in the migration. So an undo is undone like everything else.
use std::collections::BTreeSet;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use super::decide::fit;
use super::enter::By;
use super::read::{identity_of, read};
use super::request::{EditField, Holder, Replaced};
use super::store::store;
use super::whose::who_has;
use super::{
    Actor, Asked, Found, Given, Kept, MOST, Move, Read, Stays, Undoes, What, Yields, record,
};
use crate::platform::{Database, Failure, Role, WorkspaceContext, Write, digest, id};
use crate::records::answer::{Reading, Record, Said, Somebody};
use crate::records::field::{Description, find as described, id_in};
use crate::records::kind::{Kind, Kinds, Undoing, find};
use crate::records::shape::Shape;

/// Each change is a save of its own, and a request may not take longer than twelve seconds.
const LONG_ENOUGH: Duration = Duration::from_secs(5);
/// So many of those that stayed are in an answer.
const FEW: i64 = 20;

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct UndoRecords {
    workspace: WorkspaceContext,
    /// A random UUID, which names this undo. Send the same one again to go on with what is left,
    /// and give it as `id` to take back the undo.
    operation_id: String,
    /// As in a save.
    agent: Option<String>,
    /// Which change, as the history says it, or which run.
    id: String,
}

/// What an undo did until now, over all requests with its ID.
#[derive(Debug, Serialize, ToSchema)]
#[schema(as = UndoneRecords)]
pub(crate) struct Undone {
    /// The ID of this undo.
    #[schema(value_type = String)]
    undo: Uuid,
    /// How many changes it took back.
    changes: i64,
    /// How many times it changed a record for that.
    records: i64,
    /// How many changes are left. Repeat the request until there are none.
    left: i64,
    /// What stayed as it is, up to 20.
    stayed: Vec<Stayed>,
    /// How many there are in all.
    stayed_count: i64,
    /// The records that those are about, that they name and that have their addresses, as they are
    /// now.
    linked: Vec<Record>,
    /// Everybody whom those values name.
    people: Vec<Somebody>,
    revision: i64,
    /// Names this revision in this history.
    mark: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[schema(as = StayedField)]
struct Stayed {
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
    /// Who has the address now.
    has: Option<Holder>,
}

/// One record in a change, with what takes it back.
struct Back {
    kind: &'static dyn Kind,
    id: Uuid,
    edits: Vec<EditField>,
    moves: Option<Move>,
}

pub(crate) async fn undo(
    db: &Database,
    kinds: Kinds,
    input: UndoRecords,
    token: &str,
    destination: &str,
) -> Result<Undone, Failure> {
    let workspace = input.workspace.at(destination)?;
    workspace.allows(db, token, Role::edits).await?;
    let run = Uuid::parse_str(&input.operation_id).ok();
    let (Some(run), Some(wanted)) = (run, id(&input.id)) else {
        return Err(Failure::InvalidRequest);
    };
    let left = {
        let mut reading = Reading::open(db, &workspace, token).await?;
        known(&mut reading, &workspace, wanted, run).await?;
        left(&mut reading, wanted, run).await?
    };
    let by = By::Person {
        workspace: &workspace,
        token,
        agent: input.agent.as_deref(),
        may: Role::edits,
    };
    let (started, mut touched) = (Instant::now(), 0);
    for (revision, records) in left {
        // At least one, however large it is.
        if touched > 0 && (touched + records > MOST || started.elapsed() > LONG_ENOUGH) {
            break;
        }
        touched += records.max(1);
        let undoes = Undoes { revision, run };
        take_back(db, kinds, &by, &workspace.workspace_id, &undoes).await?;
    }
    let mut reading = Reading::open(db, &workspace, token).await?;
    answer(&mut reading, kinds, wanted, run).await
}

/// Whether there is such a change or run, and this undo is about nothing else.
async fn known(
    reading: &mut Reading,
    workspace: &WorkspaceContext,
    wanted: Uuid,
    run: Uuid,
) -> Result<(), Failure> {
    let found = sqlx::query!(
        r#"SELECT EXISTS (SELECT FROM record_changes c
                WHERE c.workspace_id = $1 AND (c.mark = $2 OR c.run = $2)
                    AND NOT c.only_arranged AND NOT EXISTS
                    (SELECT FROM changed_records r WHERE r.workspace_id = $1
                        AND r.revision = c.revision AND r.what = 'erased')) AS "there!",
            EXISTS (SELECT FROM record_changes u LEFT JOIN record_changes c
                ON c.workspace_id = $1 AND c.revision = u.undoes AND (c.mark = $2 OR c.run = $2)
                WHERE u.workspace_id = $1 AND u.run = $3
                    AND (c.revision IS NULL OR u.account_id <> $4)) AS "other!""#,
        reading.workspace,
        wanted,
        run,
        id(&workspace.actor.account_id),
    )
    .fetch_one(reading.write.db())
    .await?;
    if !found.there {
        return Err(Failure::ChangeUnknown);
    }
    if found.other {
        return Err(Failure::OperationReused);
    }
    Ok(())
}

/// The changes that this undo did not take back yet, from the newest, each with its number of
/// records. One that somebody put in force again since is over for this undo, or a request that
/// comes late would do it twice. What an agent does in the same run after the undo began does not belong to it.
async fn left(
    reading: &mut Reading,
    wanted: Uuid,
    run: Uuid,
) -> Result<Vec<(i64, usize)>, Failure> {
    let rows = sqlx::query!(
        r#"SELECT c.revision, (SELECT count(*) FROM changed_records r
                WHERE r.workspace_id = $1 AND r.revision = c.revision) AS "records!"
        FROM record_changes c
        WHERE c.workspace_id = $1 AND (c.mark = $2 OR c.run = $2)
            AND c.revision < coalesce((SELECT min(u.revision) FROM record_changes u
                WHERE u.workspace_id = $1 AND u.run = $3), $4)
            AND in_force($1, c.revision) AND NOT EXISTS (SELECT FROM record_changes u
                WHERE u.workspace_id = $1 AND u.run = $3 AND u.undoes = c.revision)
        ORDER BY c.revision DESC"#,
        reading.workspace,
        wanted,
        run,
        i64::MAX,
    )
    .fetch_all(reading.write.db())
    .await?;
    let rows = rows.into_iter();
    Ok(rows
        .map(|row| (row.revision, usize::try_from(row.records).unwrap_or(MOST)))
        .collect())
}

/// Take back one change, in a save of its own.
async fn take_back(
    db: &Database,
    kinds: Kinds,
    by: &By<'_>,
    line: &str,
    undoes: &Undoes,
) -> Result<(), Failure> {
    let mut write = Write::in_line(db, &format!("records/{line}")).await?;
    let operation = format!("{}-{}", undoes.run, undoes.revision);
    let actor = by.enter(&mut write, &operation).await?;
    one_at_a_time(&mut write, actor.workspace, undoes.revision).await?;
    let back = replaced_by(&mut write, kinds, actor.workspace, undoes.revision).await?;
    let asked: Vec<_> = back
        .iter()
        .enumerate()
        .map(|(at, one)| Asked {
            at,
            kind: one.kind,
            named: Some(one.id.to_string()),
            id: Some(one.id),
            given: Given::Change(&one.edits, one.moves),
            place: None,
            yields: Yields::Everything,
        })
        .collect();
    let shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let (read, _) = read(&asked, kinds, &shape, &actor)?;
    let alone = BTreeSet::new();
    let found = Found::hold(&mut write, actor.workspace, kinds, &shape, &read, &alone).await?;
    let in_force = sqlx::query_scalar!(
        r#"SELECT in_force($1, $2) AND NOT EXISTS (SELECT FROM record_changes
            WHERE workspace_id = $1 AND operation_id = $3) AS "in_force!""#,
        actor.workspace,
        undoes.revision,
        operation,
    )
    .fetch_one(write.db())
    .await?;
    if !in_force {
        return Ok(());
    }
    let there = |one: &Read<'_>| {
        let id = one.asked.id;
        id.is_some_and(|id| found.records.contains_key(&id))
    };
    let (mut read, mut erased): (Vec<_>, Vec<_>) = read.into_iter().partition(there);
    for one in &mut erased {
        // Whoever wanted it away has that.
        let away = matches!(one.what, What::Change(_, Some(Move::ToTrash)));
        one.stays(Stays::Erased);
        if away {
            one.kept.clear();
        }
    }
    spare(&mut write, kinds, &actor, undoes, &found, &mut read).await?;
    still_so(&mut write, kinds, &actor, undoes, &mut read).await?;
    let done = fit(&mut read, &found, &actor, Vec::new()).map_err(|_| Failure::Unavailable)?;
    for (one, done) in read.iter_mut().zip(&done) {
        one.told(&done.record.fields);
    }
    store(&mut write, actor.workspace, kinds, &found, &done).await?;
    read.extend(erased);
    keep(&mut write, actor.workspace, undoes, &read).await?;
    let request = digest(&operation);
    record(
        write,
        &actor,
        &(&operation, request),
        &done,
        None,
        Some(undoes),
    )
    .await?;
    Ok(())
}

/// Wait for whoever takes back the same change, an undo of it, or an undo of that one. Any of them
/// decides whether the others are in force. The records do not do for it, because they can be
/// erased. Only an undo waits here, and before it holds anything else.
async fn one_at_a_time(write: &mut Write, workspace: Uuid, revision: i64) -> Result<(), Failure> {
    sqlx::query!(
        "WITH RECURSIVE chain AS (SELECT $2::bigint AS revision UNION ALL
            SELECT c.undoes FROM chain JOIN record_changes c
                ON c.workspace_id = $1 AND c.revision = chain.revision
                WHERE c.undoes IS NOT NULL)
        SELECT pg_advisory_xact_lock(hashtextextended($1::text || '/undo/' || first, 0))::text
        FROM (SELECT min(revision) AS first FROM chain) began",
        workspace,
        revision,
    )
    .fetch_one(write.db())
    .await?;
    Ok(())
}

/// What takes back each record of a change.
async fn replaced_by(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    revision: i64,
) -> Result<Vec<Back>, Failure> {
    let rows = sqlx::query!(
        "SELECT kind, record_id, what, fields FROM changed_records
        WHERE workspace_id = $1 AND revision = $2 ORDER BY place",
        workspace,
        revision,
    )
    .fetch_all(write.db())
    .await?;
    let mut all = Vec::new();
    for row in rows {
        let Some(kind) = find(kinds, &row.kind) else {
            continue;
        };
        let replaced: Option<Vec<Replaced>> = row
            .fields
            .map(serde_json::from_value)
            .transpose()
            .map_err(|_| Failure::Unavailable)?;
        let edits = replaced.unwrap_or_default().into_iter();
        all.push(Back {
            kind,
            id: row.record_id,
            edits: edits
                .map(|one| EditField {
                    field: one.field,
                    saw: one.after,
                    want: one.before,
                })
                .collect(),
            moves: match &*row.what {
                "added" | "restored" => Some(Move::ToTrash),
                "deleted" => Some(Move::Back),
                _ => None,
            },
        });
    }
    Ok(all)
}

/// What came into being goes to the trash, but not what somebody has touched since, and not what
/// others were linked to since.
async fn spare(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    undoes: &Undoes,
    found: &Found,
    read: &mut [Read<'_>],
) -> Result<(), Failure> {
    let goes = |one: &Read<'_>| {
        let id = one.asked.id?;
        let there = found.records.get(&id)?.trashed_at.is_none();
        let goes = matches!(one.what, What::Change(_, Some(Move::ToTrash)));
        (there && goes).then_some(id)
    };
    let going: Vec<_> = read.iter().filter_map(goes).collect();
    if going.is_empty() {
        return Ok(());
    }
    // An undo is no reason: it is how a run gets here.
    let changed = sqlx::query_scalar!(
        "SELECT DISTINCT r.record_id FROM changed_records r
        JOIN record_changes c ON c.workspace_id = $1 AND c.revision = r.revision
        WHERE r.workspace_id = $1 AND r.record_id = ANY($2) AND r.revision > $3
            AND c.undoes IS NULL AND in_force($1, r.revision)",
        actor.workspace,
        &going,
        undoes.revision,
    )
    .fetch_all(write.db())
    .await?;
    let going: Vec<_> = going
        .into_iter()
        .filter(|id| !changed.contains(id))
        .collect();
    let mut links = Vec::new();
    for kind in kinds {
        links.extend(kind.linked_to(write.db(), actor.workspace, &going).await?);
    }
    // Whoever got the link in the same change gives it back now, unless something changed there.
    let gives_back = |from: Uuid, to: Uuid| {
        let one = read.iter().find(|one| one.asked.id == Some(from));
        let Some((one, now)) = one.zip(found.records.get(&from)) else {
            return false;
        };
        let What::Change(edits, _) = &one.what else {
            return false;
        };
        edits.iter().any(|edit| {
            let of = described(one.fields, &edit.field.name).and_then(Description::link);
            let leads = |value: &Option<Value>| value.as_ref().and_then(id_in) == Some(to);
            let goes = of.is_some() && leads(&edit.saw) && !leads(&edit.want);
            goes && now.fields.get(&edit.field) == edit.saw.as_ref()
        })
    };
    links.retain(|(from, to)| !going.contains(from) && !gives_back(*from, *to));
    let (from, to): (Vec<_>, Vec<_>) = links.into_iter().unzip();
    let linked = sqlx::query_scalar!(
        r#"SELECT DISTINCT l.record AS "record!" FROM unnest($2::uuid[], $3::uuid[]) AS l (by, record)
        JOIN changed_records r ON r.workspace_id = $1 AND r.record_id = l.by AND r.revision >= $4
        WHERE r.what = 'added' OR r.fields @> jsonb_build_array(
            jsonb_build_object('after', jsonb_build_object('id', l.record)))"#,
        actor.workspace,
        &from,
        &to,
        undoes.revision,
    )
    .fetch_all(write.db())
    .await?;
    for one in read {
        let Some(id) = one.asked.id else { continue };
        if changed.contains(&id) {
            one.stays(Stays::Changed);
        } else if linked.contains(&id) {
            one.stays(Stays::Linked);
        }
    }
    Ok(())
}

/// Leave what something else brings about as well, and that still holds.
async fn still_so(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    undoes: &Undoes,
    read: &mut [Read<'_>],
) -> Result<(), Failure> {
    let records: Vec<_> = read.iter().filter_map(|one| one.asked.id).collect();
    let stays = |one: &&Read<'_>| one.kept.iter().any(|kept| kept.field.is_none());
    let stay = read.iter().filter(stays).filter_map(|one| one.asked.id);
    let stay: Vec<_> = stay.collect();
    let mut holds = Vec::new();
    for kind in kinds {
        let own = read
            .iter()
            .filter(|one| one.asked.kind.name() == kind.name());
        let said = own.filter_map(|one| {
            let What::Change(edits, _) = &one.what else {
                return None;
            };
            let id = one.asked.id?;
            let said = edits.iter();
            Some(said.filter_map(move |edit| Some((id, &edit.field, edit.saw.as_ref()?))))
        });
        let undoing = Undoing {
            revision: undoes.revision,
            said: said.flatten().collect(),
            records: records.clone(),
            stay: stay.clone(),
        };
        if !undoing.said.is_empty() {
            holds.extend(kind.still_so(write.db(), actor.workspace, &undoing).await?);
        }
    }
    for (id, field) in holds {
        if let Some(one) = read.iter_mut().find(|one| one.asked.id == Some(id)) {
            one.keeps(&field, Stays::Holds);
        }
    }
    Ok(())
}

/// Remember what stayed, for the answer. What an older change of the same run could put back after
/// all is no longer in it.
async fn keep(
    write: &mut Write,
    workspace: Uuid,
    undoes: &Undoes,
    read: &[Read<'_>],
) -> Result<(), Failure> {
    let mut rows = Vec::new();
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
        SELECT $1, $2, g.kind, g.id, g.field, g.key, g.want, g.because, ARRAY[$4::bigint]
        FROM given g WHERE g.because IS NOT NULL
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

async fn answer(
    reading: &mut Reading,
    kinds: Kinds,
    wanted: Uuid,
    run: Uuid,
) -> Result<Undone, Failure> {
    let counts = sqlx::query!(
        r#"SELECT (SELECT count(*) FROM record_changes
                WHERE workspace_id = $1 AND run = $2) AS "changes!",
            (SELECT count(*) FROM record_changes c JOIN changed_records r
                ON r.workspace_id = $1 AND r.revision = c.revision
                WHERE c.workspace_id = $1 AND c.run = $2) AS "records!",
            (SELECT count(*) FROM record_undo_kept
                WHERE workspace_id = $1 AND run = $2) AS "stayed!""#,
        reading.workspace,
        run,
    )
    .fetch_one(reading.write.db())
    .await?;
    let rows = sqlx::query!(
        "SELECT kind, record_id, field, key, want, because FROM record_undo_kept
        WHERE workspace_id = $1 AND run = $2 ORDER BY record_id, field, key LIMIT $3",
        reading.workspace,
        run,
        FEW,
    )
    .fetch_all(reading.write.db())
    .await?;
    let ids: Vec<_> = rows.iter().map(|row| row.record_id).collect();
    let records = reading.records(kinds, &ids).await?;
    let mut stayed = Vec::new();
    for row in rows {
        let now = records.get(&row.record_id).and_then(|(_, record)| {
            let mut all = record.fields.iter();
            all.find(|(field, _)| field.name == row.field && field.key == row.key)
        });
        stayed.push(Stayed {
            now: now.map(|(_, value)| value.clone()),
            kind: row.kind,
            id: row.record_id,
            field: Some(row.field).filter(|field| !field.is_empty()),
            want: row.want,
            because: serde_json::from_value(row.because.into())
                .map_err(|_| Failure::Unavailable)?,
            has: None,
        });
    }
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
    let values = stayed.iter().flat_map(|one| {
        let kind = find(kinds, &one.kind);
        let both = one.want.iter().chain(&one.now);
        both.filter_map(move |value| Some((kind?, one.field.as_deref()?, value)))
    });
    let values: Vec<Said<'_>> = values.collect();
    let shape = Shape::read(reading.write.db(), kinds, reading.workspace).await?;
    let people = reading.people(&shape, &values).await?;
    let known = records.keys().copied().collect();
    let mut linked = reading.linked(kinds, &values, &known).await?;
    linked.extend(records.values().map(|(kind, one)| Record::new(*kind, one)));
    Ok(Undone {
        undo: run,
        changes: counts.changes,
        records: counts.records,
        left: i64::try_from(left(reading, wanted, run).await?.len()).unwrap_or(i64::MAX),
        people,
        linked,
        stayed_count: counts.stayed,
        stayed,
        revision: reading.revision,
        mark: reading.mark.clone(),
    })
}
