//! Decide which later edits, links and effects an undo must leave alone.
use super::stayed;
use crate::platform::{Failure, Write};
use crate::records::field::{Description, find as described, id_in};
use crate::records::kind::{Kinds, Undoing};
use crate::records::save::{Actor, Found, Move, Read, Stays, Undoes, What};
use serde_json::Value;
use uuid::Uuid;

/// What came into being goes to the trash, but not what somebody has touched since, and not what
/// others were linked to since. What else the same undo takes back, `own`, does not count.
pub(super) async fn spare(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    (since, own, run): (i64, &[i64], Uuid),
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
        WHERE r.workspace_id = $1 AND r.record_id = ANY($2) AND r.revision <> $3
            -- A change of links can fall between the first and last save.
            AND r.revision > coalesce((SELECT stretch FROM changed_records first
                WHERE first.workspace_id=$1 AND first.revision=$3 AND first.stretch>0),$3)
            AND r.joined_into IS NULL AND r.revision <> ALL($4) AND c.undoes IS NULL AND c.part_of IS NULL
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
    let mut entries = std::collections::HashSet::new();
    for kind in kinds {
        let keeps = kind.linked_to(write.db(), actor.workspace, &going).await?;
        if kind.about().is_some() {
            entries.extend(keeps.iter().map(|(from, _)| *from));
        }
        links.extend(keeps);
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
    let linked = sqlx::query!(
        r#"SELECT DISTINCT l.record AS "record!", l.by AS "source!" FROM unnest($2::uuid[], $3::uuid[]) AS l (by, record)
        JOIN changed_records r ON r.workspace_id = $1 AND r.record_id = l.by AND r.revision >= $4
        -- Earlier saves of this very undo already put their additions in the trash.
        WHERE NOT EXISTS (SELECT FROM changed_records a
            JOIN record_changes u ON u.workspace_id=$1 AND u.undoes=a.revision AND u.run=$5
            JOIN changed_records d ON d.workspace_id=$1 AND d.revision=u.revision
                AND d.record_id=a.record_id AND d.what='deleted'
            WHERE a.workspace_id=$1 AND a.record_id=l.by AND a.what='added' AND in_force($1,u.revision))
        AND (r.what = 'added' OR r.fields @> jsonb_build_array(
            jsonb_build_object('after', jsonb_build_object('id', l.record))))"#,
        actor.workspace,
        &from,
        &to,
        since,run,
    )
    .fetch_all(write.db())
    .await?;
    for one in read {
        let Some(id) = one.asked.id else { continue };
        if changed.contains(&id) {
            one.stays(Stays::Changed);
        } else if one.asked.kind.person().is_some()
            && linked
                .iter()
                .any(|link| link.record == id && entries.contains(&link.source))
        {
            one.stays(Stays::About);
        } else if linked.iter().any(|link| link.record == id) {
            one.stays(Stays::Linked);
        }
    }
    Ok(())
}

/// Leave what something else brings about as well, and that still holds.
pub(super) async fn still_so(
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
