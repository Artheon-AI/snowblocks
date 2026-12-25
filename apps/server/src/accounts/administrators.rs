//! Who administers the instance. All administrators have the same powers, also over each other,
//! so each can help the others back in. `docs/adr/0004-accounts-and-sign-in.md` says why.
//!
//! One always stays. Whatever this file or anyone at the database gets wrong, PostgreSQL refuses
//! to save it, see `migrations/010_administrators.sql`.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;
use uuid::Uuid;

use super::passwords::{Happened, confirm};
use super::turn::{AccountTurn, person};
use crate::platform::{AccountContext, Database, Failure, id};

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ChangeAdministrator {
    pub actor: AccountContext,
    /// The administrator's own password.
    pub password: String,
    /// Who becomes an administrator or stops being one.
    pub account_id: String,
}

/// Someone whom an administrator does something about.
pub(super) struct Target {
    pub(super) id: Uuid,
    pub(super) instance_admin: bool,
}

/// Hold the account of an instance administrator and the one they do something about, which may
/// be their own. `checked` is the hash that their password was right for, if they entered it.
pub(super) async fn hold_target(
    db: &Database,
    actor: &AccountContext,
    token: &str,
    target: &str,
    checked: Option<&str>,
) -> Result<(AccountTurn, Target), Failure> {
    let target = id(target);
    let (mut turn, now) = AccountTurn::take_with(db, actor, token, target).await?;
    if !now.instance_admin {
        return Err(Failure::Forbidden);
    }
    if checked.is_some_and(|hash| hash != now.password_hash) {
        return Err(Failure::AccessChanged);
    }
    let target = sqlx::query_as!(
        Target,
        "SELECT id, instance_admin FROM accounts WHERE id = $1",
        target,
    )
    .fetch_optional(turn.db())
    .await?
    .ok_or(Failure::Forbidden)?;
    Ok((turn, target))
}

/// Make someone an administrator, or end that. Repeating it changes nothing more.
pub(crate) async fn set_administrator(
    db: &Database,
    input: ChangeAdministrator,
    token: &str,
    administrator: bool,
) -> Result<(), Failure> {
    let seen = person(db, &input.actor, token).await?;
    if !seen.instance_admin {
        // They stopped, and the answer got lost.
        let stopped = !administrator && id(&input.account_id) == Some(seen.id);
        return if stopped {
            Ok(())
        } else {
            Err(Failure::Forbidden)
        };
    }
    confirm(db, &seen, input.password).await?;

    let checked = Some(&*seen.password_hash);
    let (mut turn, target) =
        hold_target(db, &input.actor, token, &input.account_id, checked).await?;
    if target.instance_admin == administrator {
        return Ok(());
    }
    let changed = sqlx::query!(
        "UPDATE accounts SET instance_admin = $2 WHERE id = $1",
        target.id,
        administrator,
    )
    .execute(turn.db())
    .await;
    // An update cannot ask for this, so here an error of the database is a refusal. Nothing more
    // can happen in this turn then.
    if let Err(sqlx::Error::Database(error)) = &changed
        && error.constraint() == Some("keeps_administrator")
    {
        return Err(Failure::LastAdministrator);
    }
    changed?;
    let by = Some(turn.account);
    let what = if administrator {
        Happened::AdministratorMade
    } else {
        // Whoever was removed could otherwise use one to come back as someone else.
        end_links_of(&mut turn, target.id).await?;
        Happened::AdministratorRemoved
    };
    turn.note(target.id, what, by, None).await?;
    turn.commit().await
}

/// End every open link that this person made, and tell those whom they were for.
async fn end_links_of(turn: &mut AccountTurn, maker: Uuid) -> Result<(), Failure> {
    let by = Some(turn.account);
    let ended = sqlx::query_scalar!(
        "UPDATE password_resets SET ended = 'cancelled', ended_at = clock_timestamp()
        WHERE made_by = $1 AND ended IS NULL RETURNING account_id",
        maker,
    )
    .fetch_all(turn.db())
    .await?;
    for account in ended {
        turn.note(account, Happened::LinkCancelled, by, None)
            .await?;
    }
    Ok(())
}
