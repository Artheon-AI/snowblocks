//! How every record is saved. A save holds up to 500 records of any kinds, and all of them are
//! saved or none. `docs/adr/0018-how-records-are-saved.md` says why it works this way.
//!
//! Unlike a turn it lets others change the same workspace. Its locks are always taken in this
//! order: the workspace (only against deletion), the operation, its currencies (only against whoever
//! changes them), session, membership, whoever sets an option or changes one (`save/options.rs`), whoever adds a record or looks
//! for the name of a new one (`save/newcomers.rs`), the records by kind and ID (including people named by new links or mentions),
//! what identifies somebody by its text, the records that a new link leads to (only against their
//! deletion), the orders on a board by the ID of the column (`save/arrange.rs`), and last the revision, which every other save of the workspace waits for. The IDs of
//! the records are known before the first of them is locked. Nothing else writes to the history.
//!
//! `save` below has the order of the steps. Each step is a file in `save/`, and the types that go
//! from one to the next are here.
//!
//! `save/options.rs` changes the options of a list, with every record that says one that goes.
//! `save/undo.rs` makes a save out of what a change did, and `save/erase.rs` one that removes
//! records for good.
mod arrange;
mod brings;
mod clearing;
mod completion;
mod decide;
mod documents;
mod enter;
mod erase;
mod fields;
pub(crate) use fields::change as change_field;
mod follows;
mod found;
mod handover;
pub(crate) mod jobs;
pub(crate) use handover::{HandOver, HandedOver, hand_over};
mod newcomers;
mod options;
mod read;
mod repeated;
mod request;
mod store;
mod stretch;
mod undo;
mod uploads;
mod whose;

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use utoipa::ToSchema;
use uuid::Uuid;

use self::arrange::{arrange, remembered, stood};
use self::decide::fit;
use self::enter::{Authority, By};
pub(crate) use self::enter::{deliver, save};
use self::found::There;
use self::newcomers::newcomers;
use self::read::{asked, read};
use self::repeated::{earlier, requested};
use self::store::{more_of_each, store};
use self::whose::{refused, whose};
use super::field::{Description, Type, find as described};
use super::kind::{Field, Fields, Follows, Kind, Kinds, Loaded, Place};
use super::query::{Sums, together};
use super::shape::Shape;
use crate::platform::{Database, Failure, Role, Write, valid_operation};

pub(crate) use self::erase::{EraseRecords, Erased, erase, tidy};
pub(super) use self::erase::{only_about, what_goes};
pub(crate) use self::follows::make_for_existing;
pub(crate) use self::options::change as change_option;
pub use self::request::{EditField, SaveRecord, SaveRecords};
pub(crate) use self::request::{Holder, Problem, Reason, Replaced, Saved, Unsaved};
pub(crate) use self::undo::{UndoRecords, Undone, undo};
pub(super) use self::{
    brings::{Whom, join_domain, whom, whom_it_brings},
    newcomers::nowhere_yet,
    read::{added, identified},
};

/// The most records in one save. It then takes a few hundredths of a second.
const MOST: usize = 500;

