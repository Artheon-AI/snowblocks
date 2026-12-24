//! Finds what belongs to a name, by asking the instance as a client would.
//!
//! Someone who may not see a thing cannot say its ID, and a check of what they may do needs it.
//! So whatever the person is not told comes from someone else who signed in here. Only the
//! lookup is theirs. The command itself is always sent as the person.
use serde_json::{Map, Value, json};

use crate::app::App;
use crate::note;
use crate::outcome::{Outcome, Problem};

/// The instance did not want to say it. Only then does someone else get asked.
const REFUSED: &str = "lookup_refused";

/// Someone with a session here, and who they are to the instance.
#[derive(Clone)]
struct Seat {
    name: String,
    cookie: String,
    actor: Value,
}

/// A workspace as someone sees it: their entry in the list of their workspaces.
#[derive(Clone)]
struct Place {
    seat: Seat,
    workspace: Value,
}

pub(crate) struct Lookup<'a> {
    app: &'a App,
    person: Option<&'a str>,
    me: Option<Seat>,
    /// A command is about one workspace, so these are read once.
    place: Option<Place>,
    blocks: Option<Value>,
}

impl<'a> Lookup<'a> {
    pub(crate) const fn new(app: &'a App, person: Option<&'a str>) -> Self {
        Self {
            app,
            person,
            me: None,
            place: None,
            blocks: None,
        }
    }

    pub(crate) async fn instance(&self) -> Result<Value, Problem> {
        let mut readiness = self.ask("getReadiness", None, json!({})).await?;
        Ok(readiness["instance_id"].take())
    }

    /// Who acts. `given` can hold a part of it.
    pub(crate) async fn actor(&mut self, given: Option<Value>) -> Result<Value, Problem> {
        let mut actor = given.unwrap_or_else(|| json!({}));
        if let Some(parts) = actor.as_object_mut() {
            for part in ["instance_id", "account_id"] {
                if !parts.contains_key(part) {
                    parts.insert(part.to_owned(), self.me().await?.actor[part].clone());
                }
            }
        }
        Ok(actor)
    }

    /// The workspace and the membership that the person has there. If they have none, someone
    /// else's, which the instance has to refuse.
    pub(crate) async fn workspace(&mut self, wanted: &str) -> Result<Value, Problem> {
        Ok(self.place(wanted).await?.workspace)
    }

    pub(crate) async fn blocks(&mut self, workspace: &str) -> Result<Value, Problem> {
        if let Some(blocks) = &self.blocks {
            return Ok(blocks.clone());
        }
        let Place { seat, workspace } = self.place(workspace).await?;
        let input = json!({
            "workspace_id": workspace["workspace_id"],
            "workspace": context(&seat, &workspace),
            "seen": [],
        });
        let blocks = self.ask("listBlocks", Some(&seat), input).await?;
        self.blocks = Some(blocks.clone());
        Ok(blocks)
    }

    pub(crate) async fn block(&mut self, workspace: &str, wanted: &str) -> Result<Value, Problem> {
        let mut blocks = self.blocks(workspace).await?;
        let known = list(blocks["blocks"].take());
        one("block", wanted, known, "block_id", "name")
    }

    pub(crate) async fn member(&mut self, workspace: &str, wanted: &str) -> Result<Value, Problem> {
        let place = self.place(workspace).await?;
        let id = place.workspace["workspace_id"].clone();
        let mut answer = self.members(&place).await;
        // Editors and Viewers are not told who else is in the team.
        if refused(&answer) {
            for seat in self.others().await {
                let theirs = self.visible(&seat, id.as_str().unwrap_or_default()).await;
                let Some(place) = theirs.unwrap_or_default().pop() else {
                    continue;
                };
                if let Ok(members) = self.members(&place).await {
                    answer = Ok(members);
                    break;
                }
            }
        }
        one("member", wanted, list(answer?), "membership_id", "username")
    }

    pub(crate) async fn account(&mut self, wanted: &str) -> Result<Value, Problem> {
        let me = self.me().await?;
        let mut answer = self.ask("listAccounts", Some(&me), me.actor.clone()).await;
        if refused(&answer) {
            for seat in self.others().await {
                let theirs = self.ask("listAccounts", Some(&seat), seat.actor.clone());
                if let Ok(accounts) = theirs.await {
                    answer = Ok(accounts);
                    break;
                }
            }
        }
        let known = list(answer?["accounts"].take());
        one("person", wanted, known, "account_id", "username")
    }

