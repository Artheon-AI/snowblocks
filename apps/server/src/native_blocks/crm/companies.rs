//! Companies: where the contacts work. `docs/adr/0021-fields-and-values.md` says what a company
//! has, and `docs/adr/0020-who-somebody-is.md` how it is found.
use std::iter;

use serde_json::{Map, Value, json};
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::deals::{OF_COMPANIES, OPEN_OF_COMPANY, still_customers};
use super::{ADDED_BY, ADDED_WITH, CREATED, LOCATION, OWNER, SOURCE, STATUS, place};
use crate::records::{
    Adds, All, Around, Description, Elsewhere, Field, Fields, Kind, LONGEST_NAME, List, Loaded,
    Pending, Plain, Row, Says, Table, Type, Undoing, name_of_domain, named, said,
};

const NAME: Field = Field::once("name");
const WEBSITE: Field = Field::once("website");
const DOMAINS: &str = "domains";
const EMAILS: &str = "emails";
/// The most values of a field that has several.
const MOST: usize = 20;

const LINKEDIN: Type = Type::Profile {
    paths: &["company", "school", "showcase"],
};

// No value of a company is the main one, so the first key counts in the order.
const DOMAINS_IN: Elsewhere = Elsewhere::several(
    "(SELECT min(v.key) FROM identities v WHERE v.workspace_id = r.workspace_id
        AND v.company_id = r.id AND v.type = 'domain')",
    All {
        one: "v.key",
        from: "FROM identities v WHERE v.workspace_id = r.workspace_id
            AND v.company_id = r.id AND v.type = 'domain'",
    },
);
const EMAILS_IN: Elsewhere = Elsewhere::several(
    "(SELECT min(v.key) FROM identities v WHERE v.workspace_id = r.workspace_id
        AND v.company_id = r.id AND v.type = 'email')",
    All {
        one: "v.key",
        from: "FROM identities v WHERE v.workspace_id = r.workspace_id
            AND v.company_id = r.id AND v.type = 'email'",
    },
);
const PHONES_IN: Elsewhere = Elsewhere::several(
    "(SELECT min(v.key) FROM phones v WHERE v.workspace_id = r.workspace_id
        AND v.company_id = r.id)",
    All {
        one: "v.key",
        from: "FROM phones v WHERE v.workspace_id = r.workspace_id AND v.company_id = r.id",
    },
);

const FIELDS: &[Description] = &[
    Description::new("name", "Name", Type::line(LONGEST_NAME))
        .needed()
        .searched(),
    STATUS,
    OWNER,
    Description::new(
        "description",
        "Description",
        Type::Text {
            longest: 5000,
            lines: true,
        },
    ),
    Description::new("website", "Website", Type::Website),
    Description::new(DOMAINS, "Domains", Type::Domain)
        .several(MOST)
        .elsewhere(DOMAINS_IN)
        .says(Says {
            joins: &[],
            sql: "r.search LIKE ? AND (SELECT fold(v.written) FROM identities v
                WHERE v.workspace_id = r.workspace_id AND v.company_id = r.id AND v.type = 'domain'
                ORDER BY v.key LIMIT 1) LIKE ?",
            word: None,
            ids: None,
        }),
    Description::choice("industry", "Industry"),
    Description::new("employees", "Employees", Type::Count),
    LOCATION,
    Description::new(EMAILS, "Email addresses", Type::Email)
        .several(MOST)
        .elsewhere(EMAILS_IN)
        .says(Says {
            joins: &[],
            sql: "r.search LIKE ? AND (SELECT fold(v.written) FROM identities v
                WHERE v.workspace_id = r.workspace_id AND v.company_id = r.id AND v.type = 'email'
                ORDER BY v.key LIMIT 1) LIKE ?",
            word: None,
            ids: None,
        }),
    Description::new("phones", "Phones", Type::Phone)
        .several(MOST)
        .elsewhere(PHONES_IN),
    Description::new("linkedin", "LinkedIn", LINKEDIN),
    SOURCE,
    OPEN_OF_COMPANY,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

pub(super) struct Companies;

/// What a company has from the contact that it was added with: the owner and the status, which the
/// contact shows from then on.
fn same(by: &Fields) -> impl Iterator<Item = (Field, Value)> {
    let same = ["owner", "status"].map(Field::once).into_iter();
    let same = same.filter_map(|field| by.get_key_value(&field));
    same.map(|(field, value)| (field.clone(), value.clone()))
}

impl Kind for Companies {
    crate::records::assigned!("companies", "owner");

    fn passages(&self) -> Option<crate::records::Passages> {
        Some(super::passages::COMPANIES)
    }

