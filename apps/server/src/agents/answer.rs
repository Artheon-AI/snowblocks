//! What an agent gets to read. Every word costs its person something, so it is short. It speaks the
//! words of the arguments, so that an agent can give back what it read, and it leads into the app.
//!
//! The command line shows the same answers whole, because a script picks out what it needs.
use serde_json::{Map, Value, json};

/// What an answer calls something, and what the arguments call it.
const WORDS: &[(&str, &str)] = &[
    ("destination", "address"),
    ("glyph", "icon"),
    ("paint", "colour"),
];

/// Pictures that an agent cannot open. It only learns that there is one.
const PICTURES: &[&str] = &["photo", "picture"];

/// The page with all records of a kind, as an address of the app names it.
const PAGES: &[(&str, &str)] = &[
    ("contact", "crm-contacts"),
    ("company", "crm-companies"),
    ("deal", BOARD),
    ("task", "crm-tasks"),
    ("note", "crm-notes"),
];
const BOARD: &str = "crm-deals";
const CHANGES: &str = "crm-changes";

/// So many ready-made apps can be read whole. Of more there are only the names.
const WHOLE: usize = 12;

/// `app` is where this instance opens in the app, such as `https://blocks.example/instances/ID`.
pub(super) fn answer(said: Value, app: Option<&str>) -> Value {
    let Value::Object(mut said) = said else {
        return said;
    };
    // Only a program that follows the changes needs the first, and only a terminal the others.
    for name in ["position", "command", "status", "labels"] {
        said.remove(name);
    }
    if let Some(apps) = said.get_mut("apps").and_then(Value::as_array_mut) {
        if apps.len() > WHOLE {
            let names = by_job(apps);
            said.insert("apps".to_owned(), names);
            let next = "These are only names. Give words, such as a name or a job, to see more.";
            said.insert("next".to_owned(), next.into());
        } else {
            for one in apps.iter_mut().filter_map(Value::as_object_mut) {
                one.remove("logo");
                one.remove("also");
            }
        }
    }
    // Whatever was asked for stays, also if it is nothing. Inside, nothing says nothing.
    let mut said: Map<_, _> = said
        .into_iter()
        .map(|(name, value)| within(name, value))
        .collect();
    if let Some(app) = app {
        lead(&mut said, app);
    }
    said.into()
}

/// The names of these apps under the job that each does.
fn by_job(apps: &[Value]) -> Value {
    let mut jobs = Map::new();
    for app in apps {
        let job = app["job"].as_str().unwrap_or_default();
        let names = jobs.entry(job).or_insert_with(|| json!([]));
        if let Some(names) = names.as_array_mut() {
            names.push(app["name"].clone());
        }
    }
    jobs.into()
}

/// A field as an agent reads it.
fn within(name: String, mut value: Value) -> (String, Value) {
    if PICTURES.contains(&&*name) && value.is_string() {
        return (name, true.into());
    }
    // Before a change there can have been no icon, which `block_edit` takes as this word.
    if name == "was" && value.get("glyph").is_some_and(Value::is_null) {
        value["glyph"] = snowblocks_actions::block::NO_ICON.into();
    }
    let word = WORDS.iter().find(|(theirs, _)| *theirs == name);
    let name = word.map_or(name, |(_, ours)| (*ours).to_owned());
    (name, short(value))
}

/// Leaves out what says nothing, and what an agent has no use for.
fn short(value: Value) -> Value {
    match value {
        Value::Object(fields) => {
            // A workspace is named by its own ID. A membership is the ID of a member.
            let workspace = fields.contains_key("workspace_id");
            // `record_edit` takes the version of a record, which an answer and the history give.
            // Of many records an answer has only their ID beside it.
            let gives_back = ["kind", "entry", "id"]
                .iter()
                .any(|key| fields.contains_key(*key));
            // Of anything else only a program that sends a change back needs the count of changes.
            // A version of Snowblocks, such as 0.2.0, is something else.
            let counts = |value: &Value| {
                let digits = |text: &str| text.bytes().all(|byte| byte.is_ascii_digit());
                value.as_str().map_or(value.is_number(), digits)
            };
            let useless = |name: &str, value: &Value| {
                (name == "version" && counts(value) && !gives_back)
                    || (workspace && name == "membership_id")
            };
            let fields = fields.into_iter();
            let fields = fields.filter(|(name, value)| !useless(name, value) && !is_nothing(value));
            let fields: Map<_, _> = fields.map(|(name, value)| within(name, value)).collect();
            fields.into()
        }
        Value::Array(all) => all.into_iter().map(short).collect(),
        value => value,
    }
}

