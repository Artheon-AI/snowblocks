//! Finds what belongs to a name, by asking the instance as a client would.
//!
//! Someone who may not see a thing cannot say its ID, and a check of what they may do needs it.
//! So whatever the person is not told comes from someone else, if the client knows anyone. Only
//! the lookup is theirs. The command itself is always sent as the person.
use serde_json::{Map, Value, json};

use crate::client::{Chosen, Client, Who};
use crate::outcome::{Outcome, Problem};
use crate::person;
use crate::refusal;
use crate::text;

/// The instance did not want to say it. Only then does someone else get asked.
const REFUSED: &str = "lookup_refused";
/// What stands for the account of a session that ended.
const ENDED: &str = "session-ended";
/// So many are listed when a name fits none of them.
const FEW: usize = 30;

/// Someone with a session here, and who they are to the instance.
#[derive(Clone)]
struct Seat {
    who: Who,
    actor: Value,
    /// What they are called. Null once their session ended.
    name: Value,
    username: Value,
}

/// A workspace as someone sees it: their entry in the list of their workspaces.
#[derive(Clone)]
struct Place {
    seat: Seat,
    workspace: Value,
}

pub struct Lookup<'a> {
    client: &'a dyn Client,
    me: Option<Seat>,
    /// An action is about one workspace, so these are read once.
    place: Option<Place>,
    blocks: Option<Value>,
}

impl<'a> Lookup<'a> {
    pub const fn new(client: &'a dyn Client) -> Self {
        Self {
            client,
            me: None,
            place: None,
            blocks: None,
        }
    }

    /// The ID of the instance.
    ///
    /// # Errors
    /// Says that nothing was sent, and why.
    pub async fn instance(&self) -> Result<Value, Problem> {
        let mut readiness = self.ask("getReadiness", Who::Nobody, json!({})).await?;
        Ok(readiness["instance_id"].take())
    }

