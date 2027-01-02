//! What other records say because of a save, such as something that a kind says of whom its record is
//! about. Such a record joins the save: it is held in its turn like every other, it is in the same
//! change, and one undo takes back both.
//!
//! Which record that is can change until the first one is held. So this looks before and after, and
//! begins again if it was another one meanwhile.
use std::collections::{BTreeMap, BTreeSet, HashMap};

use uuid::Uuid;

use super::{Asked, Found, Given, Read, What, Yields};
use crate::platform::{Failure, Write};
use crate::records::field::find as described;
use crate::records::kind::{
    Action, Around, Caused, Change, Effect, Field, Following, Follows, Kind, Kinds, Loaded,
    Settled, Wish, find,
};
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
        let keys = one.asked.kind.considers();
        let relevant = match &one.what {
            What::Add(fields) => fields
                .keys()
                .any(|field| keys.contains(&field.name.as_ref())),
            What::Change(edits, _) => edits
                .iter()
                .any(|edit| keys.contains(&edit.field.name.as_ref()) && edit.saw != edit.want),
        };
        if !relevant {
            return None;
        }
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
    let all = kinds
        .iter()
        .filter(|kind| !kind.considers().is_empty())
        .map(|kind| {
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
            (What::Add(_), Given::Append(_) | Given::Change(..) | Given::Finish { .. }) => false,
        }
    }
}

pub(super) enum Cause<'a> {
    Named(&'a [Read<'a>]),
    First,
    Undo,
}

impl Cause<'_> {
    /// An explicit finish or removal wins. Reopening still allows the rule to edit other fields.
    fn allows(&self, at: usize, record: &Loaded, action: &Action) -> bool {
        let Self::Named(read) = self else {
            return false;
        };
        let Some(own) = read.get(at) else {
            return false;
        };
        match own.asked.given {
            Given::Change(_, None) => record.trashed_at.is_none(),
            Given::Finish { finish: false, .. } => matches!(action, Action::Edit(_)),
            _ => false,
        }
    }
}

/// Only named records can set off a rule. Decide against settled values so that,
/// for instance, a name borrowed from a new link is already known.
pub(super) async fn apply(
    write: &mut Write,
    actor: &super::Actor,
    kinds: Kinds,
    shape: &Shape,
    (found, done): (&mut Found, &mut Vec<super::Done>),
    from: Cause<'_>,
) -> Result<(), Failure> {
    let named = match from {
        Cause::Named(read) => read.len(),
        Cause::First | Cause::Undo => done.len(),
    };
    let mut effects = Vec::new();
    for kind in kinds {
        let Some(watches) = kind.watches() else {
            continue;
        };
        let own = done[..named].iter().filter(|one| {
            one.kind.name() == kind.name()
                && one.record.trashed_at.is_none()
                && (matches!(from, Cause::First)
                    || one.happens == super::Happens::Added
                    || one.replaced.iter().any(|field| {
                        watches(&field.field, field.before.as_ref(), field.after.as_ref())
                    }))
        });
        let settled: Vec<_> = own
            .map(|one| Settled {
                before: found.records.get(&one.record.id),
                after: &one.record,
            })
            .collect();
        if settled.is_empty() {
            continue;
        }
        let around = Around {
            today: &shape.today,
            undoes: matches!(from, Cause::Undo),
            ..Around::alone(shape.of(*kind))
        };
        effects.extend(
            kind.following(
                write.db(),
                actor.workspace,
                actor.account,
                around,
                &settled,
                &found.records,
            )
            .await?,
        );
    }
    if effects.is_empty() {
        return Ok(());
    }
    // A named record has its own place, version and history, so it is never written twice.
    // On undo the history already says which parts of it to take back.
    let named: HashMap<_, _> = (0..done.len()).map(|at| (done[at].record.id, at)).collect();
    effects.retain(|effect| {
        let Some(at) = effect.id.and_then(|id| named.get(&id)) else {
            return true;
        };
        from.allows(*at, &done[*at].record, &effect.action)
    });
    if effects.is_empty() {
        return Ok(());
    }
    let extra = intentions(kinds, &effects, done.len())?;
    let (mut read, problems) = super::read::read(&extra, kinds, shape, actor)?;
    super::completion::apply(write, actor, &mut read, found).await?;
    // A new link can point at the record that is being saved, including a new one.
    for one in done.iter() {
        found.linked.insert(
            (one.kind.name(), one.record.id),
            super::There::new(
                one.kind,
                &one.record.fields,
                one.record.trashed_at.is_some(),
            ),
        );
    }
    found
        .members
        .extend(super::found::members(write, actor.workspace, &read).await?);
    let more = super::fit(&mut read, found, actor, problems).map_err(|_| Failure::Unavailable)?;
    for (mut one, effect) in more.into_iter().zip(effects) {
        if let Cause::Named(read) = from
            && let Some(&at) = named.get(&one.record.id)
        {
            done[at].joins(&read[at], &effect, one);
            continue;
        }
        let fields: Vec<_> = match &effect.action {
            Action::Add(fields) => fields.keys().cloned().collect(),
            _ => one.replaced.iter().map(|one| one.field.clone()).collect(),
        };
        one.caused = Some(effect.caused(&one.record, fields));
        one.effect = Some(effect.result(&one.record, None));
        done.push(one);
    }
    Ok(())
}

