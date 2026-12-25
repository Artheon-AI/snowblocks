//! `--as`: the people of this checkout. Each has a session here, and those of the seed get one
//! by themselves.
use serde_json::Value;
use snowblocks_cli::{
    App, Caller, KeptIn, OTHER_INSTANCE, Outcome, Pending, Problem, Program, Session, Store,
    Values, Words, note, signed_in,
};
use snowblocks_server::api::SignIn;
use snowblocks_setup::System;

use crate::checkout::Checkout;
use crate::doctor;
use crate::seed::people::{self, PASSWORD, Person};
use crate::sessions::Sessions;

/// Ours, in one checkout.
pub(crate) struct Ours {
    pub(crate) checkout: Checkout,
    /// Whoever `--as` names.
    pub(crate) person: Option<String>,
}

pub(crate) const WORDS: Words = Words {
    name: "just snowblocks",
    nothing_answers: "Start the instance of this checkout with just dev, or name another one with \
                      --on.",
    nobody_acts: "Say who does it with --as, or sign in with just snowblocks login.",
    session_ended: "The session ended or the account is another one. Sign in again with just \
                    snowblocks login, or with just snowblocks api signIn for --as, and check the \
                    instance and account IDs.",
    someone_else: "Use --as with someone who may.",
};

impl Program for Ours {
    fn words(&self) -> &'static Words {
        &WORDS
    }

    /// The instance of this checkout, from the settings that the server uses too.
    fn own_address(&self) -> Result<Option<String>, Problem> {
        if let Some(url) = snowblocks_local::env("SNOWBLOCKS_API_URL") {
            return Ok(Some(url));
        }
        // Not the default then, which is the address of the main checkout with someone's data.
        if self.checkout.has_an_unread_address() {
            return Err(Problem::new(
                "no_settings",
                "The settings in .env were not read, so it is not clear which instance you mean.",
                "Run it as just snowblocks, which reads them, or name the instance with --on.",
            ));
        }
        snowblocks_local::server_addr(snowblocks_local::env)
            .map(|addr| Some(format!("http://{addr}")))
            .map_err(|error| Problem::new("invalid_address", error.to_string(), "Correct .env."))
    }

    /// The web client of development has an address of its own.
    fn page(&self, app: &App<'_>) -> Option<String> {
        let own = self.own_address().ok().flatten()?;
        let here = own.trim_end_matches('/').ends_with(app.authority());
        here.then(doctor::web).flatten()
    }

    /// The machine of whoever develops is no server, and this program is of no release.
    fn system(&self) -> Result<Box<dyn System>, Problem> {
        Err(Problem::new(
            "only_released",
            "This program is for development and never sets up or looks after a server.",
            "Try setup on a clean machine with just test-release. People run it as snowblocks \
             setup, from a release.",
        ))
    }

    fn caller<'a>(&'a self, app: &'a App<'_>) -> Pending<'a, Option<Caller>> {
        Box::pin(async move {
            let Some(person) = &self.person else {
                let found = signed_in(app, &self.store()?).await;
                return match found {
                    // Our own database was deleted since, and that session with it.
                    Err(problem) if problem.error == OTHER_INSTANCE => self
                        .only_here(app)
                        .await
                        .map_or(Err(problem), |()| Ok(None)),
                    found => found,
                };
            };
            self.only_here(app).await?;
            self.seat(app, person).await.map(Some)
        })
    }

    /// In the checkout, so that nothing here touches what this user's own program keeps.
    fn store(&self) -> Result<Store, Problem> {
        Ok(Store::at(self.checkout.folder.clone()))
    }

    fn keep(&self, app: &App<'_>, name: &str, cookie: &str) -> Result<(), Problem> {
        self.sessions(app).keep(name, cookie).map_err(|error| {
            Problem::new(
                "session_not_saved",
                format!("Snowblocks answered, but the session could not be saved: {error}."),
                "Make the folder .data/snowblocks of this checkout writable, then sign in again.",
            )
        })?;
        note(&format!(
            "Signed in. Add --as {name} to run commands as this person.\n"
        ));
        Ok(())
    }

    fn others(&self, app: &App<'_>, except: Option<&str>) -> Vec<Caller> {
        let sessions = self.sessions(app);
        let all = sessions.all_but(except).unwrap_or_default();
        all.into_iter()
            .map(|(name, cookie)| caller(&sessions, &name, cookie))
            .collect()
    }
}

