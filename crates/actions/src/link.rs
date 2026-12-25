//! Links that hand someone access: an invitation, or a new password for someone else.
//!
//! A link is `PAGE#INSTANCE.SECRET`, as the app makes and reads it. Whoever makes one draws the
//! secret and is the only one who ever sees it, so a lost answer loses the link too.
use serde_json::Value;

use crate::lookup::is_id;
use crate::outcome::{Outcome, Problem};
use crate::text;

pub fn link(page: &Value, instance_id: &Value, secret: &str) -> String {
    format!("{}#{}.{secret}", text(page), text(instance_id))
}

/// What whoever hands it over has to know, if nobody else can open it.
pub fn only_here(link: &str) -> Option<&'static str> {
    is_local(link).then_some(
        "Only the machine that runs this Snowblocks can open the link, because the instance has no \
         other address.",
    )
}

/// Whether nobody else can open it.
pub fn is_local(link: &str) -> bool {
    link.split_once("://").is_some_and(|(scheme, rest)| {
        let authority = rest.split('/').next().unwrap_or_default();
        snowblocks_local::is_local_authority(scheme, authority)
    })
}

/// The answer to making one got lost. Sending the same again needs the secret, which nobody has
/// seen, so `next` says what to do in its place.
pub fn unseen(outcome: Outcome, next: &str) -> Outcome {
    match outcome {
        Outcome::Unknown(problem) => {
            Outcome::Unknown(Problem::new(problem.error, problem.message, next))
        }
        other => other,
    }
}

/// What an invitation link says.
#[derive(Debug, PartialEq)]
pub(crate) struct Link {
    /// Whoever wrote the link chose it, so it is only shown.
    pub(crate) address: Option<String>,
    pub(crate) instance: String,
    pub(crate) secret: String,
}

impl Link {
    /// The first link in what someone pasted, which can be a whole message. The code has a fixed
    /// length, so whatever follows is left out.
    pub(crate) fn read(given: &str) -> Option<Self> {
        const PAGE: &str = "/join#";
        given.match_indices(PAGE).find_map(|(at, _)| {
            let code = given.get(at + PAGE.len()..)?;
            let (instance, secret) = (code.get(..36)?, code.get(37..69)?);
            let whole = is_id(instance)
                && code.get(36..37) == Some(".")
                && secret.bytes().all(|byte| byte.is_ascii_hexdigit());
            let before = given[..at]
                .split_whitespace()
                .next_back()
                .unwrap_or_default();
            let start = before.rfind("https://").or_else(|| before.rfind("http://"));
            whole.then(|| Self {
                address: start.map(|start| before[start..].to_owned()),
                instance: instance.to_lowercase(),
                secret: secret.to_lowercase(),
            })
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_link_to_this_machine_says_so() {
        assert!(only_here("http://127.0.0.1:3001/join#x").is_some());
        assert_eq!(only_here("https://blocks.example.com/join#x"), None);
    }

    #[test]
    fn a_link_is_found_in_a_message() {
        let (id, secret) = ("0b9d7c1e-1111-4222-8333-444455556666", "ab".repeat(16));
        let link = format!("https://blocks.example.com/join#{id}.{secret}");
        let found = |text: &str| Link::read(text);
        let expected = |address: Option<&str>| {
            Some(Link {
                address: address.map(str::to_owned),
                instance: id.to_owned(),
                secret: secret.clone(),
            })
        };
        let whole = expected(Some("https://blocks.example.com"));
        assert_eq!(found(&link), whole);
        assert_eq!(
            found(
                &link
                    .to_uppercase()
                    .replace("HTTPS", "https")
                    .replace("JOIN", "join")
            ),
            { expected(Some("https://BLOCKS.EXAMPLE.COM")) }
        );
        assert_eq!(found(&format!("Hi,\njoin here: <{link}>.\nNora")), whole);
        assert_eq!(
            found(&format!("https://x.example/join# or {link}Nora")),
            whole
        );
        assert_eq!(found(&format!("/join#{id}.{secret}")), expected(None));
        for wrong in [
            "",
            "https://blocks.example.com/join",
            &link[..link.len() - 1],
            &link.replace('.', "-"),
            &link.replace("/join", "/reset"),
        ] {
            assert_eq!(found(wrong), None, "{wrong}");
        }
        // A cut inside a letter of several bytes.
        assert_eq!(found(&format!("/join#{}é", &id[..35])), None);
    }
}
