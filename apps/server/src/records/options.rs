//! The options of a choice, as a team changes them: a name, a colour, a place and the numbers that
//! some lists have. This is what somebody asks for, what is answered, and the rules of every list,
//! without a database. A kind says which lists it has and what only those keep to, see `List`, and
//! `save/options.rs` saves a change. `docs/adr/0023-stages-stays-and-endings.md` says why.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

use super::field::Choice;
use super::kind::{Pending, Place};
use super::save::Replaced;
use crate::platform::{Failure, WorkspaceContext, valid_name};

/// The most letters in the name of an option.
const LONGEST: usize = 60;
/// A new one gets the first of these that the fewest others have.
const COLOURS: [&str; 7] = ["blue", "violet", "amber", "teal", "slate", "green", "red"];

/// One change of a list: one of `add`, `edit` and `remove`.
#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangeOption {
    pub(super) workspace: WorkspaceContext,
    /// A random UUID. The same request with the same one is done once.
    pub(super) operation_id: String,
    /// As in a save.
    pub(super) agent: Option<String>,
    /// Such as `stage`. A field with a choice says which list it has.
    pub(super) list: String,
    /// Which option to edit or remove. For a new one it can be left out, or a client chooses a random
    /// UUID.
    pub(super) id: Option<String>,
    /// A new option. It needs a name. Without a colour it gets the next one, and without a place it
    /// stands at the end.
    pub(super) add: Option<OptionSays>,
    /// What is left out stays as it is.
    pub(super) edit: Option<OptionSays>,
    /// What the person saw of that. If somebody made it say something else, nothing changes. A place
    /// is always taken as it is wished.
    pub(super) saw: Option<OptionSays>,
    pub(super) remove: Option<RemoveOption>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct OptionSays {
    /// Up to 60 characters. No other one in the list is called the same.
    pub(super) name: Option<String>,
    pub(super) colour: Option<String>,
    /// Beside which other one it stands. Below means after it.
    pub(super) place: Option<Place>,
    /// What only the options of this list have, such as `chance`. Null empties one.
    #[serde(default)]
    pub(super) numbers: BTreeMap<String, Option<i64>>,
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct RemoveOption {
    /// The option ID, or "none" to clear an optional choice. Needed if any record has it, also in the trash.
    pub(super) to: Option<String>,
}

/// What a change of an option did, also when it is repeated.
#[derive(Debug, Default, Serialize, ToSchema)]
pub(crate) struct OptionChanged {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) job: Option<super::save::jobs::Job>,
    /// None if it already was like this, so nothing changed.
    pub(super) revision: Option<i64>,
    /// Names this revision in this history. Give it to `undoRecords` to take the change back.
    pub(super) mark: Option<String>,
    pub(super) option: Option<ChangedOption>,
    /// How many records got another option, also in the trash.
    pub(super) records: i64,
}

/// What a change did to an option, with what it was called then.
#[derive(Clone, Debug, Serialize, Deserialize, ToSchema)]
pub(crate) struct ChangedOption {
    pub(super) list: String,
    #[schema(value_type = String)]
    pub(super) id: Uuid,
    pub(super) name: String,
    pub(super) what: OptionDid,
    /// `name`, `colour`, `place`, `removed` and the numbers of its list, as far as they changed. A
    /// place says only whether it moved.
    pub(super) fields: Vec<Replaced>,
    /// Where its records went, or came back from.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(super) to: Option<OtherOption>,
    /// An explicit choice to clear records, also on redo.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[schema(required = false)]
    pub(super) empty: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub(crate) enum OptionDid {
    Added,
    Edited,
    Removed,
    /// An undo brought it back.
    Restored,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub(crate) struct OtherOption {
    #[schema(value_type = String)]
    pub(super) id: Uuid,
    pub(super) name: String,
}

/// An option that an undo left as it is.
#[derive(Debug, Serialize, ToSchema)]
pub(crate) struct OptionName {
    pub(super) list: String,
    /// As it is called now.
    pub(super) name: String,
}

impl From<&Choice> for OtherOption {
    fn from(option: &Choice) -> Self {
        Self {
            id: option.id,
            name: option.name.clone(),
        }
    }
}

/// What one list of options keeps to beside the rules of all of them.
pub(crate) trait List: Sync {
    /// As a field with a choice names it.
    fn name(&self) -> &str;

    /// Refuse a new or another option that does not fit, and say what nobody decided about a new one.
    /// `others` are offered as well, in their order.
    fn settle(
        &self,
        others: &[&Choice],
        before: Option<&Choice>,
        after: &mut Choice,
    ) -> Result<(), Failure>;

    /// Whether one can stand behind this one. The first place of a list has nothing before it.
    fn can_follow(&self, _before: Option<&Choice>) -> bool {
        true
    }

    /// Whether this one can stand elsewhere.
    fn may_move(&self, _option: &Choice) -> bool {
        true
    }

    /// Refuse to remove one that has to stay beside these.
    fn may_go(&self, others: &[&Choice], option: &Choice) -> Result<(), Failure>;

    fn allows_empty(&self) -> bool {
        false
    }

    /// Whether records can get this one in the place of one that goes.
    fn takes(&self, _option: &Choice) -> bool {
        true
    }

    /// Which one those of an option that stood at this place are offered first.
    fn instead<'a>(&self, others: &[&'a Choice], _at: usize) -> Option<&'a Choice> {
        others.iter().copied().find(|one| self.takes(one))
    }

    /// Write the numbers of an option that is there already.
    fn write<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _option: &'a Choice,
    ) -> Pending<'a, ()> {
        Box::pin(async { Ok(()) })
    }
}

