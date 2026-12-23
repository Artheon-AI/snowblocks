//! The operator's mail server: how it is set up, and one conversation with it.
//!
//! What it says is never logged or passed on, because it can repeat the recipient's
//! address. A log line has the step and the number of the reply.
use std::error::Error as _;
use std::fmt;
use std::net::Ipv6Addr;
use std::time::Duration;

use email_address::{EmailAddress, Options};
use lettre::Address;
use lettre::transport::smtp::authentication::{Credentials, Mechanism};
use lettre::transport::smtp::client::{AsyncSmtpConnection, Certificate, TlsParameters};
use lettre::transport::smtp::commands::{Data, Mail as MailFrom, Rcpt};
use lettre::transport::smtp::extension::ClientId;
use lettre::transport::smtp::response::Severity;
use snowblocks_local::port;
use tokio::time::timeout;

/// How long the mail server may think about one step before the message is handed over.
const STEP: Duration = Duration::from_secs(20);
/// And about the message itself, which it may scan first.
const ANSWER: Duration = Duration::from_secs(60);
/// Longer than everything until the message is handed over, and than everything after it.
/// Only a server that died, or lost its database, lets this pass.
pub(crate) const LEASE: Duration = Duration::from_secs(120);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Encryption {
    /// Upgrade an ordinary connection before anything private is said, usually on port 587.
    StartTls,
    /// From the first byte, usually on port 465.
    Tls,
    /// Only to a mail server on this computer.
    None,
}

#[derive(Clone, PartialEq, Eq)]
pub(crate) struct MailServer {
    host: String,
    port: u16,
    encryption: Encryption,
    sign_in: Option<(String, String)>,
    from: Address,
    /// A certificate to trust besides those that this computer trusts.
    authority: Option<Vec<u8>>,
}

