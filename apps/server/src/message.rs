//! The email that carries an invitation, as plain text and as simple HTML.
//!
//! Names come from people, so they are shown as names and nothing else: on lines of their
//! own, in quotes, without anything that hides or reorders text, and so that no mail
//! program makes a link of them. The sender's name is always Snowblocks.
use std::fmt::Write as _;

use lettre::address::AddressError;
use lettre::message::header::{Header, HeaderName, HeaderValue};
use lettre::message::{Mailbox, Message, MultiPart};
use lettre::{Address, error::Error as MessageError};

pub(crate) struct InvitationMessage<'a> {
    pub(crate) from: &'a Address,
    pub(crate) to: &'a Address,
    /// Names this attempt. Another one has another link, so it is another message.
    pub(crate) id: &'a str,
    pub(crate) link: &'a str,
    /// The address of the instance.
    pub(crate) site: &'a str,
    pub(crate) workspace: &'a str,
    pub(crate) invited_by: &'a str,
    pub(crate) role: &'a str,
    /// In UTC.
    pub(crate) expires: &'a str,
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

impl InvitationMessage<'_> {
    fn facts(&self) -> [(&'static str, String); 5] {
        [
            (
                "Workspace",
                format!("“{}”", without_links(&visible(self.workspace))),
            ),
            (
                "Invited by",
                format!(
                    "“{}”, their username there",
                    without_links(&visible(self.invited_by))
                ),
            ),
            ("Your role", self.role.to_owned()),
            ("Snowblocks at", self.site.to_owned()),
            ("Works until", format!("{} UTC", self.expires)),
        ]
    }

    fn text(&self) -> String {
        let mut text = "You’re invited to a workspace on Snowblocks.\n\n".to_owned();
        for (label, value) in self.facts() {
            let _ = writeln!(text, "{label}: {value}");
        }
        let _ = write!(
            text,
            "\nOpen this link to see the invitation and join:\n\n{}\n\n{ONCE}\n\n{UNEXPECTED}\n\n{AUTOMATIC}\n",
            self.link
        );
        text
    }

    fn html(&self) -> String {
        let mut rows = String::new();
        for (label, value) in self.facts() {
            let _ = write!(
                rows,
                r#"<tr><th scope="row" class="quiet" style="padding:6px 16px 6px 0;text-align:left;vertical-align:top;font-weight:400;white-space:nowrap;color:#50555c">{label}</th><td style="padding:6px 0;vertical-align:top;word-break:break-word;overflow-wrap:anywhere"><bdi>{}</bdi></td></tr>"#,
                escape(&value)
            );
        }
        let link = escape(self.link);
        format!(
            r#"<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>Snowblocks invitation</title>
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
<div class="card" role="article" aria-label="Snowblocks invitation" style="box-sizing:border-box;max-width:520px;margin:0 auto;padding:24px;background:#fcfcfd;border:1px solid #dadcdf;border-radius:14px">
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;font-weight:600">You’re invited to a workspace on Snowblocks</h1>
<table role="table" style="width:100%;border-collapse:collapse;font-size:15px">{rows}</table>
<p style="margin:20px 0"><a class="join" href="{link}" style="display:inline-block;padding:11px 18px;border-radius:9px;background:#1c1f22;color:#fcfcfd;font-weight:500;text-decoration:none">See the invitation</a></p>
<p class="quiet" style="margin:0 0 4px;color:#50555c">Or open this address:</p>
<p style="margin:0 0 20px;word-break:break-all;overflow-wrap:anywhere;font-size:13px"><a class="address" href="{link}" style="color:#1c1f22">{link}</a></p>
<p style="margin:0 0 12px">{ONCE}</p>
<p class="quiet" style="margin:0 0 12px;color:#50555c">{UNEXPECTED}</p>
<p class="quiet" style="margin:0;color:#50555c">{AUTOMATIC}</p>
</div>
</body>
</html>
"#
        )
    }

    pub(crate) fn build(&self) -> Result<Vec<u8>, MessageError> {
        let message = Message::builder()
            .from(Mailbox::new(
                Some("Snowblocks".to_owned()),
                self.from.clone(),
            ))
            .to(Mailbox::new(None, self.to.clone()))
            .subject(format!(
                "Invitation to “{}” on Snowblocks",
                visible(self.workspace)
            ))
            .message_id(Some(format!("<{}@{}>", self.id, self.from.domain())))
            .date_now()
            .header(AutoSubmitted)
            .multipart(MultiPart::alternative_plain_html(self.text(), self.html()))?;
        Ok(message.formatted())
    }
}

/// An address that was checked when it was saved.
pub(crate) fn mailbox(address: &str) -> Result<Address, AddressError> {
    address.parse()
}

#[cfg(test)]
mod tests {
    use super::{InvitationMessage, visible, without_links};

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
        let message = InvitationMessage {
            from: &from,
            to: &to,
            id: "id",
            link: "https://snowblocks.example/join#a.b",
            site: "https://snowblocks.example",
            workspace: "N\r\nBcc: victim@example.com\r\n\r\n<img src=x onerror=\"a\">",
            invited_by: "alex",
            role: "Editor",
            expires: "1 January 2027, 10:00",
        };
        let raw = String::from_utf8(message.build().expect("message")).expect("ASCII");
        let head = raw.split("\r\n\r\n").next().expect("headers");
        assert!(!head.contains("\r\nBcc"), "{head}");
        assert!(!message.html().contains("<img"));
        assert!(raw.is_ascii());
    }
}
