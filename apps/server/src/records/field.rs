//! What a field is. There is one description for each, whoever made it, and its type decides how a
//! value is read, checked, compared and told. `docs/adr/0021-fields-and-values.md` says why.
mod link;
mod money;
mod value;

use std::borrow::Cow;
use std::collections::BTreeMap;

use serde::Serialize;
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use self::value::{email_key, id_or_nothing, lines, once, phone_key, profile_key};
use super::domains;
use super::kind::{Field, Fields, Invalid};
use super::save::Reason;

pub(crate) use self::link::{Link, Part};
pub(crate) use self::value::is_day;
pub(super) use self::value::{id_in, number, text};

/// What a record is called has at most so many characters, and so has a job title.
pub(crate) const LONGEST_NAME: usize = 200;
pub(crate) const LONGEST_TEXT: usize = 1000;
const MOST_OF_A_COUNT: u64 = 1_000_000_000;

#[derive(Clone, Debug)]
pub(crate) struct Description {
    /// Such as `first_name`. It never changes.
    pub(crate) key: Cow<'static, str>,
    /// What people call it.
    pub(crate) name: Cow<'static, str>,
    pub(crate) is: Type,
    /// How many values it can have. None for one, which is then no list.
    pub(crate) most: Option<usize>,
    /// It always says something.
    pub(crate) needed: bool,
    /// What a new record says if nobody decided it. Nobody at all is a decision as well.
    pub(crate) starts: Start,
    /// Set if nobody can say it.
    pub(crate) made: Option<Made>,
    /// Whether a search looks in it. It always does in what somebody is found by.
    pub(crate) searched: bool,
    /// Read and merge as Markdown and give only the first words in activity.
    pub(crate) document: bool,
    pub(crate) stored: Stored,
    /// How a list finds a text in what its cell shows, if that is not its value or takes long.
    pub(crate) says: Option<Says>,
}

/// Where a list finds a field in PostgreSQL. In every piece of SQL `r` is the record and `$1` its
/// workspace.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Stored {
    /// In the column with the same name.
    Column,
    /// In `own`, as what a team added.
    Own(super::own::Own),
    /// Somewhere else, or not only there.
    Elsewhere(Elsewhere),
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct Elsewhere {
    /// Each finds one row at most. The same one is joined once.
    pub(crate) joins: &'static [&'static str],
    /// Its value, or of several the one that counts first. Null if there is none.
    pub(crate) value: &'static str,
    /// What a list sorts by and compares, if that is not the value. Of a day it is the `date` in the
    /// column, so that an index can find it.
    pub(crate) order: Option<&'static str>,
    /// All values, of a field that has several.
    pub(crate) all: Option<All>,
    /// The kind that this reads beside its own.
    pub(crate) reads: Option<&'static str>,
    /// Its value without the joins, for an answer about a few records, if those would read much more
    /// than that.
    pub(crate) of_few: Option<&'static str>,
}

impl Elsewhere {
    pub(crate) const fn value(value: &'static str) -> Self {
        Self {
            joins: &[],
            value,
            order: None,
            all: None,
            reads: None,
            of_few: None,
        }
    }

    /// A day in a column. A list compares it as it is saved, and everybody else reads a text.
    pub(crate) const fn day(value: &'static str, column: &'static str) -> Self {
        let mut this = Self::value(value);
        this.order = Some(column);
        this
    }

    pub(crate) const fn several(first: &'static str, all: All) -> Self {
        let mut this = Self::value(first);
        this.all = Some(all);
        this
    }
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct All {
    /// One of the values, such as `v.key`.
    pub(crate) one: &'static str,
    /// Where they are, from `FROM` on. An address is in `v.key` and as it was typed in `v.written`.
    pub(crate) from: &'static str,
}

/// Whether the cell of a record has a text in it.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Says {
    pub(crate) joins: &'static [&'static str],
    /// The condition. Each `?` stands for the pattern that finds the text, as `fold` made it.
    pub(crate) sql: &'static str,
    /// The same for a text of nothing but letters from a to z and digits, if that is shorter.
    pub(crate) word: Option<&'static str>,
    /// Finds the IDs of all records that can fit, by an index. Without it `search` has the text.
    pub(crate) ids: Option<&'static str>,
}