use super::own::MOST_OPTIONS;

/// A list of names and colours.
pub(crate) struct Plain<'a> {
    pub(crate) name: &'a str,
    /// So many always stay.
    pub(crate) least: usize,
    /// The meaning that another rule still needs, whatever its name.
    pub(crate) keep: Option<&'a str>,
}

impl<'a> Plain<'a> {
    pub(super) fn own(name: &'a str) -> Self {
        Self {
            name,
            least: 0,
            keep: None,
        }
    }
}

impl List for Plain<'_> {
    fn name(&self) -> &str {
        self.name
    }

    fn settle(
        &self,
        others: &[&Choice],
        before: Option<&Choice>,
        after: &mut Choice,
    ) -> Result<(), Failure> {
        if !after.numbers.is_empty() {
            return Err(Failure::InvalidRequest);
        }
        if before.is_none() && others.len() >= MOST_OPTIONS {
            return Err(Failure::OptionLimit { most: MOST_OPTIONS });
        }
        Ok(())
    }

    fn allows_empty(&self) -> bool {
        self.least == 0
    }

    fn may_go(&self, others: &[&Choice], option: &Choice) -> Result<(), Failure> {
        if option.means.as_deref() == self.keep && self.keep.is_some() {
            return Err(Failure::OptionFixed);
        }
        (others.len() >= self.least)
            .then_some(())
            .ok_or(Failure::LastOption)
    }
}

/// An option with its place, which is an exact number as a text.
#[derive(Clone, Debug)]
pub(crate) struct Placed {
    pub(super) option: Choice,
    pub(super) place: String,
}

/// The fields of an option that every list has.
pub(super) const NAME: &str = "name";
pub(super) const COLOUR: &str = "colour";
pub(super) const PLACE: &str = "place";
pub(super) const REMOVED: &str = "removed";

impl Placed {
    /// Everything that a change can say about it.
    fn says(&self) -> Map<String, Value> {
        let numbers = self.option.numbers.iter();
        let numbers = numbers.map(|(name, value)| (name.clone(), Value::from(*value)));
        let own = [
            (NAME, self.option.name.clone().into()),
            (COLOUR, self.option.colour.clone().into()),
            (PLACE, self.place.clone().into()),
        ];
        let removed = self.option.removed.then(|| (REMOVED, true.into()));
        let own = own.into_iter().chain(removed);
        own.map(|(name, value)| (name.to_owned(), value))
            .chain(numbers)
            .collect()
    }

    /// Take one of these over. Nothing in the history has another form.
    pub(super) fn say(&mut self, field: &str, value: Option<&Value>) {
        let text = || value.and_then(Value::as_str).map(str::to_owned);
        match field {
            NAME => self.option.name = text().unwrap_or_default(),
            COLOUR => self.option.colour = text().unwrap_or_default(),
            PLACE => self.place = text().unwrap_or_default(),
            REMOVED => self.option.removed = value.is_some(),
            _ => {
                let numbers = &mut self.option.numbers;
                match value.and_then(Value::as_i64) {
                    Some(value) => numbers.insert(field.to_owned(), value),
                    None => numbers.remove(field),
                };
            }
        }
    }

    pub(super) fn said(&self, field: &str) -> Option<Value> {
        self.says().remove(field)
    }
}

