//! How every record is saved. A save holds up to 500 records of any kinds, and all of them are
//! saved or none. `docs/adr/0018-how-records-are-saved.md` says why it works this way.
//!
//! Unlike a turn it lets others change the same workspace. Its locks are always taken in this
//! order: the workspace (only against deletion), session, membership, the records by kind and ID,
//! what identifies somebody by its text, and last the revision, which every other save of the
//! workspace waits for. Nothing else writes to the history.
use std::collections::{BTreeSet, HashMap, HashSet};

use axum::Json;
use axum::response::{IntoResponse, Response};
use http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use super::kind::{Field, Fields, Kind, Kinds, Loaded, find};
use crate::platform::{
    Database, Failure, LONGEST, Role, WorkspaceContext, Write, digest, id as known_id, valid_name,
    valid_operation,
};

/// The most records in one save. It then takes a few hundredths of a second.
const MOST: usize = 500;

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SaveRecords {
    workspace: WorkspaceContext,
    operation_id: String,
    /// The agent that works in this terminal, as the command line recognises it. Only a terminal
    /// says it, because the server knows every other agent by its access.
    agent: Option<String>,
    /// Each record once. All of them are saved, or none.
    #[schema(min_items = 1, max_items = 500)]
    records: Vec<SaveRecord>,
}

/// One record, with either `add` or `edit`.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct SaveRecord {
    /// Such as `contact`.
    kind: String,
    /// Which one to edit. For a new record it can be left out, or a client chooses a random UUID.
    /// It is never used again.
    id: Option<String>,
    /// The fields of a new record. A field that it can have several of takes a list.
    add: Option<Map<String, Value>>,
    #[schema(min_items = 1)]
    edit: Option<Vec<EditField>>,
}

/// Another value for one field. Of a field that a record has several of, such as `emails`, it is
/// about one: without `saw` it is added, and without `want` it is removed.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct EditField {
    field: String,
    /// What the field said when it was decided. None if it was empty.
    saw: Option<Value>,
    /// What it should say. None empties it.
    want: Option<Value>,
}

/// What a save did, also when it is repeated.
#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[schema(as = SavedRecords)]
pub(crate) struct Saved {
    /// None if every field already said what it should, so nothing changed.
    pub(crate) revision: Option<i64>,
    /// Names this revision in this history.
    pub(crate) mark: Option<String>,
    /// In the order in which they were sent.
    pub(crate) records: Vec<SavedRecord>,
}

#[derive(Clone, Debug, PartialEq, Serialize, ToSchema)]
pub(crate) struct SavedRecord {
    pub(crate) kind: String,
    #[schema(value_type = String)]
    pub(crate) id: Uuid,
    /// The version that this save left.
    pub(crate) version: i64,
    /// What was there before, for each field that changed. Empty for a new record.
    pub(crate) replaced: Vec<Replaced>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, ToSchema)]
#[schema(as = ReplacedField)]
pub(crate) struct Replaced {
    pub(crate) field: String,
    pub(crate) before: Option<Value>,
    pub(crate) after: Option<Value>,
}

/// Why nothing was saved.
#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[serde(untagged)]
pub(crate) enum Unsaved {
    Refused(Refused),
    Failed(Failure),
}

#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[schema(as = RecordsRefused)]
pub(crate) struct Refused {
    error: RefusedBecause,
    /// Everything that does not fit, in all records of the save.
    pub(crate) problems: Vec<Problem>,
}

#[derive(Debug, PartialEq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
enum RefusedBecause {
    RecordsRefused,
}

#[derive(Debug, Default, PartialEq, Serialize, ToSchema)]
#[schema(as = RecordProblem)]
pub(crate) struct Problem {
    /// The place of the record in the save, from 0.
    pub(crate) at: usize,
    pub(crate) kind: String,
    /// None for a new record without an ID of its own.
    pub(crate) id: Option<String>,
    pub(crate) reason: Reason,
    /// None if it is about the whole record.
    pub(crate) field: Option<String>,
    pub(crate) saw: Option<Value>,
    pub(crate) want: Option<Value>,
    /// What the field says now, if somebody changed it.
    pub(crate) saved: Option<Value>,
    /// The record that has this value.
    pub(crate) has: Option<Holder>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = RecordProblemReason)]