/// How a field that nobody can say comes to its value.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Made {
    /// The save says it.
    Saved,
    /// It is worked out from the others each time that somebody reads the record. So no change has it.
    Read,
}

#[derive(Clone, Copy, Debug)]
pub(crate) enum Start {
    Empty,
    /// The option that stands first in its list.
    First,
    /// The option that has this meaning.
    Means(&'static str),
    /// Whoever adds it, also through their agent.
    Adder,
    /// What that agent calls itself.
    Agent,
}

/// What a field with a choice can say.
#[derive(Clone, Debug, Serialize, ToSchema)]
#[schema(as = FieldOption)]
pub(crate) struct Choice {
    #[schema(value_type = String)]
    pub(crate) id: Uuid,
    pub(crate) name: String,
    pub(crate) colour: String,
    /// What Snowblocks knows it by, such as `customer`.
    pub(crate) means: Option<String>,
    /// Whether the team removed it. Then nobody is offered it, and what has it already still says it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    #[schema(required = false)]
    pub(crate) removed: bool,
    /// Still present for lists and filters, but no new record can choose it.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    #[schema(required = false)]
    pub(crate) removing: bool,
    /// For a removed option, the one offered in its place today, if any.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schema(value_type = Option<String>)]
    pub(crate) successor: Option<Uuid>,
    /// The numbers that only the options of its list have, such as `chance`, or `most_days`: so many
    /// days a record is meant to have it, and longer is worth a look.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    #[schema(required = false)]
    pub(crate) numbers: BTreeMap<String, i64>,
}

impl Choice {
    pub(crate) const fn offered(&self) -> bool {
        !self.removed && !self.removing
    }

    /// An option of which nothing but the ID matters.
    pub(super) const fn only(id: Uuid) -> Self {
        Self {
            id,
            name: String::new(),
            colour: String::new(),
            means: None,
            removed: false,
            removing: false,
            successor: None,
            numbers: BTreeMap::new(),
        }
    }
}

#[derive(Clone, Debug)]
pub(crate) enum Type {
    Text {
        longest: usize,
        /// Whether it can have several lines.
        lines: bool,
    },
    /// A whole number from 0.
    Count,
    /// Any number.
    Number,
    YesNo,
    /// Amounts in one of these currencies, which `Shape` reads. The first is that of the workspace.
    Money {
        currencies: Vec<String>,
    },
    /// A day such as `2026-12-27`, the same everywhere.
    Date {
        /// Whether it can lie ahead. Then a list can be asked for the days that come.
        ahead: bool,
    },
    /// A moment in UTC, at which something happened.
    Moment,
    /// Since when something is so, and for how many days by now. A list compares the days.
    Days,
    /// The ID of one of these options, which `Shape` reads from this list.
    Choice {
        list: Cow<'static, str>,
        options: Vec<Choice>,
    },
    /// The ID of an account.
    Person {
        /// Whether nobody can be given it who only reads, because there is something to do for them.
        /// Whoever has it already keeps it.
        edits: bool,
    },
    Email,
    Phone,
    /// A page at `LinkedIn` whose address begins with one of these, such as `in` for a person.
    Profile {
        paths: &'static [&'static str],
    },
    /// A web domain that identifies whoever has it. Some identify nobody.
    Domain,
    /// The address of a page. Its domain joins the domains of the record.
    Website,
    /// Another record.
    Link(Link),
    /// The one of the values of that field that counts first.
    MainOf(&'static str),
}

/// A value as it is stored, and what it is found by among several.
#[derive(Debug, PartialEq)]
struct Read {
    key: String,
    value: Value,
}

impl Description {
    pub(super) const fn slot(&self) -> Option<usize> {
        match self.stored {
            Stored::Own(own) => own.slot,
            _ => None,
        }
    }

    /// Where the day of this field is a `date`, if it is one.
    pub(crate) const fn date(&self) -> Option<&'static str> {
        match (&self.is, self.stored) {
            (Type::Date { .. }, Stored::Elsewhere(at)) => at.order,
            _ => None,
        }
    }

