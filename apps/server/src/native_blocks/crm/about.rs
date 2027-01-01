//! The one field that says whom a task, note or file is about.
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::platform::Failure;
use crate::records::{All, Beside, Description, Elsewhere, Field, Link, Loaded, Says, Type};

/// The first one stands at the task in a list, so they stay in the order in which they were added.
pub(super) const LINK: Type =
    Type::Link(Link::to_any("company", &["contact", "deal"], &[]).in_order());

pub(super) const ABOUT: Description = Description::new("about", "About", LINK)
.several(50)
.elsewhere(SUBJECTS)
.says(Says {
    joins: &[],
    sql: "r.id IN (SELECT entry_id FROM entry_subjects WHERE workspace_id = $1 AND fold(name) LIKE ?)",
    word: None,
    ids: Some("SELECT entry_id FROM entry_subjects WHERE workspace_id = $1 AND fold(name) LIKE ?"),
});

pub(super) const SUBJECTS: Elsewhere = Elsewhere {
    joins: &[
        "LEFT JOIN LATERAL (SELECT a.target, a.name FROM entry_subjects a
        WHERE a.workspace_id = r.workspace_id AND a.entry_id = r.id
        ORDER BY a.place, a.target LIMIT 1) subject ON true",
    ],
    value: "subject.target",
    order: Some("subject.name"),
    all: Some(All {
        one: "a.target",
        from: "FROM entry_subjects a WHERE a.workspace_id = r.workspace_id AND a.entry_id = r.id",
    }),
    reads: None,
    of_few: None,
};

// A record ID belongs to one kind in a workspace. Look up both ends
// by target. For a note, discard links to tasks and files before the
// union with the matches in the text, even for a very common name.
macro_rules! beside {
    ($kind:literal, $table:literal, $name:literal, $links:literal) => {
        Beside {
            kind: $kind,
            ids: concat!(
                "SELECT a.entry_id FROM ",
                $links,
                " a JOIN ",
                $table,
                " k ON k.workspace_id = a.workspace_id AND k.id = a.target
                 WHERE a.workspace_id = $1 AND k.trashed_at IS NULL AND "
            ),
            search: $name,
        }
    };
}

macro_rules! subjects {
    ($links:literal) => {
        [
            beside!("company", "companies", "fold(k.name)", $links),
            beside!(
                "contact",
                "contacts",
                "fold(coalesce(k.name, k.main_email, k.main_phone))",
                $links
            ),
            beside!("deal", "deals", "fold(k.name)", $links),
        ]
    };
}

pub(super) const NOTES: [Beside; 3] = subjects!(
    "(SELECT workspace_id, target, note_id AS entry_id FROM entry_about WHERE note_id IS NOT NULL)"
);

pub(super) const BESIDE: &[Beside] = &subjects!("entry_about");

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
        links.map(|(_, link)| {
            json!({ "entry": one.id, "kind": link["kind"], "id": link["id"],
                "place": link["place"] })
        })
    });
    sqlx::query!(
        "WITH given AS (SELECT * FROM jsonb_to_recordset($3) 
                AS g (entry uuid, kind text, id uuid, place integer)),
            gone AS (DELETE FROM entry_about a WHERE a.workspace_id = $1
                AND a.entry_id = ANY($2) AND NOT EXISTS
                    (SELECT FROM given g WHERE g.entry = a.entry_id AND g.id = a.target))
        INSERT INTO entry_about AS a (workspace_id, task_id, note_id, file_id,
            company_id, contact_id, deal_id, place, due, open, task_created_at)
        SELECT $1, CASE WHEN $4 = 'task' THEN g.entry END, CASE WHEN $4 = 'note' THEN g.entry END,
            CASE WHEN $4 = 'file' THEN g.entry END, CASE WHEN g.kind = 'company' THEN g.id END,
            CASE WHEN g.kind = 'contact' THEN g.id END, CASE WHEN g.kind = 'deal' THEN g.id END,
            g.place, t.due, CASE WHEN t.id IS NOT NULL THEN t.finished_at IS NULL AND t.trashed_at IS NULL END, t.created_at
        FROM given g LEFT JOIN tasks t ON $4 = 'task' AND t.workspace_id = $1 AND t.id = g.entry
        ORDER BY g.entry, g.id ON CONFLICT (workspace_id, entry_id, target) DO UPDATE
            SET place = excluded.place, due = excluded.due, open = excluded.open
            WHERE (a.place, a.due, a.open)
                IS DISTINCT FROM (excluded.place, excluded.due, excluded.open)",
        workspace,
        &ids,
        about.collect::<Value>(),
        kind,
    )
    .execute(&mut *db)
    .await?;
    refresh_timeline(db, workspace, kind, &ids).await
}

