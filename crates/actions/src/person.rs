//! How a command says who somebody is. Two people can have the same name, and the username is
//! what someone types, so it always stands beside a name that says something else.
use serde_json::{Value, json};

use crate::text;

/// What someone is called, unless that is just their username.
pub fn name(person: &Value) -> Option<&str> {
    let name = text(&person["name"]);
    let same = name.is_empty() || name.eq_ignore_ascii_case(text(&person["username"]));
    (!same).then_some(name)
}

/// In a sentence.
pub fn called(person: &Value) -> String {
    if let Some(name) = person.as_str() {
        return name.to_owned();
    }
    let username = text(&person["username"]);
    name(person).map_or_else(
        || username.to_owned(),
        |name| format!("{name} ({username})"),
    )
}

/// What a list says beside their username.
pub fn about(person: &Value, more: &str) -> String {
    let all = [name(person).unwrap_or_default(), more];
    let all: Vec<_> = all.into_iter().filter(|part| !part.is_empty()).collect();
    all.join(", ")
}

/// Both names, for an answer.
pub fn shown(person: &Value) -> Value {
    json!({ "username": person["username"], "name": person["name"] })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_never_stands_without_the_username() {
        let person = |name| json!({ "username": "nora", "name": name });
        assert_eq!(called(&person("Nora Berg")), "Nora Berg (nora)");
        assert_eq!(about(&person("Nora Berg"), "Owner"), "Nora Berg, Owner");
        assert_eq!(about(&person("Nora Berg"), ""), "Nora Berg");
        // Someone who calls themself like another person is still known by their own username.
        assert_eq!(called(&person("mia")), "mia (nora)");
        // Nobody reads the same twice.
        for same in ["nora", "Nora"] {
            assert_eq!(called(&person(same)), "nora");
            assert_eq!(about(&person(same), "Owner"), "Owner");
        }
    }
}
