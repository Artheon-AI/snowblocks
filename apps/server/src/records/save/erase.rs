//! Removes records for good, with everything that the history says about them. Only from the trash:
//! by the Owner or an Admin, or by the server once they have been there for 30 days.
//!
//! What stays is that there was a record with this ID, when it changed and who did that. The ID can
//! then never be used again. A shared record stays as well, and no longer names them.
mod forget;
mod meanwhile;
mod texts;

use std::collections::{BTreeSet, HashMap, HashSet};
use std::fmt::Write as _;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::time::sleep;
use utoipa::ToSchema;
use uuid::Uuid;

use self::forget::Forgets;
use self::texts::{About, People};
use super::decide::difference;
use super::enter::By;
use super::read::new_id;
use super::request::{Problem, Reason, Refused, RefusedBecause, Unsaved};
use super::{Actor, Beside, Done, Happens, MOST, record};
use crate::platform::{
    Database, Failure, Role, WorkspaceContext, Write, digest, id, valid_operation,
};
use crate::records::field::{Type, find as described, settle};
use crate::records::kind::{Field, Fields, Kind, Kinds, Loaded};
use crate::records::shape::Shape;
use crate::records::traces::known;

pub(super) use self::meanwhile::{erased_since, revision};

/// How often the server looks for what has been in the trash for long enough.
const TIDY: Duration = Duration::from_hours(1);

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct EraseRecords {
    workspace: WorkspaceContext,
    operation_id: String,
    /// Of any kinds, and all of them in the trash. All are erased, or none.
    #[schema(min_items = 1, max_items = 500)]
    ids: Vec<String>,
    /// What `findMentions` gave as `goes`. If something else would go by now, or other files would
    /// stay, nothing is erased and the reason is `changed`.
    #[serde(default)]
    saw: Option<String>,
}

/// What was erased, also when it is repeated.
#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[schema(as = ErasedRecords)]
pub(crate) struct Erased {
    revision: i64,
    /// Names this revision in this history.
    mark: String,
    #[schema(value_type = Vec<String>)]
    ids: Vec<Uuid>,
}

pub(crate) async fn erase(
    store: &crate::uploads::Store,
    db: &Database,
    kinds: Kinds,
    input: EraseRecords,
    token: &str,
    destination: &str,
) -> Result<Erased, Unsaved> {
    let workspace = input.workspace.at(destination)?;
    let ids: Option<Vec<_>> = input.ids.iter().map(|one| id(one)).collect();
    let ids = ids.filter(|ids| {
        let once: HashSet<_> = ids.iter().collect();
        (1..=MOST).contains(&ids.len())
            && once.len() == ids.len()
            && valid_operation(&input.operation_id)
    });
    let Some(ids) = ids else {
        workspace.allows(db, token, Role::manages).await?;
        return Err(Failure::InvalidRequest.into());
    };
    let by = By::Person {
        workspace: &workspace,
        token,
        agent: None,
        may: Role::manages,
    };
    let mut write = Write::in_line(db, &format!("records/{}", workspace.workspace_id)).await?;
    let actor = by.enter(&mut write, &input.operation_id).await?;
    let request = serde_json::to_string(&input.ids).map_err(|_| Failure::Unavailable)?;
    let operation = (input.operation_id.as_str(), digest(&request));
    if let Some((revision, mark)) = earlier(&mut write, &actor, &operation).await? {
        let mark = mark.to_string();
        return Ok(Erased {
            revision,
            mark,
            ids,
        });
    }
    // A company with 20,000 contacts takes almost three seconds. Until the revision at the end only
    // whoever changes one of these waits.
    write.extend().await?;
    let saw = input.saw.as_deref();
    let Some(done) = wipe(&mut write, actor.workspace, kinds, &ids, saw, true).await? else {
        return Err(others_go(&ids));
    };
    let missing: Vec<_> = ids
        .iter()
        .enumerate()
        .filter(|(_, id)| {
            !done
                .iter()
                .any(|one| one.record.id == **id && one.happens == Happens::Erased)
        })
        .collect();
    if !missing.is_empty() {
        return Err(refused(&mut write, actor.workspace, &missing).await?);
    }
    let (revision, mark) = record(write, &actor, &operation, &done, Beside::default()).await?;
    remove_contents(db, store, &done);
    Ok(Erased {
        revision,
        mark: mark.to_string(),
        ids,
    })
}