    fn name(&self) -> &'static str {
        "company"
    }

    fn table(&self) -> Table {
        Table {
            name: "companies",
            row: "company_row",
            beside: &[],
            called: None,
            at_name: &[],
        }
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
            &Plain {
                name: "industry",
                least: 0,
                keep: None,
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
            Ok(sqlx::query_scalar!("SELECT id FROM companies WHERE workspace_id=$1
            AND (($2='source' AND source=$3) OR ($2='status' AND status=$3) OR ($2='industry' AND industry=$3)) ORDER BY id",
                workspace,list,option).fetch_all(db).await?)
        })
    }

    crate::records::own_fields!("companies", ["Phone"]);

    fn fields(&self) -> &'static [Description] {
        FIELDS
    }

    /// Somebody who has only the website gets the name in it.
    fn settle(
        &self,
        _around: &Around<'_>,
        before: &Fields,
        after: &mut Fields,
    ) -> Vec<&'static str> {
        let mut domains = after.iter().filter(|(field, _)| field.name == DOMAINS);
        let domain = domains.find_map(|(_, domain)| domain.as_str());
        let name = domain.filter(|_| before.is_empty() && !after.contains_key(&NAME));
        if let Some(name) = name.map(name_of_domain) {
            after.insert(NAME, name.into());
        }
        Vec::new()
    }

    fn title(&self, fields: &Fields) -> String {
        said(fields, &NAME).to_owned()
    }

    fn adds(&self) -> Option<Adds> {
        Some(OF_COMPANIES)
    }

    fn still_so<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        undoing: &'a Undoing<'a>,
    ) -> Pending<'a, Vec<(Uuid, Field)>> {
        Box::pin(async move {
            let still = still_customers(db, workspace, undoing).await?.into_iter();
            Ok(still.map(|id| (id, Field::once("status"))).collect())
        })
    }

    fn lock<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            sqlx::query!(
                "SELECT id FROM companies WHERE workspace_id = $1 AND id = ANY($2)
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
                r#"SELECT row AS "row!: Json<Row>" FROM companies c CROSS JOIN LATERAL company_row(c) row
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
            let rows: Value = records.iter().map(|one| one.columns(FIELDS)).collect();
            sqlx::query!(
                "WITH given AS (SELECT * FROM jsonb_to_recordset($2)
                        AS g (id uuid, version bigint, name text, website text, linkedin text,
                            status uuid, industry uuid, source uuid, owner uuid, description text,
                            location text, employees bigint, own jsonb, added_by uuid, added_with text,
                            trashed_at timestamptz, search text)),
                    changed AS (UPDATE companies c SET version = g.version, name = g.name,
                        website = g.website, linkedin = g.linkedin, status = g.status,
                        industry = g.industry, source = g.source, owner = g.owner,
                        description = g.description, location = g.location,
                        employees = g.employees, own = g.own, trashed_at = g.trashed_at,
                        search = fold(g.search)
                    FROM given g WHERE c.workspace_id = $1 AND c.id = g.id AND g.version > 1)
                INSERT INTO companies (workspace_id, id, version, name, website, linkedin, status,
                    industry, source, owner, description, location, employees, own, added_by,
                    added_with, search)
                SELECT $1, g.id, g.version, g.name, g.website, g.linkedin, g.status, g.industry, g.source,
                    g.owner, g.description, g.location, g.employees, g.own, g.added_by, g.added_with,
                    fold(g.search)
                FROM given g WHERE g.version = 1 ORDER BY g.id",
                workspace,
                rows,
            )
            .execute(db)
            .await?;
            Ok(())
        })
    }

    fn gathers_entries(&self) -> bool {
        true
    }

    fn joined<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        id: Uuid,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            Ok(sqlx::query_scalar!(
                r#"SELECT l.contact_id AS "id!" FROM contact_companies l
                    JOIN contacts c ON c.workspace_id = l.workspace_id AND c.id = l.contact_id
                    WHERE l.workspace_id = $1 AND l.company_id = $2 AND c.trashed_at IS NULL
                UNION ALL SELECT id FROM deals WHERE workspace_id = $1 AND company = $2 AND trashed_at IS NULL"#,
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
                "DELETE FROM companies WHERE workspace_id = $1 AND id = ANY($2)",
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
                r#"SELECT workspace_id, id, moment(trashed_at) AS "since!" FROM companies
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

    fn close<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        name: &'a str,
        limit: i64,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            Ok(sqlx::query_scalar!(
                "SELECT c.id FROM companies c CROSS JOIN LATERAL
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
                FROM jsonb_to_recordset($2) AS g (at int, id uuid, name text)
                CROSS JOIN LATERAL (SELECT c.id FROM companies c
                    WHERE c.workspace_id = $1 AND c.alike = alike(g.name) AND c.alike <> ''
                        AND c.id <> g.id
                    ORDER BY c.trashed_at IS NOT NULL, lower(c.name) <> lower(g.name), c.id
                    LIMIT $3) found"#,
                workspace,
                named(self, these, ""),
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

    fn called(&self, text: &str, by: &Fields) -> Option<Map<String, Value>> {
        let same = same(by).map(|(field, value)| (field.name.to_string(), value));
        let name = ("name".to_owned(), json!(text));
        Some(iter::once(name).chain(same).collect())
    }

    fn brought(&self, domain: &str, by: &Fields) -> Option<Fields> {
        let own = [
            (NAME, name_of_domain(domain).into()),
            (WEBSITE, domain.into()),
        ];
        Some(own.into_iter().chain(same(by)).collect())
    }

    fn is_brought<'a>(&'a self, db: &'a mut PgConnection, workspace: Uuid) -> Pending<'a, bool> {
        Box::pin(async move {
            let off = sqlx::query_scalar!(
                r#"SELECT EXISTS (SELECT FROM crm_settings
                    WHERE workspace_id = $1 AND NOT creates_companies) AS "off!""#,
                workspace,
            )
            .fetch_one(db)
            .await?;
            Ok(!off)
        })
    }
}
