//! The group `block` in a terminal: its options, and how a person reads its answers. What each
//! command does is in `crates/actions`, except `watch`, which goes on for as long as someone looks.
use clap::Arg;
use serde_json::Value;
use snowblocks_actions::block as shared;
use snowblocks_actions::block::NO_ICON;
use snowblocks_actions::work::MEMBERS;

use crate::ask::text;
use crate::client::options;
use crate::output::Here;
use crate::table::{Entry, Group};
use crate::text::{Row, Text, counted};
use crate::watch;

pub(crate) const GROUP: Group = Group {
    name: shared::GROUP.name,
    about: shared::GROUP.about,
    commands: &[
        Entry::of(
            &shared::LIST,
            "In JSON, position is where NAME block watch --after can go on from.",
            Vec::new,
            |work| (shared::LIST.run)(work.shared()),
            listed,
        ),
        Entry::of(
            &shared::APPS,
            "Examples:\n  NAME block apps\n  NAME block apps CRM",
            || options(&shared::APPS, &["words"]),
            |work| (shared::APPS.run)(work.shared()),
            offered,
        ),
        Entry::of(
            &shared::ADD,
            "Examples:\n  \
             NAME block add Notion\n  \
             NAME block add Notion --name \"Client wiki\"\n  \
             NAME block add Salesforce --part acme\n  \
             NAME block add Timesheets time.example.com --icon tasks\n  \
             NAME block add Gmail --name \"My Gmail\" --personal",
            || either_spelling(options(&shared::ADD, &["app", "address"])),
            |work| (shared::ADD.run)(work.shared()),
            added,
        ),
        Entry::of(
            &shared::EDIT,
            "Example:\n  NAME block edit HubSpot --name \"Sales CRM\" --colour teal",
            || either_spelling(options(&shared::EDIT, &["block"])),
            |work| (shared::EDIT.run)(work.shared()),
            edited,
        ),
        Entry::of(
            &shared::SHARE,
            "In a terminal it asks for the name of the block. Elsewhere, give the name with \
             --confirm:\n  \
             NAME block share \"Team mail\" --confirm \"Team mail\"",
            || options(&shared::SHARE, &["block"]),
            |work| (shared::SHARE.run)(work.shared()),
            shared_with_all,
        ),
        Entry::of(
            &shared::REMOVE,
            "",
            || options(&shared::REMOVE, &["block"]),
            |work| (shared::REMOVE.run)(work.shared()),
            removed,
        ),
        Entry::of(
            &shared::ARRANGE,
            "Examples:\n  \
             NAME block arrange Slack Gmail --first\n  \
             NAME block arrange HubSpot Apollo --folder Sales\n  \
             NAME block arrange Stripe --off",
            || options(&shared::ARRANGE, &["things"]),
            |work| (shared::ARRANGE.run)(work.shared()),
            arranged,
        ),
        Entry {
            name: "watch",
            about: "Shows each change in the workspace as it happens.",
            help: "It goes on until you stop it, also while the instance restarts. A script or an \
                   agent sets an end with --seconds or --changes.\n\n\
                   In JSON each change is one line. The last line says what ended it, and the \
                   position to go on from with --after.",
            operations: watch::OPERATIONS,
            who: MEMBERS,
            look: None,
            options: watch::options,
            run: |work| Box::pin(watch::run(work)),
            text: watch::ended,
        },
    ],
    refusals: shared::GROUP.refusals,
};

/// People write a colour in two ways, and help shows one.
fn either_spelling(options: Vec<Arg>) -> Vec<Arg> {
    let spelled = |option: Arg| match option.get_id().as_str() {
        "colour" => option.alias("color"),
        _ => option,
    };
    options.into_iter().map(spelled).collect()
}

fn listed(answer: &Value, here: &Here) -> Text {
    let workspace = &answer["workspace"];
    let blocks = answer["blocks"].as_array().map_or(&[][..], Vec::as_slice);
    let off = answer["off_rail"].as_array().map_or(0, Vec::len);
    let count = match (blocks.len() + off, off) {
        (0, _) => "no blocks yet".to_owned(),
        (many, 0) => counted(many, "block"),
        (many, off) => format!("{}, {off} off your rail", counted(many, "block")),
    };
    let list = rail(Text::title(text(&workspace["name"]), &count), answer);
    if ["owner", "admin"].contains(&text(&workspace["role"])) {
        list.next(&here.command("block add NAME"))
    } else if blocks.is_empty() && off == 0 {
        list.next(&here.command("block add NAME --personal"))
    } else if blocks.is_empty() {
        list.next(&here.command("block arrange BLOCK --back"))
    } else {
        list.next(&here.command("block arrange BLOCK --first"))
    }
}