/// The queue is durable. A slow or absent mount never holds a transaction or an answer.
fn remove_contents(db: &Database, store: &crate::uploads::Store, done: &[Done]) {
    if done
        .iter()
        .any(|one| one.happens == Happens::Erased && one.kind.needs_upload())
    {
        store.remove_after_commit(db);
    }
}

pub(in crate::records) fn only_about(record: &Loaded, field: &str, gone: &HashSet<Uuid>) -> bool {
    let mut links = record
        .fields
        .iter()
        .filter(|(of, _)| of.name == field)
        .peekable();
    links.peek().is_some()
        && links.all(|(_, link)| {
            crate::records::field::id_in(link).is_some_and(|id| gone.contains(&id))
        })
}

/// The change that this operation made before.
pub(super) async fn earlier(
    write: &mut Write,
    actor: &Actor,
    (operation, request): &(&str, Vec<u8>),
) -> Result<Option<(i64, Uuid)>, Failure> {
    let found = sqlx::query!(
        r#"SELECT revision, mark, account_id = $3 AND request = $4 AS "same!" FROM record_changes
        WHERE workspace_id = $1 AND operation_id = $2"#,
        actor.workspace,
        operation,
        actor.account,
        request,
    )
    .fetch_optional(write.db())
    .await?;
    match found {
        Some(found) if !found.same => Err(Failure::OperationReused),
        found => Ok(found.map(|found| (found.revision, found.mark))),
    }
}

/// A name for these records that go and these files that stay, in whatever order they come.
pub(in crate::records) fn what_goes(
    gone: impl IntoIterator<Item = Uuid>,
    stay: impl IntoIterator<Item = Uuid>,
) -> String {
    let in_order = |ids: BTreeSet<Uuid>| {
        let ids: Vec<_> = ids.iter().map(Uuid::to_string).collect();
        ids.join(" ")
    };
    let gone = in_order(gone.into_iter().collect());
    let stay = in_order(stay.into_iter().collect());
    let mut name = String::new();
    for byte in digest(&format!("{gone}, not {stay}")) {
        let _ = write!(name, "{byte:02x}");
    }
    name
}

/// Somebody confirmed a list, and by now it is another one.
fn others_go(ids: &[Uuid]) -> Unsaved {
    let problems = ids.iter().enumerate().map(|(at, id)| Problem {
        at,
        id: Some(id.to_string()),
        reason: Reason::Changed,
        ..Problem::default()
    });
    Unsaved::Refused(Refused {
        error: RefusedBecause::RecordsRefused,
        problems: problems.collect(),
    })
}

/// Say for each that was not erased whether it is not there or not in the trash.
async fn refused(
    write: &mut Write,
    workspace: Uuid,
    missing: &[(usize, &Uuid)],
) -> Result<Unsaved, Failure> {
    let ids: Vec<_> = missing.iter().map(|(_, id)| **id).collect();
    // All that is there was held and not in the trash. One that was erased before is not there.
    let there = sqlx::query!(
        "SELECT record_id, kind FROM changed_records r WHERE workspace_id = $1
            AND record_id = ANY($2) AND what = 'added' AND NOT EXISTS (SELECT FROM changed_records e
                WHERE e.workspace_id = $1 AND e.record_id = r.record_id AND e.what = 'erased')",
        workspace,
        &ids,
    )
    .fetch_all(write.db())
    .await?;
    let there: HashMap<_, _> = there
        .into_iter()
        .map(|row| (row.record_id, row.kind))
        .collect();
    let problems = missing.iter().map(|(at, id)| {
        let kind = there.get(id);
        Problem {
            at: *at,
            id: Some(id.to_string()),
            reason: if kind.is_some() {
                Reason::NotTrashed
            } else {
                Reason::Missing
            },
            kind: kind.cloned().unwrap_or_default(),
            ..Problem::default()
        }
    });
    Ok(Unsaved::Refused(Refused {
        error: RefusedBecause::RecordsRefused,
        problems: problems.collect(),
    }))
}

