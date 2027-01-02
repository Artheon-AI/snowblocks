//! What one kind of record brings along: its fields, the rules between them and the SQL of its own
//! tables. `src/native_blocks/crm/contacts.rs` is the example to copy.
mod following;

pub(crate) use self::following::{Action, Caused, Change, Effect, Following, Settled, StandsFor};
use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap};
use std::mem;
use std::pin::Pin;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

use super::field::{Choice, Description, Says, Type, find as described, id_in};
use super::options::List;
use super::query::{Adds, Worth};
use super::save::Replaced;
use crate::platform::Failure;

/// How a kind gives the names of `these` to `alike`, for `jsonb_to_recordset`.
pub(crate) fn named(kind: &dyn Kind, these: &[Loaded], links: &str) -> Value {
    let all = these.iter().enumerate().map(|(at, one)| {
        let links = one.fields.keys().filter(|field| field.name == links);
        let links: Vec<_> = links.map(|field| field.key.as_str()).collect();
        json!({ "at": at, "id": one.id, "name": kind.title(&one.fields), "links": links })
    });
    all.collect()
}

/// Every kind that this server has, in the order in which their records are locked. One that
/// others link to stands before them.
pub(crate) type Kinds = &'static [&'static dyn Kind];

pub(crate) type Pending<'a, T> = Pin<Box<dyn Future<Output = Result<T, Failure>> + Send + 'a>>;

/// Whether a change of this field can affect another record.
pub(crate) type Watch = fn(&str, Option<&Value>, Option<&Value>) -> bool;

/// One thing that a record says.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Field {
    pub(crate) name: Cow<'static, str>,
    /// Which one, for a field that a record has several of, such as an address. Each is changed by
    /// itself and found by this. Empty for a field that it has once.
    pub(crate) key: String,
}

impl Field {
    pub(crate) const fn once(name: &'static str) -> Self {
        Self {
            name: Cow::Borrowed(name),
            key: String::new(),
        }
    }

    /// Whether a record can have several of it.
    pub(super) const fn repeats(&self) -> bool {
        !self.key.is_empty()
    }
}

/// How the key of a field begins that a team added.
const OWN: &str = "own.";

/// Everything that a record says. What it does not say is not in it.
pub(crate) type Fields = BTreeMap<Field, Value>;

/// The text in a field that a record has once. Empty if it says nothing.
pub(crate) fn said<'a>(fields: &'a Fields, field: &Field) -> &'a str {
    fields
        .get(field)
        .and_then(Value::as_str)
        .unwrap_or_default()
}

/// A value that this field cannot have, or a field that the kind does not have.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Invalid;

/// A record as it is saved.
#[derive(Clone, Debug)]
pub(crate) struct Loaded {
    pub(crate) id: Uuid,
    /// How often it was saved, from 1.
    pub(crate) version: i64,
    /// When it went to the trash. None for one that is not there.
    pub(crate) trashed_at: Option<String>,
    pub(crate) fields: Fields,
}

/// A record as the function of its kind in the migration gives it. Several values of one field are
/// a list of keys with their values, and a main one is the key of its value. What is empty is null.
#[derive(Debug, Deserialize)]
pub(crate) struct Row {
    id: Uuid,
    version: i64,
    trashed_at: Option<String>,
    fields: Map<String, Value>,
    /// What the fields of a team say, by their key without `OWN`.
    own: Map<String, Value>,
}

/// A value without all that is empty in it.
fn bare(mut value: Value) -> Value {
    match &mut value {
        Value::Object(all) => {
            let full = mem::take(all).into_iter().filter(|(_, one)| !one.is_null());
            *all = full.map(|(key, one)| (key, bare(one))).collect();
        }
        Value::Array(all) => all.iter_mut().for_each(|one| *one = bare(one.take())),
        _ => {}
    }
    value
}

impl Row {
    pub(super) const fn id(&self) -> Uuid {
        self.id
    }

