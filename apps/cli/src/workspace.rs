//! The group `workspace`: the workspaces of a person, and who they belong to.
use clap::Arg;
use serde_json::{Value, json};

use crate::ask::{Risk, text};
use crate::instances::instead;
use crate::lookup::one;
use crate::member::{self, others};
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::person::{self, called};
use crate::picture;
use crate::table::{Entry, Group, Refusal};
use crate::text::{Row, Text};
use crate::words::{names, role_name};
use crate::work::{Place, Work};

const OWNER: &str = "Only the Owner of a workspace can hand it over or delete it.";
const STAYS: &str = "The Owner cannot leave, because a workspace needs one.";
const HAND_OVER: &str = "Hand it over with workspace transfer first, or delete it.";

pub(crate) const GROUP: Group = Group {
    name: "workspace",
    about: "Lists, chooses, creates, renames, hands over, leaves and deletes workspaces.",
    commands: &[
        Entry {
            action: None,
            name: "list",
            about: "Lists your workspaces, with your role in each.",
            help: "",
            operations: &["listWorkspaces"],
            who: "Only someone with an account has workspaces.",
            look: None,
            options: Vec::new,
            run: |work| Box::pin(list(work)),
            text: listed,
        },
        Entry {
            action: None,
            name: "use",
            about: "Chooses the workspace that commands at this instance are for.",
            help: "It counts for every command there that names none. What comes first is -w, then \
                   SNOWBLOCKS_WORKSPACE, then a .snowblocks.json in this folder or one around it, \
                   which names both:\n  \
                   {\"instance\": \"https://blocks.example.com\", \"workspace\": \"North\"}\n\n\
                   Nothing changes for anyone else, and nothing in the workspace.",
            // Only this machine keeps it.
            operations: &[],
            who: "Only someone with an account has workspaces.",
            look: None,
            options: || vec![name("Its name or ID")],
            run: |work| Box::pin(choose(work)),
            text: chosen,
        },
        Entry {
            action: None,
            name: "create",
            about: "Creates a workspace with you as its Owner.",
            help: "Example:\n  NAME workspace create \"North Sea\"",
            operations: &["createWorkspace"],
            who: "Only an instance administrator can create a workspace.",
            look: Some("workspace list"),
            options: || vec![name("Its name")],
            run: |work| Box::pin(create(work)),
            text: created,
        },
        Entry {
            action: None,
            name: "rename",
            about: "Renames a workspace for everyone in it.",
            help: "Example:\n  NAME workspace rename \"North Sea\" -w North",
            operations: &["renameWorkspace"],
            who: "Only the Owner and Admins of a workspace can rename it.",
            look: Some("workspace list"),
            options: || vec![name("Its new name")],
            run: |work| Box::pin(rename(work)),
            text: renamed,
        },
        Entry {
            action: None,
            name: "picture",
            about: "Sets or removes the picture of a workspace, for everyone in it.",
            help: "Snowblocks keeps only a small square from the middle, and nothing else that the \
                   file says.\n\n\
                   Examples:\n  NAME workspace picture logo.png -w North\n  \
                   NAME workspace picture --remove -w North",
            operations: &["setWorkspacePicture", "removeWorkspacePicture"],
            who: "Only the Owner and Admins of a workspace can change its picture.",
            look: Some("workspace list"),
            options: picture::options,
            run: |work| Box::pin(change_picture(work)),
            text: picture_changed,
        },
        Entry {
            action: None,
            name: "transfer",
            about: "Hands a workspace over to another member.",
            help: "They become the Owner and you become an Admin. Only they can give it back.\n\n\
                   In a terminal it asks for the name of the workspace. Elsewhere, give the \
                   name with --confirm:\n  \
                   NAME workspace transfer nora -w North --confirm North",
            operations: &["transferOwnership"],
            who: OWNER,
            look: Some("member list"),
            options: || vec![member::which()],
            run: |work| Box::pin(transfer(work)),
            text: transferred,
        },
        Entry {
            action: None,
            name: "leave",
            about: "Ends your own membership of a workspace.",
            help: "In a terminal it asks for the name of the workspace. Elsewhere, give the \
                   name with --confirm:\n  \
                   NAME workspace leave -w North --confirm North",
            operations: &["leaveWorkspace"],
            who: "Only a member can leave a workspace.",
            look: Some("workspace list"),
            options: Vec::new,
            run: |work| Box::pin(leave(work)),
            text: left,
        },
        Entry {
            action: None,
            name: "delete",
            about: "Deletes a workspace and everything in it, for everyone.",
            help: "In a terminal it asks for the name of the workspace. Elsewhere, give the \
                   name with --confirm:\n  \
                   NAME workspace delete -w North --confirm North",
            operations: &["deleteWorkspace"],
            who: OWNER,
            look: Some("workspace list"),
            options: Vec::new,
            run: |work| Box::pin(delete(work)),
            text: deleted,
        },
    ],
    refusals: &[
        Refusal {
            reason: "name_changed",
            message: "Someone else renamed the workspace meanwhile, so nothing was saved.",
            next: "Look at its name again, then decide.",
        },
        member::CHANGED,
        picture::CHANGED,
        picture::INVALID,
        picture::TOO_LARGE,
        picture::TOO_MANY_PIXELS,
        Refusal {
            reason: "owner_must_transfer",
            message: STAYS,
            next: HAND_OVER,
        },
    ],
};

