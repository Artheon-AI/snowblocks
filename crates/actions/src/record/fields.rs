//! The field names, types and options offered to a writer.
use super::names::{self, Names, all, offered};
use super::note;
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::Work;
use serde_json::{Map, Value, json};

pub(super) async fn fields(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let place = work.workspace().await?;
    let kind = work.text("kind").unwrap_or_default();
    let mut names = Names::new(&place);
    let trash = work.flag("trash");
    names.in_trash = trash;
    let counts = work.flag("counts");
    let records = names.read_fields(work, kind, counts).await?;
    let mut fields: Vec<_> = names
        .fields(kind)
        .iter()
        .map(|one| told(work, kind, one))
        .collect();
    if !trash && names.splits(kind) {
        let about = "The first word is the first name, and the rest is the last name";
        fields.insert(
            0,
            json!({
                "field": "name", "name": "Name", "type": "text", "about": about,
                "operators": NAME_OPERATORS,
            }),
        );
    }
    let mut answer = json!({ "workspace": place.shown, "kind": kind, "fields": fields });
    if let Some(records) = records {
        answer["records"] = records.into();
    }
    if trash {
        answer["trash"] = true.into();
    }
    Ok(answer)
}

/// What the first and the last name together can be asked.
pub(super) const NAME_OPERATORS: &[&str] = &["contains", "empty", "filled"];

/// What a link says beside where it leads, without the words of a page.
fn part(part: &Value) -> Value {
    let options = offered(part).map(|one| one["name"].clone());
    let options: Vec<_> = options.collect();
    let mut said =
        json!({ "field": part["field"], "name": part["name"], "operators": part["operators"] });
    if !options.is_empty() {
        said["options"] = options.into();
    }
    said
}

/// A field with what somebody has to know who writes it.
fn told(work: &Work<'_>, kind: &str, field: &Value) -> Value {
    let mut said = field.clone();
    if let Some(of) = field["own_type"].as_str() {
        said["type"] = of.into();
    }
    let mut link = "A name or an ID".to_owned();
    if let Some(kinds) = field["kinds"].as_array() {
        let kinds: Vec<_> = kinds.iter().map(text).collect();
        link = format!("Name or ID of a {}", kinds.join(", "));
    }
    let keys = all(&field["parts"])
        .iter()
        .map(|part| text(&part["called"]));
    for (at, key) in keys.enumerate() {
        if at == 0 {
            link = format!("{link}, or JSON with {}", text(&field["kind"]));
        }
        link = format!("{link} and {key}");
    }
    if let Some(word) = field["adds"].as_str() {
        let kind = text(&field["kind"]);
        link = format!("{link}. {word} in its place adds a {kind} that nobody has yet");
    }
    let called = |means: &str| {
        let one = offered(field).find(|one| one["means"] == means);
        one.map_or("", |one| text(&one["name"]))
    };
    let ends = format!(
        "{} and {} close the deal, and any other one opens it again. Null opens a lost one where it \
         was, and a won one in the last open stage",
        called("won"),
        called("lost")
    );
    let parts = all(&field["parts"]);
    if !parts.is_empty() {
        said["parts"] = parts.iter().map(part).collect();
    }
    let about = match text(&field["type"]) {
        "number" if field["own_type"] == "rating" => "1 to 5",
        "choice" => {
            said["options"] = offered(field)
                .filter(|one| one["removing"] != true)
                .map(|one| one["name"].clone())
                .collect();
            let removing = offered(field)
                .filter(|one| one["removing"] == true)
                .map(|one| one["name"].clone())
                .collect::<Vec<_>>();
            if !removing.is_empty() {
                said["removing"] = removing.into();
            }
            let numbers = offered(field).filter(|one| one["numbers"].is_object());
            let numbers: Map<_, _> = numbers
                .map(|one| (text(&one["name"]).to_owned(), one["numbers"].clone()))
                .collect();
            if !numbers.is_empty() {
                said["numbers"] = numbers.into();
            }
            match (kind, text(&field["field"])) {
                ("contact", "status") => {
                    "That of the main company. Only a contact without one has its own"
                }
                ("deal", "stage") => &ends,
                ("deal", "lost_because") => "Only for a lost deal, which needs one",
                _ => "",
            }
        }
        _ if field["made"] == true => "",
        "date" => match (kind, text(&field["field"])) {
            ("deal", "paused_until") => {
                "Tomorrow or later, such as 2027-01-11. Only for an open deal"
            }
            ("deal", "try_again_on") => "Such as 2027-03-01. Only for a lost deal",
            ("deal", "closed") => {
                "Says itself when a deal is won or lost. An earlier day corrects it"
            }
            _ => "Such as 2026-12-27",
        },
        "money" => {
            "Such as 18k, 600 a month, 1,500 + 600/month for 24 months, or JSON with once, monthly, \
             months and currency. Without months it is for 12, and without a currency in that of the \
             amount it replaces, or else of the workspace"
        }
        "text" if (kind, text(&field["field"])) == ("note", "text") => note::MENTIONS,
        "person" if field["edits"] == true => names::WHO_CAN_EDIT,
        "person" => "A username. {member list} has them",
        "link" => &link,
        "domain" => "Such as berg.example, but none that many share",
        _ => "",
    };
    if !about.is_empty() {
        said["about"] = work.said(about).into();
    }
    said
}

impl Names<'_> {
    /// The field that somebody named, or a refusal with those that there are.
    pub(crate) fn known(&self, kind: &str, key: &str) -> Result<Value, Problem> {
        if let Some(field) = self.field(kind, key) {
            return Ok(field.clone());
        }
        match super::condition::named(kind, self.fields(kind), key.trim()) {
            Ok((field, "")) => return Ok(field),
            Err(problem) if problem.error == "ambiguous_name" => return Err(problem),
            _ => {}
        }
        let own = self.splits(kind).then(|| json!({ "name": "name" }));
        let fields = self.fields(kind).iter().filter(|one| one["made"] != true);
        let new = |one: &Value| {
            let about = format!("A {} that nobody has yet", text(&one["kind"]));
            let word = one["adds"].as_str();
            word.map(|word| json!({ "name": word, "about": about }))
        };
        let fields = fields.flat_map(|one| {
            let field = json!({ "name": one["field"], "about": one["name"] });
            [Some(field), new(one)].into_iter().flatten()
        });
        Err(Problem::new(
            "no_field",
            format!("A {kind} has no field with this name."),
            "Take one of these.",
        )
        .with("field", key.into())
        .with("choices", own.into_iter().chain(fields).collect()))
    }
}
