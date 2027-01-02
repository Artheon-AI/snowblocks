//! Every field that a list can be ordered and filtered by, beside a list that is worked out in the
//! simplest way.
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use serde_json::{Value, json};

use super::{fields, ids, new, texts, trash};
use crate::database_tests::Business;
use crate::database_tests::records::Office;

/// What one place of an order compares by.
#[derive(Clone, Debug, PartialEq, PartialOrd)]
enum Key {
    Number(f64),
    Text(String),
}

/// Everything of a small office, to work a list out in the simplest way.
struct Known {
    records: Vec<Value>,
    /// Those that a record can link to.
    linked: HashMap<String, Value>,
    people: HashMap<String, String>,
    /// The day today and before so many days, or after it if there is a minus.
    days: HashMap<i64, String>,
    /// The first and the last day of a period.
    periods: HashMap<String, (String, String)>,
}

impl Known {
    fn main<'a>(&'a self, one: &Value) -> Option<&'a Value> {
        self.linked.get(one["main_company"].as_str()?)
    }

    /// The contacts of a deal, in their order.
    fn with<'a>(&'a self, one: &'a Value) -> impl Iterator<Item = &'a Value> {
        let mut all: Vec<_> = one["contacts"].as_array().into_iter().flatten().collect();
        all.sort_by_key(|at| at["place"].as_u64());
        let there = |at: &&Value| self.linked.contains_key(text(&at["id"]));
        all.into_iter().filter(there)
    }

    /// All that a record says here.
    fn says(&self, one: &Value, field: &str) -> Vec<Value> {
        let links = one["companies"].as_array().into_iter().flatten();
        let mut links = links.filter(|at| self.linked.contains_key(at["id"].as_str().unwrap()));
        let all = match field {
            "companies" => links.map(|at| at["id"].clone()).collect(),
            "companies.job_title" => links.map(|at| at["job_title"].clone()).collect(),
            "main_company" => {
                let main = links.find(|at| at["id"] == one["main_company"]);
                main.map(|at| at["id"].clone()).into_iter().collect()
            }
            "status" => vec![self.main(one).unwrap_or(one)["status"].clone()],
            "company" => {
                let there = self.linked.contains_key(text(&one["company"]["id"]));
                there
                    .then(|| one["company"]["id"].clone())
                    .into_iter()
                    .collect()
            }
            "contacts" => self.with(one).map(|at| at["id"].clone()).collect(),
            "contacts.role" => self.with(one).map(|at| at["role"].clone()).collect(),
            _ => match &one[field] {
                Value::Array(all) => all.clone(),
                one => vec![one.clone()],
            },
        };
        all.into_iter()
            .filter(|one| !one.is_null() && *one != "")
            .collect()
    }

    fn key(&self, one: &Value, field: &Value) -> Option<Key> {
        let name = field["field"].as_str().unwrap();
        let of = |value: &Value| {
            let text = value.as_str().map(str::to_lowercase);
            Some(match field["type"].as_str().unwrap() {
                "number" => Key::Number(value.as_f64()?),
                "money" => Key::Number(total(value)),
                "days" => Key::Number(value["days"].as_f64()?),
                "choice" => {
                    let mut options = field["options"].as_array().unwrap().iter();
                    let at = options.position(|one| one["id"] == *value)?;
                    Key::Number(f64::from(u32::try_from(at).unwrap()))
                }
                "person" => Key::Text(self.people[value.as_str()?].clone()),
                "phone" => Key::Text(digits(value)),
                _ => Key::Text(text?),
            })
        };
        match name {
            "companies" | "main_company" => {
                let name = self.main(one)?["name"].as_str()?;
                Some(Key::Text(name.to_lowercase()))
            }
            "companies.job_title" => {
                let main = self.main(one)?["id"].clone();
                let mut links = one["companies"].as_array()?.iter();
                of(&links.find(|at| at["id"] == main)?["job_title"])
            }
            "company" => {
                let company = self.linked.get(text(&one["company"]["id"]))?;
                Some(Key::Text(text(&company["name"]).to_lowercase()))
            }
            "contacts" => {
                let first = self.linked.get(text(&self.with(one).next()?["id"]))?;
                // Whoever has no name is called by their address.
                let name = [text(&first["name"]), text(&first["main_email"])];
                let name = name.into_iter().find(|name| !name.is_empty())?;
                Some(Key::Text(name.to_lowercase()))
            }
            "contacts.role" => of(&self.with(one).next()?["role"]),
            "emails" if one["kind"] == "contact" => of(&one["main_email"]),
            "phones" | "main_phone" if one["kind"] == "contact" => {
                one["main_phone"].as_str()?;
                Some(Key::Text(digits(&one["main_phone"])))
            }
            _ => {
                let all = self.says(one, name);
                let keys = all.iter().filter_map(of);
                keys.min_by(|one, other| one.partial_cmp(other).unwrap())
            }
        }
    }

    /// The IDs of those that pass, in this order.
    fn list(&self, field: &Value, descending: bool, fits: impl Fn(&Value) -> bool) -> Vec<String> {
        let mut rows: Vec<_> = self.records.iter().filter(|one| fits(one)).collect();
        rows.sort_by(|one, other| {
            let place = match (self.key(one, field), self.key(other, field)) {
                (None, None) => Ordering::Equal,
                (None, _) => Ordering::Greater,
                (_, None) => Ordering::Less,
                (Some(one), Some(other)) if descending => other.partial_cmp(&one).unwrap(),
                (Some(one), Some(other)) => one.partial_cmp(&other).unwrap(),
            };
            place.then_with(|| one["id"].as_str().cmp(&other["id"].as_str()))
        });
        let rows = rows.iter().map(|one| one["id"].as_str().unwrap());
        rows.map(str::to_owned).collect()
    }

    fn fits(&self, one: &Value, field: &Value, operator: &str, with: &Value) -> bool {
        let all = self.says(one, field["field"].as_str().unwrap());
        let phone = field["type"] == "phone" || field["of"] == "phones";
        let day = |one: &Value| one.as_str().unwrap()[..10].to_owned();
        let ago = || &self.days[&with.as_i64().unwrap()];
        let any = |fits: &dyn Fn(&Value) -> bool| all.iter().any(fits);
        match operator {
            "contains" if phone => any(&|one| digits(one).contains(&digits(with))),
            "contains" => any(&|one| {
                let with = with.as_str().unwrap().to_lowercase();
                one.as_str().unwrap().to_lowercase().contains(&with)
            }),
            "is" => any(&|one| one == with || is_among(one, with)),
            "is_not" => !any(&|one| one == with || is_among(one, with)),
            "more_than" if field["type"] == "money" => any(&|one| total(one) > amount(with)),
            "less_than" if field["type"] == "money" => any(&|one| total(one) < amount(with)),
            "more_than" if field["type"] == "days" => {
                any(&|one| one["days"].as_f64() > with.as_f64())
            }
            "less_than" if field["type"] == "days" => {
                any(&|one| one["days"].as_f64() < with.as_f64())
            }
            "more_than" => any(&|one| one.as_f64() > with.as_f64()),
            "less_than" => any(&|one| one.as_f64() < with.as_f64()),
            "before" => any(&|one| day(one) < day(with)),
            "after" => any(&|one| day(one) > day(with)),
            "in_last" => any(&|one| day(one) >= *ago() && day(one) <= self.days[&0]),
            "in_next" => {
                let last = &self.days[&-with.as_i64().unwrap()];
                any(&|one| day(one) >= self.days[&0] && day(one) <= *last)
            }
            "more_than_ago" => any(&|one| day(one) < *ago()),
            "more_than_away" => any(&|one| day(one) > self.days[&-with.as_i64().unwrap()]),
            "during" => {
                let (first, last) = &self.periods[with.as_str().unwrap()];
                any(&|one| (first..=last).contains(&&day(one)))
            }
            "empty" => all.is_empty(),
            "filled" => !all.is_empty(),
            _ => panic!("{operator} is new"),
        }
    }

    /// Something to compare with that some have and others do not.
    fn examples(&self, field: &Value, operator: &str) -> Vec<Value> {
        let name = field["field"].as_str().unwrap();
        let mut said: Vec<_> = self
            .records
            .iter()
            .flat_map(|one| self.says(one, name))
            .collect();
        said.sort_by_key(ToString::to_string);
        said.dedup();
        let said = [said.first(), said.get(said.len() / 2)]
            .into_iter()
            .flatten();
        match operator {
            "empty" | "filled" => vec![Value::Null],
            "in_last" | "in_next" | "more_than_ago" | "more_than_away" => vec![1.into(), 30.into()],
            "during" => {
                let ahead = texts(&field["operators"]).contains(&"in_next");
                let all = self.periods.iter();
                let all = all.filter(|(_, (first, _))| ahead || *first <= self.days[&0]);
                all.map(|(called, _)| json!(called)).collect()
            }
            "is" | "is_not" => {
                let mut all: Vec<_> = said.cloned().collect();
                all.push(json!(all));
                all.retain(|one| *one != json!([]));
                all
            }
            "contains" => said
                .map(|one| {
                    let text = one.as_str().unwrap();
                    json!(
                        text[text.len() / 3..]
                            .lines()
                            .last()
                            .unwrap()
                            .to_uppercase()
                    )
                })
                .collect(),
            "before" | "after" => said.map(|one| json!(one.as_str().unwrap()[..10])).collect(),
            _ if field["type"] == "money" => said.map(|one| one["total"].clone()).collect(),
            _ if field["type"] == "days" => said.map(|one| one["days"].clone()).collect(),
            _ => said.cloned().collect(),
        }
    }
}