/// Rebuild just the locked entries after About or active mentions change. Keep links to
/// records in the trash. Who gathers them changes at read time. Erasing either end cascades.
pub(super) async fn refresh_timeline(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &str,
    ids: &[Uuid],
) -> Result<(), Failure> {
    sqlx::query!(
        "WITH entries AS (
            SELECT id, created_at AS at FROM notes WHERE $2 = 'note'
                AND workspace_id = $1 AND id = ANY($3) AND trashed_at IS NULL
            UNION ALL SELECT id, created_at FROM files WHERE $2 = 'file'
                AND workspace_id = $1 AND id = ANY($3) AND trashed_at IS NULL
            UNION ALL SELECT id, finished_at FROM tasks WHERE $2 = 'task'
                AND workspace_id = $1 AND id = ANY($3) AND trashed_at IS NULL AND finished_at IS NOT NULL
        ), links AS (
            SELECT entry_id, company_id, contact_id, deal_id, true AS direct
                FROM entry_about WHERE workspace_id = $1 AND entry_id = ANY($3)
            UNION ALL SELECT note_id, company_id, contact_id, deal_id, false
                FROM note_mentions WHERE $2 = 'note' AND workspace_id = $1
                    AND note_id = ANY($3) AND gone_at IS NULL AND member_id IS NULL
        ), wanted AS (
            SELECT id, company_id, contact_id, deal_id, coalesce(company_id, contact_id, deal_id) AS target,
                bool_or(direct) AS about, bool_or(NOT direct) AS mentioned, at
            FROM entries JOIN links ON entry_id = id GROUP BY id, company_id, contact_id, deal_id, at
        ), gone AS (
            DELETE FROM timeline t WHERE t.workspace_id = $1 AND t.kind = $2
                AND t.entry_id = ANY($3) AND NOT EXISTS
                    (SELECT FROM wanted w WHERE w.id = t.entry_id AND w.target = t.target)
        )
        INSERT INTO timeline AS t (workspace_id, kind, entry_id, company_id, contact_id, deal_id,
            about, mentioned, happened_at)
        SELECT $1, $2, id, company_id, contact_id, deal_id, about, mentioned, at FROM wanted
        ON CONFLICT (workspace_id, kind, entry_id, target) DO UPDATE SET
            about = excluded.about, mentioned = excluded.mentioned, happened_at = excluded.happened_at
        WHERE (t.about, t.mentioned, t.happened_at)
            IS DISTINCT FROM (excluded.about, excluded.mentioned, excluded.happened_at)",
        workspace, kind, ids
    ).execute(db).await?;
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
        RETURNING entry_id AS "entry!", target AS "id!", place, CASE WHEN company_id IS NOT NULL THEN 'company'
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
            (
                one.entry,
                field,
                json!({"kind":one.kind,"id":one.id,"place":one.place}),
            )
        })
        .collect())
}

