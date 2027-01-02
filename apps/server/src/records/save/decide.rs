//! The rules of a save, without a database. They say what is written, or everything that does not
//! fit.
use std::collections::{BTreeSet, HashMap, HashSet};

use uuid::Uuid;

use super::brings::{join_domain, link};
use super::read::{identified, identity_of};
use super::request::{Holder, Problem, Reason, Replaced};
use super::{
    Actor, Done, Draft, Edit, Found, Happens, Identity, Kept, Move, NOW, Read, Stays, What, Yields,
    called,
};
use crate::records::field::{Type, Unoffered, find as described, id_in, settle, unoffered};
use crate::records::kind::{Around, Field, Fields, Loaded};

/// Decide until everything fits that is not refused, and leave out what gives way.
pub(super) fn fit(
    read: &mut [Read<'_>],
    found: &Found,
    actor: &Actor,
    mut problems: Vec<Problem>,
) -> Result<Vec<Done>, Vec<Problem>> {
    for one in &mut *read {
        one.keep_order(found);
    }
    loop {
        match decide(read, found, actor, problems) {
            Ok(done) => return Ok(done),
            Err(all) => give_way(read, all)?,
        }
        problems = Vec::new();
    }
}

/// Take out of the changes what is in the way. Each time there is less left of them, down to
/// nothing, and nothing always fits. Gives the problems of those that do not give way.
fn give_way(read: &mut [Read<'_>], problems: Vec<Problem>) -> Result<(), Vec<Problem>> {
    let yields = |problem: &Problem| {
        let mut all = read.iter().map(|one| one.asked);
        all.any(|one| one.at == problem.at && one.yields.to(problem.reason))
    };
    let (yielding, firm): (Vec<_>, Vec<_>) = problems.into_iter().partition(yields);
    if !firm.is_empty() {
        return Err(firm);
    }
    for problem in yielding {
        if let Some(one) = read.iter_mut().find(|one| one.asked.at == problem.at) {
            one.leave_out(&problem);
        }
    }
    Ok(())
}

impl Read<'_> {
    /// Say for each link in an order where it stands, before anything is compared with it.
    fn keep_order(&mut self, found: &Found) {
        let record = self.asked.id.and_then(|id| found.records.get(&id));
        let (Some(record), What::Change(edits, _)) = (record, &mut self.what) else {
            return;
        };
        let fields = self.fields;
        let ordered = |edit: &Edit| {
            let link = described(fields, &edit.field.name)?.link()?;
            link.ordered.then_some(link)
        };
        if edits.iter().all(|edit| ordered(edit).is_none()) {
            return;
        }
        // One that goes keeps its place in here, so that it can come back there.
        let mut there = record.fields.clone();
        for edit in edits {
            let Some(link) = ordered(edit) else { continue };
            for value in edit.saw.iter_mut().chain(&mut edit.want) {
                link.put(&edit.field, value, &there);
            }
            if let Some(want) = &edit.want {
                there.insert(edit.field.clone(), want.clone());
            }
        }
    }

    fn leave_out(&mut self, problem: &Problem) {
        let What::Change(edits, _) = &mut self.what else {
            return;
        };
        let (fields, name) = (self.fields, problem.field.as_deref());
        let same = |edit: &Edit| Some(&*edit.field.name) == name;
        let identity = match (problem.reason, name, &problem.want) {
            (Reason::Taken, Some(name), Some(value)) => identity_of(self.asked.kind, name, value),
            _ => None,
        };
        let is_it = |edit: &Edit| match problem.reason {
            // A website brings its domain along.
            Reason::Taken => edit.want.iter().any(|want| {
                let mut all = identified(fields, &edit.field, want);
                all.any(|one| Some(one) == identity)
            }),
            Reason::Changed => same(edit) && edit.saw == problem.saw && edit.want == problem.want,
            _ => same(edit) && (problem.want.is_none() || edit.want == problem.want),
        };
        let because = Stays::from(problem.reason);
        let with = name.map_or(&[][..], |name| self.asked.kind.goes_with(name));
        let gone: Vec<_> = edits.extract_if(.., |edit| is_it(edit)).collect();
        if !gone.is_empty() {
            edits.retain(|edit| !with.contains(&&*edit.field.name));
            for edit in gone {
                let of = described(fields, &edit.field.name).map(|of| &of.is);
                // Which one is the main one follows from those that are there.
                if because == Stays::Invalid && matches!(of, Some(Type::MainOf(_))) {
                    continue;
                }
                self.kept.push(Kept {
                    field: Some(edit.field),
                    want: edit.want,
                    because,
                });
            }
            return;
        }
        if let (Reason::Taken, Some(value)) = (problem.reason, &problem.want) {
            // It had this before it went to the trash.
            let of = name.and_then(|name| described(fields, name));
            if let Some(Ok((field, Some(value)))) = of.map(|of| of.read(fields, value)) {
                self.kept.push(Kept {
                    field: Some(field.clone()),
                    want: Some(value.clone()),
                    because,
                });
                edits.push(Edit {
                    field,
                    saw: Some(value),
                    want: None,
                });
                return;
            }
        }
        self.stays(because);
    }

    /// This field stays as it is.
    pub(super) fn keeps(&mut self, field: &Field, because: Stays) {
        if let What::Change(edits, _) = &mut self.what {
            let gone = edits.extract_if(.., |edit| edit.field == *field);
            self.kept.extend(gone.map(|edit| Kept {
                field: Some(edit.field),
                want: edit.want,
                because,
            }));
        }
    }

    /// Say only what did not come out as this undo wanted it. `now` is what the record says at the
    /// end. What goes with a field that stayed is not worth a word of its own.
    pub(super) fn told(&mut self, now: &Fields) {
        let kind = self.asked.kind;
        // What does not fit the rest of the record any more went without a word.
        if let What::Change(edits, _) = &self.what {
            let left = edits.iter().filter(|edit| !edit.field.repeats());
            let left = left.filter(|edit| now.get(&edit.field) != edit.want.as_ref());
            self.kept.extend(left.map(|edit| Kept {
                field: Some(edit.field.clone()),
                want: edit.want.clone(),
                because: Stays::Invalid,
            }));
        }
        let stayed: Vec<_> = self
            .kept
            .iter()
            .filter_map(|one| one.field.clone())
            .collect();
        let goes = |field: &Field| {
            let mut stayed = stayed.iter();
            stayed.any(|one| kind.goes_with(&one.name).contains(&&*field.name))
        };
        self.kept.retain(|one| {
            let Some(field) = &one.field else { return true };
            // An erased field is gone even if undo wanted to clear it.
            field.repeats()
                || field.name.starts_with("own.") && one.because == Stays::Invalid
                || !goes(field) && now.get(field) != one.want.as_ref()
        });
    }

    /// Nothing about this record changes.
    pub(super) fn stays(&mut self, because: Stays) {
        self.what = What::Change(Vec::new(), None);
        self.kept.push(Kept {
            field: None,
            want: None,
            because,
        });
    }
}

/// The rules, without a database. Gives everything that does not fit, or what is left to write.
fn decide(
    read: &[Read<'_>],
    found: &Found,
    actor: &Actor,
    mut problems: Vec<Problem>,
) -> Result<Vec<Done>, Vec<Problem>> {
    let mut drafts = drafts(read, found, &mut problems);
    let mut holders = taken(found, &drafts, &mut problems);
    let also = link(read.len(), found, actor, &mut drafts, &mut holders);
    missing(found, &drafts, &mut problems);
    let names = names(found, &drafts, &problems);
    let mut all = Vec::new();
    for mut one in drafts {
        let kind = one.read.asked.kind;
        let follows = found.follows.iter().filter(|follows| follows.id == one.id);
        let follows = follows.filter(|follows| !one.read.names(&follows.field));
        // Nothing follows for a record in the trash.
        let follows: Vec<_> = follows.filter(|_| one.trashed_at.is_none()).collect();
        for follows in &follows {
            let says = follows.says.clone();
            one.after.insert(follows.field.clone(), says);
        }
        // What only goes to the trash or comes back stays as it is, also what no longer fits.
        if let What::Change(edits, _) = &one.read.what
            && (edits.is_empty() && follows.is_empty() || one.happens == Happens::Nothing)
        {
            all.push(one.done(Vec::new()));
            continue;
        }
        let around = Around {
            fields: one.read.fields,
            names: Some(&names),
            today: &found.today,
            undoes: one.read.asked.yields == Yields::Everything,
            replaces: one.read.asked.replaces,
            names_field: &|field| one.read.names(field),
            gave_up: &|field| one.read.gave_up(field),
        };
        let own = kind.settle(&around, &one.before, &mut one.after);
        let own = own.into_iter();
        let mut wrong: Vec<_> = own
            .map(|field| (field.to_owned(), Reason::Invalid))
            .collect();
        wrong.extend(settle(one.read.fields, &one.before, &mut one.after));
        // An undo brings an amount back in its currency, also when the workspace no longer has that
        // one. Leaving it out would lose what the record was worth. An option that is gone still has
        // its name, which says more than nothing, but not more than one that is there.
        let refuses =
            |one: &Unoffered<'_>| !around.undoes() || one.reason == Reason::Removed && one.replaces;
        let unoffered = unoffered(one.read.fields, &one.before, &one.after);
        let unoffered = unoffered.into_iter().filter(refuses);
        problems.extend(unoffered.map(|gone| Problem {
            want: Some(gone.says.clone()),
            field: Some(gone.field.name.to_string()),
            ..one.read.asked.problem(gone.reason)
        }));
        problems.extend(wrong.into_iter().map(|(field, reason)| Problem {
            want: one.read.wants(&field).cloned(),
            field: Some(field),
            ..one.read.asked.problem(reason)
        }));
        let is_new = one.happens == Happens::Added;
        let replaced = if is_new {
            Vec::new()
        } else {
            difference(&one.before, &one.after)
        };
        let mut done = one.done(replaced);
        if is_new {
            let fields = follows.iter().map(|follows| follows.field.name.to_string());
            done.follows = fields.collect();
        }
        all.push(done);
    }
    if problems.is_empty() {
        all.extend(also);
        Ok(all)
    } else {
        problems.sort_by_key(|problem| problem.at);
        Err(problems)
    }
}

/// What each record says after its own edits. One that is not there is a problem.
fn drafts<'a>(read: &'a [Read<'a>], found: &Found, problems: &mut Vec<Problem>) -> Vec<Draft<'a>> {
    let mut drafts = Vec::new();
    for one in read {
        let asked = one.asked;
        let new = asked.id.filter(|_| asked.is_new()).map(|id| Loaded {
            id,
            version: 0,
            trashed_at: None,
            fields: Fields::new(),
        });
        let known = asked.id.and_then(|id| found.records.get(&id)).cloned();
        let Some(record) = new.or(known) else {
            problems.push(asked.problem(Reason::Missing));
            continue;
        };
        let Loaded {
            id,
            version,
            trashed_at,
            fields: before,
        } = record;
        if found.used.contains(&id) {
            problems.push(asked.problem(Reason::Used));
        }
        let in_trash = trashed_at.is_some();
        let happens = match one.what {
            What::Add(_) => Happens::Added,
            What::Change(_, None) => Happens::Edited,
            What::Change(_, Some(Move::ToTrash)) if !in_trash => Happens::Deleted,
            What::Change(_, Some(Move::Back)) if in_trash => Happens::Restored,
            What::Change(_, Some(_)) => Happens::Nothing,
        };
        let mut after = match &one.what {
            What::Add(fields) => fields.clone(),
            What::Change(..) if happens == Happens::Nothing => before.clone(),
            What::Change(edits, None)
                if in_trash && !asked.replaces && (!edits.is_empty() || asked.place.is_some()) =>
            {
                problems.push(asked.problem(Reason::Trashed));
                continue;
            }
            What::Change(edits, _) => {
                let (after, changed) = compare(&before, edits);
                problems.extend(changed.into_iter().map(|edit| Problem {
                    field: Some(edit.field.name.to_string()),
                    saw: edit.saw.clone(),
                    want: edit.want.clone(),
                    saved: before.get(&edit.field).cloned(),
                    ..asked.problem(Reason::Changed)
                }));
                after
            }
        };
        join_domain(asked.kind.fields(), &before, &mut after);
        drafts.push(Draft {
            read: one,
            id,
            version,
            before,
            after,
            trashed_at: match happens {
                Happens::Deleted => Some(NOW.to_owned()),
                Happens::Restored => None,
                _ => trashed_at,
            },
            happens,
        });
    }
    drafts
}

/// What each record is called that another one can take its name from. Nobody is shown who is in the
/// trash after this save, so nobody is called like them.
fn names(found: &Found, drafts: &[Draft<'_>], problems: &[Problem]) -> HashMap<Uuid, String> {
    let there = found.linked.iter().filter(|(_, one)| !one.trashed);
    let mut names: HashMap<_, _> = there
        .map(|((_, id), one)| (*id, one.name.clone()))
        .collect();
    for one in drafts {
        let asked = one.read.asked;
        // Of one that is refused itself nobody knows what it would be called.
        if one.trashed_at.is_some() || problems.iter().any(|problem| problem.at == asked.at) {
            names.remove(&one.id);
        } else {
            names.insert(one.id, called(asked.kind, &one.after));
        }
    }
    names
}

/// Whatever a record names for the first time has to be there, and able to do what it is for.
fn missing(found: &Found, drafts: &[Draft<'_>], problems: &mut Vec<Problem>) {
    let new = drafts.iter().filter(|one| one.read.asked.is_new());
    let new: HashSet<_> = new
        .map(|one| (one.read.asked.kind.name(), one.id))
        .collect();
    let gone = drafts.iter().filter(|one| one.trashed_at.is_some());
    let gone: HashSet<_> = gone.map(|one| one.id).collect();
    for draft in drafts {
        let asked = draft.read.asked;
        for (field, value) in draft.read.values() {
            // What it takes away can be gone, and so can what it said before.
            if draft.before.get(field) == Some(value) || draft.after.get(field) != Some(value) {
                continue;
            }
            let of = described(draft.read.fields, &field.name).map(|of| &of.is);
            let wrong = match (of, id_in(value)) {
                (Some(Type::Link(link)), Some(id)) => (!link.target(value).is_some_and(|kind| {
                    let target = (kind, id);
                    match found.linked.get(&target) {
                        // An undo puts back also what nobody is shown until the other one comes back.
                        Some(there) => {
                            let gone = there.trashed || gone.contains(&id);
                            asked.yields == Yields::Everything || asked.replaces || !gone
                        }
                        None => new.contains(&target),
                    }
                }))
                .then_some(Reason::Missing),
                // A completion names a historical actor, never an assignment.
                (Some(Type::Person { .. }), Some(_))
                    if asked
                        .kind
                        .completion()
                        .is_some_and(|(_, by)| field.name == by) =>
                {
                    None
                }
                (Some(Type::Person { edits }), Some(id)) => match found.members.get(&id) {
                    None => Some(Reason::Missing),
                    Some(role) => (*edits && !role.edits()).then_some(Reason::OnlyReads),
                },
                _ => None,
            };
            if let Some(reason) = wrong {
                problems.push(Problem {
                    field: Some(field.name.to_string()),
                    want: Some(value.clone()),
                    ..asked.problem(reason)
                });
            }
        }
    }
}

/// Two people who change different fields never hear of each other. Gives what the record says
/// then, and the edits that were decided from something that is no longer there.
fn compare<'a>(before: &Fields, edits: &'a [Edit]) -> (Fields, Vec<&'a Edit>) {
    let (mut after, mut changed) = (before.clone(), Vec::new());
    for edit in edits {
        let now = before.get(&edit.field);
        if now != edit.want.as_ref() && now != edit.saw.as_ref() {
            changed.push(edit);
        } else if let Some(want) = &edit.want {
            after.insert(edit.field.clone(), want.clone());
        } else {
            after.remove(&edit.field);
        }
    }
    (after, changed)
}

pub(super) fn difference(before: &Fields, after: &Fields) -> Vec<Replaced> {
    let fields: BTreeSet<_> = before.keys().chain(after.keys()).collect();
    let fields = fields
        .into_iter()
        .map(|field| (field, before.get(field), after.get(field)));
    let changed = fields.filter(|(_, before, after)| before != after);
    changed
        .map(|(field, before, after)| Replaced {
            field: field.name.to_string(),
            before: before.cloned(),
            after: after.cloned(),
        })
        .collect()
}

/// What identifies somebody has one record at the end of the save. So an address can go from one
/// record to another in one save, and two new records with the same one are refused. Gives who has
/// what then.
fn taken(
    found: &Found,
    all: &[Draft<'_>],
    problems: &mut Vec<Problem>,
) -> HashMap<Identity, (String, Uuid)> {
    // A new record with an ID that was used is not the one that has it.
    let saved = all.iter().filter(|one| !found.used.contains(&one.id));
    let saved: HashMap<_, _> = saved.map(|one| (one.id, one)).collect();
    let has = |one: &Draft<'_>, identity: &Identity| one.holds().any(|(own, ..)| own == *identity);
    // Whoever has it keeps it, unless this save takes it away from them.
    let holders = found.holders.iter().filter_map(|(identity, holder)| {
        let holder = holder.as_ref();
        let keeps = |id: &Uuid| saved.get(id).is_none_or(|one| has(one, identity));
        Some((
            identity.clone(),
            holder.filter(|(_, id)| keeps(id))?.clone(),
        ))
    });
    let mut holders: HashMap<Identity, (String, Uuid)> = holders.collect();
    for one in all {
        let asked = one.read.asked;
        for (identity, field, written) in one.holds() {
            if !found.holders.contains_key(&identity) {
                continue;
            }
            let own = || (asked.kind.name().to_owned(), one.id);
            let (kind, id) = holders.entry(identity).or_insert_with(own);
            if *id == one.id {
                continue;
            }
            let title = |one: &&Draft<'_>| called(one.read.asked.kind, &one.after);
            problems.push(Problem {
                field: Some(field.name.to_string()),
                want: Some(written.clone()),
                has: Some(Holder {
                    kind: kind.clone(),
                    id: *id,
                    name: saved.get(id).map_or_default(title),
                }),
                ..asked.problem(Reason::Taken)
            });
        }
    }
    holders
}