/// An exact text as a number, which is near enough for these.
fn amount(text: &Value) -> f64 {
    text.as_str().unwrap().parse().unwrap()
}

/// All of a value in money.
fn total(value: &Value) -> f64 {
    amount(&value["total"])
}

fn text(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn is_among(one: &Value, all: &Value) -> bool {
    all.as_array().is_some_and(|all| all.contains(one))
}

fn digits(value: &Value) -> String {
    let text = value.as_str().unwrap().chars();
    text.filter(char::is_ascii_digit).collect()
}

/// Each field behind what its links say.
fn with_parts(fields: Vec<Value>) -> Vec<Value> {
    let all = fields.into_iter().flat_map(|mut field| {
        let mut all = match field["parts"].take() {
            Value::Array(parts) => parts,
            _ => Vec::new(),
        };
        for part in &mut all {
            let is = if part["options"].is_array() {
                "choice"
            } else {
                "text"
            };
            part["type"] = is.into();
        }
        all.push(field);
        all
    });
    all.collect()
}

/// Give this workspace one field of each type for each kind. Nobody can add one yet.
async fn add_fields(office: &Office) {
    sqlx::query!(
        "WITH fields AS (INSERT INTO record_fields (workspace_id, kind, key, name, type, place)
            SELECT $1, kind, 'own.' || kind || '_' || type, type, type, place
            FROM unnest(ARRAY['contact', 'company', 'deal']) kind, unnest(ARRAY['choice', 'number', 'money',
                'date', 'person', 'text']) WITH ORDINALITY own (type, place))
        INSERT INTO record_options (workspace_id, list, name, colour, place)
        SELECT $1, kind || '.own.' || kind || '_choice', name, 'amber', place
        FROM unnest(ARRAY['contact', 'company', 'deal']) kind,
            unnest(ARRAY['Silver', 'Gold']) WITH ORDINALITY own (name, place)",
        office.business.workspace,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
}

/// Let whoever is there have come on different days.
async fn spread(office: &Office) {
    sqlx::query!(
        "WITH moments AS (SELECT id, date_trunc('day', now()) + interval '1 hour'
                - (get_byte(uuid_send(id), 15) % 60) * interval '1 day' AS moment
            FROM (SELECT id FROM contacts WHERE workspace_id = $1
                UNION ALL SELECT id FROM companies WHERE workspace_id = $1
                UNION ALL SELECT id FROM deals WHERE workspace_id = $1) every),
        done AS (UPDATE contacts c SET created_at = m.moment FROM moments m
            WHERE c.workspace_id = $1 AND c.id = m.id),
        sold AS (UPDATE deals d SET created_at = m.moment FROM moments m
            WHERE d.workspace_id = $1 AND d.id = m.id),
        entered AS (UPDATE deal_stays s SET entered_at = m.moment + s.number * interval '1 day'
            FROM moments m WHERE s.workspace_id = $1 AND s.deal_id = m.id)
        UPDATE companies c SET created_at = m.moment FROM moments m
        WHERE c.workspace_id = $1 AND c.id = m.id",
        office.business.workspace,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
}

async fn read(office: &Office, ids: &[Value]) -> Vec<Value> {
    let owner = &office.business.owner;
    let asked = json!({ "ids": ids, "worth": true });
    let read = office.ok(owner, "records/read", asked).await;
    read["records"].as_array().unwrap().clone()
}

/// The IDs of the options of each field, such as `deal.stage`.
async fn options(office: &Office) -> HashMap<String, Vec<Value>> {
    let mut options = HashMap::new();
    for kind in ["contact", "company", "deal"] {
        for field in with_parts(fields(office, kind).await) {
            let ids = field["options"].as_array().into_iter().flatten();
            let ids: Vec<_> = ids.map(|one| one["id"].clone()).collect();
            options.insert(format!("{kind}.{}", field["field"].as_str().unwrap()), ids);
        }
    }
    options
}

/// The values of both, without the empty ones.
fn both(mut one: Value, team: Value) -> Value {
    let (all, Value::Object(more)) = (one.as_object_mut().unwrap(), team) else {
        panic!("Both are fields by their name");
    };
    all.extend(more);
    all.retain(|_, value| !value.is_null());
    one
}

/// An amount once, one for each month, and both.
fn money(at: usize) -> Value {
    match at % 3 {
        0 => json!({ "once": (at * 70 % 900).to_string() }),
        1 => json!({ "monthly": "83.333333", "months": at % 5 + 1 }),
        _ => json!({ "once": "9.50", "monthly": at.to_string(), "months": 12 }),
    }
}

async fn days(office: &Office) -> Vec<String> {
    let days = sqlx::query_scalar!(
        r#"SELECT (current_date + by)::text AS "day!"
        FROM unnest(ARRAY[0, 1, 2, -1, 30, 31, 7, -30, 95, -95, 366, -366]) by"#
    );
    days.fetch_all(office.db.pool().unwrap()).await.unwrap()
}

/// Lose two that were open, and open two that were lost. Only such deals say where they were lost,
/// and that they were lost before.
async fn lose_and_open(office: &Office, deals: &[Value], options: &HashMap<String, Vec<Value>>) {
    let mut lost = Vec::new();
    for deal in read(office, &[deals[0].clone(), deals[2].clone()]).await {
        let edit =
            |field: &str, want: &Value| json!({ "field": field, "saw": deal[field], "want": want });
        let edits = [
            edit("stage", options["deal.stage"].last().unwrap()),
            edit("lost_because", &options["deal.lost_because"][0]),
        ];
        lost.push(json!({ "kind": "deal", "id": deal["id"], "edit": edits }));
    }
    for deal in read(office, &[deals[5].clone(), deals[17].clone()]).await {
        let want = &options["deal.stage"][1];
        let edit = json!({ "field": "stage", "saw": deal["stage"], "want": want });
        lost.push(json!({ "kind": "deal", "id": deal["id"], "edit": [edit] }));
    }
    office.save(&office.business.owner, json!(lost)).await;
}

/// One that several work at goes to the trash, and whoever is new came on different days.
async fn leave(office: &Office, companies: &[Value], contacts: &[Value], deals: &[Value]) {
    let mut gone = vec![
        trash("company", &companies[2]),
        trash("contact", &contacts[7]),
    ];
    gone.push(trash("contact", &contacts[8]));
    gone.push(trash("deal", &deals[3]));
    office.save(&office.business.owner, json!(gone)).await;
    spread(office).await;
}

/// Every kind, a company in the trash, values that are equal and records that say little.
async fn fill(office: &Office) -> HashMap<&'static str, Vec<Value>> {
    let Business { owner, admin, .. } = &office.business;
    add_fields(office).await;
    let options = options(office).await;
    let words = ["Lind", "berg", "Holm", "Aster", "quill", "Moss"];
    // Every field is empty for some of them.
    let every = |at: usize, of: usize, value: Value| {
        if at % of == 1 { Value::Null } else { value }
    };
    let choose = |field: &str, at: usize, of: usize| {
        let ids = options.get(field).filter(|ids| !ids.is_empty()).unwrap();
        every(at, of, ids[at % ids.len()].clone())
    };
    // Around the edges of what comes, and in most periods.
    let days = days(office).await;
    let today = days[0].clone();
    let (ahead, ago): (Vec<_>, Vec<_>) = days.iter().cloned().partition(|day| *day > today);
    let people = [json!(owner.account), json!(admin.account)];
    let team = |kind: &str, at: usize| {
        json!({
            (format!("own.{kind}_choice")): choose(&format!("{kind}.own.{kind}_choice"), at, 3),
            (format!("own.{kind}_number")): every(at, 4, json!(at.wrapping_mul(7) % 11)),
            (format!("own.{kind}_money")): every(at, 4, money(at + 1)),
            (format!("own.{kind}_date")): every(at, 5, json!(days[at % days.len()])),
            (format!("own.{kind}_person")): every(at, 3, people[at % 2].clone()),
            (format!("own.{kind}_text")): every(at, 4, json!(format!("size {}", at % 5))),
            "source": choose(&format!("{kind}.source"), at, 4),
            "owner": every(at, 4, people[(at / 2) % 2].clone()),
            "location": every(at, 3, json!(words[at % 6])),
        })
    };
    let companies = (0..14).map(|at| {
        let own = json!({
            "name": format!("{} {}", words[at % 6], at / 4),
            "status": choose("company.status", at, 99),
            "description": every(at, 3, json!(format!("about\n{}", words[(at + 2) % 6]))),
            "website": every(at, 3, json!(format!("https://site{at}.example/"))),
            "domains": every(at, 4, json!([format!("z{at}.example"), format!("b{at}.example")])),
            "industry": choose("company.industry", at, 3),
            "employees": every(at, 4, json!(at.wrapping_mul(13) % 90)),
            "emails": every(at, 3, json!([format!("Info@c{at}.example")])),
            "phones": every(at, 5, json!([format!("+420 601 000 0{:02}", 30 - at)])),
            "linkedin": every(at, 4, json!(format!("linkedin.com/company/c{at}"))),
        });
        new("company", &both(own, team("company", at)))
    });
    let companies = ids(&office.save(owner, companies.collect()).await);
    let contacts = (0..40).map(|at| {
        let at_work = |at: usize| json!({ "id": companies[at % 14], "job_title": every(at, 3, json!(words[at % 5])) });
        let own = json!({
            "first_name": every(at, 6, json!(words[at % 5])),
            "last_name": every(at, 4, json!(words[(at / 3) % 6])),
            "emails": every(at + 2, 5, json!([format!("P{at}@home.example"), format!("a{at}@work.example")])),
            "phones": every(at, 3, json!([format!("+420 777 000 {:03}", 400 - at)])),
            "linkedin": every(at, 4, json!(format!("linkedin.com/in/p{at}"))),
            "companies": match at % 4 {
                0 => json!([]),
                1 => json!([at_work(at)]),
                _ => json!([at_work(at), at_work(at + 5)]),
            },
            "status": choose("contact.status", at / 2, 99),
        });
        new("contact", &both(own, team("contact", at)))
    });
    let contacts = ids(&office.save(owner, contacts.collect()).await);
    let deals = (0..30).map(|at| {
        let with = |at: usize| json!({ "id": contacts[at % 13], "role": choose("deal.contacts.role", at, 3) });
        // The last two stages are Won and Lost.
        let (is_open, is_lost) = (at % 6 < 4, at % 6 == 5);
        let only = |fits: bool, value: Value| if fits { value } else { Value::Null };
        let own = json!({
            "name": format!("{} {}", words[(at / 2) % 6], at % 5),
            "stage": choose("deal.stage", at % 6, 99),
            "value": every(at, 4, money(at)),
            "expected_close": every(at, 3, json!(days[at % days.len()])),
            "paused_until": only(is_open, every(at, 4, json!(ahead[at % ahead.len()]))),
            "lost_because": only(is_lost, options["deal.lost_because"][at / 6].clone()),
            "lost_note": only(is_lost, every(at, 5, json!(format!("because\n{}", words[at / 6])))),
            "try_again_on": only(is_lost, every(at, 4, json!(days[at / 6]))),
            "closed": only(!is_open, json!(ago[(at / 6 + at) % ago.len()])),
            "type": choose("deal.type", at, 4),
            // It is about somebody.
            "company": every(if at % 4 == 0 { 0 } else { at }, 3, json!({ "id": companies[at % 14] })),
            "contacts": if at % 4 == 0 { json!([]) } else { json!([with(at + 6), with(at)]) },
        });
        let mut team = team("deal", at);
        team.as_object_mut().unwrap().remove("location");
        new("deal", &both(own, team))
    });
    let deals = ids(&office.save(owner, deals.collect()).await);
    lose_and_open(office, &deals, &options).await;
    leave(office, &companies, &contacts, &deals).await;
    let mut all = HashMap::from([
        ("contact", read(office, &contacts).await),
        ("company", read(office, &companies).await),
        ("deal", read(office, &deals).await),
    ]);
    for records in all.values_mut() {
        records.retain(|one| one["trashed_at"].is_null());
    }
    all
}

