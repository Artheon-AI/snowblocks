//! The fields that the team adds to a kind of record.
use crate::action::{Action, Argument, Effect, Group, Kind, Need, Refusal, Run};
use crate::outcome::{Outcome, Problem};
use crate::record::names::Names;
use crate::work::Work;
use serde_json::{Value, json};

const WHO: &str = "Only the Owner, Admins and Editors can change fields.";
const ERASERS: &str = "Only the Owner and Admins can erase fields.";
const KIND: Argument = Argument::new(
    "kind",
    "KIND",
    Kind::Choice(&["contact", "company", "deal"]),
    "",
)
.needed(Need::Required);
const FIELD: Argument = Argument::text("field", "FIELD", "Name, key or ID").needed(Need::Required);
const NAME: Argument = Argument::text("name", "NAME", "");
const ASK: Argument = Argument::flag("ask", "Ask for it in a new record");
const TYPES: &[&str] = &[
    "text", "number", "money", "date", "choice", "several", "yes_no", "link", "person", "rating",
];

pub const GROUP: Group = Group {
    name: "field",
    about: "Change the team's own fields.",
    actions: &[ADD, EDIT, REMOVE, RESTORE, ERASE],
    refusals: &[
        Refusal {
            reason: "field_unknown",
            message: "This field is gone.",
            next: "See {record fields}.",
        },
        Refusal {
            reason: "field_name_taken",
            message: "A field has this name already.",
            next: "Choose another name.",
        },
        Refusal {
            reason: "field_limit",
            message: "There are 100 own fields already.",
            next: "See {record fields}.",
        },
        Refusal {
            reason: "field_changed",
            message: "Someone changed this field meanwhile.",
            next: "See {record fields}.",
        },
        Refusal {
            reason: "field_used",
            message: "The field stays until you confirm how many records have a value.",
            next: "Check the count and repeat.",
        },
        Refusal {
            reason: "invalid_name",
            message: "Give it a name.",
            next: "Use up to 100 characters for a field or 60 for an option.",
        },
        Refusal {
            reason: "option_name_taken",
            message: "An option has this name already.",
            next: "Give each option a different name.",
        },
        Refusal {
            reason: "option_limit",
            message: "There are too many options.",
            next: "Give up to 250 options.",
        },
    ],
};

pub const ADD: Action = Action {
    name: "add",
    about: "Adds a field.",
    more: "",
    arguments: &[
        KIND,
        NAME.needed(Need::Required),
        Argument::new("type", "TYPE", Kind::Choice(TYPES), "").needed(Need::Required),
        Argument::text("options", "NAMES", "Comma-separated for choice or several"),
        ASK,
    ],
    in_workspace: true,
    operations: &["changeField"],
    effect: Effect::Changes,
    who: WHO,
    look: None,
    run: Run::Everywhere(|work| Box::pin(change(work, "add"))),
};
pub const EDIT: Action = Action {
    name: "edit",
    about: "Renames a field or changes when to ask for it.",
    more: "",
    arguments: &[
        KIND,
        FIELD,
        NAME,
        ASK.not_with(&["no_ask"]),
        Argument::flag("no_ask", "Stop asking").not_with(&["ask"]),
    ],
    in_workspace: true,
    operations: &["changeField"],
    effect: Effect::Changes,
    who: WHO,
    look: None,
    run: Run::Everywhere(|work| Box::pin(change(work, "edit"))),
};
pub const REMOVE: Action = Action {
    name: "remove",
    about: "Removes a field. Omit count first to see how many records have a value.",
    more: "{record undo} brings it back with its values.",
    arguments: &[
        KIND,
        FIELD,
        Argument::new("count", "NUMBER", Kind::Count, "Confirm this many records"),
    ],
    in_workspace: true,
    operations: &["changeField"],
    effect: Effect::Removes,
    who: WHO,
    look: None,
    run: Run::Everywhere(|work| Box::pin(change(work, "remove"))),
};

