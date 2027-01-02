//! Use the narrow table alone when it has everything a list needs.
//! Reading a full row, including its JSON, then costs only a page.
use super::{By, Description, Query, Statement, Stored, With};
use crate::platform::Failure;
use crate::records::own::{Own, OwnType};

pub(super) enum Source {
    Records,
    Typed,
    Both,
}

impl Query<'_> {
    pub(super) fn source(&self, with: With<'_>, order: &[By<'_>]) -> Source {
        let in_copy = self.seen.as_ref().is_some_and(super::Seen::in_copy);
        let mut records = self.named.is_some()
            || (!in_copy && (self.seen.is_some() || !self.words.is_empty()))
            || matches!(with, With::Versions | With::Worth(_) | With::Board(_));
        let mut typed = false;
        let cuts = self
            .cuts
            .iter()
            .flat_map(|(field, when)| [Some(*field), when.as_ref().map(|one| one.field)]);
        let mut added = Vec::new();
        if let With::Adds(field, _) = with {
            added.push(field);
        }
        if let With::Groups(groups) = with {
            added.extend(groups.local());
        }
        let fields = self.asked().chain(cuts.flatten()).chain(added).chain(
            self.cells()
                .filter(|cell| !in_copy || cell.field.key != "name")
                .map(|cell| cell.field),
        );
        for field in fields {
            if field.slot().is_some() {
                typed = true;
            } else {
                records = true;
            }
        }
        for by in order {
            if by.path.is_some() {
                continue;
            }
            if by.field.slot().is_some() {
                typed = true;
            } else if !matches!(by.field.stored, Stored::Column)
                || !matches!(&*by.field.key, "name" | "trashed_at")
            {
                records = true;
            }
        }
        // The narrow row has the ID that links a deal to its contacts.
        // Leave the full deal, including its JSON, until we know the page.
        let mut paths = self
            .conditions
            .iter()
            .chain(&self.any)
            .filter_map(|one| one.path);
        if !records && paths.any(|path| path.many.is_some()) {
            return Source::Typed;
        }
        match (typed, records) {
            (false, _) => Source::Records,
            (true, false) => Source::Typed,
            (true, true) => Source::Both,
        }
    }
}

impl Source {
    pub(super) const fn alias(&self) -> &'static str {
        match self {
            Self::Both => "typed.",
            _ => "r.",
        }
    }

    pub(super) fn write(&self, all: &mut Statement, table: &'static str) {
        all.sql(if matches!(self, Self::Typed) {
            " FROM typed_"
        } else {
            " FROM "
        })
        .sql(table)
        .sql(" r");
        if matches!(self, Self::Both) {
            all.sql(" JOIN typed_")
                .sql(table)
                .sql(" typed ON typed.workspace_id=r.workspace_id AND typed.id=r.id");
        }
    }
}

impl Statement {
    /// A calculated field brings its own count of missing rates. For an
    /// amount on the record itself it is either one or zero.
    pub(super) fn summand(
        &mut self,
        field: &Description,
        missing: Option<&'static str>,
        at: Option<usize>,
    ) -> Result<(), Failure> {
        self.sql(", ").quantity(field)?.sql(" AS one");
        if let Some(at) = at {
            self.at(at);
        }
        self.sql(", ");
        if let Some(count) = missing {
            self.sql(count);
        } else if matches!(field.is, super::Type::Money { .. }) {
            self.sql("(")
                .value(field)?
                .sql(" IS NOT NULL AND ")
                .quantity(field)?
                .sql(" IS NULL)::int");
        } else {
            self.sql("0");
        }
        self.sql(" AS without_rate");
        if let Some(at) = at {
            self.at(at);
        }
        Ok(())
    }

    /// The number to compare, order or add. A sum rounds each amount first
    /// and omits those without a rate. Presence still tests the amount itself.
    pub(super) fn quantity(&mut self, field: &Description) -> Result<&mut Self, Failure> {
        if let Stored::Own(Own {
            of: OwnType::Money,
            slot,
            ..
        }) = field.stored
        {
            self.sql("round(")
                .value(field)?
                .sql(" * ((SELECT all_rates($1))->>");
            if let Some(slot) = slot {
                self.sql(self.typed).sql("currency").at(slot);
            } else {
                let key = field.key.strip_prefix("own.").ok_or(Failure::Unavailable)?;
                self.sql("(r.own->")
                    .bind(key.to_owned())
                    .sql("->>'currency')");
            }
            return Ok(self.sql(")::numeric, 2)"));
        }
        if let Stored::Elsewhere(at) = field.stored
            && matches!(field.is, super::Type::Money { .. })
            && let Some(order) = at.order
        {
            return Ok(self.sql(order));
        }
        self.value(field)
    }

