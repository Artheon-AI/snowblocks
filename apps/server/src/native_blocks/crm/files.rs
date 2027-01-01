//! Files in the records of the CRM.
mod save;

use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, about, entries};
use crate::records::{
    All, Around, Description, Elsewhere, Field, Fields, Kind, Loaded, Pending, Row, Table, Type,
    said,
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
    AROUND,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

/// The records whose tab has the file: those that it is about, and the companies of the contacts
/// and deals among them. One in the trash gives none to its company.
const AROUND: Description = Description::new("around", "Shown on", about::LINK)
    .several(50)
    .follows()
    .elsewhere(Elsewhere {
        all: Some(All {
            one: "a.record",
            from: "FROM (SELECT t.workspace_id, t.file_id, t.target AS record FROM entry_about t
            UNION ALL SELECT t.workspace_id, t.file_id, l.company_id FROM entry_about t
                JOIN contacts c ON c.workspace_id = t.workspace_id AND c.id = t.contact_id
                JOIN contact_companies l ON l.workspace_id = c.workspace_id AND l.contact_id = c.id
                WHERE c.trashed_at IS NULL
            UNION ALL SELECT t.workspace_id, t.file_id, d.company FROM entry_about t
                JOIN deals d ON d.workspace_id = t.workspace_id AND d.id = t.deal_id
                WHERE d.trashed_at IS NULL) a
            WHERE a.workspace_id = r.workspace_id AND a.file_id = r.id",
        }),
        ..about::SUBJECTS
    });

pub(super) struct Files;

impl Kind for Files {
    fn on_timeline(&self) -> Option<crate::records::OnTimeline> {
        Some(crate::records::OnTimeline {
            visible: "true",
            by: "added_by",
            agent: Some("added_with"),
            since: None,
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
    about::passages!("files", "name", "NULL::text");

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