impl fmt::Debug for MailServer {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("MailServer").finish_non_exhaustive()
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) enum MailSetting {
    #[default]
    Off,
    /// Something is set that cannot work. Says what, without the value.
    Wrong(&'static str),
    On(MailServer),
}

/// One mailbox, in the plain form that every mail server takes.
pub(crate) fn valid_address(value: &str) -> bool {
    value.len() <= 254
        && value.is_ascii()
        && !value.contains(|c: char| c.is_ascii_control() || matches!(c, ' ' | '"' | '<' | '>'))
        && EmailAddress::parse_with_options(
            value,
            Options::default()
                .without_display_text()
                .without_domain_literal()
                .with_required_tld(),
        )
        .is_ok()
        && value.parse::<Address>().is_ok()
}

impl MailSetting {
    pub(crate) fn from_vars(get: impl Fn(&str) -> Option<String>) -> Self {
        // `.env` files leave a setting empty to turn it off.
        let get = |key: &str| get(key).filter(|value| !value.trim().is_empty());
        let keys = [
            "HOST",
            "PORT",
            "TLS",
            "USERNAME",
            "PASSWORD_FILE",
            "FROM",
            "CA_FILE",
        ];
        if keys
            .iter()
            .all(|key| get(&format!("SNOWBLOCKS_SMTP_{key}")).is_none())
        {
            return Self::Off;
        }
        MailServer::from_vars(get).map_or_else(Self::Wrong, Self::On)
    }
}

impl MailServer {
    fn from_vars(get: impl Fn(&str) -> Option<String>) -> Result<Self, &'static str> {
        let host = get("SNOWBLOCKS_SMTP_HOST")
            .ok_or("SNOWBLOCKS_SMTP_HOST is missing")?
            .trim()
            .to_owned();
        let named = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '-');
        // Colons belong to an IPv6 address, and to nothing else that is a host.
        if !host.chars().all(named) && host.parse::<Ipv6Addr>().is_err() {
            return Err("SNOWBLOCKS_SMTP_HOST must be a host name without a port or scheme");
        }
        let encryption = match get("SNOWBLOCKS_SMTP_TLS").as_deref() {
            None | Some("starttls") => Encryption::StartTls,
            Some("tls") => Encryption::Tls,
            Some("none") => Encryption::None,
            _ => return Err("SNOWBLOCKS_SMTP_TLS must be starttls, tls or none"),
        };
        if encryption == Encryption::None
            && !["localhost", "127.0.0.1", "::1"].contains(&host.as_str())
        {
            return Err(
                "SNOWBLOCKS_SMTP_TLS=none sends invitations and the password in plain text, so it only works with a mail server on this computer",
            );
        }
        let number = match get("SNOWBLOCKS_SMTP_PORT") {
            Some(raw) => port("SNOWBLOCKS_SMTP_PORT", &raw)
                .map_err(|_| "SNOWBLOCKS_SMTP_PORT must be a decimal TCP port from 1 to 65535")?,
            None => match encryption {
                Encryption::StartTls => 587,
                Encryption::Tls => 465,
                Encryption::None => 25,
            },
        };
        let sign_in = match (
            get("SNOWBLOCKS_SMTP_USERNAME"),
            get("SNOWBLOCKS_SMTP_PASSWORD_FILE"),
        ) {
            (None, None) => None,
            (Some(username), Some(file)) => {
                let password = std::fs::read_to_string(file)
                    .map_err(|_| "SNOWBLOCKS_SMTP_PASSWORD_FILE cannot be read")?;
                let password = password.trim_end_matches(['\r', '\n']);
                if password.is_empty() || password.contains(char::is_control) {
                    return Err(
                        "SNOWBLOCKS_SMTP_PASSWORD_FILE must contain the password on one line",
                    );
                }
                Some((username, password.to_owned()))
            }
            _ => {
                return Err(
                    "SNOWBLOCKS_SMTP_USERNAME and SNOWBLOCKS_SMTP_PASSWORD_FILE belong together. Set both, or neither",
                );
            }
        };
        let from = get("SNOWBLOCKS_SMTP_FROM")
            .ok_or("SNOWBLOCKS_SMTP_FROM is missing")
            .and_then(|from| {
                Some(from.trim())
                    .filter(|from| valid_address(from))
                    .and_then(|from| from.parse().ok())
                    .ok_or("SNOWBLOCKS_SMTP_FROM must be one plain address, such as snowblocks@example.com")
            })?;
        let authority = get("SNOWBLOCKS_SMTP_CA_FILE")
            .map(|file| std::fs::read(file).map_err(|_| "SNOWBLOCKS_SMTP_CA_FILE cannot be read"))
            .transpose()?;
        let server = Self {
            host,
            port: number,
            encryption,
            sign_in,
            from,
            authority,
        };
        server.tls()?;
        Ok(server)
    }

    pub(crate) const fn from(&self) -> &Address {
        &self.from
    }

    /// Always checks the certificate and its name.
    fn tls(&self) -> Result<TlsParameters, &'static str> {
        let wrong = "SNOWBLOCKS_SMTP_CA_FILE must be one certificate in PEM format";
        let mut tls = TlsParameters::builder(self.host.clone());
        if let Some(authority) = &self.authority {
            tls = tls.add_root_certificate(Certificate::from_pem(authority).map_err(|_| wrong)?);
        }
        tls.build().map_err(|_| wrong)
    }

    /// Connect, make sure who it is, and sign in.
    pub(crate) async fn open(&self, hello: &ClientId) -> Result<Conversation, Trouble> {
        let tls = self
            .tls()
            .map_err(|_| Trouble::settings(Step::Certificate))?;
        let implicit = (self.encryption == Encryption::Tls).then(|| tls.clone());
        let connecting = AsyncSmtpConnection::connect_tokio1(
            (self.host.as_str(), self.port),
            Some(STEP),
            hello,
            implicit,
            None,
        );
        let mut smtp = step(Step::Connection, connecting).await?;
        if self.encryption == Encryption::StartTls {
            // Fails if the server does not offer it. Nothing goes on in plain text.
            step(Step::Certificate, smtp.starttls(tls, hello)).await?;
        }
        if let Some((username, password)) = &self.sign_in {
            let credentials = Credentials::new(username.clone(), password.clone());
            let mechanisms = [Mechanism::Plain, Mechanism::Login];
            step(Step::SignIn, smtp.auth(&mechanisms, &credentials)).await?;
        }
        Ok(Conversation(smtp))
    }
}

/// Where a conversation was when it failed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Step {
    Connection,
    Certificate,
    SignIn,
    Sender,
    Recipient,
    Content,
}

/// Why an email was not sent, for managers.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "lowercase")]
pub(crate) enum EmailProblem {
    /// Nobody answered, or the connection broke. It is tried again.
    Unreachable,
    /// The mail server asked to come back later. It is tried again.
    Busy,
    /// The mail server does not take mail for this address.
    Address,
    /// The mail server does not want this message.
    Refused,
    /// Whoever runs the instance has to change something first.
    Settings,
}