/// Whether somebody made it say something else than a person saw who wants to change just that.
/// Gives the first such field. Two people who change different fields never hear of each other.
pub(super) fn changed(now: &Placed, saw: &OptionSays, wish: &OptionSays) -> Option<String> {
    let text = |value: &Option<String>| value.as_deref().map(Value::from);
    let own = [
        (NAME, text(&saw.name), text(&wish.name)),
        (COLOUR, text(&saw.colour), text(&wish.colour)),
    ];
    let own = own.into_iter().filter(|(_, saw, _)| saw.is_some());
    let numbers = saw.numbers.iter().map(|(name, saw)| {
        let want = wish.numbers.get(name).copied().flatten();
        (&**name, saw.map(Value::from), want.map(Value::from))
    });
    let mut all = own.chain(numbers);
    let other = all.find(|(field, saw, want)| {
        let now = now.said(field);
        now != *saw && now != *want
    });
    other.map(|(field, ..)| field.to_owned())
}

/// What is different, in the order of the names of the fields.
pub(super) fn difference(before: &Placed, after: &Placed) -> Vec<Replaced> {
    let (mut was, mut now) = (before.says(), after.says());
    let mut fields: Vec<_> = was.keys().chain(now.keys()).cloned().collect();
    fields.sort_unstable();
    fields.dedup();
    let all = fields.into_iter().map(|field| Replaced {
        before: was.remove(&field),
        after: now.remove(&field),
        field,
    });
    all.filter(|one| one.before != one.after).collect()
}

/// Those that are offered, without this one, and where it stands among them.
pub(super) fn others(all: &[Placed], id: Option<Uuid>) -> (Vec<&Choice>, Option<usize>) {
    let offered = all.iter().map(|one| &one.option);
    let mut offered: Vec<_> = offered.filter(|one| !one.removed).collect();
    let at = offered.iter().position(|one| Some(one.id) == id);
    if let Some(at) = at {
        offered.remove(at);
    }
    (offered, at)
}

/// Whether another one is called like this. Commands go by the name, and people as well.
pub(super) fn is_taken(others: &[&Choice], name: &str) -> bool {
    use snowblocks_actions::words::option_name;
    let name = option_name(name);
    others.iter().any(|one| option_name(&one.name) == name)
}

/// Where somebody wants an option among the others.
pub(super) fn stands(
    list: &dyn List,
    others: &[&Choice],
    is_at: Option<usize>,
    wish: Option<Place>,
) -> Result<usize, Failure> {
    let fits =
        |at: usize| list.can_follow(at.checked_sub(1).and_then(|at| others.get(at)).copied());
    let Some(wish) = wish else {
        // The end is the last place that a new one can have.
        let end = || (0..=others.len()).rev().find(|at| fits(*at));
        return Ok(is_at.or_else(end).unwrap_or_default());
    };
    let (Place::Below(other) | Place::Above(other)) = wish;
    let at = others.iter().position(|one| one.id == other);
    let at = at.ok_or(Failure::OptionUnknown)? + usize::from(matches!(wish, Place::Below(_)));
    fits(at).then_some(at).ok_or(Failure::OptionFixed)
}

/// What an option says once a wish is granted, or why it is not. Its place is no part of it.
pub(super) fn granted(
    list: &dyn List,
    others: &[&Choice],
    before: Option<&Choice>,
    id: Uuid,
    wish: &OptionSays,
) -> Result<Choice, Failure> {
    let mut after = named(others, before, id, wish)?;
    list.settle(others, before, &mut after)?;
    Ok(after)
}

/// The rules of a name and a colour also hold for the first options of a new field.
pub(super) fn named(
    others: &[&Choice],
    before: Option<&Choice>,
    id: Uuid,
    wish: &OptionSays,
) -> Result<Choice, Failure> {
    let mut after = before.cloned().unwrap_or_else(|| Choice {
        colour: next_colour(others).to_owned(),
        ..Choice::only(id)
    });
    if let Some(name) = &wish.name {
        let name = name.trim();
        if !valid_name(name) || name.chars().count() > LONGEST {
            return Err(Failure::InvalidName);
        }
        if after.name != name && is_taken(others, name) {
            return Err(Failure::OptionNameTaken);
        }
        name.clone_into(&mut after.name);
    }
    if after.name.is_empty() {
        return Err(Failure::InvalidName);
    }
    if let Some(colour) = &wish.colour {
        if colour != &after.colour && !COLOURS.contains(&&**colour) {
            return Err(Failure::InvalidRequest);
        }
        after.colour.clone_from(colour);
    }
    for (name, value) in &wish.numbers {
        match value {
            Some(value) => after.numbers.insert(name.clone(), *value),
            None => after.numbers.remove(name),
        };
    }
    Ok(after)
}

