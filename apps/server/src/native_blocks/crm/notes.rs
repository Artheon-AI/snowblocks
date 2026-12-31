//! Notes in the records of the CRM.
mod save;

use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, about, entries};
use crate::records::{
    Around, Beside, Description, Elsewhere, Field, Fields, Kind, Loaded, Pending, Row, Table, Type,
    said,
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
    .elsewhere(Elsewhere::value(
        "document_excerpt(r.workspace_id, r.excerpt)",
    )),
    about::ABOUT,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

const BESIDE: &[Beside] = &[
    about::COMPANIES,
    about::CONTACTS,
    about::DEALS,
    Beside {
        kind: "note",
        ids: "SELECT n.id FROM notes n, jsonb_array_elements(n.mentions) m
                        WHERE n.workspace_id = $1 AND ",
        search: "fold(document_name(n.workspace_id, m))",
    },
    Beside {
        kind: "note",
        ids: "SELECT n.id FROM notes n JOIN accounts a ON a.id=n.added_by
                        WHERE n.workspace_id = $1 AND ",
        search: "fold(a.name)",
    },
];

pub(super) struct Notes;

impl Kind for Notes {
    fn on_timeline(&self) -> Option<crate::records::OnTimeline> {
        Some(crate::records::OnTimeline {
            visible: "true",
            by: "added_by",
            agent: Some("added_with"),
        })
    }

    fn name(&self) -> &'static str {
        "note"
    }

    fn table(&self) -> Table {
        Table {
            name: "notes",
            row: "note_row",
            beside: BESIDE,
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
        Box::pin(save::write(db, workspace, self.name(), records))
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
