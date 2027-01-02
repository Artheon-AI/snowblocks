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
        let mut records = self.seen.is_some()
            || self.named.is_some()
            || !self.words.is_empty()
            || matches!(with, With::Worth(_) | With::Adds(_) | With::Board(_));
        let mut typed = false;
        let cuts = self
            .cuts
            .iter()
            .flat_map(|(field, when)| [Some(*field), when.as_ref().map(|one| one.field)]);
        let fields = self
            .asked()
            .chain(cuts.flatten())
            .chain(self.cells().map(|cell| cell.field));
        for field in fields {
            if field.slot().is_some() {
                typed = true;
            } else {
                records = true;
            }
        }
        for by in order {
            if by.field.slot().is_some() {
                typed = true;
            } else if !matches!(by.field.stored, Stored::Column)
                || !matches!(&*by.field.key, "name" | "trashed_at")
            {
                records = true;
            }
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