impl Following {
    fn result(&self, record: &Loaded, fields: Option<Vec<String>>) -> Effect {
        let what = match self.action {
            Action::Add(_) => "added",
            Action::Delete => "deleted",
            Action::Finish => "finished",
            Action::Edit(_) => "edited",
            Action::Restore(_) => "restored",
        };
        let day = self
            .day
            .as_ref()
            .and_then(|field| record.fields.get(field)?.as_str());
        Effect {
            source: self.source,
            purpose: self.purpose.to_owned(),
            what: what.to_owned(),
            day: day.map(str::to_owned),
            fields,
        }
    }

    fn caused(&self, record: &Loaded, mut fields: Vec<String>) -> Caused {
        let stands_for = self.stands_for.as_ref();
        let stands_for = stands_for.filter(|one| record.fields.get(&one.field) == Some(&one.says));
        if let Some(one) = stands_for
            && !fields.iter().any(|field| *field == one.field.name)
        {
            fields.push(one.field.name.clone().into_owned());
        }
        Caused {
            source: self.source,
            purpose: self.purpose.to_owned(),
            stands_for: stands_for.map(|one| one.what.clone()),
            fields,
        }
    }
}

impl super::Done {
    /// Somebody changed this record in the same save. What they said of it counts, and the rule
    /// says the rest. Where both say the same, it goes on following.
    fn joins(&mut self, read: &Read<'_>, effect: &Following, other: Self) {
        let was_there = self.changes();
        let mut fields = Vec::new();
        let mut automatic = Vec::new();
        for edit in other.replaced {
            let Some(field) = described(read.fields, &edit.field).map(super::read::place) else {
                continue;
            };
            if read.names(&field) {
                if self.record.fields.get(&field) == edit.after.as_ref() {
                    fields.push(edit.field);
                }
                continue;
            }
            match &edit.after {
                Some(want) => self.record.fields.insert(field, want.clone()),
                None => self.record.fields.remove(&field),
            };
            fields.push(edit.field.clone());
            automatic.push(edit.field.clone());
            self.replaced.push(edit);
        }
        let deleted = other.happens == super::Happens::Deleted;
        if deleted {
            self.happens = other.happens;
            self.record.trashed_at = other.record.trashed_at;
        }
        self.record.version += i64::from(!was_there && self.changes());
        self.caused = Some(effect.caused(&self.record, fields));
        if deleted || !automatic.is_empty() {
            self.effect = Some(effect.result(&self.record, Some(automatic)));
        }
    }
}

