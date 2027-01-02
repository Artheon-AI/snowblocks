//! Takes back what a run changed on one record, or in one field of it. The rest of each change stays in
//! force, so this is a change like any other, and undoing that brings back what the agent made of it.
use std::collections::{BTreeMap, BTreeSet, HashMap};

use sqlx::types::Json;
use uuid::Uuid;

use super::stayed::{answer, keep};
use super::{Back, Undone, spare};
use crate::platform::{Database, Failure, Role, WorkspaceContext, Write, digest};
use crate::records::answer::Reading;
use crate::records::kind::{Kinds, find};
use crate::records::runs::{goes_back_with, rules};
use crate::records::save::enter::By;
use crate::records::save::follows;
use crate::records::save::read::read;
use crate::records::save::request::{EditField, Replaced};
use crate::records::save::store::store;
use crate::records::save::{Actor, Beside, Done, Found, Move, Undoes, Yields, options, record};
use crate::records::shape::Shape;

/// Which part of which run.
pub(super) struct Of<'a> {
    pub(super) run: Uuid,
    /// None if the request says a field and no record, or none that there can be.
    pub(super) record: Option<Uuid>,
    pub(super) field: Option<&'a str>,
}

pub(super) async fn undo(
    db: &Database,
    kinds: Kinds,
    of: &Of<'_>,
    (workspace, token, agent): (&WorkspaceContext, &str, Option<&str>),
    undo: Uuid,
) -> Result<Undone, Failure> {
    let about = of.record.ok_or(Failure::InvalidRequest)?;
    let by = By::Person {
        workspace,
        token,
        agent,
        may: Role::edits,
    };
    while !try_part(db, kinds, of, about, &by, undo).await? {}
    let mut reading = Reading::open(db, workspace, token).await?;
    answer(&mut reading, kinds, (0, 0), undo).await
}

/// Gives false if it has to begin again, as for a whole change.
async fn try_part(
    db: &Database,
    kinds: Kinds,
    of: &Of<'_>,
    about: Uuid,
    by: &By<'_>,
    undo: Uuid,
) -> Result<bool, Failure> {
    let By::Person { workspace, .. } = by else {
        return Err(Failure::Unavailable);
    };
    let mut write = Write::in_line(db, &format!("records/{}", workspace.workspace_id)).await?;
    let operation = undo.to_string();
    let actor = by.enter(&mut write, &operation).await?;
    let field = of.field.unwrap_or_default();
    let request = digest(&format!("{} {about} {field}", of.run));
    let earlier = sqlx::query_scalar!(
        "SELECT request FROM record_changes WHERE workspace_id = $1 AND operation_id = $2",
        actor.workspace,
        operation,
    )
    .fetch_optional(write.db())
    .await?;
    match earlier {
        Some(earlier) if earlier != request => Err(Failure::OperationReused),
        // It has its answer already.
        Some(_) => Ok(true),
        None => take_back(write, kinds, &actor, (of, about), (undo, request)).await,
    }
}

