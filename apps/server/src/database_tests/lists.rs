//! The lists of contacts and companies in every order and with every filter, as a program asks the
//! routes for them.
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet};

use axum::http::StatusCode;
use serde_json::{Value, json};
use tokio::time::{Duration, Instant, sleep};

use super::records::Office;
use super::{Business, Person};
use crate::platform::count_again;

fn new(kind: &str, fields: &Value) -> Value {
    json!({ "kind": kind, "add": fields })
}

fn trash(kind: &str, id: &Value) -> Value {
    json!({ "kind": kind, "id": id, "trash": true })
}

fn texts(all: &Value) -> Vec<&str> {
    let all = all.as_array().unwrap().iter();
    all.map(|one| one.as_str().unwrap()).collect()
}

fn ids(saved: &Value) -> Vec<Value> {
    let records = saved["records"].as_array().unwrap().iter();
    records.map(|one| one["id"].clone()).collect()
}

/// The names in a list, which holds the same whichever way it is asked for.
async fn names(office: &Office, who: &Person, asked: Value) -> Vec<String> {
    let list = office.ok(who, "records/list", asked.clone()).await;
    let only = office.ok(who, "records/ids", asked).await;
    let rows = list["records"].as_array().unwrap();
    let there: Vec<_> = rows.iter().map(|one| one["id"].clone()).collect();
    assert_eq!(only["ids"], json!(there));
    assert_eq!(list["count"], rows.len());
    assert_eq!(list["depends_on"], only["depends_on"]);
    let called = rows.iter().map(|one| one["name"].as_str().unwrap());
    called.map(str::to_owned).collect()
}

/// What one place of an order compares by.
#[derive(Clone, Debug, PartialEq, PartialOrd)]
enum Key {
    Number(f64),
    Text(String),
}

/// Everything of a small office, to work a list out in the simplest way.
struct Known {
    records: Vec<Value>,
    companies: HashMap<String, Value>,
    people: HashMap<String, String>,
    /// The day today and before so many days.
    days: HashMap<i64, String>,
    /// The first and the last day of a period.
    periods: HashMap<String, (String, String)>,
}

impl Known {
    fn main<'a>(&'a self, one: &Value) -> Option<&'a Value> {
        self.companies.get(one["main_company"].as_str()?)
    }

    /// All that a record says here.
    fn says(&self, one: &Value, field: &str) -> Vec<Value> {
        let links = one["companies"].as_array().into_iter().flatten();
        let mut links = links.filter(|at| self.companies.contains_key(at["id"].as_str().unwrap()));
        let all = match field {
            "companies" => links.map(|at| at["id"].clone()).collect(),
            "companies.job_title" => links.map(|at| at["job_title"].clone()).collect(),
            "main_company" => {
                let main = links.find(|at| at["id"] == one["main_company"]);
                main.map(|at| at["id"].clone()).into_iter().collect()
            }
            "status" => vec![self.main(one).unwrap_or(one)["status"].clone()],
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
            "more_than" => any(&|one| one.as_f64() > with.as_f64()),
            "less_than" => any(&|one| one.as_f64() < with.as_f64()),
            "before" => any(&|one| day(one) < day(with)),
            "after" => any(&|one| day(one) > day(with)),
            "in_last" => any(&|one| day(one) >= *ago() && day(one) <= self.days[&0]),
            "more_than_ago" => any(&|one| day(one) < *ago()),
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
            "in_last" | "more_than_ago" => vec![1.into(), 30.into()],
            "during" => self.periods.keys().map(|one| json!(one)).collect(),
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
            _ => said.cloned().collect(),
        }
    }
}

fn is_among(one: &Value, all: &Value) -> bool {
    all.as_array().is_some_and(|all| all.contains(one))
}

fn digits(value: &Value) -> String {
    let text = value.as_str().unwrap().chars();
    text.filter(char::is_ascii_digit).collect()
}

/// Give this workspace one field of each type for each kind. Nobody can add one yet.
async fn add_fields(office: &Office) {
    sqlx::query!(
        "WITH fields AS (INSERT INTO record_fields (workspace_id, kind, key, name, type, place)
            SELECT $1, kind, 'own.' || type, type, type, place
            FROM unnest(ARRAY['contact', 'company']) kind, unnest(ARRAY['choice', 'number', 'date',
                'person', 'text']) WITH ORDINALITY own (type, place))
        INSERT INTO record_options (workspace_id, list, name, colour, place)
        SELECT $1, kind || '.own.choice', name, 'amber', place
        FROM unnest(ARRAY['contact', 'company']) kind,
            unnest(ARRAY['Silver', 'Gold']) WITH ORDINALITY own (name, place)",
        office.business.workspace,
    )
    .execute(office.db.pool().unwrap())
    .await
    .unwrap();
}

async fn fields(office: &Office, kind: &str) -> Vec<Value> {
    let asked = json!({ "kind": kind });
    let told = office.ok(&office.business.owner, "records/fields", asked);
    told.await["fields"].as_array().unwrap().clone()
}

