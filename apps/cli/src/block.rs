//! The group `block`: the blocks everyone in a workspace shares, those that a member has only for
//! themselves, and one's own rail of them.
use clap::builder::PossibleValuesParser;
use clap::{Arg, ArgAction, ArgMatches};
use serde_json::{Map, Value, json};
use snowblocks_local::catalog::{App, Ask, Catalog};

use crate::app::quoted;
use crate::ask::{Risk, text};
use crate::lookup::{choices, one};
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::rail::{Rail, To};
use crate::table::{Entry, Group, Refusal};
use crate::text::{Row, Text, counted};
use crate::work::{Place, Work, block};
use crate::{meaning, watch};

const MANAGERS: &str = "Only the Owner and Admins of a workspace can change the blocks that everyone \
                        in it has.";
const ADDERS: &str = "Only the Owner and Admins of a workspace can add a block for everyone in it. \
                      Everyone can add one for themselves with --personal.";
const SHARERS: &str = "Only the Owner and Admins of a workspace can share a block of theirs with \
                       everyone in it.";
pub(crate) const MEMBERS: &str = "Only members of a workspace can see its blocks.";

pub(crate) const GROUP: Group = Group {
    name: "block",
    about: "Lists, adds, changes, arranges and watches the blocks of a workspace.",
    commands: &[
        Entry {
            name: "list",
            about: "Lists the blocks in the order of your rail.",
            help: "Those that you took off your rail are listed apart, in JSON under off_rail. \
                   Personal ones are only yours, and no other member is told of them.\n\n\
                   In JSON, position is where NAME block watch --after can go on from.",
            operations: &["listBlocks"],
            who: MEMBERS,
            look: None,
            options: Vec::new,
            run: |work| Box::pin(list(work)),
            text: listed,
        },
        Entry {
            name: "apps",
            about: "Lists the ready-made apps that you can add by name.",
            help: "Examples:\n  NAME block apps\n  NAME block apps CRM",
            // The list is part of this program.
            operations: &[],
            who: MEMBERS,
            look: None,
            options: || {
                vec![
                    value(
                        "words",
                        "WORDS",
                        "Only those with these words in their names, job or description",
                    )
                    .num_args(0..),
                ]
            },
            run: |work| Box::pin(apps(work)),
            text: offered,
        },
        Entry {
            name: "add",
            about: "Adds a block for everyone in the workspace, or only for you.",
            help: "A ready-made app needs only its name and gets its logo. NAME block apps lists \
                   them. Any other app needs its address too.\n\n\
                   Examples:\n  \
                   NAME block add Notion\n  \
                   NAME block add Notion --name \"Client wiki\"\n  \
                   NAME block add Salesforce --part acme\n  \
                   NAME block add Timesheets time.example.com --icon tasks\n  \
                   NAME block add Gmail --name \"My Gmail\" --personal",
            operations: &["addBlock"],
            who: ADDERS,
            look: Some("block list"),
            options: || {
                let mut all = vec![
                    value(
                        "app",
                        "NAME",
                        "A ready-made app by its name or ID, or the name for one of your own",
                    )
                    .required(true),
                    value(
                        "address",
                        "ADDRESS",
                        "Where your own app is, such as crm.example.com",
                    )
                    .conflicts_with_all(["name", "part"]),
                    value("name", "NAME", "Another name for a ready-made app").long("name"),
                    value(
                        "part",
                        "PART",
                        "Your part of its address, such as acme in acme.atlassian.net",
                    )
                    .long("part"),
                    Arg::new("personal")
                        .long("personal")
                        .help("Only for you, as every member can. No other member is told of it")
                        .action(ArgAction::SetTrue),
                ];
                all.extend(look_options());
                all
            },
            run: |work| Box::pin(add(work)),
            text: added,
        },
        Entry {
            name: "edit",
            about: "Changes the name, address or look of a block for everyone who has it.",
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
            name: "share",
            about: "Gives everyone in the workspace a block that is only yours.",
            help: "It belongs to the workspace from then on, and nobody can make it personal \
                   again. The others get it at the end of their rail. It stays where it is on \
                   yours. Nobody is told what it was called before.\n\n\
                   In a terminal it asks for the name of the block. Elsewhere, give the name with \
                   --confirm:\n  \
                   NAME block share \"Team mail\" --confirm \"Team mail\"",
            operations: &["shareBlock"],
            who: SHARERS,
            look: Some("block list"),
            options: || vec![which()],
            run: |work| Box::pin(share(work)),
            text: shared,
        },
        Entry {
            name: "remove",
            about: "Removes a block for everyone who has it.",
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
                   changes it. A personal block is not taken off but removed.\n\n\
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
            reason: "app_unavailable",
            message: "This instance does not offer this app.",
            next: "Add it with its name and its address.",
        },
        Refusal {
            reason: "no_logo",
            message: "This block stands for no ready-made app, so it has no logo.",
            next: "Choose another icon, or none for its first letter.",
        },
        Refusal {
            reason: "block_changed",
            message: "This block was changed meanwhile, so nothing was saved.",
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
const ICONS: [&str; 18] = [
    LOGO,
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
/// The logo of the ready-made app that a block stands for.
const LOGO: &str = "logo";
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
            "The picture on its tile, with logo for that of its app and none for its first letter",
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
            "All blocks, without folders, in the order they were added, personal ones last",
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

async fn apps(work: &mut Work<'_>) -> Result<Value, Outcome> {
    // Only so that the next command names it. Nobody has to choose one to look around.
    let place = work.workspace().await;
    if work.text("workspace").is_some() {
        place?;
    }
    let words = work.typed.get_many::<String>("words");
    let words = words.into_iter().flatten().cloned().collect::<Vec<_>>();
    let words = words.join(" ");
    let catalog = Catalog::today();
    let found = catalog.search(&words);
    let apps: Vec<_> = found
        .into_iter()
        .map(|app| described(catalog, app))
        .collect();
    Ok(json!({ "searched": words, "apps": apps }))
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
fn ready_made(wanted: &str) -> Result<&'static App, Problem> {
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
    problem.next += " Any other app needs its ADDRESS after its name.";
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
    let next = format!("{hint} Give it with --part, {example}.{hosted}");
    let name = &app.name;
    let typed = work.text("part").map(str::to_owned).or_else(|| {
        let question = Text::default()
            .line(&format!("{hint}{hosted}"))
            .waiting(&format!(
                "Type your {} for {name}, {example}.",
                label.to_lowercase()
            ));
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

async fn add(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let wanted = work.text("app").unwrap_or_default();
    let own = work.text("address").map(address);
    let app = own.is_none().then(|| ready_made(wanted)).transpose()?;
    let place = work.workspace().await?;
    let destination = match app {
        None => own.unwrap_or_default(),
        Some(app) => {
            let asked = work.text("part").is_some();
            match (&app.address, &app.ask) {
                (_, Some(ask)) => {
                    if !asked && !work.typed.get_flag("personal") {
                        work.only(&["owner", "admin"], &place, ADDERS)?;
                    }
                    own_address(work, app, ask)?
                }
                (Some(address), None) if !asked => address.clone(),
                _ => {
                    let message = format!("{} has the same address for everyone.", app.name);
                    return Err(Problem::new("usage", message, "Leave out --part.").into());
                }
            }
        }
    };
    let blocks = work.blocks(&place).await?;
    let personal = work.typed.get_flag("personal");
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

/// The answer about a block that was added or edited. One that is personal can be gone when the
/// same operation is sent again, and then there is only its ID.
fn changed(place: &Place, saved: &Value) -> Value {
    let mut answer = json!({
        "workspace": place.shown,
        "position": saved["position"],
        "block": saved["block"],
    });
    if saved["block"].is_null() {
        answer["removed"] = json!({ "block_id": saved["removed"] });
    }
    answer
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
    let mut answer = changed(&place, &saved);
    answer["was"] = was.into();
    Ok(answer)
}

async fn share(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let blocks = work.blocks(&place).await?;
    let wanted = work.text("block").unwrap_or_default();
    let block = block(&blocks, wanted)?;
    let (name, workspace) = (text(&block["name"]), text(&place.shown["name"]));
    if block["personal"] != true {
        let message = format!("Everyone in {workspace} has {name} already.");
        let next = "Name a personal block, as block list shows them.";
        return Err(Problem::new("not_personal", message, next).into());
    }
    let managers = ["owner", "admin"];
    if !work.confirms(name) {
        work.only(&managers, &place, SHARERS)?;
        work.ask(&Risk {
            happens: format!(
                "Everyone in {workspace} gets {name} at the end of their rail, and it belongs to \
                 the workspace from then on. You cannot make it personal again."
            ),
            name,
            command: format!("block share {}", quoted(wanted)),
        })?;
    }
    // Nobody's layout names a new block, and then it stands at the end. So this person's has to
    // say where it is first. Whoever may not share leaves nothing behind.
    let id = text(&block["block_id"]).to_owned();
    if managers.contains(&text(&place.shown["role"])) && !Rail::names(&blocks, &id) {
        let operation = meaning::once()?;
        let before = &blocks["layout"];
        let layout = Rail::of(&blocks).layout(before, &[id], &operation);
        let values = json!({
            "workspace": place.context,
            "seen": seen(&blocks),
            "version": before["version"],
            "operation_id": operation,
            "layout": layout,
        });
        work.look("arrangeBlocks", values).await?;
    }
    let saved = work
        .call(
            "shareBlock",
            json!({
                "workspace": place.context,
                "seen": seen(&blocks),
                "block_id": block["block_id"],
                "version": block["version"],
            }),
        )
        .await?;
    Ok(changed(&place, &saved))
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
        let mut all = blocks["blocks"].as_array().into_iter().flatten();
        let own = |block: &&Value| {
            block["personal"] == true && things.iter().any(|id| block["block_id"] == **id)
        };
        if let Some(own) = all.find(own) {
            let message = format!(
                "{} is a personal block.",
                own["name"].as_str().unwrap_or_default()
            );
            let next = "It is only on your rail. Remove it with block remove, or move it.";
            return Err(Problem::new("wrong_place", message, next).into());
        }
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

fn shared(answer: &Value, here: &Here) -> Text {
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

    #[test]
    fn a_colour_for_everyone_says_nothing_about_ones_own_blocks() {
        let blocks = json!({ "blocks": [
            { "paint": COLOURS[0], "personal": false }, { "paint": COLOURS[1], "personal": true },
        ] });
        assert_eq!(free_colour(&blocks, false), COLOURS[1]);
        assert_eq!(free_colour(&blocks, true), COLOURS[2]);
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
