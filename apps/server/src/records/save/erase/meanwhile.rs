//! A save that waited while somebody was erased. It was typed before that, so its text can still name
//! them, and by now nobody can tell.
use uuid::Uuid;

use super::super::request::{Problem, Reason};
use super::super::{Actor, Read, What};
use crate::platform::{Database, Failure, WorkspaceContext, Write, id};
use crate::records::field::{Description, find as described};
use crate::records::kind::{Field, Kinds, find};

/// The last change of the workspace at the moment at which a save arrives, before it waits for anybody.
pub(in crate::records::save) async fn revision(
    db: &Database,
    workspace: &WorkspaceContext,
) -> Result<i64, Failure> {
    let revision = sqlx::query_scalar!(
        "SELECT revision FROM record_revisions WHERE workspace_id = $1",
        id(&workspace.workspace_id),
    )
    .fetch_optional(db.pool()?)
    .await?;
    Ok(revision.unwrap_or_default())
}

/// The texts of this save about somebody who was erased since. It holds its records by now.
pub(in crate::records::save) async fn erased_since(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    since: i64,
    read: &[Read<'_>],
) -> Result<Vec<Problem>, Failure> {
    let mut texts = Vec::new();
    for one in read {
        let (What::Change(edits, _), Some(id)) = (&one.what, one.asked.id) else {
            continue;
        };
        for edit in edits.iter().filter(|edit| edit.want.is_some()) {
            let typed = described(one.fields, &edit.field.name).is_some_and(Description::is_typed);
            if typed && edit.saw != edit.want {
                texts.push((one, id, &edit.field, edit));
            }
        }
    }
    if texts.is_empty() {
        return Ok(Vec::new());
    }
    let erased = sqlx::query!(
        "SELECT kind, record_id FROM changed_records
        WHERE workspace_id = $1 AND revision > $2 AND what = 'erased'",
        actor.workspace,
        since,
    )
    .fetch_all(write.db())
    .await?;
    let is_person = |kind: &str| find(kinds, kind).is_some_and(|kind| kind.person().is_some());
    let erased = erased.into_iter().filter(|one| is_person(&one.kind));
    let erased: Vec<Uuid> = erased.map(|one| one.record_id).collect();
    let mut problems = Vec::new();
    if erased.is_empty() {
        return Ok(problems);
    }
    for kind in kinds {
        let about = kind.once_about(write.db(), actor.workspace, &erased);
        let about = about.await?;
        for (one, id, field, edit) in &texts {
            let is_own = one.asked.kind.name() == kind.name();
            if is_own && about.iter().any(|(record, _)| record == id) {
                let Field { name, .. } = field;
                problems.push(Problem {
                    field: Some(name.to_string()),
                    want: edit.want.clone(),
                    ..one.asked.problem(Reason::Erased)
                });
            }
        }
    }
    Ok(problems)
}