/// Keep what belongs to the revision only once the history gives it a number.
pub(super) async fn remember(
    write: &mut Write,
    workspace: Uuid,
    revision: i64,
    done: &[super::Done],
    takes_back: bool,
) -> Result<(), Failure> {
    let concerned = done
        .iter()
        .filter(|one| one.changes() || one.caused.is_some());
    let kinds: BTreeMap<_, _> = concerned.map(|one| (one.kind.name(), one.kind)).collect();
    for (name, kind) in kinds {
        let changed = done.iter().filter(|one| one.changes());
        let changed =
            changed.filter(|one| one.kind.name() == name && one.happens != super::Happens::Erased);
        let change = Change {
            caused: done
                .iter()
                .filter(|one| one.kind.name() == name)
                .filter_map(|one| Some((&one.record, one.caused.as_ref()?)))
                .collect(),
            revision,
            takes_back,
            records: changed.map(|one| (&one.record, &*one.replaced)).collect(),
        };
        kind.follow(write.db(), workspace, &change).await?;
    }
    Ok(())
}

/// Reuse the same validation, completion and history as a direct request.
fn intentions(
    kinds: Kinds,
    effects: &[Following],
    named: usize,
) -> Result<Vec<Asked<'_>>, Failure> {
    let mut extra = Vec::new();
    for effect in effects {
        let kind = find(kinds, effect.kind).ok_or(Failure::Unavailable)?;
        let (id, given) = match &effect.action {
            Action::Add(values) => (super::read::new_id(), Given::Add(values)),
            Action::Edit(edits) => (effect.id, Given::Change(edits, None)),
            Action::Restore(edits) => (effect.id, Given::Change(edits, Some(super::Move::Back))),
            Action::Delete => (effect.id, Given::Change(&[], Some(super::Move::ToTrash))),
            Action::Finish => {
                let (at, by) = kind.completion().ok_or(Failure::Unavailable)?;
                (
                    effect.id,
                    Given::Finish {
                        finish: true,
                        at,
                        by,
                    },
                )
            }
        };
        let id = id.ok_or(Failure::Unavailable)?;
        extra.push(Asked {
            at: named + extra.len(),
            kind,
            named: None,
            id: Some(id),
            given,
            place: None,
            replaces: false,
            yields: Yields::Nothing,
        });
    }
    Ok(extra)
}

/// Apply a new rule to a page of existing records. The caller locks the
/// sources in order and advances its cursor inside this very save. Only
/// what follows changes, so undo leaves the sources alone.
pub(crate) async fn make_for_existing(
    db: &crate::platform::Database,
    workspace: Uuid,
    kinds: Kinds,
    kind: &'static dyn Kind,
    page: impl AsyncFnOnce(&mut sqlx::PgConnection) -> Result<(Vec<Uuid>, bool), Failure>,
) -> Result<bool, Failure> {
    let mut write = Write::in_line(db, &format!("records/{workspace}")).await?;
    let operation = super::read::new_id()
        .ok_or(Failure::Unavailable)?
        .to_string();
    let actor = super::By::Server { workspace }
        .enter(&mut write, &operation)
        .await?;
    let (ids, more) = page(write.db()).await?;
    if !ids.is_empty() {
        let shape = Shape::read(write.db(), kinds, workspace).await?;
        let mut found =
            Found::hold(&mut write, workspace, kinds, &shape, &[], &BTreeSet::new()).await?;
        let mut done: Vec<_> = kind
            .load(write.db(), workspace, &ids)
            .await?
            .into_iter()
            .enumerate()
            .map(|(at, record)| super::Done {
                at,
                kind,
                record,
                happens: super::Happens::Nothing,
                replaced: Vec::new(),
                follows: Vec::new(),
                effect: None,
                caused: None,
            })
            .collect();
        apply(
            &mut write,
            &actor,
            kinds,
            &shape,
            (&mut found, &mut done),
            Cause::First,
        )
        .await?;
        if done.iter().any(super::Done::changes) {
            super::store(&mut write, workspace, kinds, &found, &done).await?;
            super::write_change(
                &mut write,
                &actor,
                &(&operation, Vec::new()),
                &done,
                super::Beside::default(),
            )
            .await?;
        }
    }
    write.finish().await?;
    Ok(more)
}
