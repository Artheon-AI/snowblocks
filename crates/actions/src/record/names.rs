//! Between the API, which speaks of options, people and other records by their IDs, and whoever runs
//! an action, who speaks of them by name. What a field is comes from the instance, so a field that
//! a team added is one like every other.
use std::collections::HashMap;
use std::iter;

use serde_json::{Map, Value, json};

use crate::amount::{Money, Refused};
use crate::lookup::{choices, is_id, one};
use crate::outcome::{Outcome, Problem};
use crate::person;
use crate::text;
use crate::work::{Place, Work};

/// What is known by now of the names in one workspace.
pub(crate) struct Names<'p> {
    pub(super) place: &'p Place,
    /// The fields of each kind, as `describeFields` has them.
    fields: HashMap<String, Vec<Value>>,
    /// Everybody in the workspace, once somebody was looked for by name.
    members: Option<Vec<Value>>,
    pub(super) today: String,
    pub(crate) days: Vec<Value>,
    /// By the ID of their account, also those who left.
    people: HashMap<String, Value>,
    /// Records by their ID.
    records: HashMap<String, Value>,
    /// What a record is worth in the currency of the workspace, by its ID. None if nobody asked.
    worth: Option<Map<String, Value>>,
    /// What is known by a name, by the kind and the name.
    found: HashMap<(String, String), Called>,
    /// Whether somebody only asks, so that nothing can be added.
    pub(crate) only_asks: bool,
}

/// Which records have a name.
#[derive(Clone)]
struct Called {
    /// By this very name, or by an address of theirs.
    exactly: Vec<Value>,
    /// The others that count as the same, such as one with its legal form.
    like: Vec<Value>,
    /// If there is nobody, those whose name is almost the same.
    closest: Vec<Value>,
}

/// The name that days in earlier stages have in an answer, beside those in the present one.
const BEFORE: &str = "days_before";

/// Whether nothing was given. A terminal says that with nothing behind the `=`.
pub(super) fn is_nothing(value: &Value) -> bool {
    value.is_null() || value.as_str().is_some_and(|text| text.trim().is_empty())
}