impl Ours {
    fn sessions(&self, app: &App<'_>) -> Sessions {
        Sessions::at(&self.checkout.folder, app.authority())
    }

    /// `--as` acts as other people, so it stays in the instance that belongs to this checkout.
    async fn only_here(&self, app: &App<'_>) -> Result<(), Problem> {
        let readiness = app.operation("getReadiness")?;
        let answer = match app.send(readiness, &Values::new(), None).await.0 {
            Outcome::Done(answer) => answer,
            Outcome::NotRun(problem) => return Err(problem),
            _ => Value::Null,
        };
        let place = format!("the instance at http://{}", app.authority());
        let Some(instance) = answer["instance_id"].as_str() else {
            return Err(Problem::new(
                "no_database",
                format!("Nothing was sent, because {place} does not say which one it is."),
                "Look with just snowblocks dev doctor.",
            ));
        };
        if self.checkout.holds(instance).await {
            return Ok(());
        }
        Err(Problem::new(
            "other_checkout",
            format!(
                "--as works only in the local instance of this checkout. Nothing was sent, because \
                 {place} does not use the database of {}.",
                self.checkout.root().display()
            ),
            "Run it in the checkout of that instance, or leave out --as and --on.",
        ))
    }

    /// Someone with their session. The one place that knows how they get one.
    pub(crate) async fn seat(&self, app: &App<'_>, person: &str) -> Result<Caller, Problem> {
        let not_signed_in = |message| {
            let next = format!(
                "Run just snowblocks api signIn --username {person} first, with the same address."
            );
            Problem::new("not_signed_in", message, next)
        };
        let sessions = self.sessions(app);
        match sessions.find(person) {
            Ok(Some(cookie)) => Ok(caller(&sessions, person, cookie)),
            Ok(None) => {
                if let Some(seeded) = people::find(person)
                    && let Some(cookie) = self.sign_in(app, seeded).await?
                {
                    return Ok(caller(&sessions, person, cookie));
                }
                Err(not_signed_in(format!(
                    "{person} is not signed in from this checkout."
                )))
            }
            Err(error) => Err(not_signed_in(format!(
                "The session of {person} cannot be read: {error}."
            ))),
        }
    }

    /// Everyone in a seeded instance has the same password. Nobody tries it on another one.
    async fn sign_in(&self, app: &App<'_>, person: &Person) -> Result<Option<String>, Problem> {
        let Some(instance_id) = self.checkout.seeded() else {
            return Ok(None);
        };
        let readiness = app.operation("getReadiness")?;
        match app.send(readiness, &Values::new(), None).await.0 {
            Outcome::Done(answer) if answer["instance_id"] == instance_id.as_str() => {}
            Outcome::NotRun(problem) => return Err(problem),
            _ => return Ok(None),
        }
        let request = SignIn {
            instance_id,
            username: person.name.to_owned(),
            password: PASSWORD.to_owned(),
            app_proof: None,
        };
        let Ok(Value::Object(values)) = serde_json::to_value(request) else {
            return Ok(None);
        };
        let (_, session) = app.send(app.operation("signIn")?, &values, None).await;
        let Some(Session::Cookie(cookie)) = session else {
            return Ok(None);
        };
        // Without the file they only sign in again next time.
        let _ = self.sessions(app).keep(person.name, &cookie);
        Ok(Some(cookie))
    }
}

fn caller(sessions: &Sessions, name: &str, cookie: String) -> Caller {
    Caller {
        name: name.to_owned(),
        session: Session::Cookie(cookie),
        option: Some("as"),
        kept_in: KeptIn::File(sessions.file(name)),
    }
}
