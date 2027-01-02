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

/// Only removals include the trash. Their IDs are already known, and
/// each part belongs to one kind, in the normal order of record locks.
pub(in crate::records) async fn settle_options(
    db: &mut PgConnection,
    workspace: Uuid,
    job: Uuid,
    kind: &dyn super::Kind,
    ids: Vec<Uuid>,
    offset: i64,
    size: i64,
) -> Result<i64, Failure> {
    let mut all = super::Statement::new(workspace);
    all.sql(", numbered AS (SELECT id,version, (row_number() OVER (ORDER BY id)-1)/")
        .bind(size)
        .sql(" AS part FROM ")
        .sql(kind.table().name)
        .sql(" WHERE workspace_id=$1 AND id=ANY(")
        .bind(ids)
        .sql(
            ")), saved AS (INSERT INTO job_parts (workspace_id,job_id,kind,part,ids,versions)
             SELECT $1,",
        )
        .bind(job)
        .sql(",")
        .bind(kind.name())
        .sql(",part+")
        .bind(offset)
        .sql(
            ",array_agg(id),array_agg(version) FROM numbered GROUP BY part
              RETURNING cardinality(ids) AS n) SELECT coalesce(sum(n),0) FROM saved",
        );
    let (total,) = all.build_query_as().persistent(false).fetch_one(db).await?;
    Ok(total)
}

/// Count a used option without loading thousands of whole records.
pub(in crate::records) async fn option_count(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &dyn super::Kind,
    ids: Vec<Uuid>,
) -> Result<(i64, i64), Failure> {
    let mut all = super::Statement::new(workspace);
    all.sql("SELECT count(*),count(trashed_at) FROM ")
        .sql(kind.table().name)
        .sql(" WHERE workspace_id=$1 AND id=ANY(")
        .bind(ids)
        .sql(")");
    Ok(all.build_query_as().persistent(false).fetch_one(db).await?)
}

/// Use one snapshot for the count, the versions and the companions.
/// Nobody can be counted in one kind at a different time from another.
pub(in crate::records) async fn assigned_to(
    db: &mut PgConnection,
    workspace: Uuid,
    kinds: crate::records::Kinds,
    from: Uuid,
) -> Result<Vec<(String, Uuid, i64, Option<Uuid>)>, Failure> {
    let mut query = super::Statement::new(workspace);
    let mut first = true;
    for kind in kinds {
        let Some(assignment) = kind.assignment() else {
            continue;
        };
        if !first {
            query.sql(" UNION ALL ");
        }
        first = false;
        query
            .sql("SELECT ")
            .bind(kind.name())
            .sql("::text AS kind,r.id,r.version,")
            .sql(kind.travels_with())
            .sql(" AS companion FROM ")
            .sql(kind.table().name)
            .sql(" r WHERE r.workspace_id=$1 AND r.trashed_at IS NULL AND r.")
            .sql(assignment.field)
            .sql("=")
            .bind(from);
        if let Some((at, _)) = kind.completion() {
            query.sql(" AND r.").sql(at).sql(" IS NULL");
        }
    }
    if first {
        return Ok(Vec::new());
    }
    Ok(query
        .sql(" ORDER BY kind,id")
        .build_query_as()
        .persistent(false)
        .fetch_all(db)
        .await?)
}