/// Below a title, what is on the rail and then what is off it.
fn rail(title: Text, answer: &Value) -> Text {
    let of = |field: &str| answer[field].as_array().map_or(&[][..], Vec::as_slice);
    let text = title.rows(&rows(of("blocks")));
    match of("off_rail") {
        [] => text,
        off => text.line("Off your rail:").rows(&rows(off)),
    }
}

fn offered(answer: &Value, here: &Here) -> Text {
    let apps = answer["apps"].as_array().map_or(&[][..], Vec::as_slice);
    let searched = text(&answer["searched"]);
    if apps.is_empty() {
        return Text::title("Ready-made apps", &format!("none for {searched}"))
            .line("You can add any app by its name and address.")
            .next(&here.command("block add NAME ADDRESS"));
    }
    let mut rows = Vec::new();
    let mut last = "";
    for app in apps {
        let job = text(&app["job"]);
        if job != last {
            rows.push(Row::new(job, ""));
        }
        last = job;
        rows.push(Row::new(text(&app["name"]), text(&app["about"])).inside(true));
    }
    let count = match searched {
        "" => apps.len().to_string(),
        _ => format!("{} for {searched}", apps.len()),
    };
    Text::title("Ready-made apps", &count)
        .rows(&rows)
        .next(&here.command("block add NAME"))
}

/// In the order of the rail, the blocks of a folder below its name.
fn rows(blocks: &[Value]) -> Vec<Row> {
    let mut rows = Vec::new();
    let mut last = &Value::Null;
    for block in blocks {
        let folder = &block["folder"];
        if folder["folder_id"] != last["folder_id"] && !folder.is_null() {
            rows.push(Row::new(text(&folder["name"]), "folder"));
        }
        last = folder;
        let row = Row::address(&marked(block), text(&block["destination"]));
        rows.push(row.inside(!folder.is_null()));
    }
    rows
}

/// The name of a block, and whether only this person has it.
pub(crate) fn marked(block: &Value) -> String {
    let personal = if block["personal"] == true {
        ", personal"
    } else {
        ""
    };
    format!("{}{personal}", text(&block["name"]))
}

/// For whom a change to a block was, such as "for everyone in North".
fn whom(block: &Value, answer: &Value) -> String {
    let who = if block["personal"] == true {
        "yourself"
    } else {
        "everyone"
    };
    format!("for {who} in {}", text(&answer["workspace"]["name"]))
}

/// Of a block that was removed since the change was saved.
fn gone_since(answer: &Value, here: &Here) -> Text {
    let workspace = text(&answer["workspace"]["name"]);
    let gone = format!("This was saved before, and the block was removed from {workspace} since");
    Text::done(&gone).next(&here.command("block list"))
}

fn added(answer: &Value, here: &Here) -> Text {
    let block = &answer["block"];
    if block.is_null() {
        return gone_since(answer, here);
    }
    let name = text(&block["name"]);
    Text::done(&format!("Added {name} {}", whom(block, answer)))
        .address(text(&block["destination"]))
        .next(&here.command("block list"))
}

fn edited(answer: &Value, here: &Here) -> Text {
    let (block, was) = (&answer["block"], &answer["was"]);
    if block.is_null() {
        return gone_since(answer, here);
    }
    let before = was["name"].as_str().unwrap_or(text(&block["name"]));
    let fields = [
        ("name", "Name"),
        ("destination", "Address"),
        ("paint", "Colour"),
        ("glyph", "Icon"),
    ];
    let rows: Vec<_> = fields
        .iter()
        .filter(|(field, _)| was.get(field).is_some())
        .map(|(field, label)| match *field {
            "destination" => Row::address(label, text(&block[field])),
            _ => Row::new(label, block[field].as_str().unwrap_or(NO_ICON)),
        })
        .collect();
    Text::done(&format!("Changed {before} {}", whom(block, answer)))
        .rows(&rows)
        .next(&here.command("block list"))
}

fn shared_with_all(answer: &Value, here: &Here) -> Text {
    let block = &answer["block"];
    if block.is_null() {
        return gone_since(answer, here);
    }
    let (name, workspace) = (text(&block["name"]), text(&answer["workspace"]["name"]));
    Text::done(&format!("Shared {name} with everyone in {workspace}"))
        .next(&here.command("block list"))
}

fn removed(answer: &Value, here: &Here) -> Text {
    let block = &answer["removed"];
    let name = text(&block["name"]);
    Text::done(&format!("Removed {name} {}", whom(block, answer))).next(&here.command("block list"))
}

