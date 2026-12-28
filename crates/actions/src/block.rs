//! The group `block`: the blocks everyone in a workspace shares, those that a member has only for
//! themselves, and one's own rail of them.
//!
//! `block watch` goes on for as long as someone looks, so only the command line has it.
use serde_json::{Map, Value, json};
use snowblocks_local::catalog::{App, Ask, Catalog};

use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::client::{Question, Risk};
use crate::lookup::{choices, one};
use crate::meaning;
use crate::outcome::{Outcome, Problem};
use crate::rail::{Rail, To};
use crate::text;
use crate::work::{MEMBERS, Place, Work, block};

const MANAGERS: &str = "Only the Owner and Admins of a workspace can change the blocks that everyone \
                        in it has.";
const ADDERS: &str = "Only the Owner and Admins of a workspace can add a block for everyone in it. \
                      Everyone can add one for themselves with {personal}.";
const SHARERS: &str = "Only the Owner and Admins of a workspace can share a block of theirs with \
                       everyone in it.";

pub const GROUP: Group = Group {
    name: "block",
    about: "Lists, adds, changes, arranges and watches the blocks of a workspace.",
    actions: &[LIST, APPS, ADD, EDIT, SHARE, REMOVE, ARRANGE, WATCH],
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
            next: "Look at it again with {block list}, then decide.",
        },
        Refusal {
            reason: "block_unavailable",
            message: "This block is not there any more.",
            next: "{block list} shows those that there are.",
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

pub const LIST: Action = Action {
    name: "list",
    about: "Lists the blocks in the order of your rail.",
    more: "Those that you took off your rail are listed apart, in JSON under off_rail. Personal \
           ones are only yours, and no other member is told of them.",
    arguments: &[],
    in_workspace: true,
    operations: &["listBlocks"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(list(work))),
};

pub const APPS: Action = Action {
    name: "apps",
    about: "Lists the ready-made apps that you can add by name.",
    more: "",
    arguments: &[Argument::new(
        "words",
        "WORDS",
        Kind::Texts,
        "Only those with all of these words in their name, job or description",
    )],
    in_workspace: false,
    // The list is part of this program.
    operations: &[],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| Box::pin(apps(work))),
};

pub const ADD: Action = Action {
    name: "add",
    about: "Adds a block for everyone in the workspace, or only for you.",
    more: "A ready-made app needs only its name and gets its logo. {block apps} lists them. Any \
           other app needs its address too.",
    arguments: &[
        Argument::text(
            "app",
            "NAME",
            "A ready-made app by its name or ID, or the name for one of your own",
        )
        .needed(Need::Required),
        Argument::text(
            "address",
            "ADDRESS",
            "Where your own app is, such as crm.example.com",
        )
        .not_with(&["name", "part"]),
        Argument::text("name", "NAME", "Another name for a ready-made app"),
        Argument::text(
            "part",
            "PART",
            "Your part of its address, such as acme in acme.atlassian.net",
        ),
        Argument::flag(
            "personal",
            "Only for you, as every member can. No other member is told of it",
        ),
        COLOUR,
        ICON,
    ],
    in_workspace: true,
    operations: &["addBlock"],
    effect: Effect::Changes,
    who: ADDERS,
    look: Some("block list"),
    run: Run::Everywhere(|work| Box::pin(add(work))),
};

pub const EDIT: Action = Action {
    name: "edit",
    about: "Changes the name, address or look of a block for everyone who has it.",
    more: "",
    arguments: &[
        BLOCK,
        Argument::text("name", "NAME", "Its new name"),
        Argument::text("address", "ADDRESS", "Its new address"),
        COLOUR,
        ICON,
    ],
    in_workspace: true,
    operations: &["editBlock"],
    effect: Effect::Changes,
    who: MANAGERS,
    look: Some("block list"),
    run: Run::Everywhere(|work| Box::pin(edit(work))),
};

pub const SHARE: Action = Action {
    name: "share",
    about: "Gives everyone in the workspace a block that is only yours.",
    more: "It belongs to the workspace from then on, and nobody can make it personal again. The \
           others get it at the end of their rail. It stays where it is on yours. Nobody is told \
           what it was called before.",
    arguments: &[BLOCK],
    in_workspace: true,
    operations: &["shareBlock"],
    effect: Effect::CannotBeUndone,
    who: SHARERS,
    look: Some("block list"),
    run: Run::Everywhere(|work| Box::pin(share(work))),
};

