//! How a deal ends, and what becomes of that when somebody opens it again.
//! `docs/adr/0023-stages-stays-and-endings.md` has the rules, and `0022-money-and-rates.md` those
//! about the rate that a closed deal keeps.
use serde_json::Value;
use sqlx::PgConnection;
use uuid::Uuid;

use super::STAGE;
use crate::platform::Failure;
use crate::records::{
    Around, Change, Description, Elsewhere, Field, Fields, Follows, KeptText, Type, Wish, said,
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
const LOST_NOTE_TEXT: Type = Type::Text {
    longest: 5000,
    lines: true,
};
pub(super) const LOST_NOTE: Description = Description::new(NOTE, "Note on losing", LOST_NOTE_TEXT);
pub(super) const LOST_IN_STAGE: Description =
    Description::choice_of("stage", LOST_IN, "Lost in").made();
pub(super) const TRY_AGAIN_ON: Description =
    Description::new(AGAIN, "Try again on", Type::Date { ahead: true })
        .elsewhere(Elsewhere::day("day(r.try_again_on)", "r.try_again_on"));
pub(super) const CLOSED_ON: Description =
    Description::new(CLOSED, "Closed", Type::Date { ahead: false })
        .elsewhere(Elsewhere::day("day(r.closed)", "r.closed"));
pub(super) const RUNS_UNTIL: Description = Description::new(
    "runs_until",
    "Runs until",
    Type::Date { ahead: true },
)
.follows()
.elsewhere(Elsewhere {
    joins: &[
        "LEFT JOIN record_options won ON won.workspace_id = r.workspace_id
                AND won.id = r.stage AND won.means = 'won'",
    ],
    ..Elsewhere::day(
        "CASE WHEN won.id IS NOT NULL THEN day(runs_until(r.closed, r.monthly, r.months)) END",
        "CASE WHEN won.id IS NOT NULL THEN runs_until(r.closed, r.monthly, r.months) END",
    )
});

/// The last time that each deal was lost before its present ending, if it ever was. All of them are
/// read at once, and not for each deal.
const LAST_LOSS: &[&str] = &[
    "LEFT JOIN (SELECT DISTINCT ON (e.deal_id) e.deal_id, e.closed,
            e.lost_because, e.lost_note
        FROM deal_endings e WHERE e.workspace_id = $1 AND e.counts AND e.ended = 'lost'
        ORDER BY e.deal_id, e.revision DESC NULLS LAST, e.number DESC) loss
        ON loss.deal_id = r.id",
];
/// The day of that loss. One that an import brought can be without a reason, and it still counts.
pub(super) const LOST_BEFORE: Description =
    Description::new("lost_before", "Lost before", Type::Date { ahead: false })
        .follows()
        .elsewhere(Elsewhere {
            joins: LAST_LOSS,
            ..Elsewhere::day("day(loss.closed)", "loss.closed")
        });
pub(super) const LOST_BEFORE_BECAUSE: Description =
    Description::choice_of(BECAUSE, "lost_before_because", "Lost before because")
        .follows()
        .elsewhere(Elsewhere {
            joins: LAST_LOSS,
            ..Elsewhere::value("loss.lost_because")
        });
pub(super) const LOST_BEFORE_NOTE: Description =
    Description::new("lost_before_note", "Note on losing before", LOST_NOTE_TEXT)
        .follows()
        .elsewhere(Elsewhere {
            joins: LAST_LOSS,
            ..Elsewhere::value("loss.lost_note")
        });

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

fn foreign(is: Option<End>) -> &'static [&'static str] {
    match is {
        None => &[CLOSED, LOST_IN, BECAUSE, NOTE, AGAIN],
        Some(End::Won) => &[PAUSED, LOST_IN, BECAUSE, NOTE, AGAIN],
        Some(End::Lost) => &[PAUSED],
    }
}

