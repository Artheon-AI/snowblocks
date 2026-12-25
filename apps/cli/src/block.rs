//! The group `block`: the blocks everyone in a workspace shares, and one's own rail of them.
use clap::builder::PossibleValuesParser;
use clap::{Arg, ArgAction, ArgMatches};
use serde_json::{Map, Value, json};

use crate::ask::text;
use crate::lookup::one;
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::rail::{Rail, To};
use crate::table::{Entry, Group, Refusal};
use crate::text::{Row, Text, counted};
use crate::work::{Place, Work, block};
use crate::{meaning, watch};

const MANAGERS: &str = "Only the Owner and Admins of a workspace can change its blocks.";
pub(crate) const MEMBERS: &str = "Only members of a workspace can see its blocks.";

pub(crate) const GROUP: Group = Group {
    name: "block",
    about: "Lists, adds, changes, arranges and watches the blocks of a workspace.",
    commands: &[
        Entry {
            name: "list",
            about: "Lists the blocks in the order of your rail.",
            help: "Those that you took off your rail are listed apart, in JSON under off_rail. \
                   There,  position is where NAME block watch --after can go on from.",
            operations: &["listBlocks"],
            who: MEMBERS,
            look: None,
            options: Vec::new,
            run: |work| Box::pin(list(work)),
            text: listed,
        },
        Entry {
            name: "add",
            about: "Adds a block for everyone in the workspace.",
            help: "Example:\n  NAME block add Notion notion.so --icon book",
            operations: &["addBlock"],
            who: MANAGERS,
            look: Some("block list"),
            options: || {
                let mut all = vec![
                    value("name", "NAME", "What everyone calls it").required(true),
                    value(
                        "address",
                        "ADDRESS",
                        "Where the app is, such as crm.example.com",
                    )
                    .required(true),
                ];
                all.extend(look_options());
                all
            },
            run: |work| Box::pin(add(work)),
            text: added,
        },
        Entry {
            name: "edit",
            about: "Changes the name, address or look of a block for everyone.",
            help: "Example:\n  NAME block edit HubSpot --name \"Sales CRM\" --colour teal",
            operations: &["editBlock"],
            who: MANAGERS,
            look: Some("block list"),
            options: || {
                let mut all = vec![
                    which(),
                    value("name", "NAME", "Its new name").long("name"),
                    value("address", "ADDRESS", "Its new address").long("address"),
                ];
                all.extend(look_options());
                all
            },
            run: |work| Box::pin(edit(work)),
            text: edited,
        },
        Entry {
            name: "remove",
            about: "Removes a block for everyone in the workspace.",
            help: "The app that it leads to stays as it is.",
            operations: &["removeBlock"],
            who: MANAGERS,
            look: Some("block list"),
            options: || vec![which()],
            run: |work| Box::pin(remove(work)),
            text: removed,
        },
        Entry {
            name: "arrange",
            about: "Moves blocks in your own rail, takes them off it or brings them back.",
            help: "Nobody else's rail changes. Several move together, in the order you give. A \
                   block that you take off stays off on all your devices, also after someone \
                   changes it.\n\n\
                   Examples:\n  \
                   NAME block arrange Slack Gmail --first\n  \
                   NAME block arrange HubSpot Apollo --folder Sales\n  \
                   NAME block arrange Stripe --off",
            operations: &["arrangeBlocks"],
            who: "Only members of a workspace have a rail in it.",
            look: Some("block list"),
            options: arrange_options,
            run: |work| Box::pin(arrange(work)),
            text: arranged,
        },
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
    refusals: &[
        Refusal {
            reason: "invalid_destination",
            message: "This address does not work.",
            next: "Use a web address that starts with http:// or https://, without a username or \
                   password.",
        },
        Refusal {
            reason: "block_changed",
            message: "Someone else changed this block meanwhile, so nothing was saved.",
            next: "Look at it again, then decide.",
        },
        Refusal {
            reason: "block_unavailable",
            message: "This block is not there any more.",
            next: "Look at the blocks that there are.",
        },
        Refusal {
            reason: "layout_changed",
            message: "Your rail changed on another device meanwhile, so nothing was saved.",
            next: "Run it again.",
        },
        Refusal {
            reason: "history_unavailable",
            message: "The changes since then cannot all be told.",
            next: "List the blocks again and go on from there.",
        },
    ],
};

/// In the order in which the app offers them.
const COLOURS: [&str; 9] = [
    "blue", "teal", "green", "amber", "orange", "red", "pink", "violet", "slate",
];
const ICONS: [&str; 17] = [
    "contacts",
    "building",
    "mail",
    "chat",
    "phone",
    "calendar",
    "megaphone",
    "chart",
    "money",
    "cart",
    "document",
    "folder",
    "book",
    "tasks",
    "code",
    "support",
    "globe",
];
/// The first letter of the name in place of an icon.
const NO_ICON: &str = "none";

fn value(id: &'static str, name: &'static str, help: &'static str) -> Arg {
    Arg::new(id).value_name(name).help(help)
}

fn which() -> Arg {
    value("block", "BLOCK", "Its name or ID").required(true)
}

fn look_options() -> [Arg; 2] {
    let icons = ICONS.into_iter().chain([NO_ICON]);
    [
        value("colour", "COLOUR", "The colour of its tile")
            .long("colour")
            .alias("color")
            .value_parser(PossibleValuesParser::new(COLOURS)),
        value(
            "icon",
            "ICON",
            "The picture on its tile, or none for its first letter",
        )
        .long("icon")
        .value_parser(PossibleValuesParser::new(icons)),
    ]
}

fn arrange_options() -> Vec<Arg> {
    const PLACES: [&str; 8] = [
        "first", "last", "before", "after", "folder", "off", "back", "reset",
    ];
    let place = |id: &'static str, help| {
        let others = PLACES.into_iter().filter(move |other| *other != id);
        Arg::new(id).long(id).help(help).conflicts_with_all(others)
    };
    let flag = |id, help| place(id, help).action(ArgAction::SetTrue);
    vec![
        value("things", "BLOCK", "Blocks or folders, by name or ID")
            .num_args(1..)
            .required_unless_present("reset")
            .conflicts_with("reset"),
        flag("first", "To the start of the rail"),
        flag("last", "To the end of the rail"),
        place("before", "In front of this block or folder").value_name("BLOCK"),
        place("after", "Behind this block or folder").value_name("BLOCK"),
        place("folder", "Into this folder, which is made if there is none").value_name("NAME"),
        flag("off", "Off your rail, until you bring it back"),
        flag("back", "Back to the end of your rail, if it is off"),
        flag(
            "reset",
            "All blocks, without folders, in the order they were added",
        ),
    ]
}

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    // Not what the lookup read, because that can be what someone else may see.
    let input = json!({
        "workspace_id": place.context["workspace_id"],
        "workspace": place.context,
        "seen": [],
    });
    let blocks = work.call("listBlocks", input).await?;
    Ok(answer(&place, &Rail::of(&blocks), &blocks))
}