pub(crate) enum Reason {
    /// The field cannot have this value, or this kind has no such field.
    #[default]
    Invalid,
    /// The field no longer says what was seen.
    Changed,
    /// It identifies another record.
    Taken,
    /// This workspace has no such record.
    Missing,
    /// This ID was used before.
    Used,
}

/// Everyone in a workspace may read all of its records, so this gives nothing away.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, ToSchema)]
#[schema(as = RecordName)]
pub(crate) struct Holder {
    pub(crate) kind: String,
    #[schema(value_type = String)]
    pub(crate) id: Uuid,
    pub(crate) name: String,
}

impl From<Failure> for Unsaved {
    fn from(failure: Failure) -> Self {
        Self::Failed(failure)
    }
}

impl IntoResponse for Unsaved {
    fn into_response(self) -> Response {
        match self {
            Self::Refused(refused) => (StatusCode::CONFLICT, Json(refused)).into_response(),
            Self::Failed(failure) => failure.into_response(),
        }
    }
}

/// Who saves. Nothing after `enter` asks for a session.
enum By<'a> {
    /// Somebody who is signed in, or their agent.
    Person {
        workspace: &'a WorkspaceContext,
        token: &'a str,
        /// What a terminal says about the agent in it.
        agent: Option<&'a str>,
    },
}

/// What the history says about them.
struct Actor {
    workspace: Uuid,
    account: Uuid,
    source: String,
    agent: Option<String>,
}

impl By<'_> {
    /// Check that they may change records, and hold on to that until the save ends. It also holds
    /// the operation, so that a request that is repeated meanwhile waits for the first one.
    async fn enter(&self, write: &mut Write, operation: &str) -> Result<Actor, Failure> {
        let Self::Person {
            workspace,
            token,
            agent,
        } = self;
        let limit = write.limit();
        // Only whoever deletes the workspace is waited for. No row means no session, and a row
        // without a membership means no access.
        let waited = sqlx::query!(
            r#"WITH actor AS MATERIALIZED (SELECT * FROM active_membership($1,$2,$3,$4,$5)),
                held AS (SELECT w.id FROM workspaces w
                    WHERE w.id = (SELECT workspace_id FROM actor) FOR KEY SHARE)
            SELECT actor.session_id AS "session!", actor.membership_id AS "membership?",
                held.id AS "workspace?", set_config($6, $7, true) AS longest,
                pg_advisory_xact_lock(hashtextextended(held.id || $8, 0))::text AS operation
            FROM actor LEFT JOIN held ON true"#,
            digest(token),
            workspace.actor.instance_id,
            workspace.actor.account_id,
            workspace.workspace_id,
            workspace.membership_id,
            limit,
            LONGEST,
            operation,
        )
        .fetch_optional(write.db())
        .await?
        .ok_or(Failure::Unauthorized)?;
        write.waited();
        let membership = waited.membership.ok_or(Failure::Forbidden)?;

        // A statement of its own, because only a new one sees what was committed during the wait.
        let now = sqlx::query!(
            r#"WITH live AS (SELECT s.account_id, s.kind, s.agent_id FROM sessions s
                    WHERE s.id = $1 AND s.expires_at > clock_timestamp() FOR SHARE),
                member AS (SELECT m.role FROM memberships m WHERE m.id = $2 FOR SHARE)
            SELECT live.account_id AS "account?", live.kind AS "source?",
                member.role AS "role?: Role", client.name AS "agent?"
            FROM (SELECT) one LEFT JOIN live ON true LEFT JOIN member ON true
            LEFT JOIN agents g ON g.id = live.agent_id
            LEFT JOIN agent_clients client ON client.id = g.client_id"#,
            waited.session,
            membership,
        )
        .fetch_one(write.db())
        .await?;
        // An ended session is reported before missing access.
        let (account, source) = now.account.zip(now.source).ok_or(Failure::Unauthorized)?;
        let (workspace, _) = waited
            .workspace
            .zip(now.role.filter(|role| role.edits()))
            .ok_or(Failure::Forbidden)?;
        let agent = match agent {
            None => now.agent,
            Some(agent) if source == "terminal" && valid_name(agent) => {
                Some(agent.trim().to_owned())
            }
            Some(_) => return Err(Failure::InvalidRequest),
        };
        Ok(Actor {
            workspace,
            account,
            source,
            agent,
        })
    }
}

