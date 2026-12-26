//! Whether a client and a server fit together, though each may be updated without the other.
//!
//! The server says two whole numbers in its answer about its health. The command line and the
//! desktop app read them with the rules here before they send anything else. A browser gets its
//! page from the server. It can stay open while the server is updated, so it says its own level
//! with every private request, and the server decides.
use serde_json::Value;

/// What this server offers, and what a client of the same code knows.
///
/// Raise it by one with every change of the API that a client can tell: a new operation, a new
/// field in a request or an answer, a new reason to refuse something, or another meaning of what
/// there was. Several changes that are released together share one level. When a client sends
/// something new, add it to `ADDED` with this level, so that an older server never gets it.
///
/// Until the first release, everything counts as released together. A new operation or field then
/// stays at this level and needs no entry in `ADDED`.
pub const API_LEVEL: u32 = 3;

/// The oldest client that this server accepts.
///
/// Raise it when an older client would do something wrong here: an operation or a field that it
/// needs is gone or means something else, or the client is not safe to use any more. A page that is
/// open in a browser then asks to be loaded again. Everyone with an older one then has to update
/// before they can go on, so do it only for a way that is unsafe or cannot work any more. A security
/// fix removes the unsafe way at once. One that is only in a client also raises this number. It
/// protects honest people with an old client and stops no attacker. The checks of the server do
/// that.
pub const OLDEST_CLIENT: u32 = 3;

/// The oldest server that this client works with.
///
/// Raise it when the client cannot do without something that older servers lack. If only one
/// command or feature needs it, add that to `ADDED` instead, and the rest goes on working. People
/// cannot update a server that someone else runs. It is never 0, because a server that says no
/// level counts as 0.
pub const OLDEST_SERVER: u32 = 3;

/// Everything a client can send that came after `OLDEST_SERVER`, with the level that brought it.
/// The commands and features that use it say that they need a newer server.
///
/// Before the first release a change that breaks things may raise all three numbers at once, and
/// then nothing has to be listed.
const ADDED: &[Added] = &[];

const _: () = assert!(
    OLDEST_SERVER >= 1 && OLDEST_SERVER <= API_LEVEL && OLDEST_CLIENT <= API_LEVEL,
    "A server and a client of the same code have to fit."
);

/// A part of the API that older servers do not have.
#[derive(Debug, Clone, Copy)]
pub struct Added {
    /// As the API describes it, such as `/api/workspaces/{workspace_id}/open`.
    pub path: &'static str,
    /// Only this field of the request is new, wherever in it. None for the whole operation.
    pub field: Option<&'static str>,
    pub level: u32,
}

/// The command line or the desktop app, as far as levels go.
#[derive(Debug)]
pub struct Client {
    pub level: u32,
    pub oldest_server: u32,
    pub added: &'static [Added],
}

/// Why nothing more may be sent.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Misfit {
    /// Something else than Snowblocks answered.
    Stranger,
    ClientTooOld,
    ServerTooOld,
}

/// What a server does not know yet. Everything else works.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Lack {
    Operation,
    Field(&'static str),
}

/// A server that fits the client.
#[derive(Debug, Clone, Copy)]
pub struct Server {
    pub level: u32,
    client: &'static Client,
}

impl Client {
    /// What is built from this code.
    pub const TODAY: Self = Self {
        level: API_LEVEL,
        oldest_server: OLDEST_SERVER,
        added: ADDED,
    };

    /// Compare with what a server says about its health.
    ///
    /// # Errors
    /// Says which side has to be updated, or that no Snowblocks answered.
    pub fn meet(&'static self, health: &Value) -> Result<Server, Misfit> {
        if health["status"] != "ok" {
            return Err(Misfit::Stranger);
        }
        // A level that nobody can read is none.
        let said = |name: &str| {
            let level = health[name].as_u64().unwrap_or_default();
            u32::try_from(level).unwrap_or(u32::MAX)
        };
        let level = said("api_level");
        if self.level < said("oldest_client_level") {
            Err(Misfit::ClientTooOld)
        } else if level < self.oldest_server {
            Err(Misfit::ServerTooOld)
        } else {
            Ok(Server {
                level,
                client: self,
            })
        }
    }
}

impl Server {
    /// What this server lacks for a request to `path`, which may be a real path or a described
    /// one. Whatever it lacks may not be sent, because a server refuses what it does not know.
    #[must_use]
    pub fn lacks(&self, path: &str, body: Option<&Value>) -> Option<Lack> {
        let newer = |one: &&Added| one.level > self.level && leads_to(one.path, path);
        let mut newer = self.client.added.iter().filter(newer);
        newer.find_map(|one| match one.field {
            None => Some(Lack::Operation),
            Some(field) => body
                .is_some_and(|body| holds(body, field))
                .then_some(Lack::Field(field)),
        })
    }
}

