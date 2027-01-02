//! What a record has to say to be in a list: how somebody asks for it, which operators a field has,
//! and the SQL for it.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use snowblocks_actions::amount::Amount;
use utoipa::ToSchema;
use uuid::Uuid;

use super::kept;
use super::search::digits;
use super::statement::{Day, Has, Statement, anywhere};
use crate::platform::{Failure, id};
use crate::records::field::{
    Description, Elsewhere, LONGEST_NAME, Stored, Type, is_day, number, text,
};

/// A hundred years.
const MOST_DAYS: u64 = 36_500;

const MOST_VALUES: usize = 100;

/// What a record has to say to be in the list.
#[derive(Clone, Debug, Deserialize, Serialize, ToSchema)]
#[schema(as = FilterCondition)]
#[serde(deny_unknown_fields)]
pub(crate) struct Condition {
    /// `name`, a field of the kind or a part of one. Of several values one has to fit.
    pub(super) field: String,
    /// One of the operators of that field, see `describeFields`.
    pub(super) is: Operator,
    /// What to compare with, if the operator needs it: a text, a number, an amount of money as its
    /// exact text, a day such as `2026-12-27`, an ID, how many days, or a period such as `this month`. For `is` and `is_not` also a list of
    /// IDs, of which one has to fit, or none.
    #[serde(default)]
    pub(super) value: Value,
    /// Those that say nothing there fit too. Only with an operator that compares.
    #[serde(default)]
    pub(super) or_empty: bool,
}

impl Condition {
    pub(crate) fn new(field: &str, is: Operator, value: impl Into<Value>) -> Self {
        Self {
            field: field.to_owned(),
            is,
            value: value.into(),
            or_empty: false,
        }
    }

    /// Whether it only leaves out records that say something certain in this field.
    pub(crate) fn leaves_out(&self, field: &str) -> bool {
        self.field == field && self.is == Operator::IsNot
    }
}

/// A stretch of days that somebody names. Weeks begin on Monday.
#[derive(Clone, Copy)]
pub(super) struct Period {
    /// What PostgreSQL calls the unit, and how long it is. None for a single day.
    unit: Option<(&'static str, &'static str)>,
    /// Which one: the one of today, or so many after it.
    by: i32,
}
impl Period {
    fn read(text: &str) -> Option<Self> {
        match text {
            "today" => return Some(Self { unit: None, by: 0 }),
            "tomorrow" => return Some(Self { unit: None, by: 1 }),
            _ => {}
        }
        let (which, unit) = text.split_once(' ')?;
        let by = match which {
            "this" => 0,
            "last" => -1,
            "next" => 1,
            _ => return None,
        };
        let unit = match unit {
            "week" => ("'week'", "interval '1 week'"),
            "month" => ("'month'", "interval '1 month'"),
            "quarter" => ("'quarter'", "interval '3 months'"),
            "year" => ("'year'", "interval '1 year'"),
            _ => return None,
        };
        Some(Self {
            unit: Some(unit),
            by,
        })
    }