fn answer(place: &Place, rail: &Rail, blocks: &Value) -> Value {
    json!({
        "workspace": place.shown,
        "position": blocks["position"],
        "blocks": rail.blocks(blocks),
        "off_rail": rail.off(blocks),
    })
}

async fn add(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let blocks = work.blocks(&place).await?;
    let used = |colour: &&str| {
        let all = blocks["blocks"].as_array();
        all.is_some_and(|all| all.iter().any(|block| block["paint"] == *colour))
    };
    let colour = work.text("colour").unwrap_or_else(|| {
        // As the app suggests it, so that new blocks look different.
        let free = COLOURS.iter().find(|colour| !used(colour));
        free.unwrap_or(&COLOURS[0])
    });
    let saved = work
        .call(
            "addBlock",
            json!({
                "workspace": place.context,
                "seen": seen(&blocks),
                "name": work.text("name"),
                "destination": work.text("address").map(address),
                "paint": colour,
                "glyph": work.text("icon").filter(|icon| *icon != NO_ICON),
            }),
        )
        .await?;
    Ok(json!({
        "workspace": place.shown,
        "position": saved["position"],
        "block": saved["block"],
    }))
}

async fn edit(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let mut set = Map::new();
    let mut change = |field: &str, value: Option<Value>| {
        set.extend(value.map(|value| (field.to_owned(), value)));
    };
    change("name", work.text("name").map(Value::from));
    change(
        "destination",
        work.text("address").map(address).map(Value::from),
    );
    change("paint", work.text("colour").map(Value::from));
    let icon = |icon: &str| Some(icon).filter(|icon| *icon != NO_ICON).into();
    change("glyph", work.text("icon").map(icon));
    if set.is_empty() {
        let next = "Add --name, --address, --colour or --icon with its new value.";
        return Err(Problem::new("usage", "It is not clear what to change.", next).into());
    }
    let place = work.workspace().await?;
    let blocks = work.blocks(&place).await?;
    let before = block(&blocks, work.text("block").unwrap_or_default())?;
    let was: Map<_, _> = set
        .keys()
        .map(|field| (field.clone(), before[field].clone()))
        .collect();
    let saved = work
        .call(
            "editBlock",
            json!({
                "workspace": place.context,
                "seen": seen(&blocks),
                "block_id": before["block_id"],
                "version": before["version"],
                "set": set,
            }),
        )
        .await?;
    Ok(json!({
        "workspace": place.shown,
        "position": saved["position"],
        "block": saved["block"],
        "was": was,
    }))
}

