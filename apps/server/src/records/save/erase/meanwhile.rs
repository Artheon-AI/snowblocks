//! A save that waited while somebody was erased. It was typed before that, so its text can still name
//! them, and by now nobody can tell.
use uuid::Uuid;

use super::super::request::{Problem, Reason};
use super::super::{Actor, Read, What};
use crate::platform::{Database, Failure, WorkspaceContext, Write, id};
use crate::records::field::find as described;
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
    data: &[super::super::SaveRecord],
    found: &super::super::Found,
) -> Result<Vec<Problem>, Failure> {
    let mut problems = Vec::new();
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
    if !erased.is_empty() {
        for one in read {
            if super::super::found::subjects(one)
                .iter()
                .any(|(_, id)| erased.contains(id))
            {
                problems.push(one.asked.problem(Reason::Erased));
            }
        }
    }
    let mut texts = Vec::new();
    for one in read {
        let (What::Change(edits, _), Some(id)) = (&one.what, one.asked.id) else {
            continue;
        };
        for edit in edits {
            let Some(of) = described(one.fields, &edit.field.name) else {
                continue;
            };
            if of.is_typed() && edit.saw != edit.want {
                texts.push((one, id, of, edit));
            }
        }
    }
    if texts.is_empty() {
        return Ok(problems);
    }
    // A withdrawn mention no longer has a row after the erase. Its entry
    // has a version in that revision, even if its raw text did not change.
    let ids: Vec<_> = texts.iter().map(|(_, id, ..)| *id).collect();
    let touched = sqlx::query!(
        "SELECT DISTINCT ON (r.record_id) r.record_id, r.version, r.revision
        FROM changed_records r
        WHERE r.workspace_id=$1 AND r.record_id=ANY($2) AND EXISTS (
            SELECT FROM changed_records e WHERE e.workspace_id=$1
                AND e.revision=r.revision AND e.what='erased')
        ORDER BY r.record_id, r.revision DESC",
        actor.workspace,
        &ids
    )
    .fetch_all(write.db())
    .await?;
    texts.retain(|(one, id, of, edit)| {
        let version = data.get(one.asked.at).and_then(|input| input.version);
        // Another line of a document is put together with what is there now. Any other text is
        // refused anyway if somebody changed it since.
        let apart = of.document
            && found
                .records
                .get(id)
                .is_some_and(|record| record.fields.get(&edit.field) != edit.saw.as_ref());
        let stale = touched.iter().any(|r| {
            r.record_id == *id
                && (r.revision > since || version.map_or(apart, |version| version < r.version))
        });
        if stale {
            problems.push(Problem {
                field: Some(edit.field.name.to_string()),
                want: edit.want.clone(),
                ..one.asked.problem(Reason::Erased)
            });
        }
        !stale
    });
    if texts.is_empty() || erased.is_empty() {
        return Ok(problems);
    }
    for kind in kinds {
        let about = kind.once_about(write.db(), actor.workspace, &erased);
        let about = about.await?;
        for (one, id, _, edit) in &texts {
            let is_own = one.asked.kind.name() == kind.name();
            if is_own && about.iter().any(|(record, _)| record == id) {
                let Field { name, .. } = &edit.field;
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
