//! The time zone and the currency of a workspace, and the settings of its CRM: who changes them,
//! who sees them and who hears of it.
use serde_json::{Value, json};

use super::actions::joins;
use super::names::mark;
use super::{Business, Guest, Person, connect};
use crate::bank::Bank;
use crate::config::ServerConfig;
use crate::native_blocks::crm;
use crate::platform::{Database, Failure, WorkspaceContext, secret};
use crate::workspaces::{change_settings, create, open};

pub(super) fn context(who: &Person) -> WorkspaceContext {
    serde_json::from_value(serde_json::to_value(&who.context).unwrap()).unwrap()
}

/// The time zone and the currency, as this member sees them.
async fn seen(db: &Database, who: &Person) -> [String; 2] {
    let found = open(db, context(who), &who.token).await.unwrap();
    [found.time_zone, found.currency]
}

async fn set(db: &Database, who: &Person, from: [&str; 2], to: [&str; 2]) -> Result<(), Failure> {
    let both = |[zone, currency]: [&str; 2]| json!({ "time_zone": zone, "currency": currency });
    let wish = who.asks(json!({ "from": both(from), "to": both(to) }));
    change_settings(db, crm::KINDS, wish, &who.token, &who.context.workspace_id).await
}

/// One that nobody asks.
fn bank() -> Bank {
    Bank::new(&ServerConfig::from_vars(|_| None).unwrap())
}

async fn creates_companies(db: &Database, who: &Person) -> Result<Value, Failure> {
    let settings = crm::settings(db, &bank(), context(who), &who.token).await?;
    Ok(serde_json::to_value(settings).unwrap()["creates_companies"].take())
}

async fn set_crm(db: &Database, who: &Person, wanted: bool) -> Result<(), Failure> {
    let wish = who.asks(json!({ "creates_companies": wanted }));
    crm::change_settings(db, wish, &who.token, &who.context.workspace_id).await
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn managers_set_the_time_zone_and_the_currency_and_everyone_sees_them() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let (owner, admin) = (&business.owner, &business.admin);
    let editor = joins(&db, &business, "editor").await;
    let viewer = joins(&db, &business, "viewer").await;
    // One that existed before anyone could choose.
    let first = ["UTC", "EUR"];
    assert_eq!(seen(&db, &viewer).await, first);

    let prague = ["Europe/Prague", "CZK"];
    // Again after a lost reply.
    for _ in 0..2 {
        assert_eq!(set(&db, owner, first, prague).await, Ok(()));
    }
    for who in [owner, admin, &editor, &viewer] {
        assert_eq!(seen(&db, who).await, prague);
    }
    // A page that still shows the first ones changes only what it means to change.
    let late = set(&db, admin, first, ["America/New_York", "EUR"]).await;
    assert_eq!(late, Err(Failure::SettingsChanged));
    assert_eq!(
        set(&db, admin, prague, ["Europe/Prague", "USD"]).await,
        Ok(())
    );
    let late = set(&db, owner, prague, ["Asia/Tokyo", "CZK"]).await;
    assert_eq!(late, Ok(()));
    assert_eq!(seen(&db, &viewer).await, ["Asia/Tokyo", "USD"]);

    let now = ["Asia/Tokyo", "USD"];
    for zone in ["Asia/Tokio", "asia/tokyo", "CZK3", "Factory", ""] {
        let refused = set(&db, owner, now, [zone, "USD"]).await;
        assert_eq!(refused, Err(Failure::InvalidTimeZone), "{zone}");
    }
    for currency in ["Euro", "eur", "XYZ", ""] {
        let refused = set(&db, owner, now, ["Asia/Tokyo", currency]).await;
        assert_eq!(refused, Err(Failure::InvalidCurrency), "{currency}");
    }
    // They hear that they may not, and not what is wrong with the value.
    for who in [&editor, &viewer] {
        for wanted in [first, ["Nowhere", "XYZ"]] {
            assert_eq!(set(&db, who, now, wanted).await, Err(Failure::Forbidden));
        }
    }
    assert_eq!(seen(&db, owner).await, now);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn managers_set_up_the_crm_and_everyone_sees_how() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let elsewhere = Business::start(&db).await;
    let editor = joins(&db, &business, "editor").await;
    let viewer = joins(&db, &business, "viewer").await;
    let everyone = [&business.owner, &business.admin, &editor, &viewer];
    for (who, wanted) in [(&business.owner, false), (&business.admin, true)] {
        assert_eq!(creates_companies(&db, &viewer).await, Ok((!wanted).into()));
        for _ in 0..2 {
            assert_eq!(set_crm(&db, who, wanted).await, Ok(()));
        }
        for reader in everyone {
            assert_eq!(creates_companies(&db, reader).await, Ok(wanted.into()));
        }
    }
    for who in [&editor, &viewer] {
        assert_eq!(set_crm(&db, who, false).await, Err(Failure::Forbidden));
    }
    let stranger = Person {
        context: super::context(
            db.id().unwrap(),
            elsewhere.owner.account,
            business.workspace,
            business.owner.membership,
        ),
        ..elsewhere.owner
    };
    let refused = creates_companies(&db, &stranger).await;
    assert_eq!(refused, Err(Failure::Forbidden));
    assert_eq!(
        set_crm(&db, &stranger, false).await,
        Err(Failure::Forbidden)
    );
    assert_eq!(creates_companies(&db, &viewer).await, Ok(true.into()));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_changed_setting_tells_everyone_in_the_workspace_and_nobody_else() {
    let db = connect().await;
    let business = Business::start(&db).await;
    let elsewhere = Business::start(&db).await.owner;
    let owner = &business.owner;
    let viewer = joins(&db, &business, "viewer").await;
    let marks = async || (mark(&db, &viewer).await, mark(&db, &elsewhere).await);
    let first = ["UTC", "EUR"];
    let before = marks().await;
    let mut last = before.0;
    let mut hears = async |changed: Result<(), Failure>| {
        changed.unwrap();
        let after = marks().await;
        assert_ne!(after.0, last);
        assert_eq!(after.1, before.1);
        last = after.0;
    };
    hears(set(&db, owner, first, ["Asia/Tokyo", "EUR"]).await).await;
    hears(set(&db, owner, first, ["UTC", "USD"]).await).await;
    hears(set_crm(&db, owner, false).await).await;
}

/// The browser says where the person is. A terminal and an agent do not.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_new_workspace_is_where_its_owner_is() {
    let db = connect().await;
    let guest = Guest::arrive(&db).await;
    sqlx::query!(
        "UPDATE accounts SET instance_admin = true WHERE id = $1",
        guest.account
    )
    .execute(db.pool().unwrap())
    .await
    .unwrap();
    for (told, zone) in [
        (json!("Europe/Prague"), "Europe/Prague"),
        (Value::Null, "UTC"),
        (json!("Etc/Unknown"), "UTC"),
        // PostgreSQL knows this one, and no browser does.
        (json!("Factory"), "UTC"),
    ] {
        let actor = json!({ "instance_id": db.id(), "account_id": guest.account.to_string() });
        let wish = json!({
            "actor": actor, "creation_id": secret().unwrap(), "name": "Synthetic",
            "first_setup": false, "time_zone": told,
        });
        let made = create(&db, serde_json::from_value(wish).unwrap(), &guest.token).await;
        let made = made.unwrap();
        assert_eq!((&*made.time_zone, &*made.currency), (zone, "EUR"));
    }
}
