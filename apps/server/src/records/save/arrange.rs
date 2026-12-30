//! Puts the cards of a board in order. The order of a column is no part of its records: a drop there
//! gives none of them another version and is in no history. Still it takes a revision, so that open
//! pages hear that this column has another order. `docs/adr/0024-the-order-on-the-board.md` says why.
use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use super::{Asked, Done, Happens};
use crate::platform::{Failure, Write};
use crate::records::kind::{Arranging, Place};

/// What a change keeps of a card that it put in order. Its place in the request stands for the
/// record.
#[derive(Debug, Serialize, Deserialize)]
pub(super) struct Remembered {
    pub(super) at: usize,
    column: Uuid,
    #[serde(skip_serializing_if = "Option::is_none")]
    stood: Option<Place>,
}

/// Give each record of the save its place, once everything else is written.
pub(super) async fn arrange(
    write: &mut Write,
    workspace: Uuid,
    asked: &[Asked<'_>],
    done: &[Done],
) -> Result<Vec<Remembered>, Failure> {
    let mut all = Vec::new();
    for kind in done.iter().map(|one| one.kind) {
        // Each kind once. A save has few of them, and most have no board.
        if kind.board().is_none() || all.iter().any(|(known, _)| *known == kind.name()) {
            continue;
        }
        let own = || done.iter().filter(|one| one.kind.name() == kind.name());
        let changed = own().filter(|one| one.changes() && one.happens != Happens::Erased);
        let places = own().filter_map(|one| {
            let place = asked.get(one.at)?.place?;
            Some((&one.record, place))
        });
        let arranging = Arranging {
            records: changed.map(|one| (&one.record, &*one.replaced)).collect(),
            places: places.collect(),
        };
        let arranged = kind.arrange(write.db(), workspace, &arranging).await?;
        let arranged = arranged.into_iter().filter_map(|card| {
            let at = own().find(|one| one.record.id == card.id)?.at;
            Some(Remembered {
                at,
                column: card.column,
                stood: card.stood,
            })
        });
        all.push((kind.name(), arranged.collect::<Vec<_>>()));
    }
    Ok(all.into_iter().flat_map(|(_, arranged)| arranged).collect())
}

/// Where each card stood that has another place now, by its place in the request.
pub(super) fn stood(arranged: &[Remembered]) -> HashMap<usize, Place> {
    let all = arranged.iter();
    all.filter_map(|one| Some((one.at, one.stood?))).collect()
}

/// For the change in the history. None if it put nothing in order.
pub(super) fn remembered(arranged: &[Remembered]) -> Result<Option<Value>, Failure> {
    let all = (!arranged.is_empty()).then(|| serde_json::to_value(arranged));
    all.transpose().map_err(|_| Failure::Unavailable)
}