    /// `fields` are those of its kind.
    pub(crate) fn loaded(self, fields: &[Description]) -> Loaded {
        let (mut all, mut mains) = (Fields::new(), Vec::new());
        // A kind loads records before it knows the workspace's fields. Several choices are
        // stored as their distinct IDs in key order. Preserve any other JSON verbatim, including
        // arrays that are not in this form and nulls inside objects.
        for (key, value) in self.own {
            let name = format!("{OWN}{key}");
            if let Value::Array(values) = &value
                && !values.is_empty()
                && values
                    .iter()
                    .all(|one| one.as_str().is_some_and(|id| !id.is_empty()))
                && values
                    .windows(2)
                    .all(|pair| pair[0].as_str() < pair[1].as_str())
            {
                for one in values {
                    let key = one.as_str().unwrap_or_default().to_owned();
                    all.insert(
                        Field {
                            name: name.clone().into(),
                            key,
                        },
                        one.clone(),
                    );
                }
            } else {
                all.insert(
                    Field {
                        name: name.into(),
                        key: String::new(),
                    },
                    value,
                );
            }
        }
        for (name, value) in self
            .fields
            .into_iter()
            .filter(|(_, value)| !value.is_null())
        {
            let value = bare(value);
            let of = described(fields, &name).map(|one| &one.is);
            match (of, value) {
                (Some(Type::MainOf(of)), key) => mains.push((name, *of, key)),
                (_, Value::Array(several)) => {
                    all.extend(several.into_iter().filter_map(|mut one| {
                        let key = one[0].as_str()?.to_owned();
                        let name = name.clone().into();
                        Some((Field { name, key }, one[1].take()))
                    }));
                }
                (_, value) => {
                    let (name, key) = (name.into(), String::new());
                    all.insert(Field { name, key }, value);
                }
            }
        }
        for (name, of, key) in mains {
            let key = key.as_str().unwrap_or_default().to_owned();
            let place = Field {
                name: of.into(),
                key,
            };
            let main = all.get(&place).zip(described(fields, of));
            if let Some(value) = main.map(|(value, of)| of.is.called(value)) {
                let (name, key) = (name.into(), String::new());
                all.insert(Field { name, key }, value);
            }
        }
        Loaded {
            id: self.id,
            version: self.version,
            trashed_at: self.trashed_at,
            fields: all,
        }
    }
}

impl Loaded {
    /// The columns of its table, for `jsonb_to_recordset`. What it has several of is not in it, and
    /// what the fields of a team say is together in `own`. `search` is what a search looks in. A
    /// link is the ID of the other record, and each of its parts has a column with its whole key.
    pub(crate) fn columns(&self, fields: &[Description]) -> Value {
        let (mut row, mut own) = (Map::new(), Map::new());
        row.insert("id".to_owned(), self.id.to_string().into());
        row.insert("version".to_owned(), self.version.into());
        row.insert("trashed_at".to_owned(), self.trashed_at.clone().into());
        for (field, value) in &self.fields {
            if let Some(key) = field.name.strip_prefix(OWN) {
                if field.repeats() {
                    let list = own.entry(key).or_insert_with(|| Value::Array(Vec::new()));
                    if let Value::Array(values) = list {
                        values.push(value.clone());
                    }
                } else {
                    own.insert(key.to_owned(), value.clone());
                }
                continue;
            }
            if field.repeats() {
                continue;
            }
            let of = described(fields, &field.name);
            if let Some(link) = of.and_then(Description::link) {
                row.extend(link.columns(field, value));
                continue;
            }
            let main = of.and_then(|of| of.key_of_main(fields, value));
            row.insert(
                field.name.to_string(),
                main.map_or_else(|| value.clone(), Into::into),
            );
        }
        row.insert("own".to_owned(), own.into());
        let sought = self.fields.iter().filter_map(|(field, value)| {
            described(fields, &field.name).and_then(|of| of.sought(field, value))
        });
        let search = sought.collect::<Vec<_>>().join(" ");
        row.insert("search".to_owned(), search.into());
        row.into()
    }
}

