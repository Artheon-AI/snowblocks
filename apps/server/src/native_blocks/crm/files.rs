//! Files in the records of the CRM.
mod save;

use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, about, entries};
use crate::records::{
    Around, Description, Elsewhere, Field, Fields, Kind, Loaded, Pending, Row, Table, Type, said,
};

const FIELDS: &[Description] = &[
    Description::new("name", "Name", Type::line(255))
        .searched()
        .needed(),
    Description::new("size", "Size", Type::Count).made().elsewhere(Elsewhere::value(
        "(SELECT c.size FROM file_contents c WHERE c.workspace_id = r.workspace_id AND c.id = r.content_id)"
    )),
    Description::new("media_type", "Type", Type::line(255)).made().elsewhere(Elsewhere::value(
        "(SELECT c.media_type FROM file_contents c WHERE c.workspace_id = r.workspace_id AND c.id = r.content_id)"
    )),
    about::ABOUT,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

pub(super) struct Files;

impl Kind for Files {
    fn on_timeline(&self) -> Option<crate::records::OnTimeline> {
        Some(crate::records::OnTimeline {
            visible: "true",
            by: "added_by",
            agent: Some("added_with"),
        })
    }

    fn name(&self) -> &'static str {
        "file"
    }

    fn table(&self) -> Table {
        Table {
            name: "files",
            row: "file_row",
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
        said(fields, &Field::once("name")).to_owned()
    }

    entries::table!("files");
    about::links!("files", "file_id");

    fn needs_upload(&self) -> bool {
        true
    }

    fn load<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, Vec<Loaded>> {
        Box::pin(async move {
            let rows = sqlx::query_scalar!(
                r#"SELECT row AS "row!: Json<Row>" FROM files e CROSS JOIN LATERAL file_row(e) row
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
        Box::pin(save::write(db, workspace, self.name(), records))
    }
}
