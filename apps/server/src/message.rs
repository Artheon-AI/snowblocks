//! The emails that Snowblocks sends, as plain text and as simple HTML.
//!
//! Names come from people, so they are shown as names and nothing else: on lines of their
//! own, in quotes, without anything that hides or reorders text, and so that no mail
//! program makes a link of them. The sender's name is always Snowblocks.
use std::fmt::Write as _;

use lettre::address::AddressError;
use lettre::message::header::{Header, HeaderName, HeaderValue};
use lettre::message::{Mailbox, Message, MultiPart};
use lettre::{Address, error::Error as MessageError};

/// Where a message goes, and which attempt it is.
pub(crate) struct Envelope<'a> {
    pub(crate) from: &'a Address,
    pub(crate) to: &'a Address,
    /// Names this attempt. Another one has another link, so it is another message.
    pub(crate) id: &'a str,
}

/// What a message is about. Times are in UTC.
pub(crate) enum Content<'a> {
    Invitation {
        link: &'a str,
        workspace: &'a str,
        invited_by: &'a str,
        role: &'a str,
        expires: &'a str,
    },
    /// A link to set a new password.
    Reset {
        link: &'a str,
        username: &'a str,
        expires: &'a str,
    },
    /// The code that proves that an address belongs to someone.
    Code {
        code: &'a str,
        username: &'a str,
        expires: &'a str,
    },
    /// Something happened to an account.
    Notice {
        what: Notice,
        username: &'a str,
        happened: &'a str,
    },
}

#[derive(Clone, Copy)]
pub(crate) enum Notice {
    PasswordChanged,
    PasswordReset,
    LinkMade,
    AddressChanged,
}

/// Tells other mail programs that nobody wrote this and nobody waits for an answer.
#[derive(Clone)]
struct AutoSubmitted;

impl Header for AutoSubmitted {
    fn name() -> HeaderName {
        HeaderName::new_from_ascii_str("Auto-Submitted")
    }
    fn parse(_: &str) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        Ok(Self)
    }
    fn display(&self) -> HeaderValue {
        HeaderValue::new(Self::name(), "auto-generated".to_owned())
    }
}

/// A name on one line, without characters that hide text or turn its direction around.
fn visible(name: &str) -> String {
    let shown: String = name
        .chars()
        .map(|c| if c.is_whitespace() { ' ' } else { c })
        .filter(|c| {
            !c.is_control()
                && !matches!(c,
                    '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}' | '\u{200e}' | '\u{200f}'
                    | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}'
                    | '\u{e0000}'..='\u{e007f}')
        })
        .collect();
    shown.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// The same name with an invisible joint after what mail programs look for in an address.
fn without_links(name: &str) -> String {
    let mut quiet = String::new();
    let mut rest = name.chars().peekable();
    while let Some(c) = rest.next() {
        quiet.push(c);
        if matches!(c, '.' | ':' | '/' | '@') && rest.peek().is_some_and(|next| *next != ' ') {
            quiet.push('\u{2060}');
        }
    }
    quiet
}

fn escape(text: &str) -> String {
    let mut safe = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '&' => safe.push_str("&amp;"),
            '<' => safe.push_str("&lt;"),
            '>' => safe.push_str("&gt;"),
            '"' => safe.push_str("&quot;"),
            '\'' => safe.push_str("&#39;"),
            c => safe.push(c),
        }
    }
    safe
}

const ONCE: &str = "The link works once, for whoever opens it first and joins. Don’t forward it.";
const UNEXPECTED: &str = "Didn’t expect this? You can ignore it. Nothing happens unless you open the link and choose to join, and no account was made for you. The names above were typed by people on that Snowblocks, so if you don’t know them, don’t join.";
const AUTOMATIC: &str = "Snowblocks sent this automatically. Nobody reads replies to it.";

