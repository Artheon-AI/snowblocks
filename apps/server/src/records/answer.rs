//! Records as an answer has them, with the records that they link to and the people whom they name.
//! All of one answer is read at one moment.
use std::collections::{HashMap, HashSet};

use serde::Serialize;
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use super::field::{Description, Type, find as described, id_in};
use super::kind::{Kind, Kinds, Loaded, find};
use super::shape::Shape;
use crate::accounts::Named;
use crate::platform::{Database, Failure, WorkspaceContext, Write, digest, id};

/// A record as it is saved. Beside these it has the fields of its kind that say something. One that
/// it can have several of is a list. A full document also has mentions when it names
/// others, one {kind, id, name} per target with the name visible today, and `trashed_at`
/// while it is in the trash. An erased one is called such as Removed contact. Summaries
/// have partial set to true and only the excerpt, with those names filled in.
#[derive(Debug, Serialize, ToSchema)]
pub(crate) struct Record {
    kind: String,
    #[schema(value_type = String)]
    id: Uuid,
    /// How often it was saved. Of two answers about one record the higher one counts.
    version: i64,
    /// When it went to the trash. Without it the record is not there. A record that links to one in
    /// the trash keeps the link, and nobody shows it.
    #[serde(skip_serializing_if = "Option::is_none")]
    trashed_at: Option<String>,
    /// What to call it. Empty if it has no name.
    name: String,
    #[serde(flatten)]
    fields: Map<String, Value>,
}

impl Record {
    pub(super) fn new(shape: &Shape, kind: &dyn Kind, record: &Loaded) -> Self {
        let mut fields = Map::new();
        // Every record says its name, whether that is one of its fields or not.
        for (field, value) in record
            .fields
            .iter()
            .filter(|(field, _)| field.name != "name")
        {
            if field.name.starts_with("own.") && described(shape.of(kind), &field.name).is_none() {
                continue;
            }
            if field.repeats() {
                let all = fields
                    .entry(field.name.to_string())
                    .or_insert_with(|| Vec::<Value>::new().into());
                if let Value::Array(all) = all {
                    all.push(value.clone());
                }
            } else {
                fields.insert(field.name.to_string(), value.clone());
            }
        }
        for of in kind.fields() {
            let links = of.link().zip(fields.get_mut(&*of.key));
            if let Some((link, Value::Array(all))) = links {
                link.sort(all);
            }
        }
        Self {
            kind: kind.name().to_owned(),
            id: record.id,
            version: record.version,
            trashed_at: record.trashed_at.clone(),
            name: kind.title(&record.fields),
            fields,
        }
    }

    pub(super) const fn id(&self) -> Uuid {
        self.id
    }

    /// The same with a field that the answer worked out.
    pub(super) fn with(mut self, field: &str, value: Value) -> Self {
        self.fields.insert(field.to_owned(), value);
        self
    }
}

/// Somebody whom a record names by the ID of their account.
#[derive(Debug, Clone, Serialize, serde::Deserialize, ToSchema)]
#[schema(as = RecordPerson)]
pub(crate) struct Somebody {
    #[schema(value_type = String)]
    pub(super) account_id: Uuid,
    #[serde(flatten)]
    pub(super) person: Named,
    /// Whether they are no member any more.
    left: bool,
}

/// Everything that one answer needs, of one moment. Drop it at the end.
pub(super) struct Reading {
    pub(super) write: Write,
    pub(super) workspace: Uuid,
    /// Who reads.
    pub(super) account: Option<Uuid>,
    pub(super) revision: i64,
    pub(super) mark: String,
}

