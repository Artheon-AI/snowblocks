//! How every record is saved. A save holds up to 500 records of any kinds, and all of them are
//! saved or none. `docs/adr/0018-how-records-are-saved.md` says why it works this way.
//!
//! Unlike a turn it lets others change the same workspace. Its locks are always taken in this
//! order: the workspace (only against deletion), session, membership, the records by kind and ID,
//! what identifies somebody by its text, the records that a new link leads to (only against their
//! deletion), and last the revision, which every other save of the workspace waits for. The IDs of
//! the records are known before the first of them is locked. Nothing else writes to the history.
//!
//! `save/undo.rs` makes a save out of what a change did, and `save/erase.rs` one that removes
//! records for good.
mod erase;
mod undo;

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use axum::Json;
use axum::response::{IntoResponse, Response};
use http::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use utoipa::ToSchema;
use uuid::Uuid;

use super::field::{Choice, Description, Start, Type, domain_of, find as described, id_in, settle};
use super::kind::{Field, Fields, Invalid, Kind, Kinds, Loaded, find};
use super::shape::Shape;
use crate::platform::{
    Database, Failure, LONGEST, Role, WorkspaceContext, Write, digest, id as known_id, valid_name,
    valid_operation,
};

pub(crate) use self::erase::{EraseRecords, Erased, erase, tidy};
pub(crate) use self::undo::{UndoRecords, Undone, undo};

/// The most records in one save. It then takes a few hundredths of a second.
const MOST: usize = 500;

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SaveRecords {
    pub workspace: WorkspaceContext,
    pub operation_id: String,
    /// The agent that works in this terminal, as the command line recognises it. Only a terminal
    /// says it, because the server knows every other agent by its access.
    pub agent: Option<String>,
    /// Each record once. All of them are saved, or none.
    #[schema(min_items = 1, max_items = 500)]
    pub records: Vec<SaveRecord>,
}

/// One record, with one of `add`, `edit` and `trash`.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct SaveRecord {
    /// Such as `contact`.
    pub kind: String,
    /// Which one to edit. For a new record it can be left out, or a client chooses a random UUID.
    /// It is never used again.
    pub id: Option<String>,
    /// The fields of a new record. A field that it can have several of takes a list.
    pub add: Option<Map<String, Value>>,
    #[schema(min_items = 1)]
    pub edit: Option<Vec<EditField>>,
    /// `true` puts it in the trash. It keeps everything that it says, and others can have its
    /// addresses. `false` brings it back, without those that somebody else has by then.
    pub trash: Option<bool>,
}

/// Another value for one field. Of a field that a record has several of, such as `emails`, it is
/// about one: without `saw` it is added, and without `want` it is removed.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct EditField {
    pub field: String,
    /// What the field said when it was decided. None if it was empty.
    pub saw: Option<Value>,
    /// What it should say. None empties it.
    pub want: Option<Value>,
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
    /// New records that those brought along, such as the company of a new contact.
    pub(crate) also: Vec<SavedRecord>,
}

#[derive(Clone, Debug, PartialEq, Serialize, ToSchema)]
pub(crate) struct SavedRecord {
    pub(crate) kind: String,
    #[schema(value_type = String)]
    pub(crate) id: Uuid,
    /// The version that this save left.
    pub(crate) version: i64,
    /// What was there before, for each field that changed. Empty for a new record. For one that came
    /// back it is what it came back without.
    pub(crate) replaced: Vec<Replaced>,
    /// Who has the addresses now that it came back without.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub(crate) taken: Vec<Taken>,
}

/// An address that somebody else has now.
#[derive(Clone, Debug, PartialEq, Serialize, ToSchema)]
#[schema(as = TakenValue)]
pub(crate) struct Taken {
    pub(crate) field: String,
    pub(crate) value: Value,
    /// None if they gave it away again since.
    pub(crate) has: Option<Holder>,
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
    /// This workspace has no such record. With a `field` it is the record or the member that the
    /// field names.
    Missing,
    /// This ID was used before.
    Used,
    /// It is in the trash, where nothing changes it.
    Trashed,
    /// It is not in the trash, and only what is there can be erased.
    NotTrashed,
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
        /// Which roles may do this.
        may: fn(Role) -> bool,
    },
    /// The server itself, in this workspace.
    Server { workspace: Uuid },
}

/// What the history says about them.
struct Actor {
    workspace: Uuid,
    /// None for the server.
    account: Option<Uuid>,
    source: String,
    agent: Option<String>,
}

/// The undo that a change belongs to.
struct Undoes {
    /// The change that it takes back.
    revision: i64,
    /// All that one undo takes back has the same run.
    run: Uuid,
}

impl By<'_> {
    /// Check that they may change records, and hold on to that until the save ends. It also holds
    /// the operation, so that a request that is repeated meanwhile waits for the first one.
    async fn enter(&self, write: &mut Write, operation: &str) -> Result<Actor, Failure> {
        let limit = write.limit();
        let (workspace, token, agent, may) = match self {
            Self::Person {
                workspace,
                token,
                agent,
                may,
            } => (workspace, token, agent, may),
            Self::Server { workspace } => {
                let held = sqlx::query_scalar!(
                    "SELECT set_config($2, $3, true) AS longest FROM workspaces
                    WHERE id = $1 FOR KEY SHARE",
                    workspace,
                    limit,
                    LONGEST,
                );
                let held = held.fetch_optional(write.db()).await?;
                write.waited();
                held.ok_or(Failure::Forbidden)?;
                return Ok(Actor {
                    workspace: *workspace,
                    account: None,
                    source: "server".to_owned(),
                    agent: None,
                });
            }
        };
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
            .zip(now.role.filter(|role| may(*role)))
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
            account: Some(account),
            source,
            agent,
        })
    }
}

/// One record of the request, before its values are read.
struct Asked<'a> {
    at: usize,
    kind: &'static dyn Kind,
    /// What the request called it.
    named: Option<String>,
    /// The ID of a record that is edited, or of a new one. None if it cannot be the ID of anything.
    id: Option<Uuid>,
    given: Given<'a>,
    yields: Yields,
}