/// The table of a kind. It has the columns `workspace_id`, `id`, `name`, `trashed_at` and `search`.
pub(crate) struct Table {
    pub(crate) name: &'static str,
    /// The function in the migration that makes a `Row` of one of them, as a set of one.
    pub(crate) row: &'static str,
    /// Which other records a search looks in.
    pub(crate) beside: &'static [Beside],
    /// What the cell of the name shows, if that is not always the name.
    pub(crate) called: Option<Says>,
    /// The fields that a search in a table finds also while the table does not show them. It then
    /// stands at the name.
    pub(crate) at_name: &'static [&'static str],
}

/// Another kind with which a record is found, such as the company of a contact.
pub(crate) struct Beside {
    pub(crate) kind: &'static str,
    /// Finds the IDs of the records whose other one matches. It ends where the condition for that
    /// one comes, and `$1` is the workspace.
    pub(crate) ids: &'static str,
    /// The text of the other one for the search.
    pub(crate) search: &'static str,
}

/// What a kind can ask about while it settles a record.
#[derive(Clone, Copy)]
pub(crate) struct Around<'a> {
    /// Its fields, with the options of the workspace.
    pub(super) fields: &'a [Description],
    /// What the records are called to which this save links, and its own, but none in the trash.
    /// None if there is no save yet.
    pub(super) names: Option<&'a HashMap<Uuid, String>>,
    /// Which day it is in the workspace. Empty if there is no save yet.
    pub(super) today: &'a str,
    /// Whether this puts back what was there. Then nothing follows from it anew, and what does not go
    /// together any more is left out.
    pub(super) undoes: bool,
    /// Whether the team removed an option, and the record only gets another one for it. Nobody did
    /// anything with this record, so nothing else about it changes.
    pub(super) replaces: bool,
    /// Whether the save says itself what stands in this field, also if that is what it said before.
    pub(super) names_field: &'a (dyn Fn(&Field) -> bool + Sync),
    /// What an undo would have put back here, had somebody not changed it since.
    pub(super) gave_up: &'a (dyn Fn(&Field) -> Option<&'a Value> + Sync),
}

impl<'a> Around<'a> {
    /// For a record of which nobody asks where it leads.
    pub(crate) const fn alone(fields: &'a [Description]) -> Self {
        Self {
            fields,
            names: None,
            today: "",
            undoes: false,
            replaces: false,
            names_field: &|_| false,
            gave_up: &|_| None,
        }
    }

    pub(crate) const fn today(&self) -> &'a str {
        self.today
    }

    pub(crate) const fn undoes(&self) -> bool {
        self.undoes
    }

    pub(crate) const fn replaces(&self) -> bool {
        self.replaces
    }

    pub(crate) fn names_field(&self, field: &Field) -> bool {
        (self.names_field)(field)
    }

    pub(crate) fn gave_up(&self, field: &Field) -> Option<&'a Value> {
        (self.gave_up)(field)
    }

    /// The options of this field, in their order, also those that the team removed.
    pub(crate) fn options(&self, field: &Field) -> &'a [Choice] {
        match described(self.fields, &field.name).map(|of| &of.is) {
            Some(Type::Choice { options, .. }) => options,
            _ => &[],
        }
    }

    /// What Snowblocks knows the option by that this field says.
    pub(crate) fn meaning(&self, fields: &Fields, field: &Field) -> Option<&'a str> {
        let chosen = id_in(fields.get(field)?)?;
        let mut options = self.options(field).iter();
        options.find(|one| one.id == chosen)?.means.as_deref()
    }

    /// What the record is called that this value leads to, which is empty for one without a name.
    /// None for one that is in the trash or refused, or that this save only keeps.
    pub(crate) fn called(&self, link: &Value) -> Option<&'a str> {
        Some(self.names?.get(&id_in(link)?)?)
    }
}

