//! Snowblocks as the people of this checkout use it. Commands that do more than one operation
//! are written with this, such as one that fills an instance: `call` takes whatever serializes to
//! the fields of the operation, also a request type of the server.
use serde_json::Value;
use snowblocks_server::api::SignIn;

use crate::checkout::Checkout;
use crate::instance::{Instance, Request, SessionChange};
use crate::operations::{Operation, Values, plain};
use crate::outcome::{Outcome, Problem};
use crate::seed::people::{self, PASSWORD, Person};
use crate::sessions::Sessions;
use crate::{meaning, note};

pub(crate) struct App {
    pub(crate) checkout: Checkout,
    pub(crate) instance: Instance,
    pub(crate) sessions: Sessions,
    pub(crate) operations: Vec<Operation>,
}

impl App {
    pub(crate) fn operation(&self, id: &str) -> Result<&Operation, Problem> {
        let found = self.operations.iter().find(|operation| operation.id == id);
        found.ok_or_else(|| {
            let message = format!("The server has no operation {id}.");
            Problem::new("no_operation", message, "Correct snowctl, which uses it.")
        })
    }

    /// Run one operation as a person. `values` then holds what was sent. A problem means that
    /// nothing was.
    pub(crate) async fn call(
        &self,
        operation: &Operation,
        person: Option<&str>,
        values: &mut Values,
    ) -> Result<Outcome, Problem> {
        let cookie = self.cookie(person).await?;
        meaning::fill(self, operation, person, values).await?;
        let (outcome, change) = self.send(operation, values, cookie.as_deref()).await;
        if let Some(change) = change
            && let Err(error) = self.remember(change, &operation.request(values), person)
        {
            return Ok(Outcome::Unknown(Problem::new(
                "session_not_saved",
                format!("The app answered, but the session could not be saved: {error}."),
                "Make the folder .data/snowctl of this checkout writable, then sign in again.",
            )));
        }
        Ok(match outcome {
            Outcome::Unknown(_) if operation.repeatable() => {
                let command = self.command(operation, person, values);
                outcome.with("repeat", command.into())
            }
            outcome => outcome,
        })
    }

    /// Send exactly these values.
    pub(crate) async fn send(
        &self,
        operation: &Operation,
        values: &Values,
        cookie: Option<&str>,
    ) -> (Outcome, Option<SessionChange>) {
        let request = operation.request(values);
        self.instance.send(operation, &request, cookie).await
    }

    pub(crate) async fn cookie(&self, person: Option<&str>) -> Result<Option<String>, Problem> {
        match person {
            Some(person) => self.session(person).await.map(Some),
            None => Ok(None),
        }
    }

    /// The session of a person. The one place that knows how someone gets one.
    pub(crate) async fn session(&self, person: &str) -> Result<String, Problem> {
        let next = format!("Run snowctl signIn --username {person} first, with the same address.");
        match self.sessions.find(person) {
            Ok(Some(cookie)) => Ok(cookie),
            Ok(None) => {
                if let Some(seeded) = people::find(person)
                    && let Some(cookie) = self.sign_in(seeded).await?
                {
                    return Ok(cookie);
                }
                let message = format!("{person} is not signed in from this checkout.");
                Err(Problem::new("not_signed_in", message, next))
            }
            Err(error) => {
                let message = format!("The session of {person} cannot be read: {error}.");
                Err(Problem::new("not_signed_in", message, next))
            }
        }
    }

    /// Everyone in a seeded instance has the same password. Nobody tries it on another one.
    async fn sign_in(&self, person: &Person) -> Result<Option<String>, Problem> {
        let Some(instance_id) = self.checkout.seeded() else {
            return Ok(None);
        };
        let (readiness, nothing) = (self.operation("getReadiness")?, Values::new());
        match self.send(readiness, &nothing, None).await.0 {
            Outcome::Done(answer) if answer["instance_id"] == instance_id.as_str() => {}
            Outcome::NotRun(problem) => return Err(problem),
            _ => return Ok(None),
        }
        let request = SignIn {
            instance_id,
            username: person.name.to_owned(),
            password: PASSWORD.to_owned(),
        };
        let Ok(Value::Object(values)) = serde_json::to_value(request) else {
            return Ok(None);
        };
        let (_, change) = self.send(self.operation("signIn")?, &values, None).await;
        let Some(SessionChange::Began(cookie)) = change else {
            return Ok(None);
        };
        // Without the file they only sign in again next time.
        let _ = self.sessions.keep(person.name, &cookie);
        Ok(Some(cookie))
    }

    /// Everyone else with a session here.
    pub(crate) fn others(&self, person: Option<&str>) -> Vec<(String, String)> {
        self.sessions.all_but(person).unwrap_or_default()
    }

    /// Keep a session under the name that signed in, and drop the one that ended.
    fn remember(
        &self,
        change: SessionChange,
        request: &Request,
        person: Option<&str>,
    ) -> std::io::Result<()> {
        let signed_in = request
            .body
            .as_ref()
            .and_then(|body| body["username"].as_str());
        match (change, signed_in.or(person)) {
            (SessionChange::Began(cookie), Some(name)) => {
                self.sessions.keep(name, &cookie)?;
                note(&format!(
                    "Signed in. Add --as {name} to run commands as this person.\n"
                ));
                Ok(())
            }
            (SessionChange::Ended, Some(name)) => self.sessions.forget(name),
            (_, None) => Ok(()),
        }
    }

    /// The command that sends exactly the same again. Secrets have to be typed again.
    fn command(&self, operation: &Operation, person: Option<&str>, values: &Values) -> String {
        let mut words = vec!["just snowctl".to_owned(), operation.id.clone()];
        let mut option = |name: &str, value: &str| {
            words.push(format!("--{}", name.replace('_', "-")));
            words.push(quoted(value));
        };
        option("url", &format!("http://{}", self.instance.authority()));
        if let Some(person) = person {
            option("as", person);
        }
        for field in &operation.fields {
            let name = field.name.as_str();
            match values.get(name) {
                // It only names this change, and nobody else knows it.
                Some(value) if meaning::ONCE.contains(&name) => option(name, &plain(value)),
                Some(Value::String(_)) if meaning::is_secret(name) => {
                    option(name, &format!("THE SAME {}", name.to_uppercase()));
                }
                Some(value) => option(name, &plain(value)),
                None => {}
            }
        }
        words.join(" ")
    }
}

/// For a shell, which would otherwise read more into it.
fn quoted(value: &str) -> String {
    let simple = |c: char| c.is_ascii_alphanumeric() || "-_./:@".contains(c);
    if !value.is_empty() && value.chars().all(simple) {
        value.to_owned()
    } else {
        format!("'{}'", value.replace('\'', r"'\''"))
    }
}