/// Earlier links and withdrawn mentions count for words only. A task made for
/// a deal can also have inherited the name of one of its contacts.
pub(super) async fn once_about(
    db: &mut PgConnection,
    workspace: Uuid,
    kind: &str,
    people: &[Uuid],
) -> Result<Vec<(Uuid, Uuid)>, Failure> {
    let ids: Vec<_> = people.iter().map(Uuid::to_string).collect();
    let rows = sqlx::query!(
        r#"SELECT entry_id AS "entry!", contact_id AS "person!" FROM entry_about
        WHERE workspace_id=$1 AND contact_id=ANY($2)
          AND CASE $3 WHEN 'note' THEN note_id WHEN 'task' THEN task_id ELSE file_id END IS NOT NULL
        UNION SELECT note_id,contact_id FROM note_mentions
          WHERE $3='note' AND workspace_id=$1 AND contact_id=ANY($2)
        UNION SELECT r.record_id,(f->'before'->>'id')::uuid FROM changed_records r,
            jsonb_array_elements(r.fields) f
          WHERE r.workspace_id=$1 AND r.kind=$3 AND r.fields @> '[{"field":"about"}]'
            AND f->>'field'='about' AND f->'before'->>'id'=ANY($4)
        UNION SELECT v.task_id, d.person FROM made_task_values v JOIN (
            SELECT deal_id,contact_id AS person FROM deal_contacts
            WHERE workspace_id=$1 AND contact_id=ANY($2)
            UNION SELECT r.record_id,(f->'before'->>'id')::uuid FROM changed_records r,
                jsonb_array_elements(r.fields) f
            WHERE r.workspace_id=$1 AND r.kind='deal' AND r.fields @> '[{"field":"contacts"}]'
                AND f->>'field'='contacts' AND f->'before'->>'id'=ANY($4)
        ) d ON d.deal_id=v.deal_id WHERE $3='task' AND v.workspace_id=$1"#,
        workspace,
        people,
        kind,
        &ids
    )
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|one| (one.entry, one.person))
        .collect())
}

/// These statements differ only in the table and the key that points to it. Keep them
/// literal so SQLx checks each of them.
macro_rules! links {
    ($table:literal, $key:literal) => {
        fn about(&self) -> Option<&'static str> {
            Some("about")
        }

        fn once_about<'a>(&'a self, db: &'a mut PgConnection, workspace: Uuid, people: &'a [Uuid])
            -> Pending<'a, Vec<(Uuid, Uuid)>> {
            Box::pin(about::once_about(db,workspace,self.name(),people))
        }

        fn linked_to<'a>(&'a self, db: &'a mut PgConnection, workspace: Uuid, these: &'a [Uuid])
            -> Pending<'a, Vec<(Uuid, Uuid)>> {
            Box::pin(async move {
                let rows = sqlx::query!(
                    "SELECT e.id, a.target AS \"target!\" FROM entry_about a JOIN " + $table +
                    " e ON e.workspace_id = a.workspace_id AND e.id = a." + $key +
                    " WHERE a.workspace_id = $1 AND a.target = ANY($2) AND (e.trashed_at IS NULL OR a.contact_id IS NOT NULL)",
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
                    "SELECT DISTINCT " + $key + " AS \"id!\" FROM entry_about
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

/// Only ASCII texts can safely be ruled out by the folded search column. For example,
/// some combining marks disappear in one spelling of a name but stay in the other.
/// That column has no addresses of links, so a text with a link is read for them.
/// With many names, read once instead of looking for hundreds of words in each row.
macro_rules! passages {
    ($table:literal, $heading:literal, $body:literal) => {
        fn passages(&self) -> Option<$crate::records::Passages> {
            Some(|db, workspace, words| {
                use futures_util::TryStreamExt as _;
                let rows = sqlx::query!(
                    r#"SELECT id, name AS "name!", trashed_at IS NOT NULL AS "trashed!", "#
                        + $heading
                        + r#" IS NOT NULL AS "titled!", "#
                        + $body
                        + r#" AS "body?"
                FROM "#
                        + $table
                        + " WHERE workspace_id = $1 AND
                (cardinality($2::text[]) = 0 OR search LIKE ANY($2)
                 OR octet_length(name) <> length(name)
                 OR strpos("
                        + $body
                        + ", '](') > 0 AND lower("
                        + $body
                        + " COLLATE \"C\") LIKE ANY($2)
                 OR octet_length("
                        + $body
                        + ") <> length("
                        + $body
                        + "))",
                    workspace,
                    words,
                )
                .fetch(db)
                .map_ok(|row| $crate::records::Passage {
                    id: row.id,
                    name: row.name,
                    trashed: row.trashed,
                    heading: row.titled.then_some($heading),
                    body: row
                        .body
                        .map(|body| ("text", snowblocks_actions::document::Said::document(&body))),
                    requires: None,
                });
                Box::pin(rows)
            })
        }
    };
}
pub(super) use passages;