/// The new rail is the answer, so nothing is left to look at.
fn arranged(answer: &Value, _: &Here) -> Text {
    let workspace = text(&answer["workspace"]["name"]);
    rail(
        Text::done(&format!("Arranged your own rail in {workspace}")),
        answer,
    )
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::program::Caller;

    fn shown(text: fn(&Value, &Here) -> Text, answer: &Value) -> String {
        let typed = crate::command(crate::Program::words(&crate::Released), &[])
            .try_get_matches_from(["snowblocks", "block", "list", "-w", "North Sea"])
            .unwrap();
        let caller = Caller {
            name: "nora".to_owned(),
            session: crate::session::Session::Token(String::new()),
            option: None,
            kept_in: crate::KeptIn::Keychain,
        };
        let typed = crate::chosen(&typed).1;
        let place = json!({ "workspace": { "name": "North Sea", "because": "option" } });
        let here = Here::new("snowblocks", &caller, typed).at(place);
        text(answer, &here).render(false)
    }

    fn block(name: &str, folder: &Value) -> Value {
        json!({
            "block_id": name, "name": name, "paint": "teal", "glyph": null, "folder": folder,
            "destination": "https://one.example/",
        })
    }

    #[test]
    fn a_list_follows_the_rail() {
        let docs = json!({ "folder_id": "F", "name": "Docs" });
        // Another folder may have the same name.
        let more = json!({ "folder_id": "G", "name": "Docs" });
        let mut answer = json!({
            "workspace": { "name": "North Sea", "role": "owner" },
            "blocks": [
                block("CRM", &Value::Null), block("Guide", &docs), block("Wiki", &docs),
                block("Old", &more), block("Mail", &Value::Null),
            ],
        });
        assert_eq!(
            shown(listed, &answer),
            "
  North Sea  5 blocks

  CRM      https://one.example/
  Docs     folder
    Guide  https://one.example/
    Wiki   https://one.example/
  Docs     folder
    Old    https://one.example/
  Mail     https://one.example/

  Next: snowblocks block add NAME -w 'North Sea'

"
        );
        // What someone took off stands apart.
        answer["off_rail"] = json!([block("Shop", &Value::Null)]);
        answer["blocks"] = json!([block("CRM", &Value::Null)]);
        assert_eq!(
            shown(listed, &answer),
            "
  North Sea  2 blocks, 1 off your rail

  CRM  https://one.example/

  Off your rail:

  Shop  https://one.example/

  Next: snowblocks block add NAME -w 'North Sea'

"
        );
        answer["off_rail"] = json!([]);
        // Whoever may not add one for everyone can add their own.
        answer["workspace"]["role"] = "viewer".into();
        answer["blocks"] = json!([]);
        assert_eq!(
            shown(listed, &answer),
            "
  North Sea  no blocks yet

  Next: snowblocks block add NAME --personal -w 'North Sea'

"
        );
        let mut own = block("Mail", &Value::Null);
        own["personal"] = true.into();
        answer["blocks"] = json!([block("CRM", &Value::Null), own]);
        assert_eq!(
            shown(listed, &answer),
            "
  North Sea  2 blocks

  CRM             https://one.example/
  Mail, personal  https://one.example/

  Next: snowblocks block arrange BLOCK --first -w 'North Sea'

"
        );
    }

    #[test]
    fn a_change_says_what_is_there_now() {
        let mut answer = json!({
            "workspace": { "name": "North Sea", "role": "owner" },
            "block": block("Sales CRM", &Value::Null),
            "was": { "name": "CRM", "glyph": "contacts" },
        });
        assert_eq!(
            shown(edited, &answer),
            "
  ✓ Changed CRM for everyone in North Sea

  Name  Sales CRM
  Icon  none

  Next: snowblocks block list -w 'North Sea'

"
        );
        let long = "a name that somebody typed in full ".repeat(3);
        answer["block"]["name"] = long.trim().into();
        assert_eq!(
            shown(added, &answer),
            "
  ✓ Added a name that somebody typed in full a name that somebody typed in full
    a name that somebody typed in full for everyone in North Sea

  https://one.example/

  Next: snowblocks block list -w 'North Sea'

"
        );
        // One's own is nobody else's business, and nobody else is named.
        answer["block"] = block("Mail", &Value::Null);
        answer["block"]["personal"] = true.into();
        assert!(shown(added, &answer).contains("✓ Added Mail for yourself in North Sea\n"));
        // It can be gone by the time that someone asks again.
        answer["block"] = Value::Null;
        assert!(shown(added, &answer).contains("was removed from North Sea"));
    }
}
