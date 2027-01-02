//! Deals: what the team hopes to sell, to which company or contact, and how far it is.
//! `docs/adr/0023-stages-stays-and-endings.md` says what a deal remembers.
mod endings;
mod people;
pub(super) mod reminders;
mod stays;
mod undo;
mod worth;

use serde_json::{Value, json};
use sqlx::PgConnection;
use sqlx::types::Json;
use uuid::Uuid;

pub(super) use self::endings::Kept;
pub(super) use self::undo::still_customers;
pub(super) use self::worth::{OF_COMPANIES, OPEN_OF_COMPANY, OPEN_OF_CONTACT};

use self::endings::{
    CLOSED_ON, LOST_BECAUSE, LOST_BEFORE, LOST_BEFORE_BECAUSE, LOST_BEFORE_NOTE, LOST_IN_STAGE,
    LOST_NOTE, PAUSED_UNTIL, RUNS_UNTIL, TRY_AGAIN_ON,
};
use self::people::{AT_COMPANY, COMPANY, CONTACTS, ROLE, WITH};
use super::{ADDED_BY, ADDED_WITH, CREATED, OWNER, SOURCE, order, place, rates, stages};
use crate::platform::Failure;
use crate::records::{
    Around, Arranged, Arranging, Beside, Board, Change, Description, Elsewhere, Field, Fields,
    Follows, KeptText, Kind, Link, List, Loaded, Pending, Row, Start, Table, Type, Watch, Wish,
    Worth, said,
};

const STEP: &str = "LEFT JOIN first_steps step ON step.workspace_id = $1
    AND step.deal_id = r.id AND r.closed IS NULL";
const NAME: Field = Field::once("name");
pub(super) const STAGE: Field = Field::once("stage");
const CLOSED: Field = Field::once("closed");
const LONGEST: usize = 400;
/// The most contacts of one deal.
const MOST: usize = 50;

const FIELDS: &[Description] = &[
    // It always has one, see `settle`.
    Description::new("name", "Name", Type::line(LONGEST)).searched(),
    Description::choice("stage", "Stage")
        .needed()
        .starts(Start::First),
    worth::VALUE,
    Description::new("next_step", "Next step", Type::Link(Link::to("task", &[]).by_day()))
        .follows()
        .elsewhere(Elsewhere {
            joins: &[STEP],
            order: Some("step.due"),
            reads: Some("task"),
            ..Elsewhere::value("step.task_id")
        })
        .says(crate::records::Says {
            joins: &[STEP, "LEFT JOIN tasks step_text ON step_text.workspace_id = $1 AND step_text.id = step.task_id"],
            sql: "step_text.search LIKE ?",
            word: None,
            ids: Some("SELECT s.deal_id FROM first_steps s JOIN tasks t ON t.workspace_id = $1 AND t.id = s.task_id WHERE s.workspace_id = $1 AND t.search LIKE ?"),
        }),
    Description::new(
        "expected_close",
        "Expected close",
        Type::Date { ahead: true },
    )
    .elsewhere(Elsewhere::day("day(r.expected_close)", "r.expected_close")),
    OWNER,
    Description::new(
        "company",
        "Company",
        Type::Link(Link::to("company", &[]).adds("new_company")),
    )
    .elsewhere(AT_COMPANY)
    .says(people::NAMES_COMPANY),
    Description::new(
        "contacts",
        "Contacts",
        Type::Link(Link::to("contact", ROLE).in_order().adds("new_contact")),
    )
    .several(MOST)
    .elsewhere(WITH)
    .says(people::NAMES_CONTACT),
    Description::choice("type", "Type"),
    SOURCE,
    stays::DAYS,
    worth::EXPECTED,
    PAUSED_UNTIL,
    LOST_BECAUSE,
    LOST_NOTE,
    LOST_IN_STAGE,
    TRY_AGAIN_ON,
    CLOSED_ON,
    LOST_BEFORE,
    LOST_BEFORE_BECAUSE,
    LOST_BEFORE_NOTE,
    RUNS_UNTIL,
    CREATED,
    ADDED_BY,
    ADDED_WITH,
];

