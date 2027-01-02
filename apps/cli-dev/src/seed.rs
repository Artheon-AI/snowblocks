//! Fills an empty instance with two small companies, through the API like anyone else. What
//! people see is the same every time.
//!
//! Every feature has a file of its own in `seed`. A new block adds one there, with a function
//! like `blocks::fill`, and is called in `fill` below. Build each request from the type of the
//! server, so that a changed operation no longer compiles here.
use std::collections::BTreeMap;
use std::fs;

use clap::Command;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use snowblocks_cli::{App, Caller, Outcome, Problem};
use snowblocks_server::api::{AccountContext, Readiness, Workspace, WorkspaceContext};
use snowblocks_server::{ServerConfig, issue_setup_code};

use crate::doctor::{self, AFRESH, Found};
use crate::ours::Ours;

mod agents;
mod blocks;
mod choices;
mod deals;
pub(crate) mod fields;
mod files;
pub(crate) mod large;
mod past;
pub(crate) mod people;
mod records;

pub(crate) const NAME: &str = "seed";

pub(crate) fn command() -> Command {
    Command::new(NAME)
        .about("Fills the empty instance of this checkout with people, workspaces, blocks and CRM records.")
        .after_help(
            "just fresh does this for you. An instance that is seeded already stays as it is, \
             and one with other data is refused.",
        )
}

pub(crate) async fn run(app: &App<'_>, ours: &Ours) -> Result<Outcome, Problem> {
    let instance_id = match doctor::look(app, &ours.checkout).await {
        Found::Empty(instance) => instance,
        Found::Ready(_) => {
            return Ok(Outcome::Done(json!({
                "changed": false,
                "message": "This instance is seeded already. Nothing was changed.",
                "next": "Run just stop, then just fresh to get the first state back.",
            })));
        }
        Found::Filled => {
            let message = "This instance holds other data, or a seed that did not finish. \
                           Nothing was changed.";
            return Err(Problem::new("other_data", message, AFRESH));
        }
        Found::Unusable(Outcome::Wrong(problem)) => return Err(problem),
        Found::Unusable(outcome) => return Ok(outcome),
    };
    let mut seed = Seed::new(app, ours, instance_id);
    Ok(match seed.fill().await {
        Ok(()) => match ours.checkout.remember_seed(&seed.instance_id) {
            Ok(()) => {
                let mut answer = people::list();
                answer["changed"] = true.into();
                Outcome::Done(answer)
            }
            Err(error) => Outcome::Unknown(Problem::new(
                "not_remembered",
                format!("Everything is there, but .data/snowblocks cannot be written: {error}."),
                "Make that folder writable and start over.",
            )),
        },
        Err(outcome) => outcome,
    })
}

/// A seed on its way: who can do what where by now.
struct Seed<'a> {
    app: &'a App<'a>,
    ours: &'a Ours,
    instance_id: String,
    /// By the name of a person and of a workspace.
    places: BTreeMap<(&'static str, &'static str), Workspace>,
}

impl<'a> Seed<'a> {
    const fn new(app: &'a App<'a>, ours: &'a Ours, instance_id: String) -> Self {
        Self {
            app,
            ours,
            instance_id,
            places: BTreeMap::new(),
        }
    }

    /// The parts, in the order they need each other.
    async fn fill(&mut self) -> Result<(), Outcome> {
        people::fill(self).await?;
        blocks::fill(self).await?;
        let agent = agents::fill(self).await?;
        // What happened before today comes first, in the order in which it did.
        deals::fill(self, &agent).await?;
        records::fill(self, &agent).await
    }

    /// Do one operation as someone, or as nobody yet.
    async fn call<Answer: DeserializeOwned>(
        &self,
        id: &str,
        person: Option<&str>,
        request: &impl Serialize,
    ) -> Result<Answer, Outcome> {
        let caller = match person {
            Some(person) => Some(self.ours.seat(self.app, person).await),
            None => None,
        };
        let caller = caller.transpose().map_err(Outcome::NotRun)?;
        self.call_as(id, caller.as_ref(), request).await
    }

    async fn call_as<Answer: DeserializeOwned>(
        &self,
        id: &str,
        caller: Option<&Caller>,
        request: &impl Serialize,
    ) -> Result<Answer, Outcome> {
        let broken = |message: String| {
            Outcome::Unknown(Problem::new(
                "seed_unfinished",
                message,
                "Correct the seed.",
            ))
        };
        let Ok(Value::Object(mut values)) = serde_json::to_value(request) else {
            return Err(broken(format!("The request for {id} is no object.")));
        };
        // The address names the workspace as well.
        if let Some(workspace) = values.get("workspace").map(|w| w["workspace_id"].clone()) {
            values.insert("workspace_id".to_owned(), workspace);
        }
        let operation = self.app.operation(id).map_err(Outcome::NotRun)?;
        let outcome = self.app.call(operation, caller, &mut values).await;
        match outcome.map_err(Outcome::NotRun)? {
            Outcome::Done(answer) => serde_json::from_value(answer)
                .map_err(|error| broken(format!("{id} answered something else: {error}."))),
            failed => Err(failed
                .with("during", id.into())
                .with("next", format!("The seed is not finished. {AFRESH}").into())),
        }
    }

    /// The code that lets the first person in, from the database of this checkout.
    async fn setup_code(&self) -> Result<String, Outcome> {
        let folder = &self.ours.checkout.folder;
        let file = folder.join(format!("setup-code-{}", std::process::id()));
        let issue = async {
            let socket = self.ours.checkout.socket();
            let config = ServerConfig::from_vars(|name| match name {
                "SNOWBLOCKS_DATABASE_SOCKET" => socket.as_ref()?.to_str().map(str::to_owned),
                _ => None,
            })?;
            fs::create_dir_all(folder)?;
            issue_setup_code(&config, &file).await?;
            let code = fs::read_to_string(&file)?;
            fs::remove_file(&file)?;
            Ok::<_, Box<dyn std::error::Error>>(code.trim().to_owned())
        };
        issue.await.map_err(|error| {
            let message = format!("There is no setup code: {error}.");
            Outcome::NotRun(Problem::new("no_setup_code", message, AFRESH))
        })
    }

    async fn actor(&self, person: &str) -> Result<AccountContext, Outcome> {
        match self.call("getReadiness", Some(person), &json!({})).await? {
            Readiness::SignedIn {
                instance_id,
                account_id,
                ..
            }
            | Readiness::ResumeSetup {
                instance_id,
                account_id,
                ..
            } => Ok(AccountContext {
                instance_id,
                account_id,
            }),
            _ => Err(Outcome::Unknown(Problem::new(
                "seed_unfinished",
                format!("{person} is not signed in."),
                AFRESH,
            ))),
        }
    }

    /// Where `person` acts, once they belong to that workspace.
    async fn within(
        &self,
        person: &'static str,
        workspace: &'static str,
    ) -> Result<WorkspaceContext, Outcome> {
        let place = self.places.get(&(person, workspace)).ok_or_else(|| {
            let message = format!("{person} does not belong to {workspace} at this point.");
            Outcome::Unknown(Problem::new(
                "seed_unfinished",
                message,
                "Correct the seed.",
            ))
        })?;
        Ok(WorkspaceContext {
            workspace_id: place.id.clone(),
            membership_id: place.membership_id.clone(),
            actor: self.actor(person).await?,
        })
    }
}
