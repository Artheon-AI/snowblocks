//! What a field means, by its name and those beside it. Every operation that uses the same
//! fields gets the same help, so this is the only place that knows them.
use serde_json::{Map, Value, json};

use crate::app::App;
use crate::choice::Because;
use crate::lookup::{Lookup, is_id};
use crate::member::ROLES;
use crate::operations::{Field, Operation, Values, plain};
use crate::outcome::Problem;
use crate::program::Caller;

/// Never written down. The names are those of requests and of answers. An image is no secret, but it
/// is somebody's face and far too long to read.
const SECRETS: [&str; 9] = [
    "password", "current", "secret", "form", "code", "verifier", "token", "link", "image",
];
/// Names one change, so that sending it again never does it twice.
pub(crate) const ONCE: [&str; 3] = ["operation_id", "creation_id", "form"];

pub fn is_secret(name: &str) -> bool {
    SECRETS.contains(&name)
}

/// Whether a command that is printed to be run again lacks it, so that it cannot run without it.
/// What only names this change is in it, because nobody else knows it.
pub(crate) fn left_out(name: &str) -> bool {
    is_secret(name) && !ONCE.contains(&name)
}

/// Whether `fill` finds this value if nobody gives it.
pub(crate) fn fills(operation: &Operation, field: &Field) -> bool {
    let has = |name| operation.has(name);
    match field.name.as_str() {
        "instance_id" | "actor" | "workspace" | "workspace_id" | "seen" => true,
        // Beside a whole context these belong to someone else, whom only the person can name.
        "account_id" => has("instance_id") && !has("actor"),
        "membership_id" => !has("workspace"),
        "after" => has("seen"),
        "version" => has("seen") && (has("block_id") || has("layout") || has("name")),
        "from" => (has("workspace") && has("membership_id")) || has("email") || own_name(operation),
        name => ONCE.contains(&name),
    }
}

/// Whether it changes what the person is called, and not the name of something they share.
fn own_name(operation: &Operation) -> bool {
    operation.has("name") && operation.has("from") && !operation.has("workspace")
}

/// The shorter option of an ID that can be given as a name.
pub(crate) fn named(operation: &Operation, field: &Field) -> Option<&'static str> {
    match field.name.as_str() {
        "block_id" => Some("block"),
        "membership_id" if operation.has("workspace") => Some("member"),
        "account_id" if operation.has("actor") => Some("person"),
        _ => None,
    }
}

/// What help says about a field beside its description in the API.
pub(crate) fn about(operation: &Operation, field: &Field) -> &'static str {
    match field.name.as_str() {
        "workspace" => "The workspace, by its name or ID. Or parts of its context as JSON:",
        "layout" => "Blocks can be given by name.",
        _ if named(operation, field).is_some() => "A name or an ID.",
        _ => "",
    }
}

/// Turn names into IDs and add what a client normally knows. What was given stays as it is, and
/// what is complete asks the instance nothing, so that a request can be repeated exactly.
pub(crate) async fn fill(
    app: &App<'_>,
    operation: &Operation,
    caller: Option<&Caller>,
    values: &mut Values,
) -> Result<(), Problem> {
    let mut lookup = Lookup::new(app, caller);
    let lacks = |values: &Values, name| operation.has(name) && !values.contains_key(name);

    if lacks(values, "instance_id") {
        values.insert("instance_id".to_owned(), lookup.instance().await?);
    }
    if operation.has("actor") {
        let optional = |field: &Field| field.name == "actor" && !field.required;
        // Such as an invitation, which someone without an account can read too.
        let nobody = caller.is_none() && operation.fields.iter().any(optional);
        if values.contains_key("actor") || !nobody {
            let actor = lookup.actor(values.remove("actor")).await?;
            values.insert("actor".to_owned(), actor);
        }
        if let Some(name) = name_in(values, "account_id") {
            let account = lookup.account(&name).await?;
            values.insert("account_id".to_owned(), account["account_id"].clone());
        }
    } else if operation.has("instance_id") && lacks(values, "account_id") {
        let mut actor = lookup.actor(None).await?;
        values.insert("account_id".to_owned(), actor["account_id"].take());
    }
    if operation.has("workspace_id") {
        let workspace = context(operation, &mut lookup, values).await?;
        inside(operation, &mut lookup, &workspace, values).await?;
    }
    let of_mine = match () {
        () if operation.has("email") => Some("email"),
        () if own_name(operation) => Some("name"),
        () => None,
    };
    if let Some(field) = of_mine.filter(|_| lacks(values, "from")) {
        let mut account = lookup.own_account().await?;
        values.insert("from".to_owned(), account[field].take());
    }
    for name in ONCE {
        if lacks(values, name) {
            values.insert(name.to_owned(), once()?.into());
        }
    }
    Ok(())
}

