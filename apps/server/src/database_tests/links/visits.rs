//! A kind of record that only the tests have. A visit is to one company, with a purpose, and has
//! guests in the order in which they were added, each with a role. Both are options.
#![expect(
    clippy::disallowed_methods,
    reason = "the macros do not know tables that no migration has"
)]
use serde_json::{Value, json};
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

use crate::platform::Database;
use crate::records::{
    All, Around, Beside, Description, Elsewhere, Field, Fields, Kind, LONGEST_NAME, Link, Loaded,
    Part, Pending, Row, Says, Start, Table, Type, said,
};

const TABLES: &[&str] = &[
    "CREATE TABLE visits (
        workspace_id uuid, id uuid, version bigint NOT NULL, name text COLLATE neutral NOT NULL,
        company uuid, purpose uuid, added_by uuid, own jsonb NOT NULL, trashed_at timestamptz,
        search text COLLATE \"C\" NOT NULL, PRIMARY KEY (workspace_id, id))",
    "CREATE TABLE visit_guests (
        workspace_id uuid, visit_id uuid, contact_id uuid, role uuid, place integer NOT NULL,
        PRIMARY KEY (workspace_id, visit_id, contact_id))",
    "CREATE TABLE visit_about (
        workspace_id uuid, visit_id uuid, company_id uuid, contact_id uuid, deal_id uuid,
        target uuid GENERATED ALWAYS AS (coalesce(company_id, contact_id, deal_id)) STORED,
        PRIMARY KEY (workspace_id, visit_id, target),
        CHECK (num_nonnulls(company_id, contact_id, deal_id) = 1),
        FOREIGN KEY (workspace_id, visit_id) REFERENCES visits ON DELETE CASCADE,
        FOREIGN KEY (workspace_id, company_id) REFERENCES companies,
        FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts,
        FOREIGN KEY (workspace_id, deal_id) REFERENCES deals)",
    "CREATE INDEX ON visit_about(workspace_id, company_id)",
    "CREATE INDEX ON visit_about(workspace_id, contact_id)",
    "CREATE INDEX ON visit_about(workspace_id, deal_id)",
    "CREATE VIEW visit_links AS
        SELECT workspace_id, id AS visit_id, company AS target FROM visits WHERE company IS NOT NULL
        UNION SELECT workspace_id, visit_id, contact_id FROM visit_guests
        UNION SELECT workspace_id, visit_id, target FROM visit_about",
    "CREATE VIEW visit_subjects AS
        SELECT a.workspace_id, a.visit_id, a.target, k.name, 'company' AS kind FROM visit_about a
            JOIN companies k ON k.workspace_id = a.workspace_id AND k.id = a.company_id
            WHERE k.trashed_at IS NULL
        UNION ALL SELECT a.workspace_id, a.visit_id, a.target, coalesce(k.name, k.main_email), 'contact'
            FROM visit_about a JOIN contacts k ON k.workspace_id = a.workspace_id AND k.id = a.contact_id
            WHERE k.trashed_at IS NULL
        UNION ALL SELECT a.workspace_id, a.visit_id, a.target, k.name, 'deal' FROM visit_about a
            JOIN deals k ON k.workspace_id = a.workspace_id AND k.id = a.deal_id
            WHERE k.trashed_at IS NULL",
    "CREATE FUNCTION visit_row(v visits) RETURNS SETOF json LANGUAGE sql STABLE AS $$
        SELECT json_build_object('id', v.id, 'version', v.version,
            'trashed_at', moment(v.trashed_at), 'own', v.own,
            'fields', json_build_object('name', v.name, 'added_by', v.added_by,
                'company', CASE WHEN v.company IS NOT NULL
                    THEN json_build_object('id', v.company, 'purpose', v.purpose) END,
                'about', (SELECT json_agg(json_build_array(a.target, json_build_object(
                        'id', a.target, 'kind', CASE WHEN a.company_id IS NOT NULL THEN 'company'
                            WHEN a.contact_id IS NOT NULL THEN 'contact' ELSE 'deal' END)))
                    FROM visit_about a
                    WHERE a.workspace_id = v.workspace_id AND a.visit_id = v.id),
                'guests', (SELECT json_agg(json_build_array(g.contact_id, json_build_object(
                        'id', g.contact_id, 'role', g.role, 'place', g.place)))
                    FROM visit_guests g
                    WHERE g.workspace_id = v.workspace_id AND g.visit_id = v.id)))
    $$",
];