/// Give some deals one task each. The independent list compares the day
/// we supplied, even though the actual field is a link to the task.
async fn steps(office: &Office, deals: &mut [Value]) {
    let mut tasks = Vec::new();
    for (at, deal) in deals.iter_mut().enumerate().step_by(2) {
        let due = format!("2028-03-{:02}", 1 + at % 19);
        tasks.push(json!({"kind":"task","add":{"title":"Call","due":due,
            "about":[{"kind":"deal","id":deal["id"]}]}}));
        if deal["closed"].is_null() {
            deal["next_step"] = due.into();
        }
    }
    office.save(&office.business.owner, tasks.into()).await;
}

/// Each field together with the next one, and with a condition that has to hold beside them.
async fn one_of_two_is_enough(office: &Office, kind: &str, known: &Known, all: &[Value]) {
    let owner = &office.business.owner;
    let source = all.iter().find(|field| field["field"] == "source").unwrap();
    let mut both = 0;
    // Of a field that nobody filled in there is nothing to ask for.
    let asked = all.iter().filter_map(|field| {
        let operator = (*texts(&field["operators"]).first()?).to_owned();
        let with = known.examples(field, &operator).pop()?;
        Some((field, operator, with))
    });
    let asked: Vec<_> = asked.collect();
    for two in asked.windows(2) {
        let any = two
            .iter()
            .map(|(field, is, with)| json!({ "field": field["field"], "is": is, "value": with }));
        let any: Vec<_> = any.collect();
        let list = json!({ "kind": kind, "any": any,
            "where": [{ "field": "source", "is": "filled" }] });
        let list = office.ok(owner, "records/ids", list).await;
        let fits = |one: &Value| {
            let mut two = two.iter();
            known.fits(one, source, "filled", &Value::Null)
                && two.any(|(field, is, with)| known.fits(one, field, is, with))
        };
        let expected = known.list(&all[0], false, fits);
        both += expected.len();
        assert_eq!(list["ids"], json!(expected), "{kind}: {any:?}");
    }
    assert!(both > 0);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn every_field_sorts_and_filters_every_kind() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let mut all = fill(&office).await;
    steps(&office, all.get_mut("deal").unwrap()).await;
    let pool = office.db.pool().unwrap();
    let people = sqlx::query!(r#"SELECT id::text AS "id!", name FROM accounts"#);
    let people = people.fetch_all(pool).await.unwrap().into_iter();
    let days = sqlx::query!(
        r#"SELECT ago::bigint AS "ago!", (current_date - ago)::text AS "day!"
        FROM unnest(ARRAY[-30, -1, 0, 1, 30]) ago"#
    );
    let days = days.fetch_all(pool).await.unwrap().into_iter();
    let days: HashMap<_, _> = days.map(|one| (one.ago, one.day)).collect();
    // As a calendar has them: the days that share a week or a month with one of that time.
    let periods = sqlx::query!(
        r#"SELECT which || ' ' || unit AS "called!", min(day)::date::text AS "first!",
            max(day)::date::text AS "last!"
        FROM (VALUES ('last', -1), ('this', 0), ('next', 1)) whiches (which, by),
            (VALUES ('week', '7 days', 'IYYYIW'), ('month', '1 month', 'YYYYMM'),
                ('quarter', '3 months', 'YYYYQ'), ('year', '1 year', 'YYYY')) units (unit, long, form),
            generate_series(current_date - 800, current_date + 800, '1 day') day
        WHERE to_char(day, form) = to_char(current_date + by * long::interval, form)
        GROUP BY which, unit UNION ALL SELECT 'today', current_date::text, current_date::text
        UNION ALL SELECT 'tomorrow', (current_date + 1)::text, (current_date + 1)::text"#
    );
    let periods = periods.fetch_all(pool).await.unwrap().into_iter();
    let periods: HashMap<_, _> = periods
        .map(|one| (one.called, (one.first, one.last)))
        .collect();
    let people: HashMap<_, _> = people.map(|one| (one.id, one.name)).collect();
    let live = all["company"].iter().chain(&all["contact"]);
    let live: HashMap<_, _> = live
        .map(|one| (one["id"].as_str().unwrap().to_owned(), one.clone()))
        .collect();
    let mut asked = 0;
    for (kind, records) in all {
        let known = Known {
            records,
            linked: live.clone(),
            people: people.clone(),
            days: days.clone(),
            periods: periods.clone(),
        };
        let mut all = vec![json!({ "field": "name", "type": "text",
            "operators": ["contains", "empty", "filled"] })];
        let own = with_parts(fields(&office, kind).await).into_iter();
        all.extend(own.filter(|field| field["field"] != "name"));
        for field in &all {
            for descending in [false, true] {
                let sort = json!({ "field": field["field"], "descending": descending });
                let list = json!({ "kind": kind, "sort": [sort] });
                let list = office.ok(owner, "records/ids", list).await;
                let expected = known.list(field, descending, |_| true);
                assert_eq!(list["ids"], json!(expected), "{kind}: {sort}");
                asked += 1;
            }
            // Something tells them apart, or the order above says nothing.
            let keys = known.records.iter().filter_map(|one| known.key(one, field));
            let keys: HashSet<_> = keys.map(|key| format!("{key:?}")).collect();
            let same = matches!(field["field"].as_str().unwrap(), "added_by" | "added_with");
            assert!(same || keys.len() > 1, "{field}: {keys:?}");
            for operator in texts(&field["operators"]) {
                let compares = !["empty", "filled"].contains(&operator);
                let ways = known.examples(field, operator).into_iter();
                let ways = ways.flat_map(|with| {
                    let or_empty = compares.then_some((with.clone(), true));
                    [Some((with, false)), or_empty].into_iter().flatten()
                });
                for (with, or_empty) in ways {
                    let only = json!([{ "field": field["field"], "is": operator, "value": with,
                        "or_empty": or_empty }]);
                    let list = json!({ "kind": kind, "where": only });
                    let list = office.ok(owner, "records/list", list).await;
                    let fits = |one: &Value| {
                        known.fits(one, field, operator, &with)
                            || or_empty && known.fits(one, field, "empty", &Value::Null)
                    };
                    let expected = known.list(&all[0], false, fits);
                    let rows = list["records"].as_array().unwrap().iter();
                    let rows: Vec<_> = rows.map(|one| one["id"].clone()).collect();
                    assert_eq!(json!(rows), json!(expected), "{kind}: {only}");
                    assert_eq!(list["count"], expected.len());
                    asked += 1;
                }
            }
        }
        one_of_two_is_enough(&office, kind, &known, &all).await;
    }
    assert!(asked > 250, "{asked}");
}