impl Reading {
    /// Check who reads. It is the first statement, so the access is of the same moment as well.
    pub(super) async fn open(
        db: &Database,
        workspace: &WorkspaceContext,
        token: &str,
    ) -> Result<Self, Failure> {
        let mut write = Write::reading(db).await?;
        let reader = sqlx::query!(
            r#"SELECT r.workspace_id AS "id?", r.revision AS "revision!", r.mark AS "mark?"
            FROM record_reader($1,$2,$3,$4,$5) r"#,
            digest(token),
            workspace.actor.instance_id,
            workspace.actor.account_id,
            workspace.workspace_id,
            workspace.membership_id,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Unauthorized)?;
        Ok(Self {
            workspace: reader.id.ok_or(Failure::Forbidden)?,
            account: id(&workspace.actor.account_id),
            revision: reader.revision,
            mark: reader.mark.ok_or(Failure::Unavailable)?,
            write,
        })
    }

    /// Those of these records that are there, whatever kind they are.
    /// Most answers need only the short form.
    pub(super) async fn records(
        &mut self,
        kinds: Kinds,
        ids: &[Uuid],
    ) -> Result<HashMap<Uuid, (&'static dyn Kind, Loaded)>, Failure> {
        self.load(kinds, ids, false).await
    }

    pub(super) async fn load(
        &mut self,
        kinds: Kinds,
        ids: &[Uuid],
        whole: bool,
    ) -> Result<HashMap<Uuid, (&'static dyn Kind, Loaded)>, Failure> {
        if ids.is_empty() {
            return Ok(HashMap::new());
        }
        let names = sqlx::query_scalar!(
            "SELECT DISTINCT kind FROM changed_records
            WHERE workspace_id = $1 AND record_id = ANY($2) AND what = 'added'",
            self.workspace,
            ids,
        )
        .fetch_all(self.write.db())
        .await?;
        let mut records = HashMap::new();
        for kind in names.iter().filter_map(|name| find(kinds, name)) {
            let records_of_kind = if whole {
                kind.load(self.write.db(), self.workspace, ids)
            } else {
                kind.summary(self.write.db(), self.workspace, ids)
            };
            for record in records_of_kind.await? {
                records.insert(record.id, (kind, record));
            }
        }
        Ok(records)
    }

    /// The records that these values lead to, each once and none that the answer has already.
    pub(super) async fn linked(
        &mut self,
        kinds: Kinds,
        shape: &Shape,
        values: &[Said<'_>],
        known: &HashSet<Uuid>,
    ) -> Result<Vec<Record>, Failure> {
        let mut wanted: HashMap<&'static str, HashSet<Uuid>> = HashMap::new();
        for &(kind, field, value) in values {
            let link = described(kind.fields(), field).and_then(Description::link);
            if let (Some(target), Some(id)) =
                (link.and_then(|link| link.target(value)), id_in(value))
                && !known.contains(&id)
            {
                wanted.entry(target).or_default().insert(id);
            }
        }
        let mut groups = Vec::with_capacity(wanted.len());
        for (name, ids) in wanted {
            let kind = find(kinds, name).ok_or(Failure::Unavailable)?;
            let mut ids: Vec<_> = ids.into_iter().collect();
            ids.sort_unstable();
            groups.push((kind, ids));
        }
        groups.sort_unstable_by_key(|(kind, _)| kind.name());
        super::query::linked(self.write.db(), self.workspace, shape, groups).await
    }

    /// Everybody whom these values name, each once.
    pub(super) async fn people(
        &mut self,
        shape: &Shape,
        values: &[Said<'_>],
    ) -> Result<Vec<Somebody>, Failure> {
        let person = |&&(kind, field, _): &&Said<'_>| {
            let of = described(shape.of(kind), field);
            of.is_some_and(|of| matches!(of.is, Type::Person { .. }))
        };
        let named = values.iter().filter(person);
        let named: HashSet<_> = named.filter_map(|(.., value)| id_in(value)).collect();
        if named.is_empty() {
            return Ok(Vec::new());
        }
        let people = sqlx::query!(
            r#"SELECT a.id, a.username, a.name, NOT EXISTS (SELECT FROM memberships m
                WHERE m.workspace_id = $1 AND m.account_id = a.id) AS "left!"
            FROM accounts a WHERE a.id = ANY($2) ORDER BY a.username"#,
            self.workspace,
            &named.into_iter().collect::<Vec<_>>(),
        )
        .fetch_all(self.write.db())
        .await?;
        let people = people.into_iter().map(|row| Somebody {
            account_id: row.id,
            person: Named {
                username: row.username,
                name: row.name,
            },
            left: row.left,
        });
        Ok(people.collect())
    }
}