enum Given<'a> {
    Add(&'a Map<String, Value>),
    Change(&'a [EditField], Option<Move>),
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Move {
    ToTrash,
    Back,
}

/// What a change leaves out by itself if it does not fit, instead of being refused.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Yields {
    Nothing,
    /// A record comes back without the addresses that somebody else has.
    Taken,
    /// An undo puts back what it can.
    Everything,
}

impl Yields {
    fn to(self, reason: Reason) -> bool {
        match self {
            Self::Nothing => false,
            Self::Taken => reason == Reason::Taken,
            Self::Everything => true,
        }
    }
}

impl Asked<'_> {
    const fn is_new(&self) -> bool {
        matches!(self.given, Given::Add(_))
    }

    fn problem(&self, reason: Reason) -> Problem {
        Problem {
            at: self.at,
            kind: self.kind.name().to_owned(),
            id: self.named.clone(),
            reason,
            ..Problem::default()
        }
    }
}

/// The records of a request. None if the request itself makes no sense.
fn asked(kinds: Kinds, records: &[SaveRecord]) -> Option<Vec<Asked<'_>>> {
    if records.is_empty() || records.len() > MOST {
        return None;
    }
    let mut ids = HashSet::new();
    let all = records.iter().enumerate().map(|(at, record)| {
        let (id, given) = match (&record.add, &record.edit, record.trash) {
            (Some(add), None, None) => {
                let id = match &record.id {
                    Some(id) => known_id(id)?,
                    None => new_id()?,
                };
                (Some(id), Given::Add(add))
            }
            (None, Some(edits), None) if !edits.is_empty() => {
                (known_id(record.id.as_ref()?), Given::Change(edits, None))
            }
            (None, None, Some(trash)) => {
                let to = if trash { Move::ToTrash } else { Move::Back };
                (known_id(record.id.as_ref()?), Given::Change(&[], Some(to)))
            }
            _ => return None,
        };
        id.is_none_or(|id| ids.insert(id)).then_some(Asked {
            at,
            kind: find(kinds, &record.kind)?,
            named: record.id.clone(),
            id,
            given,
            yields: if record.trash == Some(false) {
                Yields::Taken
            } else {
                Yields::Nothing
            },
        })
    });
    all.collect()
}

/// What this value says about who somebody is. That is also the domain of a website.
pub(super) fn identified(
    all: &[Description],
    field: &Field,
    value: &Value,
) -> impl Iterator<Item = Identity> {
    let of = described(all, &field.name);
    let own = of.and_then(|of| of.identity(field, value));
    let page = of.filter(|of| matches!(of.is, Type::Website));
    let page = page.and_then(|of| domain_of(&of.is, value));
    let page = page.map(|(domain, _)| ("domain".to_owned(), domain));
    own.into_iter().chain(page)
}

fn new_id() -> Option<Uuid> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).ok()?;
    Some(uuid::Builder::from_random_bytes(bytes).into_uuid())
}

/// The same record, once its values were read.
struct Read<'a> {
    asked: &'a Asked<'a>,
    /// What a record of its kind can say here.
    fields: &'a [Description],
    what: What,
    brings: Option<Brings>,
    /// What it gave up because it did not fit.
    kept: Vec<Kept>,
}

enum What {
    Add(Fields),
    Change(Vec<Edit>, Option<Move>),
}

/// A field that stays as it is although a change wanted something else there.
struct Kept {
    /// None if it is about the whole record.
    field: Option<Field>,
    want: Option<Value>,
    because: Stays,
}

/// Why it stays.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = StaysBecause)]
enum Stays {
    /// Somebody changed it since. Of a whole record: somebody changed something about it.
    Changed,
    /// Somebody else has this address now.
    Taken,
    /// The record or the member that it names is not here any more.
    Missing,
    /// The field cannot have this value any more.
    Invalid,
    /// The record is in the trash.
    Trashed,
    /// The record was erased.
    Erased,
    /// Others are linked to the record since.
    Linked,
}

impl From<Reason> for Stays {
    fn from(reason: Reason) -> Self {
        match reason {
            Reason::Changed => Self::Changed,
            Reason::Taken => Self::Taken,
            Reason::Missing => Self::Missing,
            Reason::Trashed => Self::Trashed,
            _ => Self::Invalid,
        }
    }
}

/// One field, once its values were read.
struct Edit {
    field: Field,
    saw: Option<Value>,
    want: Option<Value>,
}

/// Whom a new record is linked to unless somebody said it: whoever has the domain of its address.
#[derive(Clone)]
struct Brings {
    /// The field with the link.
    field: Field,
    kind: &'static dyn Kind,
    domain: String,
    written: String,
    /// The ID that they get if nobody has the domain.
    id: Uuid,
}

impl Read<'_> {
    /// Every value that it adds or takes away.
    fn values(&self) -> Box<dyn Iterator<Item = (&Field, &Value)> + '_> {
        match &self.what {
            What::Add(fields) => Box::new(fields.iter()),
            What::Change(edits, _) => Box::new(edits.iter().flat_map(|edit| {
                let both = edit.saw.iter().chain(&edit.want);
                both.map(|value| (&edit.field, value))
            })),
        }
    }

    /// Everything that it adds or takes away and that identifies somebody. A record that goes to
    /// the trash gives up all that it has, and one that comes back wants all of it again.
    fn identities(&self, records: &HashMap<Uuid, Loaded>) -> Vec<Identity> {
        let moves = matches!(self.what, What::Change(_, Some(_)));
        let record = self.asked.id.filter(|_| moves);
        let record = record.and_then(|id| records.get(&id)).into_iter();
        let own = record.flat_map(|one| identities(self.asked.kind, &one.fields));
        let values = self.values();
        values
            .flat_map(|(field, value)| identified(self.fields, field, value))
            .chain(own.map(|(identity, ..)| identity))
            .collect()
    }
}

