//! Wakes the readers that wait for changes. PostgreSQL says when something was
//! committed, see `migrations/004_announcements.sql`. That is only a hint. What a
//! reader gets, and whether it may still have it, is decided by reading again.
use std::sync::Arc;
use std::time::Duration;

use sqlx::PgPool;
use sqlx::postgres::PgListener;
use tokio::sync::{Semaphore, SemaphorePermit, broadcast, watch};
use tokio::time::{Instant, sleep, timeout_at};

/// How long a reader waits before it hears that nothing happened. Shorter than
/// the time after which this server, the desktop app or a proxy gives up.
const WAIT: Duration = Duration::from_secs(8);
/// One commit can wake many readers. They look a few at a time and leave the
/// other database connections to everyone else.
const READING_AT_ONCE: usize = 2;
/// How long to wait before listening again. Without it, a database that is down keeps a
/// processor busy.
const PAUSE: Duration = Duration::from_secs(1);

/// The workspace or the account that something happened to, or the records of a workspace.
type Subject = Arc<str>;

pub(crate) struct Live {
    hints: broadcast::Sender<Subject>,
    stopping: watch::Sender<bool>,
    turns: Semaphore,
}

impl Default for Live {
    fn default() -> Self {
        Self {
            hints: broadcast::channel(256).0,
            stopping: watch::Sender::default(),
            turns: Semaphore::new(READING_AT_ONCE),
        }
    }
}

impl Live {
    /// Start listening before the first read, so that nothing committed between
    /// that read and the wait goes unnoticed.
    pub(crate) fn wait(&self) -> Waiting {
        Waiting {
            hints: self.hints.subscribe(),
            stopping: self.stopping.subscribe(),
            until: Instant::now() + WAIT,
        }
    }

    pub(crate) async fn turn(&self) -> Option<SemaphorePermit<'_>> {
        self.turns.acquire().await.ok()
    }

    /// Send every waiting reader home, so that the server can stop.
    pub(crate) fn stop(&self) {
        self.stopping.send_replace(true);
    }

    /// Resolves when the server stops.
    pub(crate) async fn stopped(&self) {
        let mut stopping = self.stopping.subscribe();
        // The sender lives as long as this does.
        let _ = stopping.wait_for(|stopping| *stopping).await;
    }

    /// Pass on what PostgreSQL announces, until the server stops. `database` has the one
    /// connection for it.
    pub(crate) async fn listen(&self, database: PgPool) {
        let listening = async {
            let mut away = false;
            loop {
                // It ends only when the connection does.
                let _ = self.follow(&database, &mut away).await;
                // Waiting readers look again by themselves meanwhile.
                if !std::mem::replace(&mut away, true) {
                    tracing::warn!("The PostgreSQL database went away. Waiting for it.");
                }
                sleep(PAUSE).await;
            }
        };
        tokio::select! {
            () = listening => {}
            () = self.stopped() => {}
        }
    }

    async fn follow(&self, database: &PgPool, away: &mut bool) -> Result<(), sqlx::Error> {
        let mut listener = PgListener::connect_with(database).await?;
        // It would try again without a pause, and would not say what it missed.
        listener.eager_reconnect(false);
        listener.listen("snowblocks").await?;
        if std::mem::take(away) {
            tracing::info!("The PostgreSQL database is back.");
        }
        // Commits went unannounced until now, so everyone looks again.
        let _ = self.hints.send("".into());
        while let Some(notice) = listener.try_recv().await? {
            // Nobody may be waiting.
            let _ = self.hints.send(notice.payload().into());
        }
        Ok(())
    }
}

/// One reader's wait, from before its first read to its last.
pub(crate) struct Waiting {
    hints: broadcast::Receiver<Subject>,
    stopping: watch::Receiver<bool>,
    until: Instant,
}

impl Waiting {
    /// Return when there may be something about one of `subjects`. The answer is
    /// false once the time is up, and then the reader looks for the last time.
    pub(crate) async fn hint(&mut self, subjects: &[&str]) -> bool {
        let Self {
            hints,
            stopping,
            until,
        } = self;
        let hinted = async {
            loop {
                match hints.recv().await {
                    Ok(subject) if subject.is_empty() || subjects.contains(&&*subject) => {
                        return true;
                    }
                    Ok(_) => {}
                    // Something was said that this reader did not hear.
                    Err(broadcast::error::RecvError::Lagged(_)) => return true,
                    Err(broadcast::error::RecvError::Closed) => return false,
                }
            }
        };
        tokio::select! {
            result = timeout_at(*until, hinted) => result.unwrap_or(false),
            _ = stopping.wait_for(|stopping| *stopping) => false,
        }
    }
}