    /// Who acts. `given` can hold a part of it.
    ///
    /// # Errors
    /// Says that nothing was sent, and why.
    pub async fn actor(&mut self, given: Option<Value>) -> Result<Value, Problem> {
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
    /// else's, which the instance has to refuse. Without a name, the one that the client chooses.
    ///
    /// # Errors
    /// Names those that fit or come close, if there is not exactly one.
    pub async fn workspace(&mut self, wanted: Option<&str>) -> Result<Value, Problem> {
        Ok(self.place(wanted).await?.workspace)
    }

    /// The workspace with this ID, if the person belongs to it. The instance compares it letter by
    /// letter as well.
    ///
    /// # Errors
    /// Says that nothing was sent, and why.
    pub async fn own(&mut self, id: &str) -> Result<Option<Value>, Problem> {
        let me = self.me().await?;
        let mine = self.visible(&me).await;
        if refused(&mine) {
            return Err(self.ended());
        }
        let mut mine = mine?.into_iter().map(|place| place.workspace);
        Ok(mine.find(|workspace| workspace["workspace_id"] == id))
    }

    fn ended(&self) -> Problem {
        let next = self.client.voice().advice().session_ended;
        Problem::new("session_ended", refusal::ENDED, next)
    }

    /// The workspace of this command, once it was looked up.
    pub fn known(&self) -> Option<&Value> {
        self.place.as_ref().map(|place| &place.workspace)
    }

    /// Whether the person belongs to the workspace of this command.
    pub fn is_theirs(&self) -> bool {
        let place = self.place.as_ref();
        place.is_some_and(|place| place.seat.who == Who::Me)
    }

    /// Whether the instance does not take the session of the person any more.
    ///
    /// # Errors
    /// Says that nothing was sent, and why.
    pub async fn session_ended(&mut self) -> Result<bool, Problem> {
        Ok(self.me().await?.actor["account_id"] == ENDED)
    }

    /// The answer to `listBlocks` in a workspace.
    ///
    /// # Errors
    /// Says that nothing was sent, and why.
    pub async fn blocks(&mut self, workspace: &str) -> Result<Value, Problem> {
        if let Some(blocks) = &self.blocks {
            return Ok(blocks.clone());
        }
        let Place { seat, workspace } = self.place(Some(workspace)).await?;
        let input = json!({
            "workspace_id": workspace["workspace_id"],
            "workspace": context(&seat, &workspace),
            "seen": [],
        });
        let blocks = self.ask("listBlocks", seat.who, input).await?;
        self.blocks = Some(blocks.clone());
        Ok(blocks)
    }

    /// The one block with this name or ID.
    ///
    /// # Errors
    /// Names those that fit or come close, if there is not exactly one.
    pub async fn block(&mut self, workspace: &str, wanted: &str) -> Result<Value, Problem> {
        let mut blocks = self.blocks(workspace).await?;
        let known = list(blocks["blocks"].take());
        one("block", wanted, &known, "block_id", "name")
    }

    /// The one member with this name or ID.
    ///
    /// # Errors
    /// Names those that fit or come close, if there is not exactly one.
    pub async fn member(&mut self, workspace: &str, wanted: &str) -> Result<Value, Problem> {
        let place = self.place(Some(workspace)).await?;
        let id = place.workspace["workspace_id"].clone();
        let mut answer = self.members(&place).await;
        // Editors and Viewers are not told who else is in the team.
        if refused(&answer) {
            for seat in self.others().await {
                let theirs = self.visible(&seat).await.unwrap_or_default();
                let mut theirs = theirs.into_iter();
                let Some(place) = theirs.find(|place| place.workspace["workspace_id"] == id) else {
                    continue;
                };
                if let Ok(members) = self.members(&place).await {
                    answer = Ok(members);
                    break;
                }
            }
        }
        one(
            "member",
            wanted,
            &list(answer?),
            "membership_id",
            "username",
        )
    }

    /// The one account of the instance with this name or ID.
    ///
    /// # Errors
    /// Names those that fit or come close, if there is not exactly one.
    pub async fn account(&mut self, wanted: &str) -> Result<Value, Problem> {
        let me = self.me().await?;
        let mut answer = self.ask("listAccounts", me.who, me.actor.clone()).await;
        if refused(&answer) {
            for seat in self.others().await {
                let theirs = self.ask("listAccounts", seat.who, seat.actor.clone());
                if let Ok(accounts) = theirs.await {
                    answer = Ok(accounts);
                    break;
                }
            }
        }
        let known = list(answer?["accounts"].take());
        one("person", wanted, &known, "account_id", "username")
    }

    /// What the person is called now.
    ///
    /// # Errors
    /// Says that nothing was sent, and why.
    pub async fn own_name(&mut self) -> Result<Value, Problem> {
        Ok(self.me().await?.name)
    }

    /// The name that the person signs in with.
    ///
    /// # Errors
    /// Says that nothing was sent, and why.
    pub async fn username(&mut self) -> Result<Value, Problem> {
        Ok(self.me().await?.username)
    }

    /// The account of the person.
    ///
    /// # Errors
    /// Says that nothing was sent, and why.
    pub async fn own_account(&mut self) -> Result<Value, Problem> {
        let me = self.me().await?;
        self.ask("getAccount", me.who, me.actor.clone()).await
    }

    async fn me(&mut self) -> Result<Seat, Problem> {
        if let Some(me) = &self.me {
            return Ok(me.clone());
        }
        if !self.client.signed_in() {
            let next = self.client.voice().advice().nobody_acts;
            return Err(Problem::new("usage", "This needs a person.", next));
        }
        let seat = self.seat(Who::Me).await?;
        self.me = Some(seat.clone());
        Ok(seat)
    }

    async fn seat(&self, who: Who) -> Result<Seat, Problem> {
        let mut readiness = self.ask("getReadiness", who, json!({})).await?;
        // Once a session ended the instance does not say whose it was. The command is sent all
        // the same, because its refusal can be what someone wants to see.
        let account = readiness["account_id"].as_str().unwrap_or(ENDED);
        let actor = json!({ "instance_id": readiness["instance_id"], "account_id": account });
        let name = readiness["name"].take();
        let username = readiness["username"].take();
        Ok(Seat {
            who,
            actor,
            name,
            username,
        })
    }

    /// Everyone else who signed in here and still has a session.
    async fn others(&self) -> Vec<Seat> {
        let mut seats = Vec::new();
        for other in 0..self.client.others() {
            if let Ok(seat) = self.seat(Who::Other(other)).await {
                seats.push(seat);
            }
        }
        seats
    }

    async fn place(&mut self, wanted: Option<&str>) -> Result<Place, Problem> {
        if let Some(place) = &self.place {
            return Ok(place.clone());
        }
        let (mut mine, mut me, mut ended) = (Vec::new(), None, false);
        if self.client.signed_in() {
            let seat = self.me().await?;
            let seen = self.visible(&seat).await;
            // A session that ended is refused here and again by the command. Anything else says
            // nothing about what this person may see.
            ended = refused(&seen);
            if !ended {
                mine = seen?;
            }
            me = Some(seat);
        }
        let place = self.chosen(wanted, me.as_ref(), mine).await;
        let place = place.map_err(|problem| if ended { self.ended() } else { problem })?;
        self.place = Some(place.clone());
        Ok(place)
    }

    /// The workspace that was named, or else the one that the client chooses.
    async fn chosen(
        &self,
        wanted: Option<&str>,
        me: Option<&Seat>,
        mine: Vec<Place>,
    ) -> Result<Place, Problem> {
        let instance = me.and_then(|me| me.actor["instance_id"].as_str());
        let known: Vec<_> = mine.iter().map(|place| place.workspace.clone()).collect();
        let chosen = self.client.choose(wanted, instance, &known)?;
        let place = self.called(&chosen.what, mine).await;
        let place = place.map_err(|problem| blamed(problem, &chosen))?;
        self.client.settle(&place.workspace, &chosen);
        Ok(place)
    }

    /// The one workspace with this name or ID, of the person or else of someone who can be asked.
    async fn called(&self, wanted: &str, mine: Vec<Place>) -> Result<Place, Problem> {
        let fits = |place: &Place| {
            place.workspace["name"] == wanted || place.workspace["workspace_id"] == wanted
        };
        let mut found: Vec<_> = mine.iter().filter(|place| fits(place)).cloned().collect();
        if found.is_empty() {
            for seat in self.others().await {
                let theirs = self.visible(&seat).await.unwrap_or_default();
                for place in theirs.into_iter().filter(fits) {
                    let id = &place.workspace["workspace_id"];
                    if !found
                        .iter()
                        .any(|f: &Place| f.workspace["workspace_id"] == *id)
                    {
                        found.push(place);
                    }
                }
            }
            if let [place] = &found[..]
                && let Who::Other(other) = place.seat.who
            {
                self.client.borrowed(wanted, other);
            }
        }
        // To choose from if nothing fits.
        let known = if found.is_empty() { &mine } else { &found };
        let known: Vec<_> = known.iter().map(|place| place.workspace.clone()).collect();
        let one = one("workspace", wanted, &known, "workspace_id", "name")?;
        found.retain(|place| place.workspace == one);
        found.pop().ok_or_else(nothing)
    }

    /// The workspaces that someone is a member of.
    async fn visible(&self, seat: &Seat) -> Result<Vec<Place>, Problem> {
        let mut answer = self
            .ask("listWorkspaces", seat.who, seat.actor.clone())
            .await?;
        let all = list(answer["workspaces"].take()).into_iter();
        Ok(all
            .map(|workspace| Place {
                seat: seat.clone(),
                workspace,
            })
            .collect())
    }

    async fn members(&self, Place { seat, workspace }: &Place) -> Result<Value, Problem> {
        let input = context(seat, workspace);
        self.ask("listMembers", seat.who, input).await
    }

    /// Read something. The command itself was not sent yet, whatever goes wrong here.
    async fn ask(&self, id: &str, who: Who, input: Value) -> Result<Value, Problem> {
        let values: Map<_, _> = match input {
            Value::Object(values) => values,
            _ => Map::new(),
        };
        let operation = self.client.operation(id)?;
        match self.client.send(operation, &values, who).await {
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

/// Say where a name comes from that fits nothing, unless someone just gave it.
fn blamed(mut problem: Problem, chosen: &Chosen) -> Problem {
    if let Some(from) = &chosen.from {
        problem.message = format!("{} The name comes from {from}.", problem.message);
    }
    problem
}

fn nothing() -> Problem {
    Problem::new("unknown_name", "Nothing has this name.", "Check the name.")
}

/// The one thing with this ID or name. Nobody guesses between several.
///
/// # Errors
/// Names those that fit or come close.
pub fn one(
    what: &str,
    wanted: &str,
    known: &[Value],
    id: &str,
    name: &str,
) -> Result<Value, Problem> {
    // The instance ignores the letter case of usernames, and only of those.
    let same = |entry: &&Value| match name {
        _ if entry[id] == wanted => true,
        "username" => text(&entry[name]).eq_ignore_ascii_case(wanted),
        _ => entry[name] == wanted,
    };
    let found: Vec<_> = known.iter().filter(same).collect();
    if let [one] = found[..] {
        return Ok(one.clone());
    }
    if !found.is_empty() {
        return Err(Problem::new(
            "ambiguous_name",
            format!("More than one {what} is called {wanted}."),
            "Give the ID of the right one instead of the name.",
        )
        .with("choices", choices(&found, id, name)));
    }
    let mut close: Vec<_> = known
        .iter()
        .map(|entry| {
            // Someone may type what a person is called, and then reads the username beside it.
            let known = [Some(text(&entry[name])), called(entry, name)];
            let score = known
                .into_iter()
                .flatten()
                .map(|name| strsim::jaro_winkler(&name.to_lowercase(), &wanted.to_lowercase()));
            (score.fold(0.0, f64::max), entry)
        })
        .filter(|(score, _)| *score > 0.8)
        .collect();
    close.sort_by(|(a, _), (b, _)| b.total_cmp(a));
    let close: Vec<_> = close.into_iter().take(3).map(|(_, entry)| entry).collect();
    let is_called = |entry: &&Value| {
        called(entry, name).is_some_and(|called| called.to_lowercase() == wanted.to_lowercase())
    };
    let (next, choices) = if close.iter().any(is_called) {
        let next = "Several people can be called the same, so give the username. Is it this one?";
        (next, choices(&close, id, name))
    } else if !close.is_empty() {
        ("Did you mean this?", choices(&close, id, name))
    } else if known.is_empty() || known.len() > FEW {
        ("Check the name.", Value::Null)
    } else {
        let all: Vec<_> = known.iter().collect();
        ("Check the name. These exist.", choices(&all, id, name))
    };
    let problem = Problem::new(
        "unknown_name",
        format!("There is no {what} {wanted}."),
        next,
    );
    Err(if choices.is_null() {
        problem
    } else {
        problem.with("choices", choices)
    })
}

/// What a person is called beside the username that names them. Nothing else has two names.
fn called<'a>(entry: &'a Value, name: &str) -> Option<&'a str> {
    person::name(entry).filter(|_| name == "username")
}

/// What someone can choose from. Whatever else is known tells those with the same name apart.
pub fn choices(known: &[&Value], id: &str, name: &str) -> Value {
    let one = |entry: &&Value| {
        let about = ["destination", "role", "about"].map(|field| &entry[field]);
        let about = about.into_iter().find_map(Value::as_str);
        let about = about.map(|about| {
            if entry["personal"] == true {
                format!("{about}, personal")
            } else {
                about.to_owned()
            }
        });
        let about = match (called(entry, name), about) {
            (Some(person), Some(about)) => Some(format!("{person}, {about}")),
            (person, about) => about.or_else(|| person.map(str::to_owned)),
        };
        json!({ "id": entry[id], "name": entry[name], "about": about })
    };
    known.iter().map(one).collect()
}

/// The start of an ID, which is enough to tell a few things apart and to name one of them.
pub fn short(id: &Value) -> &str {
    let id = text(id);
    id.get(..8).unwrap_or(id)
}

/// As the instance writes the IDs of workspaces, blocks, people and memberships.
pub fn is_id(value: &str) -> bool {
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
    fn someone_is_found_by_username_and_suggested_by_name() {
        let member = |id, username, name| json!({ "membership_id": id, "username": username, "name": name, "role": "editor" });
        let known = [
            member("a1", "nora", "Nora Berg"),
            member("b2", "nberg", "Nora Berg"),
            member("c3", "mia", "mia"),
        ];
        let find = |wanted| one("member", wanted, &known, "membership_id", "username");
        assert_eq!(find("NORA").unwrap()["membership_id"], "a1");
        // Nobody guesses which of the two it is.
        let both = Outcome::from(find("Nora Berg").unwrap_err()).output(None);
        assert_eq!(both["error"], "unknown_name");
        assert_eq!(
            both["choices"],
            json!([
                { "id": "a1", "name": "nora", "about": "Nora Berg, editor" },
                { "id": "b2", "name": "nberg", "about": "Nora Berg, editor" },
            ])
        );
        // It says why a name that is right does not do.
        let why = both["next"].as_str().unwrap();
        assert!(why.contains("give the username"), "{why}");
        let plain = Outcome::from(find("mira").unwrap_err()).output(None);
        assert_eq!(plain["next"], "Did you mean this?");
        assert_eq!(plain["choices"][0]["about"], "editor");
    }

    #[test]
    fn a_name_that_fits_several_names_them_all() {
        let known = || {
            vec![
                json!({ "block_id": "a1", "name": "CRM", "destination": "https://one.example/" }),
                json!({ "block_id": "b2", "name": "CRM", "destination": "https://one.example/",
                    "personal": true }),
                json!({ "block_id": "c3", "name": "Wiki", "destination": "https://wiki.example/" }),
            ]
        };
        let find = |wanted| one("block", wanted, &known(), "block_id", "name");
        assert_eq!(find("Wiki").unwrap()["block_id"], "c3");
        assert_eq!(find("b2").unwrap()["block_id"], "b2");
        let failure = |wanted| {
            let problem = Outcome::from(find(wanted).unwrap_err());
            problem.output(None)
        };
        let both = failure("CRM");
        assert_eq!(both["error"], "ambiguous_name");
        assert_eq!(
            both["choices"],
            json!([
                { "id": "a1", "name": "CRM", "about": "https://one.example/" },
                { "id": "b2", "name": "CRM", "about": "https://one.example/, personal" },
            ])
        );
        let mistyped = failure("Wkii");
        assert_eq!(mistyped["error"], "unknown_name");
        assert_eq!(mistyped["choices"][0]["name"], "Wiki");
        assert_eq!(mistyped["choices"].as_array().unwrap().len(), 1);
        // Nothing is close, so all of them are named.
        assert_eq!(failure("Invoices")["choices"].as_array().unwrap().len(), 3);
    }
}
