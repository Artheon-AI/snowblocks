//! Whom a deal is about: its company, and its contacts with what each of them does in it. What is
//! in the trash is not shown, and comes back with it.
use serde_json::{Value, json};
use sqlx::PgConnection;
use uuid::Uuid;

use crate::platform::Failure;
use crate::records::{All, Description, Elsewhere, Field, Loaded, Part, Says};

pub(super) const COMPANY: Field = Field::once("company");
pub(super) const CONTACTS: &str = "contacts";

const AT: &str = "LEFT JOIN companies m ON m.workspace_id = r.workspace_id
    AND m.id = r.company AND m.trashed_at IS NULL";
pub(super) const AT_COMPANY: Elsewhere = Elsewhere {
    joins: &[AT],
    value: "m.id",
    order: Some("m.name"),
    all: None,
    reads: Some("company"),
    of_few: None,
};
pub(super) const NAMES_COMPANY: Says = Says {
    joins: &[AT],
    sql: "m.id IN (SELECT k.id FROM companies k
        WHERE k.workspace_id = $1 AND k.search LIKE ? AND fold(k.name) LIKE ?)",
    word: None,
    ids: Some(
        "SELECT v.id FROM companies k JOIN deals v
            ON v.workspace_id = k.workspace_id AND v.company = k.id
        WHERE k.workspace_id = $1 AND k.search LIKE ?",
    ),
};

/// The first contact that is not in the trash, of all deals at once. To look for it deal by deal takes
/// several times as long.
const FIRST: &str = "LEFT JOIN (SELECT DISTINCT ON (v.deal_id) v.deal_id, k.id,
            coalesce(k.name, k.main_email) AS name, v.role
        FROM deal_contacts v
        JOIN contacts k ON k.workspace_id = v.workspace_id AND k.id = v.contact_id
        WHERE v.workspace_id = $1 AND k.trashed_at IS NULL
        ORDER BY v.deal_id, v.place, v.contact_id) f ON f.deal_id = r.id";
const EVERY: &str = "FROM deal_contacts v
    JOIN contacts k ON k.workspace_id = v.workspace_id AND k.id = v.contact_id
    WHERE v.workspace_id = r.workspace_id AND v.deal_id = r.id AND k.trashed_at IS NULL";
pub(super) const WITH: Elsewhere = Elsewhere {
    joins: &[FIRST],
    value: "f.id",
    order: Some("f.name"),
    all: Some(All {
        one: "v.contact_id",
        from: EVERY,
    }),
    reads: Some("contact"),
    of_few: None,
};
/// Whoever has no name is called by their address.
pub(super) const NAMES_CONTACT: Says = Says {
    joins: &[],
    sql: "r.id IN (SELECT v.deal_id FROM contacts k JOIN deal_contacts v
            ON v.workspace_id = k.workspace_id AND v.contact_id = k.id
        WHERE k.workspace_id = $1 AND k.trashed_at IS NULL AND k.search LIKE ?
            AND fold(coalesce(k.name, k.main_email)) LIKE ?)",
    word: None,
    ids: Some(
        "SELECT v.deal_id FROM contacts k JOIN deal_contacts v
            ON v.workspace_id = k.workspace_id AND v.contact_id = k.id
        WHERE k.workspace_id = $1 AND k.search LIKE ?",
    ),
};
pub(super) const ROLE: &[Part] = &[Part {
    is: Description::choice_of("role", "contacts.role", "Role").elsewhere(Elsewhere {
        value: "f.role",
        order: None,
        all: Some(All {
            one: "v.role",
            from: EVERY,
        }),
        ..WITH
    }),
    add: "Add a role",
    reads: "{record}, {part}",
}];

/// Write the contacts of these deals. Only the links that are new hold their contact.
pub(super) async fn write(
    db: &mut PgConnection,
    workspace: Uuid,
    records: &[&Loaded],
) -> Result<(), Failure> {
    let ids: Vec<_> = records.iter().map(|one| one.id).collect();
    let links = records.iter().flat_map(|one| {
        let links = one.fields.iter().filter(|(of, _)| of.name == CONTACTS);
        links.map(|(_, link)| {
            json!({ "deal": one.id, "contact": link["id"], "role": link["role"],
                "place": link["place"] })
        })
    });
    sqlx::query!(
        "WITH given AS (SELECT * FROM jsonb_to_recordset($3)
                AS g (deal uuid, contact uuid, role uuid, place integer)),
            gone AS (DELETE FROM deal_contacts l
                WHERE l.workspace_id = $1 AND l.deal_id = ANY($2) AND NOT EXISTS
                    (SELECT FROM given g WHERE g.deal = l.deal_id AND g.contact = l.contact_id))
        INSERT INTO deal_contacts AS l (workspace_id, deal_id, contact_id, role, place)
        SELECT $1, g.* FROM given g ORDER BY g.deal, g.contact
        ON CONFLICT (workspace_id, deal_id, contact_id) DO UPDATE
            SET role = excluded.role, place = excluded.place
            WHERE (l.role, l.place) IS DISTINCT FROM (excluded.role, excluded.place)",
        workspace,
        &ids,
        links.collect::<Value>(),
    )
    .execute(db)
    .await?;
    Ok(())
}

