//! What an account may be called, and what its password has to be.
use email_address::{EmailAddress, Options};

pub(crate) fn valid_username(username: &str) -> bool {
    (1..=64).contains(&username.len())
        && username
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-' | b'.'))
}

/// The one check of an email address. It allows only ASCII, so that PostgreSQL compares the
/// letter case in the same way whatever its locale. Browsers write other domains that way too.
pub(crate) fn valid_email(email: &str) -> bool {
    let options = Options::default()
        .with_required_tld()
        .without_domain_literal()
        .without_display_text();
    email.len() <= 254
        && email.bytes().all(|c| c.is_ascii_graphic())
        && EmailAddress::parse_with_options(email, options).is_ok()
}

/// Whether an account could have this name. A username has no `@` and every address has one,
/// so the two never stand for different accounts.
pub(crate) fn possible_name(name: &str) -> bool {
    valid_username(name) || (name.len() <= 254 && name.contains('@'))
}

/// What people reach for when they have to make a password longer. Longest first.
const OBVIOUS: [&str; 22] = [
    "abcdefghijklmnopqrstuvwxyz",
    "administrator",
    "qwertyuiop",
    "1234567890",
    "snowblocks",
    "123456789",
    "asdfghjkl",
    "12345678",
    "iloveyou",
    "password",
    "passwort",
    "changeme",
    "letmein",
    "welcome",
    "zxcvbnm",
    "secret",
    "qwerty",
    "admin",
    "login",
    "1234",
    "asdf",
    "abc",
];

/// Long enough, and not made of what everyone tries first. NIST SP 800-63B-4 asks for 15
/// characters where a password is all there is, for a list of obvious ones to refuse, and
/// against rules such as one digit and one capital. What is left without the obvious parts
/// has to be six characters, and there have to be six different ones.
pub(crate) fn valid_password(password: &str, username: &str, email: &str) -> bool {
    if !(15..=256).contains(&password.chars().count()) {
        return false;
    }
    let lower = password.to_lowercase();
    let mut rest = lower.clone();
    // Both names sign in. The address goes first, because the username may be a part of it.
    for name in [email, username] {
        if name.len() >= 3 {
            rest = rest.replace(&name.to_lowercase(), "");
        }
    }
    for obvious in OBVIOUS {
        rest = rest.replace(obvious, "");
    }
    let counts = |c: &char| c.is_alphanumeric() || !c.is_ascii();
    let different: std::collections::HashSet<char> = lower.chars().filter(counts).collect();
    rest.chars().filter(counts).count() >= 6 && different.len() >= 6
}

#[cfg(test)]
mod tests {
    use super::{valid_email, valid_password};

    #[test]
    fn an_email_address_is_whole_and_nothing_else() {
        for good in [
            "erin@example.com",
            "Erin.Petersen+north@mail.example.co.uk",
            "o'brien@xn--mller-kva.example",
        ] {
            assert!(valid_email(good), "{good}");
        }
        for bad in [
            "",
            "erin",
            "erin@",
            "@example.com",
            "erin@example",
            "erin@[127.0.0.1]",
            "erin petersen@example.com",
            " erin@example.com",
            "Erin <erin@example.com>",
            "erin@example.com\n",
            "müller@example.com",
            &format!("{}@example.com", "x".repeat(250)),
        ] {
            assert!(!valid_email(bad), "{bad}");
        }
    }

    #[test]
    fn a_password_is_long_and_not_obvious() {
        for good in [
            "correct horse battery",
            "a long synthetic password",
            "Příliš žluťoučký kůň",
            "840275196304718",
            "パスワードはとても長くて安全です",
        ] {
            assert!(valid_password(good, "erin", "erin@example.com"), "{good}");
        }
        for bad in [
            "too short",
            "               ",
            "aaaaaaaaaaaaaaaaaaaa",
            "password12345678",
            "Password1234!!!!!!!",
            "qwertyuiopasdfghjkl",
            "abcababcababcababc",
            "erin.petersen erin.petersen",
            "snowblocks snowblocks",
            "................................",
            &"long and different ".repeat(20),
        ] {
            assert!(
                !valid_password(bad, "erin.petersen", "erin@example.com"),
                "{bad}"
            );
        }
        // Either name signs in, so neither is a secret.
        for bad in ["founder@example.com", "Founder@Example.com 1234"] {
            assert!(!valid_password(bad, "erin", "founder@example.com"), "{bad}");
        }
    }
}
