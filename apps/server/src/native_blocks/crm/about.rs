//! The one field that says whom a task, note or file is about.
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::platform::Failure;
use crate::records::{All, Beside, Description, Elsewhere, Field, Link, Loaded, Says, Type};

pub(super) const ABOUT: Description = Description::new(
    "about",
    "About",
    Type::Link(Link::to_any("company", &["contact", "deal"], &[])),
)
.several(50)
.elsewhere(Elsewhere {
    joins: &["LEFT JOIN LATERAL (SELECT a.target, a.name FROM entry_subjects a
        WHERE a.workspace_id = r.workspace_id AND a.entry_id = r.id
        ORDER BY a.target LIMIT 1) subject ON true"],
    value: "subject.target",
    order: Some("subject.name"),
    all: Some(All {
        one: "a.target",
        from: "FROM entry_subjects a WHERE a.workspace_id = r.workspace_id AND a.entry_id = r.id",
    }),
    reads: None,
    of_few: None,
})
.says(Says {
    joins: &[],
    sql: "r.id IN (SELECT entry_id FROM entry_subjects WHERE workspace_id = $1 AND fold(name) LIKE ?)",
    word: None,
    ids: Some("SELECT entry_id FROM entry_subjects WHERE workspace_id = $1 AND fold(name) LIKE ?"),
});

pub(super) const COMPANIES: Beside = Beside {
    kind: "company",
    ids: "SELECT entry_id FROM entry_subjects WHERE workspace_id = $1 AND kind = 'company' AND ",
    search: "fold(name)",
};
pub(super) const CONTACTS: Beside = Beside {
    kind: "contact",
    ids: "SELECT entry_id FROM entry_subjects WHERE workspace_id = $1 AND kind = 'contact' AND ",
    search: "fold(name)",
};
pub(super) const DEALS: Beside = Beside {
    kind: "deal",
    ids: "SELECT entry_id FROM entry_subjects WHERE workspace_id = $1 AND kind = 'deal' AND ",
    search: "fold(name)",
};

pub(super) const BESIDE: &[Beside] = &[COMPANIES, CONTACTS, DEALS];

/// The records are locked and written already. Copy the day and whether a task is open
/// from the saved row, also for an undo, a move to the trash or a return from it.
pub(super) async fn write(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &str,
    records: &[&Loaded],
) -> Result<(), Failure> {
    let ids: Vec<_> = records.iter().map(|one| one.id).collect();
    let about = records.iter().flat_map(|one| {
        let links = one.fields.iter().filter(|(of, _)| of.name == "about");
        links.map(|(_, link)| json!({ "entry": one.id, "kind": link["kind"], "id": link["id"] }))
    });
    sqlx::query!(
        "WITH given AS (SELECT * FROM jsonb_to_recordset($3) AS g (entry uuid, kind text, id uuid)),
            gone AS (DELETE FROM entry_about a WHERE a.workspace_id = $1
                AND a.entry_id = ANY($2) AND NOT EXISTS
                    (SELECT FROM given g WHERE g.entry = a.entry_id AND g.id = a.target))
        INSERT INTO entry_about AS a (workspace_id, task_id, note_id, file_id,
            company_id, contact_id, deal_id, due, open)
        SELECT $1, CASE WHEN $4 = 'task' THEN g.entry END, CASE WHEN $4 = 'note' THEN g.entry END,
            CASE WHEN $4 = 'file' THEN g.entry END, CASE WHEN g.kind = 'company' THEN g.id END,
            CASE WHEN g.kind = 'contact' THEN g.id END, CASE WHEN g.kind = 'deal' THEN g.id END,
            t.due, CASE WHEN t.id IS NOT NULL THEN t.finished_at IS NULL AND t.trashed_at IS NULL END
        FROM given g LEFT JOIN tasks t ON $4 = 'task' AND t.workspace_id = $1 AND t.id = g.entry
        ORDER BY g.entry, g.id ON CONFLICT (workspace_id, entry_id, target) DO UPDATE
            SET due = excluded.due, open = excluded.open
            WHERE (a.due, a.open) IS DISTINCT FROM (excluded.due, excluded.open)",
        workspace,
        &ids,
        about.collect::<Value>(),
        kind,
    )
    .execute(db)
    .await?;
    Ok(())
}

pub(super) async fn let_go(
    db: &mut PgConnection,
    workspace: Uuid,
    these: &[Uuid],
    gone: &[Uuid],
) -> Result<Vec<(Uuid, Field, Value)>, Failure> {
    let rows = sqlx::query!(
        r#"DELETE FROM entry_about WHERE workspace_id = $1 AND entry_id = ANY($2) AND target = ANY($3)
        RETURNING entry_id AS "entry!", target AS "id!", CASE WHEN company_id IS NOT NULL THEN 'company'
            WHEN contact_id IS NOT NULL THEN 'contact' ELSE 'deal' END AS "kind!""#,
        workspace,
        these,
        gone,
    )
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|one| {
            let field = Field {
                name: "about".into(),
                key: one.id.to_string(),
            };
            (one.entry, field, json!({"kind":one.kind,"id":one.id}))
        })
        .collect())
}

/// These statements differ only in the table and the key that points to it. Keep them
/// literal so SQLx checks each of them.
macro_rules! links {
    ($table:literal, $key:literal) => {
        fn linked_to<'a>(&'a self, db: &'a mut PgConnection, workspace: Uuid, these: &'a [Uuid])
            -> Pending<'a, Vec<(Uuid, Uuid)>> {
            Box::pin(async move {
                let rows = sqlx::query!(
                    "SELECT e.id, a.target AS \"target!\" FROM entry_about a JOIN " + $table +
                    " e ON e.workspace_id = a.workspace_id AND e.id = a." + $key +
                    " WHERE a.workspace_id = $1 AND a.target = ANY($2) AND e.trashed_at IS NULL",
                    workspace, these,
                ).fetch_all(db).await?;
                Ok(rows.into_iter().map(|one| (one.id, one.target)).collect())
            })
        }

        fn goes_on_without<'a>(&'a self, db: &'a mut PgConnection, workspace: Uuid, this: Uuid)
            -> Pending<'a, i64> {
            Box::pin(async move {
                Ok(sqlx::query_scalar!(
                    "SELECT count(*) AS \"count!\" FROM entry_about a JOIN " + $table +
                    " e ON e.workspace_id = a.workspace_id AND e.id = a." + $key +
                    " WHERE a.workspace_id = $1 AND a.target = $2 AND e.trashed_at IS NULL",
                    workspace, this,
                ).fetch_one(db).await?)
            })
        }

        fn left_by<'a>(&'a self, db: &'a mut PgConnection, workspace: Uuid, gone: &'a [Uuid])
            -> Pending<'a, Vec<Uuid>> {
            Box::pin(async move {
                Ok(sqlx::query_scalar!(
                    "SELECT DISTINCT entry_id AS \"id!\" FROM entry_about
                    WHERE workspace_id = $1 AND target = ANY($2) AND " + $key + " IS NOT NULL",
                    workspace, gone,
                ).fetch_all(db).await?)
            })
        }

        fn let_go<'a>(&'a self, db: &'a mut PgConnection, workspace: Uuid, these: &'a [Uuid], gone: &'a [Uuid])
            -> Pending<'a, Vec<(Uuid, Field, Value)>> {
            Box::pin(about::let_go(db,workspace,these,gone))
        }
    };
}
pub(super) use links;