/// A message before it is written down in either form.
struct Letter<'a> {
    subject: String,
    /// Names the message where a mail program reads it out.
    label: &'static str,
    heading: String,
    facts: Vec<(&'static str, String)>,
    /// A link, what to do with it in plain text, and what the button says.
    link: Option<(&'a str, &'static str, &'static str)>,
    code: Option<&'a str>,
    /// What to know about it.
    note: &'static str,
    /// What to do if it was not expected.
    unexpected: &'static str,
}

fn quoted(name: &str) -> String {
    format!("“{}”", without_links(&visible(name)))
}

impl Notice {
    /// What happened, what that means and what to do if it was not expected.
    const fn words(self) -> (&'static str, &'static str, &'static str) {
        match self {
            Self::PasswordChanged => (
                "Your password was changed",
                "Everywhere else you were signed in has been signed out.",
                "Wasn’t it you? Open Snowblocks, select Forgot your password? and set a new one. Then tell whoever runs this Snowblocks.",
            ),
            Self::PasswordReset => (
                "Your password was reset",
                "You were signed out everywhere. Sign in with the new password.",
                "Wasn’t it you? Open Snowblocks, select Forgot your password? and set a new one. Then tell whoever runs this Snowblocks.",
            ),
            Self::LinkMade => (
                "A link to reset your password was made",
                "An administrator of this Snowblocks made it. Whoever has the link can set a new password for you. Your password stays the same until then.",
                "Didn’t ask for it? Ask the administrator why. Settings → You shows who made it.",
            ),
            Self::AddressChanged => (
                "Your email address was changed or removed",
                "Snowblocks no longer uses this address for your account.",
                "Wasn’t it you? Someone may be using your account. Tell whoever runs this Snowblocks at once.",
            ),
        }
    }
}

impl<'a> Content<'a> {
    fn letter(&self, site: &str) -> Letter<'a> {
        let place = ("Snowblocks at", site.to_owned());
        let until = |expires: &str| ("Works until", format!("{expires} UTC"));
        match *self {
            Self::Invitation {
                link,
                workspace,
                invited_by,
                role,
                expires,
            } => Letter {
                subject: format!("Invitation to “{}” on Snowblocks", visible(workspace)),
                label: "Snowblocks invitation",
                heading: "You’re invited to a workspace on Snowblocks".to_owned(),
                facts: vec![
                    ("Workspace", quoted(workspace)),
                    (
                        "Invited by",
                        format!("{}, their username there", quoted(invited_by)),
                    ),
                    ("Your role", role.to_owned()),
                    place,
                    until(expires),
                ],
                link: Some((
                    link,
                    "Open this link to see the invitation and join:",
                    "See the invitation",
                )),
                code: None,
                note: ONCE,
                unexpected: UNEXPECTED,
            },
            Self::Reset {
                link,
                username,
                expires,
            } => Letter {
                subject: "Set a new Snowblocks password".to_owned(),
                label: "Snowblocks password",
                heading: "Set a new password".to_owned(),
                facts: vec![("Username", quoted(username)), place, until(expires)],
                link: Some((
                    link,
                    "Open this link to set a new password:",
                    "Set a new password",
                )),
                code: None,
                note: "The link works once, until a newer one is sent. A new password signs you out everywhere. Don’t forward this message.",
                unexpected: "Didn’t ask for this? You can ignore it. Your password stays the same. Anyone who knows your username can ask for this message.",
            },
            Self::Code {
                code,
                username,
                expires,
            } => Letter {
                subject: "Your Snowblocks code".to_owned(),
                label: "Snowblocks code",
                heading: "Confirm your email address".to_owned(),
                facts: vec![("Username", quoted(username)), place, until(expires)],
                link: None,
                code: Some(code),
                note: "Enter this code in Snowblocks, under Settings → You. Nobody from Snowblocks asks you for it.",
                unexpected: "Didn’t ask for this? You can ignore it. Someone may have mistyped their address, and without the code it is not used.",
            },
            Self::Notice {
                what,
                username,
                happened,
            } => {
                let (heading, note, unexpected) = what.words();
                Letter {
                    subject: format!("{heading} on Snowblocks"),
                    label: "Snowblocks account",
                    heading: heading.to_owned(),
                    facts: vec![
                        ("Username", quoted(username)),
                        place,
                        ("When", format!("{happened} UTC")),
                    ],
                    link: None,
                    code: None,
                    note,
                    unexpected,
                }
            }
        }
    }

    pub(crate) fn build(&self, to: &Envelope, site: &str) -> Result<Vec<u8>, MessageError> {
        let letter = self.letter(site);
        let message = Message::builder()
            .from(Mailbox::new(Some("Snowblocks".to_owned()), to.from.clone()))
            .to(Mailbox::new(None, to.to.clone()))
            .subject(&*letter.subject)
            .message_id(Some(format!("<{}@{}>", to.id, to.from.domain())))
            .date_now()
            .header(AutoSubmitted)
            .multipart(MultiPart::alternative_plain_html(
                letter.text(),
                letter.html(),
            ))?;
        Ok(message.formatted())
    }
}

