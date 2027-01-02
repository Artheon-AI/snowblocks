//! Who may be the same as somebody, and why. It is asked before a person adds a record, with what
//! they typed until then, and after a command added some.
use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::Reading;
use super::field::{Type, find as described};
use super::kind::{Around, Fields, Kind, Kinds, Loaded, find};
use super::save::{
    Holder, Identity, Whom, added, called, identified, join_domain, nowhere_yet, whom,
    whom_it_brings,
};
use super::shape::Shape;
use crate::platform::{Database, Failure, WorkspaceContext, id};

const MOST: usize = 100;
/// So many of them say enough.
const FEW: usize = 5;
/// The same for those whose name is only almost the same.
const CLOSEST: i64 = 3;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct FindSimilar {
    pub(super) workspace: WorkspaceContext,
    /// Somebody who is not saved yet.
    draft: Option<Draft>,
    /// Or these records, up to 100.
    #[schema(max_items = 100)]
    ids: Option<Vec<String>>,
    /// Or somebody of whom only the name is known, as in a link with `new`.
    called: Option<Called>,
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
#[schema(as = CalledRecord)]
pub(crate) struct Called {
    /// Such as `company`.
    kind: String,
    /// The name, or for a contact also an address.
    name: String,
}

impl Called {
    /// What a save would add for it. One that nobody can add by its name alone has that at least.
    fn draft(&self, kinds: Kinds) -> Result<(&'static dyn Kind, Draft), Failure> {
        let kind = find(kinds, &self.kind).ok_or(Failure::InvalidRequest)?;
        let name = self.name.trim();
        let add = kind.called(name, &Fields::new());
        let add = add.unwrap_or_else(|| Map::from_iter([("name".to_owned(), name.into())]));
        let kind_name = self.kind.clone();
        Ok((
            kind,
            Draft {
                kind: kind_name,
                add,
            },
        ))
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct Draft {
    /// Such as `contact`.
    kind: String,
    /// As in a save. A value that nobody finished typing says nothing yet.
    add: Map<String, Value>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = SimilarRecords)]
pub(crate) struct Found {
    /// Only those that somebody is like.
    similar: Vec<Similar>,
    /// Whom a save would link the draft to by its address, such as the company of a contact.
    links_to: Option<LinksTo>,
    /// For a name that nobody outside the trash has: up to three whose name is almost the same, the
    /// closest one first.
    closest: Vec<Holder>,
}

#[derive(Serialize, ToSchema)]
struct LinksTo {
    kind: &'static str,
    /// None if the save would add them.
    #[schema(value_type = Option<String>)]
    id: Option<Uuid>,
    name: String,
    /// By which they are found, or which the new one gets.
    domain: String,
}

#[derive(Serialize, ToSchema)]
struct Similar {
    /// The record that was asked about. None for the draft.
    #[schema(value_type = Option<String>)]
    id: Option<Uuid>,
    /// Up to five. First those that are not in the trash, and of them those that are the same for
    /// certain.
    records: Vec<Alike>,
}

#[derive(Serialize, ToSchema)]
#[schema(as = SimilarRecord)]
struct Alike {
    #[serde(flatten)]
    record: Holder,
    /// When it went to the trash. Whoever brings it back does not have it twice.
    #[serde(skip_serializing_if = "Option::is_none")]
    trashed_at: Option<String>,
    because: Vec<Because>,
}

/// What they have in common.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = SimilarBecause)]
enum Because {
    /// This and the next two identify somebody, so both cannot be saved.
    Email,
    Profile,
    Domain,
    /// This and the next one only suggest it.
    Name,
    Phone,
}

impl Because {
    fn of(identity: &str) -> Self {
        match identity {
            "profile" => Self::Profile,
            "domain" => Self::Domain,
            _ => Self::Email,
        }
    }
}

/// One that was asked about.
struct Asked {
    kind: &'static dyn Kind,
    /// None for the draft.
    id: Option<Uuid>,
    record: Loaded,
    /// In the order in which they were found, so the one with the very same number is first.
    alike: Vec<(Uuid, String, Vec<Because>)>,
}

impl Asked {
    fn is_like(&mut self, kind: &str, id: Uuid, because: Because) {
        if self.record.id != id {
            match self.alike.iter_mut().find(|(known, ..)| *known == id) {
                Some((_, _, all)) => all.push(because),
                None => self.alike.push((id, kind.to_owned(), vec![because])),
            }
        }
    }
}

pub(super) async fn similar(
    db: &Database,
    kinds: Kinds,
    input: FindSimilar,
    token: &str,
) -> Result<Found, Failure> {
    let mut reading = Reading::open(db, &input.workspace, token).await?;
    let mut links_to = None;
    let mut closest = Vec::new();
    let (only_name, draft) = match (input.called, input.draft, &input.ids) {
        (Some(called), None, None) => {
            let (kind, draft) = called.draft(kinds)?;
            (Some((kind, called.name)), Some(draft))
        }
        (None, draft, _) => (None, draft),
        _ => return Err(Failure::InvalidRequest),
    };
    let mut asked = match (draft, input.ids) {
        (Some(mut draft), None) => {
            let kind = find(kinds, &draft.kind).ok_or(Failure::InvalidRequest)?;
            let shape = Shape::read(reading.write.db(), kinds, reading.workspace).await?;
            nowhere_yet(shape.of(kind), &mut draft.add);
            let mut fields = added(shape.of(kind), &draft.add, &mut Vec::new());
            // A company with only a website gets its name from that.
            join_domain(shape.of(kind), &Fields::new(), &mut fields);
            let around = Around::alone(shape.of(kind));
            kind.settle(&around, &Fields::new(), &mut fields);
            let mut record = Loaded {
                id: Uuid::nil(),
                version: 0,
                trashed_at: None,
                fields,
            };
            let brings = whom_it_brings(shape.of(kind), &draft.add, &record.fields);
            if let Some((mut link, of, domain, written)) = brings {
                let of = find(kinds, of).ok_or(Failure::Unavailable)?;
                links_to = would_link(&mut reading, of, &domain, &written, &record.fields).await?;
                // Then it is somewhere, as if somebody had said so. Nobody is at a new one yet.
                if let Some(to) = &links_to {
                    link.key = to.id.unwrap_or_default().to_string();
                    record.fields.insert(link, Value::Null);
                }
            }
            vec![(kind, record)]
        }
        (None, Some(ids)) if ids.len() <= MOST => {
            let ids: Vec<_> = ids.iter().filter_map(|one| id(one)).collect();
            reading.records(kinds, &ids).await?.into_values().collect()
        }
        _ => return Err(Failure::InvalidRequest),
    }
    .into_iter()
    .map(|(kind, record): (&'static dyn Kind, Loaded)| Asked {
        kind,
        id: Some(record.id).filter(|id| !id.is_nil()),
        record,
        alike: Vec::new(),
    })
    .collect::<Vec<_>>();
    by_identity(&mut reading, &mut asked).await?;
    by_phone(&mut reading, &mut asked).await?;
    for kind in kinds {
        by_name(&mut reading, *kind, &mut asked).await?;
    }

    if let Some((kind, name)) = &only_name
        && let [one] = asked.as_mut_slice()
    {
        let limit = i64::try_from(FEW).unwrap_or_default();
        let same = kind.titled(reading.write.db(), reading.workspace, name.trim(), limit);
        for id in same.await? {
            one.is_like(kind.name(), id, Because::Name);
        }
    }

    let similar = with_names(&mut reading, kinds, asked).await?;
    let mut found = similar.iter().flat_map(|one| &one.records);
    if let Some((kind, name)) = only_name
        && found.all(|one| one.trashed_at.is_some())
    {
        closest = closest_to(&mut reading, kind, name.trim()).await?;
    }
    Ok(Found {
        similar,
        links_to,
        closest,
    })
}

/// Who is alike, with their names. Those in the trash stand last.
async fn with_names(
    reading: &mut Reading,
    kinds: Kinds,
    mut asked: Vec<Asked>,
) -> Result<Vec<Similar>, Failure> {
    let names = asked
        .iter()
        .flat_map(|one| one.alike.iter().map(|(id, ..)| *id));
    let names: Vec<_> = names.collect::<HashSet<_>>().into_iter().collect();
    let names = reading.records(kinds, &names).await?;
    for one in &mut asked {
        one.alike.retain(|(id, ..)| names.contains_key(id));
    }
    let mut similar = Vec::new();
    for one in asked.into_iter().filter(|one| !one.alike.is_empty()) {
        let records = one.alike.into_iter().map(|(id, kind, mut because)| {
            because.sort_unstable();
            because.dedup();
            let name = names.get(&id);
            let trashed_at = name.and_then(|(_, record)| record.trashed_at.clone());
            let name = name.map_or_default(|(kind, record)| called(*kind, &record.fields));
            Alike {
                record: Holder { kind, id, name },
                trashed_at,
                because,
            }
        });
        let mut records: Vec<_> = records.collect();
        records.sort_by(|a, b| {
            let place = |one: &Alike| one.trashed_at.is_some();
            (place(a), &a.because).cmp(&(place(b), &b.because))
        });
        records.truncate(FEW);
        similar.push(Similar {
            id: one.id,
            records,
        });
    }
    Ok(similar)
}

async fn closest_to(
    reading: &mut Reading,
    kind: &'static dyn Kind,
    name: &str,
) -> Result<Vec<Holder>, Failure> {
    let workspace = reading.workspace;
    let ids = kind
        .close(reading.write.db(), workspace, name, CLOSEST)
        .await?;
    let mut loaded = kind.summary(reading.write.db(), workspace, &ids).await?;
    loaded.sort_by_key(|one| ids.iter().position(|id| *id == one.id));
    let holders = loaded.into_iter().map(|one| Holder {
        kind: kind.name().to_owned(),
        id: one.id,
        name: called(kind, &one.fields),
    });
    Ok(holders.collect())
}

/// The save decides it with the same function, when it is there.
async fn would_link(
    reading: &mut Reading,
    kind: &'static dyn Kind,
    domain: &str,
    written: &str,
    by: &Fields,
) -> Result<Option<LinksTo>, Failure> {
    let workspace = reading.workspace;
    let holder = sqlx::query!(
        "SELECT kind, record_id FROM identities
        WHERE workspace_id = $1 AND type = 'domain' AND key = $2 AND NOT trashed",
        workspace,
        domain,
    )
    .fetch_optional(reading.write.db())
    .await?;
    let holder = holder.map(|row| (row.kind, row.record_id));
    let may = kind.is_brought(reading.write.db(), workspace).await?;
    let (id, fields) = match whom(kind, written, by, holder.as_ref(), may) {
        None => return Ok(None),
        Some(Whom::New(fields)) => (None, fields),
        Some(Whom::There(id)) => {
            let there = kind.load(reading.write.db(), workspace, &[id]).await?;
            let there = there.into_iter().next().ok_or(Failure::Unavailable)?;
            (Some(id), there.fields)
        }
    };
    Ok(Some(LinksTo {
        kind: kind.name(),
        id,
        name: called(kind, &fields),
        domain: written.to_owned(),
    }))
}

async fn by_identity(reading: &mut Reading, asked: &mut [Asked]) -> Result<(), Failure> {
    let mut wanted: HashMap<Identity, Vec<usize>> = HashMap::new();
    for (at, one) in asked.iter().enumerate() {
        for (field, value) in &one.record.fields {
            for identity in identified(one.kind.fields(), field, value) {
                wanted.entry(identity).or_default().push(at);
            }
        }
    }
    if wanted.is_empty() {
        return Ok(());
    }
    let (types, keys): (Vec<_>, Vec<_>) = wanted.keys().cloned().unzip();
    let rows = sqlx::query!(
        "SELECT i.type, i.key, i.kind, i.record_id FROM identities i
        JOIN unnest($2::text[], $3::text[]) AS g (type, key) ON i.type = g.type AND i.key = g.key
        WHERE i.workspace_id = $1",
        reading.workspace,
        &types,
        &keys,
    )
    .fetch_all(reading.write.db())
    .await?;
    for row in rows {
        let because = Because::of(&row.r#type);
        for at in wanted.get(&(row.r#type, row.key)).into_iter().flatten() {
            asked[*at].is_like(&row.kind, row.record_id, because);
        }
    }
    Ok(())
}

/// Numbers are alike when their last nine digits are.
async fn by_phone(reading: &mut Reading, asked: &mut [Asked]) -> Result<(), Failure> {
    let (mut places, mut kinds, mut keys) = (Vec::new(), Vec::new(), Vec::new());
    for (at, one) in asked.iter().enumerate() {
        for field in phones(one.kind, &one.record.fields) {
            places.push(i32::try_from(at).map_err(|_| Failure::InvalidRequest)?);
            kinds.push(one.kind.name().to_owned());
            keys.push(field.to_owned());
        }
    }
    if keys.is_empty() {
        return Ok(());
    }
    let own: Vec<_> = asked.iter().map(|one| one.record.id).collect();
    let rows = sqlx::query!(
        r#"SELECT g.at AS "at!", g.kind AS "kind!", found.record_id AS "id!"
        FROM unnest($2::int[], $3::text[], $4::text[]) AS g (at, kind, key)
        CROSS JOIN LATERAL (SELECT p.record_id, p.trashed, p.key FROM phones p
            WHERE p.workspace_id = $1 AND p.tail = right(g.key, 9) AND p.kind = g.kind
                AND p.record_id <> ($5::uuid[])[g.at + 1]
            ORDER BY p.trashed, p.key <> g.key, p.record_id LIMIT $6) found
        ORDER BY found.trashed, found.key <> g.key, found.record_id"#,
        reading.workspace,
        &places,
        &kinds,
        &keys,
        &own,
        i64::try_from(FEW).unwrap_or_default(),
    )
    .fetch_all(reading.write.db())
    .await?;
    for row in rows {
        let at = usize::try_from(row.at).map_err(|_| Failure::Unavailable)?;
        asked[at].is_like(&row.kind, row.id, Because::Phone);
    }
    Ok(())
}

fn phones<'a>(kind: &'static dyn Kind, fields: &'a Fields) -> impl Iterator<Item = &'a str> {
    let phones = fields.keys().filter(|field| {
        let of = described(kind.fields(), &field.name);
        of.is_some_and(|of| matches!(of.is, Type::Phone))
    });
    phones.map(|field| field.key.as_str())
}

async fn by_name(
    reading: &mut Reading,
    kind: &'static dyn Kind,
    asked: &mut [Asked],
) -> Result<(), Failure> {
    let of = asked.iter().enumerate();
    let of = of.filter(|(_, one)| one.kind.name() == kind.name());
    let (places, these): (Vec<_>, Vec<_>) = of.map(|(at, one)| (at, one.record.clone())).unzip();
    if these.is_empty() {
        return Ok(());
    }
    let limit = i64::try_from(FEW).unwrap_or_default();
    let workspace = reading.workspace;
    let alike = kind.alike(reading.write.db(), workspace, &these, limit);
    for (at, id) in alike.await? {
        asked[places[at]].is_like(kind.name(), id, Because::Name);
    }
    Ok(())
}
