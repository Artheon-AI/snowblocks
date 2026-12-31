//! Writes the records, their phone numbers and what identifies them. The history is not written
//! here.
use std::collections::{BTreeMap, HashSet};

use serde_json::{Value, json};
use uuid::Uuid;

use super::{Done, Found, Happens, identities};
use crate::platform::{Failure, Write};
use crate::records::field::{Type, find as described};
use crate::records::kind::Kinds;

/// Write the records that changed, and what identifies them.
pub(super) async fn store(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    found: &Found,
    done: &[Done],
) -> Result<(), Failure> {
    for kind in kinds {
        let changed = done.iter().filter(|one| one.changes());
        let changed = changed.filter(|one| one.kind.name() == kind.name());
        let mut records: Vec<_> = changed.map(|one| &one.record).collect();
        records.sort_by_key(|record| record.id);
        if !records.is_empty() {
            kind.write(write.db(), workspace, &records).await?;
        }
    }
    phones(write, workspace, done).await?;
    if found.holders.is_empty() {
        return Ok(());
    }
    // Every one of these has a row by now, also one that nobody has at the end.
    let mut left: HashSet<_> = found.holders.keys().cloned().collect();
    let (mut types, mut keys, mut written) = (Vec::new(), Vec::new(), Vec::new());
    let (mut names, mut ids) = (Vec::new(), Vec::new());
    for one in done {
        for (identity, _, value) in one.holds() {
            if left.remove(&identity) {
                types.push(identity.0);
                keys.push(identity.1);
                written.push(value.as_str().unwrap_or_default().to_owned());
                names.push(one.kind.name().to_owned());
                ids.push(one.record.id);
            }
        }
    }
    // One of a record that is not in this save was only looked at.
    let ours: HashSet<_> = done.iter().map(|one| one.record.id).collect();
    left.retain(|identity| {
        let holder = found.holders.get(identity).and_then(Option::as_ref);
        holder.is_none_or(|(_, id)| ours.contains(id))
    });
    let (gone_types, gone_keys): (Vec<_>, Vec<_>) = left.into_iter().unzip();
    sqlx::query!(
        "WITH gone AS (DELETE FROM identities i USING unnest($2::text[], $3::text[]) AS g (type, key)
            WHERE i.workspace_id = $1 AND i.type = g.type AND i.key = g.key
                AND NOT i.trashed)
        UPDATE identities i SET written = h.written, kind = h.kind, record_id = h.record_id
        FROM unnest($4::text[], $5::text[], $6::text[], $7::text[], $8::uuid[])
            AS h (type, key, written, kind, record_id)
        WHERE i.workspace_id = $1 AND i.type = h.type AND i.key = h.key AND NOT i.trashed",
        workspace,
        &gone_types,
        &gone_keys,
        &types,
        &keys,
        &written,
        &names,
        &ids,
    )
    .execute(write.db())
    .await?;
    remember(write, workspace, done).await
}

/// Keep what the records had that go to the trash. It holds nothing there. What one that comes back
/// got again is its own by now.
async fn remember(write: &mut Write, workspace: Uuid, done: &[Done]) -> Result<(), Failure> {
    let back = done.iter().filter(|one| one.happens == Happens::Restored);
    let back: Vec<_> = back.map(|one| one.record.id).collect();
    if !back.is_empty() {
        sqlx::query!(
            "DELETE FROM identities WHERE workspace_id = $1 AND trashed AND record_id = ANY($2)",
            workspace,
            &back,
        )
        .execute(write.db())
        .await?;
    }
    let deleted = done.iter().filter(|one| one.happens == Happens::Deleted);
    let had = deleted.flat_map(|one| {
        let all = identities(one.kind, &one.record.fields);
        all.map(|((of, key), _, written)| {
            json!({ "type": of, "key": key, "written": written, "kind": one.kind.name(),
                "record": one.record.id })
        })
    });
    let had: Vec<_> = had.collect();
    if had.is_empty() {
        return Ok(());
    }
    sqlx::query!(
        "INSERT INTO identities (workspace_id, type, key, written, kind, record_id, trashed)
        SELECT $1, h.*, true FROM jsonb_to_recordset($2)
            AS h (type text, key text, written text, kind text, record uuid)",
        workspace,
        Value::Array(had),
    )
    .execute(write.db())
    .await?;
    Ok(())
}

/// Write the phone numbers of the records that got or lost one.
async fn phones(write: &mut Write, workspace: Uuid, done: &[Done]) -> Result<(), Failure> {
    let (mut touched, mut all) = (Vec::new(), Vec::new());
    for one in done {
        let phone = |name: &str| {
            let of = described(one.kind.fields(), name);
            of.is_some_and(|of| matches!(of.is, Type::Phone))
        };
        let numbers = one.record.fields.iter();
        let numbers = numbers.filter(|(field, _)| phone(&field.name));
        let numbers = numbers.map(|(field, written)| {
            json!({ "kind": one.kind.name(), "record": one.record.id, "key": field.key,
                "written": written, "trashed": one.record.trashed_at.is_some() })
        });
        let moved = matches!(one.happens, Happens::Deleted | Happens::Restored);
        if one.happens == Happens::Added {
            all.extend(numbers);
        } else if moved || one.replaced.iter().any(|replaced| phone(&replaced.field)) {
            touched.push(one.record.id);
            all.extend(numbers);
        }
    }
    if touched.is_empty() && all.is_empty() {
        return Ok(());
    }
    sqlx::query!(
        "WITH given AS (SELECT * FROM jsonb_to_recordset($3)
                AS g (kind text, record uuid, key text, written text, trashed boolean)),
            gone AS (DELETE FROM phones p WHERE p.workspace_id = $1 AND p.record_id = ANY($2)
                AND NOT EXISTS (SELECT FROM given g WHERE g.record = p.record_id AND g.key = p.key))
        INSERT INTO phones AS p (workspace_id, kind, record_id, key, written, trashed)
        SELECT $1, g.* FROM given g
        ON CONFLICT (workspace_id, record_id, key) DO UPDATE
            SET written = excluded.written, trashed = excluded.trashed
            WHERE (p.written, p.trashed) <> (excluded.written, excluded.trashed)",
        workspace,
        &touched,
        Value::Array(all),
    )
    .execute(write.db())
    .await?;
    Ok(())
}

/// How many records there are more of each kind, or fewer.
pub(super) fn more_of_each(done: &[Done]) -> (Vec<String>, Vec<i64>) {
    let mut more: BTreeMap<_, i64> = BTreeMap::new();
    for one in done {
        *more.entry(one.kind.name().to_owned()).or_default() += one.more();
    }
    more.retain(|_, more| *more != 0);
    more.into_iter().unzip()
}

impl Done {
    /// By how much there are more of its kind now that are not in the trash. An entry can go with
    /// the last record it belongs to without first going to the trash.
    const fn more(&self) -> i64 {
        match self.happens {
            Happens::Added | Happens::Restored => 1,
            Happens::Deleted => -1,
            Happens::Erased if self.record.trashed_at.is_none() => -1,
            Happens::Edited | Happens::Erased | Happens::Nothing => 0,
        }
    }
}
