//! What a record has to say to be in a list: how somebody asks for it, which operators a field has,
//! and the SQL for it.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use super::kept;
use super::search::digits;
use super::statement::{Day, Statement, anywhere};
use crate::platform::{Failure, id};
use crate::records::field::{Description, LONGEST_NAME, Stored, Type, is_day, number, text};

/// A hundred years.
const MOST_DAYS: u64 = 36_500;

const MOST_VALUES: usize = 100;

/// What a record has to say to be in the list.
#[derive(Clone, Debug, Deserialize, ToSchema)]
#[schema(as = FilterCondition)]
#[serde(deny_unknown_fields)]
pub(crate) struct Condition {
    /// `name`, a field of the kind or a part of one. Of several values one has to fit.
    pub(super) field: String,
    /// One of the operators of that field, see `describeFields`.
    pub(super) is: Operator,
    /// What to compare with, if the operator needs it: a text, a number, a day such as `2026-12-27`,
    /// an ID, how many days, or a period such as `this month`. For `is` and `is_not` also a list of
    /// IDs, of which one has to fit, or none.
    #[serde(default)]
    pub(super) value: Value,
    /// Those that say nothing there fit too. Only with an operator that compares.
    #[serde(default)]
    pub(super) or_empty: bool,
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
        if text == "today" {
            return Some(Self { unit: None, by: 0 });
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
    MoreThan,
    LessThan,
    /// Days begin in the time zone of the workspace.
    Before,
    After,
    /// Today and so many days before.
    InLast,
    MoreThanAgo,
    /// `today`, or `this`, `last` or `next` with `week`, `month`, `quarter` or `year`.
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
        After, Before, Contains, During, Empty, Filled, InLast, Is, IsNot, LessThan, MoreThan,
        MoreThanAgo,
    };
    match kept(all, field) {
        Type::Text { .. }
        | Type::Email
        | Type::Phone
        | Type::Profile { .. }
        | Type::Domain
        | Type::Website => &[Contains, Empty, Filled],
        Type::Count | Type::Number => &[MoreThan, LessThan, Empty, Filled],
        Type::Choice { .. } | Type::Person | Type::Link { .. } => &[Is, IsNot, Empty, Filled],
        Type::Date | Type::Moment => &[Before, After, InLast, MoreThanAgo, During, Empty, Filled],
        Type::MainOf(_) => &[],
    }
}

/// A condition whose value was read.
pub(super) struct Fits<'a> {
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
    IsNot(Vec<Uuid>),
    MoreThan(String),
    LessThan(String),
    Before(String),
    After(String),
    InLast(i32),
    MoreThanAgo(i32),
    During(Period),
    Empty,
    Filled,
}

impl Test {
    pub(super) fn read(is: &Type, operator: Operator, value: &Value) -> Option<Self> {
        let number = || Some(number(value).ok()??.to_string());
        let chosen = || match value {
            Value::Array(all) if (1..=MOST_VALUES).contains(&all.len()) => {
                all.iter().map(|one| one.as_str().and_then(id)).collect()
            }
            one => one.as_str().and_then(id).map(|id| vec![id]),
        };
        let day = || value.as_str().filter(|day| is_day(day)).map(str::to_owned);
        let days = || {
            let days = value.as_u64().filter(|days| (1..=MOST_DAYS).contains(days));
            days.and_then(|days| i32::try_from(days).ok())
        };
        let test = match operator {
            Operator::Contains => Self::Contains(text(value, LONGEST_NAME).ok()??.to_owned()),
            Operator::Is => Self::Is(chosen()?),
            Operator::IsNot => Self::IsNot(chosen()?),
            Operator::MoreThan => Self::MoreThan(number()?),
            Operator::LessThan => Self::LessThan(number()?),
            Operator::Before => Self::Before(day()?),
            Operator::After => Self::After(day()?),
            Operator::InLast => Self::InLast(days()?),
            Operator::MoreThanAgo => Self::MoreThanAgo(days()?),
            Operator::During => Self::During(Period::read(value.as_str()?)?),
            Operator::Empty if value.is_null() => Self::Empty,
            Operator::Filled if value.is_null() => Self::Filled,
            Operator::Empty | Operator::Filled => return None,
        };
        test.is_known(is).then_some(test)
    }

    /// An option has to be there. Whether a person or a record is, only the records can say.
    fn is_known(&self, is: &Type) -> bool {
        match (self, is) {
            (Self::Is(ids) | Self::IsNot(ids), Type::Choice { options, .. }) => {
                ids.iter().all(|id| options.iter().any(|one| one.id == *id))
            }
            _ => true,
        }
    }
}

impl Fits<'_> {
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
        let several = match self.field.stored {
            Stored::Elsewhere(at) => at.all,
            _ => None,
        };
        let Some(several) = several else {
            return self.test(all, |all| all.value(self.field).map(|_| ()));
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

    /// Whether one value fits.
    fn test(
        &self,
        all: &mut Statement,
        value: impl Fn(&mut Statement) -> Result<(), Failure>,
    ) -> Result<(), Failure> {
        let Self {
            field, is, test, ..
        } = self;
        // Each of these is `value`, a sign and what to compare with.
        match test {
            Test::Contains(text) => match is {
                Type::Email | Type::Domain | Type::Phone => {
                    let text = match is {
                        Type::Phone => digits(text).unwrap_or_else(|| text.clone()),
                        _ => text.clone(),
                    };
                    value(all)?;
                    all.sql(" LIKE ").bind(anywhere(&text));
                }
                _ => {
                    if field.searched {
                        // The text is in there as well, and the index finds it.
                        all.sql("r.search LIKE ").bind(anywhere(text)).sql(" AND ");
                    }
                    all.sql("fold(");
                    value(all)?;
                    all.sql(") LIKE ").bind(anywhere(text));
                }
            },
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
            Test::MoreThan(number) | Test::LessThan(number) => {
                value(all)?;
                all.sql(if matches!(test, Test::MoreThan(_)) {
                    " > "
                } else {
                    " < "
                });
                let own = matches!(field.stored, Stored::Own);
                all.bind(number.clone()).sql(if own {
                    "::text::jsonb"
                } else {
                    "::text::numeric"
                });
            }
            Test::Before(day) => {
                value(all)?;
                all.sql(" < ").day(is, &Day::Given(day.clone()));
            }
            Test::After(day) => {
                value(all)?;
                all.sql(" >= ").day(is, &Day::After(day.clone()));
            }
            Test::InLast(days) => {
                all.sql("(");
                value(all)?;
                all.sql(" >= ").day(is, &Day::Ago(*days)).sql(" AND ");
                value(all)?;
                // Not a day that is still to come.
                all.sql(" < ").day(is, &Day::Ago(-1)).sql(")");
            }
            Test::MoreThanAgo(days) => {
                value(all)?;
                all.sql(" < ").day(is, &Day::Ago(*days));
            }
            Test::During(Period { unit, by }) => {
                let (first, after) = match unit {
                    Some(unit) => (Day::Begins(*unit, *by), Day::Begins(*unit, by + 1)),
                    None => (Day::Ago(-by), Day::Ago(-by - 1)),
                };
                all.sql("(");
                value(all)?;
                all.sql(" >= ").day(is, &first).sql(" AND ");
                value(all)?;
                all.sql(" < ").day(is, &after).sql(")");
            }
            Test::Empty | Test::Filled => {
                value(all)?;
                all.sql(if matches!(test, Test::Empty) {
                    " IS NULL"
                } else {
                    " IS NOT NULL"
                });
            }
        }
        Ok(())
    }
}