/// The name of the block, the member or else the workspace that an operation takes away from
/// someone, once `values` are filled in. None if the person has no such thing to lose, because they left the workspace or
/// someone else is its Owner. Then the instance refuses it, or says that they did it before.
pub(crate) async fn lost(
    app: &App<'_>,
    operation: &Operation,
    caller: Option<&Caller>,
    values: &mut Values,
) -> Result<Option<String>, Problem> {
    fill(app, operation, caller, values).await?;
    let mut lookup = Lookup::new(app, caller);
    let id = |field: &str| values.get(field).map_or_default(plain);
    let workspace = id("workspace_id");
    let found = lookup.own(&workspace).await?;
    if let Some(found) = &found {
        app.settle(found, &Because::Option);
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

/// Say who acts in which workspace. Answers with its ID.
async fn context(
    operation: &Operation,
    lookup: &mut Lookup<'_>,
    values: &mut Values,
) -> Result<String, Problem> {
    let (name, mut context) = match values.remove("workspace") {
        Some(Value::Object(parts)) => (None, parts),
        Some(name) => (name.as_str().map(str::to_owned), Map::new()),
        None => (None, Map::new()),
    };
    let whole = operation.has("workspace");
    if !whole {
        // The operation takes nothing else, so the API has the parts as fields of their own.
        for part in ["actor", "membership_id"] {
            context.extend(values.remove(part).map(|value| (part.to_owned(), value)));
        }
    }
    if let Some(id) = values.get("workspace_id") {
        context.entry("workspace_id").or_insert(id.clone());
    }
    let actor = lookup.actor(context.remove("actor")).await?;
    context.insert("actor".to_owned(), actor);
    let id = context.get("workspace_id").and_then(Value::as_str);
    let wanted = name.or(id.map(str::to_owned));
    if !(context.contains_key("workspace_id") && context.contains_key("membership_id")) {
        let found = lookup.workspace(wanted.as_deref()).await?;
        for part in ["workspace_id", "membership_id"] {
            context.entry(part).or_insert(found[part].clone());
        }
    }
    let id = context["workspace_id"].clone();
    if whole {
        values.insert("workspace".to_owned(), context.into());
    } else {
        values.extend(context);
    }
    let found = plain(&id);
    values.entry("workspace_id").or_insert(id);
    Ok(found)
}

/// What is known about the people and the blocks in a workspace.
async fn inside(
    operation: &Operation,
    lookup: &mut Lookup<'_>,
    workspace: &str,
    values: &mut Values,
) -> Result<(), Problem> {
    let lacks = |values: &Values, name| operation.has(name) && !values.contains_key(name);
    if operation.has("workspace") && operation.has("membership_id") {
        let name = name_in(values, "membership_id");
        let who = values.get("membership_id").and_then(Value::as_str);
        if let Some(who) = who.filter(|_| name.is_some() || lacks(values, "from")) {
            let member = lookup.member(workspace, who).await?;
            values.insert("membership_id".to_owned(), member["membership_id"].clone());
            if lacks(values, "from") {
                values.insert("from".to_owned(), member["role"].clone());
            }
        }
    }
    if let Some(name) = name_in(values, "block_id") {
        let block = lookup.block(workspace, &name).await?;
        values.insert("block_id".to_owned(), block["block_id"].clone());
    }
    if operation.has("layout")
        && let Some(layout) = values.get_mut("layout")
    {
        for name in names_of_blocks(layout) {
            let block = lookup.block(workspace, name.as_str().unwrap_or_default());
            *name = block.await?["block_id"].clone();
        }
    }
    if lacks(values, "seen")
        && !["operation_id", "after"]
            .iter()
            .any(|one| operation.has(one))
    {
        // Reading everything relies on nothing that was read before.
        values.insert("seen".to_owned(), json!([]));
    }
    if lacks(values, "seen") {
        let blocks = lookup.blocks(workspace).await?;
        let point = json!([{ "position": blocks["position"], "mark": blocks["mark"] }]);
        values.insert("seen".to_owned(), point);
    }
    if lacks(values, "after") {
        let blocks = lookup.blocks(workspace).await?;
        values.insert("after".to_owned(), blocks["position"].clone());
    }
    if lacks(values, "version") {
        let version = if let Some(id) = values.get("block_id").and_then(Value::as_str) {
            lookup.block(workspace, id).await?["version"].take()
        } else {
            let mut blocks = lookup.blocks(workspace).await?;
            let owner = if operation.has("layout") {
                "layout"
            } else {
                "workspace"
            };
            blocks[owner]["version"].take()
        };
        values.insert("version".to_owned(), version);
    }
    Ok(())
}

/// Every place in a layout that holds a block and has a name instead of an ID.
fn names_of_blocks(layout: &mut Value) -> Vec<&mut Value> {
    let Some(layout) = layout.as_object_mut() else {
        return Vec::new();
    };
    let (mut entries, mut off) = (None, None);
    for (part, value) in layout {
        match part.as_str() {
            "entries" => entries = value.as_array_mut(),
            "off" => off = value.as_array_mut(),
            _ => {}
        }
    }
    let on = entries
        .into_iter()
        .flatten()
        .filter_map(Value::as_object_mut)
        .flat_map(|entry| {
            let (mut alone, mut together) = (None, None);
            for (kind, value) in entry {
                match kind.as_str() {
                    "block" => alone = Some(value),
                    "folder" => together = value.get_mut("blocks").and_then(Value::as_array_mut),
                    _ => {}
                }
            }
            alone.into_iter().chain(together.into_iter().flatten())
        });
    on.chain(off.into_iter().flatten())
        .filter(|value| value.as_str().is_some_and(|value| !is_id(value)))
        .collect()
}

/// The value of an ID field, if it is a name.
fn name_in(values: &Values, field: &str) -> Option<String> {
    let value = values.get(field)?.as_str()?;
    (!is_id(value)).then(|| value.to_owned())
}

/// The ID of something that a client makes, such as a folder.
///
/// # Errors
/// Fails if the system gives no random numbers.
pub fn new_id() -> Result<String, Problem> {
    let hex = once()?;
    let (low, rest) = hex.split_at(12);
    Ok(format!(
        "{}-{}-4{}-a{}-{}",
        &low[..8],
        &low[8..],
        &rest[1..4],
        &rest[5..8],
        &rest[8..]
    ))
}

/// As a client draws it for one change or one form.
///
/// # Errors
/// Fails if the system gives no random numbers.
pub fn once() -> Result<String, Problem> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes)
        .map_err(|error| Problem::new("no_random_numbers", error.to_string(), "Try again."))?;
    Ok(format!("{:032x}", u128::from_be_bytes(bytes)))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The name of every text in the API, in requests and answers.
    fn texts(value: &Value, found: &mut Vec<String>) {
        if let Some(fields) = value["properties"].as_object() {
            let text = |schema: &Value| {
                let kind = &schema["type"];
                kind == "string"
                    || kind
                        .as_array()
                        .is_some_and(|all| all.contains(&"string".into()))
            };
            found.extend(
                fields
                    .iter()
                    .filter(|(_, schema)| text(schema))
                    .map(|(name, _)| name.clone()),
            );
        }
        match value {
            Value::Object(inner) => inner.values().for_each(|value| texts(value, found)),
            Value::Array(inner) => inner.iter().for_each(|value| texts(value, found)),
            _ => {}
        }
    }

    #[test]
    fn a_field_that_sounds_secret_is_never_written_down() {
        let mut found = Vec::new();
        let document = crate::document().unwrap();
        texts(&document, &mut found);
        assert!(found.iter().any(|name| name == "password"), "{found:?}");
        for name in found {
            let sounds = name.split('_').any(|word| {
                [
                    "password",
                    "passphrase",
                    "secret",
                    "token",
                    "code",
                    "key",
                    "pin",
                    "cookie",
                    "credential",
                    "credentials",
                ]
                .contains(&word)
            });
            assert!(
                !sounds || is_secret(&name),
                "{name} sounds like a secret. Add it to SECRETS, or allow it here if it is none."
            );
        }
    }
}
