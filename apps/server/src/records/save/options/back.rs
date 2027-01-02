//! What an undo does to the options that a change was about: it puts back field by field what nobody
//! changed since, like with a record.
use std::collections::{BTreeMap, HashMap, HashSet};

use serde_json::Value;
use uuid::Uuid;

use super::super::ahead::Ahead;
use super::super::undo::Back;
use super::super::{Move, Stays};
use super::{between, go, having, list_of, moves, offered, options, put, remembered, told};
use crate::platform::{Failure, Write};
use crate::records::field::Choice;
use crate::records::kind::Kinds;
use crate::records::options::{
    ChangedOption, List, NAME, OptionDid, PLACE, Placed, REMOVED, is_taken, others,
};

/// What an undo does to the options of a change.
#[derive(Default)]
pub(in crate::records::save) struct Returned {
    pub(in crate::records::save) options: Vec<ChangedOption>,
    /// What stays as it is: the option, the field or nothing for all of it, what the undo wanted, and
    /// why.
    pub(in crate::records::save) kept: Vec<(Uuid, String, Option<Value>, Stays)>,
    /// Both kept and restored properties of the fields themselves.
    pub(in crate::records::save) field_rows: Vec<Value>,
    /// Option properties that could go back.
    pub(in crate::records::save) fits: Vec<(Uuid, String)>,
    deferred: Vec<ChangedOption>,
    /// The records that say an option which goes again.
    pub(in crate::records::save) moves: Vec<Back>,
}

impl Returned {
    pub(in crate::records::save) fn remembered(&self) -> Result<Option<Value>, Failure> {
        let any = !self.options.is_empty();
        any.then(|| remembered(&self.options)).transpose()
    }
}

/// A form can swap two names. Follow the renames until the name is
/// free, or until a later change prevents one of them going back.
fn taken(rest: &[&Choice], changed: &[ChangedOption], name: &str) -> bool {
    let mut seen = HashSet::new();
    let mut wanted = name;
    while let Some(other) = rest.iter().find(|other| is_taken(&[other], wanted)) {
        if !seen.insert(other.id) {
            return false;
        }
        let rename = changed
            .iter()
            .find(|was| was.id == other.id)
            .and_then(|was| was.fields.iter().find(|field| field.field == NAME))
            .filter(|field| {
                field.after.as_ref().and_then(Value::as_str) == Some(other.name.as_str())
            });
        let Some(next) = rename.and_then(|field| field.before.as_ref()?.as_str()) else {
            return true;
        };
        wanted = next;
    }
    false
}

/// Put back what a change did to options, field by field like a record. The options are held alone.
pub(in crate::records::save) async fn give_back(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    changed: &[ChangedOption],
    ahead: &mut Ahead,
    back: &mut [Back],
) -> Result<Returned, Failure> {
    let mut returned = Returned::default();
    let goes = |was: &&ChangedOption| {
        let mut fields = was.fields.iter();
        fields.any(|one| one.field == REMOVED && one.before.is_some())
    };
    let going = changed.iter().filter(goes).map(|was| was.id);
    go(write, workspace, going.collect()).await?;
    let mut transfers = BTreeMap::<_, BTreeMap<_, _>>::new();
    // A replacement may itself be an option restored in this undo.
    let mut ordered: Vec<_> = changed.iter().collect();
    ordered.sort_by_key(goes);
    for was in ordered {
        // The records in this very change can still have an option it
        // added. Look for other uses only after their edits have gone back.
        if !back.is_empty() && goes(&was) && was.to.is_none() && !was.empty {
            returned.deferred.push(was.clone());
            continue;
        }
        let plain = crate::records::Plain::own(&was.list);
        let list: &dyn List = match list_of(kinds, &was.list) {
            Some(one) => one,
            None => &plain,
        };
        let all = options(write, workspace, list.name()).await?;
        let Some(before) = all.iter().find(|one| one.option.id == was.id) else {
            continue;
        };
        let (rest, _) = others(&all, Some(was.id));
        if goes(&was) && !before.option.removed {
            let to = was.to.as_ref().and_then(|to| offered(&all, to.id).ok());
            let because = if list.may_go(&rest, &before.option).is_err() {
                Some(Stays::Last)
            } else if to.is_some() || was.empty {
                transfers
                    .entry(list.name().to_owned())
                    .or_default()
                    .insert(was.id, to.map(|one| one.option.id));
                None
            } else if !having(write, kinds, workspace, list.name(), was.id)
                .await?
                .is_empty()
            {
                Some(Stays::Linked)
            } else {
                None
            };
            if let Some(because) = because {
                returned.kept.push((was.id, String::new(), None, because));
                continue;
            }
        }
        let Some(mut after) = restore(&mut returned, was, before, list, &rest, changed) else {
            continue;
        };
        let is_back = before.option.removed && !after.option.removed;
        // Somebody may have put another one there since.
        let same = |one: &Placed| one.option.id != was.id && one.place == after.place;
        if (is_back || before.place != after.place)
            && let Some(at) = all.iter().position(same)
        {
            let next = all[at + 1..].iter().find(|one| one.option.id != was.id);
            let place = between(write, Some(&all[at]), next).await?;
            after.say(PLACE, Some(&place.into()));
        }
        let what = match (before.option.removed, after.option.removed) {
            (true, false) => OptionDid::Restored,
            (false, true) => OptionDid::Removed,
            _ => OptionDid::Edited,
        };
        after.option.successor = was.to.as_ref().map(|to| to.id);
        let mut told = told(list, what, before, &after, was.to.clone());
        told.empty = was.empty;
        if !told.fields.is_empty() {
            put(write, workspace, list, before, &after).await?;
            returned.options.push(told);
        }
    }
    for (name, values) in transfers {
        returned
            .moves
            .extend(moves(write, kinds, workspace, &name, &values, ahead).await?);
    }
    trash_added(write, kinds, workspace, ahead, back, &returned.deferred).await?;
    Ok(returned)
}