/// Let whoever is there have come on different days.
async fn spread(office: &Office) {
    sqlx::query!(
        "WITH moments AS (SELECT id, date_trunc('day', now()) + interval '1 hour'
                - (get_byte(uuid_send(id), 15) % 60) * interval '1 day' AS moment
            FROM (SELECT id FROM contacts WHERE workspace_id = $1
                UNION ALL SELECT id FROM companies WHERE workspace_id = $1) every),
        done AS (UPDATE contacts c SET created_at = m.moment FROM moments m
            WHERE c.workspace_id = $1 AND c.id = m.id)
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
    let asked = json!({ "ids": ids });
    let read = office.ok(owner, "records/read", asked).await;
    read["records"].as_array().unwrap().clone()
}

/// Two kinds, a company in the trash, values that are equal and records that say little.
async fn fill(office: &Office) -> HashMap<&'static str, Vec<Value>> {
    let Business { owner, admin, .. } = &office.business;
    add_fields(office).await;
    let mut options = HashMap::new();
    for kind in ["contact", "company"] {
        for field in fields(office, kind).await {
            let ids = field["options"].as_array().into_iter().flatten();
            let ids: Vec<_> = ids.map(|one| one["id"].clone()).collect();
            options.insert(format!("{kind}.{}", field["field"].as_str().unwrap()), ids);
        }
    }
    let words = ["Lind", "berg", "Holm", "Aster", "quill", "Moss"];
    // Every field is empty for some of them.
    let every = |at: usize, of: usize, value: Value| {
        if at % of == 1 { Value::Null } else { value }
    };
    let choose = |field: &str, at: usize, of: usize| {
        let ids = options.get(field).filter(|ids| !ids.is_empty()).unwrap();
        every(at, of, ids[at % ids.len()].clone())
    };
    let people = [json!(owner.account), json!(admin.account)];
    let team = |kind: &str, at: usize| {
        json!({
            "own.choice": choose(&format!("{kind}.own.choice"), at, 3),
            "own.number": every(at, 4, json!(at.wrapping_mul(7) % 11)),
            "own.date": every(at, 5, json!(format!("20{}-0{}-11", 24 + at % 4, 1 + at % 9))),
            "own.person": every(at, 3, people[at % 2].clone()),
            "own.text": every(at, 4, json!(format!("size {}", at % 5))),
            "source": choose(&format!("{kind}.source"), at, 4),
            "owner": every(at, 4, people[(at / 2) % 2].clone()),
            "location": every(at, 3, json!(words[at % 6])),
        })
    };
    let both = |mut one: Value, team: Value| {
        let more = team.as_object().unwrap().clone();
        one.as_object_mut().unwrap().extend(more);
        one.as_object_mut()
            .unwrap()
            .retain(|_, value| !value.is_null());
        one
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
    // One that several work at goes to the trash, and whoever is new came on different days.
    let mut gone = vec![
        trash("company", &companies[2]),
        trash("contact", &contacts[7]),
    ];
    gone.push(trash("contact", &contacts[8]));
    office.save(owner, json!(gone)).await;
    spread(office).await;
    let mut all = HashMap::from([
        ("contact", read(office, &contacts).await),
        ("company", read(office, &companies).await),
    ]);
    for records in all.values_mut() {
        records.retain(|one| one["trashed_at"].is_null());
    }
    all
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn every_field_sorts_and_filters_both_kinds() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let all = fill(&office).await;
    let pool = office.db.pool().unwrap();
    let people = sqlx::query!(r#"SELECT id::text AS "id!", name FROM accounts"#);
    let people = people.fetch_all(pool).await.unwrap().into_iter();
    let days = sqlx::query!(
        r#"SELECT ago::bigint AS "ago!", (current_date - ago)::text AS "day!"
        FROM unnest(ARRAY[0, 1, 30]) ago"#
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
        GROUP BY which, unit UNION ALL SELECT 'today', current_date::text, current_date::text"#
    );
    let periods = periods.fetch_all(pool).await.unwrap().into_iter();
    let periods: HashMap<_, _> = periods
        .map(|one| (one.called, (one.first, one.last)))
        .collect();
    let people: HashMap<_, _> = people.map(|one| (one.id, one.name)).collect();
    let live = all["company"].iter();
    let live: HashMap<_, _> = live
        .map(|one| (one["id"].as_str().unwrap().to_owned(), one.clone()))
        .collect();
    let mut asked = 0;
    for (kind, records) in all {
        let known = Known {
            records,
            companies: live.clone(),
            people: people.clone(),
            days: days.clone(),
            periods: periods.clone(),
        };
        let mut all = vec![json!({ "field": "name", "type": "text",
            "operators": ["contains", "empty", "filled"] })];
        for mut field in fields(&office, kind).await {
            let parts = field.as_object_mut().unwrap().remove("parts");
            for mut part in parts
                .into_iter()
                .flat_map(|all| all.as_array().unwrap().clone())
            {
                part["type"] = "text".into();
                all.push(part);
            }
            if field["field"] != "name" {
                all.push(field);
            }
        }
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
    }
    assert!(asked > 250, "{asked}");
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_cursor_misses_and_repeats_nothing_while_others_work() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let places = ["Brno", "Oslo", "Turin"];
    let contacts = (0..230).map(|at: usize| {
        let mut one = json!({ "first_name": format!("Mo {at}") });
        if !at.is_multiple_of(4) {
            one["location"] = places[at % 3].into();
        }
        new("contact", &one)
    });
    let there = ids(&office.save(owner, contacts.collect()).await);
    for descending in [false, true] {
        let sort = json!({ "field": "location", "descending": descending });
        let whole = json!({ "kind": "contact", "sort": [sort] });
        let whole = office.ok(owner, "records/ids", whole).await["ids"].clone();
        let (mut seen, mut cursor, mut came, mut gone) = (Vec::new(), Value::Null, 0, Vec::new());
        loop {
            let asked = json!({ "kind": "contact", "sort": [sort], "cursor": cursor });
            let mut page = office.ok(owner, "records/list", asked).await;
            let rows = page["records"].as_array().unwrap();
            seen.extend(rows.iter().map(|one| one["id"].clone()));
            cursor = page["next"].take();
            if cursor.is_null() {
                break;
            }
            // The last one that was read goes, with the next one, and others come everywhere.
            let next = whole
                .as_array()
                .unwrap()
                .iter()
                .find(|id| !seen.contains(id));
            let next = next.unwrap().clone();
            let last = seen.last().unwrap();
            let mut change = vec![trash("contact", last), trash("contact", &next)];
            gone.push(next);
            for place in ["Aarhus", "Oslo", "Zagreb"] {
                change.push(new(
                    "contact",
                    &json!({ "first_name": "New", "location": place }),
                ));
            }
            change.push(new("contact", &json!({ "first_name": "New" })));
            office.save(owner, json!(change)).await;
            came += 4;
        }
        let once: HashSet<_> = seen.iter().map(ToString::to_string).collect();
        assert_eq!(once.len(), seen.len(), "Nobody comes twice");
        // Whoever was there from the beginning comes in the order that it had then.
        let whole = whole
            .as_array()
            .unwrap()
            .iter()
            .filter(|id| !gone.contains(id));
        let old = seen.iter().filter(|id| whole.clone().any(|one| one == *id));
        assert_eq!(old.collect::<Vec<_>>(), whole.clone().collect::<Vec<_>>());
        assert!(came > 0 && !gone.is_empty() && there.len() == 230);
    }

    // A place in one order is none in another.
    let asked = json!({ "kind": "contact", "sort": [{ "field": "location" }] });
    let next = office.ok(owner, "records/list", asked).await["next"].clone();
    for sort in [
        json!({ "field": "location", "descending": true }),
        json!({ "field": "name" }),
        Value::Null,
    ] {
        let asked = json!({ "kind": "contact", "sort": [sort], "cursor": next });
        let (status, _) = office.post(owner, "records/list", asked).await;
        assert_eq!(status, StatusCode::BAD_REQUEST, "{sort}");
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_is_in_the_order_of_several_fields() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let places = [None, Some("Brno"), Some("Oslo")];
    let contacts = (0..130).map(|at: usize| {
        let mut one = json!({ "first_name": format!("Mo {:03}", at / 2),
            "last_name": format!("Berg {}", at % 7) });
        if let Some(place) = places[at % 3] {
            one["location"] = place.into();
        }
        new("contact", &one)
    });
    office.save(owner, contacts.collect()).await;
    let sort = json!([{ "field": "location", "descending": true }, { "field": "last_name" },
        { "field": "first_name", "descending": true }]);
    let (mut seen, mut cursor) = (Vec::new(), Value::Null);
    loop {
        let asked = json!({ "kind": "contact", "sort": sort, "cursor": cursor });
        let mut page = office.ok(owner, "records/list", asked).await;
        seen.extend(page["records"].as_array().unwrap().clone());
        cursor = page["next"].take();
        if cursor.is_null() {
            break;
        }
    }
    let key = |one: &Value| {
        let text = |field: &str| one[field].as_str().unwrap_or_default().to_owned();
        // Oslo, Brno, and nothing comes last in both directions.
        (
            std::cmp::Reverse(text("location")),
            text("last_name"),
            std::cmp::Reverse(text("first_name")),
        )
    };
    assert_eq!(seen.len(), 130);
    assert!(seen.is_sorted_by_key(key));
    let whole = json!({ "kind": "contact", "sort": sort });
    let whole = office.ok(owner, "records/ids", whole).await["ids"].clone();
    let seen: Vec<_> = seen.iter().map(|one| one["id"].clone()).collect();
    assert_eq!(whole, json!(seen));
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_search_finds_what_people_remember() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let company = json!({ "name": "Müller Söhne", "domains": ["mueller-soehne.example"],
        "website": "https://www.soehne.example/team", "linkedin": "linkedin.com/company/soehne",
        "phones": ["+49 30 901820"] });
    let saved = office.save(owner, json!([new("company", &company)])).await;
    let at = &saved["records"][0]["id"];
    office
        .save(
            owner,
            json!([
                new(
                    "contact",
                    &json!({ "first_name": "Zoë", "last_name": "Čapková",
                    "emails": ["Zoe.C@home.example"], "phones": ["+420 777 123 456"],
                    "linkedin": "linkedin.com/in/zoe-c" })
                ),
                new(
                    "contact",
                    &json!({ "first_name": "Bo", "companies": [{ "id": at }] })
                ),
                new(
                    "contact",
                    &json!({ "first_name": "100%_\\ Jo", "companies": [] })
                ),
            ]),
        )
        .await;
    let finds = async |kind: &str, search: &str| {
        names(&office, owner, json!({ "kind": kind, "search": search })).await
    };
    let zoe = "Zoë Čapková";
    for (search, found) in [
        ("capkova", &[zoe][..]),
        ("ČAPKOVÁ zoe", &[zoe]),
        ("zo", &[zoe]),
        ("zoe.c@HOME.example", &[zoe]),
        ("777 123 456", &[zoe]),
        ("+420 777123456", &[zoe]),
        ("00420777123456", &[zoe]),
        ("(777) 123-456", &[zoe]),
        ("https://www.linkedin.com/in/zoe-c/", &[zoe]),
        ("muller", &["Bo"]),
        ("mueller-soehne.example", &["Bo"]),
        ("bo sohne", &["Bo"]),
        ("zoe sohne", &[]),
        ("%_\\", &["100%_\\ Jo"]),
        ("%", &["100%_\\ Jo"]),
        ("_", &["100%_\\ Jo"]),
        ("nobody", &[]),
        ("  ", &["100%_\\ Jo", "Bo", zoe]),
    ] {
        assert_eq!(finds("contact", search).await, found, "{search}");
    }
    for search in [
        "muller",
        "söhne",
        "MUELLER-soehne.example",
        "https://www.soehne.example/team",
        "901820",
        "linkedin.com/company/soehne",
    ] {
        assert_eq!(finds("company", search).await, ["Müller Söhne"], "{search}");
    }
    assert_eq!(finds("company", "zoe").await, [] as [&str; 0]);

    // A new name is found at once, and the old one is not.
    let rename = json!([{ "kind": "company", "id": at,
        "edit": [{ "field": "name", "saw": "Müller Söhne", "want": "Lind" }] }]);
    office.save(owner, rename).await;
    assert_eq!(finds("contact", "lind").await, ["Bo"]);
    assert_eq!(finds("contact", "muller").await, [] as [&str; 0]);
    // Nobody is found by a company that is in the trash.
    office.save(owner, json!([trash("company", at)])).await;
    assert_eq!(finds("contact", "lind").await, [] as [&str; 0]);
    assert_eq!(finds("company", "lind").await, [] as [&str; 0]);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_table_says_in_which_cells_something_stands() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let company = json!({ "name": "Prospéro Tools", "location": "Brno",
        "website": "https://tools.example", "employees": 1200 });
    let saved = office.save(owner, json!([new("company", &company)])).await;
    let at = &saved["records"][0]["id"];
    let people = json!([
        new(
            "contact",
            &json!({ "first_name": "Ada", "emails": ["ada@brno.example"],
                "phones": ["+420 777 123 456"],
                "companies": [{ "id": at, "job_title": "Head of Prospects" }] })
        ),
        new(
            "contact",
            &json!({ "first_name": "Bo", "location": "Brno", "companies": [] })
        ),
        new(
            "contact",
            &json!({ "first_name": "Cy", "companies": [], "owner": null })
        ),
    ]);
    let saved = office.save(owner, people).await;
    let [ada, bo, cy] = &ids(&saved)[..] else {
        panic!("{saved}")
    };
    let shown = json!([
        "name",
        "companies.job_title",
        "companies",
        "status",
        "emails",
        "phones",
        "location",
        "created_at",
        "owner"
    ]);
    let hits = async |search: &str, more: Value| {
        let mut asked = json!({ "kind": "contact", "search": search, "shown": shown });
        asked
            .as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        let found = office.ok(owner, "records/hits", asked).await;
        let all = found["hits"].as_array().unwrap().iter();
        let all: Vec<_> = all
            .map(|one| (one["id"].clone(), one["fields"].clone()))
            .collect();
        let cells = all.iter().map(|(_, at)| at.as_array().unwrap().len());
        assert_eq!(found["count"], cells.sum::<usize>(), "{search}");
        all
    };
    let one = |id: &Value, at: Value| (id.clone(), at);
    let added = office.read(owner, ada.as_str().unwrap()).await;
    let year = &added["created_at"].as_str().unwrap()[..4];
    for (search, found) in [
        // In a job title, in the name of a company and in the status, whatever its accents are.
        (
            "PROSPE",
            vec![
                one(ada, json!([1, 2, 3])),
                one(bo, json!([3])),
                one(cy, json!([3])),
            ],
        ),
        ("brno", vec![one(ada, json!([4])), one(bo, json!([6]))]),
        ("777 123", vec![one(ada, json!([5]))]),
        // All that was typed stands together in the cell.
        ("head prospects", vec![]),
        ("of prospects", vec![one(ada, json!([1]))]),
        ("%", vec![]),
        // A day is there as the cell has it, which is not the date for one that is near.
        (
            "today",
            vec![
                one(ada, json!([7])),
                one(bo, json!([7])),
                one(cy, json!([7])),
            ],
        ),
        (year, vec![]),
        ("owner", vec![one(ada, json!([8])), one(bo, json!([8]))]),
    ] {
        assert_eq!(hits(search, json!({})).await, found, "{search}");
    }
    let last_first = json!({ "sort": [{ "field": "name", "descending": true }] });
    let found = hits("brno", last_first).await;
    assert_eq!(found, [one(bo, json!([6])), one(ada, json!([4]))]);
    let only = json!({ "where": [{ "field": "owner", "is": "empty" }] });
    assert_eq!(hits("prospect", only).await, [one(cy, json!([3]))]);

    // Nothing is left of an accent by itself, so nothing says it.
    assert_eq!(hits("\u{301}", json!({})).await, []);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_table_can_show_only_the_rows_that_say_something() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let people = ["Ada", "Bo"].map(|name| {
        let emails = [format!("{}@brno.example", name.to_lowercase())];
        new(
            "contact",
            &json!({ "first_name": name, "emails": emails, "companies": [] }),
        )
    });
    office.save(owner, json!(people)).await;
    let rows = async |search: &str, shown: Value| {
        let asked = json!({ "kind": "contact", "search": search, "shown": shown });
        names(&office, owner, asked).await
    };
    assert_eq!(rows("prospect", json!(["status"])).await, ["Ada", "Bo"]);
    // Somebody whose address has it is no such row while the table does not show it.
    assert_eq!(rows("ada@brno", json!(["status"])).await, [] as [&str; 0]);
    assert_eq!(rows("ada@brno", json!(["status", "emails"])).await, ["Ada"]);
    assert_eq!(rows("prospect", json!([])).await, [] as [&str; 0]);

    // Every field can be asked, of both kinds, and an empty search is no question.
    for kind in ["contact", "company"] {
        let all = fields(&office, kind).await;
        let all: Vec<_> = all.iter().map(|one| one["field"].clone()).collect();
        for search in ["1 dec", "tools"] {
            let asked = json!({ "kind": kind, "search": search, "shown": all });
            office.ok(owner, "records/hits", asked).await;
        }
    }
    for (search, shown) in [
        (" ", json!(["name"])),
        ("a", json!([])),
        ("a", json!(["x"])),
    ] {
        let asked = json!({ "kind": "contact", "search": search, "shown": shown });
        let (status, _) = office.post(owner, "records/hits", asked).await;
        assert_eq!(status, StatusCode::BAD_REQUEST);
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_table_finds_what_people_read_in_a_cell() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let people = json!([
        // Without a name the address stands there, as somebody wrote it.
        new("contact", &json!({ "emails": ["Eva@Příklad.example"] })),
        new(
            "contact",
            &json!({ "first_name": "Ada", "linkedin": "https://www.linkedin.com/in/ada-h/" })
        ),
    ]);
    let saved = office.save(owner, people).await;
    let [eva, ada] = &ids(&saved)[..] else {
        panic!("{saved}")
    };
    let company = json!({ "name": "Tools", "employees": 1200, "domains": ["nářadí.example"] });
    let site = json!({ "name": "Site", "website": "http://workshop.example" });
    let companies = json!([new("company", &company), new("company", &site)]);
    let saved = office.save(owner, companies).await;
    let [tools, site] = &ids(&saved)[..] else {
        panic!("{saved}")
    };
    let db = office.db.pool().unwrap();
    for (id, ago) in [(eva, 40), (ada, 400)] {
        sqlx::query!(
            "UPDATE contacts SET created_at = ((statement_timestamp() AT TIME ZONE 'UTC')::date
                - $2::int + time '23:30') AT TIME ZONE 'UTC' WHERE id = $1",
            id.as_str().unwrap().parse::<uuid::Uuid>().unwrap(),
            ago,
        )
        .execute(db)
        .await
        .unwrap();
    }
    let on = async |ago: i32, format: &str| {
        sqlx::query_scalar!(
            r#"SELECT to_char((statement_timestamp() AT TIME ZONE 'UTC')::date - $1::int, $2) AS "day!""#,
            ago,
            format,
        )
        .fetch_one(db)
        .await
        .unwrap()
    };
    let hits = async |kind: &str, search: &str, zone: Value| {
        let shown = match kind {
            "contact" => json!(["name", "main_email", "linkedin", "created_at"]),
            _ => json!(["employees", "domains", "website"]),
        };
        let asked = json!({ "kind": kind, "search": search, "shown": shown, "time_zone": zone });
        let found = office.ok(owner, "records/hits", asked).await;
        let all = found["hits"].as_array().unwrap().iter();
        all.map(|one| (one["id"].clone(), one["fields"].clone()))
            .collect::<Vec<_>>()
    };
    let one = |id: &Value, at: Value| vec![(id.clone(), at)];
    for (search, found) in [
        ("priklad", one(eva, json!([0, 1]))),
        ("xn--", vec![]),
        ("com/in/ada", one(ada, json!([2]))),
        // No cell shows how a web address begins, or that one ends with a stroke.
        ("https", vec![]),
        ("www.", vec![]),
        ("ada-h/", vec![]),
        ("ada-h", one(ada, json!([2]))),
        (&on(400, "FMDD Mon YYYY").await, one(ada, json!([3]))),
        // The year is missing while it is clear.
        (&on(40, "FMDD Mon YYYY").await, vec![]),
        (&on(40, "FMDD Mon").await, one(eva, json!([3]))),
    ] {
        assert_eq!(
            hits("contact", search, json!("UTC")).await,
            found,
            "{search}"
        );
    }
    // Somewhere else it was the next day already.
    let next = on(39, "FMDD Mon").await;
    let there = hits("contact", &next, json!("Europe/Prague")).await;
    assert_eq!(there, one(eva, json!([3])));
    // The time zone of the workspace counts for one that nobody knows.
    assert_eq!(hits("contact", &next, json!("Mars/Base")).await, []);
    for (search, found) in [
        ("1,200", one(tools, json!([0]))),
        (",", vec![]),
        ("naradi", one(tools, json!([1]))),
        ("http:", vec![]),
        ("tp:", vec![]),
        ("workshop", one(site, json!([1, 2]))),
    ] {
        assert_eq!(
            hits("company", search, Value::Null).await,
            found,
            "{search}"
        );
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_says_what_it_depends_on_and_what_does_not_fit() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let filter = |field: &str| json!([{ "field": field, "is": "filled" }]);
    for (more, kinds) in [
        (json!({}), &["contact"][..]),
        (
            json!({ "sort": [{ "field": "owner" }], "where": filter("location") }),
            &["contact"],
        ),
        (
            json!({ "sort": [{ "field": "main_company" }] }),
            &["company", "contact"],
        ),
        (
            json!({ "sort": [{ "field": "status" }] }),
            &["company", "contact"],
        ),
        (
            json!({ "where": filter("companies.job_title") }),
            &["company", "contact"],
        ),
        (json!({ "search": "lind" }), &["company", "contact"]),
        (json!({ "kind": "company", "search": "lind" }), &["company"]),
    ] {
        let mut asked = json!({ "kind": "contact" });
        asked
            .as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        for path in ["records/list", "records/ids"] {
            let list = office.ok(owner, path, asked.clone()).await;
            assert_eq!(texts(&list["depends_on"]), kinds, "{asked}");
        }
    }

    let status = fields(&office, "contact").await;
    let status = status.iter().find(|one| one["field"] == "status").unwrap();
    let option = &status["options"][0]["id"];
    let condition = |field: &str, is: &str, value: Value| json!({ "where": [{ "field": field, "is": is, "value": value }] });
    let nowhere = "00000000-0000-4000-8000-000000000001";
    for wrong in [
        json!({ "sort": [{ "field": "shoe" }] }),
        json!({ "sort": [{ "field": "name; DROP TABLE contacts" }] }),
        json!({ "search": "x".repeat(201) }),
        condition("name) OR (true", "filled", Value::Null),
        condition("name", "more_than", 1.into()),
        condition("name", "contains", Value::Null),
        condition("name", "contains", "x".repeat(201).into()),
        condition("name", "filled", "yes".into()),
        condition("status", "is", "Customer".into()),
        condition("status", "is", nowhere.into()),
        condition("created_at", "before", "2026-02-30".into()),
        condition("created_at", "in_last", 0.into()),
        condition("created_at", "in_last", 36_501.into()),
        condition("created_at", "during", "this decade".into()),
        condition("status", "is", json!([])),
        condition("status", "is", json!([option, nowhere])),
        json!({ "where": [{ "field": "status", "is": "empty", "or_empty": true }] }),
        json!({ "where": vec![json!({ "field": "status", "is": "is", "value": option }); 21] }),
    ] {
        let mut asked = json!({ "kind": "contact" });
        asked
            .as_object_mut()
            .unwrap()
            .extend(wrong.as_object().unwrap().clone());
        for path in ["records/list", "records/ids"] {
            let (code, _) = office.post(owner, path, asked.clone()).await;
            assert_eq!(code, StatusCode::BAD_REQUEST, "{asked}");
        }
    }
    // Whatever somebody looks for is only a text.
    office
        .add(
            owner,
            json!({ "first_name": "Robert'); DROP TABLE contacts;--" }),
        )
        .await;
    for text in ["'); DROP TABLE contacts;--", "$1", "' OR '1'='1", "\u{0}"] {
        let asked = json!({ "kind": "contact", "search": text, "where": [
            { "field": "first_name", "is": "contains", "value": "'); DROP" }] });
        let found = names(&office, owner, asked).await;
        assert_eq!(
            found.len(),
            usize::from(text.len() > 12 || text == "\u{0}"),
            "{text}"
        );
    }
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_list_shows_nothing_of_another_workspace() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let there = Business::start(&office.db).await.owner;
    let lind = office
        .save(owner, json!([new("company", &json!({ "name": "Lind" }))]))
        .await;
    let (secret, id) = (json!({ "first_name": "Nora" }), &lind["records"][0]["id"]);
    office.add(owner, secret).await;
    for more in [
        json!({}),
        json!({ "search": "nora" }),
        json!({ "sort": [{ "field": "owner" }] }),
        json!({ "where": [{ "field": "status", "is": "filled" }] }),
        json!({ "trash": true }),
    ] {
        for kind in ["contact", "company"] {
            let mut asked = json!({ "kind": kind });
            asked
                .as_object_mut()
                .unwrap()
                .extend(more.as_object().unwrap().clone());
            assert_eq!(names(&office, &there, asked).await, [] as [&str; 0]);
        }
    }
    let asked = json!([{ "field": "companies", "is": "is_not", "value": id }]);
    let asked = json!({ "kind": "contact", "where": asked });
    assert_eq!(names(&office, &there, asked).await, [] as [&str; 0]);
    // The trash of their own has the last one first, and nothing else has it.
    let two = ["Ina", "Omar"].map(|name| new("contact", &json!({ "first_name": name })));
    let two = ids(&office.save(owner, json!(two)).await);
    for id in &two {
        office.save(owner, json!([trash("contact", id)])).await;
    }
    let asked = json!({ "kind": "contact", "trash": true });
    assert_eq!(names(&office, owner, asked).await, ["Omar", "Ina"]);
    let asked = json!({ "kind": "contact", "trash": true, "sort": [{ "field": "name" }] });
    assert_eq!(names(&office, owner, asked).await, ["Ina", "Omar"]);
    assert_eq!(
        names(&office, owner, json!({ "kind": "contact" })).await,
        ["Nora"]
    );
}

/// Their page then shows no main company and their own status, also if they have another company.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_company_in_the_trash_gives_a_contact_nothing() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let options = async |kind: &str| {
        let fields = fields(&office, kind).await;
        let status = fields.iter().find(|one| one["field"] == "status").unwrap();
        status["options"].clone()
    };
    let (own, theirs) = (options("contact").await, options("company").await);
    let company =
        |name: &str, status: &Value| new("company", &json!({ "name": name, "status": status }));
    let companies = json!([
        company("Aster", &theirs[2]["id"]),
        company("Zeta", &theirs[2]["id"])
    ]);
    let at = ids(&office.save(owner, companies).await);
    let contact = |name: &str, at: Value| {
        new(
            "contact",
            &json!({ "first_name": name, "status": own[0]["id"], "companies": at }),
        )
    };
    let both =
        json!([{ "id": at[0], "job_title": "Buyer" }, { "id": at[1], "job_title": "Owner" }]);
    let two = json!([
        contact("Nora", both),
        contact("Omar", json!([{ "id": at[1] }]))
    ]);
    office.save(owner, two).await;
    let only = async |field: &str, is: &str, value: &Value| {
        let only = json!([{ "field": field, "is": is, "value": value }]);
        names(&office, owner, json!({ "kind": "contact", "where": only })).await
    };
    let by = async |field: &str| {
        let sort = json!({ "field": field });
        names(&office, owner, json!({ "kind": "contact", "sort": [sort] })).await
    };
    let nobody = [] as [&str; 0];
    assert_eq!(by("main_company").await, ["Nora", "Omar"]);
    assert_eq!(
        only("status", "is", &theirs[2]["id"]).await,
        ["Nora", "Omar"]
    );

    office.save(owner, json!([trash("company", &at[0])])).await;
    // Whoever has no main company comes last, and the first option before the third.
    for field in ["main_company", "companies"] {
        assert_eq!(by(field).await, ["Omar", "Nora"], "{field}");
    }
    assert_eq!(by("status").await, ["Nora", "Omar"]);
    assert_eq!(only("status", "is", &own[0]["id"]).await, ["Nora"]);
    assert_eq!(only("status", "is", &theirs[2]["id"]).await, ["Omar"]);
    assert_eq!(only("main_company", "is", &at[0]).await, nobody);
    assert_eq!(only("main_company", "empty", &Value::Null).await, ["Nora"]);
    // The other company is still one of theirs.
    assert_eq!(only("companies", "is", &at[0]).await, nobody);
    assert_eq!(only("companies", "is", &at[1]).await, ["Nora", "Omar"]);
    assert_eq!(
        only("companies.job_title", "contains", &"buyer".into()).await,
        nobody
    );
    assert_eq!(
        only("companies.job_title", "contains", &"owner".into()).await,
        ["Nora"]
    );
}

/// A day begins in Prague one hour before it does in UTC, and two hours in summer.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_long_text_can_be_the_place_where_a_list_goes_on() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let long = "€".repeat(4900);
    let many = (0..51).map(|at| {
        json!({ "kind": "company", "add": {
            "name": format!("Company {at}"), "description": format!("{at} {long}") } })
    });
    office.save(owner, many.collect()).await;
    let order = json!({ "field": "description", "descending": false });
    let mut asked = json!({ "kind": "company", "sort": [order] });
    let first = office.ok(owner, "records/list", asked.clone()).await;
    asked["cursor"] = first["next"].clone();
    let rest = office.ok(owner, "records/list", asked).await;
    assert_eq!(rest["records"].as_array().unwrap().len(), 1);
}