/// Read the values of all records. Those that do not fit are problems.
fn read<'a>(
    asked: &'a [Asked<'a>],
    kinds: Kinds,
    shape: &'a Shape,
    actor: &Actor,
) -> Result<(Vec<Read<'a>>, Vec<Problem>), Failure> {
    let (mut all, mut problems) = (Vec::new(), Vec::new());
    // Several new ones of one domain bring the same one along.
    let mut brought: HashMap<String, Uuid> = HashMap::new();
    for one in asked {
        let (fields, mut wrong) = (shape.of(one.kind), Vec::new());
        let (mut brings, mut kept) = (None, Vec::new());
        let what = match one.given {
            Given::Add(given) => {
                let mut added = added(fields, given, &mut wrong);
                start(fields.iter(), given, actor, &mut added);
                if let Some((field, of, domain, written)) = whom_it_brings(fields, given, &added) {
                    let id = match brought.get(&domain) {
                        Some(id) => *id,
                        None => new_id().ok_or(Failure::Unavailable)?,
                    };
                    brought.insert(domain.clone(), id);
                    brings = find(kinds, of).map(|kind| Brings {
                        field,
                        kind,
                        domain,
                        written,
                        id,
                    });
                }
                What::Add(added)
            }
            Given::Change(edits, moves) => What::Change(edited(fields, edits, &mut wrong), moves),
        };
        if one.yields.to(Reason::Invalid) {
            // Such as the option of a list that a team removed.
            kept.extend(wrong.drain(..).map(|wrong| {
                let name = wrong.field.unwrap_or_default();
                let several = described(fields, &name).is_some_and(|of| of.most.is_some());
                let value = wrong.want.as_ref().or(wrong.saw.as_ref());
                let key = value.filter(|_| several).map_or_default(Value::to_string);
                Kept {
                    field: Some(Field {
                        name: name.into(),
                        key,
                    }),
                    want: wrong.want,
                    because: Stays::Invalid,
                }
            }));
        }
        problems.extend(wrong.into_iter().map(|wrong: Problem| Problem {
            field: wrong.field,
            saw: wrong.saw,
            want: wrong.want,
            ..one.problem(Reason::Invalid)
        }));
        all.push(Read {
            asked: one,
            fields,
            what,
            brings,
            kept,
        });
    }
    Ok((all, problems))
}

pub(super) fn added(
    all: &[Description],
    given: &Map<String, Value>,
    wrong: &mut Vec<Problem>,
) -> Fields {
    let mut fields = Fields::new();
    for (name, value) in given {
        let (several, values) = match value {
            Value::Array(all) => (true, &all[..]),
            one => (false, std::slice::from_ref(one)),
        };
        let known = described(all, name).filter(|of| !of.made);
        let of = known.filter(|of| of.most.is_some() == several);
        if values.is_empty() && of.is_none() {
            wrong.push(Problem {
                field: Some(name.clone()),
                want: Some(value.clone()),
                ..Problem::default()
            });
        }
        for value in values {
            match of.map(|of| of.read(all, value)) {
                Some(Ok((field, value))) => {
                    // The same address twice is one, as it was typed first.
                    fields.entry(field).or_insert(value.unwrap_or_default());
                }
                // Nothing at all is no list either.
                _ if value.is_null() && !several && known.is_some() => {}
                _ => wrong.push(Problem {
                    field: Some(name.clone()),
                    want: Some(value.clone()),
                    ..Problem::default()
                }),
            }
        }
    }
    fields.retain(|_, value| !value.is_null());
    // Of several the first one is the main one, unless somebody said it.
    for main in all {
        let Type::MainOf(of) = main.is else { continue };
        let first = given.get(of).and_then(|several| several.get(0));
        let read = first.and_then(|first| main.read(all, first).ok());
        if let Some((field, Some(value))) = read {
            fields.entry(field).or_insert(value);
        }
    }
    fields
}

/// Say what nobody decided about a new record.
fn start<'a>(
    all: impl Iterator<Item = &'a Description>,
    given: &Map<String, Value>,
    actor: &Actor,
    fields: &mut Fields,
) {
    for of in all.filter(|of| !given.contains_key(&*of.key)) {
        let value: Option<Value> = match (of.starts, &of.is) {
            (Start::Means(wanted), Type::Choice { options, .. }) => {
                let means = |one: &&Choice| one.means.as_deref() == Some(wanted);
                let option = options.iter().find(means);
                option.map(|one| one.id.to_string().into())
            }
            (Start::Adder, _) => actor.account.map(|account| account.to_string().into()),
            (Start::Agent, _) => actor.agent.clone().map(Into::into),
            _ => None,
        };
        if let Some(value) = value {
            fields.entry(place(of)).or_insert(value);
        }
    }
}

/// Where a value stands that a record has once.
fn place(of: &Description) -> Field {
    Field {
        name: of.key.clone(),
        key: String::new(),
    }
}

/// The field, the kind and the domain of whom a new record is linked to. None if somebody said to
/// whom, or that it is nobody. The main address counts, or else the first that says a domain.
pub(super) fn whom_it_brings(
    all: &[Description],
    given: &Map<String, Value>,
    added: &Fields,
) -> Option<(Field, &'static str, String, String)> {
    let (link, kind) = all.iter().find_map(|one| match one.is {
        Type::Link { kind } => Some((one, kind)),
        _ => None,
    })?;
    if given.get(&*link.key).is_some_and(|given| !given.is_null()) {
        return None;
    }
    let emails = all.iter().find(|one| matches!(one.is, Type::Email))?;
    let main = all
        .iter()
        .find(|one| matches!(one.is, Type::MainOf(of) if of == emails.key));
    let main = main.and_then(|main| added.get(&place(main)));
    let others = given.get(&*emails.key).and_then(Value::as_array);
    let mut addresses = main.into_iter().chain(others.into_iter().flatten());
    let (domain, written) = addresses.find_map(|address| domain_of(&emails.is, address))?;
    Some((place(link), kind, domain, written))
}

