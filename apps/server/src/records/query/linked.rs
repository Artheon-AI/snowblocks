//! The records behind links in an answer, across all the kinds it names.
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::statement::Statement;
use crate::platform::Failure;
use crate::records::answer::Record;
use crate::records::kind::{Kind, Row};

/// Read each target once, using the same short rows as a list. A card's
/// next step is already a link, so it needs no further lookup by deal.
pub(in crate::records) async fn linked(
    db: &mut PgConnection,
    workspace: Uuid,
    shape: &crate::records::shape::Shape,
    mut groups: Vec<(&'static dyn Kind, Vec<Uuid>)>,
) -> Result<Vec<Record>, Failure> {
    if groups.is_empty() {
        return Ok(Vec::new());
    }
    let mut statement = Statement::new(workspace);
    for (at, (kind, ids)) in groups.iter_mut().enumerate() {
        let table = kind.table();
        if at != 0 {
            statement.sql(" UNION ALL ");
        }
        statement
            .sql("SELECT ")
            .at(at)
            .sql(", row FROM ")
            .sql(table.name)
            .sql(" r CROSS JOIN LATERAL ")
            .sql(table.row)
            .sql("(r) row WHERE r.workspace_id = $1 AND r.id = ANY(")
            .bind(std::mem::take(ids))
            .sql(")");
    }
    let rows: Vec<(i32, Json<Row>)> = statement.build_query_as().fetch_all(db).await?;
    let mut linked = Vec::with_capacity(rows.len());
    for (at, Json(row)) in rows {
        let at = usize::try_from(at).map_err(|_| Failure::Unavailable)?;
        let (kind, _) = groups.get(at).ok_or(Failure::Unavailable)?;
        linked.push(Record::new(shape, *kind, &row.loaded(kind.fields())));
    }
    Ok(linked)
}
