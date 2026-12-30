//! The other currencies of a workspace, and what one of each is worth in its own. A person types that,
//! or the bank says it, see `bank.rs`. `docs/adr/0022-money-and-rates.md` has the rules, and
//! `025_deals.sql` the arithmetic, because only the database counts with the rates.
use serde::{Deserialize, Serialize};
use snowblocks_actions::amount::CURRENCIES;
use snowblocks_actions::rate::exact;
use sqlx::PgConnection;
use tokio::time::{Duration, sleep};
use utoipa::ToSchema;
use uuid::Uuid;

use super::deals;
use crate::bank::{Bank, Published, Refusal};
use crate::platform::{Database, Failure, Write, after};

/// How often the server asks itself whether the bank has something new.
const ROUND: Duration = Duration::from_mins(10);
/// So many currencies a workspace has beside its own.
const MOST: i64 = 20;
/// What stands for a currency that the workspace does not have.
const NONE: &str = "none";
/// What stands for the rate of the day.
const DAILY: &str = "daily";

/// Another currency of the workspace.
#[derive(Serialize, ToSchema)]
pub(crate) struct OtherCurrency {
    /// By its ISO code, such as `GBP`.
    currency: String,
    /// What one of it is worth in the currency of the workspace, as an exact text. Missing if nobody
    /// knows it.
    #[serde(skip_serializing_if = "Option::is_none")]
    rate: Option<String>,
    /// Whether somebody typed it. Otherwise it is the rate of the day.
    typed: bool,
    /// The day of which the rate of the day is. Missing for one that somebody typed.
    #[serde(skip_serializing_if = "Option::is_none")]
    day: Option<String>,
    /// Whether that day is so long ago that it matters.
    old: bool,
    /// How many open deals keep it from being removed: without a rate of the bank nobody would know
    /// what they are worth. Missing if nothing does.
    #[serde(skip_serializing_if = "Option::is_none")]
    used: Option<i64>,
}

/// What is to happen to one other currency. Each of the two is `none` if the workspace does not have
/// it, `daily` for the rate of the day, or what one of it is worth in the currency of the workspace,
/// such as `1.153`.
#[derive(Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChangeCurrency {
    /// By its ISO code, such as `GBP`.
    currency: String,
    /// What the person saw.
    from: String,
    to: String,
}

/// Ask the bank each time it has something new, until the server stops. Deals that closed without a
/// rate take one also if the bank is never asked.
pub(crate) async fn ask_daily(db: Database, bank: Bank) {
    let asking = async {
        loop {
            go_round(&db, &bank).await;
            sleep(ROUND).await;
        }
    };
    tokio::select! {
        () = asking => {}
        () = db.live.stopped() => {}
    }
}

/// Bring the rates that are new, and give them to whoever waits for one.
pub(crate) async fn go_round(db: &Database, bank: &Bank) {
    // Without a database or the internet a later round comes to it.
    let _ = ask_if_due(db, bank).await;
    // Those that closed when there was no rate, and more of them than fit into the save that brought
    // one.
    let _ = keep_first(db).await;
}

/// Ask, if a workspace has a second currency and the bank could have something new. Nothing waits
/// for the answer: until it is there, the last rates count.
async fn ask_if_due(db: &Database, bank: &Bank) -> Result<(), Failure> {
    if !bank.is_asked() {
        return Ok(());
    }
    let mut write = Write::begin(db).await?;
    // Whoever comes at the same moment finds that it was just asked.
    let due = sqlx::query!(
        "UPDATE installation SET rates_asked_at = clock_timestamp()
        WHERE rates_are_due(clock_timestamp(), rates_asked_at, rates_answered_at,
                (SELECT max(b.day) FROM bank_rates b WHERE b.currency = 'EUR'))
            AND EXISTS (SELECT FROM workspaces_with_rates())",
    )
    .execute(write.db())
    .await?;
    if due.rows_affected() == 0 {
        return Ok(());
    }
    write.commit().await?;
    let refused = match bank.published().await {
        Ok(published) => {
            if keep(db, &published).await? {
                return Ok(());
            }
            "it has a day that is still to come"
        }
        Err(Refusal::NoAnswer) => return Ok(()),
        Err(Refusal::NotUnderstood(why)) => why,
    };
    tracing::warn!("The rates of the bank were refused: {refused}");
    Ok(())
}

