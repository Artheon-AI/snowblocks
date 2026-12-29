//! Who has an address that somebody else wanted, with their name for the answer.
use std::collections::HashMap;

use uuid::Uuid;

use super::Identity;
use super::found::holding;
use super::read::identity_of;
use super::request::{
    Holder, Problem, Refused, RefusedBecause, Replaced, SavedRecord, Taken, Unsaved,
};
use crate::platform::{Failure, Write};
use crate::records::kind::{Kind, Kinds, find};

/// The addresses that a record came back without. Who has them is asked each time, so the history
/// never has a name.
pub(super) fn lost(kind: &'static dyn Kind, replaced: &[Replaced]) -> Vec<Taken> {
    let gone = replaced.iter().filter(|one| one.after.is_none());
    let gone = gone.filter_map(|one| {
        let value = one.before.clone()?;
        identity_of(kind, &one.field, &value)?;
        let field = one.field.clone();
        Some(Taken {
            field,
            value,
            has: None,
        })
    });
    gone.collect()
}

/// Say who has them now.
pub(super) async fn whose(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    records: &mut [SavedRecord],
) -> Result<(), Failure> {
    let taken = records.iter_mut().flat_map(|one| {
        let kind = find(kinds, &one.kind);
        let all = one.taken.iter_mut();
        all.filter_map(move |taken| Some((identity_of(kind?, &taken.field, &taken.value)?, taken)))
    });
    let mut taken: Vec<_> = taken.collect();
    if taken.is_empty() {
        return Ok(());
    }
    let all: Vec<_> = taken.iter().map(|(identity, _)| identity.clone()).collect();
    let has = who_has(write, workspace, kinds, all).await?;
    for (identity, taken) in &mut taken {
        taken.has = has.get(identity).cloned();
    }
    Ok(())
}

/// Who has each of these now, with their names.
pub(super) async fn who_has(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    wanted: Vec<Identity>,
) -> Result<HashMap<Identity, Holder>, Failure> {
    let rows = holding(write, workspace, wanted).await?;
    let mut all: Vec<_> = rows
        .into_iter()
        .map(|(identity, kind, id)| {
            let name = String::new();
            (identity, Holder { kind, id, name })
        })
        .collect();
    name(write, workspace, kinds, all.iter_mut().map(|(_, has)| has)).await?;
    Ok(all.into_iter().collect())
}

/// Say the names of the records that are in the way.
pub(super) async fn refused(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    mut problems: Vec<Problem>,
) -> Result<Unsaved, Failure> {
    let has = problems.iter_mut().filter_map(|one| one.has.as_mut());
    name(write, workspace, kinds, has).await?;
    Ok(Unsaved::Refused(Refused {
        error: RefusedBecause::RecordsRefused,
        problems,
    }))
}

/// Give each of these its name that has none yet.
async fn name<'a>(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    all: impl Iterator<Item = &'a mut Holder>,
) -> Result<(), Failure> {
    let mut nameless: Vec<_> = all.filter(|has| has.name.is_empty()).collect();
    for kind in kinds {
        let these = nameless.iter_mut().filter(|has| has.kind == kind.name());
        let mut these: Vec<_> = these.collect();
        if these.is_empty() {
            continue;
        }
        let ids: Vec<_> = these.iter().map(|has| has.id).collect();
        let loaded = kind.load(write.db(), workspace, &ids).await?;
        let names: HashMap<_, _> = loaded
            .iter()
            .map(|record| (record.id, kind.title(&record.fields)))
            .collect();
        for has in &mut these {
            has.name = names.get(&has.id).cloned().unwrap_or_default();
        }
    }
    Ok(())
}