async fn remove(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let blocks = work.blocks(&place).await?;
    let block = block(&blocks, work.text("block").unwrap_or_default())?;
    let saved = work
        .call(
            "removeBlock",
            json!({
                "workspace": place.context,
                "seen": seen(&blocks),
                "block_id": block["block_id"],
                "version": block["version"],
            }),
        )
        .await?;
    Ok(json!({
        "workspace": place.shown,
        "position": saved["position"],
        "removed": block,
    }))
}

async fn arrange(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let typed = work.typed;
    let goes = ["first", "last", "off", "back", "reset"]
        .iter()
        .any(|id| typed.get_flag(id))
        || ["before", "after", "folder"]
            .iter()
            .any(|id| typed.contains_id(id));
    if !goes {
        let next = "Add --first, --last, --before BLOCK, --after BLOCK, --folder NAME, \
                    --off or --back.";
        return Err(Problem::new("usage", "It is not clear where to.", next).into());
    }
    let place = work.workspace().await?;
    let mut blocks = work.blocks(&place).await?;
    let operation = meaning::once()?;
    let before = &blocks["layout"];
    let layout = if typed.get_flag("reset") {
        let touched = ["reset".to_owned()];
        Rail::unarranged(&blocks).layout(before, &touched, &operation)
    } else {
        let (rail, touched) = moved(Rail::of(&blocks), &blocks, typed)?;
        rail.layout(before, &touched, &operation)
    };
    let saved = work
        .call(
            "arrangeBlocks",
            json!({
                "workspace": place.context,
                "seen": seen(&blocks),
                "version": before["version"],
                "operation_id": operation,
                "layout": layout,
            }),
        )
        .await?;
    blocks["layout"] = saved["layout"].clone();
    blocks["position"] = saved["position"].clone();
    Ok(answer(&place, &Rail::of(&blocks), &blocks))
}