pub const RESTORE: Action = Action {
    name: "restore",
    about: "Restores a field with its values and options.",
    more: "See the fields in the trash with {record fields}.",
    arguments: &[KIND, FIELD],
    in_workspace: true,
    operations: &["changeField"],
    effect: Effect::Changes,
    who: WHO,
    look: None,
    run: Run::Everywhere(|work| Box::pin(change(work, "restore"))),
};

pub const ERASE: Action = Action {
    name: "erase",
    about: "Erases a field in the trash for good.",
    more: "Its values go even on records in the trash.",
    arguments: &[KIND, FIELD],
    in_workspace: true,
    operations: &["changeField"],
    effect: Effect::CannotBeUndone,
    who: ERASERS,
    look: None,
    run: Run::ByAPerson(
        |work| Box::pin(change(work, "erase")),
        "the Trash",
        "No agent can erase a field for good.",
    ),
};

async fn change(work: &mut Work<'_>, what: &str) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    work.changes(&place, WHO)?;
    let kind = work.text("kind").unwrap_or_default();
    work.looks(format!("record fields {kind}"));
    let mut input = json!({"workspace":place.context,"kind":kind});
    let ask = work.flag("ask");
    if what == "add" {
        let options: Vec<_> = work
            .text("options")
            .into_iter()
            .flat_map(|text| text.split(','))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|name| json!({"name":name}))
            .collect();
        if !options.is_empty() && !matches!(work.text("type"), Some("choice" | "several")) {
            return Err(Problem::new(
                "usage",
                "Only a choice can have options.",
                "Take choice or several.",
            )
            .into());
        }
        input["add"] = json!({"name":work.given("name"),"type":work.given("type"),"ask":ask,"options":options});
    } else {
        let mut names = Names::new(&place);
        let trash = matches!(what, "restore" | "erase");
        names.in_trash = trash;
        names.describe(work, kind).await?;
        let field = names.known(kind, work.text("field").unwrap_or_default())?;
        if field["id"].is_null() {
            return Err(Problem::new(
                "built_in",
                "This is a built-in field.",
                work.said("Choose an own field from {record fields}."),
            )
            .into());
        }
        input["id"] = field["id"].clone();
        input["saw"] = json!({"name":field["name"],"ask":field["ask"]});
        if trash {
            if what == "erase" {
                work.only(&["owner", "admin"], &place, ERASERS)?;
                confirm_erase(work, kind, &field)?;
            }
            input[what] = true.into();
        } else if what == "edit" {
            let switch = if work.flag("no_ask") {
                Some(false)
            } else {
                work.given("ask").as_bool()
            };
            if work.text("name").is_none() && switch.is_none() {
                return Err(Problem::new(
                    "usage",
                    "Nothing to change.",
                    work.said("Give {name}, {ask} or {no_ask}."),
                )
                .into());
            }
            input["edit"] = json!({"name":work.text("name"),"ask":switch});
        } else {
            input["remove"] = json!({"count":work.given("count")});
        }
    }
    let mut done = work
        .call("changeField", input)
        .await
        .map_err(|mut outcome| {
            if let Outcome::Refused {
                reason,
                message,
                next,
                more,
                ..
            } = &mut outcome
                && reason == "field_used"
                && let Some(n) = more.get("records").and_then(Value::as_i64)
            {
                *message = match n {
                    0 => format!("It is empty on every {kind}."),
                    1 => format!("Its values on 1 {kind} go with it."),
                    _ => format!(
                        "Its values on {n} {} go with it.",
                        match kind {
                            "company" => "companies",
                            "contact" => "contacts",
                            _ => "deals",
                        }
                    ),
                };
                *next = work.said(&format!("To remove it, repeat with {{count}} {n}."));
            }
            outcome
        })?;
    Ok(json!({"workspace":place.shown,"change":done["mark"],"field":done["field"].take()}))
}

fn confirm_erase(work: &Work<'_>, kind: &str, field: &Value) -> Result<(), Outcome> {
    let name = crate::text(&field["name"]);
    if !work.confirms(name) {
        work.ask(&crate::client::Risk {
            happens: vec![format!(
                "This erases the field {name} and all its values for good."
            )],
            name,
            command: "field erase",
            what: &[kind, crate::text(&field["field"])],
        })?;
    }
    Ok(())
}