/// A kind whose records stand on a board has a column for each option of one field.
pub(crate) struct Board {
    /// The field with those options.
    pub(crate) field: &'static str,
    /// What a column is sorted by unless somebody asks for something else. Those that say nothing
    /// come last. In each piece `r` is the record and `$1` the workspace.
    pub(crate) order: &'static [Description],
    /// Which of them is the place that somebody gave a record by hand: a number from 1, and 0
    /// without one.
    pub(crate) by_hand: &'static str,
}

/// Where a card goes in its column. If the other one is not there any more, it goes on top.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = CardPlace)]
pub enum Place {
    /// Directly below the record with this ID.
    #[schema(value_type = String)]
    Below(Uuid),
    /// Directly above it.
    #[schema(value_type = String)]
    Above(Uuid),
}

/// What a save says about the order on a board.
pub(crate) struct Arranging<'a> {
    /// Those of the kind that the save changed, as in `Change`.
    pub(super) records: Vec<(&'a Loaded, &'a [Replaced])>,
    /// Those that get a place, in the order of the request.
    pub(crate) places: Vec<(&'a Loaded, Place)>,
}

impl<'a> Arranging<'a> {
    /// As in `Change`.
    pub(crate) fn says(&self, field: &'a Field) -> impl Iterator<Item = (Uuid, &'a Value)> {
        says(&self.records, field)
    }
}

/// A record that has another place in its column now.
#[derive(Debug)]
pub(crate) struct Arranged {
    pub(crate) id: Uuid,
    pub(crate) column: Uuid,
    /// Where it stood. None if it was not in this column, or alone there.
    pub(crate) stood: Option<Place>,
}

fn says<'a>(
    records: &[(&'a Loaded, &'a [Replaced])],
    field: &'a Field,
) -> impl Iterator<Item = (Uuid, &'a Value)> {
    let all = records.iter().filter(|(record, replaced)| {
        record.version == 1 || replaced.iter().any(|one| one.field == field.name)
    });
    all.filter_map(|(record, _)| Some((record.id, record.fields.get(field)?)))
}

/// What a save wants to change about one record, as far as other records can follow from it.
pub(crate) struct Wish {
    pub(crate) id: Uuid,
    /// None where it takes something away.
    pub(crate) fields: BTreeMap<Field, Option<Value>>,
}

/// What another record says because of a save, without anybody naming it there.
pub(crate) struct Follows {
    pub(crate) kind: &'static str,
    pub(crate) id: Uuid,
    pub(crate) field: Field,
    pub(crate) says: Value,
}

/// What says who somebody is, for a kind of people.
pub(crate) struct Person {
    pub(crate) first: Field,
    pub(crate) last: Field,
    /// Why an undo did not take this person away.
    pub(crate) kept_by_entries: &'static str,
    /// What a text says in the place of somebody who was erased.
    pub(crate) instead: &'static str,
}

/// A text that a kind keeps beside the fields of a record, and that nobody can change there.
pub(crate) struct KeptText {
    pub(crate) record: Uuid,
    /// Which one of that record.
    pub(crate) number: i64,
    /// If kept to compare with a field, which one and whether it matched before erasing.
    pub(crate) field: Option<(&'static Description, bool)>,
    pub(crate) text: String,
}

/// What an undo is about to take back.
pub(crate) struct Undoing<'a> {
    /// The change.
    pub(crate) revision: i64,
    /// Those of the kind, each with a field and what the change made it say.
    pub(crate) said: Vec<(Uuid, &'a Field, &'a Value)>,
    /// All records of the change, of any kind.
    pub(crate) records: Vec<Uuid>,
    /// Those of them that stay as they are.
    pub(crate) stay: Vec<Uuid>,
}

/// How an entry of this kind appears in a timeline.
pub(crate) struct OnTimeline {
    /// An SQL predicate on pointer p. $1 is the workspace, $2 the reader's account.
    pub(crate) visible: &'static str,
    /// The fields of the summary that name who did it and, if present, with which agent.
    pub(crate) by: &'static str,
    pub(crate) agent: Option<&'static str>,
    /// Without a field for the agent, the change that gave this one its value names it.
    pub(crate) since: Option<&'static str>,
}

