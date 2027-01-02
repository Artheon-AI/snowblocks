//! The count and the first whole rows of a page.
use serde::Deserialize;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{Cursor, Days, Failure, Listed, Query, Row, Statement, With};

#[derive(Deserialize)]
struct Keyed {
    row: Row,
    keys: Vec<Option<String>>,
}

impl Query<'_> {
    fn first(
        &self,
        workspace: Uuid,
        from: Option<&Cursor>,
        limit: i64,
        days: Option<&Days>,
    ) -> Result<Statement, Failure> {
        let table = self.kind.table();
        let count_only = limit == 0 && from.is_none();
        let mut all = if !count_only
            && from.is_none()
            && let Some(sparse) = self.sparse(workspace, limit + 1)?
        {
            sparse
        } else {
            let mut all = if count_only {
                self.found_with(workspace, With::Parts)?
            } else {
                self.found(workspace)?
            };
            if let Some(days) = days {
                all.sql("SELECT ").bind(days.total());
            } else if self.takes_all() && !self.trash {
                all.sql("SELECT ");
                self.total(&mut all);
            } else {
                all.sql("SELECT (SELECT count(*) FROM found)");
            }
            all
        };
        if count_only {
            all.sql(", ARRAY[]::json[]");
            return Ok(all);
        }
        all.sql(", ARRAY(SELECT json_build_object('keys', ");
        self.keys(&mut all, "p");
        all.sql(", 'row', row) FROM (");
        self.after(&mut all, from, limit + 1)?;
        all.sql(") p JOIN ")
            .sql(table.name)
            .sql(" z ON z.workspace_id = $1 AND z.id = p.id");
        all.sql(" CROSS JOIN LATERAL ")
            .sql(table.row)
            .sql("(z) row");
        self.in_order(&mut all, "p");
        all.sql(")");
        Ok(all)
    }

    /// The rows after `from`, and how many the whole list has.
    pub(in crate::records) async fn rows(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        from: Option<&Cursor>,
        limit: i64,
        days: Option<&Days>,
    ) -> Result<(Listed<Row>, i64), Failure> {
        let mut all = self.first(workspace, from, limit, days)?;
        let (count, rows): (i64, Vec<Json<Keyed>>) =
            all.build_query_as().persistent(false).fetch_one(db).await?;
        let rows = rows.into_iter().map(|Json(row)| row).collect();
        let listed = self.page(rows, limit, |last: &Keyed| {
            (last.row.id(), last.keys.clone())
        });
        let rows = listed.rows.into_iter().map(|one| one.row).collect();
        Ok((
            Listed {
                rows,
                next: listed.next,
            },
            count,
        ))
    }
}
