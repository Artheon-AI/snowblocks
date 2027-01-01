//! The mention belongs to the revision that introduced it. A move during one
//! stretch of writing, or an undo of its removal, revives that same occurrence.
use crate::platform::Failure;
use crate::records::{Change, Field};
use sqlx::PgConnection;
use uuid::Uuid;

/// Resolve guesses within the workspace. In particular, never probe the
/// accounts table or the global index of memberships for a supplied ID.
///
/// The note is held by now, and whoever erases holds the record first. So this waits for no record
/// that the note mentions already, or the two would wait for each other.
pub(super) async fn targets(
    db: &mut PgConnection,
    workspace: Uuid,
    note: Option<Uuid>,
    proposed: serde_json::Value,
    restoring: bool,
) -> Result<Vec<(String, Uuid)>, Failure> {
    let rows=sqlx::query!(
        r#"WITH wanted AS (
            SELECT * FROM jsonb_to_recordset($3) AS p(mention text,id uuid)
        ), fresh AS (
            SELECT p.* FROM wanted p WHERE NOT EXISTS (SELECT FROM notes n WHERE n.workspace_id=$1
                AND n.id=$2 AND n.mentions @> jsonb_build_array(to_jsonb(p)))
        ), local_members AS MATERIALIZED (
            SELECT id,account_id FROM memberships WHERE workspace_id=$1
                AND EXISTS (SELECT FROM wanted WHERE mention='member')
        ), named_companies AS (
            SELECT id FROM companies WHERE workspace_id=$1
                AND id IN (SELECT id FROM fresh WHERE mention='company') ORDER BY id FOR KEY SHARE
        ), named_contacts AS (
            SELECT id FROM contacts WHERE workspace_id=$1
                AND id IN (SELECT id FROM fresh WHERE mention='contact') ORDER BY id FOR KEY SHARE
        ), named_deals AS (
            SELECT id FROM deals WHERE workspace_id=$1
                AND id IN (SELECT id FROM fresh WHERE mention='deal') ORDER BY id FOR KEY SHARE
        ), named_members AS (
            SELECT account_id FROM memberships WHERE workspace_id=$1 AND id IN (
                SELECT m.id FROM local_members m JOIN wanted p ON p.mention='member' AND p.id=m.account_id)
            ORDER BY account_id FOR KEY SHARE
        )
        SELECT 'company' AS "kind!",id AS "target!" FROM named_companies
        UNION ALL SELECT 'contact',id FROM named_contacts
        UNION ALL SELECT 'deal',id FROM named_deals
        UNION ALL SELECT 'member',account_id FROM named_members
        -- A member who has left keeps their name on existing mentions.
        UNION ALL SELECT 'member',member_id FROM note_mentions
            WHERE workspace_id=$1 AND note_id=$2 AND member_id IS NOT NULL AND gone_at IS NULL
        -- A reference already on this document keeps its Removed label after erasure.
        UNION ALL SELECT p.mention,p.id FROM wanted p JOIN notes n ON n.workspace_id=$1 AND n.id=$2
            WHERE p.mention <> 'member' AND n.mentions @> jsonb_build_array(to_jsonb(p))
        -- What an undo puts back was checked when somebody wrote it. Whoever was erased or left
        -- since stays a mention.
        UNION ALL SELECT mention,id FROM wanted WHERE $4"#,
        workspace,note,proposed,restoring
    ).fetch_all(db).await?;
    Ok(rows.into_iter().map(|row| (row.kind, row.target)).collect())
}

pub(super) async fn remember(
    db: &mut PgConnection,
    workspace: Uuid,
    change: &Change<'_>,
) -> Result<(), Failure> {
    let field = Field::once("text");
    let names = |v: &serde_json::Value| v.as_str().is_some_and(|s| s.contains("@["));
    let ids: Vec<_> = change
        .says(&field)
        .filter(|(_, v)| names(v))
        .map(|(id, _)| id)
        .chain(
            change
                .turned(&field)
                .filter(|(_, was, now)| was.is_some_and(names) && !now.is_some_and(names))
                .map(|(id, _, _)| id),
        )
        .collect();
    if ids.is_empty() {
        return Ok(());
    }
    sqlx::query!(
        "WITH given AS (
            SELECT n.id AS note_id, p.mention AS kind, p.id, p.mention='member' AS member
            FROM notes n CROSS JOIN LATERAL jsonb_to_recordset(n.mentions) p(mention text,id uuid)
            WHERE n.workspace_id=$1 AND n.id=ANY($2) AND CASE p.mention
                WHEN 'company' THEN EXISTS (SELECT FROM companies WHERE workspace_id=$1 AND id=p.id)
                WHEN 'contact' THEN EXISTS (SELECT FROM contacts WHERE workspace_id=$1 AND id=p.id)
                WHEN 'deal' THEN EXISTS (SELECT FROM deals WHERE workspace_id=$1 AND id=p.id)
                ELSE true END
        ), gone AS (
            UPDATE note_mentions m SET gone_at=c.at, gone_in=$3 FROM record_changes c
            WHERE m.workspace_id=$1 AND m.note_id=ANY($2) AND m.gone_at IS NULL
                AND c.workspace_id=$1 AND c.revision=$3
                AND NOT EXISTS (SELECT FROM given g WHERE g.note_id=m.note_id
                    AND g.id=m.target AND g.member=m.is_member)
        ), missing AS (
            SELECT g.* FROM given g WHERE NOT EXISTS (SELECT FROM note_mentions m
                WHERE m.workspace_id=$1 AND m.note_id=g.note_id AND m.target=g.id
                    AND m.is_member=g.member AND m.gone_at IS NULL)
        ), back AS (
            UPDATE note_mentions m SET gone_at=NULL, gone_in=NULL FROM missing g
            WHERE m.workspace_id=$1 AND m.note_id=g.note_id AND m.target=g.id AND m.is_member=g.member
                AND m.revision=(SELECT old.revision FROM note_mentions old
                    JOIN changed_records cut ON cut.workspace_id=$1 AND cut.record_id=g.note_id
                        AND cut.revision=old.gone_in
                    JOIN changed_records now ON now.workspace_id=$1 AND now.record_id=g.note_id
                        AND now.revision=$3
                    WHERE old.workspace_id=$1 AND old.note_id=g.note_id AND old.target=g.id
                        AND old.is_member=g.member AND ($4 OR (cut.stretch>0 AND cut.stretch=now.stretch))
                    ORDER BY old.revision DESC LIMIT 1)
            RETURNING m.note_id,m.target,m.is_member
        )
        INSERT INTO note_mentions (workspace_id,note_id,company_id,contact_id,deal_id,member_id,revision)
        SELECT $1,g.note_id, CASE WHEN kind='company' THEN id END,CASE WHEN kind='contact' THEN id END,
            CASE WHEN kind='deal' THEN id END, CASE WHEN member THEN id END,$3
        FROM missing g WHERE NOT EXISTS (SELECT FROM back b WHERE b.note_id=g.note_id
            AND b.target=g.id AND b.is_member=g.member)",
        workspace,&ids,change.revision,change.takes_back
    ).execute(&mut *db).await?;
    super::about::refresh_timeline(db, workspace, "note", &ids).await
}