impl EmailProblem {
    pub(crate) const fn name(self) -> &'static str {
        match self {
            Self::Unreachable => "unreachable",
            Self::Busy => "busy",
            Self::Address => "address",
            Self::Refused => "refused",
            Self::Settings => "settings",
        }
    }

    pub(crate) fn read(name: &str) -> Option<Self> {
        [
            Self::Unreachable,
            Self::Busy,
            Self::Address,
            Self::Refused,
            Self::Settings,
        ]
        .into_iter()
        .find(|problem| problem.name() == name)
    }

    /// Whether the same attempt can work later without anyone doing something.
    pub(crate) const fn passes(self) -> bool {
        matches!(self, Self::Unreachable | Self::Busy)
    }
}

/// An attempt that certainly did not send anything.
#[derive(Debug)]
pub(crate) struct Trouble {
    pub(crate) problem: EmailProblem,
    pub(crate) step: Step,
    pub(crate) code: Option<u16>,
}

impl Trouble {
    const fn settings(step: Step) -> Self {
        Self {
            problem: EmailProblem::Settings,
            step,
            code: None,
        }
    }

    fn new(step: Step, error: &lettre::transport::smtp::Error) -> Self {
        let mut sources = std::iter::successors(error.source(), |error| (*error).source());
        let problem = if error.is_transient() {
            EmailProblem::Busy
        } else if error.is_permanent() {
            // "5.7.1" and its like are about who may send, whatever they answer.
            let policy = sources
                .next()
                .is_some_and(|reply| reply.to_string().starts_with("5.7."));
            match step {
                Step::Recipient if !policy => EmailProblem::Address,
                Step::Content => EmailProblem::Refused,
                _ => EmailProblem::Settings,
            }
        } else if error.is_client()
            || error.is_tls()
            // The network answers with an I/O error. What else can fail before there is a
            // conversation is the certificate or its name.
            || (!error.is_response() && !sources.any(<dyn std::error::Error>::is::<std::io::Error>))
        {
            EmailProblem::Settings
        } else {
            EmailProblem::Unreachable
        };
        Self {
            problem,
            step,
            code: error.status().map(Into::into),
        }
    }
}

async fn step<T>(
    at: Step,
    work: impl Future<Output = Result<T, lettre::transport::smtp::Error>>,
) -> Result<T, Trouble> {
    match timeout(STEP, work).await {
        Ok(result) => result.map_err(|error| Trouble::new(at, &error)),
        Err(_) => Err(Trouble {
            problem: EmailProblem::Unreachable,
            step: at,
            code: None,
        }),
    }
}

/// What the mail server made of a message that it was given.
pub(crate) enum Answer {
    Accepted,
    /// It said that it did not take it.
    Refused(Trouble),
    /// The connection broke, or it never answered. It may have the message.
    Unknown,
}

pub(crate) struct Conversation(AsyncSmtpConnection);

impl Conversation {
    /// Everything up to the message itself. Nothing is sent by this.
    pub(crate) async fn address(&mut self, from: &Address, to: &Address) -> Result<(), Trouble> {
        let from = MailFrom::new(Some(from.clone()), Vec::new());
        step(Step::Sender, self.0.command(from)).await?;
        let to = Rcpt::new(to.clone(), Vec::new());
        step(Step::Recipient, self.0.command(to)).await?;
        Ok(())
    }

    /// Hand over the message. Whoever stops waiting for this cannot know what happened.
    pub(crate) async fn give(&mut self, message: &[u8]) -> Answer {
        match step(Step::Content, self.0.command(Data)).await {
            Ok(reply) if reply.code().severity == Severity::PositiveIntermediate => {}
            Ok(_) => {
                return Answer::Refused(Trouble {
                    problem: EmailProblem::Unreachable,
                    step: Step::Content,
                    code: None,
                });
            }
            Err(trouble) => return Answer::Refused(trouble),
        }
        match timeout(ANSWER, self.0.message(message)).await {
            Ok(Ok(reply)) if reply.code().severity == Severity::PositiveCompletion => {
                Answer::Accepted
            }
            Ok(Err(error)) if error.is_transient() || error.is_permanent() => {
                Answer::Refused(Trouble::new(Step::Content, &error))
            }
            _ => Answer::Unknown,
        }
    }

    /// Say goodbye, without caring for an answer.
    pub(crate) async fn close(mut self) {
        let _ = timeout(Duration::from_secs(2), self.0.quit()).await;
    }
}