/// One record of the request, once its kind and its values were read.
struct Asked {
    at: usize,
    kind: &'static dyn Kind,
    /// What the request called it.
    named: Option<String>,
    /// The ID of a record that is edited, or of a new one. None if it cannot be the ID of anything.
    id: Option<Uuid>,
    what: What,
}

enum What {
    Add(Fields),
    Edit(Vec<Edit>),
}

/// One field, once its values were read.
struct Edit {
    field: Field,
    saw: Option<Value>,
    want: Option<Value>,
}

impl Asked {
    fn problem(&self, reason: Reason) -> Problem {
        Problem {
            at: self.at,
            kind: self.kind.name().to_owned(),
            id: self.named.clone(),
            reason,
            ..Problem::default()
        }
    }

    /// Every field that it is about.
    fn fields(&self) -> Box<dyn Iterator<Item = &Field> + '_> {
        match &self.what {
            What::Add(fields) => Box::new(fields.keys()),
            What::Edit(edits) => Box::new(edits.iter().map(|edit| &edit.field)),
        }
    }
}

/// Read the records of a request without the database. Values that do not fit are problems.
/// None if the request itself makes no sense.
fn read(kinds: Kinds, records: &[SaveRecord]) -> Option<(Vec<Asked>, Vec<Problem>)> {
    let (mut all, mut problems, mut ids) = (Vec::new(), Vec::new(), HashSet::new());
    if records.is_empty() || records.len() > MOST {
        return None;
    }
    for (at, record) in records.iter().enumerate() {
        let kind = find(kinds, &record.kind)?;
        let mut wrong = Vec::new();
        let (id, what) = match (&record.add, &record.edit) {
            (Some(add), None) => {
                let id = match &record.id {
                    Some(id) => known_id(id)?,
                    None => new_id()?,
                };
                (Some(id), What::Add(added(kind, add, &mut wrong)))
            }
            (None, Some(edits)) if !edits.is_empty() => {
                let id = known_id(record.id.as_ref()?);
                (id, What::Edit(edited(kind, edits, &mut wrong)))
            }
            _ => return None,
        };
        if id.is_some_and(|id| !ids.insert(id)) {
            return None;
        }
        let asked = Asked {
            at,
            kind,
            named: record.id.clone(),
            id,
            what,
        };
        problems.extend(wrong.into_iter().map(|wrong: Problem| Problem {
            field: wrong.field,
            saw: wrong.saw,
            want: wrong.want,
            ..asked.problem(Reason::Invalid)
        }));
        all.push(asked);
    }
    Some((all, problems))
}

fn new_id() -> Option<Uuid> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).ok()?;
    Some(uuid::Builder::from_random_bytes(bytes).into_uuid())
}

fn added(kind: &dyn Kind, given: &Map<String, Value>, wrong: &mut Vec<Problem>) -> Fields {
    let mut fields = Fields::new();
    for (name, value) in given {
        let (several, values) = match value {
            Value::Array(all) => (true, &all[..]),
            one => (false, std::slice::from_ref(one)),
        };
        for value in values {
            match kind.read(name, value) {
                Ok((field, value)) if field.repeats() == several => {
                    // The same address twice is one, as it was typed first.
                    fields.entry(field).or_insert(value.unwrap_or_default());
                }
                // Nothing at all is no list either.
                _ if value.is_null() && !several => {}
                _ => wrong.push(Problem {
                    field: Some(name.clone()),
                    want: Some(value.clone()),
                    ..Problem::default()
                }),
            }
        }
    }
    fields.retain(|_, value| !value.is_null());
    fields
}

fn edited(kind: &dyn Kind, given: &[EditField], wrong: &mut Vec<Problem>) -> Vec<Edit> {
    let mut edits: Vec<Edit> = Vec::new();
    for edit in given {
        let read = |value: &Option<Value>| {
            let value = value.as_ref();
            value.map(|value| kind.read(&edit.field, value)).transpose()
        };
        let read = read(&edit.saw).and_then(|saw| Ok((saw, read(&edit.want)?)));
        let edit_of = match read {
            Ok((Some((field, saw)), Some((same, want)))) if field == same => {
                Some(Edit { field, saw, want })
            }
            Ok((Some((field, saw)), None)) => Some(Edit {
                field,
                saw,
                want: None,
            }),
            Ok((None, Some((field, want)))) => Some(Edit {
                field,
                saw: None,
                want,
            }),
            _ => None,
        };
        // Each field once, or it would not be clear which value it should get.
        let once = edit_of.filter(|one| edits.iter().all(|other| other.field != one.field));
        if let Some(one) = once {
            edits.push(one);
        } else {
            wrong.push(Problem {
                field: Some(edit.field.clone()),
                saw: edit.saw.clone(),
                want: edit.want.clone(),
                ..Problem::default()
            });
        }
    }
    edits
}