fn is_nothing(value: &Value) -> bool {
    match value {
        Value::Null | Value::Bool(false) => true,
        Value::Array(all) => all.is_empty(),
        _ => false,
    }
}

/// Add where a person sees it. Something that is gone has no page.
fn lead(said: &mut Map<String, Value>, app: &str) {
    let page = |workspace: &Value| {
        let id = workspace["workspace_id"].as_str()?;
        Some(format!("{app}/workspaces/{id}"))
    };
    let all = said.get_mut("workspaces").and_then(Value::as_array_mut);
    for workspace in all.into_iter().flatten() {
        if let Some(link) = page(workspace) {
            workspace["link"] = link.into();
        }
    }
    let Some(mut link) = said.get("workspace").and_then(page) else {
        return;
    };
    if let Some(page) = the_page(said) {
        link = format!("{link}?page={page}");
    }
    // An invitation has a link of its own, which nobody can see again.
    said.entry("link").or_insert(link.into());
}

/// The page of what an answer is about, as an address of the app names it. The settings have none.
fn the_page(said: &Map<String, Value>) -> Option<String> {
    if let Some(block) = said.get("block").and_then(|it| it["block_id"].as_str()) {
        return Some(format!("block-{block}"));
    }
    if let Some((kind, id)) = the_record(said) {
        // Only these records have addresses of their own. Tasks open in the list,
        // and files have no page outside the records they are about.
        return match kind {
            "contact" | "company" | "deal" | "note" => Some(format!("record-{kind}-{id}")),
            _ => list_page(kind),
        };
    }
    // The board, or the stages and reasons that it has.
    if said.contains_key("stages") || said.contains_key("options") && said.contains_key("deals") {
        return Some(BOARD.to_owned());
    }
    if said.contains_key("entries") {
        // Of one change or one run only its ID is known.
        let about = said.get("record").and_then(|one| one["id"].as_str());
        return Some(about.map_or_else(|| CHANGES.to_owned(), |id| format!("{CHANGES}-{id}")));
    }
    // Several records of one kind stand on its page. The trash has none.
    if said.get("trash") == Some(&true.into()) {
        return None;
    }
    let all = said.get("records")?.as_array()?;
    let own = |one: &Value| one["kind"].as_str().map(str::to_owned);
    let kind = said.get("kind").and_then(Value::as_str).map(str::to_owned);
    let kind = kind.or_else(|| own(all.first()?))?;
    let one_kind = all.iter().filter_map(own).all(|other| other == kind);
    if !one_kind {
        return None;
    }
    list_page(&kind)
}

fn list_page(kind: &str) -> Option<String> {
    PAGES
        .iter()
        .find(|(of, _)| *of == kind)
        .map(|(_, page)| (*page).to_owned())
}

