//! The group `api`: every operation as a command with its name, and what someone typed as a request.
use std::collections::HashMap;
use std::io::IsTerminal;

use clap::builder::PossibleValuesParser;
use clap::{Arg, ArgMatches, Command};
use serde_json::Value;

use crate::app::{App, Call, quoted};
use crate::choice::{Because, Choice};
use crate::client::Person;
use crate::lookup::Lookup;
use crate::operations::{Field, Kind, Operation, Values, plain};
use crate::outcome::{Outcome, Problem};
use crate::output::Here;
use crate::program::Caller;
use crate::{ask, meaning, terminal};
use snowblocks_actions::member::ROLES;
use snowblocks_actions::{Effect, action};

pub(crate) const NAME: &str = "api";

pub(crate) fn command(program: &str, operations: &[Operation]) -> Command {
    Command::new(NAME)
        .about("Runs any operation of the API by its name.")
        .after_help(format!(
            "{program} {NAME} OPERATION --help shows what one takes.\n\
             Workspaces, blocks and people can be given by name. What a client knows by itself is \
             filled in, and can be set by hand."
        ))
        .subcommand_required(true)
        .disable_help_subcommand(true)
        .subcommands(operations.iter().map(|operation| {
            let options = operation
                .fields
                .iter()
                .map(|field| option(operation, field));
            let command = Command::new(&operation.id)
                .about(&operation.summary)
                .after_help(
                    "Give a value as - to read it from standard input. Secrets are only read from \
                     there. Write several of them each on a line of its own, in the order of the \
                     command.",
                )
                .args(options);
            let path =
                |name: &'static str| Arg::new(name).long(name).required(true).value_name("PATH");
            match operation.id.as_str() {
                "uploadFile" => command.arg(path("path").help("File to send")),
                "downloadFile" => command.arg(path("to").help("New file to write")),
                _ => command,
            }
        }))
}

/// Whoever does this has to confirm the name of what they lose or give away.
fn cannot_be_undone(operation: &str) -> bool {
    let about = action::about(operation);
    about.is_some_and(|(_, action)| action.effect == Effect::CannotBeUndone)
}

pub(crate) async fn run(
    app: &App<'_>,
    typed: &ArgMatches,
    call: &mut Call,
) -> Result<Outcome, Problem> {
    let (name, typed) = typed.subcommand().unwrap_or((NAME, typed));
    let operation = app.operation(name)?;
    call.given = values(app.words().name, operation, typed, input)?;
    call.sent.clone_from(&call.given);
    // Whoever asks how the instance is hears it now, also while it is being updated.
    if ["getHealth", "getReadiness"].contains(&operation.id.as_str()) {
        app.hurry();
    }
    let caller = app.caller().await?;
    if matches!(name, "uploadFile" | "downloadFile") {
        let caller = caller.as_ref().ok_or_else(|| app.not_signed_in())?;
        meaning::fill(&Person::new(app, Some(caller)), operation, &mut call.sent).await?;
        let sent = &call.sent;
        let session = &caller.session;
        let transfer = if name == "uploadFile" {
            let path = typed.get_one::<String>("path").map_or("", String::as_str);
            // The context travels in a header because the entire body is the file.
            let context = serde_json::json!({
                "actor":sent["actor"],"membership_id":sent["membership_id"],"workspace_id":sent["workspace_id"]
            });
            crate::file::upload(app, session, &context, path)
                .await
                .map(|(_, upload)| serde_json::json!({"upload":upload}))
        } else {
            let path = typed.get_one::<String>("to").map_or("", String::as_str);
            let record = serde_json::json!({"id":sent["id"]});
            crate::file::download(
                app,
                session,
                &sent["workspace"],
                &record,
                std::path::Path::new(path),
            )
            .await
        };
        return Ok(transfer.map_or_else(std::convert::identity, Outcome::Done));
    }
    if cannot_be_undone(&operation.id)
        && let Some(lost) = lost(app, operation, caller.as_ref(), &mut call.sent).await?
    {
        let typed = typed.get_one::<String>("confirm");
        if !typed.is_some_and(|typed| ask::same(typed, &lost)) {
            let here = match &caller {
                Some(caller) => app.here().by(caller),
                None => app.here(),
            };
            return Err(not_confirmed(&here, &operation.id, &lost));
        }
        app.confirmed(&lost);
    }
    let outcome = app.call(operation, caller.as_ref(), &mut call.sent).await?;
    Ok(match outcome {
        Outcome::Refused {
            reason,
            status,
            message,
            next,
            more,
        } => Outcome::Refused {
            reason,
            status,
            message,
            next: format!(
                "{next} {} {NAME} {name} --help shows what it takes.",
                app.words().name
            ),
            more,
        },
        other => other,
    })
}

