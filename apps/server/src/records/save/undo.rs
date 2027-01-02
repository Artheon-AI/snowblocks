//! Takes back a change, or everything in a run. An undo is a save like any other, with what a
//! change replaced as its edits. What does not fit any more stays, and the answer names it.
//!
//! Nothing marks what was taken back. A change is in force until one that is in force undoes it,
//! see `in_force` in the migration. So an undo is undone like everything else.
mod part;
mod spare;
mod stayed;
pub(super) use stayed::NotReturned;

use std::collections::{BTreeSet, HashMap};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use self::part::Of;
use self::spare::{spare, still_so};
use self::stayed::{Stayed, answer, keep};
use super::decide::fit;
use super::enter::By;
use super::options;
use super::read::read;
use super::request::{EditField, Replaced};
use super::store::store;
use super::{
    Actor, Asked, Beside, Done, Found, Given, MOST, Move, Read, Stays, Undoes, What, Yields,
    write_change,
};
use crate::platform::{Database, Failure, Role, WorkspaceContext, Write, digest, id};
use crate::records::answer::{Reading, Record, Somebody};
use crate::records::gone::gone;
use crate::records::history::is_none;
use crate::records::kind::{Kind, Kinds, find};
use crate::records::options::ChangedOption;
use crate::records::save::follows;
use crate::records::shape::Shape;

/// Each change is a save of its own, and a request may not take longer than twelve seconds.
const LONG_ENOUGH: Duration = Duration::from_secs(5);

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
    /// Take back only what this run of an agent changed on this record. That is one change of its
    /// own in the history, and `left` is 0.
    record: Option<String>,
    /// Only this field of it, with what goes with it.
    field: Option<String>,
}

/// What an undo did until now, over all requests with its ID.
#[derive(Debug, Serialize, ToSchema)]
#[schema(as = UndoneRecords)]
pub(crate) struct Undone {
    /// The ID of this undo.
    #[schema(value_type = String)]
    undo: Uuid,
    /// An undo that continues on the server. Follow it with job show.
    #[serde(skip_serializing_if = "Option::is_none")]
    job: Option<super::jobs::Job>,
    /// If one mark took back a whole stretch, how many saves belonged to it.
    #[serde(skip_serializing_if = "Option::is_none")]
    stretch: Option<String>,
    /// How many changes it took back.
    changes: i64,
    /// How many times it changed a record for that.
    records: i64,
    /// The change that took back a part of a run, as the history names it. None if nothing changed, or
    /// if the undo was about more than that.
    #[schema(value_type = Option<String>)]
    change: Option<Uuid>,
    /// How many changes are left. With a job, the server continues on its own.
    left: i64,
    /// How many it left alone, because everything that they changed was erased since.
    #[serde(skip_serializing_if = "is_none")]
    erased: i64,
    /// What it did to options of the team.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    options: Vec<ChangedOption>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    shapes: Vec<crate::records::own::ShapeChange>,
    /// Assignments that could not go back, counted even beyond the sample.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    not_returned: Vec<stayed::NotReturned>,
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

/// One record in a change, with what takes it back.
pub(super) struct Back {
    pub(super) kind: &'static dyn Kind,
    pub(super) id: Uuid,
    pub(super) edits: Vec<EditField>,
    pub(super) moves: Option<Move>,
}

impl Move {
    /// What takes this back.
    fn back(what: &str) -> Option<Self> {
        match what {
            "added" | "restored" => Some(Self::ToTrash),
            "deleted" => Some(Self::Back),
            _ => None,
        }
    }
}

impl Back {
    pub(super) fn asked(&self, at: usize, yields: Yields, replaces: bool) -> Asked<'_> {
        Asked {
            at,
            kind: self.kind,
            named: Some(self.id.to_string()),
            id: Some(self.id),
            given: Given::Change(&self.edits, self.moves),
            place: None,
            replaces,
            yields,
        }
    }
}