/// What one kind has to do with what is erased.
struct Held {
    kind: &'static dyn Kind,
    erased: Vec<Uuid>,
    /// Those that link to one that goes.
    left: Vec<Uuid>,
    about: About,
}

/// Remove those of these records that are in the trash. All that this touches is held before the
/// first is removed, each kind before those that link to it, as in every save. With `saw` it gives
/// nothing, and removed nothing, if that names something else than what would go.
async fn wipe(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    ids: &[Uuid],
    saw: Option<&str>,
    immediate: bool,
) -> Result<Option<Vec<Done>>, Failure> {
    super::jobs::erasing(write, workspace).await?;
    let shape = Shape::read(write.db(), kinds, workspace).await?;
    let (mut held, mut done) = (Vec::new(), Vec::new());
    let (mut people, mut forgets) = (People::default(), Forgets::default());
    for kind in kinds {
        let mut left = Vec::new();
        if !forgets.gone.is_empty() {
            left = kind.left_by(write.db(), workspace, &forgets.gone).await?;
        }
        let mut about = About::new();
        if !people.all.is_empty() {
            // After those were held, so nobody comes to be about one of them any more.
            let who = people.ids();
            for (record, person) in kind.once_about(write.db(), workspace, &who).await? {
                about.entry(record).or_default().push(person);
            }
        }
        let all: Vec<_> = ids.iter().chain(&left).chain(about.keys()).collect();
        let all: Vec<_> = all.into_iter().copied().collect();
        kind.lock(write.db(), workspace, &all).await?;
        let mut these = kind.load(write.db(), workspace, ids).await?;
        these.retain(|one| one.trashed_at.is_some());
        if let Some(field) = kind.about()
            && !left.is_empty()
        {
            // Read the links again after waiting. A second erase may now own the last
            // link, or somebody may have added another one, or taken them all away.
            let gone: HashSet<_> = forgets.gone.iter().copied().collect();
            let linked = kind.summary(write.db(), workspace, &left).await?;
            these.extend(
                linked
                    .into_iter()
                    .filter(|one| !ids.contains(&one.id) && only_about(one, field, &gone)),
            );
        }
        let removed: HashSet<_> = these.iter().map(|one| one.id).collect();
        left.retain(|id| !removed.contains(id));
        about.retain(|id, _| !removed.contains(id));
        let erased: Vec<_> = removed.into_iter().collect();
        if let Some(person) = kind.person() {
            let who = (*kind, &person);
            let known = known(write.db(), workspace, who, shape.of(*kind), &these).await?;
            people.all.extend(known);
            people.instead = person.instead;
        }
        if !about.is_empty() {
            forgets.texts(&about, shape.of(*kind), kind.about().is_some());
        }
        forgets.gone.extend_from_slice(&erased);
        held.push(Held {
            kind: *kind,
            erased,
            left,
            about,
        });
        done.extend(these.into_iter().map(|record| Done {
            at: 0,
            kind: *kind,
            happens: Happens::Erased,
            record: Loaded {
                version: record.version + 1,
                fields: Fields::new(),
                ..record
            },
            replaced: Vec::new(),
            effect: None,
            caused: None,
            follows: Vec::new(),
        }));
    }
    // Whatever can join or leave is held by now. One that is not in the trash is refused as that.
    if let Some(saw) = saw
        && ids.iter().all(|id| forgets.gone.contains(id))
    {
        let uploads = held.iter().filter(|one| one.kind.needs_upload());
        let stay = uploads.flat_map(|one| one.left.iter().copied());
        if what_goes(forgets.gone.iter().copied(), stay) != saw {
            return Ok(None);
        }
    }
    let said = let_go(write, workspace, &held, &forgets.gone).await?;
    remove(write, workspace, &held, immediate).await?;
    for (one, was) in held.iter().zip(said) {
        done.extend(others(write, workspace, one, was, (&shape, &people)).await?);
    }
    for (at, one) in done.iter_mut().enumerate() {
        one.at = at;
    }
    if !forgets.gone.is_empty() {
        forgets.forget(write, workspace).await?;
        super::jobs::forget(write, workspace, &forgets.gone, &people.all).await?;
    }
    Ok(Some(done))
}

