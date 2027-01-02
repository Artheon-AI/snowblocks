//! One step from a list. A subquery gives the other kind its usual alias, so
//! calculated fields, repeated values and typed columns keep the same rules.
use super::typed::Source;
use super::{By, Description, Fits, Kind, Shape, Statement, Stored, Test, Type, listed};
use crate::platform::Failure;
use crate::records::Path;

pub(super) struct Fields<'a> {
    pub(super) kind: &'static dyn Kind,
    pub(super) all: &'a [Description],
    pub(super) shape: Option<&'a Shape>,
}

impl<'a> Fields<'a> {
    pub(super) fn find(
        &self,
        key: &str,
    ) -> Result<(Option<&'static Path>, &'a [Description], &'a Description), Failure> {
        // Parts of links already have a dot.
        if let Some(field) = listed(self.all, key) {
            return Ok((None, self.all, field));
        }
        let (prefix, key) = key.split_once('.').ok_or(Failure::InvalidRequest)?;
        let path = self
            .kind
            .paths()
            .iter()
            .find(|p| p.name == prefix)
            .ok_or(Failure::InvalidRequest)?;
        let all = self.shape.ok_or(Failure::InvalidRequest)?.of(path.kind);
        Ok((
            Some(path),
            all,
            listed(all, key).ok_or(Failure::InvalidRequest)?,
        ))
    }
}

impl Path {
    pub(super) fn from(&self, all: &mut Statement, field: &Description, ordering: bool) {
        let source = if field.slot().is_some() {
            Source::Typed
        } else {
            Source::Records
        };
        source.write(all, self.kind.table().name);
        if let Stored::Elsewhere(at) = field.stored
            && (ordering || at.all.is_none())
        {
            for join in at.joins {
                all.sql(" ").sql(join);
            }
        }
    }

    pub(super) fn filter(&self, all: &mut Statement, one: &Fits<'_>) -> Result<(), Failure> {
        // Negate the whole membership test. A missing link, including a link to
        // the trash, then counts as having no value.
        let (none, test) = match &one.test {
            Test::IsNot(ids) => (true, Test::Is(ids.clone())),
            Test::Empty => (true, Test::Filled),
            other => (false, other.clone()),
        };
        if none {
            all.sql("(");
        }
        all.sql(self.local).sql(" IN ");
        if let Some(many) = &self.many {
            all.sql("(SELECT ")
                .sql(many.here)
                .sql(" FROM ")
                .sql(many.table)
                .sql(" l WHERE l.workspace_id = $1 AND ")
                .sql(many.there)
                .sql(" IN ");
        }
        all.sql("(SELECT r.id");
        self.from(all, one.field, false);
        all.sql(" WHERE r.workspace_id=$1 AND r.trashed_at IS NULL AND ");
        let typed = std::mem::replace(&mut all.typed, "r.");
        Fits {
            path: None,
            test,
            ..*one
        }
        .write(all)?;
        all.typed = typed;
        all.sql(")");
        if self.many.is_some() {
            all.sql(")");
        }
        if none {
            all.sql(") IS NOT TRUE");
        }
        Ok(())
    }

    pub(super) fn join(&self, all: &mut Statement, by: &By<'_>, at: usize) -> Result<(), Failure> {
        let typed = std::mem::replace(&mut all.typed, "r.");
        all.sql(" LEFT JOIN (SELECT ");
        // Pick the first visible contact and read the sort key together.
        // Looking up the chosen contacts again would scan them twice.
        if let Some(many) = &self.many {
            all.sql("DISTINCT ON (")
                .sql(many.here)
                .sql(") ")
                .sql(many.here)
                .sql(" AS id, ");
        } else {
            all.sql("r.id, ");
        }
        by.key(all, at)?;
        all.sql(" AS key");
        self.from(all, by.field, true);
        if matches!(by.is, Type::Person { .. }) {
            all.sql(" LEFT JOIN accounts p")
                .at(at)
                .sql(" ON p")
                .at(at)
                .sql(".id = ")
                .value(by.field)?;
        }
        if let Some(many) = &self.many {
            all.sql(" JOIN ")
                .sql(many.table)
                .sql(" l ON l.workspace_id=r.workspace_id AND ")
                .sql(many.there)
                .sql("=r.id");
        }
        all.sql(" WHERE r.workspace_id=$1 AND r.trashed_at IS NULL");
        if let Some(many) = &self.many {
            all.sql(" ORDER BY ")
                .sql(many.here)
                .sql(",l.place,")
                .sql(many.there);
        }
        all.sql(") related")
            .at(at)
            .sql(" ON related")
            .at(at)
            .sql(".id = ")
            .sql(self.local);
        all.typed = typed;
        Ok(())
    }
}