async fn whole(
    db: &Database,
    workspace: &WorkspaceContext,
    wanted: Uuid,
    partial: bool,
) -> Result<Uuid, Failure> {
    // Individual revisions of a removal or handover are not independent edits.
    // Always check the rights of the whole run, even for a part's mark.
    let removal=sqlx::query!(
        r#"SELECT run AS "run!",needs_admin,handed_from FROM jobs WHERE workspace_id=$1 AND (cardinality(option_ids)>0 OR handed_from IS NOT NULL)
            AND (run=$2 OR run=(SELECT run FROM record_changes WHERE workspace_id=$1 AND mark=$2))"#,
        id(&workspace.workspace_id),wanted
    ).fetch_optional(db.pool()?).await?;
    if let Some(job) = &removal
        && partial
    {
        return Err(if job.handed_from.is_some() {
            Failure::Forbidden
        } else if job.needs_admin {
            Failure::OptionsForAdmins
        } else {
            Failure::InvalidRequest
        });
    }
    Ok(removal.map_or(wanted, |job| job.run))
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
    let partial = input.record.is_some() || input.field.is_some();
    let wanted = whole(db, &workspace, wanted, partial).await?;
    if partial {
        let of = Of {
            run: wanted,
            record: input.record.as_deref().and_then(id),
            field: input.field.as_deref(),
        };
        let by = (&workspace, token, input.agent.as_deref());
        return part::undo(db, kinds, &of, by, run).await;
    }
    if let Some((job, undo)) = super::jobs::undo(
        db,
        kinds,
        (&workspace, token, input.agent.as_deref()),
        wanted,
        run,
    )
    .await?
    {
        let mut reading = Reading::open(db, &workspace, token).await?;
        let progress = super::jobs::status(
            &mut reading.write,
            reading.workspace,
            Some(job),
            reading.account,
        )
        .await?;
        let mut result = answer(&mut reading, kinds, (0, 0), undo).await?;
        result.left = sqlx::query_scalar!(
            r#"SELECT count(*) AS "left!" FROM job_parts
                WHERE workspace_id=$1 AND job_id=$2 AND changed IS NULL"#,
            reading.workspace,
            job
        )
        .fetch_one(reading.write.db())
        .await?;
        result.job = Some(progress);
        return Ok(result);
    }
    let left = {
        let mut reading = Reading::open(db, &workspace, token).await?;
        known(&mut reading, &workspace, wanted, run).await?;
        let left = left(&mut reading, wanted, run).await?;
        // There was something to take back, and now there is not. It says so before it does anything.
        if left.changes.is_empty() && left.gone > 0 && !left.began {
            return Err(Failure::ChangeUnknown);
        }
        left.changes
    };
    // Whoever may not change an option may not take that back either, nor a part of the run.
    let mut may: fn(Role) -> bool = Role::edits;
    if left.iter().any(|one| one.has_options) {
        may = Role::manages;
        let allowed = workspace.allows(db, token, may).await;
        allowed.map_err(|failure| match failure {
            Failure::Forbidden => Failure::OptionsForAdmins,
            other => other,
        })?;
    }
    let by = By::Person {
        workspace: &workspace,
        token,
        agent: input.agent.as_deref(),
        may,
    };
    let (started, mut touched) = (Instant::now(), 0);
    for Left {
        revision, records, ..
    } in left
    {
        // At least one, however large it is.
        if touched > 0 && (touched + records > MOST || started.elapsed() > LONG_ENOUGH) {
            break;
        }
        touched += records.max(1);
        let undoes = Undoes { revision, run };
        take_back(db, kinds, &by, &workspace.workspace_id, &undoes).await?;
    }
    let mut reading = Reading::open(db, &workspace, token).await?;
    let left = self::left(&mut reading, wanted, run).await?;
    answer(&mut reading, kinds, (left.changes.len(), left.gone), run).await
}