pub(super) async fn linked_to(
    db: &mut PgConnection,
    workspace: Uuid,
    these: &[Uuid],
) -> Result<Vec<(Uuid, Uuid)>, Failure> {
    let rows = sqlx::query!(
        r#"SELECT d.id AS "deal!", d.company AS "to!" FROM deals d
            WHERE d.workspace_id = $1 AND d.company = ANY($2) AND d.trashed_at IS NULL
        UNION ALL SELECT l.deal_id, l.contact_id FROM deal_contacts l
            JOIN deals d ON d.workspace_id = l.workspace_id AND d.id = l.deal_id
            WHERE l.workspace_id = $1 AND l.contact_id = ANY($2) AND d.trashed_at IS NULL"#,
        workspace,
        these,
    )
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|row| (row.deal, row.to)).collect())
}

/// How many open deals are about this company or contact.
pub(super) async fn open_with(
    db: &mut PgConnection,
    workspace: Uuid,
    this: Uuid,
) -> Result<i64, Failure> {
    let all = sqlx::query_scalar!(
        r#"SELECT count(*) AS "count!" FROM deals d
        WHERE d.workspace_id = $1 AND d.closed IS NULL AND d.trashed_at IS NULL
            AND (d.company = $2 OR d.id IN (SELECT l.deal_id FROM deal_contacts l
                WHERE l.workspace_id = $1 AND l.contact_id = $2))"#,
        workspace,
        this,
    );
    Ok(all.fetch_one(db).await?)
}

pub(super) async fn left_by(
    db: &mut PgConnection,
    workspace: Uuid,
    gone: &[Uuid],
) -> Result<Vec<Uuid>, Failure> {
    // A new link waits for these, and then finds nobody.
    sqlx::query!(
        "SELECT id FROM companies WHERE workspace_id = $1 AND id = ANY($2) ORDER BY id FOR UPDATE",
        workspace,
        gone,
    )
    .fetch_all(&mut *db)
    .await?;
    sqlx::query!(
        "SELECT id FROM contacts WHERE workspace_id = $1 AND id = ANY($2) ORDER BY id FOR UPDATE",
        workspace,
        gone,
    )
    .fetch_all(&mut *db)
    .await?;
    Ok(sqlx::query_scalar!(
        r#"SELECT d.id AS "deal!" FROM deals d
            WHERE d.workspace_id = $1 AND d.company = ANY($2)
        UNION SELECT l.deal_id FROM deal_contacts l
            WHERE l.workspace_id = $1 AND l.contact_id = ANY($2)"#,
        workspace,
        gone,
    )
    .fetch_all(db)
    .await?)
}

/// A deal says in its history that it lost somebody, because it may be about nobody from then on.
pub(super) async fn let_go(
    db: &mut PgConnection,
    workspace: Uuid,
    these: &[Uuid],
    gone: &[Uuid],
) -> Result<Vec<(Uuid, Field, Value)>, Failure> {
    let companies = sqlx::query!(
        r#"UPDATE deals d SET company = NULL FROM deals before
        WHERE d.workspace_id = $1 AND d.id = ANY($2) AND d.company = ANY($3)
            AND before.workspace_id = $1 AND before.id = d.id
        RETURNING d.id, before.company AS "was!""#,
        workspace,
        these,
        gone,
    )
    .fetch_all(&mut *db)
    .await?;
    let contacts = sqlx::query!(
        "DELETE FROM deal_contacts
        WHERE workspace_id = $1 AND deal_id = ANY($2) AND contact_id = ANY($3)
        RETURNING deal_id, contact_id, role, place",
        workspace,
        these,
        gone,
    )
    .fetch_all(db)
    .await?;
    let companies = companies.into_iter();
    let companies = companies.map(|row| (row.id, COMPANY, json!({ "id": row.was })));
    let contacts = contacts.into_iter().map(|row| {
        let mut link = json!({ "id": row.contact_id, "place": row.place });
        if let Some(role) = row.role {
            link["role"] = json!(role);
        }
        let field = Field {
            name: CONTACTS.into(),
            key: row.contact_id.to_string(),
        };
        (row.deal_id, field, link)
    });
    Ok(companies.chain(contacts).collect())
}

/// A link that somebody took away is only in the history. An undo that did so says it there as well.
pub(super) async fn once_about(
    db: &mut PgConnection,
    workspace: Uuid,
    people: &[Uuid],
) -> Result<Vec<(Uuid, Uuid)>, Failure> {
    let people_as_text: Vec<_> = people.iter().map(Uuid::to_string).collect();
    let rows = sqlx::query!(
        r#"SELECT l.deal_id AS "deal!", l.contact_id AS "contact!" FROM deal_contacts l
            WHERE l.workspace_id = $1 AND l.contact_id = ANY($2)
        UNION SELECT r.record_id, (f.said->'before'->>'id')::uuid
            FROM changed_records r CROSS JOIN LATERAL jsonb_array_elements(r.fields) f (said)
            WHERE r.workspace_id = $1 AND r.kind = 'deal'
                -- An index has only these.
                AND r.fields @> '[{"field": "contacts"}]' AND f.said->>'field' = 'contacts'
                AND f.said->'before'->>'id' = ANY($3)"#,
        workspace,
        people,
        &people_as_text,
    )
    .fetch_all(db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|row| (row.deal, row.contact))
        .collect())
}
