//! What the API description says about every operation. There is no list of our own.
use std::collections::BTreeMap;

use serde_json::{Map, Value};
use url::Url;

use crate::meaning::ONCE;

/// The values of one command, each under the name of its field.
pub type Values = Map<String, Value>;

/// The values of one operation, each where it expects it.
#[derive(Debug, Default, PartialEq)]
pub struct Request {
    pub path: Vec<(String, String)>,
    pub query: Vec<(String, String)>,
    pub body: Option<Value>,
}

/// One operation of the API, and the command with its name.
pub struct Operation {
    pub id: String,
    /// What it does for a person, in one line.
    pub summary: String,
    /// The part of the app it belongs to.
    pub tag: String,
    pub method: String,
    /// With names in braces, as in `/api/workspaces/{workspace_id}/open`.
    pub path: String,
    pub fields: Vec<Field>,
    pub answers: BTreeMap<u16, Answer>,
}

pub struct Answer {
    pub description: String,
    pub has_body: bool,
}

/// One value the operation takes, and the option with its name.
pub struct Field {
    pub name: String,
    /// More than one for the ID of a workspace, which some bodies repeat from the address.
    pub places: Vec<Place>,
    pub kind: Kind,
    pub required: bool,
    pub about: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Place {
    Path,
    Query,
    Body,
    /// The body has no fields of its own, so it is given in one piece.
    WholeBody,
}

#[derive(Debug, PartialEq, Eq)]
pub enum Kind {
    Text,
    Choice(Vec<String>),
    Number,
    Flag,
    /// Nested values. Holds a sketch of what they look like.
    Json(String),
}

impl Operation {
    pub fn has(&self, name: &str) -> bool {
        self.fields.iter().any(|field| field.name == name)
    }

    /// The values where the operation expects them. Others are ignored.
    pub fn request(&self, values: &Values) -> Request {
        let mut request = Request::default();
        let mut body = Map::new();
        for field in &self.fields {
            let Some(value) = values.get(&field.name) else {
                continue;
            };
            for place in &field.places {
                let named = || (field.name.clone(), plain(value));
                match place {
                    Place::Path => request.path.push(named()),
                    Place::Query => request.query.push(named()),
                    Place::Body => {
                        body.insert(field.name.clone(), value.clone());
                    }
                    Place::WholeBody => request.body = Some(value.clone()),
                }
            }
        }
        let in_body = |field: &Field| field.places.contains(&Place::Body);
        if self.fields.iter().any(in_body) {
            request.body = Some(Value::Object(body));
        }
        request
    }

    /// Where a request goes at an instance that has this address.
    pub fn address(&self, instance: &Url, request: &Request) -> Url {
        let mut url = instance.clone();
        if let Ok(mut path) = url.path_segments_mut() {
            path.clear();
            for part in self.path.split('/').skip(1) {
                let value = request
                    .path
                    .iter()
                    .find(|(name, _)| part == format!("{{{name}}}"));
                path.push(value.map_or(part, |(_, value)| value));
            }
        }
        if !request.query.is_empty() {
            url.query_pairs_mut().extend_pairs(&request.query);
        }
        url
    }

    /// Whether the client names this one change, so that sending it again never does it twice.
    pub fn repeatable(&self) -> bool {
        ONCE.iter().any(|name| self.has(name))
    }

