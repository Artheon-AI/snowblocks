//! One set of visible pointers supplies the page, the count and the choices of kind.
use serde::Deserialize;
use sqlx::{FromRow, PgConnection, types::Json};
use uuid::Uuid;

use super::statement::Statement;
use crate::platform::Failure;
use crate::records::Kinds;

#[derive(Deserialize)]
pub(in crate::records) struct Key {
    pub(in crate::records) kind: String,
    pub(in crate::records) id: Uuid,
    pub(in crate::records) at: String,
    pub(in crate::records) exact: String,
}

#[derive(FromRow)]
pub(in crate::records) struct Pointers {
    pub(in crate::records) available: Vec<String>,
    pub(in crate::records) count: i64,
    pub(in crate::records) keys: Json<Vec<Key>>,
}

pub(in crate::records) struct Selection<'a> {
    pub(in crate::records) records: &'a [Uuid],
    pub(in crate::records) before: Option<&'a str>,
    pub(in crate::records) after: Option<&'a (String, Uuid)>,
    pub(in crate::records) show: Option<&'a str>,
    pub(in crate::records) limit: i64,
}

impl Selection<'_> {
    pub(in crate::records) async fn pointers(
        &self,
        db: &mut PgConnection,
        kinds: Kinds,
        workspace: Uuid,
        account: Option<Uuid>,
    ) -> Result<Pointers, Failure> {
        let mut query = Statement::new(workspace);
        // One lookup per target keeps the plan on the target index after a large import,
        // even before PostgreSQL has fresh statistics for the new entries.
        query
            .sql(", reader AS (SELECT ")
            .bind(account)
            .sql(
                "::uuid), visible AS (
            SELECT DISTINCT p.kind, p.entry_id, p.happened_at
            FROM unnest(",
            )
            .bind(self.records.to_vec())
            .sql(
                "::uuid[]) one(id) CROSS JOIN LATERAL (
                SELECT * FROM timeline WHERE workspace_id=$1 AND target=one.id OFFSET 0
            ) p WHERE (false",
            );
        for kind in kinds {
            if let Some(rule) = kind.on_timeline() {
                query
                    .sql(" OR (p.kind = ")
                    .bind(kind.name())
                    .sql(" AND (")
                    .sql(rule.visible)
                    .sql("))");
            }
        }
        query.sql(")), choices AS (SELECT *, true");
        if let Some(show) = self.show {
            query.sql(" AND kind = ").bind(show.to_owned());
        }
        if let Some(before) = self.before {
            query
                .sql(" AND (happened_at < (SELECT ")
                .bind(before.to_owned())
                .sql("::text::timestamptz)");
            if let Some((kind, id)) = self.after {
                query
                    .sql(" OR (happened_at = (SELECT ")
                    .bind(before.to_owned())
                    .sql("::text::timestamptz) AND (kind,entry_id) > (")
                    .bind(kind.clone())
                    .sql(",")
                    .bind(*id)
                    .sql("))");
            }
            query.sql(")");
        }
        query
            .sql(
                " AS wanted FROM visible), counts AS (
                SELECT kind, count(*) FILTER (WHERE wanted) AS n FROM choices GROUP BY kind
            ), page AS (
                SELECT * FROM choices WHERE wanted ORDER BY happened_at DESC, kind, entry_id LIMIT ",
            )
            .bind(self.limit)
            .sql(
                r#")
            SELECT ARRAY(SELECT kind FROM counts ORDER BY kind) AS available,
                (SELECT coalesce(sum(n), 0)::bigint FROM counts) AS count,
                coalesce(jsonb_agg(jsonb_build_object('kind',kind,'id',entry_id,
                    'at',moment(happened_at),'exact',to_char(happened_at AT TIME ZONE 'UTC',
                        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
                    ORDER BY happened_at DESC,kind,entry_id),'[]') AS keys
            FROM page"#,
            );
        Ok(query.build_query_as().fetch_one(db).await?)
    }
}