/// What identifies somebody: its type and its key, as in `identities`.
type Identity = (String, String);

fn identity(kind: &dyn Kind, field: &Field) -> Option<Identity> {
    let mut all = kind.identities().iter();
    let (_, of) = all.find(|(name, _)| *name == field.name)?;
    Some(((*of).to_owned(), field.key.clone()))
}

pub(crate) async fn save(
    db: &Database,
    kinds: Kinds,
    input: SaveRecords,
    token: &str,
    destination: &str,
) -> Result<Saved, Unsaved> {
    let workspace = input.workspace.at(destination)?;
    let read = read(kinds, &input.records).filter(|_| valid_operation(&input.operation_id));
    let Some((asked, problems)) = read else {
        workspace.allows(db, token, Role::edits).await?;
        return Err(Failure::InvalidRequest.into());
    };
    let request = serde_json::to_string(&input.records).map_err(|_| Failure::Unavailable)?;
    let by = By::Person {
        workspace: &workspace,
        token,
        agent: input.agent.as_deref(),
    };
    let mut write = Write::in_line(db, &format!("records/{}", workspace.workspace_id)).await?;
    let actor = by.enter(&mut write, &input.operation_id).await?;
    let operation = (input.operation_id.as_str(), digest(&request));
    if let Some(earlier) = earlier(&mut write, &actor, &operation, &asked).await? {
        return Ok(earlier);
    }
    let found = Found::hold(&mut write, actor.workspace, kinds, &asked).await?;
    let decided = decide(&asked, &found, problems);
    let done = match decided {
        Ok(done) => done,
        Err(problems) => return Err(refused(&mut write, actor.workspace, kinds, problems).await?),
    };
    let records = done.iter().map(Done::answer).collect();
    if !done.iter().any(Done::changes) {
        return Ok(Saved {
            revision: None,
            mark: None,
            records,
        });
    }
    store(&mut write, actor.workspace, kinds, &found, &done).await?;
    let (revision, mark) = record(write, &actor, &operation, &done).await?;
    Ok(Saved {
        revision: Some(revision),
        mark: Some(mark.to_string()),
        records,
    })
}

/// What an operation that was saved before did, from the history.
async fn earlier(
    write: &mut Write,
    actor: &Actor,
    (operation, request): &(&str, Vec<u8>),
    asked: &[Asked],
) -> Result<Option<Saved>, Failure> {
    let rows = sqlx::query!(
        r#"SELECT c.revision AS "revision!", c.mark AS "mark!",
            c.account_id = $3 AND c.request = $4 AS "same!", r.place AS "place!",
            r.record_id AS "id!", r.version AS "version!", r.fields
        FROM record_changes c
        JOIN changed_records r ON r.workspace_id = c.workspace_id AND r.revision = c.revision
        WHERE c.workspace_id = $1 AND c.operation_id = $2"#,
        actor.workspace,
        operation,
        actor.account,
        request,
    )
    .fetch_all(write.db())
    .await?;
    let Some(first) = rows.first() else {
        return Ok(None);
    };
    if !first.same {
        return Err(Failure::OperationReused);
    }
    let (revision, mark) = (first.revision, first.mark);
    // An edit that changed nothing left no row. Its version is the one that the record had then.
    let ids: Vec<_> = asked.iter().filter_map(|one| one.id).collect();
    let versions = sqlx::query!(
        r#"SELECT DISTINCT ON (record_id) record_id, version FROM changed_records
        WHERE workspace_id = $1 AND record_id = ANY($2) AND revision <= $3
        ORDER BY record_id, revision DESC"#,
        actor.workspace,
        &ids,
        revision,
    )
    .fetch_all(write.db())
    .await?;
    let versions: HashMap<_, _> = versions
        .into_iter()
        .map(|row| (row.record_id, row.version))
        .collect();
    let mut rows: HashMap<_, _> = rows.into_iter().map(|row| (row.place, row)).collect();
    let records = asked.iter().map(|one| {
        let kind = one.kind.name().to_owned();
        let row = i32::try_from(one.at).ok().and_then(|at| rows.remove(&at));
        Some(match row {
            Some(row) => SavedRecord {
                kind,
                id: row.id,
                version: row.version,
                replaced: match row.fields {
                    Some(fields) => serde_json::from_value(fields).ok()?,
                    None => Vec::new(),
                },
            },
            None => SavedRecord {
                kind,
                id: one.id?,
                version: *versions.get(&one.id?)?,
                replaced: Vec::new(),
            },
        })
    });
    let records: Option<Vec<_>> = records.collect();
    Ok(Some(Saved {
        revision: Some(revision),
        mark: Some(mark.to_string()),
        records: records.ok_or(Failure::Unavailable)?,
    }))
}