    pub fn reads(&self) -> bool {
        self.method == "GET"
    }
}

/// The option for a field, as in `--operation-id`.
pub fn option(name: &str) -> String {
    format!("--{}", name.replace('_', "-"))
}

/// A value as someone types it: text without quotes, and anything else as JSON.
pub fn plain(value: &Value) -> String {
    value
        .as_str()
        .map_or_else(|| value.to_string(), str::to_owned)
}

/// Every operation in an `OpenAPI` document, those of one part of the app together.
pub fn operations(document: &Value) -> Vec<Operation> {
    let mut all: Vec<_> = entries(&document["paths"])
        .flat_map(|(path, methods)| {
            entries(methods).filter_map(move |(method, operation)| {
                // A path can also hold what its methods share, which has no ID.
                let id = operation["operationId"].as_str()?;
                Some(Operation {
                    id: id.to_owned(),
                    summary: text(&operation["summary"]),
                    tag: text(&operation["tags"][0]),
                    method: method.to_uppercase(),
                    path: path.clone(),
                    fields: fields(document, operation),
                    answers: answers(operation),
                })
            })
        })
        .collect();
    all.sort_by(|a, b| (&a.tag, &a.path).cmp(&(&b.tag, &b.path)));
    all
}

fn fields(document: &Value, operation: &Value) -> Vec<Field> {
    let field = |name: &str, place, schema: &Value, required, about: &Value| Field {
        name: name.to_owned(),
        places: vec![place],
        kind: kind(document, schema),
        required,
        about: text(about),
    };
    let mut all: Vec<_> = items(&operation["parameters"])
        .filter_map(|parameter| {
            let place = match parameter["in"].as_str()? {
                "path" => Place::Path,
                "query" => Place::Query,
                _ => return None,
            };
            let required = parameter["required"] == true;
            let about = &parameter["description"];
            Some(field(
                parameter["name"].as_str()?,
                place,
                &parameter["schema"],
                required,
                about,
            ))
        })
        .collect();
    let body = &operation["requestBody"]["content"]["application/json"]["schema"];
    let object = resolve(document, body);
    if object["properties"].is_object() {
        for (name, schema) in entries(&object["properties"]) {
            if let Some(same) = all.iter_mut().find(|field| field.name == *name) {
                same.places.push(Place::Body);
                continue;
            }
            // What stands beside the only alternative describes it.
            let about = std::iter::once(schema)
                .chain(items(&schema["oneOf"]))
                .map(|schema| &schema["description"])
                .find(|about| about.is_string())
                .unwrap_or(&Value::Null);
            all.push(field(name, Place::Body, schema, needs(object, name), about));
        }
    } else if !body.is_null() {
        all.push(field(
            "body",
            Place::WholeBody,
            body,
            true,
            &object["description"],
        ));
    }
    all
}

fn answers(operation: &Value) -> BTreeMap<u16, Answer> {
    entries(&operation["responses"])
        .filter_map(|(status, answer)| {
            let described = Answer {
                description: text(&answer["description"]),
                has_body: answer["content"].is_object(),
            };
            Some((status.parse().ok()?, described))
        })
        .collect()
}

fn kind(document: &Value, schema: &Value) -> Kind {
    let schema = resolve(document, schema);
    if schema["enum"].is_array() {
        return Kind::Choice(items(&schema["enum"]).map(text).collect());
    }
    // Something that may be null is left out instead.
    let types = &schema["type"];
    let name = items(types)
        .chain([types])
        .find_map(|name| name.as_str().filter(|name| *name != "null"));
    match name {
        Some("string") => Kind::Text,
        Some("integer" | "number") => Kind::Number,
        Some("boolean") => Kind::Flag,
        _ => Kind::Json(sketch(document, schema, 0)),
    }
}

/// What a nested value looks like, as in `{"id": text, "note"?: text}`.
fn sketch(document: &Value, schema: &Value, depth: usize) -> String {
    let schema = resolve(document, schema);
    if depth > 6 {
        return "...".to_owned();
    }
    let inner = |schema| sketch(document, schema, depth + 1);
    if schema["enum"].is_array() {
        let choices: Vec<_> = items(&schema["enum"]).map(Value::to_string).collect();
        return choices.join(" or ");
    }
    if schema["oneOf"].is_array() {
        let choices: Vec<_> = items(&schema["oneOf"]).map(inner).collect();
        return choices.join(" or ");
    }
    if schema["properties"].is_object() {
        let fields: Vec<_> = entries(&schema["properties"])
            .map(|(name, value)| {
                let mark = if needs(schema, name) { "" } else { "?" };
                format!("\"{name}\"{mark}: {}", inner(value))
            })
            .collect();
        return format!("{{{}}}", fields.join(", "));
    }
    match schema["type"].as_str() {
        Some("array") => format!("[{}, ...]", inner(&schema["items"])),
        Some("object") => format!("{{\"...\": {}}}", inner(&schema["additionalProperties"])),
        Some("string") => "text".to_owned(),
        Some(name) => name.to_owned(),
        None => "any JSON".to_owned(),
    }
}

/// Follow a reference, and take the one alternative of something that may be null.
fn resolve<'a>(document: &'a Value, schema: &'a Value) -> &'a Value {
    if let Some(target) = schema["$ref"].as_str() {
        let found = document.pointer(target.trim_start_matches('#'));
        return resolve(document, found.unwrap_or(&Value::Null));
    }
    let mut present = items(&schema["oneOf"]).filter(|one| one["type"] != "null");
    match (present.next(), present.next()) {
        (Some(only), None) => resolve(document, only),
        _ => schema,
    }
}

fn needs(schema: &Value, name: &str) -> bool {
    items(&schema["required"]).any(|required| required == name)
}

fn entries(value: &Value) -> impl Iterator<Item = (&String, &Value)> {
    value.as_object().into_iter().flatten()
}

fn items(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn text(value: &Value) -> String {
    value.as_str().unwrap_or_default().to_owned()
}
