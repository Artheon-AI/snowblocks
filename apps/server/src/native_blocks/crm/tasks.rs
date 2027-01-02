//! Tasks in the records of the CRM.
mod save;

use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, about, entries};
use crate::records::{
    All, Around, Description, Elsewhere, Field, Fields, KeptText, Kind, Loaded, Pending, Row,
    Table, Type, said,
};

const FIELDS: &[Description] = &[
    Description::new("title", "Title", Type::line(400))
        .searched()
        .needed(),
    Description::new("due", "Due", Type::Date { ahead: true })
        .elsewhere(Elsewhere::day("day(r.due)", "r.due")),
    super::DOER,
    about::ABOUT,
    AROUND,
    Description::new("finished_at", "Finished", Type::Moment).made(),
    Description::new("finished_by", "Finished by", Type::Person { edits: false }).made(),
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

/// The records whose page has the task: those that it is about, and the companies of the contacts
/// and deals among them. A record in the trash still has its own, and gives none to its company.
const AROUND: Description = Description::new("around", "Shown on", about::LINK)
    .several(50)
    .follows()
    .elsewhere(Elsewhere {
        all: Some(All {
            one: "a.record",
            from: "FROM (SELECT t.workspace_id, t.task_id, t.target AS record FROM entry_about t
            UNION ALL SELECT t.workspace_id, t.task_id, l.company_id FROM entry_about t
                JOIN contacts c ON c.workspace_id = t.workspace_id AND c.id = t.contact_id
                JOIN contact_companies l ON l.workspace_id = c.workspace_id AND l.contact_id = c.id
                WHERE c.trashed_at IS NULL
            UNION ALL SELECT t.workspace_id, t.task_id, d.company FROM entry_about t
                JOIN deals d ON d.workspace_id = t.workspace_id AND d.id = t.deal_id
                WHERE d.trashed_at IS NULL) a
            WHERE a.workspace_id = r.workspace_id AND a.task_id = r.id",
        }),
        ..about::SUBJECTS
    });

pub(super) struct Tasks;

impl Kind for Tasks {
    fn on_timeline(&self) -> Option<crate::records::OnTimeline> {
        Some(crate::records::OnTimeline {
            visible: "true",
            by: "finished_by",
            agent: None,
            since: Some("finished_at"),
        })
    }

    crate::records::assigned!("tasks", "owner", "finished_at");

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

    fn travels_with(&self) -> &'static str {
        "(SELECT m.deal_id FROM made_tasks m WHERE m.workspace_id=r.workspace_id AND m.task_id=r.id
          AND m.stay=(SELECT s.number FROM deal_stays s WHERE s.workspace_id=m.workspace_id
          AND s.deal_id=m.deal_id AND s.counts ORDER BY s.number DESC LIMIT 1) LIMIT 1)"
    }

    fn completion(&self) -> Option<(&'static str, &'static str)> {
        Some(("finished_at", "finished_by"))
    }

    fn goes_with(&self, field: &str) -> &'static [&'static str] {
        match field {
            "finished_at" => &["finished_by"],
            "finished_by" => &["finished_at"],
            _ => &[],
        }
    }

    fn without_next_step<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        finished: &'a [Uuid],
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            Ok(sqlx::query_scalar!(
                "SELECT DISTINCT d.id FROM entry_about a
                JOIN deals d ON d.workspace_id = $1 AND d.id = a.deal_id
                WHERE a.workspace_id = $1 AND a.task_id = ANY($2)
                    AND d.closed IS NULL AND d.trashed_at IS NULL
                    AND NOT EXISTS (SELECT FROM entry_about b WHERE b.workspace_id = $1
                        AND b.deal_id = d.id AND b.open)
                ORDER BY d.id",
                workspace,
                finished
            )
            .fetch_all(db)
            .await?)
        })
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

    entries::table!("tasks", super::deals::reminders::part);
    about::links!("tasks", "task_id");
    about::passages!("tasks", "title", "NULL::text");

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

    // A first pass adds only tasks. In an ordinary save the stays of
    // deals have their final numbers by the time tasks follow.
    fn follow<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        change: &'a crate::records::Change<'a>,
    ) -> Pending<'a, ()> {
        Box::pin(super::deals::reminders::remember(db, workspace, change))
    }

    fn texts<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        these: &'a [Uuid],
    ) -> Pending<'a, Vec<KeptText>> {
        Box::pin(async move {
            let rows = sqlx::query!(
                r#"SELECT v.task_id, v.revision, v.title AS "title!", v.title=t.title AS "matched!"
                FROM made_task_values v JOIN tasks t ON t.workspace_id=v.workspace_id AND t.id=v.task_id
                WHERE v.workspace_id=$1 AND v.task_id=ANY($2) AND v.title IS NOT NULL"#,
                workspace,
                these
            )
            .fetch_all(db)
            .await?;
            Ok(rows
                .into_iter()
                .map(|one| KeptText {
                    record: one.task_id,
                    number: one.revision,
                    text: one.title,
                    field: Some((&FIELDS[0], one.matched)),
                })
                .collect())
        })
    }

    fn rewrite<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        texts: &'a [KeptText],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            // A name disappearing from an old automatic title can make it equal to a
            // title somebody wrote by hand. Keep that comparison impossible: a line
            // break cannot be a task title. NULL would fall back to an older title.
            let rows: Value = texts.iter().map(|one| {
                let matched = one.field.is_some_and(|(_, matched)| matched);
                serde_json::json!({"id":one.record,"revision":one.number,"title":one.text,"matched":matched})
            }).collect();
            sqlx::query!(
                "UPDATE made_task_values v SET title=CASE WHEN g.matched OR g.title<>t.title
                    THEN g.title ELSE chr(10) END
                FROM jsonb_to_recordset($2) AS g(id uuid,revision bigint,title text,matched boolean)
                JOIN tasks t ON t.workspace_id=$1 AND t.id=g.id
                WHERE v.workspace_id=$1 AND v.task_id=g.id AND v.revision=g.revision",
                workspace,
                rows
            )
            .execute(db)
            .await?;
            Ok(())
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