/// The one record that an answer is about. A list is about all that it could have.
fn the_record(said: &Map<String, Value>) -> Option<(&str, &str)> {
    // What was moved on the board.
    if let Some(deal) = said.get("deal") {
        return Some((deal["kind"].as_str()?, deal["id"].as_str()?));
    }
    let record = match said.get("records").and_then(Value::as_array) {
        Some(all) if !said.contains_key("count") => all.first().filter(|_| all.len() == 1)?,
        Some(_) => return None,
        None => said.get("record")?,
    };
    // Those that were added together say their kind once.
    let kind = record["kind"].as_str();
    let kind = kind.or_else(|| said.get("kind")?.as_str())?;
    Some((kind, record["id"].as_str()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    const APP: &str = "https://blocks.example/instances/i1";

    #[test]
    fn a_block_comes_back_in_the_words_of_the_arguments_with_its_page() {
        let said = json!({
            "workspace": { "workspace_id": "w1", "name": "North", "role": "admin" },
            "position": "41",
            "block": {
                "block_id": "b1", "name": "CRM", "app": null, "destination": "https://crm.example/",
                "paint": "teal", "glyph": "contacts", "personal": false, "version": "7",
            },
            "was": { "glyph": null, "destination": "https://old.example/" },
        });
        assert_eq!(
            answer(said, Some(APP)),
            json!({
                "workspace": { "workspace_id": "w1", "name": "North", "role": "admin" },
                "block": {
                    "block_id": "b1", "name": "CRM", "address": "https://crm.example/",
                    "colour": "teal", "icon": "contacts",
                },
                "was": { "icon": "none", "address": "https://old.example/" },
                "link": "https://blocks.example/instances/i1/workspaces/w1?page=block-b1",
            })
        );
    }

    #[test]
    fn a_record_keeps_the_version_that_a_change_gives_back() {
        let said = json!({
            "record": { "kind": "contact", "id": "c1", "version": 4 },
            "entries": [{ "entry": "change", "version": 3, "agent": null }],
            "cursor": null,
        });
        assert_eq!(
            answer(said, None),
            json!({
                "record": { "kind": "contact", "id": "c1", "version": 4 },
                "entries": [{ "entry": "change", "version": 3 }],
                "cursor": null,
            })
        );
    }

    #[test]
    fn an_answer_about_one_record_leads_to_its_page() {
        let link = |mut said: Value| {
            said["workspace"] = json!({ "workspace_id": "w1" });
            answer(said, Some(APP))["link"].take()
        };
        let one = json!({ "id": "c1", "kind": "contact" });
        let page = format!("{APP}/workspaces/w1?page=record-contact-c1");
        assert_eq!(link(json!({ "record": one })), page);
        assert_eq!(link(json!({ "records": [one] })), page);
        let added = json!({ "kind": "contact", "records": [{ "id": "c1" }] });
        assert_eq!(link(added), page);

        assert_eq!(
            link(json!({ "record": { "kind": "note", "id": "n1" } })),
            format!("{APP}/workspaces/w1?page=record-note-n1")
        );
        assert_eq!(
            link(json!({ "kind": "task", "records": [{ "id": "t1" }] })),
            format!("{APP}/workspaces/w1?page=crm-tasks")
        );
        assert_eq!(
            link(json!({ "record": { "kind": "file", "id": "f1" } })),
            format!("{APP}/workspaces/w1")
        );

        let moved = json!({ "deal": { "kind": "deal", "id": "d1" }, "stage": "Won" });
        assert_eq!(
            link(moved),
            format!("{APP}/workspaces/w1?page=record-deal-d1")
        );
    }

    #[test]
    fn any_other_answer_leads_to_the_page_that_shows_it() {
        let link = |mut said: Value| {
            said["workspace"] = json!({ "workspace_id": "w1" });
            answer(said, Some(APP))["link"].take()
        };
        let page = |page: &str| format!("{APP}/workspaces/w1?page={page}");
        let one = json!({ "id": "c1", "kind": "contact" });
        let deal = json!({ "id": "d1", "kind": "deal" });
        for (said, at) in [
            // A list has one only by chance.
            (
                json!({ "kind": "contact", "count": 1, "records": [one] }),
                "crm-contacts",
            ),
            (
                json!({ "kind": "company", "count": 0, "records": [] }),
                "crm-companies",
            ),
            (
                json!({ "kind": "deal", "records": [{ "id": "d1" }, { "id": "d2" }] }),
                "crm-deals",
            ),
            (json!({ "records": [one, one] }), "crm-contacts"),
            (json!({ "stages": [] }), "crm-deals"),
            (
                json!({ "kind": "stage", "deals": 0, "options": [] }),
                "crm-deals",
            ),
            (
                json!({ "record": { "id": null }, "entries": [] }),
                "crm-changes",
            ),
            // Only the ID of a run is known.
            (
                json!({ "record": { "id": "r1" }, "entries": [] }),
                "crm-changes-r1",
            ),
        ] {
            assert_eq!(link(said), page(at));
        }
        let workspace = format!("{APP}/workspaces/w1");
        assert_eq!(link(json!({ "records": [one, deal] })), workspace);
        let trash = json!({ "kind": "deal", "trash": true, "count": 1, "records": [deal] });
        assert_eq!(link(trash), workspace);
        assert_eq!(link(json!({ "crm": { "currency": "EUR" } })), workspace);
    }

    #[test]
    fn a_newer_version_is_named() {
        let said = json!({
            "running": "0.1.0", "updated_by": "service", "daily": true, "updating": false,
            "last": null, "notice": null,
            "newest": { "version": "0.2.0", "notes": ["It is faster."], "page": "https://r.example/" },
        });
        assert_eq!(answer(said, None)["newest"]["version"], "0.2.0");
    }

    #[test]
    fn a_list_says_only_what_tells_its_entries_apart() {
        let said = json!({
            "can_create": false,
            "photo": "p1",
            "workspaces": [
                { "workspace_id": "w1", "membership_id": "m1", "name": "North", "role": "owner", "picture": "p2" },
                { "workspace_id": "w2", "membership_id": "m2", "name": "South", "role": "viewer", "picture": null },
            ],
        });
        assert_eq!(
            answer(said, Some(APP)),
            json!({
                "can_create": false,
                "photo": true,
                "workspaces": [
                    {
                        "workspace_id": "w1", "name": "North", "role": "owner", "picture": true,
                        "link": "https://blocks.example/instances/i1/workspaces/w1",
                    },
                    {
                        "workspace_id": "w2", "name": "South", "role": "viewer",
                        "link": "https://blocks.example/instances/i1/workspaces/w2",
                    },
                ],
            })
        );
        // Whoever is meant by `member_role` is known by the ID of their membership.
        let said = json!({ "off_rail": [], "members": [
            { "membership_id": "m1", "username": "nora", "current": true, "assignable_roles": [] },
            { "membership_id": "m2", "username": "mia", "current": false, "assignable_roles": ["editor"] },
        ] });
        assert_eq!(
            answer(said, Some(APP)),
            json!({ "off_rail": [], "members": [
                { "membership_id": "m1", "username": "nora", "current": true },
                { "membership_id": "m2", "username": "mia", "assignable_roles": ["editor"] },
            ] })
        );
    }

    #[test]
    fn an_invitation_keeps_its_own_link() {
        let said = json!({
            "workspace": { "workspace_id": "w1" }, "link": "https://blocks.example/join#i1.ab",
        });
        let said = answer(said, Some(APP));
        assert_eq!(said["link"], "https://blocks.example/join#i1.ab");
    }

    #[test]
    fn many_apps_are_only_names() {
        let app = |name: String, job| {
            json!({
                "id": name.to_lowercase(), "name": name, "job": job, "about": "An app",
                "also": ["Another name"], "address": "https://a.example/", "ask": null, "logo": "a.png",
            })
        };
        let few = json!({ "searched": "mail", "apps": [app("Post".to_owned(), "Mail")] });
        assert_eq!(
            answer(few, None),
            json!({ "searched": "mail", "apps": [{
                "id": "post", "name": "Post", "job": "Mail", "about": "An app",
                "address": "https://a.example/",
            }] })
        );
        let many = (1..=13).map(|at| app(format!("App {at}"), if at < 3 { "Mail" } else { "CRM" }));
        let many = answer(
            json!({ "searched": "", "apps": many.collect::<Vec<_>>() }),
            None,
        );
        assert_eq!(many["apps"]["Mail"], json!(["App 1", "App 2"]));
        assert_eq!(many["apps"]["CRM"].as_array().unwrap().len(), 11);
        assert!(many["next"].as_str().unwrap().contains("Give words"));
    }

    #[test]
    fn a_failure_keeps_what_helps() {
        let said = json!({
            "error": "ambiguous_name", "message": "Two.", "next": "Give the ID.", "status": 409,
            "outcome": "not_run", "command": null,
            "choices": [{ "id": "b1", "name": "CRM", "about": null }],
        });
        assert_eq!(
            answer(said, Some(APP)),
            json!({
                "error": "ambiguous_name", "message": "Two.", "next": "Give the ID.",
                "outcome": "not_run", "choices": [{ "id": "b1", "name": "CRM" }],
            })
        );
    }
}
