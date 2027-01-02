//! Fix the set and each record's version in a single snapshot, without
//! reading their fields or sending all of the IDs through the server.
use super::{Query, With};
use crate::platform::Failure;
use sqlx::PgConnection;
use uuid::Uuid;

impl Query<'_> {
    /// Only stable IDs survive the request. The search and comparison
    /// texts are no longer needed once the set is settled.
    pub(in crate::records) fn needs(&self) -> Vec<Uuid> {
        let mut ids = Vec::new();
        let tests = self.conditions.iter().chain(&self.any);
        for one in tests.clone() {
            if matches!(one.is, super::Type::Choice { .. })
                && let super::Test::Is(choices) | super::Test::IsNot(choices) = &one.test
            {
                ids.extend(choices);
            }
        }
        let fields = tests
            .map(|one| one.field)
            .chain(self.cells().map(|one| one.field));
        for field in fields {
            if let super::Stored::Own(own) = field.stored {
                ids.push(own.id);
            }
        }
        ids
    }

    pub(in crate::records) async fn settle(
        &self,
        db: &mut PgConnection,
        workspace: Uuid,
        job: Uuid,
        size: i64,
    ) -> Result<i64, Failure> {
        let mut all = self.found_with(workspace, With::Versions)?;
        all.sql(", numbered AS (SELECT id,version,CASE WHEN count(*) OVER () <= 500 THEN 0 ELSE (row_number() OVER (ORDER BY id)-1)/").bind(size)
          .sql(" END AS part FROM found), saved AS (INSERT INTO job_parts (workspace_id,job_id,part,ids,versions)
             SELECT $1,").bind(job).sql(",part,array_agg(id),array_agg(version) FROM numbered GROUP BY part
             RETURNING cardinality(ids) AS n) SELECT coalesce(sum(n),0) FROM saved");
        let (total,) = all.build_query_as().persistent(false).fetch_one(db).await?;
        Ok(total)
    }
}