/// A value in an answer, with the kind and the field that it is of.
pub(super) type Said<'a> = (&'static dyn Kind, &'a str, &'a Value);

/// Everything that these records say.
pub(super) fn values<'a>(records: &'a [(&'static dyn Kind, Loaded)]) -> Vec<Said<'a>> {
    let mut all = Vec::new();
    for (kind, record) in records {
        let fields = record.fields.iter();
        all.extend(fields.map(|(field, value)| (*kind, &*field.name, value)));
    }
    all
}

impl Reading {
    /// Resolve all excerpts in one read, against the same snapshot as the history.
    pub(super) async fn shorten<'a>(
        &mut self,
        kinds: Kinds,
        rows: impl Iterator<Item = (&'a str, &'a mut [super::save::Replaced])>,
    ) -> Result<(), Failure> {
        use snowblocks_actions::document;
        let mut places = Vec::new();
        let mut excerpts = Vec::new();
        for (name, changes) in rows {
            let Some(kind) = find(kinds, name) else {
                continue;
            };
            for change in changes {
                if !described(kind.fields(), &change.field).is_some_and(|field| field.document) {
                    continue;
                }
                for value in change.before.iter_mut().chain(&mut change.after) {
                    if let Some(text) = value.as_str() {
                        excerpts.push(document::words(&document::read(text)).excerpt);
                        places.push(value);
                    }
                }
            }
        }
        if places.is_empty() {
            return Ok(());
        }
        let words = sqlx::query_scalar!(
            "SELECT document_excerpt($1, pieces)
            FROM jsonb_array_elements($2) WITH ORDINALITY p(pieces, at) ORDER BY at",
            self.workspace,
            serde_json::json!(excerpts)
        )
        .fetch_all(self.write.db())
        .await?;
        for (value, excerpt) in places.into_iter().zip(words) {
            *value = serde_json::json!({"partial": true, "excerpt": excerpt.unwrap_or_default()});
        }
        Ok(())
    }

    /// Resolve mentions after rolling back to a requested version. Names are always current.
    pub(super) async fn with_names(
        &mut self,
        kinds: Kinds,
        records: &mut [Record],
    ) -> Result<(), Failure> {
        use snowblocks_actions::document;
        use std::collections::BTreeSet;
        let mut ids = Vec::new();
        let mut references = Vec::new();
        for record in &*records {
            let Some(kind) = find(kinds, &record.kind) else {
                continue;
            };
            for field in kind.fields().iter().filter(|of| of.document) {
                let Some(text) = record.fields.get(&*field.key).and_then(Value::as_str) else {
                    continue;
                };
                let blocks = document::read(text);
                let mentions: BTreeSet<_> = document::mentions(&blocks).collect();
                if !mentions.is_empty() {
                    ids.push(record.id);
                    references.push(serde_json::json!(mentions));
                }
            }
        }
        if ids.is_empty() {
            return Ok(());
        }
        let rows = sqlx::query!(
            r#"SELECT d.id AS "id!", jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
            'kind', m->>'mention', 'id', m->>'id', 'name', document_name($1,m),
            'trashed_at', moment(document_trashed($1,m))))
            ORDER BY m->>'mention', m->>'id') AS "mentions!"
            FROM unnest($2::uuid[], $3::jsonb[]) d(id, refs), jsonb_array_elements(d.refs) m
            GROUP BY d.id"#,
            self.workspace,
            &ids,
            &references as &[Value]
        )
        .fetch_all(self.write.db())
        .await?;
        for row in rows {
            if let Some(record) = records.iter_mut().find(|r| r.id == row.id) {
                record.fields.insert("mentions".into(), row.mentions);
            }
        }
        Ok(())
    }
}