pub(super) struct Deals;

/// Give the closed deals of the workspace that have no rate the one that counts now, if there is
/// one. Gives whether there can be more of them than one save should write.
pub(super) async fn keep_rates(db: &mut PgConnection, workspace: Uuid) -> Result<Kept, Failure> {
    endings::keep_rates(db, workspace, None).await
}

/// Its contacts, in their order.
fn contacts(fields: &Fields) -> Vec<&Value> {
    let all = fields.iter().filter(|(field, _)| field.name == CONTACTS);
    let mut all: Vec<_> = all.map(|(_, link)| link).collect();
    all.sort_by_key(|link| link["place"].as_u64());
    all
}

impl Kind for Deals {
    crate::records::assigned!("deals", "owner");

    fn passages(&self) -> Option<crate::records::Passages> {
        Some(super::passages::DEALS)
    }

    fn name(&self) -> &'static str {
        "deal"
    }

    fn paths(&self) -> &'static [crate::records::Path] {
        &[
            crate::records::Path {
                name: "company",
                kind: &super::companies::Companies,
                local: "r.company",
                many: None,
            },
            crate::records::Path {
                name: "contacts",
                kind: &super::contacts::Contacts,
                local: "r.id",
                many: Some(crate::records::Through {
                    table: "deal_contacts",
                    here: "l.deal_id",
                    there: "l.contact_id",
                }),
            },
        ]
    }

    fn table(&self) -> Table {
        Table {
            name: "deals",
            row: "deal_row",
            beside: &[
                Beside {
                    kind: "company",
                    ids: "SELECT d.id FROM companies k JOIN deals d
                        ON d.workspace_id = k.workspace_id AND d.company = k.id
                        WHERE k.workspace_id = $1 AND k.trashed_at IS NULL AND ",
                    search: "k.search",
                },
                Beside {
                    kind: "contact",
                    ids: "SELECT l.deal_id FROM contacts k JOIN deal_contacts l
                        ON l.workspace_id = k.workspace_id AND l.contact_id = k.id
                        WHERE k.workspace_id = $1 AND k.trashed_at IS NULL AND ",
                    search: "k.search",
                },
            ],
            called: None,
            at_name: &["company", CONTACTS],
        }
    }

    crate::records::own_fields!("deals", ["Expected value"]);

    fn fields(&self) -> &'static [Description] {
        FIELDS
    }

    fn subjects_needed(&self) -> &'static [&'static str] {
        &["company", CONTACTS]
    }

    fn barred(&self, around: &Around<'_>, record: &Fields, field: &str) -> bool {
        endings::barred(around, record, field)
    }

    /// A deal is about somebody. It loses them only when they are erased, and then it can still be
    /// changed. Without a name of its own it is called like its company or its first contact, and
    /// if nobody is there to give it one, it keeps the name that it has.
    fn settle(
        &self,
        around: &Around<'_>,
        before: &Fields,
        after: &mut Fields,
    ) -> Vec<&'static str> {
        let mut wrong = Vec::new();
        let about = |fields: &Fields| (fields.contains_key(&COMPANY), !contacts(fields).is_empty());
        if about(after) == (false, false) {
            match about(before) {
                (false, false) if !before.is_empty() => {}
                (false, true) => wrong.push(CONTACTS),
                _ => wrong.push("company"),
            }
        }
        if !after.contains_key(&NAME) {
            let links = after.get(&COMPANY).into_iter().chain(contacts(after));
            let names: Vec<_> = links.map(|link| around.called(link)).collect();
            let mut given = names.iter().flatten().filter(|name| !name.is_empty());
            if let Some(name) = given.next() {
                after.insert(NAME, (*name).into());
            } else if let Some(name) = before.get(&NAME) {
                after.insert(NAME, name.clone());
            } else if !names.is_empty() && names.iter().all(Option::is_some) {
                // They are all there and have no name. Otherwise whoever is not is the problem.
                wrong.push("name");
            }
        }
        wrong.extend(endings::settle(around, before, after));
        wrong
    }

    fn lists(&self) -> &'static [&'static dyn List] {
        stages::LISTS
    }

    fn removal_size(&self, list: &str) -> i64 {
        if matches!(list, "stage" | "lost_because") {
            100
        } else {
            250
        }
    }

    fn having<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        list: &'a str,
        option: Uuid,
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(stages::having(db, workspace, list, option))
    }

    fn title(&self, fields: &Fields) -> String {
        said(fields, &NAME).to_owned()
    }

    fn worth(&self) -> Option<Worth> {
        Some(worth::WORTH)
    }

    fn borrows(&self) -> Option<Field> {
        Some(NAME)
    }

    fn goes_with(&self, field: &str) -> &'static [&'static str] {
        if field == STAGE.name {
            endings::WITH_STAGE
        } else {
            &[]
        }
    }

    fn considers(&self) -> &'static [&'static str] {
        &["company", "stage"]
    }

    fn leads_on(&self, around: &Around<'_>, wish: &Wish) -> bool {
        endings::wins(around, wish)
    }

    fn follows_from<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        wishes: &'a [Wish],
    ) -> Pending<'a, Vec<Follows>> {
        Box::pin(endings::customers(db, workspace, wishes))
    }

    fn watches(&self) -> Option<Watch> {
        // The months are part of the value. A price correction alone
        // must not even wait for a person editing the task.
        fn term(value: Option<&Value>) -> Option<u64> {
            let value = value?;
            (value["monthly"] != "0")
                .then(|| value["months"].as_u64())
                .flatten()
        }
        Some(|field, before, after| match field {
            "value" => term(before) != term(after),
            "name" | "owner" | "stage" | "try_again_on" | "closed" => true,
            _ => false,
        })
    }

    fn takes_along(&self, field: &str, other: Option<&str>) -> bool {
        match other {
            Some("owner") => field == "owner",
            Some("title") => field == "name",
            Some("finished_at" | "finished_by") => field == "stage",
            _ => matches!(field, "stage" | "try_again_on" | "closed" | "value"),
        }
    }

    fn companions<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        around: Around<'a>,
        before: &'a [&'a Loaded],
    ) -> Pending<'a, Vec<(Uuid, &'static str, Uuid)>> {
        Box::pin(reminders::companions(db, workspace, around, before))
    }

    fn following<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        actor: Option<Uuid>,
        around: Around<'a>,
        settled: &'a [crate::records::Settled<'a>],
        held: &'a std::collections::HashMap<Uuid, Loaded>,
    ) -> Pending<'a, Vec<crate::records::Following>> {
        Box::pin(reminders::following(
            db, workspace, actor, around, settled, held,
        ))
    }

    fn lock<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            sqlx::query!(
                "SELECT id FROM deals WHERE workspace_id = $1 AND id = ANY($2)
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
                r#"SELECT row AS "row!: Json<Row>" FROM deals d CROSS JOIN LATERAL deal_row(d) row
                WHERE d.workspace_id = $1 AND d.id = ANY($2)"#,
                workspace,
                ids,
            )
            .fetch_all(db)
            .await?;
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
            let rows: Value = records.iter().map(|one| one.columns(FIELDS)).collect();
            // Whatever ends the present ending or puts the deal into another currency takes its rate
            // away. `endings::follow` says which change that was.
            sqlx::query!(
                "WITH given AS MATERIALIZED (SELECT *, value->>'currency' AS currency
                        FROM jsonb_to_recordset($2)
                        AS g (id uuid, version bigint, name text, company uuid, stage uuid,
                            value jsonb, expected_close date, owner uuid, type uuid, source uuid,
                            paused_until date, closed date, lost_in uuid, lost_because uuid,
                            lost_note text, try_again_on date, own jsonb, added_by uuid,
                            added_with text, trashed_at timestamptz, search text)),
                    ended AS (INSERT INTO deal_endings (workspace_id, deal_id, number, ended, closed,
                            lost_in, lost_because, lost_note, try_again_on, once, monthly, months,
                            currency, rate, rate_to, rate_of, rate_by, counts)
                        SELECT $1, d.id, coalesce((SELECT max(e.number) FROM deal_endings e
                                WHERE e.workspace_id = $1 AND e.deal_id = d.id), 0) + 1, o.means,
                            d.closed, d.lost_in, d.lost_because, d.lost_note, d.try_again_on, d.once,
                            d.monthly, d.months, d.currency, d.rate, d.rate_to, d.rate_of, d.rate_by,
                            false
                        FROM given g JOIN deals d ON d.workspace_id = $1 AND d.id = g.id
                        JOIN record_options o ON o.workspace_id = $1 AND o.id = d.stage
                        WHERE g.version > 1 AND d.closed IS NOT NULL
                            AND (g.stage <> d.stage OR g.currency IS DISTINCT FROM d.currency)),
                    changed AS (UPDATE deals d SET once = (g.value->>'once')::numeric,
                        monthly = (g.value->>'monthly')::numeric,
                        months = (g.value->>'months')::smallint,
                        currency = g.currency, version = g.version, name = g.name,
                        company = g.company, stage = g.stage, expected_close = g.expected_close,
                        owner = g.owner, type = g.type, source = g.source,
                        paused_until = g.paused_until, closed = g.closed, lost_in = g.lost_in,
                        lost_because = g.lost_because, lost_note = g.lost_note,
                        try_again_on = g.try_again_on,
                        rate = CASE WHEN stays.same THEN d.rate END,
                        rate_to = CASE WHEN stays.same THEN d.rate_to END,
                        rate_of = CASE WHEN stays.same THEN d.rate_of END,
                        rate_by = CASE WHEN stays.same THEN d.rate_by END,
                        own = g.own, trashed_at = g.trashed_at, search = fold(g.search)
                    FROM given g JOIN deals was ON was.workspace_id = $1 AND was.id = g.id
                    CROSS JOIN LATERAL (SELECT g.stage = was.stage AND g.closed IS NOT NULL
                        AND g.currency IS NOT DISTINCT FROM was.currency) stays (same)
                    WHERE d.workspace_id = $1 AND d.id = g.id AND g.version > 1)
                INSERT INTO deals (workspace_id, id, version, name, company, stage, once, monthly,
                    months, currency, expected_close, owner, type, source, paused_until, closed,
                    lost_in, lost_because, lost_note, try_again_on, own, added_by, added_with, search)
                SELECT $1, g.id, g.version, g.name, g.company, g.stage,
                    (g.value->>'once')::numeric, (g.value->>'monthly')::numeric,
                    (g.value->>'months')::smallint, g.currency, g.expected_close, g.owner,
                    g.type, g.source, g.paused_until, g.closed, g.lost_in, g.lost_because,
                    g.lost_note, g.try_again_on, g.own, g.added_by, g.added_with, fold(g.search)
                FROM given g WHERE g.version = 1 ORDER BY g.id",
                workspace,
                rows,
            )
            .execute(&mut *db)
            .await?;
            people::write(db, workspace, records).await
        })
    }

    fn board(&self) -> Option<Board> {
        Some(order::BOARD)
    }

    fn arrange<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        arranging: &'a Arranging<'a>,
    ) -> Pending<'a, Vec<Arranged>> {
        Box::pin(order::arrange(db, workspace, arranging))
    }

    fn follow<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        change: &'a Change<'a>,
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            stays::follow(db, workspace, change).await?;
            endings::follow(db, workspace, change).await
        })
    }

    fn follow_currency<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        to: &'a str,
    ) -> Pending<'a, ()> {
        Box::pin(rates::follow(db, workspace, to))
    }

    fn erase<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        ids: &'a [Uuid],
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            order::forget(db, workspace, ids).await?;
            sqlx::query!(
                "DELETE FROM deals WHERE workspace_id = $1 AND id = ANY($2)",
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
                r#"SELECT workspace_id, id, moment(trashed_at) AS "since!" FROM deals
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
        Box::pin(people::linked_to(db, workspace, these))
    }

    fn goes_on_without<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        this: Uuid,
    ) -> Pending<'a, i64> {
        Box::pin(people::open_with(db, workspace, this))
    }

    fn left_by<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        gone: &'a [Uuid],
    ) -> Pending<'a, Vec<Uuid>> {
        Box::pin(people::left_by(db, workspace, gone))
    }

    fn let_go<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        these: &'a [Uuid],
        gone: &'a [Uuid],
    ) -> Pending<'a, Vec<(Uuid, Field, Value)>> {
        Box::pin(people::let_go(db, workspace, these, gone))
    }

    fn once_about<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        people: &'a [Uuid],
    ) -> Pending<'a, Vec<(Uuid, Uuid)>> {
        Box::pin(people::once_about(db, workspace, people))
    }

    fn texts<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        these: &'a [Uuid],
    ) -> Pending<'a, Vec<KeptText>> {
        Box::pin(endings::texts(db, workspace, these))
    }

    fn rewrite<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        texts: &'a [KeptText],
    ) -> Pending<'a, ()> {
        Box::pin(endings::rewrite(db, workspace, texts))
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
                "SELECT d.id FROM deals d CROSS JOIN LATERAL
                    (SELECT similarity(fold(d.name), fold($2)) AS much) s
                WHERE d.workspace_id = $1 AND d.trashed_at IS NULL AND s.much > 0.25
                ORDER BY s.much DESC, d.name, d.id LIMIT $3",
                workspace,
                name,
                limit,
            )
            .fetch_all(db)
            .await?)
        })
    }

    /// Two deals with one name at different companies are no duplicates.
    fn alike<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        these: &'a [Loaded],
        limit: i64,
    ) -> Pending<'a, Vec<(usize, Uuid)>> {
        Box::pin(async move {
            let these = these.iter().enumerate().map(|(at, one)| {
                let company = one.fields.get(&COMPANY).map(|link| &link["id"]);
                json!({ "at": at, "id": one.id, "name": self.title(&one.fields),
                    "company": company })
            });
            let rows = sqlx::query!(
                r#"SELECT g.at AS "at!", found.id AS "id!"
                FROM jsonb_to_recordset($2) AS g (at int, id uuid, name text, company uuid)
                CROSS JOIN LATERAL (SELECT d.id FROM deals d
                    WHERE d.workspace_id = $1 AND d.alike = plain(g.name) AND d.alike <> ''
                        AND d.id <> g.id
                        AND (g.company IS NULL OR d.company IS NULL OR d.company = g.company)
                    ORDER BY d.trashed_at IS NOT NULL, lower(d.name) <> lower(g.name), d.id
                    LIMIT $3) found"#,
                workspace,
                these.collect::<Value>(),
                limit,
            )
            .fetch_all(db)
            .await?;
            let rows = rows.into_iter();
            Ok(rows.map(|row| (place(row.at), row.id)).collect())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const HERE: &str = "00000000-0000-4000-8000-000000000001";

    /// A deal with this name that is about these.
    fn deal(company: bool, contacts: bool) -> Fields {
        let link = json!({ "id": HERE, "place": 1 });
        let contact = Field {
            name: CONTACTS.into(),
            key: HERE.to_owned(),
        };
        let about = [(company, COMPANY), (contacts, contact)].into_iter();
        let about = about.filter(|(there, _)| *there);
        let about = about.map(|(_, field)| (field, link.clone()));
        about.chain([(NAME, "Pilot".into())]).collect()
    }

    #[test]
    fn a_deal_keeps_a_company_or_a_contact() {
        let around = Around::alone(FIELDS);
        let wrong = |before: Fields, mut after| Deals.settle(&around, &before, &mut after);
        let nobody = || deal(false, false);
        for (before, after, expected) in [
            (Fields::new(), nobody(), &["company"][..]),
            (Fields::new(), deal(true, false), &[]),
            (Fields::new(), deal(false, true), &[]),
            (deal(true, true), deal(false, true), &[]),
            (deal(true, true), nobody(), &["company"]),
            (deal(true, false), nobody(), &["company"]),
            (deal(false, true), nobody(), &["contacts"]),
            // Both were erased. It can still be changed.
            (nobody(), nobody(), &[]),
        ] {
            assert_eq!(
                wrong(before.clone(), after.clone()),
                expected,
                "{before:?} {after:?}"
            );
        }
    }
}