async fn apply(
    bytes: &crate::uploads::Store,
    db: &Database,
    kinds: Kinds,
    input: SaveRecords,
    mut authority: Authority<'_>,
) -> Result<Saved, Unsaved> {
    let workspace = &input.workspace;
    let data = &input.records;
    let asked = asked(kinds, data, MOST).filter(|_| valid_operation(&input.operation_id));
    let Some(asked) = asked else {
        if let Authority::Session(token) = authority {
            workspace.allows(db, token, Role::edits).await?;
        }
        return Err(Failure::InvalidRequest.into());
    };
    let since = erase::revision(db, workspace).await?;
    let mut write = Write::in_line(db, &format!("records/{}", workspace.workspace_id)).await?;
    let operation = input.operation_id.as_str();
    let actor = authority.enter(&mut write, bytes, &input).await?;
    if let Some(mut earlier) = earlier(&mut write, kinds, &actor, operation, data, &asked).await? {
        earlier.sums = worth(&mut write, actor.workspace, &asked, input.worth).await?;
        return Ok(earlier);
    }
    let (shape, resolved, options) =
        options::inline::prepare(&mut write, kinds, &actor, &asked, data).await?;
    let values = resolved.as_deref().unwrap_or(data);
    let new = newcomers(&mut write, kinds, &shape, &actor, values).await?;
    let named = match &new {
        Some(new) => self::read::asked(kinds, &new.records, usize::MAX),
        None if resolved.is_some() => self::read::asked(kinds, values, MOST),
        None => None,
    };
    let all = named.as_deref().unwrap_or(&asked);
    let (mut read, mut problems) = read(all, kinds, &shape, &actor)?;
    uploads::claim(bytes, &mut write, &actor, data, &mut read, &mut problems).await?;
    let (mut found, follows) =
        follows::hold(&mut write, actor.workspace, kinds, &shape, &read).await?;
    documents::append(&mut read, &found, &mut problems);
    problems
        .extend(erase::erased_since(&mut write, kinds, &actor, since, &read, data, &found).await?);
    let finishing = completion::apply(&mut write, &actor, &mut read, &found).await?;
    let documents = documents::merge(&mut read[..asked.len()], &found, &mut problems);
    documents::check(&mut write, actor.workspace, &mut read, &mut problems).await?;
    let beside = follows::beside(kinds, &found, all, &follows);
    read.extend(self::read::read(&beside, kinds, &shape, &actor)?.0);
    found.follows = follows;
    let mut done = match fit(&mut read, &found, &actor, problems) {
        Ok(done) => done,
        Err(problems) => {
            let problems = match &new {
                Some(new) => new.told(problems, &asked),
                None => problems,
            };
            return Err(refused(&mut write, actor.workspace, kinds, problems).await?);
        }
    };
    let from = follows::Cause::Named(&read[..asked.len()]);
    let changes = (&mut found, &mut done);
    follows::apply(&mut write, &actor, kinds, &shape, changes, from).await?;
    let (mut records, also) = request::answers(&done, &asked);
    let changes = done.iter().any(Done::changes);
    // A reply can commit even without a change. Also finish any temporary claims
    // on addresses of other records in the same save before committing it.
    let remember = documents.is_some() || finishing;
    if changes || remember {
        store(&mut write, actor.workspace, kinds, &found, &done).await?;
    }
    let arranged = arrange(&mut write, actor.workspace, all, &done).await?;
    let empty = !changes && arranged.is_empty();
    let stood = stood(&arranged);
    for (at, record) in records.iter_mut().enumerate() {
        record.stood = stood.get(&at).copied();
    }
    // It may be somebody whom this save adds.
    whose(&mut write, actor.workspace, kinds, &mut records).await?;
    let mut saved = Saved::unchanged(records);
    let mut writing = false;
    if !empty {
        let digest = requested(data, &done, &arranged)?;
        let stretch = stretch::writing(&mut write, &actor, &done).await?;
        writing = stretch.starts || stretch.previous.is_some();
        saved.joined = stretch.mark.map(|id| id.to_string());
        let beside = Beside {
            options,
            reserved: authority.delivery(),
            stretch,
            arranged: remembered(&arranged)?,
            ..Beside::default()
        };
        let (revision, mark) =
            write_change(&mut write, &actor, &(operation, digest), &done, beside).await?;
        saved.mark = Some(mark.to_string());
        saved.revision = Some(revision);
        saved.also = also;
        saved.without_next_step =
            completion::left(&mut write, actor.workspace, &asked, &done).await?;
    }
    if remember || writing {
        let request = (operation, input.records.as_slice());
        repeated::remember(&mut write, &actor, request, &mut saved, documents, writing).await?;
    }
    // Only now one that closed has the rate that it keeps.
    saved.sums = worth(&mut write, actor.workspace, &asked, input.worth).await?;
    if !empty || remember {
        write.finish().await?;
    }
    Ok(saved)
}

