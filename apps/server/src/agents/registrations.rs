//! How a program registers itself (RFC 7591). Anyone can, so nothing here is proven: the name is
//! what the program says about itself, and only the place where it is sent back to is held to.
use serde::Deserialize;
use url::{Host, Url};
use uuid::Uuid;

use super::http::Refusal;
use crate::accounts::{REGISTRATIONS_OF_AGENTS, reserve, shown_name};
use crate::platform::Database;

/// More than any program asks for, and few enough to keep the table small.
const MOST_REDIRECTS: usize = 10;
const LONGEST_REDIRECTS: usize = 1000;

/// What it says about itself. The rest does not matter here, and RFC 7591 says to ignore it.
#[derive(Deserialize)]
pub(super) struct Registration {
    client_name: Option<String>,
    #[serde(default)]
    redirect_uris: Vec<String>,
}

pub(super) struct Registered {
    pub(super) id: Uuid,
    pub(super) name: String,
    pub(super) redirects: Vec<String>,
    pub(super) at: i64,
}

/// Where someone's browser goes with the answer.
#[derive(Debug, PartialEq, Eq)]
pub(super) enum Place {
    /// A program that listens on the machine with the browser.
    ThisMachine,
    /// A website, by its host.
    Website(String),
}

/// Reads an address that a program wants to be sent back to. Nothing if it is none that we send
/// anyone to: a website has to use HTTPS, and only this machine itself does without.
fn place(redirect: &str) -> Option<(Url, Place)> {
    // `Url` leaves out line breaks and the like, and then it is not what the program said.
    if !redirect.bytes().all(|b| b.is_ascii_graphic()) {
        return None;
    }
    let url = Url::parse(redirect).ok()?;
    let local = match url.host()? {
        Host::Domain(name) => name == "localhost",
        Host::Ipv4(ip) => ip.is_loopback(),
        Host::Ipv6(ip) => ip.is_loopback(),
    };
    let allowed = match url.scheme() {
        "https" => true,
        "http" => local,
        _ => false,
    };
    if !allowed
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    let place = if local {
        Place::ThisMachine
    } else {
        let host = url.host_str()?;
        Place::Website(match url.port() {
            Some(port) => format!("{host}:{port}"),
            None => host.to_owned(),
        })
    };
    Some((url, place))
}

/// Whether a program may be sent to `asked`, and where that is. It has to be exactly what it
/// registered. Only the port may differ on the machine of the person, because a program gets
/// another one each time (RFC 8252, section 7.3).
pub(super) fn registered(redirects: &[String], asked: &str) -> Option<Place> {
    let (url, place) = place(asked)?;
    let without_port =
        |mut url: Url| (url.scheme() == "http" && url.set_port(None).is_ok()).then_some(url);
    let free = without_port(url);
    let fits = |known: &String| {
        known == asked
            || free.is_some()
                && self::place(known).and_then(|(known, _)| without_port(known)) == free
    };
    redirects.iter().any(fits).then_some(place)
}

/// The website that a redirect leads to, or none if it is a program on the person's machine.
pub(super) fn website(redirect: &str) -> Option<String> {
    match place(redirect)?.1 {
        Place::Website(host) => Some(host),
        Place::ThisMachine => None,
    }
}

/// Register a program for this address of the instance.
pub(super) async fn register(
    db: &Database,
    input: Registration,
    address: &str,
) -> Result<Registered, Refusal> {
    let redirects = input.redirect_uris;
    let length: usize = redirects.iter().map(String::len).sum();
    if redirects.is_empty()
        || redirects.len() > MOST_REDIRECTS
        || length > LONGEST_REDIRECTS
        || redirects.iter().any(|redirect| place(redirect).is_none())
    {
        return Err(Refusal::InvalidRedirect);
    }
    // One without a name is no reason to fail, and the page then says that it has none.
    let name = input.client_name.unwrap_or_default();
    let name = shown_name(&name).unwrap_or_else(|_| "An agent without a name".to_owned());
    reserve(db, REGISTRATIONS_OF_AGENTS, "").await?;
    let made = sqlx::query!(
        r#"INSERT INTO agent_clients (address, name, redirects) VALUES ($1, $2, $3)
        RETURNING id, extract(epoch FROM created_at)::bigint AS "at!""#,
        address,
        name,
        &redirects,
    )
    .fetch_one(db.pool()?)
    .await?;
    Ok(Registered {
        id: made.id,
        name,
        redirects,
        at: made.at,
    })
}

#[cfg(test)]
mod tests {
    use super::{Place, registered};

    fn website(host: &str) -> Place {
        Place::Website(host.to_owned())
    }

    #[test]
    fn someone_is_only_sent_where_the_program_registered() {
        let here = Some(Place::ThisMachine);
        for (known, asked, place) in [
            // On this machine only the port may differ.
            (
                "http://127.0.0.1/callback",
                "http://127.0.0.1:49321/callback",
                here,
            ),
            (
                "http://localhost:1/callback",
                "http://localhost:2/callback",
                Some(Place::ThisMachine),
            ),
            (
                "http://[::1]:1/callback",
                "http://[::1]:2/callback",
                Some(Place::ThisMachine),
            ),
            (
                "http://localhost:1/callback",
                "http://127.0.0.1:1/callback",
                None,
            ),
            (
                "http://localhost:1/callback",
                "http://localhost:1/other",
                None,
            ),
            (
                "http://localhost:1/callback",
                "http://localhost:1/callback?to=x",
                None,
            ),
            (
                "http://localhost:1/callback",
                "http://localhost.evil.example:1/callback",
                None,
            ),
            (
                "http://localhost:1/callback",
                "https://localhost:1/callback",
                None,
            ),
            // A website has to be exactly the same.
            (
                "https://chat.example/back",
                "https://chat.example/back",
                Some(website("chat.example")),
            ),
            (
                "https://chat.example/back",
                "https://chat.example:8443/back",
                None,
            ),
            (
                "https://chat.example/back",
                "https://chat.example/back/",
                None,
            ),
            (
                "https://chat.example/back",
                "https://chat.example/back?x=1",
                None,
            ),
            (
                "https://chat.example/back",
                "https://evil.example/back",
                None,
            ),
        ] {
            let found = registered(&[known.to_owned()], asked);
            assert_eq!(found, place, "{known} {asked}");
        }
    }

    #[test]
    fn nobody_is_sent_to_an_address_that_is_no_place_for_a_code() {
        for asked in [
            "http://chat.example/back",
            "javascript:alert(1)",
            "data:text/html,x",
            "file:///etc/passwd",
            "cursor://callback",
            "https://chat.example/back#part",
            "https://person@chat.example/back",
            "https://chat.example@evil.example/back",
            "https://chat.example/ba\nck",
            "/back",
            "",
        ] {
            // Not even if it was registered somehow.
            assert_eq!(registered(&[asked.to_owned()], asked), None, "{asked:?}");
        }
    }

    #[test]
    fn a_website_is_shown_as_browsers_write_its_host() {
        let asked = "https://CHAT.example:8443/back";
        assert_eq!(
            registered(&[asked.to_owned()], asked),
            Some(website("chat.example:8443"))
        );
        // Letters that look like others do not pass for them.
        let asked = "https://xn--chat-7qa.example/back";
        assert_eq!(
            registered(&[asked.to_owned()], asked),
            Some(website("xn--chat-7qa.example"))
        );
    }
}
