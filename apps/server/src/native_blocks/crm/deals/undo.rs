//! What an undo of a won deal leaves as it is, because something else still holds.
use sqlx::PgConnection;
use uuid::Uuid;

use crate::platform::Failure;
use crate::records::Undoing;

/// The companies that stay a customer although this undo takes that back: another deal of theirs was
/// won since, or one that the same change won stays won. One that was won before is no reason. The
/// company was something else then all the same.
pub(in crate::native_blocks::crm) async fn still_customers(
    db: &mut PgConnection,
    workspace: Uuid,
    undoing: &Undoing<'_>,
) -> Result<Vec<Uuid>, Failure> {
    let said = undoing
        .said
        .iter()
        .filter(|(_, field, _)| field.name == "status");
    let said = said.filter_map(|(id, _, says)| Some((*id, says.as_str()?.parse::<Uuid>().ok()?)));
    let (companies, statuses): (Vec<_>, Vec<_>) = said.unzip();
    if companies.is_empty() {
        return Ok(Vec::new());
    }
    let still = sqlx::query_scalar!(
        r#"SELECT c.id AS "id!" FROM unnest($2::uuid[], $3::uuid[]) AS c (id, status)
        JOIN record_options o ON o.workspace_id = $1 AND o.id = c.status AND o.means = 'customer'
        WHERE EXISTS (SELECT FROM deals d
            JOIN record_options s ON s.workspace_id = $1 AND s.id = d.stage AND s.means = 'won'
            WHERE d.workspace_id = $1 AND d.company = c.id AND d.trashed_at IS NULL
                AND (d.id = ANY($5) OR d.id <> ALL($4) AND EXISTS (SELECT FROM changed_records r
                    WHERE r.workspace_id = $1 AND r.record_id = d.id AND r.revision > $6
                        AND (r.what = 'added' OR r.fields @> '[{"field": "stage"}]'
                            OR r.fields @> '[{"field": "company"}]'))))"#,
        workspace,
        &companies,
        &statuses,
        &undoing.records,
        &undoing.stay,
        undoing.revision,
    )
    .fetch_all(db)
    .await?;
    Ok(still)
}
