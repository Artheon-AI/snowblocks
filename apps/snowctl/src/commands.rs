//! Turns every operation into a command, and what someone typed into a request.
use std::io::{IsTerminal, Read};

use clap::builder::PossibleValuesParser;
use clap::error::{ContextKind, ContextValue, ErrorKind};
use clap::{Arg, ArgMatches, Command};
use serde_json::Value;

use crate::operations::{Field, Kind, Operation, Values};
use crate::outcome::Problem;
use crate::{doctor, follow, meaning, seed};

/// Commands that do more than one operation are written by hand and join these here.
pub(crate) fn command(operations: &[Operation]) -> Command {
    Command::new("snowctl")
        .about("Does anything in a running Snowblocks that a person can do.")
        .after_help(
            "Sign in once with signIn, then add --as NAME to run a command as that person, and \
             --workspace NAME to say where.\n\
             After just fresh the people that snowctl people lists need not sign in.\n\
             Blocks and people can be named too. What a client knows by itself is filled in, \
             and can be set by hand.\n\
             Every call is kept in .data/snowctl/record.jsonl, without secrets.\n\
             Standard output holds JSON only. The exit code is 0 if the app did it, 1 if it \
             refused, and 2 if nothing was run or nobody knows.",
        )
        .subcommand_required(true)
        .disable_help_subcommand(true)
        .arg(
            Arg::new("as")
                .long("as")
                .value_name("NAME")
                .global(true)
                .help("Run it as this person, who is seeded or signed in here before"),
        )
        .arg(
            Arg::new("url")
                .long("url")
                .value_name("ADDRESS")
                .global(true)
                .help("The instance, instead of the one in the settings of this checkout"),
        )
        .subcommands([
            doctor::command(),
            seed::people::command(),
            seed::command(),
            follow::command(),
        ])
        .subcommands(operations.iter().map(|operation| {
            let options = operation
                .fields
                .iter()
                .map(|field| option(operation, field));
            Command::new(&operation.id)
                .about(&operation.summary)
                .after_help("Give a value as - to read it from standard input, such as a password.")
                .args(options)
                .args(
                    (operation.has("workspace_id") && !operation.has("workspace"))
                        .then(workspace_option),
                )
        }))
}

/// The same everywhere, also where the API takes the parts of a context one by one.
pub(crate) fn workspace_option() -> Arg {
    Arg::new("workspace")
        .long("workspace")
        .value_name("NAME")
        .help("The workspace, by its name or ID")
}

fn option(operation: &Operation, field: &Field) -> Arg {
    let filled = meaning::fills(operation, field);
    let mut arg = Arg::new(&field.name)
        .long(field.name.replace('_', "-"))
        .required(field.required && !filled);
    if let Some(short) = meaning::named(operation, field).filter(|short| !operation.has(short)) {
        arg = arg.visible_alias(short);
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
pub(crate) fn values(operation: &Operation, typed: &ArgMatches) -> Result<Values, Problem> {
    let mut values = Values::new();
    let mut input_is_read = false;
    for field in &operation.fields {
        let Some(raw) = typed.get_one::<String>(&field.name) else {
            continue;
        };
        let raw = if raw == "-" {
            if std::mem::replace(&mut input_is_read, true) {
                return Err(usage(
                    operation,
                    "Only one value can come from standard input.",
                ));
            }
            from_input(operation)?
        } else {
            raw.clone()
        };
        // A workspace is a name, unless someone gives all or a part of its context.
        let value = if field.name == "workspace" && !raw.trim_start().starts_with('{') {
            Value::String(raw)
        } else {
            value(operation, field, raw)?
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

fn value(operation: &Operation, field: &Field, raw: String) -> Result<Value, Problem> {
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
            usage(operation, format!("--{option} has to be {expected}."))
        })
}

fn from_input(operation: &Operation) -> Result<String, Problem> {
    let mut input = std::io::stdin();
    if input.is_terminal() {
        let message = "Nothing is connected to standard input, and snowctl never asks.";
        return Err(usage(operation, message));
    }
    let mut text = String::new();
    input
        .read_to_string(&mut text)
        .map_err(|_| usage(operation, "Standard input is not text."))?;
    Ok(text.trim_end_matches(['\r', '\n']).to_owned())
}

fn usage(operation: &Operation, message: impl Into<String>) -> Problem {
    let next = format!("snowctl {} --help shows what it takes.", operation.id);
    Problem::new("usage", message, next)
}

/// Someone asked for help, or typed something that is no command.
pub(crate) fn mistyped(error: &clap::Error) -> Problem {
    let stray = match error.get(ContextKind::InvalidArg) {
        Some(ContextValue::String(arg)) => !arg.starts_with('-'),
        _ => false,
    };
    let message = if error.kind() == ErrorKind::UnknownArgument && stray {
        // It could be a password with a space in it, so it is not repeated.
        "There is a value without an option before it.".to_owned()
    } else {
        let text = error.to_string();
        let text = text.split("\n\nUsage:").next().unwrap_or_default();
        text.trim_start_matches("error: ").trim().to_owned()
    };
    Problem::new(
        "usage",
        message,
        "snowctl --help lists the commands, and snowctl COMMAND --help shows what one takes.",
    )
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::instance::Request;
    use crate::operations::operations;

    fn run(document: &Value, line: &[&str]) -> Result<Request, Problem> {
        let operations = operations(document);
        let typed = command(&operations)
            .try_get_matches_from(line)
            .map_err(|error| mistyped(&error))?;
        let (name, typed) = typed.subcommand().unwrap();
        let operation = operations.iter().find(|o| o.id == name).unwrap();
        Ok(operation.request(&values(operation, typed)?))
    }

    /// Also when two of its options would have the same name, or it takes something new.
    #[test]
    fn every_operation_of_the_server_is_a_command() {
        let document = serde_json::to_value(snowblocks_server::openapi_document()).unwrap();
        let operations = operations(&document);
        command(&operations).debug_assert();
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
        let help = command(&operations(&document)).render_help().to_string();
        assert!(help.contains("Puts a label on a shelf."), "{help}");

        let label = ["snowctl", "labelShelf", "--shelf-id", "7", "--size", "3"];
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

        let notes = run(&document, &["snowctl", "saveNotes", "--body", r#"["one"]"#]).unwrap();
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
        let named = ["snowctl", "labelBlock", "--workspace", "North", "--block"];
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