    /// Its first day, and the one after its last.
    fn days(self) -> (Day, Day) {
        let Self { unit, by } = self;
        match unit {
            Some(unit) => (Day::Begins(unit, by), Day::Begins(unit, by + 1)),
            None => (Day::Ago(-by), Day::Ago(-by - 1)),
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
#[schema(as = FilterOperator)]
pub(crate) enum Operator {
    /// Without regard to accents and capital letters.
    Contains,
    Is,
    /// Also those that say nothing.
    IsNot,
    /// Of money it is the whole of it, in the currency of the workspace.
    MoreThan,
    LessThan,
    /// A day, or a period as in `during`: before its first day, or after its last. Days begin in the
    /// time zone of the workspace.
    Before,
    After,
    /// Today and so many days before.
    InLast,
    MoreThanAgo,
    /// Today and so many days after. Only a field whose days can lie ahead has this and the next one.
    InNext,
    MoreThanAway,
    /// `today`, or `this` or `last` with `week`, `month`, `quarter` or `year`. A field with
    /// `in_next` also has `tomorrow`, and `next` with one of these.
    During,
    Empty,
    Filled,
}

/// How a list can filter by this field.
pub(in crate::records) fn operators(
    all: &[Description],
    field: &Description,
) -> &'static [Operator] {
    use Operator::{
        After, Before, Contains, During, Empty, Filled, InLast, InNext, Is, IsNot, LessThan,
        MoreThan, MoreThanAgo, MoreThanAway,
    };
    match kept(all, field) {
        Type::YesNo => &[Is],
        Type::Text { .. }
        | Type::Email
        | Type::Phone
        | Type::Profile { .. }
        | Type::Domain
        | Type::Website => &[Contains, Empty, Filled],
        Type::Count | Type::Number | Type::Days | Type::Money { .. } => {
            &[MoreThan, LessThan, Empty, Filled]
        }
        Type::Link(link) if link.by_day => &[Empty, Filled],
        Type::Choice { .. } | Type::Person { .. } | Type::Link(_) => &[Is, IsNot, Empty, Filled],
        Type::Date { ahead: true } => &[
            Before,
            After,
            InLast,
            InNext,
            MoreThanAgo,
            MoreThanAway,
            During,
            Empty,
            Filled,
        ],
        Type::Date { .. } | Type::Moment => {
            &[Before, After, InLast, MoreThanAgo, During, Empty, Filled]
        }
        Type::MainOf(_) => &[],
    }
}

/// A condition whose value was read.
pub(super) struct Fits<'a> {
    pub(super) path: Option<&'static crate::records::Path>,
    pub(super) field: &'a Description,
    pub(super) is: &'a Type,
    pub(super) test: Test,
    pub(super) or_empty: bool,
}

#[derive(Clone)]
pub(super) enum Test {
    /// The text as `fold` made it.
    Contains(String),
    Is(Vec<Uuid>),
    YesNo(bool),
    Rating(i64),
    IsNot(Vec<Uuid>),
    /// Exactly this text. No filter of a person asks it.
    Says(String),
    MoreThan(String),
    LessThan(String),
    /// The first day that does not fit.
    Before(Day),
    /// The first day that fits.
    After(Day),
    InLast(i32),
    InNext(i32),
    MoreThanAgo(i32),
    MoreThanAway(i32),
    During(Period),
    On(String),
    Empty,
    Filled,
}

impl Test {
    pub(super) fn read(is: &Type, operator: Operator, value: &Value) -> Option<Self> {
        let number = || match is {
            Type::Money { .. } => Some(Amount::exact(value.as_str()?)?.to_string()),
            _ => Some(number(value).ok()??.to_string()),
        };
        let chosen = || match value {
            Value::Array(all) if (1..=MOST_VALUES).contains(&all.len()) => {
                all.iter().map(|one| one.as_str().and_then(id)).collect()
            }
            one => one.as_str().and_then(id).map(|id| vec![id]),
        };
        // The first day of what somebody named, and the one after its last.
        let day = || match value.as_str()? {
            day if is_day(day) => Some((Day::Given(day.to_owned()), Day::After(day.to_owned()))),
            period => Period::read(period).map(Period::days),
        };
        let days = || {
            let days = value.as_u64().filter(|days| (1..=MOST_DAYS).contains(days));
            days.and_then(|days| i32::try_from(days).ok())
        };
        let test = match operator {
            Operator::Contains => Self::Contains(text(value, LONGEST_NAME).ok()??.to_owned()),
            Operator::Is if matches!(is, Type::YesNo) => Self::YesNo(value.as_bool()?),
            Operator::Is => Self::Is(chosen()?),
            Operator::IsNot => Self::IsNot(chosen()?),
            Operator::MoreThan => Self::MoreThan(number()?),
            Operator::LessThan => Self::LessThan(number()?),
            Operator::Before => Self::Before(day()?.0),
            Operator::After => Self::After(day()?.1),
            Operator::InLast => Self::InLast(days()?),
            Operator::InNext => Self::InNext(days()?),
            Operator::MoreThanAgo => Self::MoreThanAgo(days()?),
            Operator::MoreThanAway => Self::MoreThanAway(days()?),
            Operator::During if value.as_str().is_some_and(is_day) => {
                Self::On(value.as_str()?.to_owned())
            }
            Operator::During => Self::During(Period::read(value.as_str()?)?),
            Operator::Empty if value.is_null() => Self::Empty,
            Operator::Filled if value.is_null() => Self::Filled,
            Operator::Empty | Operator::Filled => return None,
        };
        test.is_known(is).then_some(test)
    }

    /// Whether it asks only for days that are still to come.
    const fn lies_ahead(&self) -> bool {
        matches!(
            self,
            Self::InNext(_) | Self::MoreThanAway(_) | Self::During(Period { by: 1.., .. })
        )
    }

    /// An option has to be there, and days that come only fit where they can lie ahead. Whether a
    /// person or a record is there, only the records can say.
    fn is_known(&self, is: &Type) -> bool {
        match (self, is) {
            (Self::Is(ids) | Self::IsNot(ids), Type::Choice { options, .. }) => {
                ids.iter().all(|id| options.iter().any(|one| one.id == *id))
            }
            (_, Type::Date { ahead: true }) => true,
            _ => !self.lies_ahead(),
        }
    }
}

impl Fits<'_> {
    pub(super) fn uses_today(&self) -> bool {
        matches!(self.is, Type::Days)
            || matches!(
                self.test,
                Test::Before(Day::Ago(_) | Day::Begins(..))
                    | Test::After(Day::Ago(_) | Day::Begins(..))
                    | Test::During(_)
                    | Test::InLast(_)
                    | Test::InNext(_)
                    | Test::MoreThanAgo(_)
                    | Test::MoreThanAway(_)
            )
    }