async fn let_go(
    write: &mut Write,
    workspace: Uuid,
    held: &[Held],
    gone: &[Uuid],
) -> Result<Vec<Vec<(Uuid, Field, Value)>>, Failure> {
    let mut said = Vec::new();
    for one in held {
        let mut was = Vec::new();
        if !one.left.is_empty() {
            was = one
                .kind
                .let_go(write.db(), workspace, &one.left, gone)
                .await?;
        }
        said.push(was);
    }
    Ok(said)
}

/// Remove dependants before the records they depended on.
async fn remove(
    write: &mut Write,
    workspace: Uuid,
    held: &[Held],
    immediate: bool,
) -> Result<(), Failure> {
    for one in held.iter().rev() {
        if !one.erased.is_empty() {
            let contents = if one.kind.needs_upload() {
                crate::uploads::hold_contents(write.db(), workspace, &one.erased).await?
            } else {
                Vec::new()
            };
            one.kind.erase(write.db(), workspace, &one.erased).await?;
            if !contents.is_empty() {
                crate::uploads::release_contents(write.db(), workspace, &contents, immediate)
                    .await?;
            }
        }
    }
    Ok(())
}

/// Write down what others said of them, and take their name out of what others say. Whoever had one of
/// them as the main one gets the next that they have, and without a next one there is nothing to say:
/// nobody was shown a record in the trash.
async fn others(
    write: &mut Write,
    workspace: Uuid,
    Held { kind, about, .. }: &Held,
    said: Vec<(Uuid, Field, Value)>,
    (shape, people): (&Shape, &People),
) -> Result<Vec<Done>, Failure> {
    let mut was: HashMap<Uuid, Fields> = HashMap::new();
    for (id, field, value) in said {
        was.entry(id).or_default().insert(field, value);
    }
    let ids: HashSet<_> = was.keys().chain(about.keys()).copied().collect();
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let ids: Vec<_> = ids.into_iter().collect();
    let mut done = Vec::new();
    for mut record in kind.load(write.db(), workspace, &ids).await? {
        let mut before = record.fields.clone();
        before.extend(was.remove(&record.id).unwrap_or_default());
        let who = about.get(&record.id).map_or(&[][..], Vec::as_slice);
        let changed = people.leave(
            shape.of(*kind),
            &mut record.fields,
            who,
            kind.needs_upload(),
        );
        settle(kind.fields(), &before, &mut record.fields);
        let mut replaced = difference(&before, &record.fields);
        let is_main = |field: &str| {
            let of = described(kind.fields(), field);
            of.is_some_and(|of| matches!(of.is, Type::MainOf(_)))
        };
        replaced.retain(|one| one.after.is_some() || !is_main(&one.field));
        for one in &mut replaced {
            // It named them, so the history does not say it.
            if changed.contains(&one.field) {
                one.before = None;
            }
        }
        // An erased mention changes the rendered text even when its ID stays.
        let entry = kind.about().is_some() && !who.is_empty();
        if replaced.is_empty() && !entry {
            continue;
        }
        if entry {
            // Earlier versions have the cleaned text too. Rolling back over this
            // revision must not empty it or insert an unredacted value.
            replaced.retain(|one| !changed.contains(&one.field));
        }
        record.version += 1;
        done.push(Done {
            at: 0,
            kind: *kind,
            happens: Happens::Edited,
            record,
            replaced,
            effect: None,
            caused: None,
            follows: Vec::new(),
        });
    }
    let mut records: Vec<_> = done.iter().map(|one| &one.record).collect();
    records.sort_by_key(|record| record.id);
    // Compare the values kept beside a record before its fields change.
    let mut kept = Vec::new();
    if !about.is_empty() {
        let ids: Vec<_> = about.keys().copied().collect();
        kept = kind.texts(write.db(), workspace, &ids).await?;
    }
    if !records.is_empty() {
        kind.write(write.db(), workspace, &records).await?;
    }
    if !about.is_empty() {
        let texts: Vec<_> = kept
            .iter()
            .filter_map(|one| people.clean_kept(one, about))
            .collect();
        if !texts.is_empty() {
            kind.rewrite(write.db(), workspace, &texts).await?;
        }
        if kind.about().is_some() {
            forget::history(write, workspace, *kind, shape.of(*kind), people, about).await?;
        }
    }
    Ok(done)
}