fn name(help: &'static str) -> Arg {
    Arg::new("name")
        .value_name("NAME")
        .help(help)
        .required(true)
}

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    work.call("listWorkspaces", json!({})).await
}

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

async fn create(work: &mut Work<'_>) -> Result<Value, Outcome> {
    // Only the app sets up an instance.
    let values = json!({ "name": work.text("name"), "first_setup": false });
    let made = work.call("createWorkspace", values).await?;
    Ok(json!({ "workspace": made }))
}

async fn rename(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let values = json!({ "workspace": place.context, "name": work.text("name") });
    let saved = work.call("renameWorkspace", values).await?;
    let mut workspace = place.shown.clone();
    workspace["name"] = saved["workspace"]["name"].clone();
    Ok(json!({ "workspace": workspace, "was": { "name": place.shown["name"] } }))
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

async fn transfer(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let team = work.find("listMembers", &place).await?;
    let to = member::find(&team, work.text("member").unwrap_or_default())?;
    if to["current"] == true {
        let next = "Name another member, as member list shows them.";
        return Err(Problem::new("usage", "You cannot hand it over to yourself.", next).into());
    }
    let (name, person) = (text(&place.shown["name"]), called(&to));
    if !work.confirms(name) {
        work.only(&["owner"], &place, OWNER)?;
        work.ask(&Risk {
            happens: format!(
                "{person} becomes the Owner of {name}, and you become an Admin. Only {person} can \
                 give it back. Open invitations for an Admin that you made stop working until \
                 {person} renews them."
            ),
            name,
            command: format!("workspace transfer {}", text(&to["username"])),
        })?;
    }
    let values = json!({
        "workspace": place.context, "membership_id": to["membership_id"], "from": to["role"],
    });
    work.call("transferOwnership", values).await?;
    let mut workspace = place.shown.clone();
    workspace["role"] = "admin".into();
    Ok(json!({ "workspace": workspace, "owner": person::shown(&to) }))
}

async fn leave(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let name = text(&place.shown["name"]);
    if !work.confirms(name) {
        let role = text(&place.shown["role"]);
        if role == "owner" {
            return Err(Problem::new("owner_must_transfer", STAYS, HAND_OVER).into());
        }
        let invitations = if role == "admin" {
            " Open invitations that you made stop working until someone renews them."
        } else {
            ""
        };
        work.ask(&Risk {
            happens: format!(
                "You lose access to {name} at once, and need a new invitation to come back. Your \
                 rail and your personal blocks are deleted. Blocks that you added for everyone \
                 stay.{invitations}"
            ),
            name,
            command: "workspace leave".to_owned(),
        })?;
    }
    let values = json!({ "workspace": place.context });
    work.call("leaveWorkspace", values).await?;
    Ok(json!({ "left": place.shown }))
}

async fn delete(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let name = text(&place.shown["name"]);
    if !work.confirms(name) {
        work.only(&["owner"], &place, OWNER)?;
        let team = work.find("listMembers", &place).await?;
        let others = others(&team);
        let whom = if others.is_empty() {
            "You are its only member.".to_owned()
        } else {
            format!("You and {} lose it at once.", names(&others))
        };
        work.ask(&Risk {
            happens: format!(
                "This deletes {name} with all its blocks and open invitations, for good. {whom} \
                 The apps themselves and everyone's accounts stay."
            ),
            name,
            command: "workspace delete".to_owned(),
        })?;
    }
    let values = json!({ "workspace": place.context });
    work.call("deleteWorkspace", values).await?;
    Ok(json!({ "deleted": place.shown }))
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
        Row::new(text(&one["name"]), &format!("{role}{picture}"))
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