pub(super) fn barred(around: &Around<'_>, fields: &Fields, field: &str) -> bool {
    foreign(end(around, fields)).contains(&field)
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
    let foreign = foreign(is);
    for name in foreign {
        let asked = changed(after, name);
        // What the deal said before goes without a word.
        if after.remove(&Field::once(name)).is_some() && asked && !around.undoes() {
            wrong.push(*name);
        }
    }
    match is {
        None => {
            let stays = around.undoes() || around.replaces();
            let moved = !before.is_empty() && changed(after, "stage") && !stays;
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
    let is_gone = |id: &str| stages().any(|one| !one.offered() && one.id.to_string() == id);
    let nowhere = given.is_empty() && was.is_some() && !around.undoes();
    if !(nowhere || around.undoes() && given != said(before, &STAGE) && is_gone(given)) {
        return;
    }
    let open = || stages().filter(|one| one.means.is_none() && one.offered());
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

/// Give a closed deal its day. Whoever says how it ended and names no day means today, also if it had
/// ended in another way before. Gives false for a day that lies ahead, or if somebody took it away.
fn closes(around: &Around<'_>, before: &Fields, after: &mut Fields, anew: bool) -> bool {
    const DAY: Field = Field::once(CLOSED);
    let (saw, says) = (before.get(&DAY), after.get(&DAY));
    if around.undoes() {
        // Somebody can have corrected the day of the ending that goes. This one has its own.
        if let Some(day) = around.gave_up(&DAY).filter(|_| anew) {
            after.insert(DAY, day.clone());
        } else if says.is_none() {
            let day = saw.cloned().unwrap_or_else(|| around.today().into());
            after.insert(DAY, day);
        }
        return true;
    }
    if anew && (says.is_none() || says == saw && !around.names_field(&DAY)) {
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
    // An undo says it by itself, or a deal that went from won to lost would get one that is made up.
    if anew
        && !around.undoes()
        && !after.contains_key(&WHERE)
        && let Some(stage) = open
    {
        after.insert(WHERE, stage.clone());
    }
    // An undo that ends it again puts back what was there, also what an import brought without a reason.
    // It takes none away from a deal that stays lost.
    after.contains_key(&WHY)
        || if anew {
            around.undoes()
        } else {
            !before.contains_key(&WHY)
        }
}

/// Whether this wish can win a deal or give a won one another company, and so make a customer.
pub(super) fn wins(around: &Around<'_>, wish: &Wish) -> bool {
    let company = wish.fields.get(&super::people::COMPANY);
    match wish.fields.get(&STAGE) {
        Some(stage) => is_won(around, stage.as_ref()),
        None => company.is_some_and(Option::is_some),
    }
}

fn is_won(around: &Around<'_>, stage: Option<&Value>) -> bool {
    let stage = stage.map(|stage| Fields::from([(STAGE, stage.clone())]));
    stage.is_some_and(|stage| end(around, &stage) == Some(End::Won))
}

/// The companies that become a customer because of these wishes, which `wins` let through. None if
/// the workspace does not want that.
pub(super) async fn customers(
    db: &mut PgConnection,
    workspace: Uuid,
    wishes: &[Wish],
) -> Result<Vec<Follows>, Failure> {
    let (mut deals, mut wins) = (Vec::new(), Vec::new());
    let (mut said, mut companies) = (Vec::new(), Vec::new());
    for wish in wishes {
        let company = wish.fields.get(&super::people::COMPANY);
        let id = company.and_then(Option::as_ref);
        let id = id.and_then(|link| link["id"].as_str()?.parse::<Uuid>().ok());
        deals.push(wish.id);
        wins.push(wish.fields.contains_key(&STAGE));
        said.push(company.is_some());
        companies.push(id);
    }
    // One that is won already changes nobody, unless it gets another company.
    let rows = sqlx::query!(
        r#"SELECT DISTINCT found.company AS "company!", o.id::text AS "customer!"
        FROM unnest($2::uuid[], $3::boolean[], $4::boolean[], $5::uuid[])
            AS w (deal, wins, said, company)
        LEFT JOIN deals d ON d.workspace_id = $1 AND d.id = w.deal
        LEFT JOIN record_options s ON s.workspace_id = $1 AND s.id = d.stage
        CROSS JOIN LATERAL (SELECT CASE WHEN w.said THEN w.company ELSE d.company END) found (company)
        JOIN record_options o ON o.workspace_id = $1 AND o.list = 'status'
            AND o.means = 'customer' AND o.removed_at IS NULL
        WHERE found.company IS NOT NULL
            AND CASE WHEN s.means = 'won' THEN found.company IS DISTINCT FROM d.company
                ELSE w.wins END
            AND NOT EXISTS (SELECT FROM crm_settings c
                WHERE c.workspace_id = $1 AND NOT c.won_makes_customer)"#,
        workspace,
        &deals,
        &wins,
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

/// How many deals get their rate in one save. A workspace waits meanwhile.
const AT_ONCE: u16 = 1000;

/// How many deals closed without a rate, now or before, and have one since.
pub(in crate::native_blocks::crm) struct Kept(usize);

impl Kept {
    pub(in crate::native_blocks::crm) const fn any(&self) -> bool {
        self.0 > 0
    }

    /// Whether there can be more of them than one save writes.
    pub(in crate::native_blocks::crm) const fn is_part(&self) -> bool {
        self.0 >= AT_ONCE as usize
    }
}

/// Give closed deals that have no rate the one that counts now, and so for each earlier ending: an undo
/// can bring that back. Without `these` it is any of the workspace, up to as many as one save should
/// write. A rate that somebody typed has no day, so it is that of today. Whoever calls this holds the
/// currencies of the workspace, see `rates.rs`.
pub(super) async fn keep_rates(
    db: &mut PgConnection,
    workspace: Uuid,
    these: Option<&[Uuid]>,
) -> Result<Kept, Failure> {
    let without = sqlx::query_scalar!(
        "WITH known AS (SELECT r.currency FROM rates_of($1) r)
        SELECT id FROM deals WHERE workspace_id = $1 AND id IN (
            SELECT d.id FROM deals d WHERE d.workspace_id = $1
                AND ($2::uuid[] IS NULL OR d.id = ANY($2)) AND d.closed IS NOT NULL
                AND d.rate IS NULL AND d.currency IS NOT NULL
                AND d.currency IN (SELECT k.currency FROM known k)
            UNION ALL SELECT e.deal_id FROM deal_endings e WHERE e.workspace_id = $1
                AND ($2::uuid[] IS NULL OR e.deal_id = ANY($2))
                AND e.rate IS NULL AND e.currency IS NOT NULL
                AND e.currency IN (SELECT k.currency FROM known k))
        ORDER BY id LIMIT $3 FOR NO KEY UPDATE",
        workspace,
        these,
        i64::from(AT_ONCE),
    )
    .fetch_all(&mut *db)
    .await?;
    if without.is_empty() {
        return Ok(Kept(0));
    }
    sqlx::query!(
        "WITH now AS MATERIALIZED (SELECT r.currency, r.rate, w.currency AS leads_to, r.given_by,
                coalesce(r.day, (now() AT TIME ZONE w.time_zone)::date) AS day
            FROM workspaces w CROSS JOIN rates_of($1) r WHERE w.id = $1),
        before AS (UPDATE deal_endings e SET rate = n.rate, rate_to = n.leads_to,
                rate_by = n.given_by, rate_of = n.day
            FROM now n WHERE e.workspace_id = $1 AND e.deal_id = ANY($2)
                AND n.currency = e.currency AND e.rate IS NULL)
        UPDATE deals d SET rate = n.rate, rate_to = n.leads_to, rate_by = n.given_by,
            rate_of = n.day
        FROM now n WHERE d.workspace_id = $1 AND d.id = ANY($2) AND n.currency = d.currency
            AND d.closed IS NOT NULL AND d.rate IS NULL",
        workspace,
        &without,
    )
    .execute(db)
    .await?;
    Ok(Kept(without.len()))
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
    // Also those that were open before and are now. They can have ended in between, in one run.
    let mut about = Vec::new();
    for (((id, was, now), (_, from, to)), (_, saw, says)) in closed.zip(stages).zip(values) {
        let currency = |value: Option<&serde_json::Value>| Some(value?["currency"].clone());
        let goes_on = from == to;
        if goes_on && (was.is_none() || currency(saw) == currency(says)) {
            continue;
        }
        about.push(id);
        if was.is_some() {
            left.push(id);
            moved.push(!goes_on);
        }
        if now.is_some() {
            ends.push(id);
        }
    }
    let all: Vec<_> = change.with(&day).collect();
    if !all.is_empty() {
        keep_rates(&mut *db, workspace, Some(&all)).await?;
    }
    if about.is_empty() {
        return Ok(());
    }
    // The changes that this puts back in force. Whoever takes one of them back once more finds the
    // ending by it.
    let mut holds_again = Vec::new();
    if change.takes_back {
        holds_again = end_again(&mut *db, workspace, change.revision, &about, &ends).await?;
    } else {
        // In a currency that it had before in this ending it has the rate of then. So an amount that
        // somebody empties and types again is worth the same.
        sqlx::query!(
            "UPDATE deals d SET rate = e.rate, rate_to = e.rate_to, rate_of = e.rate_of,
                rate_by = e.rate_by
            FROM deals n CROSS JOIN LATERAL (SELECT o.* FROM deal_endings o
                WHERE o.workspace_id = $1 AND o.deal_id = n.id AND o.currency = n.currency
                    AND o.rate IS NOT NULL AND NOT o.counts AND o.revision >
                        (SELECT s.revision FROM deal_stays s WHERE s.workspace_id = $1
                            AND s.deal_id = n.id AND s.counts ORDER BY s.number DESC LIMIT 1)
                ORDER BY o.number DESC LIMIT 1) e
            WHERE n.workspace_id = $1 AND n.id = ANY($2) AND d.workspace_id = $1 AND d.id = n.id",
            workspace,
            &ends,
        )
        .execute(&mut *db)
        .await?;
    }
    sqlx::query!(
        "UPDATE deal_endings e SET counts = l.moved AND $3, revision = coalesce(
            (SELECT min(o.revision) FROM deal_endings o WHERE o.workspace_id = $1
                AND o.deal_id = l.deal AND o.revision = ANY($6)), $2)
        FROM unnest($4::uuid[], $5::boolean[]) AS l (deal, moved)
        WHERE e.workspace_id = $1 AND e.deal_id = l.deal AND e.number =
            (SELECT max(o.number) FROM deal_endings o WHERE o.workspace_id = $1 AND o.deal_id = l.deal)",
        workspace,
        change.revision,
        !change.takes_back,
        &left,
        &moved,
        &holds_again,
    )
    .execute(&mut *db)
    .await?;
    if holds_again.is_empty() {
        return Ok(());
    }
    // Each of them that moved the deal ended something, also if there were several in one run. The
    // newest of each says what the deal said last.
    sqlx::query!(
        "UPDATE deal_endings e SET counts = true
        WHERE e.workspace_id = $1 AND e.deal_id = ANY($2) AND e.revision = ANY($3)
            AND EXISTS (SELECT FROM deal_stays s WHERE s.workspace_id = $1
                AND s.deal_id = e.deal_id AND s.revision = e.revision)
            AND NOT EXISTS (SELECT FROM deal_endings o WHERE o.workspace_id = $1
                AND o.deal_id = e.deal_id AND o.revision = e.revision AND o.number > e.number)",
        workspace,
        &about,
        &holds_again,
    )
    .execute(db)
    .await?;
    Ok(())
}

/// An undo takes back how the deals that it is `about` ended meanwhile. Those that it `ends` have the
/// rate that counted when they ended before. Returns the changes that it puts back in force.
async fn end_again(
    db: &mut PgConnection,
    workspace: Uuid,
    revision: i64,
    about: &[Uuid],
    ends: &[Uuid],
) -> Result<Vec<i64>, Failure> {
    let taken_back = sqlx::query!(
        r#"SELECT revision AS "revision!", depth AS "depth!" FROM undone_by($1, $2)"#,
        workspace,
        revision,
    )
    .fetch_all(&mut *db)
    .await?;
    let mut holds_again = Vec::new();
    let deepest = taken_back.iter().map(|one| one.depth).max();
    if let Some(deepest) = deepest.filter(|depth| depth % 2 == 0) {
        let first = taken_back.iter().filter(|one| one.depth == deepest);
        holds_again = first.map(|one| one.revision).collect();
    }
    let undone: Vec<_> = taken_back.iter().map(|one| one.revision).collect();
    // Those that hold no longer. The deal ends now in their place.
    let ended_by = taken_back.iter().filter(|one| one.depth % 2 == 1);
    let ended_by: Vec<_> = ended_by.map(|one| one.revision).collect();
    sqlx::query!(
        "UPDATE deal_endings SET counts = false
        WHERE workspace_id = $1 AND revision = ANY($2) AND deal_id = ANY($3) AND counts",
        workspace,
        &undone,
        about,
    )
    .execute(&mut *db)
    .await?;
    // It closed before, so it has the rate that counted then.
    sqlx::query!(
        "UPDATE deals d SET rate = e.rate, rate_to = e.rate_to, rate_of = e.rate_of,
            rate_by = e.rate_by
        FROM (SELECT DISTINCT ON (o.deal_id) o.* FROM deal_endings o
            WHERE o.workspace_id = $1 AND o.revision = ANY($2) AND o.deal_id = ANY($3)
            ORDER BY o.deal_id, o.revision, o.number) e
        WHERE e.rate IS NOT NULL
            AND d.workspace_id = $1 AND d.id = e.deal_id AND d.currency = e.currency",
        workspace,
        &ended_by,
        ends,
    )
    .execute(&mut *db)
    .await?;
    Ok(holds_again)
}

/// What somebody typed about the losses of these deals before the present one.
pub(super) async fn texts(
    db: &mut PgConnection,
    workspace: Uuid,
    these: &[Uuid],
) -> Result<Vec<KeptText>, Failure> {
    let rows = sqlx::query!(
        r#"SELECT deal_id, number, lost_note AS "note!" FROM deal_endings
        WHERE workspace_id = $1 AND deal_id = ANY($2) AND lost_note IS NOT NULL"#,
        workspace,
        these,
    )
    .fetch_all(db)
    .await?;
    let notes = rows.into_iter().map(|row| KeptText {
        record: row.deal_id,
        number: row.number.into(),
        field: None,
        text: row.note,
    });
    Ok(notes.collect())
}

pub(super) async fn rewrite(
    db: &mut PgConnection,
    workspace: Uuid,
    notes: &[KeptText],
) -> Result<(), Failure> {
    let deals: Vec<_> = notes.iter().map(|one| one.record).collect();
    let numbers: Vec<_> = notes.iter().map(|one| one.number).collect();
    let texts: Vec<_> = notes.iter().map(|one| one.text.clone()).collect();
    sqlx::query!(
        "UPDATE deal_endings e SET lost_note = n.note
        FROM unnest($2::uuid[], $3::bigint[], $4::text[]) AS n (deal, number, note)
        WHERE e.workspace_id = $1 AND e.deal_id = n.deal AND e.number = n.number",
        workspace,
        &deals,
        &numbers,
        &texts,
    )
    .execute(db)
    .await?;
    Ok(())
}
