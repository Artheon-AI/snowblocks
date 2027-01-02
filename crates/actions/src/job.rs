//! Progress of work that can outlive the session that started it.
use crate::action::{Action, Argument, Effect, Group, Refusal, Run};
use crate::work::MEMBERS;
use serde_json::json;

pub const GROUP: Group = Group {
    name: "job",
    about: "Follow a large change.",
    actions: &[SHOW, STOP],
    refusals: &[Refusal {
        reason: "change_unknown",
        message: "There is no such job in this workspace.",
        next: "Check the workspace and the ID.",
    }],
};

pub const SHOW: Action = Action {
    name: "show",
    about: "Show progress and skipped records.",
    more: "",
    arguments: &[Argument::text(
        "id",
        "ID",
        "Without it, the running or last job",
    )],
    in_workspace: true,
    operations: &["showJob"],
    effect: Effect::Reads,
    who: MEMBERS,
    look: None,
    run: Run::Everywhere(|work| {
        Box::pin(async move {
            let place = work.workspace().await?;
            let mut answer = work
                .call(
                    "showJob",
                    json!({"workspace":place.context,"id":work.text("id")}),
                )
                .await?;
            answer["workspace"] = place.shown;
            Ok(answer)
        })
    }),
};

pub const STOP: Action = Action {
    name: "stop",
    about: "Stop your change. Owners and Admins can stop anyone’s.",
    more: "What is done stays and can be undone.",
    arguments: &[Argument::text("id", "ID", "Without it, the running job")],
    in_workspace: true,
    operations: &["stopJob"],
    effect: Effect::Changes,
    who: "Only whoever started the change, the Owner and Admins can stop it.",
    look: Some("job show"),
    run: Run::Everywhere(|work| {
        Box::pin(async move {
            let place = work.workspace().await?;
            work.changes(
                &place,
                "Only the Owner, Admins and Editors can stop a change.",
            )?;
            let id = match work.text("id") {
                Some(id) => json!(id),
                None => work
                    .call("showJob", json!({"workspace":place.context}))
                    .await?["id"]
                    .take(),
            };
            let mut answer = work
                .call("stopJob", json!({"workspace":place.context,"id":id}))
                .await?;
            answer["workspace"] = place.shown;
            Ok(answer)
        })
    }),
};