/// Keep what the bank published for good. Gives false for a day that cannot be.
async fn keep(db: &Database, published: &Published) -> Result<bool, Failure> {
    let euro = [("EUR".to_owned(), "1".to_owned())];
    let all = published.rates.clone().into_iter().chain(euro);
    let (currencies, rates): (Vec<_>, Vec<_>) = all.unzip();
    let mut write = Write::begin(db).await?;
    let answered = sqlx::query!(
        "UPDATE installation SET rates_answered_at = clock_timestamp()
        WHERE $1::text::date <= (clock_timestamp() AT TIME ZONE 'Europe/Berlin')::date + 1",
        published.day,
    )
    .execute(write.db())
    .await?;
    if answered.rows_affected() == 0 {
        return Ok(false);
    }
    // A rate never changes: closed deals may have it.
    sqlx::query!(
        "INSERT INTO bank_rates (currency, day, rate)
        SELECT one.currency, $1::text::date, one.rate::numeric
        FROM unnest($2::text[], $3::text[]) one (currency, rate)
        ON CONFLICT DO NOTHING",
        published.day,
        &currencies,
        &rates,
    )
    .execute(write.db())
    .await?;
    write.commit().await?;
    Ok(true)
}

/// Hold the currencies of the workspace alone. Every save of records holds them too, together with the
/// others, before it reads or locks anything else, see `records/save/enter.rs`. So no deal gets an
/// amount in a currency that goes at this moment, or a rate to one that the workspace no longer has.
/// The statement after this one sees every save that came first.
async fn alone(db: &mut PgConnection, workspace: Uuid) -> Result<(), Failure> {
    sqlx::query!(
        "SELECT pg_advisory_xact_lock(hashtextextended($1::uuid || '/currency', 0))",
        workspace,
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Give every closed deal without a rate the first one that is there. Each workspace gets them apart
/// from the others, and many of them in parts, so that nobody waits long.
async fn keep_first(db: &Database) -> Result<(), Failure> {
    let workspaces = sqlx::query_scalar!(
        r#"SELECT workspace_id AS "workspace!" FROM deals
        WHERE closed IS NOT NULL AND rate IS NULL AND currency IS NOT NULL
        UNION SELECT workspace_id FROM deal_endings WHERE rate IS NULL AND currency IS NOT NULL"#,
    )
    .fetch_all(db.pool()?)
    .await?;
    let mut all = Ok(());
    for workspace in workspaces {
        // The next round comes to one where this failed.
        all = all.and(keep_first_in(db, workspace).await);
    }
    all
}

async fn keep_first_in(db: &Database, workspace: Uuid) -> Result<(), Failure> {
    loop {
        let mut write = Write::begin(db).await?;
        // Whoever changes the currencies at this moment waits, or this waits for them.
        sqlx::query!(
            "SELECT pg_advisory_xact_lock_shared(hashtextextended($1::uuid || '/currency', 0))",
            workspace,
        )
        .execute(write.db())
        .await?;
        let kept = deals::keep_rates(write.db(), workspace).await?;
        if !kept.any() {
            return Ok(());
        }
        // The open pages read their sums again, see `people_mark`.
        sqlx::query!("SELECT pg_notify('snowblocks', $1::uuid::text)", workspace)
            .execute(write.db())
            .await?;
        write.commit().await?;
        if !kept.is_part() {
            return Ok(());
        }
    }
}

/// The other currencies of a workspace, by their codes. Friday's rate counts on a Tuesday after two
/// holidays, so only one that is older than four days is worth a word.
pub(super) async fn read(
    db: &mut PgConnection,
    workspace: Uuid,
) -> Result<Vec<OtherCurrency>, Failure> {
    let all = sqlx::query_as!(
        OtherCurrency,
        r#"SELECT c.currency AS "currency!", trim_scale(round(r.rate, 12))::text AS rate,
            c.rate IS NOT NULL AS "typed!", day(r.day) AS day,
            coalesce(r.day < (now() AT TIME ZONE 'Europe/Berlin')::date - 4, false) AS "old!",
            CASE WHEN NOT EXISTS (SELECT FROM bank_rate(c.currency, w.currency)) THEN
                (SELECT nullif(count(*), 0) FROM deals d WHERE d.workspace_id = $1
                    AND d.currency = c.currency AND d.closed IS NULL AND d.trashed_at IS NULL)
            END AS used
        FROM workspace_currencies c JOIN workspaces w ON w.id = c.workspace_id
        LEFT JOIN rates_of($1) r ON r.currency = c.currency
        WHERE c.workspace_id = $1 ORDER BY c.currency"#,
        workspace,
    )
    .fetch_all(db)
    .await?;
    Ok(all)
}

/// Add another currency, change its rate or remove it.
pub(super) async fn change(
    db: &mut PgConnection,
    workspace: Uuid,
    wish: ChangeCurrency,
) -> Result<(), Failure> {
    let ChangeCurrency { currency, from, to } = wish;
    let read = |given: String| match &*given {
        NONE | DAILY => Ok(given),
        rate => exact(rate).ok_or(Failure::InvalidRate),
    };
    let (from, to) = (read(from)?, read(to)?);
    alone(db, workspace).await?;
    let now = sqlx::query!(
        r#"SELECT w.currency AS "own!", c.workspace_id IS NOT NULL AS "there!",
            trim_scale(round(c.rate, 12))::text AS typed,
            (SELECT count(*) FROM workspace_currencies o WHERE o.workspace_id = w.id) AS "count!",
            EXISTS (SELECT FROM bank_rate($2, w.currency)) AS "listed!",
            (SELECT count(*) FROM deals d WHERE d.workspace_id = w.id AND d.currency = $2
                AND d.closed IS NULL AND d.trashed_at IS NULL) AS "used!"
        FROM workspaces w
        LEFT JOIN workspace_currencies c ON c.workspace_id = w.id AND c.currency = $2
        WHERE w.id = $1"#,
        workspace,
        currency,
    )
    .fetch_one(&mut *db)
    .await?;
    if !CURRENCIES.contains(&&*currency) || currency == now.own {
        return Err(Failure::InvalidCurrency);
    }
    let saved = match now.typed {
        Some(rate) => rate,
        None if now.there => DAILY.to_owned(),
        None => NONE.to_owned(),
    };
    let to = after(saved, &from, to).ok_or(Failure::SettingsChanged)?;
    if to == NONE {
        // With a rate of the bank they are still worth something.
        if now.used > 0 && !now.listed {
            return Err(Failure::CurrencyUsed { deals: now.used });
        }
        sqlx::query!(
            "DELETE FROM workspace_currencies WHERE workspace_id = $1 AND currency = $2",
            workspace,
            currency,
        )
        .execute(db)
        .await?;
        return Ok(());
    }
    if !now.there && now.count >= MOST {
        return Err(Failure::CurrencyLimit);
    }
    sqlx::query!(
        "INSERT INTO workspace_currencies (workspace_id, currency, rate)
        VALUES ($1, $2, $3::text::numeric)
        ON CONFLICT (workspace_id, currency) DO UPDATE SET rate = EXCLUDED.rate
        -- What a change of the workspace worked out has more digits than anybody sees.
        WHERE round(workspace_currencies.rate, 12) IS DISTINCT FROM EXCLUDED.rate",
        workspace,
        currency,
        (to != DAILY).then_some(to),
    )
    .execute(&mut *db)
    .await?;
    deals::keep_rates(db, workspace).await?;
    Ok(())
}

/// The workspace gets another currency, `to`, and has its old one until this is over. No deal
/// changes. What closed deals kept leads there through one factor. It stays once a deal closed in
/// that currency, so whoever goes back finds the first numbers. Until then the rate of today
/// replaces it, so that nobody has to live with one that was mistyped.
pub(super) async fn follow(
    db: &mut PgConnection,
    workspace: Uuid,
    to: &str,
) -> Result<(), Failure> {
    alone(db, workspace).await?;
    let now = sqlx::query!(
        r#"SELECT w.currency AS own,
            coalesce(
                (SELECT c.rate FROM workspace_currencies c
                    WHERE c.workspace_id = w.id AND c.currency = $2),
                (SELECT b.rate FROM bank_rate($2, w.currency) b)
            )::text AS rate,
            EXISTS (SELECT FROM deals d WHERE d.workspace_id = w.id AND d.currency IS NOT NULL)
                OR EXISTS (SELECT FROM deal_endings e
                    WHERE e.workspace_id = w.id AND e.currency IS NOT NULL)
                OR EXISTS (SELECT FROM workspace_currencies c
                    WHERE c.workspace_id = w.id AND c.currency <> $2 AND c.rate IS NOT NULL)
                AS "needed!"
        FROM workspaces w WHERE w.id = $1"#,
        workspace,
        to,
    )
    .fetch_one(&mut *db)
    .await?;
    if now.own == to {
        return Ok(());
    }
    let Some(rate) = now.rate else {
        if now.needed {
            return Err(Failure::NoRate);
        }
        // Nothing here is worth anything yet, so nothing has to lead from one to the other.
        sqlx::query!(
            "WITH factors AS (DELETE FROM currency_factors WHERE workspace_id = $1)
            DELETE FROM workspace_currencies WHERE workspace_id = $1 AND currency = $2",
            workspace,
            to,
        )
        .execute(db)
        .await?;
        return Ok(());
    };
    sqlx::query!(
        "INSERT INTO currency_factors (workspace_id, currency, factor)
        SELECT $1, $2, 1 WHERE NOT EXISTS
            (SELECT FROM currency_factors f WHERE f.workspace_id = $1)",
        workspace,
        now.own,
    )
    .execute(&mut *db)
    .await?;
    sqlx::query!(
        "INSERT INTO currency_factors (workspace_id, currency, factor)
        SELECT $1, $3, round(f.factor * $4::text::numeric, 60)
        FROM currency_factors f WHERE f.workspace_id = $1 AND f.currency = $2
        ON CONFLICT (workspace_id, currency) DO UPDATE SET factor = EXCLUDED.factor
        WHERE NOT EXISTS (SELECT FROM deals d WHERE d.workspace_id = $1 AND d.rate_to = $3)
            AND NOT EXISTS (SELECT FROM deal_endings e
                WHERE e.workspace_id = $1 AND e.rate_to = $3)",
        workspace,
        now.own,
        to,
        rate,
    )
    .execute(&mut *db)
    .await?;
    // A typed rate led to the old currency. Where the bank has none, dropping it would lose what
    // those deals are worth, so it is worked out for the new one.
    sqlx::query!(
        "WITH old AS (SELECT $2::text AS currency, 1::numeric AS rate WHERE $5),
            led AS (SELECT c.currency, c.rate FROM workspace_currencies c
                WHERE c.workspace_id = $1 AND c.currency <> $3 AND c.rate IS NOT NULL
                UNION ALL SELECT * FROM old),
            gone AS (DELETE FROM workspace_currencies
                WHERE workspace_id = $1 AND currency = $3)
        INSERT INTO workspace_currencies (workspace_id, currency, rate)
        SELECT $1, l.currency, CASE WHEN NOT EXISTS (SELECT FROM bank_rate(l.currency, $3))
            THEN greatest(round(round(l.rate, 40) / $4::text::numeric, 24), 0.000000000001) END
        FROM led l
        ON CONFLICT (workspace_id, currency) DO UPDATE SET rate = EXCLUDED.rate",
        workspace,
        now.own,
        to,
        rate,
        now.needed,
    )
    .execute(db)
    .await?;
    Ok(())
}