pub(crate) trait Kind: Sync {
    /// Only kinds that opt in can be read through a pointer.
    fn on_timeline(&self) -> Option<OnTimeline> {
        None
    }

    /// Whether to gather pointers as well as changes from the records named by joined.
    fn gathers_entries(&self) -> bool {
        false
    }

    /// Such as `contact`.
    fn name(&self) -> &'static str;

    /// Whether adding a record consumes one upload.
    fn needs_upload(&self) -> bool {
        false
    }

    /// Where a list finds its records.
    fn table(&self) -> Table;

    /// What people call a record, as the index `…_named` in the migration has it.
    fn goes_by(&self) -> &'static str {
        "r.name"
    }

    /// Which of the proposed references may stay in this document. Keep their
    /// targets until the transaction has saved the document and its links.
    fn mention_targets<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _record: Option<Uuid>,
        _proposed: Value,
        _restoring: bool,
    ) -> Pending<'a, Vec<(String, Uuid)>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// The fields that belong together in one stretch of writing.
    fn writing(&self) -> Option<&'static [&'static str]> {
        None
    }

    /// Its fields, in the order in which people read them.
    fn fields(&self) -> &'static [Description];

    /// Apply the rules that only this kind has, after a change and before those of `field.rs`.
    /// `before` is empty for a new record. Names the fields that do not fit.
    fn settle(&self, around: &Around<'_>, before: &Fields, after: &mut Fields)
    -> Vec<&'static str>;

    /// The lists of options that a team can change, of those that its fields have.
    fn lists(&self) -> &'static [&'static dyn List] {
        &[]
    }

    /// Its records that say this option of one of `lists`, also those in the trash.
    fn having<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _list: &'a str,
        _option: Uuid,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// What a record is called.
    fn title(&self, fields: &Fields) -> String;

    /// How to say what its records are worth. None for a kind that is worth nothing.
    fn worth(&self) -> Option<Worth> {
        None
    }

    /// What a list of it adds up, if it is worth nothing itself.
    fn adds(&self) -> Option<Adds> {
        None
    }

    /// The field that `settle` fills with what a linked record is called, when somebody empties it.
    fn borrows(&self) -> Option<Field> {
        None
    }

    /// Which field a manager can hand over after somebody leaves.
    fn assignment(&self) -> Option<super::Assignment> {
        None
    }

    /// The moment and person set together by finish, if supported.
    fn completion(&self) -> Option<(&'static str, &'static str)> {
        None
    }

    /// Called after taking the revision so simultaneous saves see each other in order.
    fn without_next_step<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _finished: &'a [Uuid],
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// The fields that go with this one. An undo that has to leave this one as it is leaves them too,
    /// and names only this one.
    fn goes_with(&self, _field: &str) -> &'static [&'static str] {
        &[]
    }

    /// The fields that can cause a change in a kind locked before this one.
    fn considers(&self) -> &'static [&'static str] {
        &[]
    }

    /// Whether another record can follow from this wish. Then the save asks `follows_from`.
    fn leads_on(&self, _around: &Around<'_>, _wish: &Wish) -> bool {
        false
    }

    /// What other records say because of these wishes. The engine holds those records and puts it
    /// into the same change, unless somebody says something else there in the same save.
    fn follows_from<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _wishes: &'a [Wish],
    ) -> Pending<'a, Vec<Follows>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Fields that can affect a record later in the lock order.
    fn watches(&self) -> Option<Watch> {
        None
    }

    /// Which part of a later record goes back with one field of this one.
    /// None means the addition, deletion or restoration itself.
    fn takes_along(&self, _field: &str, _other: Option<&str>) -> bool {
        false
    }

    /// The records to include when their kind's turn comes. The sources are held already.
    fn companions<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _around: Around<'a>,
        _before: &'a [&'a Loaded],
    ) -> Pending<'a, Vec<(Uuid, &'static str, Uuid)>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Called once, only for the original requests. Nothing that follows can start another rule.
    fn following<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _actor: Option<Uuid>,
        _around: Around<'a>,
        _settled: &'a [Settled<'a>],
        _held: &'a HashMap<Uuid, Loaded>,
    ) -> Pending<'a, Vec<Following>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// The fields that an undo may not put back because something else still brings about what they
    /// say.
    fn still_so<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _undoing: &'a Undoing<'a>,
    ) -> Pending<'a, Vec<(Uuid, Field)>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Hold these records until the save ends, in the order of their IDs, with
    /// `FOR NO KEY UPDATE`. Anything stronger blocks whoever links to one of them.
    fn lock<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()>;

    /// Those of these records that are there, also in the trash.
    fn load<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, Vec<Loaded>>;

    /// A linked answer or activity only needs the beginning of a long text.
    fn summary<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, Vec<Loaded>> {
        self.load(db, workspace, ids)
    }

    /// Write these records and where they link to, sorted by ID. The one with version 1 is new.
    /// The engine writes `identities` itself.
    fn write<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        records: &'a [&'a Loaded],
    ) -> Pending<'a, ()>;

    /// How its records stand on a board. None for a kind without one.
    fn board(&self) -> Option<Board> {
        None
    }

    /// Put records in order on the board, and forget the place of those that somebody moved into a
    /// column without giving one. It holds the orders of the columns, by the ID of the column, and
    /// gives those that have another place now. The records are written by then. An undo does not
    /// ask: what it brings back stands where it stood.
    fn arrange<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _arranging: &'a Arranging<'a>,
    ) -> Pending<'a, Vec<Arranged>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Write what this kind remembers of a change beside its records, such as since when one says
    /// something. The history has the change by now, and every other save of the workspace waits,
    /// so it has to be quick.
    fn follow<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _change: &'a Change<'a>,
    ) -> Pending<'a, ()> {
        Box::pin(async { Ok(()) })
    }

    /// The workspace is about to have the currency `to`. Whatever this kind keeps for the old one has
    /// to lead to that one from now on.
    fn follow_currency<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _to: &'a str,
    ) -> Pending<'a, ()> {
        Box::pin(async { Ok(()) })
    }

    /// Other records whose entries are in the timeline of this one as well, such as the contacts and
    /// the deals of a company. It names those that belong to it now, by an index of its own, so the
    /// timeline reads no record beside them. One that leaves takes its entries along.
    fn joined<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _id: Uuid,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Exact title matches for a kind where a shared title never suggests a duplicate.
    /// Only a lookup by name asks for these.
    fn titled<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _name: &'a str,
        _limit: i64,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Those that may be the same as one of `these` because of their name. Of each it gives up to
    /// `limit` others, with the place of that one. Those in the trash come last, and before the others
    /// those whose name is the very same.
    fn alike<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        these: &'a [Loaded],
        limit: i64,
    ) -> Pending<'a, Vec<(usize, Uuid)>>;

    /// Up to `limit` outside the trash whose name is almost `name`, the closest one first. Whoever
    /// mistyped it finds the right one here.
    fn close<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _name: &'a str,
        _limit: i64,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Remove these for good, with everything that is in tables of its own.
    fn erase<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()>;

    /// Up to `limit` that have been in the trash for 30 days, each with its workspace and since
    /// when. Those of one workspace stand together. `except` names workspaces to leave out.
    fn due<'a>(
        &'a self,
        db: &'a mut PgConnection,
        except: &'a [Uuid],
        limit: i64,
    ) -> Pending<'a, Vec<(Uuid, Uuid, String)>>;

    /// The links that decide whether a record goes along when all of its subjects go.
    fn about(&self) -> Option<&'static str> {
        None
    }

    /// Those of this kind that keep a link on undo. Includes entries in the trash
    /// about a person. Each links to one of `these`, each with that one. Empty
    /// for a kind without links.
    fn linked_to<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _these: &'a [Uuid],
    ) -> Pending<'a, Vec<(Uuid, Uuid)>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// How many of this kind link to this one and are neither in the trash nor over, such as a deal
    /// that was lost. Somebody hears of them when it goes to the trash.
    fn goes_on_without<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _this: Uuid,
    ) -> Pending<'a, i64> {
        Box::pin(async { Ok(0) })
    }

    /// Those of this kind that link to one of these, which are about to be erased. It holds them so
    /// that nobody links to them any more. Empty for a kind without links.
    fn left_by<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _gone: &'a [Uuid],
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Empty each field of `these` that leads to one of `gone`, before those are erased. Gives what
    /// it said, for the history. A link that goes by itself with the other record is left out if
    /// nobody has to hear of it.
    fn let_go<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _these: &'a [Uuid],
        _gone: &'a [Uuid],
    ) -> Pending<'a, Vec<(Uuid, Field, Value)>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Its name as that of a person. Once somebody is erased, no text about them may name them.
    fn person(&self) -> Option<Person> {
        None
    }

    /// The records that have one of this kind outside of the trash, which are those that a filter by
    /// them would find something for. Only for a kind that is about others.
    fn subjects<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async { Err(Failure::InvalidRequest) })
    }

    /// The current texts that might name somebody, also in the trash. Opt in only
    /// when a person should look through them even without a link.
    fn passages(&self) -> Option<super::Passages> {
        None
    }

    /// Those of this kind that are or ever were about one of these people, each with that one, also
    /// in the trash. Somebody typed texts there that can name them.
    fn once_about<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _people: &'a [Uuid],
    ) -> Pending<'a, Vec<(Uuid, Uuid)>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// What `these` keep of texts beside their fields.
    fn texts<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _these: &'a [Uuid],
    ) -> Pending<'a, Vec<KeptText>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    /// Write such texts in the place of what was there.
    fn rewrite<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _texts: &'a [KeptText],
    ) -> Pending<'a, ()> {
        Box::pin(async { Ok(()) })
    }

    /// What a new record of this kind says of which somebody typed only `text`, such as its name, in
    /// the field of another record. It is as in a save, and `by` is what that record says, so an
    /// option of its own list does not fit here. The engine adds the records that both link to.
    /// None for a kind that is not added like this.
    fn called(&self, _text: &str, _by: &Fields) -> Option<Map<String, Value>> {
        None
    }

    /// What a new record of this kind says that somebody brings along, because their email address
    /// has this domain, which the engine adds. `by` is what they say themselves. None for a kind
    /// that nobody brings along.
    fn brought(&self, _domain: &str, _by: &Fields) -> Option<Fields> {
        None
    }

    /// Whether this workspace wants that.
    fn is_brought<'a>(&'a self, _db: &'a mut PgConnection, _workspace: Uuid) -> Pending<'a, bool> {
        Box::pin(async { Ok(false) })
    }
}

/// The kind with this name.
pub(super) fn find(kinds: Kinds, name: &str) -> Option<&'static dyn Kind> {
    kinds.iter().find(|kind| kind.name() == name).copied()
}

pub(crate) fn names(kinds: Kinds) -> Vec<String> {
    kinds.iter().map(|kind| kind.name().to_owned()).collect()
}

#[test]
fn a_save_keeps_every_own_value_it_does_not_know() {
    use serde_json::json;

    let own = json!({
        "size": 0, "tiers": [["a", "a"], ["b", "b"]],
        "other": ["one", "two"], "details": {"missing": null}, "empty": [], "nothing": null
    });
    let row: Row = serde_json::from_value(json!({
        "id": Uuid::nil(), "version": 1, "fields": {}, "own": own
    }))
    .unwrap();
    assert_eq!(row.loaded(&[]).columns(&[])["own"], own);
}