/// Make its tables in a database of its own.
pub(super) async fn make(db: &Database) {
    let mut making = db.pool().unwrap().begin().await.unwrap();
    for &one in TABLES {
        sqlx::query(one).execute(&mut *making).await.unwrap();
    }
    making.commit().await.unwrap();
}

const COMPANY: &str = "LEFT JOIN companies m ON m.workspace_id = r.workspace_id
    AND m.id = r.company AND m.trashed_at IS NULL";
const AT: Elsewhere = Elsewhere {
    joins: &[COMPANY],
    value: "m.id",
    order: Some("m.name"),
    all: None,
    reads: Some("company"),
    of_few: None,
};
const PURPOSE: &[Part] = &[Part {
    is: Description::new(
        "company.purpose",
        "Purpose",
        Type::Choice {
            list: std::borrow::Cow::Borrowed("purpose"),
            options: Vec::new(),
        },
    )
    .elsewhere(Elsewhere {
        value: "CASE WHEN m.id IS NOT NULL THEN r.purpose END",
        order: None,
        ..AT
    }),
    add: "Add a purpose",
    reads: "{record}, {part}",
}];

/// The first guest who is not in the trash.
const FIRST: &str = "LEFT JOIN LATERAL (SELECT k.id, k.name, v.role FROM visit_guests v
        JOIN contacts k ON k.workspace_id = v.workspace_id AND k.id = v.contact_id
        WHERE v.workspace_id = r.workspace_id AND v.visit_id = r.id AND k.trashed_at IS NULL
        ORDER BY v.place, v.contact_id LIMIT 1) f ON true";
const EVERY: &str = "FROM visit_guests v
    JOIN contacts k ON k.workspace_id = v.workspace_id AND k.id = v.contact_id
    WHERE v.workspace_id = r.workspace_id AND v.visit_id = r.id AND k.trashed_at IS NULL";