/// What puts back the values that still say what the run made of them, and where the record was, with
/// its changes there.
async fn part(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    &Of { run, field, .. }: &Of<'_>,
    about: Uuid,
) -> Result<(Option<Back>, Vec<i64>), Failure> {
    let revisions = sqlx::query_scalar!(
        "SELECT c.revision FROM changed_records r
        JOIN record_changes c ON c.workspace_id = $1 AND c.revision = r.revision
        WHERE r.workspace_id = $1 AND r.record_id = $2 AND c.run = $3 AND c.undoes IS NULL
            AND in_force($1, c.revision) ORDER BY c.revision",
        actor.workspace,
        about,
        run,
    )
    .fetch_all(write.db())
    .await?;
    let known = sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT FROM record_changes
            WHERE workspace_id = $1 AND run = $2 AND undoes IS NULL) AS "known!""#,
        actor.workspace,
        run,
    )
    .fetch_one(write.db())
    .await?;
    if !known {
        return Err(Failure::ChangeUnknown);
    }
    // A move to the trash may also have changed fields. The run lists the move
    // alone. Recover those fields from the change when undoing the record itself.
    let rows = sqlx::query!(
        r#"SELECT v.kind AS "kind!", v.what AS "what!", v.field,
            CASE WHEN v.what='deleted' THEN (SELECT fields FROM changed_records
                WHERE workspace_id=$1 AND revision=v.came[1] AND place=v.came[2])
                ELSE v.parts END AS "parts: Json<Vec<Replaced>>"
        FROM run_values($1, ARRAY[$2::uuid], ARRAY[$3::uuid], 0, $4) v WHERE v.stands"#,
        actor.workspace,
        run,
        about,
        rules(kinds),
    )
    .fetch_all(write.db())
    .await?;
    let (mut back, mut is_new) = (None::<Back>, false);
    let mut came_without = Vec::new();
    for row in rows {
        let kind = find(kinds, &row.kind).ok_or(Failure::Unavailable)?;
        let is_asked = |own: &str| field.is_none_or(|field| goes_back_with(kind, own, field));
        if !row.field.as_deref().map_or(field.is_none(), is_asked) {
            continue;
        }
        let back = back.get_or_insert_with(|| Back {
            kind,
            id: about,
            edits: Vec::new(),
            moves: None,
        });
        match &*row.what {
            "added" => is_new = true,
            what => {
                let parts = row.parts.map_or_else(Vec::new, |parts| parts.0);
                let edits = parts.into_iter().map(|one| EditField {
                    field: one.field,
                    saw: one.after,
                    want: one.before,
                });
                match what {
                    "edited" => back.edits.extend(edits),
                    _ => came_without.extend(edits),
                }
            }
        }
        back.moves = back.moves.or_else(|| Move::back(&row.what));
    }
    if let Some(back) = &mut back {
        // The run can have said something else there since.
        came_without.retain(|one| back.edits.iter().all(|edit| edit.field != one.field));
        back.edits.append(&mut came_without);
        // One that it added goes to the trash as it is, so whoever brings it back finds all of it.
        if is_new {
            back.edits.clear();
        }
    }
    Ok((back, revisions))
}

/// A run can change the same field both by hand and through a rule. Take back only
/// what the rule changed since the last time somebody spoke for themselves.
#[derive(Default)]
struct Consequences {
    moved: bool,
    before: HashMap<String, Option<serde_json::Value>>,
}

/// Keep the same scope as the source, also when the run changed several
/// sources at once. Asking for the other record itself never goes upstream.
async fn together(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    of: &Of<'_>,
    about: Uuid,
) -> Result<(Vec<Back>, Vec<i64>), Failure> {
    let (back, revisions) = part(write, kinds, actor, of, about).await?;
    let Some(source) = back else {
        return Ok((Vec::new(), revisions));
    };
    let mut others = Vec::new();
    if source.kind.watches().is_some() {
        let changes = sqlx::query!(
            r#"SELECT r.record_id, r.what, r.fields AS "fields: Json<Vec<Replaced>>",
                r.effect->>'source'=$3 AS "caused?", r.effect->'fields' AS "automatic?: Json<Vec<String>>"
            FROM changed_records r JOIN record_changes c USING (workspace_id,revision)
            WHERE r.workspace_id=$1 AND c.run=$4 AND c.undoes IS NULL AND in_force($1,r.revision)
                AND r.record_id IN (SELECT record_id FROM changed_records WHERE workspace_id=$1
                    AND revision=ANY($2) AND effect->>'source'=$3)
            ORDER BY r.revision"#,
            actor.workspace,
            &revisions,
            about.to_string(),
            of.run
        )
        .fetch_all(write.db())
        .await?;
        let mut effects = BTreeMap::<_, Consequences>::new();
        for change in changes {
            let effect = effects.entry(change.record_id).or_default();
            let caused = change.caused == Some(true);
            if change.what != "edited" {
                effect.moved = caused;
            }
            for edit in change.fields.into_iter().flat_map(|fields| fields.0) {
                if caused
                    && change
                        .automatic
                        .as_ref()
                        .is_none_or(|fields| fields.contains(&edit.field))
                {
                    effect.before.entry(edit.field).or_insert(edit.before);
                } else {
                    effect.before.remove(&edit.field);
                }
            }
        }
        let includes = |field: Option<&str>| {
            source.moves.is_some()
                || source
                    .edits
                    .iter()
                    .any(|edit| source.kind.takes_along(&edit.field, field))
        };
        for (id, effect) in effects {
            let other = Of {
                run: of.run,
                record: Some(id),
                field: None,
            };
            if let (Some(mut back), _) = part(write, kinds, actor, &other, id).await? {
                if !effect.moved || !includes(None) {
                    back.moves = None;
                }
                back.edits.retain_mut(|edit| {
                    let Some(before) = effect.before.get(&edit.field) else {
                        return false;
                    };
                    edit.want.clone_from(before);
                    includes(Some(&edit.field))
                });
                if back.moves.is_some() || !back.edits.is_empty() {
                    others.push(back);
                }
            }
        }
    }
    others.insert(0, source);
    Ok((others, revisions))
}