/// What the records of a save are worth together as they are now. They are of one kind.
async fn worth(
    write: &mut Write,
    workspace: Uuid,
    asked: &[Asked<'_>],
    wanted: bool,
) -> Result<Option<Sums>, Failure> {
    let Some(first) = asked.first().filter(|_| wanted) else {
        return Ok(None);
    };
    let ids = asked.iter().filter_map(|one| one.id).collect();
    together(write.db(), workspace, first.kind, ids).await
}

/// Take the next revision, write the change to the history and commit all of it.
async fn record(
    mut write: Write,
    actor: &Actor,
    request: &(&str, Vec<u8>),
    done: &[Done],
    beside: Beside<'_>,
) -> Result<(i64, Uuid), Failure> {
    let written = write_change(&mut write, actor, request, done, beside).await?;
    // Every statement succeeded, so the transaction still works.
    write.finish().await?;
    Ok(written)
}

/// The same without the commit.
async fn write_change(
    write: &mut Write,
    actor: &Actor,
    (operation, request): &(&str, Vec<u8>),
    done: &[Done],
    Beside {
        reserved,
        job,
        arranged,
        options,
        shape,
        undoes,
        part_of,
        stretch,
    }: Beside<'_>,
) -> Result<(i64, Uuid), Failure> {
    // Every other save of this workspace waits from here on. So only the history comes behind it,
    // and what a kind keeps with the number of the change.
    let revision = sqlx::query_scalar!(
        "INSERT INTO record_revisions AS r (workspace_id, revision) VALUES ($1, 1)
        ON CONFLICT (workspace_id) DO UPDATE SET revision = r.revision + 1 RETURNING revision",
        actor.workspace,
    )
    .fetch_one(write.db())
    .await?;
    let (mut places, mut kinds, mut ids) = (Vec::new(), Vec::new(), Vec::new());
    let mut effects = Vec::new();
    let (mut versions, mut whats, mut fields) = (Vec::new(), Vec::new(), Vec::new());
    // An erase can change what a mention says without changing its ID. It
    // needs a version and news too, even though no old words may be recorded.
    let erasing = done.iter().any(|one| one.happens == Happens::Erased);
    for one in done.iter().filter(|one| erasing || one.changes()) {
        places.push(i32::try_from(one.at).map_err(|_| Failure::InvalidRequest)?);
        kinds.push(one.kind.name().to_owned());
        ids.push(one.record.id);
        versions.push(one.record.version);
        effects.push(one.effect.as_ref().map(|effect| serde_json::json!(effect)));
        whats.push(one.happens.name().to_owned());
        let replaced = serde_json::to_value(stretch.fields.as_ref().unwrap_or(&one.replaced))
            .map_err(|_| Failure::Unavailable)?;
        let says = one.happens == Happens::Edited || !one.replaced.is_empty();
        fields.push(says.then_some(replaced));
    }
    // An undo that put nothing back is in the history all the same.
    let only_arranged =
        arranged.is_some() && ids.is_empty() && options.is_none() && shape.is_none();
    let (counted, more) = more_of_each(done);
    // A statement after the one that waited, so it sees the last change of the same agent. Two of
    // its calls at once are then in one run. After an undo it starts another one, or what it does
    // from then on would belong to what was taken back. Nor does it add to what its person kept, or
    // nobody would be told of it.
    let run = match undoes {
        _ if only_arranged => None,
        Some(undo) => Some(undo.run),
        None if job.is_some() => job,
        None => actor.run(write, reserved).await?,
    };
    let mark = sqlx::query_scalar!(
        r#"WITH change AS (INSERT INTO record_changes
                (workspace_id, revision, operation_id, request, account_id, source, agent, undoes,
                    arranged, only_arranged, options, part_of, run, shape)
            SELECT $1, $2, $3, $4, $5, $6, $7, $14, $18, $19, $20, nullif($21::bigint[], '{}'),
                $15, $25
            RETURNING mark, run),
        -- An older run that goes on after another one began does not become the newest again.
        newest AS (INSERT INTO newest_runs AS n (workspace_id, account_id, run, began)
            SELECT $1, $5, c.run, $2 FROM change c
            WHERE $7::text IS NOT NULL AND $14::bigint IS NULL AND NOT $19 AND NOT EXISTS
                (SELECT FROM record_changes o WHERE o.workspace_id = $1 AND o.run = c.run)
            ON CONFLICT (workspace_id, account_id) DO UPDATE
                SET run = excluded.run, began = excluded.began, kept = false),
        joined AS (UPDATE changed_records SET joined_into=$2,
                fields=CASE WHEN what='edited' THEN '[]'::jsonb END
            WHERE workspace_id=$1 AND revision=$23),
        records AS (INSERT INTO changed_records
                (workspace_id, revision, place, kind, record_id, version, what, fields, effect, stretch)
            SELECT $1, $2, r.*, $24 FROM unnest($8::int[], $9::text[], $10::uuid[], $11::bigint[],
                $12::text[], $13::jsonb[], $22::jsonb[]) AS r),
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
        run,
        &counted,
        &more,
        arranged,
        only_arranged,
        options,
        &part_of,
        &effects as &[Option<Value>],
        stretch.previous,
        stretch.first.or(stretch.starts.then_some(revision)),
        shape,
    )
    .fetch_one(write.db())
    .await?;
    let takes_back = undoes.is_some() || !part_of.is_empty();
    follows::remember(write, actor.workspace, revision, done, takes_back).await?;
    Ok((revision, mark))
}

