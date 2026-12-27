//! What one kind of record brings along: its fields and their rules, and the SQL of its own table.
//! `src/crm/contacts.rs` is the example to copy.
use std::collections::BTreeMap;
use std::pin::Pin;

use serde_json::Value;
use sqlx::PgConnection;
use uuid::Uuid;

use super::cursor::Cursor;
use crate::platform::{Database, Failure, WorkspaceContext, digest};

/// Every kind that this server has, in the order in which their records are locked.
pub(crate) type Kinds = &'static [&'static dyn Kind];

pub(crate) type Pending<'a, T> = Pin<Box<dyn Future<Output = Result<T, Failure>> + Send + 'a>>;

/// One thing that a record says.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) struct Field {
    pub(crate) name: &'static str,
    /// Which one, for a field that a record has several of, such as an address. Each is changed by
    /// itself and found by this. Empty for a field that it has once.
    pub(crate) key: String,
}

impl Field {
    pub(crate) const fn once(name: &'static str) -> Self {
        Self {
            name,
            key: String::new(),
        }
    }

    pub(crate) const fn one_of(name: &'static str, key: String) -> Self {
        Self { name, key }
    }

    /// Whether a record can have several of it.
    pub(super) const fn repeats(&self) -> bool {
        !self.key.is_empty()
    }
}

/// Everything that a record says. What it does not say is not in it.
pub(crate) type Fields = BTreeMap<Field, Value>;

/// A value that this field cannot have, or a field that the kind does not have.
#[derive(Debug, PartialEq, Eq)]
pub(crate) struct Invalid;

/// A record as it is saved.
#[derive(Clone, Debug)]
pub(crate) struct Loaded {
    pub(crate) id: Uuid,
    /// How often it was saved, from 1.
    pub(crate) version: i64,
    pub(crate) fields: Fields,
}

/// Some rows of a list, and the revision of the records at that moment.
pub(crate) struct Listed<T> {
    pub(crate) revision: i64,
    pub(crate) mark: String,
    pub(crate) rows: Vec<T>,
    /// Where the next ones begin. None after the last.
    pub(crate) next: Option<Cursor>,
}

/// Whoever reads a list. The statement that makes it asks `record_reader` who they are.
pub(crate) struct Reader<'a> {
    pub(crate) token: Vec<u8>,
    pub(crate) workspace: &'a WorkspaceContext,
}

impl<'a> Reader<'a> {
    pub(crate) fn new(workspace: &'a WorkspaceContext, token: &str) -> Self {
        Self {
            token: digest(token),
            workspace,
        }
    }
}

pub(crate) trait Kind: Sync {
    /// Such as `contact`.
    fn name(&self) -> &'static str;

    /// The fields whose values belong to one record only, each with its type in `identities`.
    fn identities(&self) -> &'static [(&'static str, &'static str)];

    /// Which field this is, and the value as it will be stored. None if the value says nothing.
    fn read(&self, field: &str, value: &Value) -> Result<(Field, Option<Value>), Invalid>;

    /// Apply the rules that concern several fields, after a change. `before` is empty for a new
    /// record. Names the fields that do not fit.
    fn settle(&self, before: &Fields, after: &mut Fields) -> Vec<&'static str>;

    /// What a record is called.
    fn title(&self, fields: &Fields) -> String;

    /// Hold these records until the save ends, in the order of their IDs, with
    /// `FOR NO KEY UPDATE`. Anything stronger blocks whoever links to one of them.
    fn lock<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()>;

    /// Those of these records that are there.
    fn load<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, Vec<Loaded>>;

    /// Write these records, sorted by ID. The one with version 1 is new. The engine writes
    /// `identities` itself.
    fn write<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        records: &'a [&'a Loaded],
    ) -> Pending<'a, ()>;

    /// The rows after `from`, and how many records there are in all.
    fn list<'a>(
        &'a self,
        db: &'a Database,
        reader: &'a Reader<'a>,
        from: Option<&'a Cursor>,
        limit: i64,
    ) -> Pending<'a, (Listed<Loaded>, i64)>;

    /// The same list with nothing but the IDs.
    fn ids<'a>(
        &'a self,
        db: &'a Database,
        reader: &'a Reader<'a>,
        from: Option<&'a Cursor>,
        limit: i64,
    ) -> Pending<'a, Listed<Uuid>>;
}

/// The kind with this name.
pub(super) fn find(kinds: Kinds, name: &str) -> Option<&'static dyn Kind> {
    kinds.iter().find(|kind| kind.name() == name).copied()
}

pub(crate) fn names(kinds: Kinds) -> Vec<String> {
    kinds.iter().map(|kind| kind.name().to_owned()).collect()
}