pub(crate) fn all(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

/// The first name and what comes behind it.
pub(super) fn split(name: &str) -> (&str, &str) {
    let name = name.trim();
    let (first, last) = name.split_once(char::is_whitespace).unwrap_or((name, ""));
    (first, last.trim())
}

impl<'p> Names<'p> {
    pub(crate) fn new(place: &'p Place) -> Self {
        Self {
            place,
            fields: HashMap::new(),
            members: None,
            today: String::new(),
            days: Vec::new(),
            people: HashMap::new(),
            records: HashMap::new(),
            worth: None,
            found: HashMap::new(),
            only_asks: false,
        }
    }

    /// Ask once what a kind of record can say.
    pub(crate) async fn describe(
        &mut self,
        work: &mut Work<'_>,
        kind: &str,
    ) -> Result<(), Outcome> {
        if !self.fields.contains_key(kind) {
            let input = json!({ "workspace": self.place.context, "kind": kind });
            let mut said = work.look("describeFields", input).await?;
            if self.today.is_empty() {
                text(&said["today"]).clone_into(&mut self.today);
            }
            let fields = said["fields"].as_array_mut().map(std::mem::take);
            self.fields
                .insert(kind.to_owned(), fields.unwrap_or_default());
        }
        Ok(())
    }

    pub(super) fn fields(&self, kind: &str) -> &[Value] {
        self.fields.get(kind).map_or(&[], Vec::as_slice)
    }

    pub(crate) fn field(&self, kind: &str, key: &str) -> Option<&Value> {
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

    /// Each field with what people call it, in their order. Behind them stands how a link reads with
    /// what it says, for each part by its key.
    pub(super) fn labels(&self, kind: &str) -> Value {
        let label = |one: &Value| {
            let parts = all(&one["parts"]);
            if one["type"] == "days" {
                let before =
                    json!([BEFORE, "Days in earlier stages", { "days": "{record} {part}" }]);
                return vec![json!([one["field"], one["name"]]), before];
            }
            if parts.is_empty() {
                return vec![json!([one["field"], one["name"]])];
            }
            let reads = parts.iter();
            let reads = reads.map(|part| (text(&part["called"]).to_owned(), part["reads"].clone()));
            vec![json!([
                one["field"],
                one["name"],
                reads.collect::<Map<_, _>>()
            ])]
        };
        self.fields(kind).iter().flat_map(label).collect()
    }

    /// The field that somebody named, or a refusal with those that there are.
    pub(crate) fn known(&self, kind: &str, key: &str) -> Result<Value, Problem> {
        if let Some(field) = self.field(kind, key) {
            return Ok(field.clone());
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

    /// The link that adds somebody under this word.
    pub(super) fn adds(&self, kind: &str, word: &str) -> Option<Value> {
        let mut fields = self.fields(kind).iter();
        fields.find(|one| one["adds"] == word).cloned()
    }

    /// Keep the names that came with an answer, and what the records are worth.
    pub(crate) fn learn(&mut self, answer: &Value) {
        if let Some(worth) = answer["worth"].as_object() {
            let known = self.worth.get_or_insert_default();
            known.extend(worth.clone());
        }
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

    pub(crate) fn record_of(&self, id: &Value) -> Option<&Value> {
        self.records.get(text(id))
    }

    /// One value as the API takes it.
    pub(crate) fn dated(self, list: &Value, answer: &mut Value) {
        if let Some(day) = list.get("for_day") {
            answer["for_day"] = day.clone();
        }
        if !self.days.is_empty() {
            answer["days"] = self.days.into();
            answer["for_day"] = self.today.into();
        }
    }

    pub(super) fn day(&mut self, field: &Value, given: &Value) -> Result<Value, Problem> {
        let written = text(given);
        let day = super::days::read(written, &self.today)?;
        if day != written {
            let item = json!({"field":field["field"],"written":written,"day":day});
            if !self.days.contains(&item) {
                self.days.push(item);
            }
        }
        Ok(day.into())
    }

    pub(crate) async fn value(
        &mut self,
        work: &mut Work<'_>,
        field: &Value,
        given: &Value,
    ) -> Result<Value, Outcome> {
        // The document reader decides what counts as an empty line.
        if field["field"] != "text" && is_nothing(given) {
            return Ok(Value::Null);
        }
        match text(&field["type"]) {
            "date" if !self.only_asks => Ok(self.day(field, given)?),
            "choice" => Ok(chosen(field, given, self.only_asks)?),
            "person" => self.person(work, given).await,
            "link" => self.link(work, field, given).await,
            "main" if self.is_link(&field["of"]) => {
                let link = self.link_behind(&field["of"]).clone();
                let mut other = self.other(work, &link, given).await?;
                Ok(if link["kinds"].is_array() {
                    other
                } else {
                    other["id"].take()
                })
            }
            "money" => Ok(money(field, given)?),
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

    fn link_behind(&self, field: &Value) -> &Value {
        let all = self.fields.values().flatten();
        let mut links = all.filter(|one| one["field"] == *field && one["type"] == "link");
        links.next().unwrap_or(&Value::Null)
    }

    fn is_link(&self, field: &Value) -> bool {
        !self.link_behind(field).is_null()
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

    /// A link: a name or an ID, or one of them with what the link says beside it.
    async fn link(
        &mut self,
        work: &mut Work<'_>,
        field: &Value,
        given: &Value,
    ) -> Result<Value, Outcome> {
        carries(field, given)?;
        let link = self.other(work, field, given).await?;
        let link = says(field, given, link)?;
        Ok(link)
    }

    /// The same to somebody whom nobody has yet. Whoever has this very name by now is meant.
    pub(super) async fn new_link(
        &mut self,
        work: &mut Work<'_>,
        field: &Value,
        given: &Value,
    ) -> Result<Value, Outcome> {
        carries(field, given)?;
        let kind = text(&field["kind"]);
        let wanted = wanted(kind, given);
        if wanted.is_empty() {
            let message = format!("A new {kind} needs a name, so nothing was saved.");
            let next = "Write its name as the value.";
            return Err(Problem::new("usage", message, next).into());
        }
        let link = if is_id(wanted) {
            json!({ "id": wanted })
        } else {
            match &self.called(work, kind, wanted).await?.exactly[..] {
                [] => json!({ "new": wanted }),
                [only] => json!({ "id": only["id"] }),
                several => return Err(ambiguous(kind, wanted, several).into()),
            }
        };
        Ok(says(field, given, link)?)
    }

    /// Match each kind by its own rules before choosing between them. A condition needs
    /// only the ID, a write needs its kind too.
    async fn other(
        &mut self,
        work: &mut Work<'_>,
        field: &Value,
        given: &Value,
    ) -> Result<Value, Outcome> {
        let kind = text(&field["kind"]);
        let wanted = wanted(kind, given);
        let several = field["kinds"].is_array();
        let kinds = field["kinds"]
            .as_array()
            .map_or_else(|| std::slice::from_ref(&field["kind"]), Vec::as_slice);
        let accepts =
            |kind: &Value| !several || given.get("kind").is_none_or(|named| named == kind);
        if is_id(wanted) {
            let id = Value::from(wanted);
            if !several || self.only_asks {
                return Ok(json!({ "id": id }));
            }
            if self.record_of(&id).is_none() {
                let found = super::read(work, self.place, &[&id], None).await?;
                self.learn(&found);
            }
            let record = self.record_of(&id).filter(|one| {
                accepts(&one["kind"]) && kinds.contains(&one["kind"]) && one["trashed_at"].is_null()
            });
            let one = record.ok_or_else(|| super::nowhere(work))?;
            return Ok(json!({ "kind": one["kind"], "id": id }));
        }
        let mut fits = Vec::new();
        let mut closest = Vec::new();
        for kind in kinds.iter().filter(|kind| accepts(kind)) {
            let called = self.called(work, text(kind), wanted).await?;
            // Without its legal form a name can still be the only one.
            fits.extend(if called.exactly.is_empty() {
                called.like
            } else {
                called.exactly
            });
            closest.extend(called.closest);
        }
        match &fits[..] {
            [one] if several => Ok(json!({ "kind": one["kind"], "id": one["id"] })),
            [one] => Ok(json!({ "id": one["id"] })),
            [] => {
                let adds = field["adds"].as_str().filter(|_| !self.only_asks);
                Err(nobody(work, kind, wanted, &closest, adds).into())
            }
            many if several => {
                let choices = many.iter().map(|one| {
                    json!({
                        "id": one["id"], "name": one["name"], "about": one["kind"]
                    })
                });
                Err(ambiguous(kind, wanted, many)
                    .with("choices", choices.collect())
                    .into())
            }
            many => Err(ambiguous(kind, wanted, many).into()),
        }
    }

    /// Ask once who is called that. Nobody can link to those in the trash.
    async fn called(
        &mut self,
        work: &mut Work<'_>,
        kind: &str,
        wanted: &str,
    ) -> Result<Called, Outcome> {
        let known = (kind.to_owned(), wanted.to_lowercase());
        if let Some(called) = self.found.get(&known) {
            return Ok(called.clone());
        }
        let input = json!({
            "workspace": self.place.context,
            "called": { "kind": kind, "name": wanted },
        });
        let said = work.look("findSimilar", input).await?;
        let like = all(&said["similar"][0]["records"]).iter();
        let like = like.filter(|one| one["trashed_at"].is_null()).cloned();
        let (exactly, like) = like.partition(|one: &Value| {
            text(&one["name"]).to_lowercase() == known.1
                || all(&one["because"]).iter().any(|why| *why != "name")
        });
        let called = Called {
            exactly,
            like,
            closest: all(&said["closest"]).to_vec(),
        };
        for one in called.exactly.iter().chain(&called.like) {
            let id = text(&one["id"]).to_owned();
            self.records.entry(id).or_insert_with(|| one.clone());
        }
        self.found.insert(known, called.clone());
        Ok(called)
    }

    /// One value of the API as people say it.
    pub(crate) fn said(&self, kind: &str, key: &str, value: &Value) -> Value {
        let field = self.field(kind, key).unwrap_or(&Value::Null);
        if value.is_null() {
            return Value::Null;
        }
        match text(&field["type"]) {
            "choice" => option(field, value).clone(),
            "person" => self.people.get(text(value)).map_or_else(
                || value.clone(),
                |one| json!({ "username": one["username"], "name": one["name"], "left": one["left"] == true }),
            ),
            "link" => {
                let mut link = self.name_of(value);
                if key == "next_step"
                    && let Some(due) = self.record_of(&value["id"]).and_then(|r| r.get("due"))
                {
                    link["due"] = due.clone();
                }
                for part in all(&field["parts"]) {
                    let key = text(&part["called"]);
                    if let Some(said) = value.get(key) {
                        link[key] = option(part, said).clone();
                    }
                }
                link
            }
            "main" if self.is_link(&field["of"]) => self.name_of(value),
            "days" => value["days"].clone(),
            // It is worked out, so it has no parts.
            "money" if field["made"] == true => {
                json!({ "total": value["total"], "currency": value["currency"] })
            }
            _ => value.clone(),
        }
    }

    /// Whether another record links to this one without anybody seeing it.
    pub(super) fn is_trashed(&self, id: &Value) -> bool {
        self.record_of(id.get("id").unwrap_or(id))
            .is_some_and(|one| one["trashed_at"].is_string())
    }

    /// Who has this ID. One that a refusal is about can have only the name that it would get.
    pub(crate) fn name_of(&self, id: &Value) -> Value {
        if let Some(new) = id["new"].as_str() {
            return json!({ "name": new });
        }
        let kind = id.get("kind");
        let id = id.get("id").unwrap_or(id);
        let mut one = json!({ "id": id, "name": self.record_of(id).map(called) });
        if let Some(kind) = kind {
            one["kind"] = kind.clone();
        }
        one
    }

    /// For how many days a record was in each stage before the present one, in their order.
    fn before(&self, kind: &str, days: &Map<String, Value>) -> Value {
        let options = self.fields(kind).iter().map(|one| all(&one["options"]));
        let options = options.map(|all| {
            let known = all.iter().filter_map(|one| {
                let days = days.get(text(&one["id"]))?;
                Some(json!({ "name": one["name"], "days": days }))
            });
            known.collect::<Vec<_>>()
        });
        options.max_by_key(Vec::len).unwrap_or_default().into()
    }

    /// A whole record as people say it.
    pub(crate) fn record(&self, record: &Value) -> Value {
        let kind = text(&record["kind"]);
        let mut said = Map::new();
        for (key, value) in record.as_object().into_iter().flatten() {
            let field = self.field(kind, key).unwrap_or(&Value::Null);
            let to = if field["type"] == "link" {
                Some(&value["id"])
            } else {
                self.is_link(&field["of"]).then_some(value)
            };
            let value = match value {
                // The text still names them, and says itself which are in the trash.
                Value::Array(_) if key == "mentions" => value.clone(),
                Value::Array(all) => {
                    let seen = all.iter().filter(|one| !self.is_trashed(&one["id"]));
                    seen.map(|one| self.said(kind, key, one)).collect()
                }
                _ if to.is_some_and(|to| self.is_trashed(to)) => Value::Null,
                Value::Null if kind == "task" && key == "added_by" => person::snowblocks(),
                value => self.said(kind, key, value),
            };
            said.insert(key.clone(), value);
            if let Some(before) = record[key]["before"].as_object() {
                said.insert(BEFORE.to_owned(), self.before(kind, before));
            }
        }
        // One without a rate is worth nothing that anybody can say.
        let worth = self.worth.as_ref().map(|all| all.get(text(&record["id"])));
        // What Snowblocks worked out is in that currency already.
        let mut own = self.fields(kind).iter().filter(|one| one["made"] != true);
        let money = own.find(|one| one["type"] == "money");
        if let (Some(worth), Some(field)) = (worth, money)
            && let Some(value @ Value::Object(_)) = said.get_mut(text(&field["field"]))
        {
            value["worth"] = worth.cloned().unwrap_or_default();
            // Its amounts are in another currency than what it is worth here.
            let own = &field["currencies"][0];
            if value["currency"] != *own {
                value["worth_in"] = own.clone();
            }
        }
        let company = &record["main_company"];
        let company = self
            .record_of(company)
            .filter(|_| !self.is_trashed(company));
        if let Some(company) = company {
            // A contact and a company have the same options for it.
            let status = self.said(kind, "status", &company["status"]);
            said.insert("status".to_owned(), status);
        }
        said.into()
    }
}

/// What people call a record. Whoever has no name goes by their address.
pub fn called(record: &Value) -> &str {
    match text(&record["name"]) {
        "" => text(&record["main_email"]),
        name => name,
    }
}

/// The name or the ID in what somebody gave for a link.
pub(super) fn wanted<'a>(kind: &str, given: &'a Value) -> &'a str {
    let parts = [&given["id"], &given[kind], &given["name"]];
    let wanted = given.as_str();
    let wanted = wanted.or_else(|| parts.into_iter().find_map(Value::as_str));
    wanted.unwrap_or_default().trim()
}

/// Add what the link says beside where it leads.
fn says(field: &Value, given: &Value, mut link: Value) -> Result<Value, Problem> {
    for part in all(&field["parts"]) {
        let key = text(&part["called"]);
        let given = &given[key];
        if !is_nothing(given) {
            link[key] = match text(&part["type"]) {
                "choice" => chosen(part, given, false)?,
                _ => given.clone(),
            };
        }
    }
    Ok(link)
}

fn ambiguous(kind: &str, wanted: &str, several: &[Value]) -> Problem {
    let several: Vec<_> = several.iter().collect();
    Problem::new(
        "ambiguous_name",
        format!("More than one {kind} is called {wanted}."),
        "Give the ID of the right one instead of the name.",
    )
    .with("choices", choices(&several, "id", "name"))
}

/// Nobody is added by a slip of the pen: name the closest ones, and the word that adds one.
fn nobody(
    work: &Work<'_>,
    kind: &str,
    wanted: &str,
    closest: &[Value],
    adds: Option<&str>,
) -> Problem {
    let mut message = format!("No {kind} is called \"{wanted}\".");
    let names: Vec<_> = closest.iter().map(|one| text(&one["name"])).collect();
    // A person reads them here, and an agent finds what people wrote only in the choices.
    if !work.is_agent() && !names.is_empty() {
        message = format!("{message} Closest: {}.", names.join(", "));
    }
    let next = match adds {
        Some(adds) if !work.is_agent() => format!("To add it, write {adds}=\"{wanted}\"."),
        Some(adds) if names.is_empty() => {
            format!("To add it, give this name as {adds} instead.")
        }
        Some(adds) => format!(
            "Give the ID of one of the choices if you mean it. To add a new one, give this name \
             as {adds} instead."
        ),
        None => work.said("Check the name. {record list} shows those that there are."),
    };
    let problem = Problem::new("unknown_name", message, next);
    if closest.is_empty() || !work.is_agent() {
        return problem;
    }
    let closest: Vec<_> = closest.iter().collect();
    problem.with("choices", choices(&closest, "id", "name"))
}

/// A value in money, as the API takes it: the exact texts of its parts.
fn money(field: &Value, given: &Value) -> Result<Value, Problem> {
    let refused =
        |why: Refused| not_an_amount(why.message(), WAYS).with("field", field["field"].clone());
    let money = Money::given(given).map_err(refused)?;
    // Whoever changed a part of what they read did not work the total out again.
    let total = given["total"].as_str();
    if total.is_some_and(|total| total != money.total().to_string()) {
        let message = "The total is not what these amounts come to.";
        return Err(not_an_amount(message, "Leave it out. It is worked out."));
    }
    Ok(money.parts())
}

const WAYS: &str = "Write it like 18k, 600 a month or 1,500 + 600/month for 24 months. Without \
                    months it is for 12.";

pub(super) fn not_an_amount(message: &str, next: &str) -> Problem {
    Problem::new("usage", message, next)
}

/// Refuse what this link cannot say. Left out, it would empty what the link says now.
fn carries(field: &Value, given: &Value) -> Result<(), Problem> {
    let (kind, parts) = (text(&field["kind"]), all(&field["parts"]));
    let known = |key: &str| {
        // An answer gives them like this, and it can be sent back.
        ["id", "name", "place", kind].contains(&key)
            || key == "kind" && field["kinds"].is_array()
            || parts.iter().any(|part| part["called"] == key)
    };
    let mut keys = given.as_object().into_iter().flat_map(Map::keys);
    let Some(key) = keys.find(|key| !known(key)) else {
        return Ok(());
    };
    let to = json!({ "name": kind, "about": "A name or an ID" });
    let parts = parts.iter();
    let parts = parts.map(|part| json!({ "name": part["called"], "about": part["name"] }));
    Err(Problem::new(
        "no_field",
        format!("A link to a {kind} does not say {key}."),
        "Take one of these.",
    )
    .with("field", field["field"].clone())
    .with("choices", iter::once(to).chain(parts).collect()))
}

/// The options that somebody can choose, and not those that the team removed.
pub(crate) fn offered(field: &Value) -> impl Iterator<Item = &Value> {
    let options = all(&field["options"]).iter();
    options.filter(|one| one["removed"] != true)
}

/// The ID of the option that somebody named. A question can also name one that was removed.
fn chosen(field: &Value, given: &Value, only_asks: bool) -> Result<Value, Problem> {
    let wanted = given.as_str().unwrap_or_default().trim();
    let options: Vec<_> = if only_asks {
        all(&field["options"]).to_vec()
    } else {
        offered(field).cloned().collect()
    };
    let same = |one: &&Value| text(&one["name"]).to_lowercase() == wanted.to_lowercase();
    let mut like: Vec<_> = options.iter().filter(same).collect();
    if let (Some(only), true) = (like.pop(), like.is_empty()) {
        return Ok(only["id"].clone());
    }
    Ok(one("choice", wanted, &options, "id", "name")?["id"].take())
}

/// What an option is called. Any other value is what it says.
fn option<'a>(field: &'a Value, value: &'a Value) -> &'a Value {
    let mut options = all(&field["options"]).iter();
    let option = options.find(|one| one["id"] == *value);
    option.map_or(value, |one| &one["name"])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_says_what_its_field_describes() {
        let place = Place {
            context: Value::Null,
            shown: Value::Null,
        };
        let mut names = Names::new(&place);
        let role = json!({ "field": "guests.role", "called": "role", "type": "choice",
            "reads": "{record}, {part}", "options": [{ "id": "r1", "name": "Speaker" }] });
        let guests = json!({ "field": "guests", "name": "Guests", "type": "link", "most": 9,
            "kind": "person", "parts": [role] });
        let host = json!({ "field": "host", "name": "Host", "type": "link", "kind": "person" });
        names.fields.insert("visit".to_owned(), vec![guests, host]);
        names.learn(&json!({ "linked": [
            { "id": "p1", "name": "Nora" },
            { "id": "p2", "name": "Omar", "trashed_at": "2030-01-31" },
        ] }));
        let visit = |host: &str| {
            names.record(
                &json!({ "kind": "visit", "host": { "id": host }, "guests": [
                { "id": "p1", "role": "r1", "place": 1 }, { "id": "p2", "place": 2 },
            ] }),
            )
        };
        let nora = json!({ "id": "p1", "name": "Nora" });
        let speaker = json!({ "id": "p1", "name": "Nora", "role": "Speaker" });
        assert_eq!(visit("p1")["guests"], json!([speaker]));
        assert_eq!(visit("p1")["host"], nora);
        // Nobody is shown one in the trash.
        assert_eq!(visit("p2")["host"], Value::Null);
        let mentions = json!([{ "id": "p2", "name": "Omar", "trashed_at": "2030-01-31" }]);
        let note = names.record(&json!({ "kind": "visit", "mentions": mentions }));
        assert_eq!(note["mentions"], mentions, "A text names them all the same");
        let guests = &names.fields("visit")[0];
        assert!(
            carries(guests, &speaker).is_ok(),
            "An answer can be sent back"
        );
        let wrong = json!({ "person": "Nora", "rule": "Speaker" });
        let wrong = carries(guests, &wrong).unwrap_err();
        assert_eq!(wrong.error, "no_field");
        assert_eq!(
            chosen(
                &names.fields("visit")[0]["parts"][0],
                &"speaker".into(),
                false
            )
            .ok(),
            Some("r1".into())
        );
        assert_eq!(
            names.labels("visit"),
            json!([["guests", "Guests", { "role": "{record}, {part}" }], ["host", "Host"]])
        );
    }

    #[test]
    fn earlier_stages_say_their_days_by_name() {
        let place = Place {
            context: Value::Null,
            shown: Value::Null,
        };
        let mut names = Names::new(&place);
        let step = json!({ "field": "step", "name": "Step", "type": "choice", "options": [
            { "id": "s1", "name": "New" }, { "id": "s2", "name": "Talks" },
            { "id": "s3", "name": "Offer" },
        ] });
        let days = json!({ "field": "days", "name": "Days", "type": "days" });
        names.fields.insert("visit".to_owned(), vec![step, days]);
        let visit = json!({ "kind": "visit", "step": "s3",
            "days": { "since": "2030-01-31T09:00:00Z", "days": 4, "before": { "s2": 0, "s1": 15 } } });
        let said = names.record(&visit);
        assert_eq!(said["days"], 4);
        let before = json!([{ "name": "New", "days": 15 }, { "name": "Talks", "days": 0 }]);
        assert_eq!(said["days_before"], before);
        let reads = json!({ "days": "{record} {part}" });
        let label = json!(["days_before", "Days in earlier stages", reads]);
        assert_eq!(names.labels("visit")[2], label);
    }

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