    pub(crate) async fn own_account(&mut self) -> Result<Value, Problem> {
        let me = self.me().await?;
        self.ask("getAccount", Some(&me), me.actor.clone()).await
    }

    async fn me(&mut self) -> Result<Seat, Problem> {
        if let Some(me) = &self.me {
            return Ok(me.clone());
        }
        let person = self.person.ok_or_else(|| {
            Problem::new(
                "usage",
                "This needs a person.",
                "Say who does it with --as, after snowctl signIn.",
            )
        })?;
        let seat = self.seat(person, self.app.session(person).await?).await?;
        self.me = Some(seat.clone());
        Ok(seat)
    }

    async fn seat(&self, name: &str, cookie: String) -> Result<Seat, Problem> {
        let mut seat = Seat {
            name: name.to_owned(),
            cookie,
            actor: Value::Null,
        };
        let readiness = self.ask("getReadiness", Some(&seat), json!({})).await?;
        // Once a session ended the instance does not say whose it was. The command is sent all
        // the same, because its refusal can be what someone wants to see.
        let account = readiness["account_id"].as_str().unwrap_or("session-ended");
        seat.actor = json!({ "instance_id": readiness["instance_id"], "account_id": account });
        Ok(seat)
    }

    /// Everyone else who signed in here and still has a session.
    async fn others(&self) -> Vec<Seat> {
        let mut seats = Vec::new();
        for (name, cookie) in self.app.others(self.person) {
            if let Ok(seat) = self.seat(&name, cookie).await {
                seats.push(seat);
            }
        }
        seats
    }

    async fn place(&mut self, wanted: &str) -> Result<Place, Problem> {
        if let Some(place) = &self.place {
            return Ok(place.clone());
        }
        let mut found = Vec::new();
        if self.person.is_some() {
            let me = self.me().await?;
            found = match self.visible(&me, wanted).await {
                // A session that ended is refused here and again by the command.
                ended if refused(&ended) => Vec::new(),
                // Anything else says nothing about what this person may see.
                seen => seen?,
            };
        }
        if found.is_empty() {
            for seat in self.others().await {
                for place in self.visible(&seat, wanted).await.unwrap_or_default() {
                    let id = &place.workspace["workspace_id"];
                    if !found
                        .iter()
                        .any(|f: &Place| f.workspace["workspace_id"] == *id)
                    {
                        found.push(place);
                    }
                }
            }
            if let (Some(person), [place]) = (self.person, &found[..]) {
                let other = &place.seat.name;
                note(&format!(
                    "{person} has no workspace {wanted}. Its IDs come from {other}, and the \
                     command is sent as {person}.\n"
                ));
            }
        }
        if found.is_empty() {
            return Err(Problem::new(
                "unknown_name",
                format!("Nobody who signed in here has a workspace {wanted}."),
                "Check the name with snowctl listWorkspaces, or first sign in as a member of it.",
            ));
        }
        let known = found.iter().map(|place| place.workspace.clone()).collect();
        let only = one("workspace", wanted, known, "workspace_id", "name")?;
        found.retain(|place| place.workspace == only);
        let place = found.pop().ok_or_else(nothing)?;
        self.place = Some(place.clone());
        Ok(place)
    }

    /// The workspaces with this name or ID that someone is a member of.
    async fn visible(&self, seat: &Seat, wanted: &str) -> Result<Vec<Place>, Problem> {
        let mut answer = self
            .ask("listWorkspaces", Some(seat), seat.actor.clone())
            .await?;
        Ok(list(answer["workspaces"].take())
            .into_iter()
            .filter(|workspace| workspace["name"] == wanted || workspace["workspace_id"] == wanted)
            .map(|workspace| Place {
                seat: seat.clone(),
                workspace,
            })
            .collect())
    }

    async fn members(&self, Place { seat, workspace }: &Place) -> Result<Value, Problem> {
        let input = context(seat, workspace);
        self.ask("listMembers", Some(seat), input).await
    }

