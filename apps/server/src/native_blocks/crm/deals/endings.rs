//! How a deal ends, and what becomes of that when somebody opens it again.
//! `docs/adr/0023-stages-stays-and-endings.md` has the rules, and `0022-money-and-rates.md` those
//! about the rate that a closed deal keeps.
use sqlx::PgConnection;
use uuid::Uuid;

use super::STAGE;
use crate::platform::Failure;
use crate::records::{
    Around, Change, Description, Elsewhere, Field, Fields, Follows, Type, Wish, said,
};

const PAUSED: &str = "paused_until";
const BECAUSE: &str = "lost_because";
const NOTE: &str = "lost_note";
const LOST_IN: &str = "lost_in";
const AGAIN: &str = "try_again_on";
const CLOSED: &str = "closed";
const EXPECTED: &str = "expected_close";

pub(super) const PAUSED_UNTIL: Description =
    Description::new(PAUSED, "Paused until", Type::Date { ahead: true })
        .elsewhere(Elsewhere::day("day(r.paused_until)", "r.paused_until"));
pub(super) const LOST_BECAUSE: Description = Description::choice(BECAUSE, "Lost because");
pub(super) const LOST_NOTE: Description = Description::new(
    NOTE,
    "Note on losing",
    Type::Text {
        longest: 5000,
        lines: true,
    },
);
pub(super) const LOST_IN_STAGE: Description =
    Description::choice_of("stage", LOST_IN, "Lost in").made();
pub(super) const TRY_AGAIN_ON: Description =
    Description::new(AGAIN, "Try again on", Type::Date { ahead: true })
        .elsewhere(Elsewhere::day("day(r.try_again_on)", "r.try_again_on"));
pub(super) const CLOSED_ON: Description =
    Description::new(CLOSED, "Closed", Type::Date { ahead: false })
        .elsewhere(Elsewhere::day("day(r.closed)", "r.closed"));
pub(super) const RUNS_UNTIL: Description =
    Description::new("runs_until", "Runs until", Type::Date { ahead: true })
        .follows()
        .elsewhere(Elsewhere::day("day(runs_until(r))", "runs_until(r)"));

/// What a deal says only because of the stage that it is in. An undo that leaves the stage leaves
/// all of it.
pub(super) const WITH_STAGE: &[&str] = &[PAUSED, BECAUSE, NOTE, LOST_IN, AGAIN, CLOSED];

#[derive(Clone, Copy, PartialEq, Eq)]
enum End {
    Won,
    Lost,
}

/// None for a deal that is open, or that is not there yet.
fn end(around: &Around<'_>, fields: &Fields) -> Option<End> {
    match around.meaning(fields, &STAGE)? {
        "won" => Some(End::Won),
        "lost" => Some(End::Lost),
        _ => None,
    }
}

/// Apply what the stage means for everything else. Names the fields that do not fit it.
pub(super) fn settle(
    around: &Around<'_>,
    before: &Fields,
    after: &mut Fields,
) -> Vec<&'static str> {
    let was = end(around, before);
    open_again(around, before, was, after);
    let is = end(around, after);
    let changed =
        |after: &Fields, name| after.get(&Field::once(name)) != before.get(&Field::once(name));
    let mut wrong = Vec::new();
    let foreign: &[&'static str] = match is {
        None => &[CLOSED, LOST_IN, BECAUSE, NOTE, AGAIN],
        Some(End::Won) => &[PAUSED, LOST_IN, BECAUSE, NOTE, AGAIN],
        Some(End::Lost) => &[PAUSED],
    };
    for name in foreign {
        let asked = changed(after, name);
        // What the deal said before goes without a word.
        if after.remove(&Field::once(name)).is_some() && asked && !around.undoes() {
            wrong.push(*name);
        }
    }
    match is {
        None => {
            let moved = !before.is_empty() && changed(after, "stage") && !around.undoes();
            let is_over = |name| said(after, &Field::once(name)) <= around.today();
            let paused = after.contains_key(&Field::once(PAUSED));
            if paused && changed(after, PAUSED) && is_over(PAUSED) {
                if around.undoes() {
                    after.remove(&Field::once(PAUSED));
                } else {
                    wrong.push(PAUSED);
                }
            } else if moved && !changed(after, PAUSED) {
                after.remove(&Field::once(PAUSED));
            }
            let expected = said(after, &Field::once(EXPECTED));
            let has_passed = expected < around.today() && !changed(after, EXPECTED);
            if moved && was.is_some() && has_passed {
                after.remove(&Field::once(EXPECTED));
            }
        }
        Some(is) => {
            let anew = was != Some(is);
            if !closes(around, before, after, anew) {
                wrong.push(CLOSED);
            }
            if is == End::Lost && !loses(around, before, after, anew) {
                wrong.push(BECAUSE);
            }
        }
    }
    wrong
}