/// The rail after what was typed, and the IDs of what it placed.
fn moved(rail: Rail, blocks: &Value, typed: &ArgMatches) -> Result<(Rail, Vec<String>), Outcome> {
    let folders: Vec<_> = rail
        .folders()
        .into_iter()
        .map(|mut folder| {
            json!({ "id": folder["folder_id"].take(), "name": folder["name"].take(), "about": "folder" })
        })
        .collect();
    let mut known = folders.clone();
    known.extend(blocks["blocks"].as_array().into_iter().flatten().map(|block| {
        json!({ "id": block["block_id"], "name": block["name"], "about": block["destination"] })
    }));
    let id = |found: &Value| found["id"].as_str().unwrap_or_default().to_owned();
    let find = |wanted: &str| {
        let found = one("block or folder", wanted, &known, "id", "name");
        found.map(|found| id(&found))
    };
    let text = |id| typed.get_one::<String>(id).map(String::as_str);
    let mut things = Vec::new();
    for wanted in typed.get_many::<String>("things").into_iter().flatten() {
        let thing = find(wanted)?;
        if !things.contains(&thing) {
            things.push(thing);
        }
    }
    let wrong = |message| {
        let next = "Name another place, or other blocks.";
        Problem::new("wrong_place", message, next)
    };
    // What is so already was not changed by this.
    if typed.get_flag("off") {
        let touched = things.iter().filter(|id| !rail.is_off(id)).cloned();
        let touched = touched.collect();
        return Ok((rail.take_off(&things).map_err(wrong)?, touched));
    }
    if typed.get_flag("back") {
        let touched = things.iter().filter(|id| rail.is_off(id)).cloned();
        let touched = touched.collect();
        return Ok((rail.bring_back(&things).map_err(wrong)?, touched));
    }
    let mut touched = things.clone();
    let beside = text("before").or(text("after")).map(find).transpose()?;
    let beside = beside.unwrap_or_default();
    let mut folder = String::new();
    let to = if let Some(name) = text("folder") {
        if folders
            .iter()
            .any(|one| one["name"] == name || one["id"] == name)
        {
            folder = id(&one("folder", name, &folders, "id", "name")?);
            To::Into(&folder)
        } else {
            folder.push_str(&meaning::new_id()?);
            touched.push(folder.clone());
            To::New(&folder, name)
        }
    } else if text("before").is_some() {
        To::Before(&beside)
    } else if text("after").is_some() {
        To::After(&beside)
    } else if typed.get_flag("first") {
        To::First
    } else {
        To::Last
    };
    let rail = rail.place(&things, &to).map_err(wrong)?;
    Ok((rail, touched))
}

/// The point that a change relies on.
pub(crate) fn seen(blocks: &Value) -> Value {
    json!([{ "position": blocks["position"], "mark": blocks["mark"] }])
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
        list.next(&here.command("block add NAME ADDRESS"))
    } else if blocks.is_empty() && off == 0 {
        list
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
        let row = Row::address(text(&block["name"]), text(&block["destination"]));
        rows.push(row.inside(!folder.is_null()));
    }
    rows
}

fn added(answer: &Value, here: &Here) -> Text {
    let block = &answer["block"];
    let (name, workspace) = (text(&block["name"]), text(&answer["workspace"]["name"]));
    Text::done(&format!("Added {name} for everyone in {workspace}"))
        .address(text(&block["destination"]))
        .next(&here.command("block list"))
}

fn edited(answer: &Value, here: &Here) -> Text {
    let (block, was) = (&answer["block"], &answer["was"]);
    let before = was["name"].as_str().unwrap_or(text(&block["name"]));
    let workspace = text(&answer["workspace"]["name"]);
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
    Text::done(&format!("Changed {before} for everyone in {workspace}"))
        .rows(&rows)
        .next(&here.command("block list"))
}

fn removed(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["removed"]["name"]);
    let workspace = text(&answer["workspace"]["name"]);
    Text::done(&format!("Removed {name} for everyone in {workspace}"))
        .next(&here.command("block list"))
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
    use super::*;
    use crate::operations::Kind;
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

  Next: snowblocks block add NAME ADDRESS -w 'North Sea'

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

  Next: snowblocks block add NAME ADDRESS -w 'North Sea'

"
        );
        answer["off_rail"] = json!([]);
        // Who may not add a block is not told to.
        answer["workspace"]["role"] = "viewer".into();
        answer["blocks"] = json!([]);
        let empty = "\n  North Sea  no blocks yet\n\n";
        assert_eq!(shown(listed, &answer), empty);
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

    /// The lists here are for help. The API decides.
    #[test]
    fn colours_and_icons_are_those_of_the_api() {
        let operations = crate::operations(&crate::document().unwrap());
        let add = operations.iter().find(|one| one.id == "addBlock").unwrap();
        for (name, ours) in [("paint", &COLOURS[..]), ("glyph", &ICONS[..])] {
            let field = add.fields.iter().find(|field| field.name == name).unwrap();
            let Kind::Choice(theirs) = &field.kind else {
                panic!("{name} is no choice");
            };
            let mut theirs: Vec<_> = theirs.iter().map(String::as_str).collect();
            let mut ours = ours.to_vec();
            theirs.sort_unstable();
            ours.sort_unstable();
            assert_eq!(ours, theirs, "{name}");
        }
    }
}
