//! What a choice in a record can say, by the names that people read.
use std::collections::BTreeMap;

use serde_json::{Value, json};
use snowblocks_cli::{Outcome, Problem};

use super::Seed;

/// Everything that the choices of one workspace offer.
pub(super) struct Choices(BTreeMap<&'static str, Value>);

impl Choices {
    pub(super) async fn read(
        seed: &Seed<'_>,
        person: &'static str,
        workspace: &'static str,
    ) -> Result<Self, Outcome> {
        let mut all = BTreeMap::new();
        for kind in ["company", "contact", "deal"] {
            let within = seed.within(person, workspace).await?;
            let asked = json!({ "workspace": within, "kind": kind });
            let fields = seed.call("describeFields", Some(person), &asked).await?;
            all.insert(kind, fields);
        }
        Ok(Self(all))
    }

    /// The IDs that a field or a part of one offers, such as `contacts.role`, in their order.
    pub(super) fn all(&self, kind: &str, field: &str) -> Vec<Value> {
        self.offered(kind, field)
            .map(|one| one["id"].clone())
            .collect()
    }

    pub(super) fn id(&self, kind: &str, field: &str, name: &str) -> Result<Value, Outcome> {
        let found = self.offered(kind, field).find(|one| one["name"] == name);
        found.map(|one| one["id"].clone()).ok_or_else(|| {
            let message = format!("No {field} of a {kind} is called {name}.");
            let problem = Problem::new("seed_unfinished", message, "Correct the seed.");
            Outcome::Unknown(problem)
        })
    }

    fn offered<'a>(&'a self, kind: &str, field: &'a str) -> impl Iterator<Item = &'a Value> {
        let fields = self.0.get(kind).and_then(|all| all["fields"].as_array());
        let every = fields.into_iter().flatten().flat_map(|one| {
            let parts = one["parts"].as_array().into_iter().flatten();
            std::iter::once(one).chain(parts)
        });
        let these = every.filter(move |one| one["field"] == field);
        these.filter_map(|one| one["options"].as_array()).flatten()
    }
}