/// Give a deal its stage if nobody named one: a lost deal goes to the one it was lost in, and a won
/// one to the last that is open. If that is gone, it is the first one, so that what is expected in
/// all does not become too high. An undo does the same with a stage that the team removed since.
fn open_again(around: &Around<'_>, before: &Fields, was: Option<End>, after: &mut Fields) {
    let stages = || around.options(&STAGE).iter();
    let given = said(after, &STAGE);
    let is_gone = |id: &str| stages().any(|one| one.removed && one.id.to_string() == id);
    let nowhere = given.is_empty() && was.is_some() && !around.undoes();
    if !(nowhere || around.undoes() && is_gone(given)) {
        return;
    }
    let open = || stages().filter(|one| one.means.is_none() && !one.removed);
    let back = match was {
        _ if around.undoes() => None,
        Some(End::Won) => open().next_back(),
        _ => {
            let lost_in = said(before, &Field::once(LOST_IN));
            open().find(|one| one.id.to_string() == lost_in)
        }
    };
    if let Some(stage) = back.or_else(|| open().next()) {
        after.insert(STAGE, stage.id.to_string().into());
    }
}

/// Give a closed deal its day. Gives false for a day that lies ahead, or if somebody took it away.
fn closes(around: &Around<'_>, before: &Fields, after: &mut Fields, anew: bool) -> bool {
    const DAY: Field = Field::once(CLOSED);
    let (saw, says) = (before.get(&DAY), after.get(&DAY));
    if around.undoes() {
        if says.is_none() {
            let day = saw.cloned().unwrap_or_else(|| around.today().into());
            after.insert(DAY, day);
        }
        return true;
    }
    if anew && (says.is_none() || says == saw) {
        after.insert(DAY, around.today().into());
        return true;
    }
    says == saw || says.is_some() && said(after, &DAY) <= around.today()
}

/// Give a lost deal the stage that it was lost in. Gives false if nobody says why it was lost.
fn loses(around: &Around<'_>, before: &Fields, after: &mut Fields, anew: bool) -> bool {
    const WHERE: Field = Field::once(LOST_IN);
    const WHY: Field = Field::once(BECAUSE);
    // One that was won before, or that nobody saw while it was open, was lost in no open stage.
    let open = before.get(&STAGE).filter(|_| end(around, before).is_none());
    if anew
        && !after.contains_key(&WHERE)
        && let Some(stage) = open
    {
        after.insert(WHERE, stage.clone());
    }
    after.contains_key(&WHY) || !anew && !before.contains_key(&WHY)
}

/// Whether this wish wins a deal, and so can make its company a customer.
pub(super) fn wins(around: &Around<'_>, wish: &Wish) -> bool {
    let stage = wish.fields.get(&STAGE).cloned().flatten();
    let stage = stage.map(|stage| Fields::from([(STAGE, stage)]));
    stage.is_some_and(|stage| end(around, &stage) == Some(End::Won))
}

/// The companies that become a customer because of these wishes, each of which wins a deal. None if
/// the workspace does not want that.
pub(super) async fn customers(
    db: &mut PgConnection,
    workspace: Uuid,
    wishes: &[Wish],
) -> Result<Vec<Follows>, Failure> {
    let (mut deals, mut said, mut companies) = (Vec::new(), Vec::new(), Vec::new());
    for wish in wishes {
        let company = wish.fields.get(&super::people::COMPANY);
        let id = company.and_then(Option::as_ref);
        let id = id.and_then(|link| link["id"].as_str()?.parse::<Uuid>().ok());
        deals.push(wish.id);
        said.push(company.is_some());
        companies.push(id);
    }
    let rows = sqlx::query!(
        r#"SELECT DISTINCT found.company AS "company!", o.id::text AS "customer!"
        FROM unnest($2::uuid[], $3::boolean[], $4::uuid[]) AS w (deal, said, company)
        LEFT JOIN deals d ON d.workspace_id = $1 AND d.id = w.deal
        LEFT JOIN record_options s ON s.workspace_id = $1 AND s.id = d.stage
        CROSS JOIN LATERAL (SELECT CASE WHEN w.said THEN w.company ELSE d.company END) found (company)
        JOIN record_options o ON o.workspace_id = $1 AND o.list = 'status'
            AND o.means = 'customer' AND o.removed_at IS NULL
        WHERE found.company IS NOT NULL AND s.means IS DISTINCT FROM 'won'
            AND NOT EXISTS (SELECT FROM crm_settings c
                WHERE c.workspace_id = $1 AND NOT c.won_makes_customer)"#,
        workspace,
        &deals,
        &said,
        &companies as &[Option<Uuid>],
    )
    .fetch_all(db)
    .await?;
    let rows = rows.into_iter().map(|row| Follows {
        kind: "company",
        id: row.company,
        field: Field::once("status"),
        says: row.customer.into(),
    });
    Ok(rows.collect())
}

