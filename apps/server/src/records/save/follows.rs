//! What other records say because of a save, such as something that a kind says of whom its record is
//! about. Such a record joins the save: it is held in its turn like every other, it is in the same
//! change, and one undo takes back both.
//!
//! Which record that is can change until the first one is held. So this looks before and after, and
//! begins again if it was another one meanwhile.
use std::collections::BTreeSet;

use uuid::Uuid;

use super::{Asked, Found, Given, Read, What, Yields};
use crate::platform::{Failure, Write};
use crate::records::kind::{Around, Field, Follows, Kind, Kinds, Wish, find};
use crate::records::shape::Shape;

/// What a save holds, and what follows from it in other records.
pub(super) async fn hold(
    write: &mut Write,
    workspace: Uuid,
    kinds: Kinds,
    shape: &Shape,
    read: &[Read<'_>],
) -> Result<(Found, Vec<Follows>), Failure> {
    let wishes = wishes(kinds, shape, read);
    if wishes.is_empty() {
        let found = Found::hold(write, workspace, kinds, shape, read, &BTreeSet::new()).await?;
        return Ok((found, Vec::new()));
    }
    let mut beside = places(&follow(write, workspace, &wishes).await?);
    loop {
        // To give back what is held is the only way to hold something that stands before it.
        sqlx::query!("SAVEPOINT held").execute(write.db()).await?;
        let found = Found::hold(write, workspace, kinds, shape, read, &beside).await?;
        let follows = follow(write, workspace, &wishes).await?;
        let now = places(&follows);
        if now.is_subset(&beside) {
            return Ok((found, follows));
        }
        sqlx::query!("ROLLBACK TO SAVEPOINT held")
            .execute(write.db())
            .await?;
        beside.extend(now);
    }
}

/// The records that nobody named, as if somebody did who wants nothing there.
pub(super) fn beside(
    kinds: Kinds,
    found: &Found,
    asked: &[Asked<'_>],
    follows: &[Follows],
) -> Vec<Asked<'static>> {
    let named: BTreeSet<_> = asked.iter().filter_map(|one| one.id).collect();
    let others = places(follows).into_iter().filter(|(_, id)| {
        // One that was erased since is not there any more.
        !named.contains(id) && found.records.contains_key(id)
    });
    let others = others.filter_map(|(kind, id)| Some((find(kinds, kind)?, id)));
    let others = others.enumerate().map(|(more, (kind, id))| Asked {
        at: asked.len() + more,
        kind,
        named: Some(id.to_string()),
        id: Some(id),
        given: Given::Change(&[], None),
        place: None,
        replaces: false,
        yields: Yields::Nothing,
    });
    others.collect()
}

fn places(follows: &[Follows]) -> BTreeSet<(&'static str, Uuid)> {
    follows.iter().map(|one| (one.kind, one.id)).collect()
}

/// The wishes from which something can follow, by their kind.
fn wishes(kinds: Kinds, shape: &Shape, read: &[Read<'_>]) -> Vec<(&'static dyn Kind, Vec<Wish>)> {
    let wish = |one: &Read<'_>| {
        let fields = match &one.what {
            What::Add(fields) => {
                let fields = fields.iter();
                fields
                    .map(|(field, value)| (field.clone(), Some(value.clone())))
                    .collect()
            }
            What::Change(edits, _) => {
                let edits = edits.iter();
                edits
                    .map(|edit| (edit.field.clone(), edit.want.clone()))
                    .collect()
            }
        };
        let id = one.asked.id?;
        Some(Wish { id, fields })
    };
    let all = kinds.iter().map(|kind| {
        let around = Around::alone(shape.of(*kind));
        let own = read
            .iter()
            .filter(|one| one.asked.kind.name() == kind.name());
        let own = own.filter_map(wish);
        (
            *kind,
            own.filter(|one| kind.leads_on(&around, one)).collect(),
        )
    });
    all.filter(|(_, wishes): &(_, Vec<_>)| !wishes.is_empty())
        .collect()
}

async fn follow(
    write: &mut Write,
    workspace: Uuid,
    wishes: &[(&'static dyn Kind, Vec<Wish>)],
) -> Result<Vec<Follows>, Failure> {
    let mut all = Vec::new();
    for (kind, wishes) in wishes {
        all.extend(kind.follows_from(write.db(), workspace, wishes).await?);
    }
    Ok(all)
}

impl Read<'_> {
    /// Whether somebody says themselves what stands in this field.
    pub(super) fn names(&self, field: &Field) -> bool {
        match (&self.what, &self.asked.given) {
            (_, Given::Add(given)) => given.contains_key(&*field.name),
            (What::Change(edits, _), _) => edits.iter().any(|edit| edit.field == *field),
            (What::Add(_), Given::Change(..) | Given::Finish { .. }) => false,
        }
    }
}
