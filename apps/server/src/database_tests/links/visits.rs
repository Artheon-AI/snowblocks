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
    All, Around, Description, Elsewhere, Field, Fields, Kind, LONGEST_NAME, Link, Loaded, Part,
    Pending, Row, Start, Table, Type, said,
};

/// Without foreign keys, because making one would hold up the tests beside this one.
const TABLES: [&str; 3] = [
    "CREATE TABLE IF NOT EXISTS visits (
        workspace_id uuid, id uuid, version bigint NOT NULL, name text COLLATE neutral NOT NULL,
        company uuid, purpose uuid, added_by uuid, own jsonb NOT NULL, trashed_at timestamptz,
        search text COLLATE \"C\" NOT NULL, PRIMARY KEY (workspace_id, id))",
    "CREATE TABLE IF NOT EXISTS visit_guests (
        workspace_id uuid, visit_id uuid, contact_id uuid, role uuid, place integer NOT NULL,
        PRIMARY KEY (workspace_id, visit_id, contact_id))",
    "CREATE OR REPLACE FUNCTION visit_row(v visits) RETURNS SETOF json LANGUAGE sql STABLE AS $$
        SELECT json_build_object('id', v.id, 'version', v.version,
            'trashed_at', moment(v.trashed_at), 'own', v.own,
            'fields', json_build_object('name', v.name, 'added_by', v.added_by,
                'company', CASE WHEN v.company IS NOT NULL
                    THEN json_build_object('id', v.company, 'purpose', v.purpose) END,
                'guests', (SELECT json_agg(json_build_array(g.contact_id, json_build_object(
                        'id', g.contact_id, 'role', g.role, 'place', g.place)))
                    FROM visit_guests g
                    WHERE g.workspace_id = v.workspace_id AND g.visit_id = v.id)))
    $$",
];

/// Make its tables, unless another test made them in this database.
pub(super) async fn make(db: &Database) {
    let mut making = db.pool().unwrap().begin().await.unwrap();
    let alone = "SELECT pg_advisory_xact_lock(hashtext('visits'))";
    for one in [alone].into_iter().chain(TABLES) {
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
    Description::new("added_by", "Added by", Type::Person)
        .starts(Start::Adder)
        .made(),
];

pub(super) struct Visits;

impl Kind for Visits {
    fn name(&self) -> &'static str {
        "visit"
    }

    fn table(&self) -> Table {
        Table {
            name: "visits",
            row: "visit_row",
            beside: &[],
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
            let links = "SELECT v.id, l.id FROM visits v
                CROSS JOIN LATERAL (SELECT v.company UNION ALL SELECT g.contact_id
                    FROM visit_guests g WHERE g.workspace_id = v.workspace_id AND g.visit_id = v.id)
                    AS l (id)
                WHERE v.workspace_id = $1 AND v.trashed_at IS NULL AND l.id = ANY($2)";
            let links = sqlx::query_as(links).bind(workspace).bind(these);
            Ok(links.fetch_all(db).await?)
        })
    }

    fn left_by<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        gone: &'a [Uuid],
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(async move {
            let left = "SELECT v.id FROM visits v WHERE v.workspace_id = $1
                AND (v.company = ANY($2) OR EXISTS (SELECT FROM visit_guests g
                    WHERE g.workspace_id = $1 AND g.visit_id = v.id AND g.contact_id = ANY($2)))";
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
