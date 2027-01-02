//! Texts that may name somebody without ever having been about them. Only a
//! name is in the search column of a deal, and a description is not in that of
//! a company. Read those fields directly, including each earlier loss.
use futures_util::TryStreamExt as _;
use snowblocks_actions::document::Said;

use crate::records::{Passage, Passages};

pub(super) const COMPANIES: Passages = |db, workspace, _| {
    let rows = sqlx::query!(
        r#"SELECT id, name, trashed_at IS NOT NULL AS "trashed!", description
        FROM companies WHERE workspace_id = $1"#,
        workspace
    )
    .fetch(db)
    .map_ok(|row| Passage {
        id: row.id,
        name: row.name,
        trashed: row.trashed,
        heading: Some("name"),
        body: row
            .description
            .map(|text| ("description", Said::plain(text))),
        requires: None,
    });
    Box::pin(rows)
};

pub(super) const CONTACTS: Passages = |db, workspace, words| {
    // The title goes with the link if either the contact or the company goes.
    // As with the texts of entries, only rule out an ASCII text here.
    let rows = sqlx::query!(
        r#"SELECT c.id, coalesce(c.name, c.main_email, c.main_phone, '') AS "name!",
            c.trashed_at IS NOT NULL AS "trashed!", l.company_id, l.job_title AS "title!"
        FROM contact_companies l JOIN contacts c
            ON c.workspace_id = l.workspace_id AND c.id = l.contact_id
        WHERE l.workspace_id = $1 AND l.job_title IS NOT NULL
            AND (cardinality($2::text[]) = 0 OR lower(l.job_title COLLATE "C") LIKE ANY($2)
                 OR octet_length(l.job_title) <> length(l.job_title))"#,
        workspace,
        words
    )
    .fetch(db)
    .map_ok(|row| Passage {
        id: row.id,
        name: row.name,
        trashed: row.trashed,
        heading: None,
        body: Some(("companies.job_title", Said::plain(row.title))),
        requires: Some(row.company_id),
    });
    Box::pin(rows)
};

pub(super) const DEALS: Passages = |db, workspace, _| {
    let rows = sqlx::query!(
        r#"SELECT id AS "id!", name AS "name!", trashed_at IS NOT NULL AS "trashed!",
            false AS "earlier!", lost_note AS "note?"
        FROM deals WHERE workspace_id = $1
        UNION ALL
        SELECT d.id, d.name, d.trashed_at IS NOT NULL, true, e.lost_note
        FROM deal_endings e JOIN deals d ON d.workspace_id = e.workspace_id AND d.id = e.deal_id
        WHERE e.workspace_id = $1 AND e.lost_note IS NOT NULL"#,
        workspace
    )
    .fetch(db)
    .map_ok(|row| {
        let field = if row.earlier {
            "lost_before_note"
        } else {
            "lost_note"
        };
        Passage {
            id: row.id,
            name: row.name,
            trashed: row.trashed,
            heading: (!row.earlier).then_some("name"),
            body: row.note.map(|text| (field, Said::plain(text))),
            requires: None,
        }
    });
    Box::pin(rows)
};