    /// Read something. The command itself was not sent yet, whatever goes wrong here.
    async fn ask(&self, id: &str, seat: Option<&Seat>, input: Value) -> Result<Value, Problem> {
        let values: Map<_, _> = match input {
            Value::Object(values) => values,
            _ => Map::new(),
        };
        let operation = self.app.operation(id)?;
        let cookie = seat.map(|seat| seat.cookie.as_str());
        match self.app.send(operation, &values, cookie).await.0 {
            Outcome::Done(answer) => Ok(answer),
            Outcome::NotRun(problem) | Outcome::Wrong(problem) => Err(problem),
            Outcome::Unknown(problem) => Err(Problem::new(
                "lookup_failed",
                format!("Nothing was sent, because {id} failed. {}", problem.message),
                "Run it again.",
            )),
            Outcome::Refused { reason, .. } => Err(Problem::new(
                REFUSED,
                format!("Nothing was sent, because {id} was refused with {reason}."),
                "First sign in someone who may see it, or give the IDs and versions by hand.",
            )),
        }
    }
}

fn refused<T>(answer: &Result<T, Problem>) -> bool {
    matches!(answer, Err(problem) if problem.error == REFUSED)
}

fn context(seat: &Seat, workspace: &Value) -> Value {
    json!({
        "actor": seat.actor,
        "workspace_id": workspace["workspace_id"],
        "membership_id": workspace["membership_id"],
    })
}

fn list(value: Value) -> Vec<Value> {
    match value {
        Value::Array(items) => items,
        _ => Vec::new(),
    }
}

fn nothing() -> Problem {
    Problem::new("unknown_name", "Nothing has this name.", "Check the name.")
}

/// The one thing with this ID or name. Nobody guesses between several.
fn one(
    what: &str,
    wanted: &str,
    known: Vec<Value>,
    id: &str,
    name: &str,
) -> Result<Value, Problem> {
    let text = |value: &Value| value.as_str().unwrap_or_default().to_owned();
    // The instance ignores the letter case of usernames, and only of those.
    let same = |entry: &Value| match name {
        "username" => text(&entry[name]).eq_ignore_ascii_case(wanted),
        _ => entry[name] == wanted,
    };
    let names: Vec<_> = known.iter().map(|entry| text(&entry[name])).collect();
    let mut found: Vec<_> = known
        .into_iter()
        .filter(|entry| entry[id] == wanted || same(entry))
        .collect();
    if found.len() > 1 {
        let fits: Vec<_> = found
            .iter()
            .map(|entry| {
                // Whatever else is known tells them apart.
                let more = ["destination", "role"].map(|field| text(&entry[field]));
                let more = more.join(" ");
                format!("{} ({})", text(&entry[id]), more.trim())
            })
            .collect();
        return Err(Problem::new(
            "ambiguous_name",
            format!(
                "More than one {what} is called {wanted}: {}.",
                fits.join(", ")
            ),
            "Give the ID of the right one instead of the name.",
        ));
    }
    found.pop().ok_or_else(|| {
        Problem::new(
            "unknown_name",
            format!(
                "There is no {what} {wanted}. There is: {}.",
                if names.is_empty() {
                    "none".to_owned()
                } else {
                    names.join(", ")
                }
            ),
            "Check the name. An ID is sent as it is, if everything else is given by hand too.",
        )
    })
}

/// As the instance writes the IDs of workspaces, blocks, people and memberships.
pub(crate) fn is_id(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(at, byte)| match at {
            8 | 13 | 18 | 23 => byte == b'-',
            _ => byte.is_ascii_hexdigit(),
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_that_fits_several_names_them_all() {
        let known = || {
            vec![
                json!({ "block_id": "a1", "name": "CRM", "destination": "https://one.example/" }),
                json!({ "block_id": "b2", "name": "CRM", "destination": "https://two.example/" }),
                json!({ "block_id": "c3", "name": "Wiki", "destination": "https://wiki.example/" }),
            ]
        };
        let find = |wanted| one("block", wanted, known(), "block_id", "name");
        assert_eq!(find("Wiki").unwrap()["block_id"], "c3");
        assert_eq!(find("b2").unwrap()["block_id"], "b2");
        let both = find("CRM").unwrap_err();
        assert_eq!(both.error, "ambiguous_name");
        for part in ["a1", "https://one.example/", "b2", "https://two.example/"] {
            assert!(both.message.contains(part), "{}", both.message);
        }
        let none = find("crm").unwrap_err();
        assert_eq!(none.error, "unknown_name");
        assert!(none.message.contains("Wiki"), "{}", none.message);
    }
}