    pub(super) fn write(&self, all: &mut Statement) -> Result<(), Failure> {
        if self.or_empty {
            let fits = |test| Fits {
                test,
                or_empty: false,
                ..*self
            };
            all.sql("(");
            fits(self.test.clone()).write(all)?;
            all.sql(" OR ");
            fits(Test::Empty).write(all)?;
            all.sql(")");
            return Ok(());
        }
        if let Some(path) = self.path {
            return path.filter(all, self);
        }
        let several = match self.field.stored {
            Stored::Elsewhere(at) => at.all,
            _ => None,
        };
        let Some(several) = several else {
            return self.test(all, |all| all.compared(self.field).map(|_| ()));
        };
        // One of the values has to fit, and for these two none may.
        let (none, test) = match &self.test {
            Test::IsNot(ids) => (true, &Test::Is(ids.clone())),
            Test::Empty => (true, &Test::Filled),
            test => (false, test),
        };
        all.sql(if none {
            "NOT EXISTS (SELECT "
        } else {
            "EXISTS (SELECT "
        });
        all.sql(several.from).sql(" AND ");
        if let (Test::Contains(text), Type::Email | Type::Domain) = (test, self.is) {
            // The key has no capital letters. Only a few are written in another way than that.
            all.sql("(v.key LIKE ").bind(anywhere(text));
            all.sql(" OR v.written <> v.key AND fold(v.written) LIKE ")
                .bind(anywhere(text));
            all.sql(")");
        } else {
            let one = Fits {
                path: None,
                field: self.field,
                is: self.is,
                test: test.clone(),
                or_empty: false,
            };
            one.test(all, |all| {
                all.sql(several.one);
                Ok(())
            })?;
        }
        all.sql(")");
        Ok(())
    }

    fn contains(
        &self,
        all: &mut Statement,
        text: &str,
        value: impl Fn(&mut Statement) -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        let field = self.field;
        match self.is {
            Type::Email | Type::Domain | Type::Phone => {
                let text = match self.is {
                    Type::Phone => digits(text).unwrap_or_else(|| text.to_owned()),
                    _ => text.to_owned(),
                };
                value(all)?;
                all.sql(" LIKE ").bind(anywhere(&text));
            }
            _ => {
                if field.searched {
                    // The text is in there as well, and the index finds it.
                    all.sql("r.search LIKE ").bind(anywhere(text)).sql(" AND ");
                }
                if field.slot().is_some() {
                    all.contains_text(field, text)?;
                } else {
                    all.sql("fold(");
                    value(all)?;
                    all.sql(") LIKE ").bind(anywhere(text));
                }
            }
        }
        Ok(())
    }

    /// Whether one value fits.
    fn test(
        &self,
        all: &mut Statement,
        value: impl Fn(&mut Statement) -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        let (field, is) = (self.field, self.is);
        let has = Has::of(field, is);
        // Each of these is `value`, a sign and what to compare with.
        match &self.test {
            Test::Contains(text) => self.contains(all, text, value)?,
            Test::Rating(n) => {
                value(all)?;
                all.sql(" = ").bind(*n);
            }
            Test::YesNo(yes) => {
                value(all)?;
                all.sql(" = ").bind(*yes);
            }
            Test::Is(ids) => {
                value(all)?;
                all.one_of(field, ids);
            }
            Test::IsNot(ids) => {
                // Whoever says nothing is not one of them either.
                all.sql("(");
                value(all)?;
                all.one_of(field, ids).sql(") IS NOT TRUE");
            }
            Test::Says(text) => value(all).map(|()| all.equals(text))?,
            Test::MoreThan(number) | Test::LessThan(number) => {
                // What money is worth can be something else than what the record says.
                match field.stored {
                    Stored::Elsewhere(Elsewhere {
                        order: Some(order), ..
                    }) if matches!(is, Type::Money { .. }) => {
                        all.sql(order);
                    }
                    Stored::Own(_) => {
                        all.quantity(field)?;
                    }
                    _ => value(all)?,
                }
                let more = matches!(self.test, Test::MoreThan(_));
                all.sql(if more { " > " } else { " < " });
                all.bind(number.clone()).sql("::text::numeric");
            }
            Test::Before(day) => {
                value(all)?;
                all.sql(" < ").day(has, day);
            }
            Test::After(day) => {
                value(all)?;
                all.sql(" >= ").day(has, day);
            }
            Test::MoreThanAgo(days) => {
                value(all)?;
                all.sql(" < ").day(has, &Day::Ago(*days));
            }
            Test::MoreThanAway(days) => {
                value(all)?;
                all.sql(" >= ").day(has, &Day::Ago(-days - 1));
            }
            Test::InLast(days) => {
                let (first, after) = (Day::Ago(*days), Day::Ago(-1));
                all.days(has, value, &first, &after)?;
            }
            Test::InNext(days) => {
                let (first, after) = (Day::Ago(0), Day::Ago(-days - 1));
                all.days(has, value, &first, &after)?;
            }
            Test::On(day) => all.days(
                has,
                value,
                &Day::Given(day.clone()),
                &Day::After(day.clone()),
            )?,
            Test::During(period) => {
                let (first, after) = period.days();
                all.days(has, value, &first, &after)?;
            }
            Test::Empty | Test::Filled => {
                value(all)?;
                all.sql(if matches!(self.test, Test::Empty) {
                    " IS NULL"
                } else {
                    " IS NOT NULL"
                });
            }
        }
        Ok(())
    }
}