const GUEST: Elsewhere = Elsewhere {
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
const ROLE: &[Part] = &[Part {
    is: Description::new(
        "guests.role",
        "Role",
        Type::Choice {
            list: std::borrow::Cow::Borrowed("guest_role"),
            options: Vec::new(),
        },
    )
    .elsewhere(Elsewhere {
        value: "f.role",
        order: None,
        all: Some(All {
            one: "v.role",
            from: EVERY,
        }),
        ..GUEST
    }),
    add: "Add a role",
    reads: "{record}, {part}",
}];

const FIELDS: &[Description] = &[
    Description::new("name", "Name", Type::line(LONGEST_NAME))
        .searched()
        .needed(),
    Description::new(
        "company",
        "Company",
        Type::Link(Link::to("company", PURPOSE).adds("new_company")),
    )
    .elsewhere(AT),
    Description::new(
        "guests",
        "Guests",
        Type::Link(Link::to("contact", ROLE).in_order().adds("new_contact")),
    )
    .several(5)
    .elsewhere(GUEST),
    Description::new(
        "about",
        "About",
        Type::Link(Link::to_any("company", &["contact", "deal"], &[])),
    )
    .several(20)
    .elsewhere(Elsewhere {
        joins: &["LEFT JOIN LATERAL (SELECT a.target, a.name FROM visit_subjects a
            WHERE a.workspace_id = r.workspace_id AND a.visit_id = r.id
            ORDER BY a.target LIMIT 1) subject ON true"],
        value: "subject.target",
        order: Some("subject.name"),
        all: Some(All {
            one: "a.target",
            from: "FROM visit_subjects a WHERE a.workspace_id = r.workspace_id AND a.visit_id = r.id",
        }),
        reads: None,
        of_few: None,
    })
    .says(Says {
        joins: &[],
        sql: "r.id IN (SELECT visit_id FROM visit_subjects WHERE workspace_id = $1 AND fold(name) LIKE ?)",
        word: None,
        ids: Some("SELECT visit_id FROM visit_subjects WHERE workspace_id = $1 AND fold(name) LIKE ?"),
    }),
    Description::new("added_by", "Added by", Type::Person { edits: false })
        .starts(Start::Adder)
        .made(),
];

pub(super) struct Visits;

impl Kind for Visits {
    fn on_timeline(&self) -> Option<crate::records::OnTimeline> {
        Some(crate::records::OnTimeline {
            visible: "EXISTS (SELECT FROM visits v WHERE v.workspace_id = $1 AND v.id = p.entry_id AND v.added_by = $2)",
            by: "added_by",
            agent: None,
            since: None,
        })
    }

    fn name(&self) -> &'static str {
        "visit"
    }

    fn table(&self) -> Table {
        Table {
            name: "visits",
            row: "visit_row",
            beside: &[
                Beside {
                    kind: "company",
                    ids: "SELECT visit_id FROM visit_subjects WHERE workspace_id = $1 AND kind = 'company' AND ",
                    search: "fold(name)",
                },
                Beside {
                    kind: "contact",
                    ids: "SELECT visit_id FROM visit_subjects WHERE workspace_id = $1 AND kind = 'contact' AND ",
                    search: "fold(name)",
                },
                Beside {
                    kind: "deal",
                    ids: "SELECT visit_id FROM visit_subjects WHERE workspace_id = $1 AND kind = 'deal' AND ",
                    search: "fold(name)",
                },
            ],
            called: None,
            at_name: &[],
        }
    }

    fn fields(&self) -> &'static [Description] {
        FIELDS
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
        said(fields, &Field::once("name")).to_owned()
    }

    fn lock<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            let these = "SELECT id FROM visits WHERE workspace_id = $1 AND id = ANY($2)
                ORDER BY id FOR NO KEY UPDATE";
            let these = sqlx::query(these).bind(workspace).bind(ids);
            these.execute(db).await?;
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
            let rows = "SELECT visit_row(v) FROM visits v WHERE workspace_id = $1 AND id = ANY($2)";
            let rows = sqlx::query_scalar(rows).bind(workspace).bind(ids);
            let rows: Vec<Json<Row>> = rows.fetch_all(db).await?;
            let rows = rows.into_iter();
            Ok(rows.map(|Json(row)| row.loaded(FIELDS)).collect())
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
            sqlx::query(
                r#"INSERT INTO visits (workspace_id, id, version, name, company, purpose, added_by,
                    own, trashed_at, search)
                SELECT $1, g.id, g.version, g.name, g.company, g."company.purpose", g.added_by,
                    g.own, g.trashed_at, fold(g.search)
                FROM jsonb_to_recordset($2) AS g (id uuid, version bigint, name text, company uuid,
                    "company.purpose" uuid, added_by uuid, own jsonb, trashed_at timestamptz,
                    search text)
                ON CONFLICT (workspace_id, id) DO UPDATE SET version = excluded.version,
                    name = excluded.name, company = excluded.company, purpose = excluded.purpose,
                    trashed_at = excluded.trashed_at, search = excluded.search"#,
            )
            .bind(workspace)
            .bind(rows)
            .execute(&mut *db)
            .await?;
            let guests = records.iter().flat_map(|one| {
                let guests = one.fields.iter().filter(|(of, _)| of.name == "guests");
                guests.map(|(_, guest)| json!({ "visit": one.id, "guest": guest }))
            });
            let guests: Value = guests.collect();
            let all = "DELETE FROM visit_guests WHERE workspace_id = $1 AND visit_id = ANY($2)";
            let all = sqlx::query(all).bind(workspace).bind(&ids);
            all.execute(&mut *db).await?;
            sqlx::query(
                "INSERT INTO visit_guests (workspace_id, visit_id, contact_id, role, place)
                SELECT $1, g.visit, (g.guest->>'id')::uuid, (g.guest->>'role')::uuid,
                    (g.guest->>'place')::integer
                FROM jsonb_to_recordset($2) AS g (visit uuid, guest jsonb)",
            )
            .bind(workspace)
            .bind(guests)
            .execute(&mut *db)
            .await?;
            let about = records.iter().flat_map(|one| {
                let links = one.fields.iter().filter(|(of, _)| of.name == "about");
                links.map(
                    |(_, link)| json!({ "visit": one.id, "kind": link["kind"], "id": link["id"] }),
                )
            });
            sqlx::query(
                "WITH given AS (SELECT * FROM jsonb_to_recordset($3)
                        AS g (visit uuid, kind text, id uuid)),
                    gone AS (DELETE FROM visit_about a WHERE a.workspace_id = $1
                        AND a.visit_id = ANY($2) AND NOT EXISTS
                            (SELECT FROM given g WHERE g.visit = a.visit_id AND g.id = a.target))
                INSERT INTO visit_about (workspace_id, visit_id, company_id, contact_id, deal_id)
                SELECT $1, visit, CASE WHEN kind = 'company' THEN id END,
                    CASE WHEN kind = 'contact' THEN id END, CASE WHEN kind = 'deal' THEN id END
                FROM given ORDER BY visit, id ON CONFLICT DO NOTHING",
            )
            .bind(workspace)
            .bind(&ids)
            .bind(about.collect::<Value>())
            .execute(db)
            .await?;
            Ok(())
        })
    }

    fn alike<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _workspace: Uuid,
        _these: &'a [Loaded],
        _limit: i64,
    ) -> Pending<'a, Vec<(usize, Uuid)>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    fn erase<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            for one in [
                "DELETE FROM visit_guests WHERE workspace_id = $1 AND visit_id = ANY($2)",
                "DELETE FROM visits WHERE workspace_id = $1 AND id = ANY($2)",
            ] {
                let one = sqlx::query(one).bind(workspace).bind(ids);
                one.execute(&mut *db).await?;
            }
            Ok(())
        })
    }

    fn due<'a>(
        &'a self,
        _db: &'a mut PgConnection,
        _except: &'a [Uuid],
        _limit: i64,
    ) -> Pending<'a, Vec<(Uuid, Uuid, String)>> {
        Box::pin(async { Ok(Vec::new()) })
    }

    fn linked_to<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        these: &'a [Uuid],
    ) -> Pending<'a, Vec<(Uuid, Uuid)>> {
        Box::pin(async move {
            let links = "SELECT v.id, l.target FROM visits v JOIN visit_links l
                ON l.workspace_id = v.workspace_id AND l.visit_id = v.id
                WHERE v.workspace_id = $1 AND v.trashed_at IS NULL AND l.target = ANY($2)";
            let links = sqlx::query_as(links).bind(workspace).bind(these);
            Ok(links.fetch_all(db).await?)
        })
    }

    fn goes_on_without<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        this: Uuid,
    ) -> Pending<'a, i64> {
        Box::pin(async move {
            let count = "SELECT count(*) FROM visits v JOIN visit_links l
                ON l.workspace_id = v.workspace_id AND l.visit_id = v.id
                WHERE v.workspace_id = $1 AND v.trashed_at IS NULL AND l.target = $2";
            Ok(sqlx::query_scalar(count)
                .bind(workspace)
                .bind(this)
                .fetch_one(db)
                .await?)
        })
    }

    fn left_by<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        gone: &'a [Uuid],
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            let left = "SELECT DISTINCT visit_id FROM visit_links
                WHERE workspace_id = $1 AND target = ANY($2)";
            let left = sqlx::query_scalar(left).bind(workspace).bind(gone);
            Ok(left.fetch_all(db).await?)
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
            let before = self.load(&mut *db, workspace, these).await?;
            for one in [
                "UPDATE visits SET company = NULL, purpose = NULL
                    WHERE workspace_id = $1 AND id = ANY($2) AND company = ANY($3)",
                "DELETE FROM visit_guests
                    WHERE workspace_id = $1 AND visit_id = ANY($2) AND contact_id = ANY($3)",
                "DELETE FROM visit_about
                    WHERE workspace_id = $1 AND visit_id = ANY($2) AND target = ANY($3)",
            ] {
                let one = sqlx::query(one).bind(workspace).bind(these).bind(gone);
                one.execute(&mut *db).await?;
            }
            let gone: Vec<_> = gone.iter().map(|id| json!(id)).collect();
            let said = before.into_iter().flat_map(|one| {
                let id = one.id;
                one.fields
                    .into_iter()
                    .map(move |(field, value)| (id, field, value))
            });
            Ok(said
                .filter(|(.., link)| gone.contains(&link["id"]))
                .collect())
        })
    }
}
