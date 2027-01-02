//! What people are called. Everyone in a team sees the name, and the username stays what someone
//! types and what tells two people with the same name apart.
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use super::turn::{AccountTurn, person};
use crate::platform::{AccountContext, Database, Failure, stored_name};

/// Somebody that an answer names.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[schema(as = Person)]
pub(crate) struct Named {
    /// What they type to sign in. Nobody else on the instance has the same one.
    pub(crate) username: String,
    /// What they are called, which they choose themselves. Others can have the same one, so show
    /// the username beside it unless the two are equal.
    pub(crate) name: String,
}

impl Named {
    /// Whoever a query found. Without them it has neither.
    pub(crate) fn found(username: Option<String>, name: Option<String>) -> Option<Self> {
        Some(Self {
            username: username?,
            name: name?,
        })
    }
}

/// Characters that reorder the text around them, so a name could pass for another one or turn
/// around what stands beside it. Languages from right to left do not need them.
const fn reorders(char: char) -> bool {
    matches!(char, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

/// Characters that take a place and show nothing. They may be part of a name, as in a family of
/// emoji or in Persian, but there has to be something else.
const fn shows_nothing(char: char) -> bool {
    matches!(char,
        '\u{ad}' | '\u{34f}' | '\u{61c}' | '\u{115f}' | '\u{1160}' | '\u{17b4}' | '\u{17b5}'
        | '\u{180b}'..='\u{180f}' | '\u{200b}'..='\u{200f}' | '\u{2060}'..='\u{206f}'
        | '\u{2800}' | '\u{3164}' | '\u{fe00}'..='\u{fe0f}' | '\u{feff}' | '\u{ffa0}'
        | '\u{fff0}'..='\u{fffb}' | '\u{e0000}'..='\u{e0fff}')
}

/// The name of a person as it will be stored. Unlike a workspace or a block it can be anyone's
/// choice, so it may not pretend to be empty or change how the text around it reads.
fn stored(value: &str) -> Result<String, Failure> {
    let name = stored_name(value)?;
    let line_break = ['\u{2028}', '\u{2029}'];
    let shown = name
        .chars()
        .any(|char| !char.is_whitespace() && !shows_nothing(char));
    if !shown || name.contains(line_break) || name.contains(reorders) {
        return Err(Failure::InvalidName);
    }
    Ok(name)
}

#[derive(Serialize, Deserialize, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ChangeName {
    pub actor: AccountContext,
    /// The name that this replaces, as the person saw it.
    pub from: String,
    /// 1 to 100 characters. Spaces around it are left out.
    pub name: String,
}

/// Everyone who sees the person sees it from now on. It opens nothing, so it needs no password.
/// Repeating it changes nothing more.
pub(crate) async fn change_name(
    db: &Database,
    input: &ChangeName,
    token: &str,
) -> Result<(), Failure> {
    let name = match stored(&input.name) {
        Ok(name) => name,
        Err(invalid) => {
            // A field must not mask a session that ended.
            person(db, &input.actor, token).await?;
            return Err(invalid);
        }
    };
    let (mut turn, now) = AccountTurn::take(db, &input.actor, token).await?;
    if now.name == name {
        // They are called that. It is a retry after a lost reply.
        return Ok(());
    }
    if now.name != input.from {
        // A late retry would take back what they chose after it.
        return Err(Failure::NameChanged);
    }
    sqlx::query!("UPDATE accounts SET name = $2 WHERE id = $1", now.id, name)
        .execute(turn.db())
        .await?;
    turn.commit().await
}

#[cfg(test)]
mod tests {
    use super::stored;

    #[test]
    fn a_name_can_be_written_in_any_script() {
        for name in [
            "Nora Berg",
            "Žofie Nováková",
            "山田 花子",
            "محمد علی",
            "דנה לוי",
            "می\u{200c}خواهم",
            "O’Brien-Smith, Jr.",
            "👩\u{200d}👩\u{200d}👧",
            "X",
        ] {
            assert_eq!(stored(name).as_deref(), Ok(name));
        }
        assert_eq!(stored("  Nora Berg ").as_deref(), Ok("Nora Berg"));
    }

    #[test]
    fn a_name_has_1_to_100_characters() {
        // Characters and not bytes, so every script has the same room.
        for one in ["a", "花", "🙂"] {
            assert!(stored(&one.repeat(100)).is_ok());
            assert!(stored(&one.repeat(101)).is_err());
        }
        assert!(stored("").is_err());
    }

    #[test]
    fn a_name_shows_something_and_leaves_the_text_around_it_alone() {
        for name in [
            "   ",
            "\u{a0}",
            "\u{200b}",
            "\u{200d}\u{fe0f}",
            "\u{3164}",
            "\u{2800} \u{2800}",
            "Nora\nBerg",
            "Nora\u{0}",
            "\u{1b}[31mNora",
            "Nora\u{85}",
            "Nora\u{2028}Berg",
            "\u{202e}aroN",
            "Nora\u{2067}",
        ] {
            assert!(stored(name).is_err(), "{name:?} was accepted");
        }
    }
}