    pub(crate) const fn new(key: &'static str, name: &'static str, is: Type) -> Self {
        Self {
            key: Cow::Borrowed(key),
            name: Cow::Borrowed(name),
            is,
            most: None,
            needed: false,
            starts: Start::Empty,
            made: None,
            searched: false,
            document: false,
            stored: Stored::Column,
            says: None,
        }
    }

    /// One of our options.
    pub(crate) const fn choice(key: &'static str, name: &'static str) -> Self {
        Self::choice_of(key, key, name)
    }

    /// The same with the options of a list that is not called like it.
    pub(crate) const fn choice_of(
        list: &'static str,
        key: &'static str,
        name: &'static str,
    ) -> Self {
        let list = Cow::Borrowed(list);
        let options = Vec::new();
        Self::new(key, name, Type::Choice { list, options })
    }

    pub(crate) const fn starts(mut self, starts: Start) -> Self {
        self.starts = starts;
        self
    }

    pub(crate) const fn made(mut self) -> Self {
        self.made = Some(Made::Saved);
        self
    }

    pub(crate) const fn follows(mut self) -> Self {
        self.made = Some(Made::Read);
        self
    }

    pub(crate) const fn document(mut self) -> Self {
        self.document = true;
        self
    }

    pub(crate) const fn searched(mut self) -> Self {
        self.searched = true;
        self
    }

    pub(crate) const fn elsewhere(mut self, stored: Elsewhere) -> Self {
        self.stored = Stored::Elsewhere(stored);
        self
    }

    pub(crate) const fn says(mut self, says: Says) -> Self {
        self.says = Some(says);
        self
    }

    pub(crate) const fn several(mut self, most: usize) -> Self {
        self.most = Some(most);
        self
    }

    pub(crate) const fn needed(mut self) -> Self {
        self.needed = true;
        self
    }

    /// Its link, if it has any.
    pub(super) const fn link(&self) -> Option<&Link> {
        match &self.is {
            Type::Link(link) => Some(link),
            _ => None,
        }
    }

    /// What each of its values says beside itself, such as a job title.
    pub(super) fn parts(&self) -> &[Part] {
        self.link().map_or(&[], |link| &link.parts)
    }

    /// What a search looks for in this value. None if it does not look in this field.
    pub(super) fn sought<'a>(&self, field: &'a Field, value: &'a Value) -> Option<&'a str> {
        match self.is {
            Type::Phone => Some(&field.key),
            Type::Email | Type::Domain | Type::Website | Type::Profile { .. } => value.as_str(),
            _ => value.as_str().filter(|_| self.searched),
        }
    }

    pub(super) fn field(&self, key: String) -> Field {
        Field {
            name: self.key.clone(),
            key: if self.most.is_some() {
                key
            } else {
                String::new()
            },
        }
    }

    /// Which field a value is about, and the value as it will be stored. None if it says nothing.
    pub(super) fn read(
        &self,
        all: &[Self],
        value: &Value,
    ) -> Result<(Field, Option<Value>), Invalid> {
        if self.document
            && let Type::Text { longest, .. } = self.is
        {
            let text = value::document(value, longest)?;
            return Ok((self.field(String::new()), text.map(Into::into)));
        }
        if let Stored::Own(own) = self.stored
            && own.of == super::own::OwnType::Rating
            && !value.is_null()
            && !matches!(value.as_u64(), Some(1..=5))
        {
            return Err(Invalid);
        }
        match self.is.read(all, value)? {
            Some(Read { key, value }) => Ok((self.field(key), Some(value))),
            // Without a value nobody can tell which one it is.
            None if self.most.is_some() => Err(Invalid),
            None => Ok((self.field(String::new()), None)),
        }
    }

    /// The key of the value that this one names, if this is a main one.
    pub(super) fn key_of_main(&self, all: &[Self], value: &Value) -> Option<String> {
        let Type::MainOf(_) = self.is else {
            return None;
        };
        Some(self.is.read(all, value).ok()??.key)
    }

    /// Whether somebody typed what it says, in their own words.
    pub(super) const fn is_typed(&self) -> bool {
        matches!(self.is, Type::Text { .. }) && self.made.is_none()
    }