#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn a_day_begins_in_the_time_zone_of_the_workspace() {
    let office = Office::open().await;
    let owner = &office.business.owner;
    let pool = office.db.pool().unwrap();
    let workspace = office.business.workspace;
    let prague = sqlx::query!(
        "UPDATE workspaces SET time_zone = 'Europe/Prague' WHERE id = $1",
        workspace,
    );
    prague.execute(pool).await.unwrap();
    for (name, moment) in [
        ("Winter before", "2026-01-14T22:59:59Z"),
        ("Winter first", "2026-01-14T23:00:00Z"),
        ("Winter last", "2026-01-15T22:59:59Z"),
        ("Winter next", "2026-01-15T23:00:00Z"),
        ("Summer before", "2026-07-14T21:59:59Z"),
        ("Summer first", "2026-07-14T22:00:00Z"),
        ("Summer last", "2026-07-15T21:59:59Z"),
        ("Summer next", "2026-07-15T22:00:00Z"),
    ] {
        let id = office.add(owner, json!({ "first_name": name })).await;
        let came = sqlx::query!(
            "UPDATE contacts SET created_at = $1::text::timestamptz WHERE id::text = $2",
            moment,
            id,
        );
        came.execute(pool).await.unwrap();
    }
    let sorted = json!({ "field": "created_at" });
    let found = async |season: &str, is: &str, day: &str| {
        let asked = json!({ "kind": "contact", "search": season, "sort": [sorted],
            "where": [{ "field": "created_at", "is": is, "value": day }] });
        names(&office, owner, asked).await
    };
    for (season, month) in [("Winter", "01"), ("Summer", "07")] {
        let day = format!("2026-{month}-15");
        let called = |when: &[&str]| -> Vec<_> {
            when.iter().map(|when| format!("{season} {when}")).collect()
        };
        assert_eq!(found(season, "before", &day).await, called(&["before"]));
        assert_eq!(found(season, "after", &day).await, called(&["next"]));
        let day = format!("2026-{month}-14");
        assert_eq!(
            found(season, "after", &day).await,
            called(&["first", "last", "next"])
        );
    }

    // Around the first moment of today and of the day after it.
    for (name, seconds) in [("Yesterday", -1), ("Today", 0), ("Tomorrow", 24 * 60 * 60)] {
        let id = office.add(owner, json!({ "first_name": name })).await;
        let came = sqlx::query!(
            "UPDATE contacts SET created_at = (date_trunc('day', now() AT TIME ZONE 'Europe/Prague')
                + $1::int * interval '1 second') AT TIME ZONE 'Europe/Prague' WHERE id::text = $2",
            seconds,
            id,
        );
        came.execute(pool).await.unwrap();
    }
    let since = async |is: &str| {
        let asked = json!({ "kind": "contact", "search": "day", "sort": [sorted],
            "where": [{ "field": "created_at", "is": is, "value": 1 }] });
        names(&office, owner, asked).await
    };
    assert_eq!(since("in_last").await, ["Yesterday", "Today"]);
    assert_eq!(since("more_than_ago").await, [] as [&str; 0]);
    assert_eq!(found("day", "during", "today").await, ["Today"]);
}