/// One save. Nothing holds the record while its values are read, so what somebody changes in between
/// no longer says what this saw, and stays. What went out of the history in between must not come back.
/// Then this gives false.
async fn take_back(
    mut write: Write,
    kinds: Kinds,
    actor: &Actor,
    (of, about): (&Of<'_>, Uuid),
    (undo, request): (Uuid, Vec<u8>),
) -> Result<bool, Failure> {
    let (back, revisions) = together(&mut write, kinds, actor, of, about).await?;
    let (Some(source), Some(last)) = (back.first(), revisions.last()) else {
        return Ok(true);
    };
    let undoes = Undoes {
        revision: *last,
        run: undo,
    };
    // An option that is about to be removed would leave this record behind with it.
    options::hold(&mut write, actor.workspace, &options::Sets::Any).await?;
    let asked: Vec<_> = back
        .iter()
        .enumerate()
        .map(|(at, one)| one.asked(at, Yields::Everything, false))
        .collect();
    let shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let (mut read, _) = read(&asked, kinds, &shape, actor)?;
    let (alone, held) = (BTreeSet::new(), HashMap::new());
    let workspace = actor.workspace;
    let mut found = Found::with(&mut write, workspace, kinds, &shape, &read, &alone, held).await?;
    if !found.records.contains_key(&source.id) {
        return Ok(true);
    }
    // Erasure can also replace a value without removing the field.
    let (now, _) = together(&mut write, kinds, actor, of, about).await?;
    if now.len() != back.len()
        || now
            .iter()
            .zip(&back)
            .any(|(now, was)| now.id != was.id || now.edits != was.edits || now.moves != was.moves)
    {
        return Ok(false);
    }
    let since = revisions.first().copied().unwrap_or(*last);
    spare(
        &mut write,
        kinds,
        actor,
        (since, &revisions, undoes.run),
        &found,
        &mut read,
    )
    .await?;
    let mut done = super::compare(&mut write, actor, &mut read, &found).await?;
    let returned = options::Returned::default();
    keep(&mut write, workspace, &undoes, (&read, &returned)).await?;
    if !done.iter().any(Done::changes) {
        write.finish().await?;
        return Ok(true);
    }
    let from = follows::Cause::Undo;
    let batch = (&mut found, &mut done);
    follows::apply(&mut write, actor, kinds, &shape, batch, from).await?;
    store(&mut write, workspace, kinds, &found, &done).await?;
    let beside = Beside {
        part_of: revisions,
        ..Beside::default()
    };
    record(write, actor, &(&undo.to_string(), request), &done, beside).await?;
    Ok(true)
}