    /// What this value identifies its record by: the type in `identities` and the key there.
    pub(super) fn identity(&self, field: &Field, value: &Value) -> Option<(String, String)> {
        let of = match self.is {
            Type::Email => "email",
            Type::Profile { .. } => "profile",
            Type::Domain => "domain",
            _ => return None,
        };
        let key = if field.repeats() {
            field.key.clone()
        } else {
            self.is.read(&[], value).ok()??.key
        };
        Some((of.to_owned(), key))
    }
}

/// The description with this key.
pub(super) fn find<'a>(all: &'a [Description], key: &str) -> Option<&'a Description> {
    all.iter().find(|one| one.key == key)
}

/// The domain that a website or an email address stands for, with its key and as somebody typed
/// it. None if it identifies nobody.
pub(super) fn domain_of(is: &Type, value: &Value) -> Option<(String, String)> {
    let typed = value.as_str()?;
    let host = match is {
        Type::Email => typed.rsplit_once('@')?.1,
        Type::Website => typed,
        _ => return None,
    };
    let (key, written) = domains::read(host)?;
    domains::why_shared(&key)
        .is_none()
        .then_some((key, written))
}

impl Type {
    /// A text on one line.
    pub(crate) const fn line(longest: usize) -> Self {
        Self::Text {
            longest,
            lines: false,
        }
    }

    fn read(&self, all: &[Description], value: &Value) -> Result<Option<Read>, Invalid> {
        let typed = |longest, key: fn(&str) -> Option<String>| {
            let text = text(value, longest)?;
            let read = |text: &str| {
                Ok(Read {
                    key: key(text).ok_or(Invalid)?,
                    value: text.into(),
                })
            };
            text.map(read).transpose()
        };
        match self {
            Self::Text {
                longest,
                lines: true,
            } => {
                let text = value
                    .as_str()
                    .map(|text| Value::from(text.replace("\r\n", "\n")));
                let text = text.as_ref().unwrap_or(value);
                Ok(once(lines(text, *longest)?))
            }
            Self::Text { longest, .. } => Ok(once(text(value, *longest)?)),
            Self::Count => match value {
                Value::Null => Ok(None),
                value => {
                    let count = value.as_u64().filter(|count| *count <= MOST_OF_A_COUNT);
                    Ok(once(Some(count.ok_or(Invalid)?)))
                }
            },
            Self::Number => Ok(once(number(value)?)),
            Self::YesNo => match value {
                Value::Null => Ok(None),
                Value::Bool(yes) => Ok(once(Some(*yes))),
                _ => Err(Invalid),
            },
            Self::Money { currencies } => money::read(value, currencies),
            Self::Date { .. } => {
                let day = text(value, LONGEST_NAME)?;
                if day.is_some_and(|day| !is_day(day)) {
                    return Err(Invalid);
                }
                Ok(once(day))
            }
            // Nobody types it.
            Self::Moment | Self::Days => Err(Invalid),
            Self::Choice { options, .. } => {
                let chosen = id_or_nothing(value)?;
                if chosen.is_some_and(|id| options.iter().all(|one| one.id != id)) {
                    return Err(Invalid);
                }
                Ok(chosen.map(|id| Read {
                    key: id.to_string(),
                    value: id.to_string().into(),
                }))
            }
            Self::Person { .. } => Ok(once(id_or_nothing(value)?.map(|id| id.to_string()))),
            Self::Email => typed(LONGEST_TEXT, email_key),
            Self::Phone => typed(LONGEST_NAME, phone_key),
            Self::Profile { paths } => {
                let Some(text) = text(value, LONGEST_TEXT)? else {
                    return Ok(None);
                };
                Ok(Some(Read {
                    key: profile_key(text, paths).ok_or(Invalid)?,
                    value: text.into(),
                }))
            }
            Self::Domain => {
                let Some(text) = text(value, LONGEST_TEXT)? else {
                    return Ok(None);
                };
                let (key, written) = domains::read(text).ok_or(Invalid)?;
                if domains::why_shared(&key).is_some() {
                    return Err(Invalid);
                }
                Ok(Some(Read {
                    key,
                    value: written.into(),
                }))
            }
            Self::Website => typed(LONGEST_TEXT, |text| domains::read(text).map(|(key, _)| key)),
            Self::Link(link) => link.read(value),
            Self::MainOf(of) => {
                let of = find(all, of).ok_or(Invalid)?;
                let read = of.is.read(all, value)?;
                Ok(read.map(|one| Read {
                    value: of.is.called(&one.value),
                    ..one
                }))
            }
        }
    }

