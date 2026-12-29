//! What the records of one workspace can say: the fields that are ours, and those that a team added.
use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use sqlx::PgConnection;
use utoipa::ToSchema;
use uuid::Uuid;

use super::field::{Choice, Description, LONGEST_TEXT, Start, Stored, Type};
use super::kind::{Kind, Kinds, find};
use super::query::{Operator, operators};
use super::reading::Reading;
use crate::platform::{Database, Failure, WorkspaceContext};

/// The fields of every kind, with the options that this workspace has for them.
pub(crate) struct Shape(HashMap<&'static str, Vec<Description>>);

impl Shape {
    pub(super) async fn read(
        db: &mut PgConnection,
        kinds: Kinds,
        workspace: Uuid,
    ) -> Result<Self, Failure> {
        let rows = sqlx::query!(
            "SELECT id, list, name, colour, means FROM record_options
            WHERE workspace_id = $1 ORDER BY list, place, id",
            workspace,
        )
        .fetch_all(&mut *db)
        .await?;
        let mut options: HashMap<String, Vec<Choice>> = HashMap::new();
        for row in rows {
            options.entry(row.list).or_default().push(Choice {
                id: row.id,
                name: row.name,
                colour: row.colour,
                means: row.means,
            });
        }
        let own = sqlx::query!(
            "SELECT kind, key, name, type FROM record_fields
            WHERE workspace_id = $1 ORDER BY kind, place, key",
            workspace,
        )
        .fetch_all(db)
        .await?;
        let mut all: HashMap<_, _> = kinds
            .iter()
            .map(|kind| (kind.name(), kind.fields().to_vec()))
            .collect();
        for row in own {
            let is = match &*row.r#type {
                "text" => Type::line(LONGEST_TEXT),
                "number" => Type::Number,
                "date" => Type::Date,
                "person" => Type::Person,
                "choice" => Type::Choice {
                    list: format!("{}.{}", row.kind, row.key).into(),
                    options: Vec::new(),
                },
                _ => return Err(Failure::Unavailable),
            };
            if let Some(fields) = all.get_mut(&*row.kind) {
                fields.push(Description {
                    key: row.key.into(),
                    name: row.name.into(),
                    is,
                    most: None,
                    needed: false,
                    starts: Start::Empty,
                    made: false,
                    searched: false,
                    stored: Stored::Own,
                    says: None,
                    parts: &[],
                });
            }
        }
        for field in all.values_mut().flatten() {
            if let Type::Choice { list, options: all } = &mut field.is {
                *all = options.get(&**list).cloned().unwrap_or_default();
            }
        }
        Ok(Self(all))
    }

    /// The fields of this kind, in the order in which people read them.
    pub(super) fn of(&self, kind: &dyn Kind) -> &[Description] {
        self.0.get(kind.name()).map_or(&[], Vec::as_slice)
    }
}

#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct DescribeFields {
    pub(super) workspace: WorkspaceContext,
    /// Such as `contact`.
    kind: String,
}

#[derive(Serialize, ToSchema)]
#[schema(as = FieldDescriptions)]
pub(crate) struct Described {
    /// In the order in which people read them.
    fields: Vec<DescribedField>,
}

/// One thing that a record can say.
#[derive(Serialize, ToSchema)]
#[schema(as = FieldDescription)]
struct DescribedField {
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
    /// What each value says beside itself. A list sorts and filters by it like by a field.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    parts: Vec<FieldPart>,
}

#[derive(Serialize, ToSchema)]
struct FieldPart {
    /// Such as `companies.job_title`.
    field: String,
    name: String,
    operators: &'static [Operator],
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "type", rename_all = "snake_case")]
#[schema(as = FieldType)]
enum DescribedType {
    Text {
        longest: usize,
        /// Whether it can have several lines.
        lines: bool,
    },
    Number {
        /// Whether it is a whole number from 0.
        whole: bool,
    },
    /// Such as `2026-12-27`.
    Date,
    /// Such as `2026-12-27T09:30:00.000Z`.
    Moment,
    /// The ID of an option.
    Choice {
        options: Vec<Choice>,
    },
    /// The ID of the account of a member.
    Person,
    Email,
    Phone,
    /// The address of a profile at `LinkedIn`.
    Profile,
    Domain,
    Website,
    /// `id` of a record of this kind, and `job_title`.
    Link {
        kind: &'static str,
    },
    /// One of the values of the field `of`. Of a link it is the ID.
    Main {
        of: &'static str,
    },
}

impl DescribedField {
    fn new(all: &[Description], one: &Description) -> Self {
        let parts = one.parts.iter().map(|part| FieldPart {
            field: part.key.to_string(),
            name: part.name.to_string(),
            operators: operators(all, part),
        });
        Self {
            field: one.key.to_string(),
            name: one.name.to_string(),
            is: match &one.is {
                Type::Text { longest, lines } => DescribedType::Text {
                    longest: *longest,
                    lines: *lines,
                },
                Type::Count => DescribedType::Number { whole: true },
                Type::Number => DescribedType::Number { whole: false },
                Type::Date => DescribedType::Date,
                Type::Moment => DescribedType::Moment,
                Type::Choice { options, .. } => DescribedType::Choice {
                    options: options.clone(),
                },
                Type::Person => DescribedType::Person,
                Type::Email => DescribedType::Email,
                Type::Phone => DescribedType::Phone,
                Type::Profile { .. } => DescribedType::Profile,
                Type::Domain => DescribedType::Domain,
                Type::Website => DescribedType::Website,
                Type::Link { kind } => DescribedType::Link { kind },
                Type::MainOf(of) => DescribedType::Main { of },
            },
            most: one.most,
            needed: one.needed,
            made: one.made,
            operators: operators(all, one),
            parts: parts.collect(),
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
    let shape = Shape::read(reading.write.db(), kinds, reading.workspace).await?;
    let all = shape.of(kind);
    let fields = all.iter().map(|one| DescribedField::new(all, one));
    Ok(Described {
        fields: fields.collect(),
    })
}
