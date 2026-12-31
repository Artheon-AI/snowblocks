//! Files in the records of the CRM.
use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, about, entries};
use crate::records::{
    Around, Description, Field, Fields, Kind, Loaded, Pending, Row, Table, Type, said,
};

const FIELDS: &[Description] = &[
    Description::new("name", "Name", Type::line(255))
        .searched()
        .needed(),
    about::ABOUT,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

pub(super) struct Files;

impl Kind for Files {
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

    fn accepts_addition(&self) -> bool {
        false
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
        Box::pin(async move {
            let rows: Value = records.iter().map(|one| one.columns(FIELDS)).collect();
            sqlx::query!(
                "UPDATE files f SET version = g.version, name = g.name, own = g.own,
                trashed_at = g.trashed_at, search = fold(g.search)
            FROM jsonb_to_recordset($2) AS g (id uuid, version bigint, name text,
                own jsonb, trashed_at timestamptz, search text)
            WHERE f.workspace_id = $1 AND f.id = g.id",
                workspace,
                rows,
            )
            .execute(&mut *db)
            .await?;
            about::write(db, workspace, self.name(), records).await
        })
    }
}