/// What a change has beside its records.
#[derive(Default)]
struct Beside<'a> {
    job: Option<Uuid>,
    reserved: Option<&'a crate::uploads::Delivery>,
    stretch: stretch::Stretch,
    /// The cards that it put in order, see `arrange.rs`.
    arranged: Option<Value>,
    /// The options that it changed, see `options.rs`.
    options: Option<Value>,
    /// A `ShapeChange`, in the same revision as its options and records.
    shape: Option<Value>,
    undoes: Option<&'a Undoes>,
    /// The changes of a run of which it takes back only a part. To the history that is a change like
    /// any other.
    part_of: Vec<i64>,
}

/// What the history says about them.
struct Actor {
    manages: bool,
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

/// One record of the request, before its values are read.
struct Asked<'a> {
    at: usize,
    kind: &'static dyn Kind,
    /// What the request called it.
    named: Option<String>,
    /// The ID of a record that is edited, or of a new one. None if it cannot be the ID of anything.
    id: Option<Uuid>,
    given: Given<'a>,
    /// Where its card goes on the board.
    place: Option<Place>,
    /// Whether it only gets another option in the place of one that the team removed, or the first one
    /// back. That happens in the trash as well.
    replaces: bool,
    yields: Yields,
}

enum Given<'a> {
    Append(&'a str),
    Finish {
        finish: bool,
        at: &'static str,
        by: &'static str,
    },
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

/// The same record, once its values were read.
struct Read<'a> {
    asked: &'a Asked<'a>,
    /// What a record of its kind can say here.
    fields: &'a [Description],
    what: What,
    /// A set can remove old values not named by its caller.
    setting: &'a [&'a str],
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
    /// The member that it names can only read by now, and this needs somebody who can edit.
    OnlyReads,
    /// The field cannot have this value any more.
    Invalid,
    /// The record is in the trash.
    Trashed,
    /// The record was erased.
    Erased,
    /// An entry that still needs this person.
    About,
    /// Others are linked to the record since.
    Linked,
    /// Something else brings it about as well, and that still holds.
    Holds,
    /// It is the last option that its list needs.
    Last,
}

