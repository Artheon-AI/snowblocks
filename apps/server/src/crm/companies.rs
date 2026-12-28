//! Companies: where the contacts work. `docs/adr/0021-fields-and-values.md` says what a company
//! has, and `docs/adr/0020-who-somebody-is.md` how it is found.
use serde_json::Value;
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use super::{ADDED_BY, ADDED_WITH, CREATED, LOCATION, OWNER, SOURCE, STATUS, page, place, start};
use crate::records::{
    Cursor, Description, Field, Fields, Kind, LONGEST_NAME, Listed, Loaded, Pending, Row, Type,
    name_of_domain, named, said,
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

const FIELDS: &[Description] = &[
    Description::new("name", "Name", Type::line(LONGEST_NAME)).needed(),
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
    Description::new(DOMAINS, "Domains", Type::Domain).several(MOST),
    Description::choice("industry", "Industry"),
    Description::new("employees", "Employees", Type::Count),
    LOCATION,
    Description::new(EMAILS, "Email addresses", Type::Email).several(MOST),
    Description::new("phones", "Phones", Type::Phone).several(MOST),
    Description::new("linkedin", "LinkedIn", LINKEDIN),
    SOURCE,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

pub(super) struct Companies;

impl Kind for Companies {
    fn name(&self) -> &'static str {
        "company"
    }

    fn fields(&self) -> &'static [Description] {
        FIELDS
    }

    /// Somebody who has only the website gets the name in it.
    fn settle(&self, before: &Fields, after: &mut Fields) -> Vec<&'static str> {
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
                r#"SELECT company_row(c) AS "row!: Json<Row>" FROM companies c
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
                            trashed_at timestamptz)),
                    changed AS (UPDATE companies c SET version = g.version, name = g.name,
                        website = g.website, linkedin = g.linkedin, status = g.status,
                        industry = g.industry, source = g.source, owner = g.owner,
                        description = g.description, location = g.location,
                        employees = g.employees, own = g.own, trashed_at = g.trashed_at
                    FROM given g WHERE c.workspace_id = $1 AND c.id = g.id AND g.version > 1)
                INSERT INTO companies (workspace_id, id, version, name, website, linkedin, status,
                    industry, source, owner, description, location, employees, own, added_by,
                    added_with)
                SELECT $1, g.id, g.version, g.name, g.website, g.linkedin, g.status, g.industry, g.source,
                    g.owner, g.description, g.location, g.employees, g.own, g.added_by, g.added_with
                FROM given g WHERE g.version = 1 ORDER BY g.id",
                workspace,
                rows,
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
                "SELECT contact_id FROM contact_companies WHERE workspace_id = $1 AND company_id = $2",
                workspace,
                id,
            )
            .fetch_all(db)
            .await?)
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
                r#"SELECT (SELECT count(*) FROM companies c WHERE c.workspace_id = $1
                        AND c.trashed_at IS NULL) AS "count!",
                    ARRAY(SELECT company_row(c) FROM companies c
                        WHERE c.workspace_id = $1 AND c.trashed_at IS NULL AND (c.name, c.id) > ($2, $3)
                        ORDER BY c.name, c.id LIMIT $4) AS "rows!: Vec<Json<Row>>""#,
                workspace,
                name,
                id,
                limit + 1,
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
                r#"SELECT c.id, c.name AS "name!" FROM companies c
                WHERE c.workspace_id = $1 AND c.trashed_at IS NULL AND (c.name, c.id) > ($2, $3)
                ORDER BY c.name, c.id LIMIT $4"#,
                workspace,
                name,
                id,
                limit + 1,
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
                r#"SELECT (SELECT count(*) FROM companies c WHERE c.workspace_id = $1
                        AND c.trashed_at IS NOT NULL) AS "count!",
                    ARRAY(SELECT jsonb_build_array(
                            (extract(epoch FROM c.trashed_at) * 1000000)::bigint, c.id)
                        FROM companies c WHERE c.workspace_id = $1 AND c.trashed_at IS NOT NULL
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
                    ORDER BY c.trashed_at IS NOT NULL, c.id LIMIT $3) found"#,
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

    /// It has the owner and the status of the contact, who shows its status from then on.
    fn brought(&self, domain: &str, by: &Fields) -> Option<Fields> {
        let same = ["owner", "status"].map(Field::once).into_iter();
        let same = same.filter_map(|field| by.get_key_value(&field));
        let same = same.map(|(field, value)| (field.clone(), value.clone()));
        let own = [
            (NAME, name_of_domain(domain).into()),
            (WEBSITE, domain.into()),
        ];
        Some(own.into_iter().chain(same).collect())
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