/// Erase what has been in the trash for 30 days, until the server stops.
pub(crate) async fn tidy(db: Database, kinds: Kinds) {
    loop {
        // The next round comes to what this one could not do.
        let _ = super::clearing::due(&db, kinds).await;
        let _ = empty(&db, kinds).await;
        let _ = forget::replies(&db).await;
        let _ = super::jobs::expire(&db).await;
        tokio::select! {
            () = sleep(TIDY) => {}
            () = db.live.stopped() => return,
        }
    }
}

/// One workspace after another, and many records at a time. Nobody waits for all of them.
async fn empty(db: &Database, kinds: Kinds) -> Result<(), Failure> {
    for kind in kinds {
        let (mut except, mut most) = (Vec::new(), MOST);
        loop {
            let limit = i64::try_from(most).unwrap_or(1);
            let mut reading = Write::reading(db).await?;
            let mut due = kind.due(reading.db(), &except, limit).await?;
            drop(reading);
            let Some(workspace) = due.first().map(|(workspace, ..)| *workspace) else {
                break;
            };
            due.retain(|(of, ..)| *of == workspace);
            match erase_due(db, kinds, *kind, workspace, &due).await {
                Ok(()) => most = MOST,
                // Such as a company with very many contacts. Less at once takes less time.
                Err(_) if most > 1 => most = most.min(due.len()).div_ceil(2),
                Err(_) => {
                    except.push(workspace);
                    most = MOST;
                }
            }
        }
    }
    Ok(())
}

async fn erase_due(
    db: &Database,
    kinds: Kinds,
    kind: &'static dyn Kind,
    workspace: Uuid,
    due: &[(Uuid, Uuid, String)],
) -> Result<(), Failure> {
    let mut write = Write::in_line(db, &format!("records/{workspace}")).await?;
    let operation = new_id().ok_or(Failure::Unavailable)?.to_string();
    let actor = By::Server { workspace }
        .enter(&mut write, &operation)
        .await?;
    write.extend().await?;
    let all: Vec<_> = due.iter().map(|(_, id, _)| *id).collect();
    kind.lock(write.db(), workspace, &all).await?;
    // Somebody may have brought it back since, and deleted it again.
    let still: BTreeSet<_> = due.iter().map(|(_, id, since)| (*id, &**since)).collect();
    let mut ids = Vec::new();
    for record in kind.load(write.db(), workspace, &all).await? {
        if let Some(since) = &record.trashed_at
            && still.contains(&(record.id, &**since))
        {
            ids.push(record.id);
        }
    }
    // The contents of files wait, so that whoever goes back to an earlier copy still finds them.
    let done = wipe(&mut write, workspace, kinds, &ids, None, false).await?;
    let done = done.unwrap_or_default();
    if !done.is_empty() {
        let operation = (&*operation, Vec::new());
        record(write, &actor, &operation, &done, Beside::default()).await?;
    }
    Ok(())
}
