//! Links that hand someone access: an invitation, or a new password for someone else.
//!
//! A link is `PAGE#INSTANCE.SECRET`, as the app makes and reads it. Whoever makes one draws the
//! secret and is the only one who ever sees it, so a lost answer loses the link too.
use serde_json::Value;

use crate::ask::text;
use crate::outcome::{Outcome, Problem};
use crate::text::Text;

pub(crate) fn link(page: &Value, instance_id: &Value, secret: &str) -> String {
    format!("{}#{}.{secret}", text(page), text(instance_id))
}

/// The answer to making one got lost. Sending the same again needs the secret, which nobody has
/// seen, so `next` says what to do in its place.
pub(crate) fn unseen(outcome: Outcome, next: &str) -> Outcome {
    match outcome {
        Outcome::Unknown(problem) => {
            Outcome::Unknown(Problem::new(problem.error, problem.message, next))
        }
        other => other,
    }
}

/// Whether nobody else can open it.
pub(crate) fn is_local(link: &str) -> bool {
    link.split_once("://").is_some_and(|(scheme, rest)| {
        let authority = rest.split('/').next().unwrap_or_default();
        snowblocks_local::is_local_authority(scheme, authority)
    })
}

/// Say so if nobody else can open it.
pub(crate) fn for_whom(made: Text, link: &str) -> Text {
    if is_local(link) {
        made.line("Only this machine can open it, because the instance has no other address.")
    } else {
        made
    }
}