fn leads_to(described: &str, path: &str) -> bool {
    let (mut parts, mut real) = (described.split('/'), path.split('/'));
    loop {
        match (parts.next(), real.next()) {
            (None, None) => return true,
            (Some(part), Some(real)) if part.starts_with('{') || part == real => {}
            _ => return false,
        }
    }
}

fn holds(body: &Value, field: &str) -> bool {
    match body {
        Value::Object(fields) => {
            fields.contains_key(field) || fields.values().any(|value| holds(value, field))
        }
        Value::Array(values) => values.iter().any(|value| holds(value, field)),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const NEWER: Client = Client {
        level: 5,
        oldest_server: 3,
        added: &[
            Added {
                path: "/api/workspaces/{workspace_id}/label",
                field: None,
                level: 4,
            },
            Added {
                path: "/api/workspaces/{workspace_id}/rename",
                field: Some("colour"),
                level: 5,
            },
        ],
    };

    fn health(level: u32, oldest_client: u32) -> Value {
        json!({ "status": "ok", "api_level": level, "oldest_client_level": oldest_client })
    }

    #[test]
    fn each_side_accepts_the_other_down_to_its_oldest_level() {
        for (level, oldest_client, expected) in [
            // The same, older and newer, all inside both ranges.
            (5, 1, Ok(5)),
            (3, 1, Ok(3)),
            (9, 5, Ok(9)),
            // One step outside.
            (9, 6, Err(Misfit::ClientTooOld)),
            (2, 1, Err(Misfit::ServerTooOld)),
        ] {
            let met = NEWER.meet(&health(level, oldest_client));
            assert_eq!(
                met.map(|server| server.level),
                expected,
                "{level} {oldest_client}"
            );
        }
    }

    #[test]
    fn a_server_that_says_no_level_is_too_old_also_for_the_first_client() {
        for health in [
            json!({ "status": "ok" }),
            json!({ "status": "ok", "api_level": null }),
            json!({ "status": "ok", "api_level": "1" }),
            json!({ "status": "ok", "api_level": -1 }),
        ] {
            assert_eq!(
                Client::TODAY.meet(&health).err(),
                Some(Misfit::ServerTooOld),
                "{health}"
            );
        }
    }

    #[test]
    fn whoever_does_not_answer_like_a_server_is_none() {
        for health in [
            json!({}),
            json!([]),
            json!({ "status": "fine", "api_level": 1 }),
        ] {
            assert_eq!(
                Client::TODAY.meet(&health).err(),
                Some(Misfit::Stranger),
                "{health}"
            );
        }
    }

    #[test]
    fn only_what_an_older_server_lacks_stays_here() {
        let label = "/api/workspaces/north/label";
        let rename = "/api/workspaces/north/rename";
        let (plain, colour) = (
            json!({ "name": "N" }),
            json!({ "name": "N", "colour": "blue" }),
        );
        let old = NEWER.meet(&health(3, 1)).unwrap();
        assert_eq!(old.lacks(label, None), Some(Lack::Operation));
        assert_eq!(old.lacks(rename, Some(&plain)), None);
        assert_eq!(
            old.lacks(rename, Some(&colour)),
            Some(Lack::Field("colour"))
        );
        assert_eq!(old.lacks("/api/workspaces/north/label/more", None), None);
        assert_eq!(old.lacks("/api/workspaces", None), None);
        let between = NEWER.meet(&health(4, 1)).unwrap();
        assert_eq!(between.lacks(label, None), None);
        assert_eq!(
            between.lacks(rename, Some(&colour)),
            Some(Lack::Field("colour"))
        );
        let new = NEWER.meet(&health(5, 1)).unwrap();
        assert_eq!(new.lacks(rename, Some(&colour)), None);
    }

    #[test]
    fn a_page_says_the_level_of_its_server() {
        let page = include_str!("../../../packages/api-client/src/index.ts");
        let said = format!("export const API_LEVEL = {API_LEVEL};");
        assert!(page.contains(&said), "The page has to say {said}");
    }

    #[test]
    fn a_server_and_a_client_of_today_fit() {
        let today = health(API_LEVEL, OLDEST_CLIENT);
        assert_eq!(
            Client::TODAY.meet(&today).map(|server| server.level),
            Ok(API_LEVEL)
        );
    }
}