    /// How a main one names this value.
    pub(super) fn called(&self, value: &Value) -> Value {
        match self {
            Self::Link(link) if link.only().is_none() => {
                serde_json::json!({ "kind": value["kind"], "id": value["id"] })
            }
            Self::Link(_) => value["id"].clone(),
            _ => value.clone(),
        }
    }
}

/// Apply the rules that hold for every kind, after a change. `before` is empty for a new record.
/// Names the fields that do not fit, and why.
pub(super) fn settle(
    all: &[Description],
    before: &Fields,
    after: &mut Fields,
) -> Vec<(String, Reason)> {
    let mut wrong = Vec::new();
    for one in all {
        let count = after.keys().filter(|field| field.name == one.key).count();
        if one.most.is_some_and(|most| count > most) {
            wrong.push((one.key.clone().into_owned(), Reason::TooMany));
        }
        if one.needed && count == 0 {
            wrong.push((one.key.clone().into_owned(), Reason::Invalid));
        }
        if let Type::MainOf(of) = one.is
            && let Some(of) = find(all, of)
            && !keep_main(all, one, of, before, after)
        {
            wrong.push((one.key.clone().into_owned(), Reason::Invalid));
        }
    }
    wrong
}

pub(super) struct Unoffered<'a> {
    pub(super) field: &'a Field,
    pub(super) says: &'a Value,
    pub(super) reason: Reason,
}

/// What a record says for the first time that nobody is offered any more, by its field and why that
/// does not fit: an amount in a currency that the workspace does not have, or an option that the team
/// removed. A link can say such an option as well.
pub(super) fn unoffered<'a>(
    all: &'a [Description],
    before: &Fields,
    after: &'a Fields,
) -> Vec<Unoffered<'a>> {
    let is_gone = |is: &Type, saw: Option<&Value>, says: &Value| match is {
        Type::Choice { options, .. } => {
            let id = id_in(says);
            saw != Some(says)
                && options
                    .iter()
                    .any(|one| !one.offered() && Some(one.id) == id)
        }
        _ => false,
    };
    let wrong = after.iter().filter_map(|(field, says)| {
        let (of, saw) = (find(all, &field.name)?, before.get(field));

        let reason = match &of.is {
            Type::Money { .. }
                if matches!(of.stored, Stored::Own(_))
                    && saw.is_some_and(|was| was["currency"] != says["currency"]) =>
            {
                Reason::Invalid
            }
            Type::Money { currencies } if !money::is_offered(currencies, saw, says) => {
                Reason::Invalid
            }
            Type::Link(link)
                if link.parts.iter().any(|part| {
                    let saw = saw.map(|link| &link[part.key()]);

                    is_gone(&part.is.is, saw, &says[part.key()])
                }) =>
            {
                Reason::Removed
            }
            is if is_gone(is, saw, says) => Reason::Removed,
            _ => return None,
        };
        Some(Unoffered {
            field,
            says,
            reason,
        })
    });
    wrong.collect()
}

