//! The ready-made apps that people can add as a block. `catalog/README.md` describes the list,
//! which the web client reads too.
use std::sync::LazyLock;

use serde::Deserialize;

static CATALOG: LazyLock<Catalog> = LazyLock::new(|| {
    #[expect(clippy::expect_used, reason = "it is part of the program")]
    serde_json::from_str(include_str!("../../../catalog/apps.json")).expect("the list is valid")
});

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Catalog {
    jobs: Vec<Job>,
    apps: Vec<App>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Job {
    id: String,
    name: String,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct App {
    pub id: String,
    pub name: String,
    pub short: Option<String>,
    job: String,
    pub about: String,
    /// Other names that people search for.
    #[serde(default)]
    pub also: Vec<String>,
    /// Missing if a part of it has to be asked for.
    pub address: Option<String>,
    pub ask: Option<Ask>,
    /// A file in catalog/logos, which the web client shows.
    pub logo: String,
    #[serde(rename = "fit")]
    _fit: f64,
    offered: bool,
}

/// The part of an address that differs for each customer.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Ask {
    /// What the vendor calls it.
    pub label: String,
    pub placeholder: String,
    /// What follows it in the address.
    pub after: String,
    pub hint: String,
    /// People also run the app on a server of their own, which has any address.
    #[serde(default)]
    pub hosted: bool,
}

impl Catalog {
    /// The list of this version.
    pub fn today() -> &'static Self {
        &CATALOG
    }

    /// The apps that can be added, in the order in which people see them.
    pub fn offered(&self) -> impl Iterator<Item = &App> {
        self.apps.iter().filter(|app| app.offered)
    }

    /// The app with this ID, as long as a new block can stand for it.
    pub fn app(&self, id: &str) -> Option<&App> {
        self.offered().find(|app| app.id == id)
    }

    /// What people do with the app, such as CRM.
    pub fn job(&self, app: &App) -> &str {
        let job = self.jobs.iter().find(|job| job.id == app.job);
        job.map_or("", |job| &job.name)
    }

    /// The offered apps with all these words in their names, their job or what they do.
    pub fn search(&self, words: &str) -> Vec<&App> {
        let words = words.to_lowercase();
        let fits = |app: &&App| {
            let names = [&app.name, &app.about].into_iter();
            let mut text: Vec<&str> = names
                .chain(&app.short)
                .chain(&app.also)
                .map(|one| &**one)
                .collect();
            text.push(self.job(app));
            let text = text.join(" ").to_lowercase();
            words.split_whitespace().all(|word| text.contains(word))
        };
        self.offered().filter(fits).collect()
    }
}

impl Ask {
    /// The whole address from the part that someone typed. They may as well have pasted all of it,
    /// so what stands around the part is dropped first. Any other whole address has no such part.
    pub fn address(&self, typed: &str) -> Option<String> {
        let typed = typed.trim().to_lowercase();
        let pasted = typed.split_once("://").map(|(_, rest)| rest);
        let host = |text: &str| text.split('/').next().unwrap_or_default().to_owned();
        let part = host(pasted.unwrap_or(&typed));
        let part = match part.strip_suffix(&host(&self.after)) {
            Some(part) => part,
            None if pasted.is_some() => return None,
            None => &part,
        };
        let valid = !part.is_empty()
            && !part.starts_with('-')
            && !part.ends_with('-')
            && part
                .bytes()
                .all(|byte| matches!(byte, b'a'..=b'z' | b'0'..=b'9' | b'-'));
        valid.then(|| format!("https://{part}{}", self.after))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(words: &str) -> Vec<&'static str> {
        let found = Catalog::today().search(words);
        found.iter().map(|app| &*app.name).collect()
    }

    #[test]
    fn an_app_is_found_by_another_name_or_its_job() {
        assert_eq!(names("GoHighLevel"), ["HighLevel"]);
        assert_eq!(names("sales nav"), ["LinkedIn Sales Navigator"]);
        let crms = [
            "Attio",
            "HubSpot",
            "Salesforce",
            "Pipedrive",
            "HighLevel",
            "Twenty",
        ];
        assert_eq!(names("CRM"), crms);
        assert_eq!(names("crm agency"), ["HighLevel"]);
        assert_eq!(names("nothing like it"), [""; 0]);
        assert_eq!(names("").len(), Catalog::today().offered().count());
    }

    #[test]
    fn an_app_that_is_no_longer_offered_is_found_nowhere() {
        let old = r#"{ "jobs": [{ "id": "crm", "name": "CRM" }], "apps": [
            { "id": "now", "name": "Now", "job": "crm", "about": "Here", "address": "https://now.example",
              "logo": "now.svg", "fit": 1, "offered": true },
            { "id": "past", "name": "Past", "job": "crm", "about": "Gone", "address": "https://past.example",
              "logo": "past.svg", "fit": 1, "offered": false }] }"#;
        let catalog: Catalog = serde_json::from_str(old).unwrap();
        assert!(catalog.app("now").is_some());
        assert!(catalog.app("past").is_none());
        assert!(catalog.app("never").is_none());
        let found: Vec<_> = catalog.search("crm").iter().map(|app| &*app.id).collect();
        assert_eq!(found, ["now"]);
    }

    #[test]
    fn a_part_makes_the_whole_address_also_when_all_of_it_is_pasted() {
        let ask = |id: &str| Catalog::today().app(id).unwrap().ask.as_ref().unwrap();
        let confluence = Some("https://acme.atlassian.net/wiki".to_owned());
        for typed in [
            "acme",
            " Acme ",
            "acme.atlassian.net",
            "https://acme.atlassian.net/wiki/spaces/X",
        ] {
            assert_eq!(ask("confluence").address(typed), confluence, "{typed}");
        }
        let salesforce = ask("salesforce").address("acme--test");
        assert_eq!(salesforce.unwrap(), "https://acme--test.my.salesforce.com");
        for typed in [
            "",
            " ",
            "-acme",
            "a b",
            "acme.example.com",
            "a@b",
            ".atlassian.net",
        ] {
            assert_eq!(ask("jira").address(typed), None, "{typed}");
        }
        // A whole address is one at the vendor, or somewhere else. It is never a part.
        for typed in ["http://localhost", "https://n8n/home"] {
            assert_eq!(ask("n8n").address(typed), None, "{typed}");
        }
        let cloud = ask("n8n").address("https://acme.app.n8n.cloud/home");
        assert_eq!(cloud, ask("n8n").address("acme"));
    }
}