/// The name of the block, the member or else the workspace that an operation takes away from
/// someone, once `values` are filled in. None if the person has no such thing to lose, because they
/// left the workspace or someone else is its Owner. Then the instance refuses it, or says that they
/// did it before.
async fn lost(
    app: &App<'_>,
    operation: &Operation,
    caller: Option<&Caller>,
    values: &mut Values,
) -> Result<Option<String>, Problem> {
    let person = Person::new(app, caller);
    meaning::fill(&person, operation, values).await?;
    let mut lookup = Lookup::new(&person);
    let id = |field: &str| values.get(field).map_or_default(plain);
    let workspace = id("workspace_id");
    let found = lookup.own(&workspace).await?;
    if let Some(found) = &found {
        app.settle(Choice::workspace(found, &Because::Option));
    }
    if operation.id == "shareBlock" {
        return match lookup.block(&workspace, &id("block_id")).await {
            Ok(block) => Ok(Some(plain(&block["name"]))),
            Err(problem) if problem.error == "unknown_name" => Ok(None),
            Err(problem) => Err(problem),
        };
    }
    if operation.id == "removeMember" {
        let member = lookup.member(&workspace, &id("membership_id")).await?;
        return Ok(Some(plain(&member["username"])));
    }
    let Some(found) = found else {
        return Ok(None);
    };
    // A member can leave, and only the Owner can do the rest.
    let owns = found["role"]
        .as_str()
        .is_none_or(|role| !ROLES.contains(&role));
    let loses = owns || operation.id == "leaveWorkspace";
    Ok(loses.then(|| plain(&found["name"])))
}

/// `lost` is the name of the workspace or person that it takes away.
fn not_confirmed(here: &Here, operation: &str, lost: &str) -> Problem {
    let command = here.exactly(&terminal::command_for(operation).unwrap_or_default());
    Problem::new(
        "not_confirmed",
        "Nothing was changed, because this cannot be taken back and nobody confirmed it by name.",
        format!(
            "To go ahead, confirm it with --confirm {}. {command} does the same and says what \
             happens.",
            quoted(lost)
        ),
    )
}

fn option(operation: &Operation, field: &Field) -> Arg {
    let filled = meaning::fills(operation, field);
    let mut arg = Arg::new(&field.name)
        .long(field.name.replace('_', "-"))
        .required(field.required && !filled);
    if let Some(short) = meaning::named(operation, field).filter(|short| !operation.has(short)) {
        arg = arg.visible_alias(short);
    }
    // In place of the global option, which only takes a name.
    if field.name == "workspace" {
        arg = arg.short('w');
    }
    let (arg, sketch) = match &field.kind {
        Kind::Text => (arg.value_name("TEXT"), ""),
        Kind::Choice(choices) => (
            arg.value_name("CHOICE")
                .value_parser(PossibleValuesParser::new(choices)),
            "",
        ),
        Kind::Number => (arg.value_name("NUMBER"), ""),
        Kind::Flag => (arg.value_name("CHOICE").value_parser(["true", "false"]), ""),
        Kind::Json(sketch) => (arg.value_name("JSON"), sketch.as_str()),
    };
    let help = [
        field.about.as_str(),
        meaning::about(operation, field),
        sketch,
        // Only the parts of a workspace are. Somebody has to say which one.
        if filled && field.name != "workspace" {
            "[filled in]"
        } else {
            ""
        },
    ];
    let help: Vec<_> = help.into_iter().filter(|part| !part.is_empty()).collect();
    arg.help(help.join(" "))
}

