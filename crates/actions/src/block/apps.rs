//! The ready-made apps, and adding a block for one of them or for an app at an address of its own.
use serde_json::{Value, json};
use snowblocks_local::catalog::{App, Ask, Catalog};

use super::{ADDERS, COLOURS, LOGO, NO_ICON, changed, seen};
use crate::client::Question;
use crate::lookup::{choices, one};
use crate::outcome::{Outcome, Problem};
use crate::work::Work;

pub(super) async fn apps(work: &mut Work<'_>) -> Result<Value, Outcome> {
    // Only so that the next command names it. Nobody has to choose one to look around.
    let place = work.workspace().await;
    if work.text("workspace").is_some() {
        place?;
    }
    let several = work.texts("words").len() > 1;
    let words = work.texts("words").join(" ");
    let catalog = Catalog::today();
    let found = catalog.search(&words);
    let apps: Vec<_> = found
        .into_iter()
        .map(|app| described(catalog, app))
        .collect();
    let mut answer = json!({ "searched": words, "apps": apps });
    if apps.is_empty() {
        let one = if several {
            "One app has to fit all of these words, so try one of them. "
        } else {
            ""
        };
        let next = "Any other app can be added too, with a name and its {address}.";
        answer["next"] = format!("{one}{}", work.said(next)).into();
    }
    Ok(answer)
}

fn described(catalog: &Catalog, app: &App) -> Value {
    let ask = app.ask.as_ref().map(|ask| {
        json!({
            "part": ask.label,
            "example": ask.placeholder,
            "after": ask.after,
            "hint": ask.hint,
            "hosted": ask.hosted,
        })
    });
    json!({
        "id": app.id,
        "name": app.name,
        "job": catalog.job(app),
        "about": app.about,
        "also": app.also,
        "address": app.address,
        "ask": ask,
        "logo": app.logo,
    })
}

/// The ready-made app with this name or ID.
fn ready_made(work: &Work<'_>, wanted: &str) -> Result<&'static App, Problem> {
    let catalog = Catalog::today();
    let named = |app: &&App| {
        let names = [Some(&app.id), Some(&app.name), app.short.as_ref()];
        let mut names = names.into_iter().flatten();
        names.any(|name| name.eq_ignore_ascii_case(wanted.trim()))
    };
    if let Some(app) = catalog.offered().find(named) {
        return Ok(app);
    }
    let what = "ready-made app";
    let all = |apps: Vec<&App>| -> Vec<_> {
        let apps = apps.into_iter();
        apps.map(|app| described(catalog, app)).collect()
    };
    // By another name, or else by one that looks like it.
    let close = all(catalog.search(wanted));
    let mut problem = if (1..=5).contains(&close.len()) {
        let close: Vec<_> = close.iter().collect();
        let message = format!("There is no {what} {wanted}.");
        Problem::new("unknown_name", message, "Did you mean this?")
            .with("choices", choices(&close, "id", "name"))
    } else {
        match one(
            what,
            wanted,
            &all(catalog.offered().collect()),
            "id",
            "name",
        ) {
            Err(problem) => problem,
            Ok(_) => Problem::new("unknown_name", "Nothing has this name.", "Check the name."),
        }
    };
    problem.next +=
        &work.said(" Any other app needs a name and its {address}. Apps are added one at a time.");
    Err(problem)
}

/// The address of an app that has another one for each customer. Asks for their part of it.
fn own_address(work: &Work<'_>, app: &App, ask: &Ask) -> Result<String, Outcome> {
    let Ask {
        label,
        placeholder,
        after,
        hint,
        hosted,
    } = ask;
    let example = format!("such as {placeholder} in {placeholder}{after}");
    let hosted = hosted.then_some(" For a server of your own, give its whole address.");
    let hosted = hosted.unwrap_or_default();
    let give = work.said("Give it with {part}");
    let next = format!("{hint} {give}, {example}.{hosted}");
    let name = &app.name;
    let typed = work.text("part").map(str::to_owned).or_else(|| {
        let question = Question {
            about: format!("{hint}{hosted}"),
            ask: format!("Type your {} for {name}, {example}.", label.to_lowercase()),
        };
        work.missing(&question)
            .filter(|typed| !typed.trim().is_empty())
    });
    let Some(typed) = typed else {
        let message = format!("{name} has another address for each customer. Nothing was added.");
        return Err(Problem::new("part_missing", message, next).into());
    };
    let whole = !hosted.is_empty() && typed.contains(['.', ':']);
    let found = ask
        .address(&typed)
        .or_else(|| whole.then(|| address(&typed)));
    found.ok_or_else(|| {
        let message = format!(
            "This is no {} for {name}. Nothing was added.",
            label.to_lowercase()
        );
        Problem::new("wrong_part", message, next).into()
    })
}

pub(super) async fn add(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let wanted = work.text("app").unwrap_or_default();
    let own = own(work).map_err(|mut problem| {
        // Someone may have named two apps.
        problem.next += " Apps are added one app at a time.";
        problem
    })?;
    let personal = work.flag("personal");
    let app = own
        .is_none()
        .then(|| ready_made(work, wanted))
        .transpose()?;
    let place = work.workspace().await?;
    let destination = match app {
        None => own.unwrap_or_default(),
        Some(app) => {
            let asked = work.text("part").is_some();
            match (&app.address, &app.ask) {
                (_, Some(ask)) => {
                    if !asked && !personal {
                        work.only(&["owner", "admin"], &place, ADDERS)?;
                    }
                    own_address(work, app, ask)?
                }
                (Some(address), None) if !asked => address.clone(),
                _ => {
                    let message = format!("{} has the same address for everyone.", app.name);
                    let next = work.said("Leave out {part}.");
                    return Err(Problem::new("usage", message, next).into());
                }
            }
        }
    };
    let blocks = work.blocks(&place).await?;
    let colour = work.text("colour");
    let colour = colour.unwrap_or_else(|| free_colour(&blocks, personal));
    let icon = work.text("icon").or(app.map(|_| LOGO));
    let saved = work
        .call(
            "addBlock",
            json!({
                "workspace": place.context,
                "seen": seen(&blocks),
                "name": work.text("name").or(app.map(|app| &*app.name)).unwrap_or(wanted),
                "destination": destination,
                "app": app.map(|app| &app.id),
                "paint": colour,
                "glyph": icon.filter(|icon| *icon != NO_ICON),
                "personal": personal,
            }),
        )
        .await?;
    Ok(changed(&place, &saved))
}

/// The first colour that no block has yet, as the app suggests it, so that new blocks look different.
/// One for everyone says nothing about those that are only this person's.
fn free_colour(blocks: &Value, personal: bool) -> &'static str {
    let used = |colour: &&&str| {
        let mut all = blocks["blocks"].as_array().into_iter().flatten();
        all.any(|block| block["paint"] == **colour && (personal || block["personal"] != true))
    };
    COLOURS
        .iter()
        .find(|colour| !used(colour))
        .unwrap_or(&COLOURS[0])
}

