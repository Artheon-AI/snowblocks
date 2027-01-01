//! Notes in the records of the CRM.
mod mentions;
mod save;

use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, about, entries};
use crate::records::{
    All, Around, Beside, Description, Elsewhere, Field, Fields, Kind, Loaded, Pending, Row, Table,
    Type, said,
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
    AROUND,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

/// The records whose tab has the note: those that its entry in the timeline leads to, and the
/// companies of the contacts and deals among them. It is what `Kind::joined` gathers for a company,
/// asked from the other end, and only a list asks it.
const AROUND: Description = Description::new("around", "Shown on", about::LINK)
    .several(50)
    .follows()
    .elsewhere(Elsewhere {
        all: Some(All {
            one: "a.record",
            from: "FROM (SELECT t.workspace_id, t.entry_id, t.target AS record FROM timeline t
                WHERE t.kind = 'note'
            UNION ALL SELECT t.workspace_id, t.entry_id, l.company_id FROM timeline t
                JOIN contacts c ON c.workspace_id = t.workspace_id AND c.id = t.contact_id
                JOIN contact_companies l ON l.workspace_id = c.workspace_id AND l.contact_id = c.id
                WHERE t.kind = 'note' AND c.trashed_at IS NULL
            UNION ALL SELECT t.workspace_id, t.entry_id, d.company FROM timeline t
                JOIN deals d ON d.workspace_id = t.workspace_id AND d.id = t.deal_id
                WHERE t.kind = 'note' AND d.trashed_at IS NULL) a
            WHERE a.workspace_id = r.workspace_id AND a.entry_id = r.id",
        }),
        ..about::SUBJECTS
    });

const BESIDE: &[Beside] = &{
    let [companies, contacts, deals] = about::NOTES;
    [
        companies,
        contacts,
        deals,
        Beside {
            kind: "note",
            ids: "SELECT note_id FROM mentioned_names WHERE workspace_id = $1 AND ",
            search: "fold(name)",
        },
        Beside {
            kind: "note",
            ids: "SELECT n.id FROM notes n JOIN accounts a ON a.id=n.added_by
                        WHERE n.workspace_id = $1 AND ",
            search: "fold(a.name)",
        },
        Beside {
            kind: "note",
            ids: "SELECT id FROM notes WHERE workspace_id = $1 AND added_with IS NOT NULL AND ",
            search: "fold(added_with)",
        },
    ]
};

pub(super) struct Notes;

impl Kind for Notes {
    fn on_timeline(&self) -> Option<crate::records::OnTimeline> {
        Some(crate::records::OnTimeline {
            visible: "true",
            by: "added_by",
            agent: Some("added_with"),
            since: None,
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

    fn mention_targets<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        record: Option<Uuid>,
        proposed: Value,
        restoring: bool,
    ) -> Pending<'a, Vec<(String, Uuid)>> {
        Box::pin(mentions::targets(
            db, workspace, record, proposed, restoring,
        ))
    }

    fn writing(&self) -> Option<&'static [&'static str]> {
        Some(&["title", "text"])
    }

    fn fields(&self) -> &'static [Description] {
        FIELDS
    }

    fn settle(
        &self,
        _around: &Around<'_>,
        before: &Fields,
        after: &mut Fields,
    ) -> Vec<&'static str> {
        // Whoever empties one later keeps it, with what it is about and its history.
        let empty = ["title", "text"].map(|key| said(after, &Field::once(key)).is_empty());
        if before.is_empty() && empty == [true, true] {
            return vec!["text"];
        }
        Vec::new()
    }

    fn title(&self, fields: &Fields) -> String {
        match said(fields, &Field::once("title")) {
            "" => "Untitled",
            title => title,
        }
        .to_owned()
    }

    /// The other end of `AROUND`, for all of them.
    fn subjects<'a>(&'a self, db: &'a mut PgConnection, workspace: Uuid) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            let all = sqlx::query_scalar!(
                r#"WITH shown AS MATERIALIZED (SELECT DISTINCT target, contact_id, deal_id
                    FROM timeline WHERE workspace_id = $1 AND kind = 'note')
                SELECT target AS "id!" FROM shown
                UNION SELECT l.company_id FROM shown JOIN contacts c ON c.workspace_id = $1
                    AND c.id = shown.contact_id AND c.trashed_at IS NULL
                    JOIN contact_companies l ON l.workspace_id = $1 AND l.contact_id = c.id
                UNION SELECT d.company FROM shown JOIN deals d ON d.workspace_id = $1
                    AND d.id = shown.deal_id AND d.trashed_at IS NULL WHERE d.company IS NOT NULL"#,
                workspace,
            );
            Ok(all.fetch_all(db).await?)
        })
    }

    entries::table!("notes");
    about::links!("notes", "note_id");
    about::passages!("notes", "title", "text");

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

    fn follow<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        change: &'a crate::records::Change<'a>,
    ) -> Pending<'a, ()> {
        Box::pin(mentions::remember(db, workspace, change))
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