impl Letter<'_> {
    fn text(&self) -> String {
        let mut text = format!("{}.\n\n", self.heading);
        for (label, value) in &self.facts {
            let _ = writeln!(text, "{label}: {value}");
        }
        if let Some((link, todo, _)) = self.link {
            let _ = write!(text, "\n{todo}\n\n{link}\n");
        }
        if let Some(code) = self.code {
            let _ = write!(text, "\nYour code: {code}\n");
        }
        let _ = write!(
            text,
            "\n{}\n\n{}\n\n{AUTOMATIC}\n",
            self.note, self.unexpected
        );
        text
    }

    fn html(&self) -> String {
        let mut rows = String::new();
        for (label, value) in &self.facts {
            let _ = write!(
                rows,
                r#"<tr><th scope="row" class="quiet" style="padding:6px 16px 6px 0;text-align:left;vertical-align:top;font-weight:400;white-space:nowrap;color:#50555c">{label}</th><td style="padding:6px 0;vertical-align:top;word-break:break-word;overflow-wrap:anywhere"><bdi>{}</bdi></td></tr>"#,
                escape(value)
            );
        }
        let link = self.link.map_or_else(String::new, |(link, _, button)| {
            let link = escape(link);
            format!(
                r#"<p style="margin:20px 0"><a class="join" href="{link}" style="display:inline-block;padding:11px 18px;border-radius:9px;background:#1c1f22;color:#fcfcfd;font-weight:500;text-decoration:none">{button}</a></p>
<p class="quiet" style="margin:0 0 4px;color:#50555c">Or open this address:</p>
<p style="margin:0 0 20px;word-break:break-all;overflow-wrap:anywhere;font-size:13px"><a class="address" href="{link}" style="color:#1c1f22">{link}</a></p>
"#
            )
        });
        let code = self.code.map_or_else(String::new, |code| {
            format!(
                r#"<p style="margin:20px 0;font-size:28px;font-weight:600;letter-spacing:4px">{}</p>
"#,
                escape(code)
            )
        });
        // A link brings its own distance to what follows.
        let gap = if self.link.is_none() && self.code.is_none() {
            "margin:20px 0 12px"
        } else {
            "margin:0 0 12px"
        };
        let Self {
            label,
            heading,
            note,
            unexpected,
            ..
        } = self;
        format!(
            r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>{label}</title>
<style>
:root {{ color-scheme: light dark; }}
@media (prefers-color-scheme: dark) {{
  body, .page {{ background: #1a1c1e !important; color: #eceef0 !important; }}
  .card {{ background: #222427 !important; border-color: #37393d !important; }}
  .quiet {{ color: #a9aeb5 !important; }}
  .join {{ background: #eceef0 !important; color: #1b1d20 !important; }}
  .address {{ color: #eceef0 !important; }}
}}
</style>
</head>
<body class="page" style="margin:0;padding:24px 12px;background:#eceeef;color:#1c1f22;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5">
<div class="card" role="article" aria-label="{label}" style="box-sizing:border-box;max-width:520px;margin:0 auto;padding:24px;background:#fcfcfd;border:1px solid #dadcdf;border-radius:14px">
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;font-weight:600">{heading}</h1>
<table role="table" style="width:100%;border-collapse:collapse;font-size:15px">{rows}</table>
{link}{code}<p style="{gap}">{note}</p>
<p class="quiet" style="margin:0 0 12px;color:#50555c">{unexpected}</p>
<p class="quiet" style="margin:0;color:#50555c">{AUTOMATIC}</p>
</div>
</body>
</html>
"#
        )
    }
}

/// An address that was checked when it was saved.
pub(crate) fn mailbox(address: &str) -> Result<Address, AddressError> {
    address.parse()
}

#[cfg(test)]
mod tests {
    use super::{Content, Envelope, visible, without_links};

    #[test]
    fn names_stay_names() {
        assert_eq!(
            visible("North\r\nBcc: x@example.com"),
            "North Bcc: x@example.com"
        );
        assert_eq!(visible("a\u{202e}moc.live\u{2066}b"), "amoc.liveb");
        assert_eq!(visible("  \u{2028}שלום  עולם "), "שלום עולם");
        assert_eq!(visible("👩\u{200d}🚀 Labs"), "👩\u{200d}🚀 Labs");
        assert_eq!(
            without_links("see https://evil.example now. ok"),
            "see https:\u{2060}/\u{2060}/\u{2060}evil.\u{2060}example now. ok"
        );
    }

    #[test]
    fn no_name_adds_a_header_or_markup() {
        let (from, to) = (
            "snowblocks@example.com".parse().expect("address"),
            "erin@example.com".parse().expect("address"),
        );
        let envelope = Envelope {
            from: &from,
            to: &to,
            id: "id",
        };
        let message = Content::Invitation {
            link: "https://snowblocks.example/join#a.b",
            workspace: "N\r\nBcc: victim@example.com\r\n\r\n<img src=x onerror=\"a\">",
            invited_by: "alex",
            role: "Editor",
            expires: "1 January 2027, 10:00",
        };
        let site = "https://snowblocks.example";
        let raw = message.build(&envelope, site).expect("message");
        let raw = String::from_utf8(raw).expect("ASCII");
        let head = raw.split("\r\n\r\n").next().expect("headers");
        assert!(!head.contains("\r\nBcc"), "{head}");
        assert!(!message.letter(site).html().contains("<img"));
        assert!(raw.is_ascii());
    }
}
