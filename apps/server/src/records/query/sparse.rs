//! A link ordered by day is often empty on most records. Gather only the
//! ones with a day key. Empty links stand last, so the first page needs at
//! most a page of them, in ID order, even when the order is descending.
use uuid::Uuid;

use super::{Query, Statement, Test, Type};
use crate::platform::Failure;

impl Query<'_> {
    pub(super) fn total(&self, all: &mut Statement) {
        all.sql(
            "coalesce((SELECT c.count FROM record_counts c WHERE c.workspace_id = $1 AND c.kind = ",
        );
        all.bind(self.kind.name()).sql("), 0)");
    }

    pub(super) fn sparse(&self, workspace: Uuid, limit: i64) -> Result<Option<Statement>, Failure> {
        let [by] = &self.order[..] else {
            return Ok(None);
        };
        if by.path.is_some()
            || !matches!(by.is, Type::Link(link) if link.by_day)
            || self.trash
            || !self.any.is_empty()
            || !self.words.is_empty()
            || self.among.is_some()
            || !self.cuts.is_empty()
        {
            return Ok(None);
        }
        let filter = match &self.conditions[..] {
            [] => None,
            [one] if one.path.is_none() && one.field.key == by.field.key && !one.or_empty => {
                Some(&one.test)
            }
            _ => return Ok(None),
        };
        // A filled filter already takes the short way. For an empty filter
        // count the complement, so neither the sort nor the count stores it.
        if !matches!(filter, None | Some(Test::Empty)) {
            return Ok(None);
        }
        let mut all = Statement::new(workspace);
        all.sql(", present AS MATERIALIZED (");
        all.sql("SELECT r.id, ");
        by.key(&mut all, 0)?;
        all.sql(" AS k0 FROM ")
            .sql(self.kind.table().name)
            .sql(" r");
        self.join(&mut all, &self.order, &[])?;
        all.sql(" WHERE r.workspace_id = $1 AND r.trashed_at IS NULL AND ")
            .value(by.field)?
            .sql(" IS NOT NULL), found AS (");
        if filter.is_none() {
            all.sql("(SELECT * FROM present s");
            self.in_order(&mut all, "s");
            all.sql(" LIMIT ").bind(limit).sql(") UNION ALL ");
        }
        all.sql("(SELECT r.id, NULL::date AS k0 FROM ")
            .sql(self.kind.table().name)
            .sql(
                " r WHERE r.workspace_id = $1 AND r.trashed_at IS NULL AND NOT EXISTS
                (SELECT FROM present s WHERE s.id = r.id) ORDER BY r.id LIMIT ",
            )
            .bind(limit)
            .sql(")) SELECT ");
        self.total(&mut all);
        if filter.is_some() {
            all.sql(" - (SELECT count(*) FROM present)");
        }
        Ok(Some(all))
    }
}
