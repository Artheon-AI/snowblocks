//! Contacts: the people that a company knows. `docs/adr/0021-fields-and-values.md` says what a
//! contact has.
use serde_json::{Map, Value, json};
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::deals::OPEN_OF_CONTACT;
use super::{ADDED_BY, ADDED_WITH, CREATED, LOCATION, OWNER, SOURCE, STATUS, place};
use crate::records::{
    All, Around, Beside, Description, Elsewhere, Field, Fields, Kind, LONGEST_NAME, Link, List,
    Loaded, Part, Pending, Person, Plain, Row, Says, Table, Type, named, said,
};

const FIRST_NAME: Field = Field::once("first_name");
const LAST_NAME: Field = Field::once("last_name");
const EMAILS: &str = "emails";
const PHONES: &str = "phones";
const COMPANIES: &str = "companies";
/// The most values of a field that has several.
const MOST: usize = 20;

/// The main company, as long as it is not in the trash. A page says the same.
const MAIN: &str = "LEFT JOIN companies m ON m.workspace_id = r.workspace_id
    AND m.id = r.main_company AND m.trashed_at IS NULL";
const TITLE: &str = "LEFT JOIN contact_companies t ON t.workspace_id = r.workspace_id
    AND t.contact_id = r.id AND t.company_id = m.id";
/// Every company that is not in the trash.
const WORKS_AT: &str = "FROM contact_companies v
    JOIN companies k ON k.workspace_id = v.workspace_id AND k.id = v.company_id
    WHERE v.workspace_id = r.workspace_id AND v.contact_id = r.id AND k.trashed_at IS NULL";
const MAIN_COMPANY: Elsewhere = Elsewhere {
    joins: &[MAIN],
    value: "m.id",
    order: Some("m.name"),
    all: None,
    reads: Some("company"),
    of_few: None,
};
const AT_MAIN_COMPANY: Says = Says {
    joins: &[MAIN],
    sql: "m.id IN (SELECT k.id FROM companies k
        WHERE k.workspace_id = $1 AND k.search LIKE ? AND fold(k.name) LIKE ?)",
    word: None,
    ids: Some(
        "SELECT v.contact_id FROM companies k JOIN contact_companies v
            ON v.workspace_id = k.workspace_id AND v.company_id = k.id
        WHERE k.workspace_id = $1 AND k.search LIKE ?",
    ),
};
/// The key of an address is what somebody wrote in small letters, unless its domain has others than
/// those from a to z.
const MAIN_EMAIL: Says = Says {
    joins: &[],
    sql: "r.search LIKE ? AND CASE WHEN r.main_email LIKE '%xn--%' THEN (SELECT fold(v.written)
            FROM identities v WHERE v.workspace_id = r.workspace_id AND v.contact_id = r.id
            AND v.type = 'email' AND v.key = r.main_email)
        ELSE r.main_email END LIKE ?",
    word: Some(
        "CASE WHEN r.main_email LIKE '%xn--%' THEN (SELECT fold(v.written)
            FROM identities v WHERE v.workspace_id = r.workspace_id AND v.contact_id = r.id
            AND v.type = 'email' AND v.key = r.main_email)
        ELSE r.main_email END LIKE ?",
    ),
    ids: None,
};
/// Whoever has no name is called by their address. `alike` is the name as `fold` makes it, with
/// spaces for everything between its letters and digits.
const CALLED: Says = Says {
    joins: &[],
    sql: "r.search LIKE ? AND CASE WHEN r.name IS NOT NULL THEN fold(r.name)
        WHEN r.main_email LIKE '%xn--%' THEN (SELECT fold(v.written)
            FROM identities v WHERE v.workspace_id = r.workspace_id AND v.contact_id = r.id
            AND v.type = 'email' AND v.key = r.main_email)
        ELSE r.main_email END LIKE ?",
    word: Some(
        "CASE WHEN r.name IS NOT NULL THEN r.alike
        WHEN r.main_email LIKE '%xn--%' THEN (SELECT fold(v.written)
            FROM identities v WHERE v.workspace_id = r.workspace_id AND v.contact_id = r.id
            AND v.type = 'email' AND v.key = r.main_email)
        ELSE r.main_email END LIKE ?",
    ),
    ids: None,
};
/// Whoever has a company has its status.
const SHOWN_STATUS: Elsewhere = Elsewhere {
    value: "coalesce(m.status, r.status)",
    order: None,
    ..MAIN_COMPANY
};

/// What a contact has at each company.
const AT_COMPANY: &[Part] = &[Part {
    is: Description::new("companies.job_title", "Job title", Type::line(LONGEST_NAME))
        .several(MOST)
        .elsewhere(Elsewhere {
            joins: &[MAIN, TITLE],
            value: "t.job_title",
            order: None,
            all: Some(All {
                one: "v.job_title",
                from: WORKS_AT,
            }),
            reads: Some("company"),
            of_few: None,
        })
        .says(Says {
            joins: &[MAIN],
            // PostgreSQL works out the titles once. It takes long for a row without a company.
            sql: "m.id IS NOT NULL AND (r.id, m.id) IN (SELECT v.contact_id, v.company_id
                    FROM contact_companies v WHERE v.workspace_id = $1
                        AND v.job_title IS NOT NULL AND fold(v.job_title) LIKE ?)",
            word: None,
            ids: Some(
                "SELECT v.contact_id FROM contact_companies v
                    WHERE v.workspace_id = $1 AND v.job_title IS NOT NULL
                        AND fold(v.job_title) LIKE ?",
            ),
        }),
    add: "Add a job title",
    reads: "{part} at {record}",
}];