impl From<Reason> for Stays {
    fn from(reason: Reason) -> Self {
        match reason {
            Reason::Changed => Self::Changed,
            Reason::Taken => Self::Taken,
            Reason::Missing => Self::Missing,
            Reason::OnlyReads => Self::OnlyReads,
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

    /// Whether it empties the field that its kind fills from a record that it links to.
    fn borrows(&self) -> bool {
        let borrows = self.asked.kind.borrows();
        let empties = |edit: &Edit| edit.want.is_none() && Some(&edit.field) == borrows.as_ref();
        matches!(&self.what, What::Change(edits, _) if edits.iter().any(empties))
    }

    /// What it was asked to say in a field that it has once.
    fn wants(&self, field: &str) -> Option<&Value> {
        let is_it = |one: &Field| one.name == field && !one.repeats();
        match &self.what {
            What::Add(fields) => fields
                .iter()
                .find(|(one, _)| is_it(one))
                .map(|(_, want)| want),
            What::Change(edits, _) => edits.iter().find(|one| is_it(&one.field))?.want.as_ref(),
        }
    }

    /// What it no longer wants to say here, because somebody changed that since.
    fn gave_up(&self, field: &Field) -> Option<&Value> {
        let changed =
            |one: &&Kept| one.because == Stays::Changed && one.field.as_ref() == Some(field);
        self.kept.iter().find(changed)?.want.as_ref()
    }

    /// Everything that it adds or takes away and that identifies somebody. A record that goes to
    /// the trash gives up all that it has, and one that comes back wants all of it again.
    fn identities(&self, records: &HashMap<Uuid, Loaded>) -> Vec<Identity> {
        let moves = matches!(self.what, What::Change(_, Some(_)));
        let record = self.asked.id.filter(|_| moves || !self.setting.is_empty());
        let record = record.and_then(|id| records.get(&id)).into_iter();
        let own = record
            .flat_map(|one| identities(self.asked.kind, &one.fields))
            .filter(|(_, field, _)| moves || self.setting.contains(&field.name.as_ref()));
        let values = self.values();
        values
            .flat_map(|(field, value)| identified(self.fields, field, value))
            .chain(own.map(|(identity, ..)| identity))
            .collect()
    }
}

/// What identifies somebody: its type and its key, as in `identities`.
pub(super) type Identity = (String, String);

/// What is there now, held until the save ends.
struct Found {
    records: HashMap<Uuid, Loaded>,
    /// Records locked with their source, even if they were also named directly.
    companions: Vec<(Uuid, &'static str, Uuid)>,
    /// Everything that the save adds or takes away and that identifies somebody, with the record
    /// that has it.
    holders: HashMap<Identity, Option<(String, Uuid)>>,
    /// The IDs of new records that were used before.
    used: HashSet<Uuid>,
    /// Those of the records that the save links to and that are there.
    linked: HashMap<(&'static str, Uuid), There>,
    /// Those of the people that the save names and that are members.
    members: HashMap<Uuid, Role>,
    /// The kinds that a new record may bring along here.
    brought: HashSet<&'static str>,
    /// Which day it is in the workspace.
    today: String,
    /// What some of the records say because of others in this save.
    follows: Vec<Follows>,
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
            effect: None,
            caused: None,
            follows: Vec::new(),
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
    /// What a new one says because of others in the save.
    follows: Vec<String>,
    effect: Option<super::kind::Effect>,
    /// What a rule said of it, also where a person changed the rest.
    caused: Option<super::kind::Caused>,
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

/// What people call a record. Whoever has no name goes by their main address, or else by the first
/// thing that identifies them.
pub(super) fn called(kind: &'static dyn Kind, fields: &Fields) -> String {
    let name = kind.title(fields);
    if !name.is_empty() {
        return name;
    }
    let mains = kind.fields().iter().filter_map(|one| {
        let Type::MainOf(of) = one.is else {
            return None;
        };
        let main = one.field(String::new());
        let value = fields.get(&main)?;
        described(kind.fields(), of)?.identity(&main, value)?;
        Some(value)
    });
    let known = identities(kind, fields).map(|(.., written)| written);
    let written = mains.chain(known).find_map(Value::as_str);
    written.unwrap_or_default().to_owned()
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
}
