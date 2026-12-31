//! An ordinary save may continue the writing of one person. Decide under the
//! record lock. Nobody waits for a workspace revision while we read the text.
use super::{Actor, Done, Happens, Replaced};
use crate::platform::{Failure, Write};
use sqlx::types::Json;
use uuid::Uuid;

#[derive(Default)]
pub(super) struct Stretch {
    pub starts: bool,
    pub first: Option<i64>,
    pub previous: Option<i64>,
    pub mark: Option<Uuid>,
    pub fields: Option<Vec<Replaced>>,
}

pub(super) async fn writing(
    write: &mut Write,
    actor: &Actor,
    done: &[Done],
) -> Result<Stretch, Failure> {
    let [one] = done else {
        return Ok(Stretch::default());
    };
    let Some(fields) = one
        .kind
        .writing()
        .filter(|_| actor.agent.is_none() && actor.account.is_some())
    else {
        return Ok(Stretch::default());
    };
    // A change of links stands on its own and leaves the writing open.
    if one.happens == Happens::Edited
        && one.replaced.iter().all(|part| {
            super::described(one.kind.fields(), &part.field).is_some_and(|of| of.link().is_some())
        })
    {
        return Ok(Stretch {
            first: Some(0),
            ..Stretch::default()
        });
    }
    let starts = Stretch {
        starts: true,
        ..Stretch::default()
    };
    if one.happens == Happens::Added {
        return Ok(starts);
    }
    if one.happens != Happens::Edited
        || !one
            .replaced
            .iter()
            .all(|part| fields.contains(&part.field.as_str()))
    {
        return Ok(Stretch::default());
    }
    let previous = sqlx::query!(
        r#"SELECT p.revision AS "revision!", p.stretch AS "stretch!", start.mark, first.what,
            p.fields AS "fields?: Json<Vec<Replaced>>"
        FROM (SELECT * FROM changed_records WHERE workspace_id=$1 AND record_id=$2
            AND stretch IS DISTINCT FROM 0 ORDER BY revision DESC LIMIT 1) p
        JOIN record_changes last ON last.workspace_id=$1 AND last.revision=p.revision
        JOIN record_changes start ON start.workspace_id=$1 AND start.revision=p.stretch
        JOIN changed_records first ON first.workspace_id=$1 AND first.revision=p.stretch AND first.place=0
        WHERE last.account_id=$3 AND last.request <> ''
            -- An undo that spared this record has no changed_records row.
            AND NOT EXISTS (SELECT FROM record_changes u WHERE u.workspace_id=$1 AND u.undoes=p.revision)
            AND last.at > statement_timestamp() - interval '10 minutes'
            AND start.at > statement_timestamp() - interval '1 hour'"#,
        actor.workspace,
        one.record.id,
        actor.account
    )
    .fetch_optional(write.db())
    .await?;
    let Some(previous) = previous else {
        return Ok(starts);
    };
    let mut parts = previous.fields.map_or_default(|Json(v)| v);
    // An addition goes to the trash as a whole. Its words are on the record.
    if previous.what != "added" {
        for part in &one.replaced {
            if let Some(old) = parts.iter_mut().find(|old| old.field == part.field) {
                old.after.clone_from(&part.after);
            } else {
                parts.push(part.clone());
            }
        }
    }
    Ok(Stretch {
        starts: false,
        first: Some(previous.stretch),
        previous: Some(previous.revision),
        mark: Some(previous.mark),
        fields: Some(parts),
    })
}