/// Whether there is such a change or run, and this undo is about nothing else.
async fn known(
    reading: &mut Reading,
    workspace: &WorkspaceContext,
    wanted: Uuid,
    run: Uuid,
) -> Result<(), Failure> {
    let wanted = latest(reading, wanted).await?;
    let found = sqlx::query!(
        r#"SELECT EXISTS (SELECT FROM record_changes c
                WHERE c.workspace_id = $1 AND (c.mark = $2 OR c.run = $2)
                    AND NOT c.only_arranged AND NOT EXISTS
                    (SELECT FROM changed_records r WHERE r.workspace_id = $1
                        AND r.revision = c.revision AND r.what = 'erased')) AS "there!",
            EXISTS (SELECT FROM jobs WHERE workspace_id=$1 AND run=$3) OR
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

/// What an undo did not take back yet.
struct Rest {
    changes: Vec<Left>,
    /// How many more there are of which nothing is left.
    gone: i64,
    /// Whether it took something back.
    began: bool,
}

/// A change that an undo did not take back yet.
struct Left {
    revision: i64,
    records: usize,
    has_options: bool,
}

/// The changes that this undo did not take back yet, from the newest. One that somebody put in force again since is over for this undo, or a request that
/// comes late would do it twice. What an agent does in the same run after the undo began does not belong to it.
async fn left(reading: &mut Reading, wanted: Uuid, run: Uuid) -> Result<Rest, Failure> {
    let wanted = latest(reading, wanted).await?;
    let rows = sqlx::query!(
        r#"SELECT c.revision, admin_options(c.options) AS "has_options!",
            EXISTS (SELECT FROM record_changes u WHERE u.workspace_id = $1 AND u.run = $3) AS "began!", (SELECT count(*) FROM changed_records r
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
    let revisions: Vec<_> = rows.iter().map(|row| row.revision).collect();
    let erased = gone(reading.write.db(), reading.workspace, &revisions).await?;
    let began = rows.iter().any(|row| row.began);
    let is_gone = |revision: i64| erased.get(&revision).is_some_and(|gone| gone.all);
    let (gone, left): (Vec<_>, Vec<_>) = rows.into_iter().partition(|row| is_gone(row.revision));
    let left = left.into_iter().map(|row| Left {
        revision: row.revision,
        records: usize::try_from(row.records).unwrap_or(MOST),
        has_options: row.has_options,
    });
    Ok(Rest {
        changes: left.collect(),
        gone: i64::try_from(gone.len()).unwrap_or(i64::MAX),
        began,
    })
}

/// Take back one change, in a save of its own. What it puts back is in the history, which is read
/// before anything is held. Whatever goes out of that meanwhile must not come back, so it begins again.
async fn take_back(
    db: &Database,
    kinds: Kinds,
    by: &By<'_>,
    line: &str,
    undoes: &Undoes,
) -> Result<(), Failure> {
    while !try_back(db, kinds, by, line, undoes).await? {}
    Ok(())
}

/// Another save may have joined even while we waited to take a record back.
async fn current(write: &mut Write, line: &str, undoes: &Undoes) -> Result<Undoes, Failure> {
    let workspace = crate::platform::id(line).ok_or(Failure::InvalidRequest)?;
    let revision = sqlx::query_scalar!(
        r#"SELECT last_save($1,$2) AS "revision!""#,
        workspace,
        undoes.revision
    )
    .fetch_one(write.db())
    .await?;
    Ok(Undoes {
        revision,
        run: undoes.run,
    })
}

/// Gives false if the history was another one by the time that it held the records.
async fn try_back(
    db: &Database,
    kinds: Kinds,
    by: &By<'_>,
    line: &str,
    undoes: &Undoes,
) -> Result<bool, Failure> {
    let mut write = Write::in_line(db, &format!("records/{line}")).await?;
    let undoes = &current(&mut write, line, undoes).await?;
    let operation = format!("{}-{}", undoes.run, undoes.revision);
    let actor = by.enter(&mut write, &operation).await?;
    if save(&mut write, kinds, &actor, undoes, &operation, false)
        .await?
        .is_none()
    {
        return Ok(false);
    }
    write.finish().await?;
    Ok(true)
}

#[derive(Default)]
pub(super) struct Backed {
    pub(super) changed: BTreeSet<Uuid>,
    pub(super) stayed: HashMap<Uuid, Stays>,
}

/// The caller commits the history together with any progress of its job.
/// None asks it to roll back because the history changed under us.
pub(super) async fn save(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    undoes: &Undoes,
    operation: &str,
    removal: bool,
) -> Result<Option<Backed>, Failure> {
    let line = &actor.workspace.to_string();
    one_at_a_time(write, actor.workspace, undoes.revision).await?;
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
        return Ok(Some(Backed::default()));
    }
    let (changed, shape_change) =
        super::fields::changed_by(write, actor.workspace, undoes.revision).await?;
    let has_options = !changed.is_empty();
    // Every part of an option transfer, including a stopped one, can
    // change records in the trash and must leave a pause in place.
    let replaces = has_options || removal;
    if !shape_change.fields.is_empty() || has_options {
        options::alone(write, actor.workspace).await?;
    } else {
        // A record whose stage was removed goes back to another one, and nobody knows it yet.
        options::hold(write, actor.workspace, &options::Sets::Any).await?;
    }
    let said = said_by(write, actor.workspace, undoes.revision).await?;
    if said.is_empty() && current(write, line, undoes).await?.revision != undoes.revision {
        return Ok(None);
    }
    let mut back = replaced_by(kinds, &said)?;
    let mut returned = options::Returned::default();
    if has_options {
        // They come back first, because a record only goes back to an option that is there.
        returned = options::give_back(write, kinds, actor.workspace, &changed, &mut back).await?;
        if removal
            && let Some((_, _, _, why)) = returned.kept.iter().find(|(id, field, ..)| {
                field.is_empty()
                    && changed.iter().any(|o| {
                        o.id == *id && o.what == crate::records::options::OptionDid::Removed
                    })
            })
        {
            return Err(if *why == Stays::Taken {
                Failure::OptionNameTaken
            } else {
                Failure::OptionFixed
            });
        }
        stay_there(&mut back, &returned);
        go_along(&mut back, std::mem::take(&mut returned.moves));
    }
    let shape_back =
        super::fields::give_back(write, kinds, actor, shape_change, &mut returned).await?;
    let asked: Vec<_> = back
        .iter()
        .enumerate()
        .map(|(at, one)| one.asked(at, Yields::Everything, replaces))
        .collect();
    let shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let (read, _) = read(&asked, kinds, &shape, actor)?;
    let alone = BTreeSet::new();
    let workspace = actor.workspace;
    let mut found = Found::hold(write, workspace, kinds, &shape, &read, &alone).await?;
    if said_by(write, workspace, undoes.revision).await? != said {
        return Ok(None);
    }
    let (mut read, erased) = remaining(read, &found);
    spare(
        write,
        kinds,
        actor,
        (undoes.revision, &[], undoes.run),
        &found,
        &mut read,
    )
    .await?;
    still_so(write, kinds, actor, undoes, &mut read).await?;
    let mut done = compare(write, actor, &mut read, &found).await?;
    let from = follows::Cause::Undo;
    let batch = (&mut found, &mut done);
    follows::apply(write, actor, kinds, &shape, batch, from).await?;
    store(write, actor.workspace, kinds, &found, &done).await?;
    returned.finish(write, kinds, workspace).await?;
    read.extend(erased);
    keep(write, actor.workspace, undoes, (&read, &returned)).await?;
    let request = digest(operation);
    let beside = Beside {
        options: returned.remembered()?,
        shape: shape_back,
        undoes: Some(undoes),
        ..Beside::default()
    };
    write_change(write, actor, &(operation, request), &done, beside).await?;
    stayed::backed(write, actor.workspace, undoes, &read, &done, &said)
        .await
        .map(Some)
}

fn remaining<'a>(read: Vec<Read<'a>>, found: &Found) -> (Vec<Read<'a>>, Vec<Read<'a>>) {
    let there = |one: &Read<'_>| {
        let id = one.asked.id;
        id.is_some_and(|id| found.records.contains_key(&id))
    };
    let (read, mut erased): (Vec<_>, Vec<_>) = read.into_iter().partition(there);
    for one in &mut erased {
        // Whoever wanted it away has that.
        let away = matches!(one.what, What::Change(_, Some(Move::ToTrash)));
        one.stays(Stays::Erased);
        if away {
            one.kept.clear();
        }
    }
    (read, erased)
}

