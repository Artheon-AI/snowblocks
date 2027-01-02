//! What is there now, and the locks on it: the records, what identifies somebody, and the records
//! that a new link leads to.
use std::collections::{BTreeSet, HashMap, HashSet};

use uuid::Uuid;

use super::{Found, Identity, Read, called};
use crate::platform::{Failure, Role, Write};
use crate::records::field::{Description, Type, find as described, id_in};
use crate::records::kind::{Fields, Kind, Kinds, Loaded, find};
use crate::records::shape::Shape;

/// A record that another one links to.
pub(super) struct There {
    pub(super) trashed: bool,
    pub(super) name: String,
}

impl There {
    pub(super) fn new(kind: &'static dyn Kind, fields: &Fields, trashed: bool) -> Self {
        Self {
            name: called(kind, fields),
            trashed,
        }
    }
}

impl Found {
    /// `beside` are records that the save holds although nobody names them.
    pub(super) async fn hold(
        write: &mut Write,
        workspace: Uuid,
        kinds: Kinds,
        shape: &Shape,
        read: &[Read<'_>],
        beside: &BTreeSet<(&'static str, Uuid)>,
    ) -> Result<Self, Failure> {
        let nothing = HashMap::new();
        Self::with(write, workspace, kinds, shape, read, beside, nothing).await
    }

    /// As `hold`, with records that this change locked and then loaded already.
    pub(super) async fn with(
        write: &mut Write,
        workspace: Uuid,
        kinds: Kinds,
        shape: &Shape,
        read: &[Read<'_>],
        beside: &BTreeSet<(&'static str, Uuid)>,
        mut records: HashMap<Uuid, Loaded>,
    ) -> Result<Self, Failure> {
        let subjects: HashSet<_> = read.iter().flat_map(subjects).collect();
        let mut brought = HashSet::new();
        let mut more: Vec<(Uuid, &str, Uuid)> = Vec::new();
        for kind in kinds {
            let edited = read.iter().map(|one| one.asked).filter(|one| !one.is_new());
            let edited = edited.filter(|one| one.kind.name() == kind.name());
            let mut ids: Vec<_> = edited.filter_map(|one| one.id).collect();
            let others = beside
                .iter()
                .copied()
                .chain(more.iter().map(|&(_, kind, id)| (kind, id)))
                .filter(|(of, _)| *of == kind.name());
            ids.extend(others.map(|(_, id)| id));
            ids.retain(|id| !records.contains_key(id));
            // Hold a new subject before the entry, in the same order as
            // erase and undo. Otherwise they can miss a link about to commit.
            let own = ids.len();
            ids.extend(
                subjects
                    .iter()
                    .filter(|(of, id)| of == kind.name() && !records.contains_key(id))
                    .map(|(_, id)| id),
            );
            if !ids.is_empty() {
                kind.lock(write.db(), workspace, &ids).await?;
            }
            ids.truncate(own);
            if !ids.is_empty() {
                // The statement that waited still sees what was there before the wait. From here
                // on only this save changes these records and what identifies them.
                let loaded = kind.load(write.db(), workspace, &ids).await?;
                records.extend(loaded.into_iter().map(|record| (record.id, record)));
            }
            if let Some(watches) = kind.watches() {
                let current: Vec<_> = read
                    .iter()
                    .filter_map(|one| {
                        let super::What::Change(edits, None) = &one.what else {
                            return None;
                        };
                        if one.asked.kind.name() != kind.name() || one.asked.replaces {
                            return None;
                        }
                        let record = records.get(&one.asked.id?)?;
                        edits
                            .iter()
                            .any(|edit| {
                                let before = record.fields.get(&edit.field);
                                let after = edit.want.as_ref();
                                before != after && watches(&edit.field.name, before, after)
                            })
                            .then_some(record)
                    })
                    .collect();
                if !current.is_empty() {
                    let around = crate::records::Around::alone(shape.of(*kind));
                    more.extend(
                        kind.companions(write.db(), workspace, around, &current)
                            .await?,
                    );
                }
            }
            let mut brings = read.iter().filter_map(|one| one.brings.as_ref());
            if brings.any(|one| one.kind.name() == kind.name())
                && kind.is_brought(write.db(), workspace).await?
            {
                brought.insert(kind.name());
            }
        }
        let holders = holders(write, workspace, read, &records).await?;
        // Whoever left the ID to us got a new one.
        let chosen = read.iter().map(|one| one.asked).filter(|one| one.is_new());
        let chosen = chosen.filter(|one| one.named.is_some());
        let chosen: Vec<_> = chosen.filter_map(|one| one.id).collect();
        let used = if chosen.is_empty() {
            Vec::new()
        } else {
            // The history finds a change and a run by their own IDs, so none of them is free either.
            sqlx::query_scalar!(
                r#"SELECT record_id AS "id!" FROM changed_records
                WHERE workspace_id = $1 AND record_id = ANY($2) AND what = 'added'
                UNION ALL SELECT mark FROM record_changes WHERE workspace_id = $1 AND mark = ANY($2)
                UNION ALL SELECT run FROM record_changes WHERE workspace_id = $1 AND run = ANY($2)"#,
                workspace,
                &chosen,
            )
            .fetch_all(write.db())
            .await?
        };
        Ok(Self {
            companions: more,
            holders,
            used: used.into_iter().collect(),
            linked: linked(write, workspace, kinds, read, &records).await?,
            records,
            members: members(write, workspace, read).await?,
            brought,
            today: shape.today.clone(),
            follows: Vec::new(),
        })
    }
}

/// Which of the records that the save links to are there. One that borrows its name can get that of
/// a record that it links to already.
async fn linked(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    read: &[Read<'_>],
    records: &HashMap<Uuid, Loaded>,
) -> Result<HashMap<(&'static str, Uuid), There>, Failure> {
    let mut wanted: HashMap<&'static str, HashSet<Uuid>> = HashMap::new();
    for one in read {
        let inherits = matches!(&one.what,super::What::Change(edits,_) if edits.iter().any(|edit| one.asked.kind.inherited(&edit.field.name).is_some()));
        let all = one.borrows() || inherits;
        let own = one
            .asked
            .id
            .filter(|_| all || !one.setting.is_empty())
            .and_then(|id| records.get(&id));
        let current = own
            .into_iter()
            .flat_map(|one| &one.fields)
            .filter(|(field, _)| all || one.setting.contains(&field.name.as_ref()));
        for (field, value) in one.values().chain(current) {
            let link = described(one.fields, &field.name).and_then(Description::link);
            if let (Some(target), Some(id)) =
                (link.and_then(|link| link.target(value)), id_in(value))
            {
                wanted.entry(target).or_default().insert(id);
            }
        }
    }
    let mut there = HashMap::new();
    for (kind, ids) in wanted {
        let ids: Vec<_> = ids.into_iter().collect();
        let kind = find(kinds, kind).ok_or(Failure::Unavailable)?;
        let loaded = kind.load(write.db(), workspace, &ids).await?.into_iter();
        there.extend(loaded.map(|record| {
            let trashed = record.trashed_at.is_some();
            (
                (kind.name(), record.id),
                There::new(kind, &record.fields, trashed),
            )
        }));
    }
    Ok(there)
}

/// Which of the people that the save names are members, and what they may do. A change of their
/// role holds the membership `FOR UPDATE`, so it waits for this save, or this save waits and reads
/// the new role.
pub(super) async fn members(
    write: &mut Write,
    workspace: Uuid,
    read: &[Read<'_>],
) -> Result<HashMap<Uuid, Role>, Failure> {
    let mut wanted = HashSet::new();
    for one in read {
        let people = one.values().filter(|(field, _)| {
            let of = described(one.fields, &field.name);
            of.is_some_and(|of| matches!(of.is, Type::Person { .. }))
        });
        wanted.extend(people.filter_map(|(_, value)| id_in(value)));
    }
    if wanted.is_empty() {
        return Ok(HashMap::new());
    }
    let there = sqlx::query!(
        r#"SELECT account_id, role AS "role: Role" FROM memberships
        WHERE workspace_id = $1 AND account_id = ANY($2) ORDER BY account_id FOR KEY SHARE"#,
        workspace,
        &wanted.into_iter().collect::<Vec<_>>(),
    )
    .fetch_all(write.db())
    .await?;
    let there = there.into_iter().map(|one| (one.account_id, one.role));
    Ok(there.collect())
}

/// Hold everything that identifies somebody in this save, and say who has it.
async fn holders(
    write: &mut Write,
    workspace: Uuid,
    read: &[Read<'_>],
    records: &HashMap<Uuid, Loaded>,
) -> Result<HashMap<Identity, Option<(String, Uuid)>>, Failure> {
    let (claims, free) = claim(write, workspace, read, records).await?;
    let mut holders: HashMap<Identity, Option<(String, Uuid)>> =
        claims.iter().map(|claim| (claim.clone(), None)).collect();
    if free.len() == claims.len() {
        return Ok(holders);
    }
    // Again a statement after the one that waited.
    let taken = claims.into_iter().filter(|claim| !free.contains(claim));
    for (identity, kind, id) in holding(write, workspace, taken).await? {
        holders.insert(identity, Some((kind, id)));
    }
    Ok(holders)
}

/// Hold everything that the save adds or takes away and that identifies somebody. What was free is
/// ours from here on, so somebody who wants the same waits. All of it is in one order for every
/// save, or two of them wait for each other. Gives all, and those that were free.
async fn claim(
    write: &mut Write,
    workspace: Uuid,
    read: &[Read<'_>],
    records: &HashMap<Uuid, Loaded>,
) -> Result<(HashSet<Identity>, HashSet<Identity>), Failure> {
    let mut claims = HashMap::new();
    for one in read {
        if let Some(id) = one.asked.id {
            for claim in one.identities(records) {
                claims.entry(claim).or_insert((one.asked.kind.name(), id));
            }
        }
    }
    // Two people who add the first two contacts of a company get one company.
    for one in read.iter().filter_map(|one| one.brings.as_ref()) {
        let claim = ("domain".to_owned(), one.domain.clone());
        claims.entry(claim).or_insert((one.kind.name(), one.id));
    }
    if claims.is_empty() {
        return Ok((HashSet::new(), HashSet::new()));
    }
    let (mut types, mut keys) = (Vec::new(), Vec::new());
    let (mut kinds, mut ids) = (Vec::new(), Vec::new());
    for ((of, key), (kind, id)) in &claims {
        types.push(of.clone());
        keys.push(key.clone());
        kinds.push((*kind).to_owned());
        ids.push(*id);
    }
    // An update that touches nothing still locks the row that is in the way.
    let free = sqlx::query!(
        r#"INSERT INTO identities (workspace_id, type, key, written, kind, record_id)
        SELECT $1, c.type, c.key, c.key, c.kind, c.record_id
        FROM unnest($2::text[], $3::text[], $4::text[], $5::uuid[])
            AS c (type, key, kind, record_id)
        ORDER BY c.type COLLATE "C", c.key COLLATE "C"
        ON CONFLICT (workspace_id, type, key) WHERE NOT trashed DO UPDATE SET key = excluded.key WHERE false
        RETURNING type, key"#,
        workspace,
        &types,
        &keys,
        &kinds,
        &ids,
    )
    .fetch_all(write.db())
    .await?;
    let free = free.into_iter().map(|row| (row.r#type, row.key)).collect();
    Ok((claims.into_keys().collect(), free))
}

/// Which record has each of these now, if any.
pub(super) async fn holding(
    write: &mut Write,
    workspace: Uuid,
    wanted: impl IntoIterator<Item = Identity>,
) -> Result<Vec<(Identity, String, Uuid)>, Failure> {
    let (types, keys): (Vec<_>, Vec<_>) = wanted.into_iter().unzip();
    // One after the other by the index. As a plain join PostgreSQL can read all of a workspace.
    let rows = sqlx::query!(
        r#"SELECT asked.type AS "type!", asked.key AS "key!", i.kind, i.record_id
        FROM unnest($2::text[], $3::text[]) AS asked (type, key)
        CROSS JOIN LATERAL (SELECT kind, record_id FROM identities
            WHERE workspace_id = $1 AND type = asked.type AND key = asked.key AND NOT trashed
            LIMIT 1) i"#,
        workspace,
        &types,
        &keys,
    )
    .fetch_all(write.db())
    .await?;
    let rows = rows.into_iter();
    Ok(rows
        .map(|row| ((row.r#type, row.key), row.kind, row.record_id))
        .collect())
}

/// Records this save can newly link to, including the first mention of
/// somebody in the trash. The locks are scoped to this workspace.
pub(super) fn subjects(one: &Read<'_>) -> Vec<(String, Uuid)> {
    use snowblocks_actions::document;
    let Some(about) = one.asked.kind.about() else {
        return Vec::new();
    };
    let mut ids = Vec::new();
    let mut mentions = |text: &str| {
        if text.contains("@[") {
            ids.extend(
                document::mentions(&document::read(text))
                    .filter(|m| m.mention != "member")
                    .filter_map(|m| Some((m.mention.clone(), Uuid::parse_str(&m.id).ok()?))),
            );
        }
    };
    if let super::Given::Append(text) = one.asked.given {
        mentions(text);
    }
    for of in one.fields.iter().filter(|of| of.document) {
        if let Some(text) = one.wants(&of.key).and_then(serde_json::Value::as_str) {
            mentions(text);
        }
    }
    ids.extend(
        one.values()
            .filter(|(of, _)| of.name == about)
            .filter_map(|(_, link)| Some((link["kind"].as_str()?.to_owned(), id_in(link)?))),
    );
    ids
}