fn next_colour(others: &[&Choice]) -> &'static str {
    let used = |colour: &&&str| others.iter().filter(|one| one.colour == ***colour).count();
    COLOURS.iter().min_by_key(used).unwrap_or(&COLOURS[0])
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Nothing stands behind the last one, which knows what it means.
    struct Closed;

    impl List for Closed {
        fn name(&self) -> &'static str {
            "closed"
        }

        fn settle(&self, _: &[&Choice], _: Option<&Choice>, _: &mut Choice) -> Result<(), Failure> {
            Ok(())
        }

        fn can_follow(&self, before: Option<&Choice>) -> bool {
            before.is_none_or(|before| before.means.is_none())
        }

        fn may_go(&self, _: &[&Choice], _: &Choice) -> Result<(), Failure> {
            Ok(())
        }
    }

    fn placed(id: u128, name: &str, means: Option<&str>) -> Placed {
        let option = Choice {
            name: name.to_owned(),
            colour: "blue".to_owned(),
            means: means.map(str::to_owned),
            ..Choice::only(Uuid::from_u128(id))
        };
        let place = id.to_string();
        Placed { option, place }
    }

    #[test]
    fn an_option_stands_where_somebody_wants_it() {
        let mut all = vec![placed(1, "One", None), placed(2, "Two", None)];
        all.push(placed(3, "End", Some("end")));
        let (below, above) = (
            |id| Some(Place::Below(Uuid::from_u128(id))),
            |id| Some(Place::Above(Uuid::from_u128(id))),
        );
        let new = |wish| stands(&Closed, &others(&all, None).0, None, wish);
        assert_eq!(new(None), Ok(2));
        assert_eq!(new(above(1)), Ok(0));
        assert_eq!(new(above(3)), Ok(2));
        assert_eq!(new(below(3)), Err(Failure::OptionFixed));
        assert_eq!(new(below(9)), Err(Failure::OptionUnknown));
        let (rest, at) = others(&all, Some(Uuid::from_u128(1)));
        assert_eq!(at, Some(0));
        assert_eq!(stands(&Closed, &rest, at, None), Ok(0));
        assert_eq!(stands(&Closed, &rest, at, below(2)), Ok(1));
        all[1].option.removed = true;
        assert_eq!(
            stands(&Closed, &others(&all, None).0, None, below(2)),
            Err(Failure::OptionUnknown)
        );
    }

    #[test]
    fn a_name_is_short_and_belongs_to_one_option() {
        let all = [placed(1, "One", None), placed(2, "Two", None)];
        let named = |id: u128, before: Option<&Choice>, name: &str| {
            let id = Uuid::from_u128(id);
            let wish = OptionSays {
                name: Some(name.to_owned()),
                colour: None,
                place: None,
                numbers: BTreeMap::new(),
            };
            let (rest, _) = others(&all, Some(id));
            let done = granted(&Closed, &rest, before, id, &wish);
            done.map(|one| (one.name, one.colour))
        };
        let own = |name: &str, colour: &str| Ok((name.to_owned(), colour.to_owned()));
        assert_eq!(named(3, None, " Three "), own("Three", "violet"));
        assert_eq!(
            named(3, None, &"é".repeat(60)),
            own(&"é".repeat(60), "violet")
        );
        assert_eq!(named(3, None, &"é".repeat(61)), Err(Failure::InvalidName));
        assert_eq!(named(3, None, " "), Err(Failure::InvalidName));
        assert_eq!(named(3, None, "tWO"), Err(Failure::OptionNameTaken));
        let one = Some(&all[0].option);
        assert_eq!(named(1, one, "ONE"), own("ONE", "blue"));
        assert_eq!(named(1, one, "Two"), Err(Failure::OptionNameTaken));
    }

    #[test]
    fn a_change_says_only_what_is_different() {
        let before = placed(1, "One", None);
        let mut after = before.clone();
        assert_eq!(difference(&before, &after).len(), 0);
        after.say(NAME, Some(&"Other".into()));
        after.say(REMOVED, Some(&true.into()));
        after.say("size", Some(&7.into()));
        let all = difference(&before, &after);
        let fields: Vec<_> = all.iter().map(|one| &*one.field).collect();
        assert_eq!(fields, [NAME, REMOVED, "size"]);
        for one in &all {
            after.say(&one.field, one.before.as_ref());
        }
        assert_eq!(difference(&before, &after).len(), 0);
    }
}