/// What is there now, held until the save ends.
struct Found {
    records: HashMap<Uuid, Loaded>,
    /// Everything that the save adds or takes away and that identifies somebody, with the record
    /// that has it.
    holders: HashMap<Identity, Option<(String, Uuid)>>,
    /// The IDs of new records that were used before.
    used: HashSet<Uuid>,
}

impl Found {
    async fn hold(
        write: &mut Write,
        workspace: Uuid,
        kinds: Kinds,
        asked: &[Asked],
    ) -> Result<Self, Failure> {
        let mut records = HashMap::new();
        for kind in kinds {
            let edited = asked.iter().filter(|one| matches!(one.what, What::Edit(_)));
            let edited = edited.filter(|one| one.kind.name() == kind.name());
            let ids: Vec<_> = edited.filter_map(|one| one.id).collect();
            if !ids.is_empty() {
                kind.lock(write.db(), workspace, &ids).await?;
                // The statement that waited still sees what was there before the wait. From here
                // on only this save changes these records and what identifies them.
                let loaded = kind.load(write.db(), workspace, &ids).await?;
                records.extend(loaded.into_iter().map(|record| (record.id, record)));
            }
        }
        let (claims, free) = claim(write, workspace, asked).await?;
        let mut holders: HashMap<Identity, Option<(String, Uuid)>> =
            claims.iter().map(|claim| (claim.clone(), None)).collect();
        if free.len() < claims.len() {
            let (types, keys): (Vec<_>, Vec<_>) = claims.into_iter().unzip();
            // Again a statement after the one that waited.
            let rows = sqlx::query!(
                "SELECT i.type, i.key, i.kind, i.record_id FROM identities i
                JOIN unnest($2::text[], $3::text[]) AS asked (type, key)
                    ON i.type = asked.type AND i.key = asked.key
                WHERE i.workspace_id = $1",
                workspace,
                &types,
                &keys,
            )
            .fetch_all(write.db())
            .await?;
            for row in rows {
                let identity = (row.r#type, row.key);
                if !free.contains(&identity) {
                    holders.insert(identity, Some((row.kind, row.record_id)));
                }
            }
        }
        // Whoever left the ID to us got a new one.
        let chosen = asked.iter().filter(|one| matches!(one.what, What::Add(_)));
        let chosen = chosen.filter(|one| one.named.is_some());
        let chosen: Vec<_> = chosen.filter_map(|one| one.id).collect();
        let used = if chosen.is_empty() {
            Vec::new()
        } else {
            sqlx::query_scalar!(
                "SELECT record_id FROM changed_records
                WHERE workspace_id = $1 AND record_id = ANY($2) AND what = 'added'",
                workspace,
                &chosen,
            )
            .fetch_all(write.db())
            .await?
        };
        Ok(Self {
            records,
            holders,
            used: used.into_iter().collect(),
        })
    }
}

/// Hold everything that the save adds or takes away and that identifies somebody. What was free is
/// ours from here on, so somebody who wants the same waits. All of it is in one order for every
/// save, or two of them wait for each other. Gives all, and those that were free.
async fn claim(
    write: &mut Write,
    workspace: Uuid,
    asked: &[Asked],
) -> Result<(HashSet<Identity>, HashSet<Identity>), Failure> {
    let mut claims = HashMap::new();
    for one in asked {
        let identities = one.fields().filter_map(|field| identity(one.kind, field));
        for claim in identities {
            claims.entry(claim).or_insert((one.kind.name(), one.id));
        }
    }
    claims.retain(|_, (_, id)| id.is_some());
    if claims.is_empty() {
        return Ok((HashSet::new(), HashSet::new()));
    }
    let (mut types, mut keys) = (Vec::new(), Vec::new());
    let (mut kinds, mut ids) = (Vec::new(), Vec::new());
    for ((of, key), (kind, id)) in &claims {
        types.push(of.clone());
        keys.push(key.clone());
        kinds.push((*kind).to_owned());
        ids.extend(*id);
    }
    // An update that touches nothing still locks the row that is in the way.
    let free = sqlx::query!(
        r#"INSERT INTO identities (workspace_id, type, key, written, kind, record_id)
        SELECT $1, c.type, c.key, c.key, c.kind, c.record_id
        FROM unnest($2::text[], $3::text[], $4::text[], $5::uuid[])
            AS c (type, key, kind, record_id)
        ORDER BY c.type COLLATE "C", c.key COLLATE "C"
        ON CONFLICT (workspace_id, type, key) DO UPDATE SET key = excluded.key WHERE false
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

/// What a save makes of one record.
struct Done<'a> {
    asked: &'a Asked,
    /// As it is afterwards.
    record: Loaded,
    replaced: Vec<Replaced>,
}

impl Done<'_> {
    const fn is_new(&self) -> bool {
        matches!(self.asked.what, What::Add(_))
    }

    fn changes(&self) -> bool {
        self.is_new() || !self.replaced.is_empty()
    }

    fn title(&self) -> String {
        self.asked.kind.title(&self.record.fields)
    }

    /// What identifies it now, with the field and the text that says so.
    fn identities(&self) -> impl Iterator<Item = (Identity, &Field, &Value)> {
        let fields = self.record.fields.iter();
        fields.filter_map(|(field, value)| Some((identity(self.asked.kind, field)?, field, value)))
    }

    fn answer(&self) -> SavedRecord {
        SavedRecord {
            kind: self.asked.kind.name().to_owned(),
            id: self.record.id,
            version: self.record.version,
            replaced: self.replaced.clone(),
        }
    }
}

/// The rules, without a database. Gives everything that does not fit, or what is left to write.
fn decide<'a>(
    asked: &'a [Asked],
    found: &Found,
    mut problems: Vec<Problem>,
) -> Result<Vec<Done<'a>>, Vec<Problem>> {
    let mut all = Vec::new();
    for one in asked {
        let nothing = Fields::new();
        let (id, before, version) = match &one.what {
            What::Add(_) => (one.id, &nothing, 0),
            What::Edit(_) => {
                let record = one.id.and_then(|id| found.records.get(&id));
                let known = record.map(|record| (&record.fields, record.version));
                let (fields, version) = known.unwrap_or((&nothing, 0));
                (record.map(|record| record.id), fields, version)
            }
        };
        let Some(id) = id else {
            problems.push(one.problem(Reason::Missing));
            continue;
        };
        if found.used.contains(&id) {
            problems.push(one.problem(Reason::Used));
        }
        let mut after = match &one.what {
            What::Add(fields) => fields.clone(),
            What::Edit(edits) => {
                let (after, changed) = compare(before, edits);
                problems.extend(changed.into_iter().map(|edit| Problem {
                    field: Some(edit.field.name.to_owned()),
                    saw: edit.saw.clone(),
                    want: edit.want.clone(),
                    saved: before.get(&edit.field).cloned(),
                    ..one.problem(Reason::Changed)
                }));
                after
            }
        };
        let wrong = one.kind.settle(before, &mut after);
        problems.extend(wrong.into_iter().map(|field| Problem {
            field: Some(field.to_owned()),
            ..one.problem(Reason::Invalid)
        }));
        let is_new = matches!(one.what, What::Add(_));
        let replaced = if is_new {
            Vec::new()
        } else {
            difference(before, &after)
        };
        all.push(Done {
            asked: one,
            record: Loaded {
                id,
                version: version + i64::from(is_new || !replaced.is_empty()),
                fields: after,
            },
            replaced,
        });
    }
    taken(found, &all, &mut problems);
    if problems.is_empty() {
        Ok(all)
    } else {
        problems.sort_by_key(|problem| problem.at);
        Err(problems)
    }
}