/// Until PostgreSQL has counted, it reads a workspace that was just filled as if it were empty.
#[tokio::test]
#[ignore = "needs PostgreSQL: just test-database"]
async fn postgresql_counts_again_soon_after_much_was_saved() {
    let office = Office::open().await;
    for batch in 0..4 {
        let new = |at| {
            json!({ "kind": "contact", "add": {
                "first_name": "Ann", "emails": [format!("{batch}-{at}@many.example")],
                "phones": [format!("+420 777 {batch:03} {at:03}")],
            } })
        };
        let many: Vec<_> = (0..500).map(new).collect();
        office.save(&office.business.owner, json!(many)).await;
    }
    let counting = tokio::spawn(count_again(office.db.clone()));
    let started = Instant::now();
    loop {
        let left = sqlx::query_scalar!(
            r#"SELECT relname::text AS "name!" FROM pg_stat_user_tables WHERE last_analyze IS NULL
                AND relname IN ('contacts', 'contact_companies', 'identities', 'phones',
                    'changed_records')"#
        )
        .fetch_all(office.db.pool().unwrap())
        .await
        .unwrap();
        if left.is_empty() {
            break;
        }
        let long = started.elapsed() > Duration::from_secs(30);
        assert!(!long, "Nobody counted {left:?}");
        sleep(Duration::from_millis(100)).await;
    }
    counting.abort();
}
