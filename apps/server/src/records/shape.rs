//! What the records of one workspace can say: the fields that are ours, and those that a team added.
use std::collections::{BTreeMap, HashMap};

use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use sqlx::types::Json;
use utoipa::ToSchema;
use uuid::Uuid;

use super::answer::Reading;
use super::field::{Choice, Description, LONGEST_TEXT, Part, Start, Stored, Type};
use super::kind::{Kind, Kinds, find};
use super::own::{MOST_OPTIONS, Own, OwnType};
use super::query::{Operator, operators};
use crate::platform::{Database, Failure, WorkspaceContext};

/// The fields of every kind, with the options that this workspace has for them.
pub(crate) struct Shape {
    trashed: HashMap<Uuid, String>,
    fields: HashMap<&'static str, Vec<Description>>,
    /// Which day it is in the workspace.
    pub(super) today: String,
}

impl Shape {
    pub(super) async fn read(
        db: &mut PgConnection,
        kinds: Kinds,
        workspace: Uuid,
    ) -> Result<Self, Failure> {
        Self::read_from(db, kinds, workspace, false).await
    }

    async fn read_from(
        db: &mut PgConnection,
        kinds: Kinds,
        workspace: Uuid,
        trash: bool,
    ) -> Result<Self, Failure> {
        let options = choices(db, workspace).await?;
        let own = sqlx::query!(
            r#"SELECT kind, key, id, name, type AS "of!: OwnType", ask, slot, moment(removed_at) AS "since?" FROM record_fields
            WHERE workspace_id = $1 AND (removed_at IS NOT NULL)=$2
              AND NOT erasing AND (NOT $2 OR removed_at > now() - interval '30 days')
            ORDER BY kind, removed_at DESC, place, key"#,
            workspace,trash,
        )
        .fetch_all(&mut *db)
        .await?;
        // Its own comes first, because it counts if nobody says one.
        let money = sqlx::query_scalar!(
            r#"SELECT currency AS "currency!" FROM (SELECT currency, 0 AS place FROM workspaces
                WHERE id = $1
            UNION ALL SELECT currency, 1 FROM workspace_currencies WHERE workspace_id = $1) every
            ORDER BY place, currency"#,
            workspace,
        )
        .fetch_all(&mut *db)
        .await?;
        let today = sqlx::query_scalar!(
            r#"SELECT day((now() AT TIME ZONE time_zone)::date) AS "today!"
            FROM workspaces WHERE id = $1"#,
            workspace,
        )
        .fetch_one(db)
        .await?;
        let mut all: HashMap<_, _> = kinds
            .iter()
            .map(|kind| (kind.name(), kind.fields().to_vec()))
            .collect();
        let mut trashed = HashMap::new();
        for row in own {
            if let Some(since) = row.since {
                trashed.insert(row.id, since);
            }
            let is = match row.of {
                OwnType::Text | OwnType::Link => Type::line(LONGEST_TEXT),
                OwnType::Number | OwnType::Rating => Type::Number,
                OwnType::Money => Type::Money {
                    currencies: Vec::new(),
                },
                // Nobody knows what a team notes there.
                OwnType::Date => Type::Date { ahead: true },
                OwnType::Person => Type::Person { edits: false },
                OwnType::Choice | OwnType::Several => Type::Choice {
                    list: format!("{}.{}", row.kind, row.key).into(),
                    options: Vec::new(),
                },
                OwnType::YesNo => Type::YesNo,
            };
            if let Some(fields) = all.get_mut(&*row.kind) {
                fields.push(Description {
                    key: row.key.into(),
                    name: row.name.into(),
                    is,
                    most: (row.of == OwnType::Several).then_some(MOST_OPTIONS),
                    needed: false,
                    starts: Start::Empty,
                    made: None,
                    searched: false,
                    document: false,
                    stored: Stored::Own(Own {
                        id: row.id,
                        of: row.of,
                        ask: row.ask,
                        slot: row.slot.and_then(|slot| usize::try_from(slot).ok()),
                    }),
                    says: None,
                });
            }
        }
        for field in all.values_mut().flatten() {
            if let Type::Money { currencies } = &mut field.is {
                // An own amount can start only in the currency of the workspace.
                let most = if matches!(field.stored, Stored::Own(_)) {
                    1
                } else {
                    money.len()
                };
                *currencies = money.iter().take(most).cloned().collect();
            }
            fill(&mut field.is, &options);
        }
        Ok(Self {
            fields: all,
            today,
            trashed,
        })
    }

    /// The fields of this kind, in the order in which people read them.
    pub(super) fn of(&self, kind: &dyn Kind) -> &[Description] {
        self.fields.get(kind.name()).map_or(&[], Vec::as_slice)
    }
}