    /// Beyond the places of one type, convert JSON to the very same SQL type.
    pub(super) fn own(&mut self, field: &Description, own: Own) -> Result<&mut Self, Failure> {
        let key = field.key.strip_prefix("own.").ok_or(Failure::Unavailable)?;
        if own.of == OwnType::YesNo {
            self.sql("coalesce(");
        }
        if let Some(slot) = own.slot {
            let prefix = match own.of {
                OwnType::Text | OwnType::Link => "t",
                OwnType::Person | OwnType::Choice => "c",
                OwnType::Number | OwnType::Rating | OwnType::Money => "n",
                OwnType::Date => "d",
                OwnType::YesNo => "b",
                OwnType::Several => "m",
            };
            self.sql(self.typed).sql(prefix).at(slot);
        } else {
            let (before, after) = match own.of {
                OwnType::Text | OwnType::Link => ("(r.own->>", ") COLLATE neutral"),
                OwnType::Person | OwnType::Choice => ("(r.own->>", ")::uuid"),
                OwnType::Number | OwnType::Rating => ("(r.own->", ")::numeric"),
                OwnType::Date => ("(r.own->>", ")::date"),
                OwnType::Money => ("(r.own->", "->>'total')::numeric"),
                OwnType::YesNo => ("(r.own->>", ")::boolean"),
                OwnType::Several => (
                    "(SELECT array_agg(v::uuid) FROM jsonb_array_elements_text(r.own->",
                    ") v)",
                ),
            };
            self.sql(before).bind(key.to_owned()).sql(after);
        }
        if own.of == OwnType::YesNo {
            self.sql(",false)");
        }
        Ok(self)
    }
}

/// Count the values that deleting each own field would remove. Read each
/// record once, including values that have no place in the typed copy.
pub(in crate::records) async fn filled(
    db: &mut sqlx::PgConnection,
    workspace: uuid::Uuid,
    kind: &dyn super::Kind,
    fields: &[Description],
) -> Result<(i64, std::collections::HashMap<String, i64>), Failure> {
    let mut all = Statement::new(workspace);
    all.sql("SELECT coalesce((SELECT count FROM record_counts WHERE workspace_id=$1 AND kind=")
        .bind(kind.name())
        .sql("),0), ");
    if fields.iter().any(|f| matches!(f.stored, Stored::Own(_))) {
        all.sql(
            "coalesce((SELECT jsonb_object_agg(key,n) FROM (
                SELECT e.key,count(*) AS n FROM ",
        )
        .sql(kind.table().name)
        .sql(
            " r CROSS JOIN LATERAL jsonb_each(r.own) e
                WHERE r.workspace_id=$1 AND r.trashed_at IS NULL
                AND e.value NOT IN ('false','null','[]') GROUP BY e.key) counts),'{}')",
        );
    } else {
        all.sql("'{}'::jsonb");
    }
    let (records, sqlx::types::Json(counts)) =
        all.build_query_as().persistent(false).fetch_one(db).await?;
    Ok((records, counts))
}

#[cfg(test)]
pub(crate) async fn grouped(
    db: &sqlx::PgPool,
    (kinds, of): (crate::records::kind::Kinds, &str),
    workspace: uuid::Uuid,
    group: &str,
    sum: &str,
) -> Vec<(String, String)> {
    use super::{Asked, listed};
    use crate::records::{kind::find, shape::Shape};
    let mut db = db.acquire().await.unwrap();
    let shape = Shape::read(&mut db, kinds, workspace).await.unwrap();
    let kind = find(kinds, of).unwrap();
    let fields = shape.of(kind);
    let mut list = Query::read(&mut db, workspace, (kind, &shape), Asked::default())
        .await
        .unwrap();
    list.cuts.push((listed(fields, group).unwrap(), None));
    let adds = With::Adds(listed(fields, sum).unwrap(), None);
    let mut all = list.found_with(workspace, adds).unwrap();
    all.sql(
        "SELECT part0::text, amount(coalesce(sum(one),0)) FROM found GROUP BY part0 ORDER BY part0",
    );
    all.build_query_as().fetch_all(&mut *db).await.unwrap()
}
