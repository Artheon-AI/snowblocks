//! Sends the emails that `migrations/019_invitation_emails.sql` keeps, one after another.
//!
//! No database connection and no lock is held while the mail server is thinking. Between
//! the steps the database says who has an email and whether it may still leave.
use std::sync::Arc;
use std::time::Duration;

use lettre::transport::smtp::extension::ClientId;
use tokio::time::{Instant, sleep};

use crate::accounts::{digest, secret as draw};
use crate::instance::Database;
use crate::mail::{Answer, EmailProblem, LEASE, MailServer, MailSetting, Trouble};
use crate::message::{InvitationMessage, mailbox};
use crate::workspaces::Role;

/// How often one request to send is tried before a person has to ask again.
const MOST_ATTEMPTS: u8 = 5;
/// How long to wait after each attempt that failed for a reason that can pass. After the
/// last one it stays failed, about two and a half hours after the first, until a person tries again.
const PAUSES: [Duration; MOST_ATTEMPTS as usize - 1] = [
    Duration::from_mins(1),
    Duration::from_mins(5),
    Duration::from_mins(30),
    Duration::from_hours(2),
];
/// How long a message that was handed over may keep a server from stopping.
const LAST_WORDS: Duration = Duration::from_secs(2);
/// How often addresses that nobody needs any more are looked for.
const TIDY: Duration = Duration::from_hours(1);

/// How this instance sends mail.
#[derive(Debug, Default)]
pub(crate) struct Outbox {
    pub(crate) setting: MailSetting,
    /// Where other people open this instance.
    pub(crate) site: String,
}

/// What became of one attempt.
enum Outcome {
    Accepted,
    Failed(Trouble),
    /// Nobody knows, and nobody may guess. The database says so once the lease is over.
    Unknown,
    /// Nothing was sent and nothing is wrong with it.
    PutBack,
}

struct Claimed {
    email: String,
    claim: String,
    attempt: i32,
    recipient: String,
    role: String,
    invited_by: String,
    workspace: String,
    expires: String,
}

/// Work until the server stops. Whatever is unfinished then is still known afterwards.
pub(crate) async fn run(database: Database) {
    while database.starting() {
        tokio::select! {
            () = sleep(Duration::from_millis(100)) => {}
            // Nothing was sent, and the database may take long.
            () = database.live.stopped() => return,
        }
    }
    let outbox = database.outbox.clone();
    let server = match &outbox.setting {
        MailSetting::On(server) => Some(server),
        MailSetting::Off => None,
        MailSetting::Wrong(reason) => {
            tracing::error!(
                reason,
                "Email is set up wrong, so invitations are not sent by email. Everything else works."
            );
            None
        }
    };
    let sender = server.map(|server| Sender::new(database.clone(), outbox.clone(), server.clone()));
    let work = async {
        if let Some(sender) = &sender {
            tokio::join!(sender.greet(), sender.work(), tidy(&database));
        } else {
            tidy(&database).await;
        }
    };
    tokio::select! {
        () = work => {}
        // `work` ends by itself when it is sending.
        () = async { database.live.stopped().await; sleep(LAST_WORDS + Duration::from_secs(1)).await } => {}
    }
}

async fn tidy(database: &Database) {
    loop {
        if let Some(instance) = database.acquire().await {
            let _ = instance
                .db()
                .execute("SELECT forget_recipients()", &[])
                .await;
        }
        tokio::select! {
            () = sleep(TIDY) => {}
            () = database.live.stopped() => return,
        }
    }
}

struct Sender {
    database: Database,
    outbox: Arc<Outbox>,
    server: MailServer,
    hello: ClientId,
}

impl Sender {
    fn new(database: Database, outbox: Arc<Outbox>, server: MailServer) -> Self {
        // Mail servers are wary of someone who greets them without a name.
        let hello = url::Url::parse(&outbox.site)
            .ok()
            .and_then(|site| match site.host() {
                Some(url::Host::Domain(name)) if name.contains('.') => {
                    Some(ClientId::Domain(name.to_owned()))
                }
                _ => None,
            })
            .unwrap_or_default();
        Self {
            database,
            outbox,
            server,
            hello,
        }
    }