async fn choices(
    db: &mut PgConnection,
    workspace: Uuid,
) -> Result<HashMap<String, Vec<Choice>>, Failure> {
    let rows = sqlx::query!(
        r#"SELECT id, list, name, colour, means, CASE WHEN successor IS NOT NULL THEN offered_option(workspace_id,successor) END AS "successor?", removed_at IS NOT NULL AS "removed!", id IN (SELECT unnest(option_ids) FROM jobs WHERE workspace_id=$1
                AND ended_at IS NULL AND removing) AS "removing!",
                option_numbers(o) AS "numbers!: Json<BTreeMap<String, i64>>"
            FROM record_options o WHERE workspace_id = $1 ORDER BY list, place, id"#,
        workspace,
    )
    .fetch_all(db)
    .await?;
    let mut options: HashMap<String, Vec<Choice>> = HashMap::new();
    for row in rows {
        options.entry(row.list).or_default().push(Choice {
            id: row.id,
            name: row.name,
            colour: row.colour,
            means: row.means,
            removed: row.removed,
            removing: row.removing,
            successor: row.successor,
            numbers: row.numbers.0,
        });
    }
    Ok(options)
}

/// Give a choice its options, also one that a link says.
fn fill(is: &mut Type, options: &HashMap<String, Vec<Choice>>) {
    match is {
        Type::Choice { list, options: all } => {
            *all = options.get(&**list).cloned().unwrap_or_default();
        }
        Type::Link(link) => {
            for part in link.parts.to_mut() {
                fill(&mut part.is.is, options);
            }
        }
        _ => {}
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct DescribeFields {
    pub(super) workspace: WorkspaceContext,
    /// Such as `contact`.
    kind: String,
    /// Only own fields in the trash.
    #[serde(default)]
    trash: bool,
    /// Count records outside the trash, and how many have a value in each own field.
    #[serde(default)]
    counts: bool,
}

/// Where a path leads.
#[derive(Serialize, ToSchema)]
#[schema(as = FieldPath)]
pub(crate) struct PathTo {
    kind: &'static str,
    /// It leads to several records, so it can be in a filter, and not in an order or a group.
    several: bool,
}

#[derive(Serialize, ToSchema)]
#[schema(as = FieldDescriptions)]
pub(crate) struct Described {
    /// Records of this kind outside the trash, when counts were requested.
    #[serde(skip_serializing_if = "Option::is_none")]
    records: Option<i64>,
    /// What can stand before a field of another kind, such as `company.`.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    #[schema(required = false)]
    paths: BTreeMap<&'static str, PathTo>,
    /// Today in the workspace, for reading days such as Friday.
    today: String,
    /// In the order in which people read them.
    fields: Vec<DescribedField>,
}

/// One thing that a record can say.
#[derive(Serialize, ToSchema)]
#[schema(as = FieldDescription)]
struct DescribedField {
    #[serde(skip_serializing_if = "Option::is_none")]
    id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    trashed_at: Option<String>,
    /// The type as field add takes it. Several choices also have a most.
    #[serde(skip_serializing_if = "Option::is_none")]
    own_type: Option<OwnType>,
    /// Records outside the trash that have a value in this own field.
    #[serde(skip_serializing_if = "Option::is_none")]
    filled: Option<i64>,
    /// Ask for it on the form for a new record.
    #[serde(skip_serializing_if = "Option::is_none")]
    ask: Option<bool>,
    /// What a record calls it, such as `first_name`. It never changes.
    field: String,
    /// What people call it.
    name: String,
    #[serde(flatten)]
    is: DescribedType,
    /// How many values it can have, which are then a list. None for one value.
    most: Option<usize>,
    /// It cannot be empty.
    needed: bool,
    /// Snowblocks says it, and nobody changes it.
    made: bool,
    /// How a list filters by it. It sorts by every field.
    operators: &'static [Operator],
    /// What a link says about both ends. A list sorts and filters by it like by a field.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    parts: Vec<FieldPart>,
}

#[derive(Serialize, ToSchema)]
struct FieldPart {
    /// What a list calls it: the field and what the link calls it, with a dot between.
    field: String,
    /// What the link calls it.
    called: String,
    /// What people call it.
    name: String,
    /// What to offer while it is empty.
    add: &'static str,
    /// How it reads with the record that the link leads to. `{part}` and `{record}` stand for them.
    reads: &'static str,
    #[serde(flatten)]
    is: DescribedType,
    operators: &'static [Operator],
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "type", rename_all = "snake_case")]
#[schema(as = FieldType)]
enum DescribedType {
    YesNo,
    Text {
        longest: usize,
        /// Whether it can have several lines.
        lines: bool,
    },
    Number {
        /// Whether it is a whole number from 0.
        whole: bool,
    },
    /// `once`, `monthly` with `months`, or both, and `currency`. An amount is an exact text of up to
    /// six decimals, such as `833.333333`. An answer also has the `total`, rounded to cents.
    Money {
        /// The first one is that of the workspace.
        currencies: Vec<String>,
    },
    /// Such as `2026-12-27`.
    Date,
    /// Such as `2026-12-27T09:30:00.000Z`.
    Moment,
    /// `since`, such as `2026-12-27T09:30:00.000Z`, and how many `days` that is ago in the time zone
    /// of the workspace. A list compares and sorts by the days.
    Days,
    /// The ID of an option.
    Choice {
        options: Vec<Choice>,
    },
    /// The ID of the account of a member.
    Person {
        /// Whether it can only be given to somebody who can edit, so to no Viewer. Whoever became
        /// one keeps what they have.
        edits: bool,
    },
    Email,
    Phone,
    /// The address of a profile at `LinkedIn`.
    Profile,
    Domain,
    Website,
    /// `id` of a record of this kind, and each of `parts` as it is `called`.
    Link {
        kind: &'static str,
        /// For a link to several kinds each value gives both its kind and its ID.
        #[serde(skip_serializing_if = "Vec::is_empty")]
        kinds: Vec<&'static str>,
        /// The list is in the order in which they were added, and each has its `place` there, which
        /// can be left out. False if it is not there.
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        ordered: bool,
        /// The word for a record that nobody has yet, such as `new_company`. A save then takes its
        /// name as `new` in the place of `id`, and adds it. Without the word it has to be there.
        #[serde(skip_serializing_if = "Option::is_none")]
        adds: Option<&'static str>,
    },
    /// One of the values of the field `of`. Of a link it is the ID.
    Main {
        of: &'static str,
    },
}

impl From<&Type> for DescribedType {
    fn from(is: &Type) -> Self {
        match is {
            Type::Text { longest, lines } => Self::Text {
                longest: *longest,
                lines: *lines,
            },
            Type::YesNo => Self::YesNo,
            Type::Count => Self::Number { whole: true },
            Type::Number => Self::Number { whole: false },
            Type::Money { currencies } => Self::Money {
                currencies: currencies.clone(),
            },
            Type::Date { .. } => Self::Date,
            Type::Moment => Self::Moment,
            Type::Days => Self::Days,
            Type::Choice { options, .. } => Self::Choice {
                options: options.clone(),
            },
            Type::Person { edits } => Self::Person { edits: *edits },
            Type::Email => Self::Email,
            Type::Phone => Self::Phone,
            Type::Profile { .. } => Self::Profile,
            Type::Domain => Self::Domain,
            Type::Website => Self::Website,
            Type::Link(link) => Self::Link {
                kind: link.only().unwrap_or("record"),
                kinds: if link.only().is_some() {
                    Vec::new()
                } else {
                    link.kinds().collect()
                },
                ordered: link.ordered,
                adds: link.adds,
            },
            Type::MainOf(of) => Self::Main { of },
        }
    }
}

impl DescribedField {
    fn new(
        all: &[Description],
        one: &Description,
        shape: &Shape,
        counts: Option<&HashMap<String, i64>>,
    ) -> Self {
        let part = |part: &Part| FieldPart {
            field: part.is.key.to_string(),
            called: part.key().to_owned(),
            name: part.is.name.to_string(),
            add: part.add,
            reads: part.reads,
            is: (&part.is.is).into(),
            operators: operators(all, &part.is),
        };
        let own = match one.stored {
            Stored::Own(own) => Some(own),
            _ => None,
        };
        Self {
            trashed_at: own.and_then(|one| shape.trashed.get(&one.id).cloned()),
            id: own.map(|one| one.id.to_string()),
            own_type: own.map(|one| one.of),
            filled: counts.and_then(|counts| {
                let key = one.key.strip_prefix("own.")?;
                Some(counts.get(key).copied().unwrap_or_default())
            }),
            ask: own.map(|one| one.ask),
            field: one.key.to_string(),
            name: one.name.to_string(),
            is: (&one.is).into(),
            most: one.most,
            needed: one.needed,
            made: one.made.is_some(),
            operators: operators(all, one),
            parts: one.parts().iter().map(part).collect(),
        }
    }
}

pub(super) async fn describe(
    db: &Database,
    kinds: Kinds,
    input: &DescribeFields,
    token: &str,
) -> Result<Described, Failure> {
    let mut reading = Reading::open(db, &input.workspace, token).await?;
    let kind = find(kinds, &input.kind).ok_or(Failure::InvalidRequest)?;
    let shape = Shape::read_from(reading.write.db(), kinds, reading.workspace, input.trash).await?;
    let all = shape.of(kind);
    let counts = if input.counts {
        Some(super::query::filled(reading.write.db(), reading.workspace, kind, all).await?)
    } else {
        None
    };
    let fields = all
        .iter()
        .filter(|one| !input.trash || matches!(one.stored, Stored::Own(_)))
        .map(|one| {
            DescribedField::new(all, one, &shape, counts.as_ref().map(|(_, filled)| filled))
        });
    Ok(Described {
        records: counts.as_ref().map(|(records, _)| *records),
        paths: kind
            .paths()
            .iter()
            .map(|path| {
                let (kind, several) = (path.kind.name(), path.many.is_some());
                (path.name, PathTo { kind, several })
            })
            .collect(),
        fields: fields.collect(),
        today: shape.today,
    })
}