/// Give each closed deal that has no rate the one that counts now, and say how many got one. A rate
/// that somebody typed has no day, so it is that of today. The deals are held, or `these` is none for
/// all of the workspace.
pub(super) async fn keep_rates(
    db: &mut PgConnection,
    workspace: Uuid,
    these: Option<&[Uuid]>,
) -> Result<u64, Failure> {
    let without = sqlx::query_scalar!(
        "SELECT id FROM deals WHERE workspace_id = $1 AND ($2::uuid[] IS NULL OR id = ANY($2))
            AND closed IS NOT NULL AND rate IS NULL AND currency IS NOT NULL
        ORDER BY id FOR NO KEY UPDATE",
        workspace,
        these,
    )
    .fetch_all(&mut *db)
    .await?;
    if without.is_empty() {
        return Ok(0);
    }
    let kept = sqlx::query!(
        "UPDATE deals d SET rate = r.rate, rate_to = w.currency, rate_by = r.given_by,
            rate_of = coalesce(r.day, (now() AT TIME ZONE w.time_zone)::date)
        FROM workspaces w CROSS JOIN rates_of($1) r
        WHERE w.id = $1 AND d.workspace_id = $1 AND d.id = ANY($2) AND r.currency = d.currency
            AND d.closed IS NOT NULL AND d.rate IS NULL",
        workspace,
        &without,
    )
    .execute(db)
    .await?;
    Ok(kept.rows_affected())
}

/// Say which change ended an ending that `write` kept, and whether it counts: not if that change was
/// an undo, because then it is as if it had never been. Whoever undoes that finds the rate there.
pub(super) async fn follow(
    db: &mut PgConnection,
    workspace: Uuid,
    change: &Change<'_>,
) -> Result<(), Failure> {
    let (day, stage, value) = (super::CLOSED, STAGE, Field::once("value"));
    let closed = change.turned(&day);
    let stages = change.turned(&stage);
    let values = change.turned(&value);
    let (mut left, mut moved, mut ends) = (Vec::new(), Vec::new(), Vec::new());
    for (((id, was, now), (_, from, to)), (_, saw, says)) in closed.zip(stages).zip(values) {
        let currency = |value: Option<&serde_json::Value>| Some(value?["currency"].clone());
        let goes_on = from == to;
        if goes_on && (was.is_none() || currency(saw) == currency(says)) {
            continue;
        }
        if was.is_some() {
            left.push(id);
            moved.push(!goes_on);
        }
        if now.is_some() {
            ends.push(id);
        }
    }
    if left.is_empty() && ends.is_empty() {
        return Ok(());
    }
    let mut undone = Vec::new();
    if let Some(revision) = change.undoes {
        // An undo of an undo puts the first change back in force, and so on.
        undone = sqlx::query_scalar!(
            r#"WITH RECURSIVE undone AS (SELECT $2::bigint AS revision UNION ALL
                SELECT c.undoes FROM undone JOIN record_changes c
                    ON c.workspace_id = $1 AND c.revision = undone.revision
                    WHERE c.undoes IS NOT NULL)
            SELECT revision AS "revision!" FROM undone"#,
            workspace,
            revision,
        )
        .fetch_all(&mut *db)
        .await?;
        sqlx::query!(
            "UPDATE deal_endings SET counts = false
            WHERE workspace_id = $1 AND revision = ANY($2) AND deal_id = ANY($3) AND counts",
            workspace,
            &undone,
            &ends,
        )
        .execute(&mut *db)
        .await?;
        // It closed before, so it has the rate that counted then.
        sqlx::query!(
            "UPDATE deals d SET rate = e.rate, rate_to = e.rate_to, rate_of = e.rate_of,
                rate_by = e.rate_by
            FROM deal_endings e WHERE e.workspace_id = $1 AND e.revision = $2
                AND e.deal_id = ANY($3) AND e.rate IS NOT NULL
                AND d.workspace_id = $1 AND d.id = e.deal_id AND d.currency = e.currency",
            workspace,
            revision,
            &ends,
        )
        .execute(&mut *db)
        .await?;
    }
    if left.is_empty() {
        return Ok(());
    }
    sqlx::query!(
        "UPDATE deal_endings e SET revision = $2, counts = l.moved AND $3
        FROM unnest($4::uuid[], $5::boolean[]) AS l (deal, moved)
        WHERE e.workspace_id = $1 AND e.deal_id = l.deal AND e.number =
            (SELECT max(o.number) FROM deal_endings o WHERE o.workspace_id = $1 AND o.deal_id = l.deal)",
        workspace,
        change.revision,
        undone.len() % 2 == 0,
        &left,
        &moved,
    )
    .execute(db)
    .await?;
    Ok(())
}