    /// Say at the start whether the settings work, before anyone relies on them.
    async fn greet(&self) {
        let opened = tokio::select! {
            opened = self.server.open(&self.hello) => opened,
            () = self.database.live.stopped() => return,
        };
        match opened {
            Ok(conversation) => {
                conversation.close().await;
                tracing::info!("The mail server is ready. Invitations can be sent by email.");
            }
            Err(Trouble {
                problem,
                step,
                code,
            }) => tracing::error!(
                problem = problem.name(),
                ?step,
                code,
                "Could not use the mail server. Check the SNOWBLOCKS_SMTP settings. Everything else works."
            ),
        }
    }

    async fn work(&self) {
        let live = &self.database.live;
        loop {
            // Listen before looking, so that nothing is saved in between unnoticed.
            let mut news = live.wait();
            let next = self.next().await;
            if live.is_stopping() {
                return;
            }
            match next {
                Some((Some(email), wait)) if wait.is_zero() => {
                    if !self.deliver(email).await {
                        // Another server has it, or it ended just now.
                        sleep(Duration::from_millis(200)).await;
                    }
                }
                Some((_, wait)) => tokio::select! {
                    () = sleep(wait) => {}
                    // Also comes back after a while in which nothing was said.
                    _ = news.hint(["email", "email"]) => {}
                },
                // Without a database there is nothing to hear either.
                None => tokio::select! {
                    () = sleep(Duration::from_secs(15)) => {}
                    () = live.stopped() => return,
                },
            }
        }
    }

    /// The email that is due first and how long that is from now.
    async fn next(&self) -> Option<(Option<String>, Duration)> {
        let instance = self.database.acquire().await?;
        let row = instance
            .db()
            .query_opt("SELECT email::text, seconds FROM next_email()", &[])
            .await
            .ok()?;
        Some(match row {
            Some(row) if row.get::<_, Option<&str>>(0).is_some() => (
                row.get(0),
                Duration::try_from_secs_f64(row.get(1)).unwrap_or(TIDY),
            ),
            _ => (None, TIDY),
        })
    }

    /// Try to send one email, once. False if it was not this server's turn.
    async fn deliver(&self, email: String) -> bool {
        let Ok(secret) = draw() else {
            return false;
        };
        let Some(claimed) = self.claim(email, &secret).await else {
            return false;
        };
        let outcome = self.attempt(&claimed, &secret).await;
        let (email, attempt) = (&claimed.email, claimed.attempt);
        match &outcome {
            Outcome::Accepted => tracing::info!(
                email,
                attempt,
                message_id = claimed.claim,
                "The mail server accepted an invitation. That does not mean that it arrived."
            ),
            Outcome::Unknown => tracing::warn!(
                email,
                attempt,
                message_id = claimed.claim,
                "The connection ended while an invitation was handed over. It is not sent again by itself."
            ),
            Outcome::Failed(Trouble {
                problem,
                step,
                code,
            }) => tracing::warn!(
                email,
                attempt,
                problem = problem.name(),
                ?step,
                code,
                "An invitation was not sent."
            ),
            Outcome::PutBack => tracing::debug!(email, attempt, "An invitation was not sent."),
        }
        self.settle(&claimed, &outcome).await;
        true
    }

    async fn claim(&self, email: String, secret: &str) -> Option<Claimed> {
        let instance = self.database.acquire().await?;
        let row = instance
            .db()
            .query_opt(
                "SELECT claim::text, attempt, recipient, invited_role, invited_by,
                        workspace_name, expires
                 FROM claim_email($1::text::uuid, $2, $3, make_interval(secs => $4))",
                &[
                    &email,
                    &digest(secret),
                    &i32::from(MOST_ATTEMPTS),
                    &LEASE.as_secs_f64(),
                ],
            )
            .await
            .ok()??;
        Some(Claimed {
            email,
            claim: row.get(0),
            attempt: row.get(1),
            recipient: row.get(2),
            role: row.get(3),
            invited_by: row.get(4),
            workspace: row.get(5),
            expires: row.get(6),
        })
    }

