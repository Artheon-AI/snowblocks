//! Turns every operation into a command, and what someone typed into a request.
use std::io::{IsTerminal, Read};

use clap::builder::PossibleValuesParser;
use clap::error::{ContextKind, ContextValue, ErrorKind};
use clap::{Arg, ArgMatches, Command};
use serde_json::{Map, Value};

use crate::instance::Request;
use crate::operations::{Field, Kind, Operation, Place};
use crate::outcome::Problem;

/// Commands that do more than one operation are written by hand and join these here.
pub(crate) fn command(operations: &[Operation]) -> Command {
    Command::new("snowctl")
        .about("Does anything in a running Snowblocks that a person can do.")
        .after_help(
            "Sign in once with signIn, then add --as NAME to run a command as that person.\n\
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
                .help("Run it as this person, who signed in here before"),
        )
        .arg(
            Arg::new("url")
                .long("url")
                .value_name("ADDRESS")
                .global(true)
                .help("The instance, instead of the one in the settings of this checkout"),
        )
        .subcommands(operations.iter().map(|operation| {
            Command::new(&operation.id)
                .about(&operation.summary)
                .after_help("Give a value as - to read it from standard input, such as a password.")
                .args(operation.fields.iter().map(option))
        }))
}

fn option(field: &Field) -> Arg {
    let arg = Arg::new(&field.name)
        .long(field.name.replace('_', "-"))
        .required(field.required);
    match &field.kind {
        Kind::Text => arg.value_name("TEXT").help(&field.about),
        Kind::Choice(choices) => arg
            .value_name("CHOICE")
            .value_parser(PossibleValuesParser::new(choices))
            .help(&field.about),
        Kind::Number => arg.value_name("NUMBER").help(&field.about),
        Kind::Flag => arg
            .value_name("CHOICE")
            .value_parser(["true", "false"])
            .help(&field.about),
        Kind::Json(sketch) => arg
            .value_name("JSON")
            .help(format!("{} {sketch}", field.about).trim().to_owned()),
    }
}

/// What was typed, each value where the operation expects it.
pub(crate) fn request(operation: &Operation, typed: &ArgMatches) -> Result<Request, Problem> {
    let mut request = Request::default();
    let mut body = Map::new();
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
        for place in &field.places {
            let raw = raw.clone();
            match place {
                Place::Path => request.path.push((field.name.clone(), raw)),
                Place::Query => request.query.push((field.name.clone(), raw)),
                Place::Body => {
                    body.insert(field.name.clone(), value(operation, field, raw)?);
                }
                Place::WholeBody => request.body = Some(value(operation, field, raw)?),
            }
        }
    }
    let has_fields = |field: &Field| field.places.contains(&Place::Body);
    if operation.fields.iter().any(has_fields) {
        request.body = Some(Value::Object(body));
    }
    Ok(request)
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
    use crate::operations::operations;

    fn run(document: &Value, line: &[&str]) -> Result<Request, Problem> {
        let operations = operations(document);
        let typed = command(&operations)
            .try_get_matches_from(line)
            .map_err(|error| mistyped(&error))?;
        let (name, typed) = typed.subcommand().unwrap();
        request(operations.iter().find(|o| o.id == name).unwrap(), typed)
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
}
