//! The group `workspace`: the workspaces of a person, and who they belong to.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Need, Refusal, Run};
use crate::client::Risk;
use crate::member::{self, MEMBER, others};
use crate::outcome::{Outcome, Problem};
use crate::person::{self, called};
use crate::picture;
use crate::text;
use crate::words::names;
use crate::work::Work;

const HAVE: &str = "Only someone with an account has workspaces.";
const OWNER: &str = "Only the Owner of a workspace can hand it over or delete it.";
const STAYS: &str = "The Owner cannot leave, because a workspace needs one.";
const HAND_OVER: &str = "To make someone else the Owner first: {workspace transfer}. To delete it \
                         instead: {workspace delete}.";
const ONLY_A_PERSON: &str = "What an agent reads can mislead it, and its person could not take this \
                             back alone.";

pub const GROUP: Group = Group {
    name: "workspace",
    about: "Lists, chooses, creates, changes, hands over, leaves and deletes workspaces.",
    actions: &[
        LIST, USE, CREATE, RENAME, EDIT, PICTURE, TRANSFER, LEAVE, DELETE,
    ],
    refusals: &[
        Refusal {
            reason: "name_changed",
            message: "Someone else renamed the workspace meanwhile, so nothing was saved.",
            next: "Look at its name again with {workspace list}, then decide.",
        },
        Refusal {
            reason: "settings_changed",
            message: "Someone else changed this setting meanwhile, so nothing was saved.",
            next: "Look at it again with {workspace list}, then decide.",
        },
        Refusal {
            reason: "invalid_time_zone",
            message: "There is no such time zone, so nothing was saved.",
            next: "Give its name in the IANA database, such as Europe/Prague or UTC.",
        },
        Refusal {
            reason: "invalid_currency",
            message: "There is no such currency, so nothing was saved.",
            next: "Give its ISO code in capital letters, such as EUR.",
        },
        Refusal {
            reason: "no_rate",
            message: "Nobody knows a rate between the currency of the workspace and this one, so \
                      nothing was saved. Its deals would be worth nothing that anybody can say.",
            next: "Say what one of the new currency is worth first with {crm edit}, such as currency \
                   USD and rate 0.86, or rate daily where the bank has one. Then do this again.",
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

pub const LIST: Action = Action {
    name: "list",
    about: "Lists your workspaces, with your role in each, its time zone and currency.",
    more: "",
    arguments: &[],
    in_workspace: false,
    operations: &["listWorkspaces"],
    effect: Effect::Reads,
    who: HAVE,
    look: None,
    run: Run::Everywhere(|work| Box::pin(list(work))),
};

pub const USE: Action = Action {
    name: "use",
    about: "Chooses the workspace that commands at this instance are for.",
    more: "",
    arguments: &[name("Its name or ID")],
    in_workspace: false,
    // Only the machine of the person keeps it.
    operations: &[],
    effect: Effect::Changes,
    who: HAVE,
    look: None,
    run: Run::InATerminal(
        "It is a setting of the command line. An agent names the workspace in each call.",
    ),
};

pub const CREATE: Action = Action {
    name: "create",
    about: "Creates a workspace with you as its Owner.",
    more: "",
    arguments: &[name("Its name")],
    in_workspace: false,
    operations: &["createWorkspace"],
    effect: Effect::Changes,
    who: "Only an instance administrator can create a workspace.",
    look: Some("workspace list"),
    run: Run::Everywhere(|work| Box::pin(create(work))),
};

pub const RENAME: Action = Action {
    name: "rename",
    about: "Renames a workspace for everyone in it.",
    more: "",
    arguments: &[name("Its new name")],
    in_workspace: true,
    operations: &["renameWorkspace"],
    effect: Effect::Changes,
    who: "Only the Owner and Admins of a workspace can rename it.",
    look: Some("workspace list"),
    run: Run::Everywhere(|work| Box::pin(rename(work))),
};

pub const EDIT: Action = Action {
    name: "edit",
    about: "Changes the time zone and the currency of a workspace.",
    more: "Another currency changes no deal. Each keeps its own, and sums are in the new one. A \
           rate that somebody typed becomes that of the day where the bank has one.",
    arguments: &[
        Argument::text("time_zone", "ZONE", "Such as Europe/Prague")
            .needed(Need::Without("currency")),
        Argument::text("currency", "CODE", "Such as EUR"),
    ],
    in_workspace: true,
    operations: &["changeWorkspaceSettings"],
    effect: Effect::Changes,
    who: "Only the Owner and Admins of a workspace can change its time zone and currency.",
    look: Some("workspace list"),
    run: Run::Everywhere(|work| Box::pin(edit(work))),
};

pub const PICTURE: Action = Action {
    name: "picture",
    about: "Sets or removes the picture of a workspace, for everyone in it.",
    more: "Snowblocks keeps only a small square from the middle, and nothing else that the file \
           says.",
    arguments: picture::ARGUMENTS,
    in_workspace: true,
    operations: &["setWorkspacePicture", "removeWorkspacePicture"],
    effect: Effect::Changes,
    who: "Only the Owner and Admins of a workspace can change its picture.",
    look: Some("workspace list"),
    run: Run::InATerminal(picture::FROM_A_FILE),
};

pub const TRANSFER: Action = Action {
    name: "transfer",
    about: "Hands a workspace over to another member.",
    more: "They become the Owner and you become an Admin. Only they can give it back. Open \
           invitations for an Admin that you made stop working until they renew them.",
    arguments: &[MEMBER],
    in_workspace: true,
    operations: &["transferOwnership"],
    effect: Effect::CannotBeUndone,
    who: OWNER,
    look: Some("member list"),
    run: Run::ByAPerson(|work| Box::pin(transfer(work)), "Settings", ONLY_A_PERSON),
};

pub const LEAVE: Action = Action {
    name: "leave",
    about: "Ends your own membership of a workspace.",
    more: "You lose access at once, and need a new invitation to come back. Your rail and your \
           personal blocks are deleted. Blocks for everyone stay. Open invitations that you made \
           stop working until someone renews them.",
    arguments: &[],
    in_workspace: true,
    operations: &["leaveWorkspace"],
    effect: Effect::CannotBeUndone,
    who: "Only a member can leave a workspace.",
    look: Some("workspace list"),
    run: Run::Everywhere(|work| Box::pin(leave(work))),
};

pub const DELETE: Action = Action {
    name: "delete",
    about: "Deletes a workspace and everything in it, for everyone.",
    more: "Its blocks, records and open invitations go with it, for good, and every member loses it at \
           once. The apps themselves and everyone's accounts stay.",
    arguments: &[],
    in_workspace: true,
    operations: &["deleteWorkspace"],
    effect: Effect::CannotBeUndone,
    who: OWNER,
    look: Some("workspace list"),
    run: Run::ByAPerson(|work| Box::pin(delete(work)), "Settings", ONLY_A_PERSON),
};

const fn name(about: &'static str) -> Argument {
    Argument::text("name", "NAME", about).needed(Need::Required)
}

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    work.call("listWorkspaces", json!({})).await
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

async fn edit(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let found = work.find("openWorkspace", &place).await?;
    let was = json!({ "time_zone": found["time_zone"], "currency": found["currency"] });
    let mut now = was.clone();
    for name in ["time_zone", "currency"] {
        if let Some(wanted) = work.text(name) {
            now[name] = wanted.into();
        }
    }
    let values = json!({ "workspace": place.context, "from": was, "to": now });
    work.call("changeWorkspaceSettings", values).await?;
    let mut workspace = place.shown.clone();
    for name in ["time_zone", "currency"] {
        workspace[name] = now[name].take();
    }
    Ok(json!({ "workspace": workspace, "was": was }))
}

async fn transfer(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let team = work.find("listMembers", &place).await?;
    let to = member::named(&team, work)?;
    if to["current"] == true {
        let next = work.said("Name another member, as {member list} shows them.");
        return Err(Problem::new("usage", "You cannot hand it over to yourself.", next).into());
    }
    let (name, person) = (text(&place.shown["name"]), called(&to));
    if !work.confirms(name) {
        work.only(&["owner"], &place, OWNER)?;
        work.ask(&Risk {
            happens: vec![format!(
                "{person} becomes the Owner of {name}, and you become an Admin. Only {person} can \
                 give it back. Open invitations for an Admin that you made stop working until \
                 {person} renews them."
            )],
            name,
            command: "workspace transfer",
            what: &[text(&to["username"])],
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
            let next = work.said(HAND_OVER);
            return Err(Problem::new("owner_must_transfer", STAYS, next).into());
        }
        let invitations = if role == "admin" {
            " Open invitations that you made stop working until someone renews them."
        } else {
            ""
        };
        work.ask(&Risk {
            happens: vec![format!(
                "You lose access to {name} at once, and need a new invitation to come back. Your \
                 rail and your personal blocks are deleted. Blocks that you added for everyone \
                 stay.{invitations}"
            )],
            name,
            command: "workspace leave",
            what: &[],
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
            happens: vec![format!(
                "This deletes {name} with all its blocks, records and open invitations, for good. {whom} \
                 The apps themselves and everyone's accounts stay."
            )],
            name,
            command: "workspace delete",
            what: &[],
        })?;
    }
    let values = json!({ "workspace": place.context });
    work.call("deleteWorkspace", values).await?;
    Ok(json!({ "deleted": place.shown }))
}