/// Undoing a whole save and undoing part of a run compare the same locked lines.
async fn compare(
    write: &mut Write,
    actor: &Actor,
    read: &mut [Read<'_>],
    found: &Found,
) -> Result<Vec<Done>, Failure> {
    let mut problems = Vec::new();
    super::documents::merge(read, found, &mut problems);
    super::documents::check(write, actor.workspace, read, &mut problems).await?;
    let done = fit(read, found, actor, problems).map_err(|_| Failure::Unavailable)?;
    for (one, done) in read.iter_mut().zip(&done) {
        one.told(&done.record.fields);
    }
    Ok(done)
}

/// A record that has an option which stays after all keeps it.
fn stay_there(back: &mut [Back], returned: &options::Returned) {
    let whole = returned
        .kept
        .iter()
        .filter(|(_, field, ..)| field.is_empty());
    let stay: Vec<_> = whole.map(|(id, ..)| id.to_string()).collect();
    let says = |value: &Value| {
        value
            .as_str()
            .is_some_and(|id| stay.iter().any(|one| one == id))
    };
    for one in back {
        one.edits.retain(|edit| {
            let saw = edit.saw.as_ref();
            // A link can say it too, such as a role.
            let parts = saw.and_then(Value::as_object).into_iter().flatten();
            !saw.is_some_and(says) && !parts.map(|(_, part)| part).any(says)
        });
    }
}

/// Every record that has an option which goes again gets the other one, whatever else this undo wants
/// of it, and also if it came there only since.
fn go_along(back: &mut Vec<Back>, moves: Vec<Back>) {
    let places: HashMap<_, _> = back
        .iter()
        .enumerate()
        .map(|(at, one)| (one.id, at))
        .collect();
    for one in moves {
        if let Some(known) = places.get(&one.id).and_then(|at| back.get_mut(*at)) {
            let edits = &mut known.edits;
            edits.retain(|edit| {
                // Of a field that a record has several of, each is about one link.
                let link = |of: &EditField| of.saw.as_ref().map(|value| value["id"].clone());
                let same = |new: &EditField| new.field == edit.field && link(new) == link(edit);
                !one.edits.iter().any(same)
            });
            edits.extend(one.edits);
        } else {
            back.push(one);
        }
    }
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

/// What a change did to one record, as the history says it.
#[derive(PartialEq)]
struct SaidOf {
    kind: String,
    record_id: Uuid,
    what: String,
    fields: Option<Value>,
}

async fn said_by(
    write: &mut Write,
    workspace: Uuid,
    revision: i64,
) -> Result<Vec<SaidOf>, Failure> {
    Ok(sqlx::query_as!(
        SaidOf,
        r#"SELECT kind AS "kind!", record_id AS "record_id!", what AS "what!", fields FROM record_versions
        WHERE workspace_id = $1 AND revision = $2 ORDER BY place"#,
        workspace,
        revision,
    )
    .fetch_all(write.db())
    .await?)
}

/// What takes back each record of a change.
fn replaced_by(kinds: Kinds, said: &[SaidOf]) -> Result<Vec<Back>, Failure> {
    let mut all = Vec::new();
    for row in said {
        let Some(kind) = find(kinds, &row.kind) else {
            continue;
        };
        let replaced: Vec<Replaced> = match &row.fields {
            Some(fields) => Vec::deserialize(fields).map_err(|_| Failure::Unavailable)?,
            None => Vec::new(),
        };
        let edits = replaced.into_iter().map(|one| EditField {
            field: one.field,
            saw: one.after,
            want: one.before,
        });
        all.push(Back {
            kind,
            id: row.record_id,
            edits: edits.collect(),
            moves: Move::back(&row.what),
        });
    }
    Ok(all)
}

/// A run keeps its ID. A mark of a single save follows its stretch to the end.
async fn latest(reading: &mut Reading, wanted: Uuid) -> Result<Uuid, Failure> {
    let mark = sqlx::query_scalar!(
        "SELECT last.mark FROM record_changes first JOIN record_changes last
    ON last.workspace_id=$1 AND last.revision=last_save($1,first.revision)
    WHERE first.workspace_id=$1 AND first.mark=$2",
        reading.workspace,
        wanted
    )
    .fetch_optional(reading.write.db())
    .await?;
    Ok(mark.unwrap_or(wanted))
}