pub const REMOVE: Action = Action {
    name: "remove",
    about: "Removes a block for everyone who has it.",
    more: "The app that it leads to stays as it is.",
    arguments: &[BLOCK],
    in_workspace: true,
    operations: &["removeBlock"],
    effect: Effect::Removes,
    who: MANAGERS,
    look: Some("block list"),
    run: Run::Everywhere(|work| Box::pin(remove(work))),
};

pub const ARRANGE: Action = Action {
    name: "arrange",
    about: "Moves blocks in your own rail, takes them off it or brings them back.",
    more: "Nobody else's rail changes. Several move together, in the order you give. A block that \
           you take off stays off on all your devices, also after someone changes it. A personal \
           block is not taken off but removed.",
    arguments: &[
        Argument::new(
            "things",
            "BLOCK",
            Kind::Texts,
            "Blocks or folders, by name or ID",
        )
        .needed(Need::Without("reset"))
        .not_with(&["reset"]),
        Argument::flag("first", "To the start of the rail")
            .not_with(&["last", "before", "after", "folder", "off", "back", "reset"]),
        Argument::flag("last", "To the end of the rail")
            .not_with(&["first", "before", "after", "folder", "off", "back", "reset"]),
        Argument::text("before", "BLOCK", "In front of this block or folder")
            .not_with(&["first", "last", "after", "folder", "off", "back", "reset"]),
        Argument::text("after", "BLOCK", "Behind this block or folder")
            .not_with(&["first", "last", "before", "folder", "off", "back", "reset"]),
        Argument::text(
            "folder",
            "NAME",
            "Into this folder, which is made if there is none",
        )
        .not_with(&["first", "last", "before", "after", "off", "back", "reset"]),
        Argument::flag("off", "Off your rail, until you bring it back").not_with(&[
            "first", "last", "before", "after", "folder", "back", "reset",
        ]),
        Argument::flag("back", "Back to the end of your rail, if it is off")
            .not_with(&["first", "last", "before", "after", "folder", "off", "reset"]),
        Argument::flag(
            "reset",
            "All blocks, without folders, in the order they were added, personal ones last",
        )
        .not_with(&["first", "last", "before", "after", "folder", "off", "back"]),
    ],
    in_workspace: true,
    operations: &["arrangeBlocks"],
    effect: Effect::Changes,
    who: "Only members of a workspace have a rail in it.",
    look: Some("block list"),
    run: Run::Everywhere(|work| Box::pin(arrange(work))),
};

