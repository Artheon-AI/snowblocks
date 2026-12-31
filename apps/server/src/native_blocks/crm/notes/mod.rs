//! Notes in the records of the CRM.
use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, about, entries};
use crate::records::{
    Around, Description, Field, Fields, Kind, Loaded, Pending, Row, Table, Type, said,
};

const FIELDS: &[Description] = &[
    Description::new("title", "Title", Type::line(400)).searched(),
    Description::new(
        "text",
        "Text",
        Type::Text {
            longest: 50_000,
            lines: true,
        },
    )
    .document()
    .searched(),
    about::ABOUT,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

pub(super) struct Notes;

impl Kind for Notes {
    fn name(&self) -> &'static str {
        "note"
    }

    fn table(&self) -> Table {
        Table {
            name: "notes",
            row: "note_row",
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
        match said(fields, &Field::once("title")) {
            "" => "Untitled",
            title => title,
        }
        .to_owned()
    }

    entries::table!("notes");
    about::links!("notes", "note_id");

    fn summary<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, Vec<Loaded>> {
        Box::pin(read(db, workspace, ids, false))
    }

    fn load<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, Vec<Loaded>> {
        Box::pin(read(db, workspace, ids, true))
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
                "INSERT INTO notes (workspace_id, id, version, title, text, added_by, added_with,
                own, trashed_at, search)
            SELECT $1, g.id, g.version, g.title, g.text, g.added_by, g.added_with, g.own,
                g.trashed_at, fold(coalesce(g.title, 'Untitled') || ' ' || coalesce(g.text, ''))
            FROM jsonb_to_recordset($2) AS g (id uuid, version bigint, title text, text text,
                added_by uuid, added_with text, own jsonb, trashed_at timestamptz)
            ON CONFLICT (workspace_id, id) DO UPDATE SET version = excluded.version,
                title = excluded.title, text = excluded.text, own = excluded.own,
                trashed_at = excluded.trashed_at, search = excluded.search",
                workspace,
                rows,
            )
            .execute(&mut *db)
            .await?;
            about::write(db, workspace, self.name(), records).await
        })
    }
}

async fn read(
    db: &mut PgConnection,
    workspace: Uuid,
    ids: &[Uuid],
    whole: bool,
) -> Result<Vec<Loaded>, crate::platform::Failure> {
    let rows = sqlx::query_scalar!(
        r#"SELECT row AS "row!: Json<Row>" FROM notes n CROSS JOIN LATERAL note_row(n,$3) row
        WHERE n.workspace_id = $1 AND n.id = ANY($2)"#,
        workspace,
        ids,
        whole,
    )
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|Json(row)| row.loaded(FIELDS))
        .collect())
}
