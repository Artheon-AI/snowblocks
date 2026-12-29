//! The group `block`: the blocks everyone in a workspace shares, those that a member has only for
//! themselves, and one's own rail of them.
//!
//! `block watch` goes on for as long as someone looks, so only the command line has it.
mod apps;
mod arrange;
mod rail;

use serde_json::{Map, Value, json};

use self::apps::{add, apps, own};
use self::arrange::arrange;
use self::rail::Rail;
use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::client::Risk;
use crate::meaning;
use crate::outcome::{Outcome, Problem};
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

/// The point that a change relies on.
pub fn seen(blocks: &Value) -> Value {
    json!([{ "position": blocks["position"], "mark": blocks["mark"] }])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::operations::{Kind, operations};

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