/// What was typed, each value under the name of its field.
///
/// # Errors
/// Fails if a value is not what the field takes, or cannot be read.
pub fn values(
    program: &str,
    operation: &Operation,
    typed: &ArgMatches,
    input: impl FnOnce(usize) -> Result<Vec<String>, String>,
) -> Result<Values, Problem> {
    let usage = |message: String| {
        let next = format!(
            "{program} {NAME} {} --help shows what it takes.",
            operation.id
        );
        Problem::new("usage", message, next)
    };
    let mut values = Values::new();
    let raw = |field: &Field| typed.get_one::<String>(&field.name);
    let from_input = operation
        .fields
        .iter()
        .filter(|field| raw(field).is_some_and(|raw| raw == ask::INPUT));
    let mut from_input: Vec<_> = from_input
        .map(|field| (typed.index_of(&field.name), &field.name))
        .collect();
    from_input.sort();
    let lines = input(from_input.len()).map_err(usage)?;
    let names = from_input.into_iter().map(|(_, name)| name);
    let mut read: HashMap<_, _> = names.zip(lines).collect();
    for field in &operation.fields {
        let Some(raw) = raw(field) else {
            continue;
        };
        let raw = match read.remove(&field.name) {
            Some(line) => line,
            None if meaning::left_out(&field.name) => return Err(visible(field)),
            None => raw.clone(),
        };
        // A workspace is a name, unless someone gives all or a part of its context.
        let value = if field.name == "workspace" && !raw.trim_start().starts_with('{') {
            Value::String(raw)
        } else {
            value(field, raw).map_err(usage)?
        };
        values.insert(field.name.clone(), value);
    }
    if operation.has("workspace_id")
        && !operation.has("workspace")
        && let Some(name) = typed.get_one::<String>("workspace")
    {
        values.insert("workspace".to_owned(), name.clone().into());
    }
    Ok(values)
}

fn value(field: &Field, raw: String) -> Result<Value, String> {
    let expected = match field.kind {
        Kind::Text | Kind::Choice(_) => return Ok(Value::String(raw)),
        Kind::Flag => return Ok(Value::Bool(raw == "true")),
        Kind::Number => "a number",
        Kind::Json(_) => "JSON",
    };
    // The value itself is left out, because it could hold a secret.
    serde_json::from_str(&raw)
        .ok()
        .filter(|value: &Value| field.kind != Kind::Number || value.is_number())
        .ok_or_else(|| {
            let option = field.name.replace('_', "-");
            format!("--{option} has to be {expected}.")
        })
}

/// So many values from standard input. One alone is all of it, and several are a line each.
fn input(count: usize) -> Result<Vec<String>, String> {
    if count == 0 {
        return Ok(Vec::new());
    }
    if std::io::stdin().is_terminal() {
        return Err(
            "Nothing is connected to standard input, and an operation never asks.".to_owned(),
        );
    }
    let text = ask::input()?;
    if count == 1 {
        return Ok(vec![text]);
    }
    let lines: Vec<_> = text.lines().map(ToOwned::to_owned).collect();
    if lines.len() != count {
        return Err(format!(
            "The command reads {count} values from standard input, each on a line of its own."
        ));
    }
    Ok(lines)
}