/// Two people who change different fields never hear of each other. Gives what the record says
/// then, and the edits that were decided from something that is no longer there.
fn compare<'a>(before: &Fields, edits: &'a [Edit]) -> (Fields, Vec<&'a Edit>) {
    let (mut after, mut changed) = (before.clone(), Vec::new());
    for edit in edits {
        let now = before.get(&edit.field);
        if now != edit.want.as_ref() && now != edit.saw.as_ref() {
            changed.push(edit);
        } else if let Some(want) = &edit.want {
            after.insert(edit.field.clone(), want.clone());
        } else {
            after.remove(&edit.field);
        }
    }
    (after, changed)
}

fn difference(before: &Fields, after: &Fields) -> Vec<Replaced> {
    let fields: BTreeSet<_> = before.keys().chain(after.keys()).collect();
    let fields = fields
        .into_iter()
        .map(|field| (field, before.get(field), after.get(field)));
    let changed = fields.filter(|(_, before, after)| before != after);
    changed
        .map(|(field, before, after)| Replaced {
            field: field.name.to_owned(),
            before: before.cloned(),
            after: after.cloned(),
        })
        .collect()
}

/// What identifies somebody has one record at the end of the save. So an address can go from one
/// record to another in one save, and two new records with the same one are refused.
fn taken(found: &Found, all: &[Done<'_>], problems: &mut Vec<Problem>) {
    // A new record with an ID that was used is not the one that has it.
    let saved = all
        .iter()
        .filter(|one| !found.used.contains(&one.record.id));
    let saved: HashMap<_, _> = saved.map(|one| (one.record.id, one)).collect();
    // Whoever has it keeps it, unless this save takes it away from them.
    let keeps = |id: &Uuid, identity: &Identity| {
        let one = saved.get(id);
        one.is_none_or(|one| one.identities().any(|(own, ..)| own == *identity))
    };
    let holders = found.holders.iter().filter_map(|(identity, holder)| {
        let holder = holder.as_ref().filter(|(_, id)| keeps(id, identity));
        Some((identity.clone(), holder?.clone()))
    });
    let mut holders: HashMap<Identity, (String, Uuid)> = holders.collect();
    for one in all {
        for (identity, field, written) in one.identities() {
            if !found.holders.contains_key(&identity) {
                continue;
            }
            let own = || (one.asked.kind.name().to_owned(), one.record.id);
            let (kind, id) = holders.entry(identity).or_insert_with(own);
            if *id == one.record.id {
                continue;
            }
            problems.push(Problem {
                field: Some(field.name.to_owned()),
                want: Some(written.clone()),
                has: Some(Holder {
                    kind: kind.clone(),
                    id: *id,
                    name: saved.get(id).map_or_default(|one| one.title()),
                }),
                ..one.asked.problem(Reason::Taken)
            });
        }
    }
}

/// Say the names of the records that are in the way.
async fn refused(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    mut problems: Vec<Problem>,
) -> Result<Unsaved, Failure> {
    for kind in kinds {
        let has = problems.iter_mut().filter_map(|one| one.has.as_mut());
        let mut nameless: Vec<_> = has
            .filter(|has| has.name.is_empty() && has.kind == kind.name())
            .collect();
        if nameless.is_empty() {
            continue;
        }
        let ids: Vec<_> = nameless.iter().map(|has| has.id).collect();
        let loaded = kind.load(write.db(), workspace, &ids).await?;
        let names: HashMap<_, _> = loaded
            .iter()
            .map(|record| (record.id, kind.title(&record.fields)))
            .collect();
        for has in &mut nameless {
            has.name = names.get(&has.id).cloned().unwrap_or_default();
        }
    }
    Ok(Unsaved::Refused(Refused {
        error: RefusedBecause::RecordsRefused,
        problems,
    }))
}

/// Write the records that changed, and what identifies them.
async fn store(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    found: &Found,
    done: &[Done<'_>],
) -> Result<(), Failure> {
    for kind in kinds {
        let changed = done.iter().filter(|one| one.changes());
        let changed = changed.filter(|one| one.asked.kind.name() == kind.name());
        let mut records: Vec<_> = changed.map(|one| &one.record).collect();
        records.sort_by_key(|record| record.id);
        if !records.is_empty() {
            kind.write(write.db(), workspace, &records).await?;
        }
    }
    if found.holders.is_empty() {
        return Ok(());
    }
    // Every one of these has a row by now, also one that nobody has at the end.
    let mut left: HashSet<_> = found.holders.keys().cloned().collect();
    let (mut types, mut keys, mut written) = (Vec::new(), Vec::new(), Vec::new());
    let (mut names, mut ids) = (Vec::new(), Vec::new());
    for one in done {
        for (identity, _, value) in one.identities() {
            if left.remove(&identity) {
                types.push(identity.0);
                keys.push(identity.1);
                written.push(value.as_str().unwrap_or_default().to_owned());
                names.push(one.asked.kind.name().to_owned());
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
            WHERE i.workspace_id = $1 AND i.type = g.type AND i.key = g.key)
        UPDATE identities i SET written = h.written, kind = h.kind, record_id = h.record_id
        FROM unnest($4::text[], $5::text[], $6::text[], $7::text[], $8::uuid[])
            AS h (type, key, written, kind, record_id)
        WHERE i.workspace_id = $1 AND i.type = h.type AND i.key = h.key",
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
    Ok(())
}

/// Take the next revision, write the change to the history and commit all of it.
async fn record(
    mut write: Write,
    actor: &Actor,
    (operation, request): &(&str, Vec<u8>),
    done: &[Done<'_>],
) -> Result<(i64, Uuid), Failure> {
    // Every other save of this workspace waits from here on, so nothing slow may follow.
    let revision = sqlx::query_scalar!(
        "INSERT INTO record_revisions AS r (workspace_id, revision) VALUES ($1, 1)
        ON CONFLICT (workspace_id) DO UPDATE SET revision = r.revision + 1 RETURNING revision",
        actor.workspace,
    )
    .fetch_one(write.db())
    .await?;
    let (mut places, mut kinds, mut ids) = (Vec::new(), Vec::new(), Vec::new());
    let (mut versions, mut whats, mut fields) = (Vec::new(), Vec::new(), Vec::new());
    for one in done.iter().filter(|one| one.changes()) {
        places.push(i32::try_from(one.asked.at).map_err(|_| Failure::InvalidRequest)?);
        kinds.push(one.asked.kind.name().to_owned());
        ids.push(one.record.id);
        versions.push(one.record.version);
        whats.push(if one.is_new() { "added" } else { "edited" }.to_owned());
        let replaced = serde_json::to_value(&one.replaced).map_err(|_| Failure::Unavailable)?;
        fields.push((!one.is_new()).then_some(replaced));
    }
    // A statement after the one that waited, so it sees the last change of the same agent. Two of
    // its calls at once are then in one run.
    let mark = sqlx::query_scalar!(
        r#"WITH change AS (INSERT INTO record_changes
                (workspace_id, revision, operation_id, request, account_id, source, agent, run)
            SELECT $1, $2, $3, $4, $5, $6, $7, CASE WHEN $7::text IS NOT NULL THEN coalesce(
                (SELECT CASE WHEN last.at > clock_timestamp() - interval '10 minutes'
                        THEN last.run END
                    FROM (SELECT c.at, c.run FROM record_changes c
                        WHERE c.workspace_id = $1 AND c.account_id = $5 AND c.source = $6
                            AND c.agent = $7 ORDER BY c.revision DESC LIMIT 1) last),
                gen_random_uuid()) END
            RETURNING mark),
        records AS (INSERT INTO changed_records
                (workspace_id, revision, place, kind, record_id, version, what, fields)
            SELECT $1, $2, r.* FROM unnest($8::int[], $9::text[], $10::uuid[], $11::bigint[],
                $12::text[], $13::jsonb[]) AS r)
        SELECT mark AS "mark!" FROM change"#,
        actor.workspace,
        revision,
        operation,
        request,
        actor.account,
        actor.source,
        actor.agent,
        &places,
        &kinds,
        &ids,
        &versions,
        &whats,
        &fields as &[Option<Value>],
    )
    .fetch_one(write.db())
    .await?;
    // That was the last statement, so it also proves that the transaction still works.
    write.finish().await?;
    Ok((revision, mark))
}
