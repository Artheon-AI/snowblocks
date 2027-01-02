//! Reading and naming choices in commands and tools.
use super::{Problem, Value, all, choices, json, one, text};

/// The options that somebody can choose, and not those that the team removed.
pub(crate) fn offered(field: &Value) -> impl Iterator<Item = &Value> {
    let options = all(&field["options"]).iter();
    options.filter(|one| one["removed"] != true)
}

/// The ID of the option that somebody named.
pub(super) fn chosen(field: &Value, given: &Value, only_asks: bool) -> Result<Value, Problem> {
    let wanted = given.as_str().unwrap_or_default().trim();
    if !only_asks && given.get("new").is_some() {
        return Ok(given.clone());
    }
    if !only_asks
        && let Some(name) = wanted.strip_prefix("new:")
        && !offered(field).any(|o| o["name"] == wanted)
    {
        return Ok(json!({"new":name.trim()}));
    }
    let options: Vec<_> = offered(field).cloned().collect();
    let mut found = choice("choice", wanted, &options)?;
    if !only_asks && found["removing"] == true {
        return Err(Problem::new(
            "option_removing",
            format!("The option {} is being removed.", text(&found["name"])),
            "Choose another option.",
        ));
    }
    Ok(found["id"].take())
}

pub(crate) fn choice(what: &str, wanted: &str, options: &[Value]) -> Result<Value, Problem> {
    use crate::words::option_name;
    let key = option_name(wanted);
    let fits = options
        .iter()
        .filter(|o| option_name(text(&o["name"])) == key || o["id"] == wanted)
        .collect::<Vec<_>>();
    match fits.as_slice() {
        [only] => Ok((*only).clone()),
        [] => one(what, wanted, options, "id", "name"),
        _ => Err(Problem::new(
            "ambiguous_name",
            "Several options have this name.",
            "Give the ID of one of them.",
        )
        .with("choices", choices(&fits, "id", "name"))),
    }
}

/// What an option is called. Any other value is what it says.
pub(super) fn option<'a>(field: &'a Value, value: &'a Value) -> &'a Value {
    let mut options = all(&field["options"]).iter();
    let option = options.find(|one| one["id"] == *value);
    option.map_or(value, |one| &one["name"])
}
