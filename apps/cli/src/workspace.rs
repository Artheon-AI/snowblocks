//! The group `workspace` in a terminal, with what only a terminal does: choosing a workspace for the
//! commands that follow, and reading a picture from a file.
use serde_json::{Value, json};
use snowblocks_actions::workspace as shared;

use crate::ask::text;
use crate::instances::instead;
use crate::lookup::one;
use crate::outcome::Outcome;
use crate::output::Here;
use crate::person::called;
use crate::picture;
use crate::terminal::{Entry, Group};
use crate::text::{Row, Text};
use crate::words::role_name;
use crate::work::{Place, Work};

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "",
    commands: &[
        Entry::of(&shared::LIST, "", &[], listed),
        Entry::of(
            &shared::USE,
            "It counts for every command there that names none. What comes first is -w, then \
             SNOWBLOCKS_WORKSPACE, then a .snowblocks.json in this folder or one around it, \
             which names both:\n  \
             {\"instance\": \"https://blocks.example.com\", \"workspace\": \"North\"}\n\n\
             Nothing changes for anyone else, and nothing in the workspace.",
            &["name"],
            chosen,
        )
        .by(|work| Box::pin(choose(work))),
        Entry::of(
            &shared::CREATE,
            "Example:\n  NAME workspace create \"North Sea\"",
            &["name"],
            created,
        ),
        Entry::of(
            &shared::RENAME,
            "Example:\n  NAME workspace rename \"North Sea\" -w North",
            &["name"],
            renamed,
        ),
        Entry::of(
            &shared::EDIT,
            "Example:\n  NAME workspace edit --time-zone Europe/Prague --currency CZK",
            &[],
            edited,
        ),
        Entry::of(
            &shared::PICTURE,
            "Examples:\n  NAME workspace picture logo.png -w North\n  \
             NAME workspace picture --remove -w North",
            &["file"],
            picture_changed,
        )
        .by(|work| Box::pin(change_picture(work))),
        Entry::of(
            &shared::TRANSFER,
            "In a terminal it asks for the name of the workspace. Elsewhere, give the \
             name with --confirm:\n  \
             NAME workspace transfer nora -w North --confirm North",
            &["member"],
            transferred,
        ),
        Entry::of(
            &shared::LEAVE,
            "In a terminal it asks for the name of the workspace. Elsewhere, give the \
             name with --confirm:\n  \
             NAME workspace leave -w North --confirm North",
            &[],
            left,
        ),
        Entry::of(
            &shared::DELETE,
            "In a terminal it asks for the name of the workspace. Elsewhere, give the \
             name with --confirm:\n  \
             NAME workspace delete -w North --confirm North",
            &[],
            deleted,
        ),
    ],
};

async fn choose(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let mut answer = work.call("listWorkspaces", json!({})).await?;
    let mine = match answer["workspaces"].take() {
        Value::Array(mine) => mine,
        _ => Vec::new(),
    };
    let wanted = work.text("name").unwrap_or_default();
    let found = one("workspace", wanted, &mine, "workspace_id", "name")?;
    let now = work.keep_workspace(&found, &mine).await?;
    Ok(json!({
        "workspace": {
            "workspace_id": found["workspace_id"], "name": found["name"], "role": found["role"],
        },
        "now": now,
    }))
}

async fn change_picture(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let image = picture::given(work)?;
    let place = work.workspace().await?;
    let from = picture_of(work, &place).await?;
    let picture = if let Some(image) = image {
        let values = json!({ "workspace": place.context, "from": from, "image": image });
        work.call("setWorkspacePicture", values).await?;
        // The instance names the new one.
        picture_of(work, &place).await.unwrap_or_default()
    } else {
        // Without one the instance still says whether they may do it.
        let from = from.as_str().unwrap_or_default();
        let values = json!({ "workspace": place.context, "from": from });
        work.call("removeWorkspacePicture", values).await?;
        Value::Null
    };
    let mut workspace = place.shown.clone();
    workspace["picture"] = picture;
    Ok(json!({
        "workspace": workspace, "removed": work.text("file").is_none(),
        "was": { "picture": from },
    }))
}

/// The ID of the picture that a workspace has now.
async fn picture_of(work: &mut Work<'_>, place: &Place) -> Result<Value, Outcome> {
    let mut found = work.find("openWorkspace", place).await?;
    Ok(found["picture"].take())
}

fn listed(answer: &Value, here: &Here) -> Text {
    let all = answer["workspaces"]
        .as_array()
        .map_or(&[][..], Vec::as_slice);
    let count = match all.len() {
        0 => "none yet".to_owned(),
        many => many.to_string(),
    };
    let row = |one: &Value| {
        let role = role_name(text(&one["role"]));
        let picture = if one["picture"].is_null() {
            ""
        } else {
            ", with a picture"
        };
        let (zone, currency) = (text(&one["time_zone"]), text(&one["currency"]));
        Row::new(
            text(&one["name"]),
            &format!("{role}, {zone}, {currency}{picture}"),
        )
    };
    let rows: Vec<_> = all.iter().map(row).collect();
    let list = Text::title("Your workspaces", &count).rows(&rows);
    match all.first() {
        Some(first) => list.next(&here.command_in(text(&first["name"]), "block list")),
        None if answer["can_create"] == true => list.next(&here.command("workspace create NAME")),
        None => list.line("Ask someone to invite you."),
    }
}

fn chosen(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["workspace"]["name"]);
    let place = json!({
        "instance": answer["where"]["instance"], "workspace": answer["now"],
    });
    let text = Text::done(&format!("Commands at this instance use {name} from now on"));
    instead(text, &place, &answer["now"]).next(&here.command("block list"))
}

fn created(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["workspace"]["name"]);
    Text::done(&format!("Created {name}, and you are its Owner"))
        .next(&here.command_in(name, "invite create ROLE"))
}

fn renamed(answer: &Value, here: &Here) -> Text {
    let (was, name) = (&answer["was"]["name"], text(&answer["workspace"]["name"]));
    Text::done(&format!(
        "Renamed {} to {name} for everyone in it",
        text(was)
    ))
    .next(&here.command("workspace list"))
}

fn edited(answer: &Value, here: &Here) -> Text {
    let workspace = &answer["workspace"];
    Text::done(&format!(
        "{} has the time zone {} and the currency {} now",
        text(&workspace["name"]),
        text(&workspace["time_zone"]),
        text(&workspace["currency"])
    ))
    .next(&here.command("workspace list"))
}

fn picture_changed(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["workspace"]["name"]);
    let done = match (&answer["removed"], &answer["was"]["picture"]) {
        (Value::Bool(true), Value::Null) => format!("{name} has no picture"),
        (Value::Bool(true), _) => format!("Removed the picture of {name} for everyone in it"),
        _ => format!("Saved the picture of {name} for everyone in it"),
    };
    Text::done(&done).next(&here.command("workspace list"))
}

fn transferred(answer: &Value, here: &Here) -> Text {
    let (owner, name) = (called(&answer["owner"]), text(&answer["workspace"]["name"]));
    Text::done(&format!(
        "{owner} is the Owner of {name} now, and you are an Admin"
    ))
    .next(&here.command("member list"))
}

fn left(answer: &Value, here: &Here) -> Text {
    Text::done(&format!("You left {}", text(&answer["left"]["name"])))
        .next(&here.command("workspace list"))
}

fn deleted(answer: &Value, here: &Here) -> Text {
    let name = text(&answer["deleted"]["name"]);
    Text::done(&format!("Deleted {name} for everyone")).next(&here.command("workspace list"))
}