/// Whoever has one of these always has a main one. Gives false if somebody chose one that the
/// record does not have.
fn keep_main(
    all: &[Description],
    main: &Description,
    of: &Description,
    before: &Fields,
    after: &mut Fields,
) -> bool {
    let place = main.field(String::new());
    let chosen = after.get(&place);
    // Another spelling of one that it has means that one.
    let read = chosen.and_then(|chosen| of.read(all, chosen).ok());
    let known = read.and_then(|(field, _)| after.get(&field));
    let fits = known.is_some() || chosen.is_none() || chosen == before.get(&place);
    // Whoever removes the main one leaves it to us which is next.
    let next = || after.iter().find(|(field, _)| field.name == of.key);
    let known = known.or_else(|| next().map(|(_, value)| value));
    match known.map(|value| of.is.called(value)) {
        Some(value) => after.insert(place, value),
        None => after.remove(&place),
    };
    fits
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    const NAME: Field = Field::once("name");
    const MAIN: Field = Field::once("main_email");
    const ALL: &[Description] = &[
        Description::new("name", "Name", Type::line(5)).needed(),
        Description::new("emails", "Addresses", Type::Email).several(3),
        Description::new("main_email", "Main address", Type::MainOf("emails")),
        Description::new("places", "Places", Type::Link(Link::to("place", &[]))).several(3),
        Description::new("main_place", "Main place", Type::MainOf("places")),
        Description::new("website", "Website", Type::Website),
        Description::new("domains", "Domains", Type::Domain).several(3),
    ];
    const DAY: Type = Type::Date { ahead: true };
    const HERE: &str = "00000000-0000-4000-8000-000000000001";

    fn read(field: &str, value: impl Into<Value>) -> Result<(String, Option<Value>), Invalid> {
        let read = find(ALL, field).unwrap().read(ALL, &value.into())?;
        Ok((read.0.key, read.1))
    }

    /// A record with these values.
    fn has(given: &[(&str, Value)]) -> Fields {
        let all = given.iter().map(|(field, value)| {
            let (field, value) = find(ALL, field).unwrap().read(ALL, value).unwrap();
            (field, value.unwrap())
        });
        all.chain([(NAME, "Nora".into())]).collect()
    }

    #[test]
    fn an_address_is_the_same_however_it_is_written() {
        for (written, key) in [
            ("Nora@Lind.Example", "nora@lind.example"),
            (" nora@lind.example ", "nora@lind.example"),
            ("info@PŘÍKLAD.example", "info@xn--pklad-zsa96e.example"),
            (
                "info@xn--pklad-zsa96e.example",
                "info@xn--pklad-zsa96e.example",
            ),
            // These can be two people.
            ("no.ra+crm@lind.example", "no.ra+crm@lind.example"),
        ] {
            let expected = (key.to_owned(), Some(written.trim().into()));
            assert_eq!(read("emails", written), Ok(expected));
        }
        for wrong in [
            "",
            "nora",
            "nora@",
            "@lind.example",
            "a b@lind.example",
            "nora@127.0.0.1",
        ] {
            assert_eq!(read("emails", wrong), Err(Invalid), "{wrong}");
        }
    }

    #[test]
    fn a_text_is_kept_without_the_space_around_it() {
        let once = |value: Option<&str>| Ok((String::new(), value.map(Value::from)));
        assert_eq!(read("name", " Nora "), once(Some("Nora")));
        assert_eq!(read("name", "  "), once(None));
        for wrong in ["Li\nnd".into(), 38.into(), "Noraly".into()] {
            let wrong: Value = wrong;
            assert_eq!(read("name", wrong.clone()), Err(Invalid), "{wrong}");
        }
    }

    #[test]
    fn a_text_of_several_lines_keeps_them() {
        let text = Type::Text {
            longest: 9,
            lines: true,
        };
        let read = |value: &str| {
            text.read(&[], &value.into())
                .map(|read| read.unwrap().value)
        };
        assert_eq!(read(" One\r\nTwo\n"), Ok("One\nTwo".into()));
        assert_eq!(read("One\u{7}"), Err(Invalid));
        assert_eq!(read("0123456789"), Err(Invalid));
    }

    #[test]
    fn a_choice_is_one_of_its_options() {
        let options = vec![Choice {
            id: HERE.parse().unwrap(),
            name: "Prospect".to_owned(),
            colour: "blue".to_owned(),
            means: None,
            removed: false,
            removing: false,
            successor: None,
            numbers: BTreeMap::new(),
        }];
        let list = "status".into();
        let status = Type::Choice { list, options };
        let read = |value: Value| Ok(status.read(&[], &value)?.map(|read| read.value));
        assert_eq!(read(HERE.into()), Ok(Some(HERE.into())));
        assert_eq!(read(Value::Null), Ok(None));
        for wrong in ["Prospect", "00000000-0000-4000-8000-000000000002"] {
            assert_eq!(read(wrong.into()), Err(Invalid), "{wrong}");
        }
        for wrong in [json!(-1), json!(1.5), json!("12"), json!(1_000_000_001)] {
            assert!(Type::Count.read(&[], &wrong).is_err(), "{wrong}");
        }
    }

    #[test]
    fn a_number_and_a_day_have_one_spelling() {
        let read = |is: &Type, value: Value| Ok(is.read(&[], &value)?.map(|read| read.value));
        for (number, saved) in [(json!(2.0), json!(2)), (json!(-0.5), json!(-0.5))] {
            assert_eq!(read(&Type::Number, number), Ok(Some(saved)));
        }
        for wrong in [json!("2"), json!(1e16)] {
            assert_eq!(read(&Type::Number, wrong), Err(Invalid));
        }
        for day in ["2024-02-29", "2026-12-31"] {
            assert_eq!(read(&DAY, day.into()), Ok(Some(day.into())));
        }
        for wrong in [
            "2026-02-29",
            "2026-13-01",
            "26-1-1",
            "2026-12-27T10:00:00Z",
            "+026-01-01",
        ] {
            assert_eq!(read(&DAY, wrong.into()), Err(Invalid), "{wrong}");
        }
    }

    #[test]
    fn a_host_that_many_share_is_a_website_and_no_domain() {
        let page = "https://www.facebook.com/northwind";
        assert_eq!(read("website", page).unwrap().1, Some(page.into()));
        assert_eq!(domain_of(&Type::Website, &page.into()), None);
        assert_eq!(read("domains", "facebook.com"), Err(Invalid));
        let own = domain_of(&Type::Website, &"https://Northwind.example/en".into());
        let northwind = "northwind.example".to_owned();
        assert_eq!(own, Some((northwind.clone(), northwind)));
        assert_eq!(domain_of(&Type::Email, &"nora@gmail.com".into()), None);
    }

    #[test]
    fn whoever_has_several_always_has_a_main_one() {
        let emails = |all: &[&str], main: Option<&str>| {
            let all = all.iter().map(|one| ("emails", Value::from(*one)));
            let main = main.map(|main| ("main_email", main.into()));
            has(&all.chain(main).collect::<Vec<_>>())
        };
        let (a, b, c) = ("a@x.example", "b@x.example", "c@x.example");
        for (before, after, expected) in [
            // The first one becomes it.
            (emails(&[], None), emails(&[a], None), Some(a)),
            // It stays while others come and go.
            (emails(&[b], Some(b)), emails(&[a, b], Some(b)), Some(b)),
            // It was removed, and the next one takes its place.
            (emails(&[b, c], Some(b)), emails(&[c], Some(b)), Some(c)),
            (emails(&[b], Some(b)), emails(&[], Some(b)), None),
            // It is shown as somebody typed it.
            (
                emails(&[], None),
                emails(&["B@x.example"], Some("b@X.example")),
                Some("B@x.example"),
            ),
        ] {
            let mut settled = after.clone();
            assert_eq!(settle(ALL, &before, &mut settled), [], "{after:?}");
            let main = settled.get(&MAIN).and_then(Value::as_str);
            assert_eq!(main, expected, "{after:?}");
        }
        let mut stranger = emails(&[a], Some("z@x.example"));
        let wrong = settle(ALL, &emails(&[], None), &mut stranger);
        assert_eq!(wrong, [("main_email".to_owned(), Reason::Invalid)]);
        // A main link is only the ID.
        let mut linked = has(&[("places", json!({ "id": HERE }))]);
        assert_eq!(settle(ALL, &Fields::new(), &mut linked), []);
        assert_eq!(linked[&Field::once("main_place")], HERE);
    }

    #[test]
    fn a_field_has_its_limit_and_can_be_needed() {
        let many = |count: usize| {
            let all = (0..count).map(|at| ("emails", format!("{at}@x.example").into()));
            has(&all.collect::<Vec<_>>())
        };
        assert_eq!(settle(ALL, &Fields::new(), &mut many(3)), []);
        assert_eq!(
            settle(ALL, &Fields::new(), &mut many(4)),
            [("emails".to_owned(), Reason::TooMany)]
        );
        let wrong = settle(ALL, &Fields::new(), &mut Fields::new());
        assert_eq!(wrong, [("name".to_owned(), Reason::Invalid)]);
    }
}