fn restore(
    returned: &mut Returned,
    was: &ChangedOption,
    before: &Placed,
    list: &dyn List,
    rest: &[&Choice],
    changed: &[ChangedOption],
) -> Option<Placed> {
    let mut after = before.clone();
    let other_names = |name: &str| taken(rest, changed, name);
    if before.option.removed && was.what == OptionDid::Removed {
        let because = if other_names(&before.option.name) {
            Some(Stays::Taken)
        } else if list.settle(rest, None, &mut after.option).is_err() {
            Some(Stays::Invalid)
        } else {
            None
        };
        if let Some(because) = because {
            returned.kept.push((was.id, String::new(), None, because));
            return None;
        }
    }
    for one in &was.fields {
        let now = before.said(&one.field);
        let name = one.before.as_ref().and_then(Value::as_str);
        let is_taken = || one.field == NAME && name.is_some_and(other_names);
        let because = if now == one.before {
            None
        } else if now != one.after {
            Some(Stays::Changed)
        } else if is_taken() {
            Some(Stays::Taken)
        } else {
            after.say(&one.field, one.before.as_ref());
            None
        };
        let field = one.field.clone();
        match because {
            Some(because) => returned
                .kept
                .push((was.id, field, one.before.clone(), because)),
            None => returned.fits.push((was.id, field)),
        }
    }
    Some(after)
}

async fn trash_added(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    ahead: &mut Ahead,
    back: &mut [Back],
    deferred: &[ChangedOption],
) -> Result<(), Failure> {
    if !deferred.is_empty()
        && back
            .iter()
            .any(|one| matches!(one.moves, Some(Move::ToTrash)))
    {
        // New records have no before-values in history. Remove their new
        // choices as they go to the trash, so restoring one remains safe.
        let shape = crate::records::shape::Shape::read(write.db(), kinds, workspace).await?;
        for was in deferred {
            let list = list_of(kinds, &was.list);
            let all = options(write, workspace, &was.list).await?;
            let rest = others(&all, Some(was.id)).0;
            let to = list
                .filter(|l| !l.allows_empty())
                .and_then(|l| l.instead(&rest, 0))
                .map(|o| o.id);
            let transfers = std::collections::BTreeMap::from([(was.id, to)]);
            for one in back
                .iter_mut()
                .filter(|one| matches!(one.moves, Some(Move::ToTrash)))
            {
                let ids = [one.id];
                let mut records = ahead.now(write, workspace, one.kind, &ids).await?;
                if let Some(record) = records.next()
                    && let Some(changes) =
                        super::moving::moved(&shape, one.kind, record, &was.list, &transfers)
                {
                    one.edits.extend(changes.edits);
                }
            }
        }
    }
    Ok(())
}

impl Returned {
    pub(in crate::records::save) async fn finish(
        &mut self,
        write: &mut Write,
        kinds: Kinds,
        workspace: Uuid,
    ) -> Result<(), Failure> {
        if self.deferred.is_empty() {
            return Ok(());
        }
        let mut later = give_back(
            write,
            kinds,
            workspace,
            &self.deferred,
            &mut Ahead::default(),
            &mut [],
        )
        .await?;
        self.options.append(&mut later.options);
        self.kept.append(&mut later.kept);
        self.fits.append(&mut later.fits);
        Ok(())
    }
}

/// How these options are now, by their IDs, each with its list.
pub(in crate::records::save) async fn now(
    write: &mut Write,
    workspace: Uuid,
    ids: &[Uuid],
) -> Result<HashMap<Uuid, (String, Placed)>, Failure> {
    let mut found = HashMap::new();
    if ids.is_empty() {
        return Ok(found);
    }
    let lists = sqlx::query_scalar!(
        "SELECT DISTINCT list FROM record_options WHERE workspace_id=$1 AND id=ANY($2)",
        workspace,
        ids
    )
    .fetch_all(write.db())
    .await?;
    for list in lists {
        for one in options(write, workspace, &list).await? {
            if ids.contains(&one.option.id) {
                found.insert(one.option.id, (list.clone(), one));
            }
        }
    }
    Ok(found)
}
