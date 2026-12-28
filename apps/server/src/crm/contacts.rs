//! Contacts: the people that a company knows. `docs/adr/0021-fields-and-values.md` says what a
//! contact has.
use serde_json::{Value, json};
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, LOCATION, OWNER, SOURCE, STATUS, page, place, start};
use crate::records::{
    Cursor, Description, Field, Fields, Kind, LONGEST_NAME, Listed, Loaded, Pending, Row, Type,
    named, said,
};

const FIRST_NAME: Field = Field::once("first_name");
const LAST_NAME: Field = Field::once("last_name");
const EMAILS: &str = "emails";
const PHONES: &str = "phones";
const COMPANIES: &str = "companies";
/// The most values of a field that has several.
const MOST: usize = 20;

const FIELDS: &[Description] = &[
    Description::new("first_name", "First name", Type::line(LONGEST_NAME)),
    Description::new("last_name", "Last name", Type::line(LONGEST_NAME)),
    Description::new(COMPANIES, "Companies", Type::Link { kind: "company" }).several(MOST),
    Description::new("main_company", "Main company", Type::MainOf(COMPANIES)),
    Description::new(EMAILS, "Email addresses", Type::Email).several(MOST),
    Description::new("main_email", "Main email address", Type::MainOf(EMAILS)),
    Description::new(PHONES, "Phones", Type::Phone).several(MOST),
    Description::new("main_phone", "Main phone", Type::MainOf(PHONES)),
    Description::new("linkedin", "LinkedIn", Type::Profile { paths: &["in"] }),
    STATUS,
    OWNER,
    LOCATION,
    SOURCE,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

pub(super) struct Contacts;

impl Kind for Contacts {
    fn name(&self) -> &'static str {
        "contact"
    }

    fn fields(&self) -> &'static [Description] {
        FIELDS
    }

    /// Both names together are as long as one can be.
    fn settle(&self, _before: &Fields, after: &mut Fields) -> Vec<&'static str> {
        let long = self.title(after).chars().count() > LONGEST_NAME;
        long.then_some("name").into_iter().collect()
    }

    fn title(&self, fields: &Fields) -> String {
        let names = [said(fields, &FIRST_NAME), said(fields, &LAST_NAME)];
        names.join(" ").trim().to_owned()
    }

    fn lock<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            sqlx::query!(
                "SELECT id FROM contacts WHERE workspace_id = $1 AND id = ANY($2)
                ORDER BY id FOR NO KEY UPDATE",
                workspace,
                ids,
            )
            .fetch_all(db)
            .await?;
            Ok(())
        })
    }

    fn load<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, Vec<Loaded>> {
        Box::pin(async move {
            let rows = sqlx::query_scalar!(
                r#"SELECT contact_row(c) AS "row!: Json<Row>" FROM contacts c
                WHERE c.workspace_id = $1 AND c.id = ANY($2)"#,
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
            let ids: Vec<_> = records.iter().map(|one| one.id).collect();
            let rows: Value = records.iter().map(|one| one.columns(FIELDS)).collect();
            // An ID that somebody took in the same moment fails here. The operation is repeated
            // then, and hears that it is taken.
            sqlx::query!(
                "WITH given AS (SELECT * FROM jsonb_to_recordset($2)
                        AS g (id uuid, version bigint, first_name text, last_name text,
                            linkedin text, status uuid, source uuid, owner uuid, location text,
                            main_email text, main_phone text, main_company uuid, own jsonb,
                            added_by uuid, added_with text, trashed_at timestamptz)),
                    changed AS (UPDATE contacts c SET version = g.version,
                        first_name = coalesce(g.first_name, ''),
                        last_name = coalesce(g.last_name, ''),
                        linkedin = g.linkedin, status = g.status, source = g.source,
                        owner = g.owner, location = g.location, main_email = g.main_email,
                        main_phone = g.main_phone, main_company = g.main_company,
                        own = g.own, trashed_at = g.trashed_at
                    FROM given g WHERE c.workspace_id = $1 AND c.id = g.id AND g.version > 1)
                INSERT INTO contacts (workspace_id, id, version, first_name, last_name, linkedin,
                    status, source, owner, location, main_email, main_phone, main_company, own, added_by,
                    added_with)
                SELECT $1, g.id, g.version, coalesce(g.first_name, ''), coalesce(g.last_name, ''),
                    g.linkedin, g.status, g.source, g.owner, g.location, g.main_email, g.main_phone,
                    g.main_company, g.own, g.added_by, g.added_with
                FROM given g WHERE g.version = 1 ORDER BY g.id",
                workspace,
                rows,
            )
            .execute(&mut *db)
            .await?;
            let links = records.iter().flat_map(|one| {
                let links = one
                    .fields
                    .iter()
                    .filter(|(field, _)| field.name == COMPANIES);
                links.map(|(_, link)| {
                    json!({ "contact": one.id, "company": link["id"], "title": link["job_title"] })
                })
            });
            // Only the links that are new hold their company, see the migration.
            sqlx::query!(
                "WITH given AS (SELECT * FROM jsonb_to_recordset($3)
                        AS g (contact uuid, company uuid, title text)),
                    gone AS (DELETE FROM contact_companies l
                        WHERE l.workspace_id = $1 AND l.contact_id = ANY($2) AND NOT EXISTS
                            (SELECT FROM given g
                                WHERE g.contact = l.contact_id AND g.company = l.company_id))
                INSERT INTO contact_companies AS l (workspace_id, contact_id, company_id, job_title)
                SELECT $1, g.* FROM given g ORDER BY g.contact, g.company
                ON CONFLICT (workspace_id, contact_id, company_id) DO UPDATE
                    SET job_title = excluded.job_title
                    WHERE l.job_title IS DISTINCT FROM excluded.job_title",
                workspace,
                &ids,
                links.collect::<Value>(),
            )
            .execute(db)
            .await?;
            Ok(())
        })
    }

    fn list<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        from: Option<&'a Cursor>,
        limit: i64,
    ) -> Pending<'a, (Listed<Loaded>, i64)> {
        Box::pin(async move {
            let (name, id) = start(from)?;
            let found = sqlx::query!(
                r#"SELECT (SELECT count(*) FROM contacts c WHERE c.workspace_id = $1
                        AND c.trashed_at IS NULL) AS "count!",
                    ARRAY(SELECT contact_row(c) FROM contacts c
                        WHERE c.workspace_id = $1 AND c.trashed_at IS NULL AND (c.name IS NULL, coalesce(c.name, ''), c.id) > ($5, $2, $3)
                        ORDER BY c.name, c.id LIMIT $4) AS "rows!: Vec<Json<Row>>""#,
                workspace,
                name,
                id,
                limit + 1,
                from.is_some() && name.is_empty(),
            )
            .fetch_one(db)
            .await?;
            let rows = found.rows.into_iter().map(|Json(row)| row.loaded(FIELDS));
            let last = |last: &Loaded| (self.title(&last.fields), last.id);
            Ok((page(rows.collect(), limit, last), found.count))
        })
    }

    fn ids<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        from: Option<&'a Cursor>,
        limit: i64,
    ) -> Pending<'a, Listed<Uuid>> {
        Box::pin(async move {
            let (name, id) = start(from)?;
            let rows = sqlx::query!(
                r#"SELECT c.id, coalesce(c.name, '') AS "name!" FROM contacts c
                WHERE c.workspace_id = $1 AND c.trashed_at IS NULL AND (c.name IS NULL, coalesce(c.name, ''), c.id) > ($5, $2, $3)
                ORDER BY c.name, c.id LIMIT $4"#,
                workspace,
                name,
                id,
                limit + 1,
                from.is_some() && name.is_empty(),
            )
            .fetch_all(db)
            .await?;
            let listed = page(rows, limit, |last| (last.name.clone(), last.id));
            Ok(Listed {
                rows: listed.rows.into_iter().map(|row| row.id).collect(),
                next: listed.next,
            })
        })
    }

    fn trash<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        from: Option<(i64, Uuid)>,
        limit: i64,
    ) -> Pending<'a, (Vec<(i64, Uuid)>, i64)> {
        Box::pin(async move {
            let (at, id) = from.unzip();
            let found = sqlx::query!(
                r#"SELECT (SELECT count(*) FROM contacts c WHERE c.workspace_id = $1
                        AND c.trashed_at IS NOT NULL) AS "count!",
                    ARRAY(SELECT jsonb_build_array(
                            (extract(epoch FROM c.trashed_at) * 1000000)::bigint, c.id)
                        FROM contacts c WHERE c.workspace_id = $1 AND c.trashed_at IS NOT NULL
                            AND ($2::bigint IS NULL OR (c.trashed_at, c.id)
                                < ('epoch'::timestamptz + $2 * interval '1 microsecond', $3))
                        ORDER BY c.trashed_at DESC, c.id DESC
                        LIMIT $4) AS "rows!: Vec<Json<(i64, Uuid)>>""#,
                workspace,
                at,
                id,
                limit,
            )
            .fetch_one(db)
            .await?;
            let rows = found.rows.into_iter().map(|Json(row)| row);
            Ok((rows.collect(), found.count))
        })
    }

    fn erase<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            sqlx::query!(
                "DELETE FROM contacts WHERE workspace_id = $1 AND id = ANY($2)",
                workspace,
                ids,
            )
            .execute(db)
            .await?;
            Ok(())
        })
    }

    fn due<'a>(
        &'a self,
        db: &'a mut PgConnection,
        except: &'a [Uuid],
        limit: i64,
    ) -> Pending<'a, Vec<(Uuid, Uuid, String)>> {
        Box::pin(async move {
            let rows = sqlx::query!(
                r#"SELECT workspace_id, id, moment(trashed_at) AS "since!" FROM contacts
                WHERE trashed_at < now() - interval '30 days' AND workspace_id <> ALL($1)
                ORDER BY workspace_id, trashed_at LIMIT $2"#,
                except,
                limit,
            )
            .fetch_all(db)
            .await?;
            let rows = rows.into_iter();
            Ok(rows
                .map(|row| (row.workspace_id, row.id, row.since))
                .collect())
        })
    }

    fn linked_to<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        these: &'a [Uuid],
    ) -> Pending<'a, Vec<(Uuid, Uuid)>> {
        Box::pin(async move {
            let rows = sqlx::query!(
                "SELECT l.contact_id, l.company_id FROM contact_companies l
                JOIN contacts c ON c.workspace_id = l.workspace_id AND c.id = l.contact_id
                WHERE l.workspace_id = $1 AND l.company_id = ANY($2) AND c.trashed_at IS NULL",
                workspace,
                these,
            )
            .fetch_all(db)
            .await?;
            let rows = rows.into_iter();
            Ok(rows.map(|row| (row.contact_id, row.company_id)).collect())
        })
    }

    fn left_by<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        gone: &'a [Uuid],
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            // A new link waits for this one, and then finds no company.
            sqlx::query!(
                "SELECT id FROM companies WHERE workspace_id = $1 AND id = ANY($2)
                ORDER BY id FOR UPDATE",
                workspace,
                gone,
            )
            .fetch_all(&mut *db)
            .await?;
            Ok(sqlx::query_scalar!(
                "SELECT DISTINCT contact_id FROM contact_companies
                WHERE workspace_id = $1 AND company_id = ANY($2)",
                workspace,
                gone,
            )
            .fetch_all(db)
            .await?)
        })
    }

    fn let_go<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        these: &'a [Uuid],
        gone: &'a [Uuid],
    ) -> Pending<'a, Vec<(Uuid, Uuid)>> {
        Box::pin(async move {
            let rows = sqlx::query!(
                r#"UPDATE contacts c SET main_company = NULL FROM contacts before
                WHERE c.workspace_id = $1 AND c.id = ANY($2) AND c.main_company = ANY($3)
                    AND before.workspace_id = $1 AND before.id = c.id
                RETURNING c.id, before.main_company AS "was!""#,
                workspace,
                these,
                gone,
            )
            .fetch_all(db)
            .await?;
            Ok(rows.into_iter().map(|row| (row.id, row.was)).collect())
        })
    }

    /// Two people with one name at different companies are no duplicates.
    fn alike<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        these: &'a [Loaded],
        limit: i64,
    ) -> Pending<'a, Vec<(usize, Uuid)>> {
        Box::pin(async move {
            let rows = sqlx::query!(
                r#"SELECT g.at AS "at!", found.id AS "id!"
                FROM jsonb_to_recordset($2) AS g (at int, id uuid, name text, links uuid[])
                CROSS JOIN LATERAL (SELECT c.id FROM contacts c
                    WHERE c.workspace_id = $1 AND c.alike = alike(g.name) AND c.alike <> ''
                        AND c.id <> g.id AND (g.links = '{}'
                            OR NOT EXISTS (SELECT FROM contact_companies l
                                WHERE l.workspace_id = c.workspace_id AND l.contact_id = c.id)
                            OR EXISTS (SELECT FROM contact_companies l
                                WHERE l.workspace_id = c.workspace_id AND l.contact_id = c.id
                                    AND l.company_id = ANY(g.links)))
                    ORDER BY c.trashed_at IS NOT NULL, c.id LIMIT $3) found"#,
                workspace,
                named(self, these, COMPANIES),
                limit,
            )
            .fetch_all(db)
            .await?;
            Ok(rows
                .into_iter()
                .map(|row| (place(row.at), row.id))
                .collect())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn both_names_together_have_a_limit() {
        let named = |first: usize, last: usize| {
            Fields::from([
                (FIRST_NAME, "n".repeat(first).into()),
                (LAST_NAME, "l".repeat(last).into()),
            ])
        };
        let wrong = |mut fields| Contacts.settle(&Fields::new(), &mut fields);
        assert_eq!(wrong(named(99, 100)), [""; 0]);
        assert_eq!(wrong(named(100, 100)), ["name"]);
    }
}