pub const WATCH: Action = Action {
    name: "watch",
    about: "Shows each change in the workspace as it happens.",
    more: "",
    arguments: &[
        Argument::text("seconds", "NUMBER", "End after this time"),
        Argument::text("changes", "NUMBER", "End after this many changes"),
        Argument::text(
            "after",
            "POSITION",
            "Start with what changed after this position, not from now",
        ),
    ],
    in_workspace: true,
    operations: &["followBlocks"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::InATerminal(
        "It goes on for as long as someone looks, and a tool has to answer within seconds.",
    ),
};

const BLOCK: Argument = Argument::text("block", "BLOCK", "Its name or ID").needed(Need::Required);
const COLOUR: Argument = Argument::new(
    "colour",
    "COLOUR",
    Kind::Choice(&COLOURS),
    "The colour of its tile",
);
const ICON: Argument = Argument::new(
    "icon",
    "ICON",
    Kind::Choice(&ICONS),
    "The picture on its tile, with logo for that of its app and none for its first letter",
);

/// In the order in which the app offers them.
const COLOURS: [&str; 9] = [
    "blue", "teal", "green", "amber", "orange", "red", "pink", "violet", "slate",
];
const ICONS: [&str; 19] = [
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
    NO_ICON,
];
/// The logo of the ready-made app that a block stands for.
const LOGO: &str = "logo";
/// The first letter of the name in place of an icon.
pub const NO_ICON: &str = "none";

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

async fn add(work: &mut Work<'_>) -> Result<Value, Outcome> {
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
    change("destination", own(work)?.map(Value::from));
    change("paint", work.text("colour").map(Value::from));
    let icon = |icon: &str| Some(icon).filter(|icon| *icon != NO_ICON).into();
    change("glyph", work.text("icon").map(icon));
    if set.is_empty() {
        let next = work.said("Add {name}, {address}, {colour} or {icon} with its new value.");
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
        let message = format!(
            "Everyone in {} has {} already.",
            work.written(workspace, "this workspace"),
            work.written(name, "this block"),
        );
        let next = work.said("Name a personal block, as {block list} shows them.");
        return Err(Problem::new("not_personal", message, next).into());
    }
    let managers = ["owner", "admin"];
    if !work.confirms(name) {
        work.only(&managers, &place, SHARERS)?;
        let (name, workspace) = (name, work.written(workspace, "this workspace"));
        work.ask(&Risk {
            happens: format!(
                "Everyone in {workspace} gets {name} at the end of their rail, and it belongs to \
                 the workspace from then on. You cannot make it personal again."
            ),
            name,
            command: "block share",
            what: &[wanted],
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
        work.call("arrangeBlocks", values)
            .await
            .map_err(|outcome| match outcome {
                // Its place may be saved by now. The next try goes on from there.
                Outcome::Unknown(why) => Problem::new(
                    "not_shared",
                    format!(
                        "It is still personal, because nobody knows whether its place on the rail \
                         was saved, which comes first. {}",
                        why.message
                    ),
                    "Run it again.",
                )
                .into(),
                known => known,
            })?;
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
    let goes = ["first", "last", "off", "back", "reset"]
        .iter()
        .any(|name| work.flag(name))
        || ["before", "after", "folder"]
            .iter()
            .any(|name| work.text(name).is_some());
    if !goes {
        let next = work.said(
            "Add {first}, {last}, {before} BLOCK, {after} BLOCK, {folder} NAME, {off} or {back}.",
        );
        return Err(Problem::new("usage", "It is not clear where to.", next).into());
    }
    let place = work.workspace().await?;
    let mut blocks = work.blocks(&place).await?;
    let operation = meaning::once()?;
    let before = &blocks["layout"];
    let layout = if work.flag("reset") {
        let touched = ["reset".to_owned()];
        Rail::unarranged(&blocks).layout(before, &touched, &operation)
    } else {
        let (rail, touched) = moved(work, Rail::of(&blocks), &blocks)?;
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

/// The rail after what was asked for, and the IDs of what it placed.
fn moved(work: &Work<'_>, rail: Rail, blocks: &Value) -> Result<(Rail, Vec<String>), Outcome> {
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
    let mut things = Vec::new();
    for wanted in work.texts("things") {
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
    if work.flag("off") {
        let mut all = blocks["blocks"].as_array().into_iter().flatten();
        let own = |block: &&Value| {
            block["personal"] == true && things.iter().any(|id| block["block_id"] == **id)
        };
        if let Some(own) = all.find(own) {
            let name = work.written(text(&own["name"]), "One of these");
            let message = format!("{name} is a personal block.");
            let next = "It is only on your rail. Remove it with {block remove}, or move it.";
            let next = work.said(next);
            return Err(Problem::new("wrong_place", message, next).into());
        }
        let touched = things.iter().filter(|id| !rail.is_off(id)).cloned();
        let touched = touched.collect();
        return Ok((rail.take_off(&things).map_err(wrong)?, touched));
    }
    if work.flag("back") {
        let touched = things.iter().filter(|id| rail.is_off(id)).cloned();
        let touched = touched.collect();
        return Ok((rail.bring_back(&things).map_err(wrong)?, touched));
    }
    let mut touched = things.clone();
    let beside = work
        .text("before")
        .or(work.text("after"))
        .map(find)
        .transpose()?;
    let beside = beside.unwrap_or_default();
    let mut folder = String::new();
    let to = if let Some(name) = work.text("folder") {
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
    } else if work.text("before").is_some() {
        To::Before(&beside)
    } else if work.text("after").is_some() {
        To::After(&beside)
    } else if work.flag("first") {
        To::First
    } else {
        To::Last
    };
    let rail = rail.place(&things, &to).map_err(wrong)?;
    Ok((rail, touched))
}

/// The point that a change relies on.
pub fn seen(blocks: &Value) -> Value {
    json!([{ "position": blocks["position"], "mark": blocks["mark"] }])
}

/// The address that someone gave. A single word is mostly the name of another app, and nobody would
/// notice before they open the block.
fn own(work: &Work<'_>) -> Result<Option<String>, Problem> {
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
    use crate::operations::{Kind, operations};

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

    /// The lists here are for help. The API decides.
    #[test]
    fn colours_and_icons_are_those_of_the_api() {
        let document = include_str!("../../../packages/api-client/openapi.json");
        let operations = operations(&serde_json::from_str(document).unwrap());
        let add = operations.iter().find(|one| one.id == "addBlock").unwrap();
        let icons: Vec<_> = ICONS.into_iter().filter(|icon| *icon != NO_ICON).collect();
        for (name, ours) in [("paint", &COLOURS[..]), ("glyph", &icons[..])] {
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
