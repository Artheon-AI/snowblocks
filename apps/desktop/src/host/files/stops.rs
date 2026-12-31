//! Commands can arrive out of order. Remember only a bounded window of unmatched stops.
use std::collections::{HashMap, VecDeque};
use std::sync::{Mutex, PoisonError};
use tokio::sync::watch;

use super::{Failure, is_uuid};

#[derive(Default)]
pub(super) struct Stops {
    active: HashMap<String, watch::Sender<bool>>,
    early: VecDeque<String>,
}

impl Stops {
    pub(super) fn stop(&mut self, id: &str) {
        if let Some(active) = self.active.get(id) {
            active.send_replace(true);
        } else if is_uuid(id) {
            self.early.push_front(id.into());
            self.early.truncate(1024);
        }
    }
}

pub(super) struct Transfer<'a> {
    stops: &'a Mutex<Stops>,
    id: &'a str,
    pub(super) stopped: watch::Receiver<bool>,
}

impl<'a> Transfer<'a> {
    pub(super) fn start(stops: &'a Mutex<Stops>, id: &'a str) -> Result<Self, Failure> {
        let mut state = stops.lock().unwrap_or_else(PoisonError::into_inner);
        if !is_uuid(id) || state.active.contains_key(id) {
            return Err(Failure::Blocked);
        }
        if let Some(index) = state.early.iter().position(|early| early == id) {
            state.early.remove(index);
            return Err(Failure::Stopped);
        }
        let (stop, stopped) = watch::channel(false);
        state.active.insert(id.to_owned(), stop);
        Ok(Self { stops, id, stopped })
    }

    pub(super) async fn until_stopped<T>(
        &mut self,
        work: impl Future<Output = Result<T, Failure>>,
    ) -> Result<T, Failure> {
        tokio::select! {
            biased;
            _ = self.stopped.changed() => Err(Failure::Stopped),
            result = work => result,
        }
    }
}

impl Drop for Transfer<'_> {
    fn drop(&mut self) {
        let mut state = self.stops.lock().unwrap_or_else(PoisonError::into_inner);
        state.active.remove(self.id);
    }
}
