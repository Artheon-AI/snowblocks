//! Takes back a change, or everything in a run. An undo is a save like any other, with what a
//! change replaced as its edits. What does not fit any more stays, and the answer names it.
//!
//! Nothing marks what was taken back. A change is in force until one that is in force undoes it,
//! see `in_force` in the migration. So an undo is undone like everything else.
mod part;
mod stayed;

use std::collections::{BTreeSet, HashMap};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use self::part::Of;
use self::stayed::{Stayed, answer, keep};
use super::ahead::Ahead;
use super::decide::fit;
use super::enter::By;
use super::options;
use super::read::read;
use super::request::{EditField, Replaced};
use super::store::store;
use super::{
    Actor, Asked, Beside, Found, Given, MOST, Move, Read, Stays, Undoes, What, Yields, record,
};
use crate::platform::{Database, Failure, Role, WorkspaceContext, Write, digest, id};
use crate::records::answer::{Reading, Record, Somebody};
use crate::records::field::{Description, find as described, id_in};
use crate::records::gone::gone;
use crate::records::history::is_none;
use crate::records::kind::{Kind, Kinds, Undoing, find};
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
    /// How many changes it took back.
    changes: i64,
    /// How many times it changed a record for that.
    records: i64,
    /// The change that took back a part of a run, as the history names it. None if nothing changed, or
    /// if the undo was about more than that.
    #[schema(value_type = Option<String>)]
    change: Option<Uuid>,
    /// How many changes are left. Repeat the request until there are none.
    left: i64,
    /// How many it left alone, because everything that they changed was erased since.
    #[serde(skip_serializing_if = "is_none")]
    erased: i64,
    /// What it did to options of the team.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    options: Vec<ChangedOption>,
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
    if input.record.is_some() || input.field.is_some() {
        let of = Of {
            run: wanted,
            record: input.record.as_deref().and_then(id),
            field: input.field.as_deref(),
        };
        let by = (&workspace, token, input.agent.as_deref());
        return part::undo(db, kinds, &of, by, run).await;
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
    let rows = sqlx::query!(
        r#"SELECT c.revision, c.options IS NOT NULL AS "has_options!",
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

/// Gives false if the history was another one by the time that it held the records.
async fn try_back(
    db: &Database,
    kinds: Kinds,
    by: &By<'_>,
    line: &str,
    undoes: &Undoes,
) -> Result<bool, Failure> {
    let mut write = Write::in_line(db, &format!("records/{line}")).await?;
    let operation = format!("{}-{}", undoes.run, undoes.revision);
    let actor = by.enter(&mut write, &operation).await?;
    one_at_a_time(&mut write, actor.workspace, undoes.revision).await?;
    let changed = options::changed_by(&mut write, actor.workspace, undoes.revision).await?;
    let has_options = !changed.is_empty();
    let mut ahead = Ahead::default();
    if has_options {
        // Many records can have moved with an option.
        write.extend().await?;
        let those = touched_by(&mut write, kinds, actor.workspace, undoes.revision).await?;
        ahead = Ahead::read(&mut write, actor.workspace, &those).await?;
        options::alone(&mut write, actor.workspace).await?;
    } else {
        // A record whose stage was removed goes back to another one, and nobody knows it yet.
        options::hold(&mut write, actor.workspace, &options::Sets::Any).await?;
    }
    let said = said_by(&mut write, actor.workspace, undoes.revision).await?;
    let mut back = replaced_by(kinds, &said)?;
    let mut returned = options::Returned::default();
    if has_options {
        // The time counts from here, because nobody waited until now.
        write.extend().await?;
        // They come back first, because a record only goes back to an option that is there.
        returned =
            options::give_back(&mut write, kinds, actor.workspace, &changed, &mut ahead).await?;
        stay_there(&mut back, &returned);
        go_along(&mut back, std::mem::take(&mut returned.moves));
    }
    let asked: Vec<_> = back
        .iter()
        .enumerate()
        .map(|(at, one)| one.asked(at, Yields::Everything, has_options))
        .collect();
    let shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let (read, _) = read(&asked, kinds, &shape, &actor)?;
    let alone = BTreeSet::new();
    let mut held = HashMap::new();
    if has_options {
        let those = of_kinds(kinds, &back.iter().map(|one| (one.kind.name(), one.id)));
        held = ahead.hold(&mut write, actor.workspace, &those).await?;
    }
    let workspace = actor.workspace;
    let mut found = Found::with(&mut write, workspace, kinds, &shape, &read, &alone, held).await?;
    if said_by(&mut write, workspace, undoes.revision).await? != said {
        return Ok(false);
    }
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
        return Ok(true);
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
    spare(
        &mut write,
        kinds,
        &actor,
        (undoes.revision, &[]),
        &found,
        &mut read,
    )
    .await?;
    still_so(&mut write, kinds, &actor, undoes, &mut read).await?;
    let mut done = fit(&mut read, &found, &actor, Vec::new()).map_err(|_| Failure::Unavailable)?;
    for (one, done) in read.iter_mut().zip(&done) {
        one.told(&done.record.fields);
    }
    let from = follows::Cause::Undo;
    let batch = (&mut found, &mut done);
    follows::apply(&mut write, &actor, kinds, &shape, batch, from).await?;
    store(&mut write, actor.workspace, kinds, &found, &done).await?;
    read.extend(erased);
    keep(&mut write, actor.workspace, undoes, (&read, &returned)).await?;
    let request = digest(&operation);
    let beside = Beside {
        options: returned.remembered()?,
        undoes: Some(undoes),
        ..Beside::default()
    };
    record(write, &actor, &(&operation, request), &done, beside).await?;
    Ok(true)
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

/// The records that a change was about.
async fn touched_by(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    revision: i64,
) -> Result<Vec<(&'static dyn Kind, Vec<Uuid>)>, Failure> {
    let rows = sqlx::query!(
        "SELECT kind, record_id FROM changed_records WHERE workspace_id = $1 AND revision = $2",
        workspace,
        revision,
    )
    .fetch_all(write.db())
    .await?;
    let rows = rows.iter().map(|row| (&*row.kind, row.record_id));
    Ok(of_kinds(kinds, &rows))
}

/// Each kind with its records, in the order in which every save locks them.
fn of_kinds<'a>(
    kinds: Kinds,
    all: &(impl Iterator<Item = (&'a str, Uuid)> + Clone),
) -> Vec<(&'static dyn Kind, Vec<Uuid>)> {
    let those = kinds.iter().map(|kind| {
        let own = all.clone().filter(|(name, _)| *name == kind.name());
        (*kind, own.map(|(_, id)| id).collect())
    });
    those
        .filter(|(_, ids): &(_, Vec<_>)| !ids.is_empty())
        .collect()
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
        "SELECT kind, record_id, what, fields FROM changed_records
        WHERE workspace_id = $1 AND revision = $2 ORDER BY place",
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

/// What came into being goes to the trash, but not what somebody has touched since, and not what
/// others were linked to since. What else the same undo takes back, `own`, does not count.
async fn spare(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    (since, own): (i64, &[i64]),
    found: &Found,
    read: &mut [Read<'_>],
) -> Result<(), Failure> {
    stayed::later_deletions(write, actor.workspace, since, own, read).await?;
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
            AND r.revision <> ALL($4) AND c.undoes IS NULL AND c.part_of IS NULL
            AND in_force($1, r.revision)",
        actor.workspace,
        &going,
        since,
        own,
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
        since,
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