/// The address that someone gave. A single word is mostly the name of another app, and nobody would
/// notice before they open the block.
pub(super) fn own(work: &Work<'_>) -> Result<Option<String>, Problem> {
    let Some(typed) = work.text("address") else {
        return Ok(None);
    };
    let whole = address(typed);
    if !is_one_word(typed) {
        return Ok(Some(whole));
    }
    let next = "Give it as a browser shows it, such as crm.example.com. For a name in your own \
                network, write http:// or https:// before it.";
    let message = format!("{} is no address, so nothing was changed.", typed.trim());
    Err(Problem::new("no_address_of_app", message, next))
}

/// Whether it is neither a whole address nor the name of a host with a dot or a port.
fn is_one_word(typed: &str) -> bool {
    let host = typed
        .trim()
        .split(['/', '?', '#'])
        .next()
        .unwrap_or_default();
    !host.is_empty() && !host.contains(['.', ':']) && !host.eq_ignore_ascii_case("localhost")
}

/// People type `crm.example`. Anything that names a scheme goes to the instance as it is. A
/// number after the colon is a port only when the name of a host comes before it.
fn address(typed: &str) -> String {
    let typed = typed.trim();
    let scheme = typed.split_once(':').is_some_and(|(before, after)| {
        let host = before.eq_ignore_ascii_case("localhost") || before.contains('.');
        before.starts_with(|c: char| c.is_ascii_alphabetic())
            && before
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "+.-".contains(c))
            && !(host && after.starts_with(|c: char| c.is_ascii_digit()))
    });
    if typed.is_empty() || scheme {
        typed.to_owned()
    } else {
        format!("https://{typed}")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_colour_for_everyone_says_nothing_about_ones_own_blocks() {
        let blocks = json!({ "blocks": [
            { "paint": COLOURS[0], "personal": false }, { "paint": COLOURS[1], "personal": true },
        ] });
        assert_eq!(free_colour(&blocks, false), COLOURS[1]);
        assert_eq!(free_colour(&blocks, true), COLOURS[2]);
    }

    #[test]
    fn an_address_can_be_typed_short() {
        for (typed, whole) in [
            (" crm.example ", "https://crm.example"),
            ("crm.example:8443/x", "https://crm.example:8443/x"),
            ("localhost:3000", "https://localhost:3000"),
            ("http://crm.example", "http://crm.example"),
            ("mailto:nora@crm.example", "mailto:nora@crm.example"),
        ] {
            assert_eq!(address(typed), whole);
        }
    }

    #[test]
    fn the_name_of_an_app_is_no_address() {
        for word in ["Gmail", " gmail ", "crm/start"] {
            assert!(is_one_word(word), "{word}");
        }
        for whole in [
            "crm.example",
            "localhost",
            "localhost:3000",
            "http://intranet",
            "[::1]:80",
            "",
        ] {
            assert!(!is_one_word(whole), "{whole}");
        }
    }
}