/// Everyone on the machine can read a command while it runs, and the shell keeps it.
fn visible(field: &Field) -> Problem {
    let option = field.name.replace('_', "-");
    Problem::new(
        "usage",
        format!(
            "The value of --{option} does not belong in the command, where others can read it."
        ),
        format!("Write it to standard input and give --{option} - in its place."),
    )
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::operations::{Request, operations};

    fn run(document: &Value, line: &[&str]) -> Result<Request, Problem> {
        let operations = operations(document);
        let mut command = command("snowblocks", &operations);
        let typed = command.try_get_matches_from_mut(line).map_err(|error| {
            crate::commands::mistyped("snowblocks", None, &command, &[], &error)
        })?;
        let (name, typed) = typed.subcommand().unwrap();
        let operation = operations.iter().find(|o| o.id == name).unwrap();
        Ok(operation.request(&values("snowblocks", operation, typed, input)?))
    }

    /// Also when two of its options would have the same name, or it takes something new.
    #[test]
    fn every_operation_of_the_api_is_a_command() {
        let document = crate::document().unwrap();
        let operations = operations(&document);
        crate::command(crate::Program::words(&crate::Released), &operations).debug_assert();
        let methods = document["paths"].as_object().unwrap().values();
        let described: usize = methods.map(|m| m.as_object().unwrap().len()).sum();
        assert_eq!(operations.len(), described);
    }

    #[test]
    fn an_operation_that_nobody_wrote_a_command_for_works() {
        let document = json!({
            "paths": {
                "/api/shelves/{shelf_id}/label": { "post": {
                    "operationId": "labelShelf",
                    "summary": "Puts a label on a shelf.",
                    "parameters": [
                        { "name": "shelf_id", "in": "path", "required": true,
                          "schema": { "type": "string" } },
                        { "name": "limit", "in": "query", "schema": { "type": "integer" } }
                    ],
                    "requestBody": { "content": { "application/json": {
                        "schema": { "$ref": "#/components/schemas/Label" } } } }
                } },
                "/api/notes": { "post": {
                    "operationId": "saveNotes",
                    "summary": "Saves notes.",
                    "requestBody": { "content": { "application/json": {
                        "schema": { "type": "array", "items": { "type": "string" } } } } }
                } }
            },
            "components": { "schemas": {
                "Label": {
                    "type": "object",
                    "required": ["size", "loud"],
                    "properties": {
                        "size": { "type": "integer" },
                        "loud": { "type": "boolean" },
                        "colour": { "oneOf": [
                            { "$ref": "#/components/schemas/Colour" }, { "type": "null" } ] },
                        "note": { "type": ["string", "null"] },
                        "owner": { "type": "object", "properties": { "id": { "type": "string" } } }
                    }
                },
                "Colour": { "type": "string", "enum": ["red", "blue"] }
            } }
        });
        let help = command("snowblocks", &operations(&document))
            .render_help()
            .to_string();
        assert!(help.contains("Puts a label on a shelf."), "{help}");

        let label = ["api", "labelShelf", "--shelf-id", "7", "--size", "3"];
        let all = [
            "--loud", "true", "--colour", "red", "--note", "3", "--limit", "9",
        ];
        let owner = ["--owner", r#"{"id":"alex"}"#];
        let typed = run(&document, &[&label[..], &all, &owner].concat()).unwrap();
        let body = json!({
            "size": 3, "loud": true, "colour": "red", "note": "3", "owner": { "id": "alex" }
        });
        assert_eq!(typed.path, [("shelf_id".to_owned(), "7".to_owned())]);
        assert_eq!(typed.query, [("limit".to_owned(), "9".to_owned())]);
        assert_eq!(typed.body, Some(body));

        let notes = run(&document, &["api", "saveNotes", "--body", r#"["one"]"#]).unwrap();
        assert_eq!(notes.body, Some(json!(["one"])));

        for wrong in [
            &label[..],
            &[&label[..], &["--loud", "perhaps"]].concat(),
            &[&label[..], &["--loud", "true", "--colour", "green"]].concat(),
            &[&label[..], &["--loud", "true", "--owner", "alex"]].concat(),
        ] {
            assert_eq!(run(&document, wrong).unwrap_err().error, "usage");
        }
    }
    /// By the meaning of its fields. Only what nobody but the person knows is asked for.
    #[test]
    fn a_new_operation_asks_for_no_value_that_a_client_knows() {
        let text = json!({ "type": "string" });
        let document = json!({ "paths": { "/api/workspaces/{workspace_id}/label": { "post": {
            "operationId": "labelBlock",
            "parameters": [{ "name": "workspace_id", "in": "path", "required": true,
                "schema": text }],
            "requestBody": { "content": { "application/json": { "schema": {
                "type": "object",
                "required": ["workspace", "operation_id", "seen", "block_id", "version", "label"],
                "properties": {
                    "workspace": { "type": "object" }, "operation_id": text,
                    "seen": { "type": "array", "items": {} }, "block_id": text,
                    "version": { "type": "integer" }, "label": text
                } } } } }
        } } } });
        let named = ["api", "labelBlock", "--workspace", "North", "--block"];
        run(
            &document,
            &[&named[..], &["CRM", "--label", "new"]].concat(),
        )
        .unwrap();
        let problem = run(&document, &[&named[..], &["CRM"]].concat()).unwrap_err();
        assert!(problem.message.contains("--label"), "{}", problem.message);
        assert!(
            !problem.message.contains("--version"),
            "{}",
            problem.message
        );
    }
}
