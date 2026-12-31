//! Tasks in the records of the CRM.
use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, about, entries};
use crate::records::{
    Around, Description, Field, Fields, Kind, Loaded, Pending, Row, Table, Type, said,
};

const FIELDS: &[Description] = &[
    Description::new("title", "Title", Type::line(400))
        .searched()
        .needed(),
    Description::new("due", "Due", Type::Date { ahead: false })
        .elsewhere(crate::records::Elsewhere::day("day(r.due)", "r.due")),
    super::OWNER,
    about::ABOUT,
    Description::new("finished_at", "Finished", Type::Moment).made(),
    Description::new("finished_by", "Finished by", Type::Person).made(),
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

pub(super) struct Tasks;

impl Kind for Tasks {
    fn name(&self) -> &'static str {
        "task"
    }

    fn table(&self) -> Table {
        Table {
            name: "tasks",
            row: "task_row",
            beside: about::BESIDE,
            called: None,
            at_name: &[],
        }
    }

    fn fields(&self) -> &'static [Description] {
        FIELDS
    }

    fn settle(
        &self,
        _around: &Around<'_>,
        _before: &Fields,
        _after: &mut Fields,
    ) -> Vec<&'static str> {
        Vec::new()
    }

    fn title(&self, fields: &Fields) -> String {
        said(fields, &Field::once("title")).to_owned()
    }

    entries::table!("tasks");
    about::links!("tasks", "task_id");

    fn load<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, Vec<Loaded>> {
        Box::pin(async move {
            let rows = sqlx::query_scalar!(
                r#"SELECT row AS "row!: Json<Row>" FROM tasks e CROSS JOIN LATERAL task_row(e) row
                WHERE e.workspace_id = $1 AND e.id = ANY($2)"#,
                workspace,
                ids,
            )
            .fetch_all(db)
            .await?;
            Ok(rows
                .into_iter()
                .map(|Json(row)| row.loaded(FIELDS))
                .collect())
        })
    }

    fn write<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        records: &'a [&'a Loaded],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            let rows: Value = records.iter().map(|one| one.columns(FIELDS)).collect();
            sqlx::query!(
                "INSERT INTO tasks (workspace_id, id, version, title, due, owner, finished_at, finished_by,
                added_by, added_with, own, trashed_at, search)
            SELECT $1, g.id, g.version, g.title, g.due, g.owner, g.finished_at, g.finished_by,
                g.added_by, g.added_with, g.own, g.trashed_at, fold(g.search)
            FROM jsonb_to_recordset($2) AS g (id uuid, version bigint, title text, due date,
                owner uuid, finished_at timestamptz, finished_by uuid, added_by uuid, added_with text,
                own jsonb, trashed_at timestamptz, search text)
            ON CONFLICT (workspace_id, id) DO UPDATE SET version = excluded.version,
                title = excluded.title, due = excluded.due, owner = excluded.owner,
                finished_at = excluded.finished_at, finished_by = excluded.finished_by,
                own = excluded.own, trashed_at = excluded.trashed_at, search = excluded.search",
                workspace,rows,
            ).execute(&mut *db).await?;
            about::write(db, workspace, self.name(), records).await
        })
    }
}
