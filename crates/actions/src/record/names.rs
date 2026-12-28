//! Between the API, which speaks of options, people and other records by their IDs, and whoever runs
//! an action, who speaks of them by name. What a field is comes from the instance, so a field that
//! a team added is one like every other.
use std::collections::HashMap;

use serde_json::{Map, Value, json};

use crate::lookup::{choices, is_id, one};
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::work::{Place, Work};

/// What is known by now of the names in one workspace.
pub(super) struct Names<'p> {
    pub(super) place: &'p Place,
    /// The fields of each kind, as `describeFields` has them.
    fields: HashMap<String, Vec<Value>>,
    /// Everybody in the workspace, once somebody was looked for by name.
    members: Option<Vec<Value>>,
    /// By the ID of their account, also those who left.
    people: HashMap<String, Value>,
    /// Records by their ID.
    records: HashMap<String, Value>,
    /// Which record a name stands for, by the kind and the name.
    found: HashMap<(String, String), Value>,
}

/// Whether nothing was given. A terminal says that with nothing behind the `=`.
pub(super) fn is_nothing(value: &Value) -> bool {
    value.is_null() || value.as_str().is_some_and(|text| text.trim().is_empty())
}

pub(super) fn all(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

/// The first name and what comes behind it.
pub(super) fn split(name: &str) -> (&str, &str) {
    let name = name.trim();
    let (first, last) = name.split_once(char::is_whitespace).unwrap_or((name, ""));
    (first, last.trim())
}

impl<'p> Names<'p> {
    pub(super) fn new(place: &'p Place) -> Self {
        Self {
            place,
            fields: HashMap::new(),
            members: None,
            people: HashMap::new(),
            records: HashMap::new(),
            found: HashMap::new(),
        }
    }

    /// Ask once what a kind of record can say.
    pub(super) async fn describe(
        &mut self,
        work: &mut Work<'_>,
        kind: &str,
    ) -> Result<(), Outcome> {
        if !self.fields.contains_key(kind) {
            let input = json!({ "workspace": self.place.context, "kind": kind });
            let mut said = work.look("describeFields", input).await?;
            let fields = said["fields"].as_array_mut().map(std::mem::take);
            self.fields
                .insert(kind.to_owned(), fields.unwrap_or_default());
        }
        Ok(())
    }

    pub(super) fn fields(&self, kind: &str) -> &[Value] {
        self.fields.get(kind).map_or(&[], Vec::as_slice)
    }

    pub(super) fn field(&self, kind: &str, key: &str) -> Option<&Value> {
        self.fields(kind).iter().find(|one| one["field"] == key)
    }

    /// The fields that a list can sort and filter by, also the parts of a field and the whole name.
    pub(super) fn listed(&self, kind: &str) -> Vec<Value> {
        let own = self.splits(kind).then(
            || json!({ "field": "name", "name": "Name", "operators": super::NAME_OPERATORS }),
        );
        let fields = self.fields(kind).iter();
        let fields = fields.flat_map(|one| [one].into_iter().chain(all(&one["parts"])));
        own.into_iter().chain(fields.cloned()).collect()
    }

    /// Whether a name of this kind is a first and a last name.
    pub(super) fn splits(&self, kind: &str) -> bool {
        self.field(kind, "name").is_none() && self.field(kind, "first_name").is_some()
    }

    /// Each field with what people call it, in their order.
    pub(super) fn labels(&self, kind: &str) -> Value {
        let fields = self.fields(kind).iter();
        fields
            .map(|one| json!([one["field"], one["name"]]))
            .collect()
    }

    /// The field that somebody named, or a refusal with those that there are.
    pub(super) fn known(&self, kind: &str, key: &str) -> Result<Value, Problem> {
        if let Some(field) = self.field(kind, key) {
            return Ok(field.clone());
        }
        let own = self.splits(kind).then(|| json!({ "name": "name" }));
        let fields = self.fields(kind).iter().filter(|one| one["made"] != true);
        let fields = fields.map(|one| json!({ "name": one["field"], "about": one["name"] }));
        Err(Problem::new(
            "no_field",
            format!("A {kind} has no field with this name."),
            "Take one of these.",
        )
        .with("field", key.into())
        .with("choices", own.into_iter().chain(fields).collect()))
    }

    /// Keep the names that came with an answer.
    pub(super) fn learn(&mut self, answer: &Value) {
        for person in all(&answer["people"]) {
            let id = text(&person["account_id"]).to_owned();
            self.people.insert(id, person.clone());
        }
        for record in [&answer["linked"], &answer["records"]]
            .into_iter()
            .flat_map(all)
        {
            let id = text(&record["id"]).to_owned();
            self.records.insert(id, record.clone());
        }
    }

    pub(super) fn record_of(&self, id: &Value) -> Option<&Value> {
        self.records.get(text(id))
    }

    /// One value as the API takes it.
    pub(super) async fn value(
        &mut self,
        work: &mut Work<'_>,
        field: &Value,
        given: &Value,
    ) -> Result<Value, Outcome> {
        if is_nothing(given) {
            return Ok(Value::Null);
        }
        match text(&field["type"]) {
            "choice" => {
                let wanted = given.as_str().unwrap_or_default().trim();
                let options = all(&field["options"]);
                let same =
                    |one: &&Value| text(&one["name"]).to_lowercase() == wanted.to_lowercase();
                let mut like: Vec<_> = options.iter().filter(same).collect();
                if let (Some(only), true) = (like.pop(), like.is_empty()) {
                    return Ok(only["id"].clone());
                }
                Ok(one("choice", wanted, options, "id", "name")?["id"].take())
            }
            "person" => self.person(work, given).await,
            "link" => self.link(work, field, given).await,
            "main" if self.is_link(&field["of"]) => {
                let kind = self.kind_behind(&field["of"]);
                self.other(work, &kind, given).await
            }
            // A terminal has only texts.
            "number" => {
                let typed = given
                    .as_str()
                    .and_then(|text| serde_json::from_str::<Value>(text.trim()).ok());
                Ok(typed
                    .filter(Value::is_number)
                    .unwrap_or_else(|| given.clone()))
            }
            _ => Ok(given.clone()),
        }
    }

    fn kind_behind(&self, field: &Value) -> String {
        let all = self.fields.values().flatten();
        let mut links = all.filter(|one| one["field"] == *field && one["type"] == "link");
        text(&links.next().unwrap_or(&Value::Null)["kind"]).to_owned()
    }

    fn is_link(&self, field: &Value) -> bool {
        !self.kind_behind(field).is_empty()
    }

    async fn person(&mut self, work: &mut Work<'_>, given: &Value) -> Result<Value, Outcome> {
        if self.members.is_none() {
            let mut team = work.find("listMembers", self.place).await?;
            let team = team.as_array_mut().map_or_default(std::mem::take);
            for member in &team {
                let id = text(&member["account_id"]).to_owned();
                self.people.entry(id).or_insert_with(|| member.clone());
            }
            self.members = Some(team);
        }
        // An answer has both names, and somebody can give back what they read.
        let wanted = given.as_str().or(given["username"].as_str());
        let team = self.members.as_deref().unwrap_or_default();
        let wanted = wanted.unwrap_or_default().trim();
        Ok(one("member", wanted, team, "account_id", "username")?["account_id"].take())
    }

    /// A link: a name or an ID, or one of them with what somebody is there.
    async fn link(
        &mut self,
        work: &mut Work<'_>,
        field: &Value,
        given: &Value,
    ) -> Result<Value, Outcome> {
        let kind = text(&field["kind"]).to_owned();
        let mut link = json!({ "id": self.other(work, &kind, given).await? });
        if let Some(title) = given.get("job_title").filter(|title| !is_nothing(title)) {
            link["job_title"] = title.clone();
        }
        Ok(link)
    }

    /// The ID of another record that was given by its name or its ID.
    async fn other(
        &mut self,
        work: &mut Work<'_>,
        kind: &str,
        given: &Value,
    ) -> Result<Value, Outcome> {
        let parts = [&given["id"], &given[kind], &given["name"]];
        let wanted = given
            .as_str()
            .or_else(|| parts.into_iter().find_map(Value::as_str));
        let wanted = wanted.unwrap_or_default().trim();
        if is_id(wanted) {
            return Ok(wanted.into());
        }
        let known = (kind.to_owned(), wanted.to_lowercase());
        if let Some(id) = self.found.get(&known) {
            return Ok(id.clone());
        }
        let input = json!({
            "workspace": self.place.context,
            "draft": { "kind": kind, "add": { "name": wanted } },
        });
        let said = work.look("findSimilar", input).await?;
        let like = all(&said["similar"][0]["records"]).iter();
        let like: Vec<_> = like
            .filter(|one| all(&one["because"]).contains(&"name".into()))
            // Nobody can link to those in the trash.
            .filter(|one| one["trashed_at"].is_null())
            .collect();
        let exactly = like
            .iter()
            .filter(|one| text(&one["name"]).to_lowercase() == wanted.to_lowercase());
        let exactly: Vec<_> = exactly.copied().collect();
        // Without its legal form a name can still be the only one.
        let fits = if exactly.is_empty() { like } else { exactly };
        let [only] = fits[..] else {
            let problem = if fits.is_empty() {
                Problem::new(
                    "unknown_name",
                    format!("There is no {kind} {wanted}."),
                    work.said("Check the name, or add it first with {record add}."),
                )
            } else {
                Problem::new(
                    "ambiguous_name",
                    format!("More than one {kind} is called {wanted}."),
                    "Give the ID of the right one instead of the name.",
                )
                .with("choices", choices(&fits, "id", "name"))
            };
            return Err(problem.into());
        };
        let id = text(&only["id"]).to_owned();
        self.records
            .entry(id.clone())
            .or_insert_with(|| only.clone());
        self.found.insert(known, id.clone().into());
        Ok(id.into())
    }

    /// One value of the API as people say it.
    pub(super) fn said(&self, kind: &str, key: &str, value: &Value) -> Value {
        let field = self.field(kind, key).unwrap_or(&Value::Null);
        if value.is_null() {
            return Value::Null;
        }
        match text(&field["type"]) {
            "choice" => {
                let mut options = all(&field["options"]).iter();
                let option = options.find(|one| one["id"] == *value);
                option.map_or(value, |one| &one["name"]).clone()
            }
            "person" => self.people.get(text(value)).map_or_else(
                || value.clone(),
                |one| json!({ "username": one["username"], "name": one["name"], "left": one["left"] == true }),
            ),
            "link" => {
                let mut link = self.name_of(&value["id"]);
                if let Some(title) = value.get("job_title") {
                    link["job_title"] = title.clone();
                }
                link
            }
            "main" if self.is_link(&field["of"]) => self.name_of(value),
            _ => value.clone(),
        }
    }

    /// Whether another record links to this one without anybody seeing it.
    pub(super) fn is_trashed(&self, id: &Value) -> bool {
        self.record_of(id)
            .is_some_and(|one| one["trashed_at"].is_string())
    }

    pub(super) fn name_of(&self, id: &Value) -> Value {
        json!({ "id": id, "name": self.record_of(id).map(|one| &one["name"]) })
    }

    /// A whole record as people say it.
    pub(super) fn record(&self, record: &Value) -> Value {
        let kind = text(&record["kind"]);
        let mut said = Map::new();
        for (key, value) in record.as_object().into_iter().flatten() {
            let is_link = self.is_link(&self.field(kind, key).unwrap_or(&Value::Null)["of"]);
            let value = match value {
                Value::Array(all) => {
                    let seen = all.iter().filter(|one| !self.is_trashed(&one["id"]));
                    seen.map(|one| self.said(kind, key, one)).collect()
                }
                value if is_link && self.is_trashed(value) => Value::Null,
                value => self.said(kind, key, value),
            };
            said.insert(key.clone(), value);
        }
        let company = &record["main_company"];
        let company = self
            .record_of(company)
            .filter(|_| !self.is_trashed(company));
        if let Some(company) = company {
            // Both kinds have the same options for it.
            let status = self.said(kind, "status", &company["status"]);
            said.insert("status".to_owned(), status);
        }
        said.into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_has_its_first_word_first() {
        for (name, parts) in [
            ("Nora Lind", ("Nora", "Lind")),
            (" Nora  van der Berg ", ("Nora", "van der Berg")),
            ("Nora", ("Nora", "")),
            ("", ("", "")),
        ] {
            assert_eq!(split(name), parts);
        }
    }
}