    async fn attempt(&self, claimed: &Claimed, secret: &str) -> Outcome {
        let unusable = || {
            Outcome::Failed(Trouble {
                problem: EmailProblem::Address,
                step: crate::mail::Step::Recipient,
                code: None,
            })
        };
        let Ok(to) = mailbox(&claimed.recipient) else {
            return unusable();
        };
        let link = {
            let Some(instance) = self.database.acquire().await else {
                return Outcome::PutBack;
            };
            format!("{}/join#{}.{secret}", self.outbox.site, instance.id)
        };
        let message = InvitationMessage {
            from: self.server.from(),
            to: &to,
            id: &claimed.claim,
            link: &link,
            site: &self.outbox.site,
            workspace: &claimed.workspace,
            invited_by: &claimed.invited_by,
            role: Role::read(&claimed.role).map_or("Member", Role::title),
            expires: &claimed.expires,
        };
        let Ok(message) = message.build() else {
            return unusable();
        };
        let live = &self.database.live;
        let prepared = async {
            let mut conversation = self.server.open(&self.hello).await?;
            conversation.address(self.server.from(), &to).await?;
            Ok(conversation)
        };
        let mut conversation = tokio::select! {
            prepared = prepared => match prepared {
                Ok(conversation) => conversation,
                Err(trouble) => return Outcome::Failed(trouble),
            },
            // Nothing has left yet, so the next server can start over.
            () = live.stopped() => return Outcome::PutBack,
        };
        if !self.hand_over(claimed).await {
            conversation.close().await;
            return Outcome::PutBack;
        }
        let answer = tokio::select! {
            answer = conversation.give(&message) => answer,
            () = async { live.stopped().await; sleep(LAST_WORDS).await } => Answer::Unknown,
        };
        match answer {
            Answer::Accepted => {
                // The answer counts, whether or not anyone says goodbye.
                tokio::spawn(conversation.close());
                Outcome::Accepted
            }
            Answer::Refused(trouble) => Outcome::Failed(trouble),
            Answer::Unknown => Outcome::Unknown,
        }
    }

    /// Whether the message may leave now. Without an answer it stays here.
    async fn hand_over(&self, claimed: &Claimed) -> bool {
        let Some(instance) = self.database.acquire().await else {
            return false;
        };
        instance
            .db()
            .query_one(
                "SELECT hand_over_email($1::text::uuid, $2::text::uuid, make_interval(secs => $3))",
                &[&claimed.email, &claimed.claim, &LEASE.as_secs_f64()],
            )
            .await
            .is_ok_and(|row| row.get(0))
    }

    /// Save what became of an attempt. If that fails for as long as the lease lasts, the
    /// database says by itself that nobody knows.
    async fn settle(&self, claimed: &Claimed, outcome: &Outcome) {
        let again = usize::try_from(claimed.attempt - 1)
            .ok()
            .and_then(|attempt| PAUSES.get(attempt));
        let (state, problem, pause) = match outcome {
            Outcome::Accepted => ("accepted", None, Duration::ZERO),
            Outcome::Unknown => ("unknown", None, Duration::ZERO),
            Outcome::PutBack => ("queued", None, Duration::from_secs(1)),
            Outcome::Failed(Trouble { problem, .. }) => match again {
                Some(pause) if problem.passes() => ("queued", Some(problem.name()), *pause),
                _ => ("failed", Some(problem.name()), Duration::ZERO),
            },
        };
        let until = Instant::now() + LEASE;
        while Instant::now() < until {
            if let Some(instance) = self.database.acquire().await
                && instance
                    .db()
                    .execute(
                        "SELECT settle_email($1::text::uuid, $2::text::uuid, $3, $4,
                                             make_interval(secs => $5))",
                        &[
                            &claimed.email,
                            &claimed.claim,
                            &state,
                            &problem,
                            &pause.as_secs_f64(),
                        ],
                    )
                    .await
                    .is_ok()
            {
                return;
            }
            sleep(Duration::from_secs(1)).await;
        }
    }
}