fn edited(all: &[Description], given: &[EditField], wrong: &mut Vec<Problem>) -> Vec<Edit> {
    let mut edits: Vec<Edit> = Vec::new();
    for edit in given {
        let of = described(all, &edit.field).filter(|of| !of.made);
        let read = |value: &Option<Value>| {
            let value = value.as_ref();
            let of = of.ok_or(Invalid)?;
            value.map(|value| of.read(all, value)).transpose()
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
            // Whoever empties what is empty says nothing about which of several values it is.
            Ok((None, None)) => of.filter(|of| of.most.is_none()).map(|of| Edit {
                field: place(of),
                saw: None,
                want: None,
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
pub(super) type Identity = (String, String);

pub(crate) async fn save(
    db: &Database,
    kinds: Kinds,
    input: SaveRecords,
    token: &str,
    destination: &str,
) -> Result<Saved, Unsaved> {
    let workspace = input.workspace.at(destination)?;
    let asked = asked(kinds, &input.records).filter(|_| valid_operation(&input.operation_id));
    let Some(asked) = asked else {
        workspace.allows(db, token, Role::edits).await?;
        return Err(Failure::InvalidRequest.into());
    };
    let by = By::Person {
        workspace: &workspace,
        token,
        agent: input.agent.as_deref(),
        may: Role::edits,
    };
    let mut write = Write::in_line(db, &format!("records/{}", workspace.workspace_id)).await?;
    let actor = by.enter(&mut write, &input.operation_id).await?;
    let operation = input.operation_id.as_str();
    if let Some(earlier) =
        earlier(&mut write, kinds, &actor, operation, &input.records, &asked).await?
    {
        return Ok(earlier);
    }
    let shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let (mut read, problems) = read(&asked, kinds, &shape, &actor)?;
    let found = Found::hold(&mut write, actor.workspace, kinds, &read).await?;
    let done = match fit(&mut read, &found, &actor, problems) {
        Ok(done) => done,
        Err(problems) => return Err(refused(&mut write, actor.workspace, kinds, problems).await?),
    };
    let (records, also) = done.split_at(asked.len());
    let [mut records, also] =
        [records, also].map(|all| all.iter().map(Done::answer).collect::<Vec<_>>());
    if !done.iter().any(Done::changes) {
        whose(&mut write, actor.workspace, kinds, &mut records).await?;
        return Ok(Saved {
            revision: None,
            mark: None,
            records,
            also,
        });
    }
    store(&mut write, actor.workspace, kinds, &found, &done).await?;
    // It may be somebody whom this save adds.
    whose(&mut write, actor.workspace, kinds, &mut records).await?;
    let changed: HashSet<_> = done
        .iter()
        .filter(|one| one.changes())
        .map(|one| one.at)
        .collect();
    let request = requested(&input.records, &changed)?;
    let (revision, mark) = record(write, &actor, &(operation, request), &done, None).await?;
    Ok(Saved {
        revision: Some(revision),
        mark: Some(mark.to_string()),
        records,
        also,
    })
}

/// The digest of what was asked for. Of a record that stayed as it is only the ID counts. Nothing
/// in the history belongs to it then, so what this says of it would outlast it.
fn requested(records: &[SaveRecord], changed: &HashSet<usize>) -> Result<Vec<u8>, Failure> {
    let all = records.iter().enumerate().map(|(at, record)| {
        if changed.contains(&at) {
            serde_json::to_value(record)
        } else {
            Ok(json!([record.kind, record.id]))
        }
    });
    let all: Result<Value, _> = all.collect();
    let all = all.map_err(|_| Failure::Unavailable)?;
    Ok(digest(&all.to_string()))
}

/// What an operation that was saved before did, from the history.
async fn earlier(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    operation: &str,
    records: &[SaveRecord],
    asked: &[Asked<'_>],
) -> Result<Option<Saved>, Failure> {
    let rows = sqlx::query!(
        r#"SELECT c.revision AS "revision!", c.mark AS "mark!",
            c.account_id = $3 AS "theirs!", c.request AS "request!", r.place AS "place!",
            r.kind AS "kind!", r.record_id AS "id!", r.version AS "version!", r.what AS "what!",
            r.fields
        FROM record_changes c
        JOIN changed_records r ON r.workspace_id = c.workspace_id AND r.revision = c.revision
        WHERE c.workspace_id = $1 AND c.operation_id = $2 ORDER BY r.place"#,
        actor.workspace,
        operation,
        actor.account,
    )
    .fetch_all(write.db())
    .await?;
    let Some(first) = rows.first() else {
        return Ok(None);
    };
    let places = rows.iter().map(|row| usize::try_from(row.place));
    let places: Result<_, _> = places.collect();
    let places = places.map_err(|_| Failure::Unavailable)?;
    if !first.theirs || first.request != requested(records, &places)? {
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
    let mut answers = BTreeMap::new();
    for row in rows {
        let replaced = row.fields.map(serde_json::from_value).transpose();
        let replaced: Vec<Replaced> = replaced
            .map_err(|_| Failure::Unavailable)?
            .unwrap_or_default();
        let back = find(kinds, &row.kind).filter(|_| row.what == Happens::Restored.name());
        let saved = SavedRecord {
            kind: row.kind,
            id: row.id,
            version: row.version,
            taken: back.map_or_default(|kind| lost(kind, &replaced)),
            replaced,
        };
        let place = usize::try_from(row.place).map_err(|_| Failure::Unavailable)?;
        answers.insert(place, saved);
    }
    let records = asked.iter().map(|one| {
        answers.remove(&one.at).or_else(|| {
            Some(SavedRecord {
                kind: one.kind.name().to_owned(),
                id: one.id?,
                version: *versions.get(&one.id?)?,
                replaced: Vec::new(),
                taken: Vec::new(),
            })
        })
    });
    let records: Option<Vec<_>> = records.collect();
    let mut records = records.ok_or(Failure::Unavailable)?;
    whose(write, actor.workspace, kinds, &mut records).await?;
    Ok(Some(Saved {
        revision: Some(revision),
        mark: Some(mark.to_string()),
        records,
        // What they brought along has its place after them.
        also: answers.into_values().collect(),
    }))
}

/// The addresses that a record came back without. Who has them is asked each time, so the history
/// never has a name.
fn lost(kind: &'static dyn Kind, replaced: &[Replaced]) -> Vec<Taken> {
    let gone = replaced.iter().filter(|one| one.after.is_none());
    let gone = gone.filter_map(|one| {
        let value = one.before.clone()?;
        identity_of(kind, &one.field, &value)?;
        let field = one.field.clone();
        Some(Taken {
            field,
            value,
            has: None,
        })
    });
    gone.collect()
}

/// Say who has them now.
async fn whose(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    records: &mut [SavedRecord],
) -> Result<(), Failure> {
    let taken = records.iter_mut().flat_map(|one| {
        let kind = find(kinds, &one.kind);
        let all = one.taken.iter_mut();
        all.filter_map(move |taken| Some((identity_of(kind?, &taken.field, &taken.value)?, taken)))
    });
    let mut taken: Vec<_> = taken.collect();
    if taken.is_empty() {
        return Ok(());
    }
    let all: Vec<_> = taken.iter().map(|(identity, _)| identity.clone()).collect();
    let has = who_has(write, workspace, kinds, all).await?;
    for (identity, taken) in &mut taken {
        taken.has = has.get(identity).cloned();
    }
    Ok(())
}

/// What a value of this field identifies somebody by. None for most fields.
fn identity_of(kind: &'static dyn Kind, field: &str, value: &Value) -> Option<Identity> {
    let of = described(kind.fields(), field)?;
    let (field, value) = of.read(kind.fields(), value).ok()?;
    of.identity(&field, &value?)
}

/// Which record has each of these now, if any.
async fn holding(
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

/// Who has each of these now, with their names.
async fn who_has(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    wanted: Vec<Identity>,
) -> Result<HashMap<Identity, Holder>, Failure> {
    let rows = holding(write, workspace, wanted).await?;
    let mut all: Vec<_> = rows
        .into_iter()
        .map(|(identity, kind, id)| {
            let name = String::new();
            (identity, Holder { kind, id, name })
        })
        .collect();
    name(write, workspace, kinds, all.iter_mut().map(|(_, has)| has)).await?;
    Ok(all.into_iter().collect())
}

/// What is there now, held until the save ends.
struct Found {
    records: HashMap<Uuid, Loaded>,
    /// Everything that the save adds or takes away and that identifies somebody, with the record
    /// that has it.
    holders: HashMap<Identity, Option<(String, Uuid)>>,
    /// The IDs of new records that were used before.
    used: HashSet<Uuid>,
    /// Those of the records that the save links to and that are there, and whether they are in the
    /// trash.
    linked: HashMap<Uuid, bool>,
    /// Those of the people that the save names and that are members.
    members: HashSet<Uuid>,
    /// The kinds that a new record may bring along here.
    brought: HashSet<&'static str>,
}

impl Found {
    async fn hold(
        write: &mut Write,
        workspace: Uuid,
        kinds: Kinds,
        read: &[Read<'_>],
    ) -> Result<Self, Failure> {
        let mut records = HashMap::new();
        let mut brought = HashSet::new();
        for kind in kinds {
            let edited = read.iter().map(|one| one.asked).filter(|one| !one.is_new());
            let edited = edited.filter(|one| one.kind.name() == kind.name());
            let ids: Vec<_> = edited.filter_map(|one| one.id).collect();
            if !ids.is_empty() {
                kind.lock(write.db(), workspace, &ids).await?;
                // The statement that waited still sees what was there before the wait. From here
                // on only this save changes these records and what identifies them.
                let loaded = kind.load(write.db(), workspace, &ids).await?;
                records.extend(loaded.into_iter().map(|record| (record.id, record)));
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
            linked: linked(write, workspace, kinds, read).await?,
            members: members(write, workspace, read).await?,
            brought,
        })
    }
}

/// Which of the records that the save links to are there, and whether they are in the trash.
async fn linked(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    read: &[Read<'_>],
) -> Result<HashMap<Uuid, bool>, Failure> {
    let mut wanted: HashMap<&'static str, HashSet<Uuid>> = HashMap::new();
    for one in read {
        for (field, value) in one.values() {
            let of = described(one.asked.kind.fields(), &field.name).map(|of| &of.is);
            if let (Some(Type::Link { kind }), Some(id)) = (of, id_in(value)) {
                wanted.entry(kind).or_default().insert(id);
            }
        }
    }
    let mut there = HashMap::new();
    for (kind, ids) in wanted {
        let ids: Vec<_> = ids.into_iter().collect();
        let kind = find(kinds, kind).ok_or(Failure::Unavailable)?;
        let loaded = kind.load(write.db(), workspace, &ids).await?.into_iter();
        there.extend(loaded.map(|record| (record.id, record.trashed_at.is_some())));
    }
    Ok(there)
}

/// Which of the people that the save names are members.
async fn members(
    write: &mut Write,
    workspace: Uuid,
    read: &[Read<'_>],
) -> Result<HashSet<Uuid>, Failure> {
    let mut wanted = HashSet::new();
    for one in read {
        let people = one.values().filter(|(field, _)| {
            let of = described(one.fields, &field.name);
            of.is_some_and(|of| matches!(of.is, Type::Person))
        });
        wanted.extend(people.filter_map(|(_, value)| id_in(value)));
    }
    if wanted.is_empty() {
        return Ok(wanted);
    }
    let there = sqlx::query_scalar!(
        "SELECT account_id FROM memberships WHERE workspace_id = $1 AND account_id = ANY($2)",
        workspace,
        &wanted.into_iter().collect::<Vec<_>>(),
    )
    .fetch_all(write.db())
    .await?;
    Ok(there.into_iter().collect())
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

/// One record while it is decided.
struct Draft<'a> {
    read: &'a Read<'a>,
    id: Uuid,
    version: i64,
    before: Fields,
    after: Fields,
    /// When it went to the trash, or that it does now.
    trashed_at: Option<String>,
    happens: Happens,
}

impl Draft<'_> {
    fn holds(&self) -> impl Iterator<Item = (Identity, &Field, &Value)> {
        held(self.read.asked.kind, &self.after, self.trashed_at.as_ref())
    }

    fn done(self, replaced: Vec<Replaced>) -> Done {
        let mut done = Done {
            at: self.read.asked.at,
            kind: self.read.asked.kind,
            happens: self.happens,
            record: Loaded {
                id: self.id,
                version: self.version,
                trashed_at: self.trashed_at,
                fields: self.after,
            },
            replaced,
        };
        done.record.version += i64::from(done.changes());
        done
    }
}

/// What a save makes of one record.
struct Done {
    /// Its place in the save. What was brought along stands behind the others.
    at: usize,
    kind: &'static dyn Kind,
    happens: Happens,
    /// As it is afterwards.
    record: Loaded,
    replaced: Vec<Replaced>,
}

/// What happens to a record in a save.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Happens {
    Added,
    Edited,
    Deleted,
    Restored,
    /// It is gone for good.
    Erased,
    /// It was where it should go already.
    Nothing,
}

impl Happens {
    /// What the history calls it.
    const fn name(self) -> &'static str {
        match self {
            Self::Added => "added",
            Self::Deleted => "deleted",
            Self::Restored => "restored",
            Self::Erased => "erased",
            Self::Edited | Self::Nothing => "edited",
        }
    }
}

/// PostgreSQL reads it as the moment at which the save began.
const NOW: &str = "now";

/// What identifies a record of this kind, with the field and the text that says so.
fn identities<'a>(
    kind: &'static dyn Kind,
    fields: &'a Fields,
) -> impl Iterator<Item = (Identity, &'a Field, &'a Value)> {
    let all = kind.fields();
    fields.iter().filter_map(move |(field, value)| {
        let identity = described(all, &field.name)?.identity(field, value)?;
        Some((identity, field, value))
    })
}

/// The part of it that nobody else can have. That is nothing for a record in the trash.
fn held<'a>(
    kind: &'static dyn Kind,
    fields: &'a Fields,
    trashed_at: Option<&String>,
) -> impl Iterator<Item = (Identity, &'a Field, &'a Value)> {
    let there = trashed_at.is_none();
    identities(kind, fields).filter(move |_| there)
}

impl Done {
    /// By how much there are more of its kind now that are not in the trash. Whatever is erased was
    /// in it.
    const fn more(&self) -> i64 {
        match self.happens {
            Happens::Added | Happens::Restored => 1,
            Happens::Deleted => -1,
            Happens::Edited | Happens::Erased | Happens::Nothing => 0,
        }
    }

    const fn changes(&self) -> bool {
        match self.happens {
            Happens::Added | Happens::Deleted | Happens::Restored | Happens::Erased => true,
            Happens::Edited => !self.replaced.is_empty(),
            Happens::Nothing => false,
        }
    }

    fn holds(&self) -> impl Iterator<Item = (Identity, &Field, &Value)> {
        held(
            self.kind,
            &self.record.fields,
            self.record.trashed_at.as_ref(),
        )
    }

    fn answer(&self) -> SavedRecord {
        SavedRecord {
            kind: self.kind.name().to_owned(),
            id: self.record.id,
            version: self.record.version,
            taken: if self.happens == Happens::Restored {
                lost(self.kind, &self.replaced)
            } else {
                Vec::new()
            },
            replaced: self.replaced.clone(),
        }
    }
}

/// Decide until everything fits that is not refused, and leave out what gives way.
fn fit(
    read: &mut [Read<'_>],
    found: &Found,
    actor: &Actor,
    mut problems: Vec<Problem>,
) -> Result<Vec<Done>, Vec<Problem>> {
    loop {
        match decide(read, found, actor, problems) {
            Ok(done) => return Ok(done),
            Err(all) => give_way(read, all)?,
        }
        problems = Vec::new();
    }
}

/// Take out of the changes what is in the way. Each time there is less left of them, down to
/// nothing, and nothing always fits. Gives the problems of those that do not give way.
fn give_way(read: &mut [Read<'_>], problems: Vec<Problem>) -> Result<(), Vec<Problem>> {
    let yields = |problem: &Problem| {
        let mut all = read.iter().map(|one| one.asked);
        all.any(|one| one.at == problem.at && one.yields.to(problem.reason))
    };
    let (yielding, firm): (Vec<_>, Vec<_>) = problems.into_iter().partition(yields);
    if !firm.is_empty() {
        return Err(firm);
    }
    for problem in yielding {
        if let Some(one) = read.iter_mut().find(|one| one.asked.at == problem.at) {
            one.leave_out(&problem);
        }
    }
    Ok(())
}

impl Read<'_> {
    fn leave_out(&mut self, problem: &Problem) {
        let What::Change(edits, _) = &mut self.what else {
            return;
        };
        let (fields, name) = (self.fields, problem.field.as_deref());
        let same = |edit: &Edit| Some(&*edit.field.name) == name;
        let identity = match (problem.reason, name, &problem.want) {
            (Reason::Taken, Some(name), Some(value)) => identity_of(self.asked.kind, name, value),
            _ => None,
        };
        let is_it = |edit: &Edit| match problem.reason {
            // A website brings its domain along.
            Reason::Taken => edit.want.iter().any(|want| {
                let mut all = identified(fields, &edit.field, want);
                all.any(|one| Some(one) == identity)
            }),
            Reason::Changed => same(edit) && edit.saw == problem.saw && edit.want == problem.want,
            _ => same(edit) && (problem.want.is_none() || edit.want == problem.want),
        };
        let because = Stays::from(problem.reason);
        let gone: Vec<_> = edits.extract_if(.., |edit| is_it(edit)).collect();
        if !gone.is_empty() {
            for edit in gone {
                let of = described(fields, &edit.field.name).map(|of| &of.is);
                // Which one is the main one follows from those that are there.
                if because == Stays::Invalid && matches!(of, Some(Type::MainOf(_))) {
                    continue;
                }
                self.kept.push(Kept {
                    field: Some(edit.field),
                    want: edit.want,
                    because,
                });
            }
            return;
        }
        if let (Reason::Taken, Some(value)) = (problem.reason, &problem.want) {
            // It had this before it went to the trash.
            let of = name.and_then(|name| described(fields, name));
            if let Some(Ok((field, Some(value)))) = of.map(|of| of.read(fields, value)) {
                self.kept.push(Kept {
                    field: Some(field.clone()),
                    want: Some(value.clone()),
                    because,
                });
                edits.push(Edit {
                    field,
                    saw: Some(value),
                    want: None,
                });
                return;
            }
        }
        self.stays(because);
    }

    /// Nothing about this record changes.
    fn stays(&mut self, because: Stays) {
        self.what = What::Change(Vec::new(), None);
        self.kept.push(Kept {
            field: None,
            want: None,
            because,
        });
    }
}

/// The rules, without a database. Gives everything that does not fit, or what is left to write.
fn decide(
    read: &[Read<'_>],
    found: &Found,
    actor: &Actor,
    mut problems: Vec<Problem>,
) -> Result<Vec<Done>, Vec<Problem>> {
    let mut drafts = drafts(read, found, &mut problems);
    let mut holders = taken(found, &drafts, &mut problems);
    let also = link(read.len(), found, actor, &mut drafts, &mut holders);
    missing(found, &drafts, &mut problems);
    let mut all = Vec::new();
    for mut one in drafts {
        let kind = one.read.asked.kind;
        // What only goes to the trash or comes back stays as it is, also what no longer fits.
        if let What::Change(edits, _) = &one.read.what
            && (edits.is_empty() || one.happens == Happens::Nothing)
        {
            all.push(one.done(Vec::new()));
            continue;
        }
        let own = kind
            .settle(&one.before, &mut one.after)
            .into_iter()
            .map(str::to_owned);
        let mut wrong: Vec<_> = own.collect();
        wrong.extend(settle(kind.fields(), &one.before, &mut one.after));
        problems.extend(wrong.into_iter().map(|field| Problem {
            field: Some(field),
            ..one.read.asked.problem(Reason::Invalid)
        }));
        let replaced = if one.happens == Happens::Added {
            Vec::new()
        } else {
            difference(&one.before, &one.after)
        };
        all.push(one.done(replaced));
    }
    if problems.is_empty() {
        all.extend(also);
        Ok(all)
    } else {
        problems.sort_by_key(|problem| problem.at);
        Err(problems)
    }
}

/// What each record says after its own edits. One that is not there is a problem.
fn drafts<'a>(read: &'a [Read<'a>], found: &Found, problems: &mut Vec<Problem>) -> Vec<Draft<'a>> {
    let mut drafts = Vec::new();
    for one in read {
        let asked = one.asked;
        let new = asked.id.filter(|_| asked.is_new()).map(|id| Loaded {
            id,
            version: 0,
            trashed_at: None,
            fields: Fields::new(),
        });
        let known = asked.id.and_then(|id| found.records.get(&id)).cloned();
        let Some(record) = new.or(known) else {
            problems.push(asked.problem(Reason::Missing));
            continue;
        };
        let Loaded {
            id,
            version,
            trashed_at,
            fields: before,
        } = record;
        if found.used.contains(&id) {
            problems.push(asked.problem(Reason::Used));
        }
        let in_trash = trashed_at.is_some();
        let happens = match one.what {
            What::Add(_) => Happens::Added,
            What::Change(_, None) => Happens::Edited,
            What::Change(_, Some(Move::ToTrash)) if !in_trash => Happens::Deleted,
            What::Change(_, Some(Move::Back)) if in_trash => Happens::Restored,
            What::Change(_, Some(_)) => Happens::Nothing,
        };
        let mut after = match &one.what {
            What::Add(fields) => fields.clone(),
            What::Change(..) if happens == Happens::Nothing => before.clone(),
            What::Change(edits, None) if in_trash && !edits.is_empty() => {
                problems.push(asked.problem(Reason::Trashed));
                continue;
            }
            What::Change(edits, _) => {
                let (after, changed) = compare(&before, edits);
                problems.extend(changed.into_iter().map(|edit| Problem {
                    field: Some(edit.field.name.to_string()),
                    saw: edit.saw.clone(),
                    want: edit.want.clone(),
                    saved: before.get(&edit.field).cloned(),
                    ..asked.problem(Reason::Changed)
                }));
                after
            }
        };
        join_domain(asked.kind.fields(), &before, &mut after);
        drafts.push(Draft {
            read: one,
            id,
            version,
            before,
            after,
            trashed_at: match happens {
                Happens::Deleted => Some(NOW.to_owned()),
                Happens::Restored => None,
                _ => trashed_at,
            },
            happens,
        });
    }
    drafts
}

/// The domain of another website joins those that the record has. The old one stays, because mail
/// still comes from there.
pub(super) fn join_domain(all: &[Description], before: &Fields, after: &mut Fields) {
    let page = all.iter().find(|one| matches!(one.is, Type::Website));
    let domains = all.iter().find(|one| matches!(one.is, Type::Domain));
    let Some((page, domains)) = page.zip(domains) else {
        return;
    };
    let place = place(page);
    let new = after
        .get(&place)
        .filter(|new| before.get(&place) != Some(new));
    if let Some((key, written)) = new.and_then(|new| domain_of(&page.is, new)) {
        let name = domains.key.clone();
        after
            .entry(Field { name, key })
            .or_insert_with(|| written.into());
    }
}

/// Whom a new record is linked to by the domain of its address.
pub(super) enum Whom {
    There(Uuid),
    /// Nobody has the domain yet, and this is what they would say.
    New(Fields),
}

/// `holder` has the domain now. `may` says whether somebody new can be made of this kind here.
/// Nobody if somebody of another kind has it.
pub(super) fn whom(
    kind: &'static dyn Kind,
    written: &str,
    by: &Fields,
    holder: Option<&(String, Uuid)>,
    may: bool,
) -> Option<Whom> {
    match holder {
        Some((of, id)) => (of == kind.name()).then_some(Whom::There(*id)),
        None if may => kind.brought(written, by).map(Whom::New),
        None => None,
    }
}

/// Link new records to whoever has their domain, and make those that nobody is yet.
fn link(
    places: usize,
    found: &Found,
    actor: &Actor,
    drafts: &mut [Draft<'_>],
    holders: &mut HashMap<Identity, (String, Uuid)>,
) -> Vec<Done> {
    let mut also: Vec<Done> = Vec::new();
    for draft in drafts {
        let Some(brings) = &draft.read.brings else {
            continue;
        };
        let domain = ("domain".to_owned(), brings.domain.clone());
        let may = found.brought.contains(brings.kind.name());
        let holder = holders.get(&domain);
        let id = match whom(brings.kind, &brings.written, &draft.after, holder, may) {
            None => continue,
            Some(Whom::There(id)) => id,
            Some(Whom::New(mut fields)) => {
                join_domain(brings.kind.fields(), &Fields::new(), &mut fields);
                // Whoever adds the one adds the other. The kind says everything else.
                let made = brings.kind.fields().iter().filter(|of| of.made);
                start(made, &Map::new(), actor, &mut fields);
                holders.insert(domain, (brings.kind.name().to_owned(), brings.id));
                also.push(Done {
                    at: places + also.len(),
                    kind: brings.kind,
                    happens: Happens::Added,
                    record: Loaded {
                        id: brings.id,
                        version: 1,
                        trashed_at: None,
                        fields,
                    },
                    replaced: Vec::new(),
                });
                brings.id
            }
        };
        let place = Field {
            name: brings.field.name.clone(),
            key: id.to_string(),
        };
        draft.after.insert(place, json!({ "id": id }));
    }
    also
}

/// Whatever a record names for the first time has to be there.
fn missing(found: &Found, drafts: &[Draft<'_>], problems: &mut Vec<Problem>) {
    let new = drafts.iter().filter(|one| one.read.asked.is_new());
    let new: HashSet<_> = new
        .map(|one| (one.read.asked.kind.name(), one.id))
        .collect();
    let gone = drafts.iter().filter(|one| one.trashed_at.is_some());
    let gone: HashSet<_> = gone.map(|one| one.id).collect();
    for draft in drafts {
        let asked = draft.read.asked;
        for (field, value) in draft.read.values() {
            // What it takes away can be gone, and so can what it said before.
            if draft.before.get(field) == Some(value) || draft.after.get(field) != Some(value) {
                continue;
            }
            let of = described(draft.read.fields, &field.name).map(|of| &of.is);
            let there = match (of, id_in(value)) {
                (Some(Type::Link { kind }), Some(id)) => match found.linked.get(&id) {
                    // An undo puts back also what nobody is shown until the other one comes back.
                    Some(trashed) => {
                        asked.yields == Yields::Everything || (!trashed && !gone.contains(&id))
                    }
                    None => new.contains(&(kind, id)),
                },
                (Some(Type::Person), Some(id)) => found.members.contains(&id),
                _ => true,
            };
            if !there {
                problems.push(Problem {
                    field: Some(field.name.to_string()),
                    want: Some(value.clone()),
                    ..asked.problem(Reason::Missing)
                });
            }
        }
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
            field: field.name.to_string(),
            before: before.cloned(),
            after: after.cloned(),
        })
        .collect()
}

/// What identifies somebody has one record at the end of the save. So an address can go from one
/// record to another in one save, and two new records with the same one are refused. Gives who has
/// what then.
fn taken(
    found: &Found,
    all: &[Draft<'_>],
    problems: &mut Vec<Problem>,
) -> HashMap<Identity, (String, Uuid)> {
    // A new record with an ID that was used is not the one that has it.
    let saved = all.iter().filter(|one| !found.used.contains(&one.id));
    let saved: HashMap<_, _> = saved.map(|one| (one.id, one)).collect();
    let has = |one: &Draft<'_>, identity: &Identity| one.holds().any(|(own, ..)| own == *identity);
    // Whoever has it keeps it, unless this save takes it away from them.
    let holders = found.holders.iter().filter_map(|(identity, holder)| {
        let holder = holder.as_ref();
        let keeps = |id: &Uuid| saved.get(id).is_none_or(|one| has(one, identity));
        Some((
            identity.clone(),
            holder.filter(|(_, id)| keeps(id))?.clone(),
        ))
    });
    let mut holders: HashMap<Identity, (String, Uuid)> = holders.collect();
    for one in all {
        let asked = one.read.asked;
        for (identity, field, written) in one.holds() {
            if !found.holders.contains_key(&identity) {
                continue;
            }
            let own = || (asked.kind.name().to_owned(), one.id);
            let (kind, id) = holders.entry(identity).or_insert_with(own);
            if *id == one.id {
                continue;
            }
            let title = |one: &&Draft<'_>| one.read.asked.kind.title(&one.after);
            problems.push(Problem {
                field: Some(field.name.to_string()),
                want: Some(written.clone()),
                has: Some(Holder {
                    kind: kind.clone(),
                    id: *id,
                    name: saved.get(id).map_or_default(title),
                }),
                ..asked.problem(Reason::Taken)
            });
        }
    }
    holders
}

/// Say the names of the records that are in the way.
async fn refused(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    mut problems: Vec<Problem>,
) -> Result<Unsaved, Failure> {
    let has = problems.iter_mut().filter_map(|one| one.has.as_mut());
    name(write, workspace, kinds, has).await?;
    Ok(Unsaved::Refused(Refused {
        error: RefusedBecause::RecordsRefused,
        problems,
    }))
}

/// Give each of these its name that has none yet.
async fn name<'a>(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    all: impl Iterator<Item = &'a mut Holder>,
) -> Result<(), Failure> {
    let mut nameless: Vec<_> = all.filter(|has| has.name.is_empty()).collect();
    for kind in kinds {
        let these = nameless.iter_mut().filter(|has| has.kind == kind.name());
        let mut these: Vec<_> = these.collect();
        if these.is_empty() {
            continue;
        }
        let ids: Vec<_> = these.iter().map(|has| has.id).collect();
        let loaded = kind.load(write.db(), workspace, &ids).await?;
        let names: HashMap<_, _> = loaded
            .iter()
            .map(|record| (record.id, kind.title(&record.fields)))
            .collect();
        for has in &mut these {
            has.name = names.get(&has.id).cloned().unwrap_or_default();
        }
    }
    Ok(())
}

/// Write the records that changed, and what identifies them.
async fn store(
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

/// Take the next revision, write the change to the history and commit all of it.
async fn record(
    mut write: Write,
    actor: &Actor,
    (operation, request): &(&str, Vec<u8>),
    done: &[Done],
    undoes: Option<&Undoes>,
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
        places.push(i32::try_from(one.at).map_err(|_| Failure::InvalidRequest)?);
        kinds.push(one.kind.name().to_owned());
        ids.push(one.record.id);
        versions.push(one.record.version);
        whats.push(one.happens.name().to_owned());
        let replaced = serde_json::to_value(&one.replaced).map_err(|_| Failure::Unavailable)?;
        let says = one.happens == Happens::Edited || !one.replaced.is_empty();
        fields.push(says.then_some(replaced));
    }
    let mut more: BTreeMap<_, i64> = BTreeMap::new();
    for one in done {
        *more.entry(one.kind.name().to_owned()).or_default() += one.more();
    }
    more.retain(|_, more| *more != 0);
    let (counted, more): (Vec<_>, Vec<_>) = more.into_iter().unzip();
    // A statement after the one that waited, so it sees the last change of the same agent. Two of
    // its calls at once are then in one run. After an undo it starts another one, or what it does
    // from then on would belong to what was taken back.
    let mark = sqlx::query_scalar!(
        r#"WITH change AS (INSERT INTO record_changes
                (workspace_id, revision, operation_id, request, account_id, source, agent, undoes,
                    run)
            SELECT $1, $2, $3, $4, $5, $6, $7, $14, CASE WHEN $15::uuid IS NOT NULL THEN $15
                WHEN $7::text IS NOT NULL THEN coalesce(
                (SELECT CASE WHEN last.at > clock_timestamp() - interval '10 minutes'
                        AND last.undoes IS NULL AND NOT EXISTS (SELECT FROM record_changes c
                            JOIN record_changes u ON u.workspace_id = $1 AND u.undoes = c.revision
                            WHERE c.workspace_id = $1 AND c.run = last.run)
                        THEN last.run END
                    FROM (SELECT c.at, c.run, c.undoes FROM record_changes c
                        WHERE c.workspace_id = $1 AND c.account_id = $5 AND c.source = $6
                            AND c.agent = $7 ORDER BY c.revision DESC LIMIT 1) last),
                gen_random_uuid()) END
            RETURNING mark),
        records AS (INSERT INTO changed_records
                (workspace_id, revision, place, kind, record_id, version, what, fields)
            SELECT $1, $2, r.* FROM unnest($8::int[], $9::text[], $10::uuid[], $11::bigint[],
                $12::text[], $13::jsonb[]) AS r),
        fewer AS (UPDATE record_counts c SET count = c.count + m.more
            FROM unnest($16::text[], $17::bigint[]) AS m (kind, more)
            WHERE c.workspace_id = $1 AND c.kind = m.kind RETURNING c.kind),
        first AS (INSERT INTO record_counts (workspace_id, kind, count)
            SELECT $1, m.kind, m.more FROM unnest($16::text[], $17::bigint[]) AS m (kind, more)
            WHERE m.kind NOT IN (SELECT kind FROM fewer))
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
        undoes.map(|one| one.revision),
        undoes.map(|one| one.run),
        &counted,
        &more,
    )
    .fetch_one(write.db())
    .await?;
    // That was the last statement, so it also proves that the transaction still works.
    write.finish().await?;
    Ok((revision, mark))
}