const FIELDS: &[Description] = &[
    Description::new("first_name", "First name", Type::line(LONGEST_NAME))
        .searched()
        .elsewhere(Elsewhere::value("nullif(r.first_name, '')")),
    Description::new("last_name", "Last name", Type::line(LONGEST_NAME))
        .searched()
        .elsewhere(Elsewhere::value("nullif(r.last_name, '')")),
    Description::new(
        COMPANIES,
        "Companies",
        Type::Link(Link::to("company", AT_COMPANY).adds("new_company")),
    )
    .several(MOST)
    .elsewhere(Elsewhere {
        all: Some(All {
            one: "v.company_id",
            from: WORKS_AT,
        }),
        ..MAIN_COMPANY
    })
    .says(AT_MAIN_COMPANY),
    Description::new("main_company", "Main company", Type::MainOf(COMPANIES))
        .elsewhere(MAIN_COMPANY)
        .says(AT_MAIN_COMPANY),
    Description::new(EMAILS, "Email addresses", Type::Email)
        .several(MOST)
        .elsewhere(Elsewhere::several(
            "r.main_email",
            All {
                one: "v.key",
                from: "FROM identities v WHERE v.workspace_id = r.workspace_id
                    AND v.contact_id = r.id AND v.type = 'email'",
            },
        ))
        .says(MAIN_EMAIL),
    Description::new("main_email", "Main email address", Type::MainOf(EMAILS)).says(MAIN_EMAIL),
    Description::new(PHONES, "Phones", Type::Phone)
        .several(MOST)
        .elsewhere(Elsewhere::several(
            "r.main_phone",
            All {
                one: "v.key",
                from: "FROM phones v WHERE v.workspace_id = r.workspace_id AND v.contact_id = r.id",
            },
        )),
    Description::new("main_phone", "Main phone", Type::MainOf(PHONES)),
    Description::new("linkedin", "LinkedIn", Type::Profile { paths: &["in"] }),
    STATUS.elsewhere(SHOWN_STATUS),
    OWNER,
    LOCATION,
    SOURCE,
    OPEN_OF_CONTACT,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

pub(super) struct Contacts;

impl Kind for Contacts {
    crate::records::assigned!("contacts", "owner");

    fn passages(&self) -> Option<crate::records::Passages> {
        Some(super::passages::CONTACTS)
    }

    fn name(&self) -> &'static str {
        "contact"
    }

    fn inherited(&self, field: &str) -> Option<(&'static str, Field)> {
        (field == "status").then_some(("company", Field::once("main_company")))
    }

    fn paths(&self) -> &'static [crate::records::Path] {
        &[crate::records::Path {
            name: "company",
            kind: &super::companies::Companies,
            local: "r.main_company",
            many: None,
        }]
    }

    fn table(&self) -> Table {
        Table {
            name: "contacts",
            row: "contact_row",
            beside: &[Beside {
                kind: "company",
                ids: "SELECT l.contact_id FROM contact_companies l
                    JOIN companies k ON k.workspace_id = l.workspace_id AND k.id = l.company_id
                    WHERE l.workspace_id = $1 AND k.trashed_at IS NULL AND ",
                search: "k.search",
            }],
            called: Some(CALLED),
            at_name: &[],
        }
    }

    fn goes_by(&self) -> &'static str {
        "coalesce(r.name, r.main_email, r.main_phone)"
    }

    fn lists(&self) -> &'static [&'static dyn List] {
        &[
            &Plain {
                name: "source",
                least: 0,
                keep: None,
            },
            &Plain {
                name: "status",
                least: 1,
                keep: Some("customer"),
            },
        ]
    }

    fn having<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        list: &'a str,
        option: Uuid,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            Ok(sqlx::query_scalar!(
                "SELECT id FROM contacts WHERE workspace_id=$1
            AND (($2='source' AND source=$3) OR ($2='status' AND status=$3)) ORDER BY id",
                workspace,
                list,
                option
            )
            .fetch_all(db)
            .await?)
        })
    }

    crate::records::own_fields!("contacts", ["Name", "Email", "Phone", "Company"]);

    fn fields(&self) -> &'static [Description] {
        FIELDS
    }

    /// Both names together are as long as one can be. A new one has a name or an address, or nobody
    /// would know who it is.
    fn settle(
        &self,
        _around: &Around<'_>,
        before: &Fields,
        after: &mut Fields,
    ) -> Vec<&'static str> {
        let name = self.title(after);
        let known = !before.is_empty()
            || !name.is_empty()
            || after.keys().any(|field| field.name == EMAILS);
        let wrong = !known || name.chars().count() > LONGEST_NAME;
        wrong.then_some("name").into_iter().collect()
    }

    fn title(&self, fields: &Fields) -> String {
        let names = [said(fields, &FIRST_NAME), said(fields, &LAST_NAME)];
        names.join(" ").trim().to_owned()
    }

    fn person(&self) -> Option<Person> {
        Some(Person {
            first: FIRST_NAME,
            last: LAST_NAME,
            kept_by_entries: "A note, a task or a file is about them since.",
            instead: "Removed contact",
        })
    }

    /// An address is who they are, and of a name the first word is the first name.
    fn called(&self, text: &str, _by: &Fields) -> Option<Map<String, Value>> {
        let says = if text.contains('@') {
            json!({ EMAILS: [text] })
        } else {
            let (first, last) = text.split_once(char::is_whitespace).unwrap_or((text, ""));
            json!({ "first_name": first, "last_name": last })
        };
        says.as_object().cloned()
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
                r#"SELECT row AS "row!: Json<Row>" FROM contacts c CROSS JOIN LATERAL contact_row(c) row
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
                            added_by uuid, added_with text, trashed_at timestamptz, search text)),
                    changed AS (UPDATE contacts c SET version = g.version,
                        first_name = coalesce(g.first_name, ''),
                        last_name = coalesce(g.last_name, ''),
                        linkedin = g.linkedin, status = g.status, source = g.source,
                        owner = g.owner, location = g.location, main_email = g.main_email,
                        main_phone = g.main_phone, main_company = g.main_company,
                        own = g.own, trashed_at = g.trashed_at, search = fold(g.search)
                    FROM given g WHERE c.workspace_id = $1 AND c.id = g.id AND g.version > 1)
                INSERT INTO contacts (workspace_id, id, version, first_name, last_name, linkedin,
                    status, source, owner, location, main_email, main_phone, main_company, own, added_by,
                    added_with, search)
                SELECT $1, g.id, g.version, coalesce(g.first_name, ''), coalesce(g.last_name, ''),
                    g.linkedin, g.status, g.source, g.owner, g.location, g.main_email, g.main_phone,
                    g.main_company, g.own, g.added_by, g.added_with,
                    fold(g.search)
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

    fn joined<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        id: Uuid,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            Ok(sqlx::query_scalar!(
                "SELECT deal_id FROM deal_contacts WHERE workspace_id = $1 AND contact_id = $2",
                workspace,
                id,
            )
            .fetch_all(db)
            .await?)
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
                "WITH revoked AS (DELETE FROM file_passes WHERE workspace_id=$1 AND digest IN
                    (SELECT digest FROM file_pass_about WHERE workspace_id=$1 AND contact_id=ANY($2)))
                DELETE FROM contacts WHERE workspace_id = $1 AND id = ANY($2)",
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

    fn goes_on_without<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        this: Uuid,
    ) -> Pending<'a, i64> {
        Box::pin(async move {
            let all = sqlx::query_scalar!(
                r#"SELECT count(*) AS "count!" FROM contact_companies l
                JOIN contacts c ON c.workspace_id = l.workspace_id AND c.id = l.contact_id
                WHERE l.workspace_id = $1 AND l.company_id = $2 AND c.trashed_at IS NULL"#,
                workspace,
                this,
            );
            Ok(all.fetch_one(db).await?)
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
    ) -> Pending<'a, Vec<(Uuid, Field, Value)>> {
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
            let said = rows.into_iter().map(|row| {
                let was = row.was.to_string().into();
                (row.id, Field::once("main_company"), was)
            });
            Ok(said.collect())
        })
    }

    fn close<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        name: &'a str,
        limit: i64,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            Ok(sqlx::query_scalar!(
                "SELECT c.id FROM contacts c CROSS JOIN LATERAL
                    (SELECT similarity(fold(c.name), fold($2)) AS much) s
                WHERE c.workspace_id = $1 AND c.trashed_at IS NULL AND s.much > 0.25
                ORDER BY s.much DESC, c.name, c.id LIMIT $3",
                workspace,
                name,
                limit,
            )
            .fetch_all(db)
            .await?)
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
                    WHERE c.workspace_id = $1 AND c.alike = plain(g.name) AND c.alike <> ''
                        AND c.id <> g.id AND (g.links = '{}'
                            OR NOT EXISTS (SELECT FROM contact_companies l
                                WHERE l.workspace_id = c.workspace_id AND l.contact_id = c.id)
                            OR EXISTS (SELECT FROM contact_companies l
                                WHERE l.workspace_id = c.workspace_id AND l.contact_id = c.id
                                    AND l.company_id = ANY(g.links)))
                    ORDER BY c.trashed_at IS NOT NULL, lower(c.name) <> lower(g.name), c.id
                    LIMIT $3) found"#,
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
        let around = Around::alone(FIELDS);
        let wrong = |mut fields| Contacts.settle(&around, &Fields::new(), &mut fields);
        assert_eq!(wrong(named(99, 100)), [""; 0]);
        assert_eq!(wrong(named(100, 100)), ["name"]);
    }
}
