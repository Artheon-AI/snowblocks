//! What an undo does to the options that a change was about: it puts back field by field what nobody
//! changed since, like with a record.
use std::collections::HashMap;

use serde_json::Value;
use sqlx::types::Json;
use uuid::Uuid;

use super::super::Stays;
use super::super::ahead::Ahead;
use super::super::undo::Back;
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
    /// The fields that this undo could put back.
    pub(in crate::records::save) fits: Vec<(Uuid, String)>,
    /// The records that say an option which goes again.
    pub(in crate::records::save) moves: Vec<Back>,
}

impl Returned {
    pub(in crate::records::save) fn remembered(&self) -> Result<Option<Value>, Failure> {
        let any = !self.options.is_empty();
        any.then(|| remembered(&self.options)).transpose()
    }
}

/// The options that a change was about.
pub(in crate::records::save) async fn changed_by(
    write: &mut Write,
    workspace: Uuid,
    revision: i64,
) -> Result<Vec<ChangedOption>, Failure> {
    let options = sqlx::query_scalar!(
        r#"SELECT options AS "options: Json<Vec<ChangedOption>>" FROM record_changes
        WHERE workspace_id = $1 AND revision = $2"#,
        workspace,
        revision,
    )
    .fetch_one(write.db())
    .await?;
    Ok(options.map_or_default(|Json(all)| all))
}

/// Put back what a change did to options, field by field like a record. The options are held alone.
pub(in crate::records::save) async fn give_back(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    changed: &[ChangedOption],
    ahead: &mut Ahead,
) -> Result<Returned, Failure> {
    let mut returned = Returned::default();
    let goes = |was: &&ChangedOption| {
        let mut fields = was.fields.iter();
        fields.any(|one| one.field == REMOVED && one.before.is_some())
    };
    let going = changed.iter().filter(goes).map(|was| was.id);
    go(write, workspace, going.collect()).await?;
    for was in changed {
        let Some(list) = list_of(kinds, &was.list) else {
            continue;
        };
        let all = options(write, workspace, list.name()).await?;
        let Some(before) = all.iter().find(|one| one.option.id == was.id) else {
            continue;
        };
        let (rest, _) = others(&all, Some(was.id));
        if goes(&was) && !before.option.removed {
            let to = was.to.as_ref().and_then(|to| offered(&all, to.id).ok());
            match away(
                write,
                kinds,
                workspace,
                list,
                (&rest, &before.option),
                to,
                ahead,
            )
            .await?
            {
                Ok(moves) => returned.moves.extend(moves),
                Err(because) => {
                    returned.kept.push((was.id, String::new(), None, because));
                    continue;
                }
            }
        }
        let mut after = before.clone();
        for one in &was.fields {
            let now = before.said(&one.field);
            let name = one.before.as_ref().and_then(Value::as_str);
            let is_taken = || one.field == NAME && name.is_some_and(|name| is_taken(&rest, name));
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
        let told = told(list, what, before, &after, was.to.clone());
        if !told.fields.is_empty() {
            put(write, workspace, list, before, &after).await?;
            returned.options.push(told);
        }
    }
    Ok(returned)
}

/// What an option that goes again takes with it, or why it stays: it is the last one, or records have
/// it since and nobody said which one they get.
async fn away(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    list: &dyn List,
    (rest, option): (&[&Choice], &Choice),
    to: Option<&Placed>,
    ahead: &mut Ahead,
) -> Result<Result<Vec<Back>, Stays>, Failure> {
    if list.may_go(rest, option).is_err() {
        return Ok(Err(Stays::Last));
    }
    if let Some(to) = to {
        let both = (option.id, to.option.id);
        return Ok(Ok(
            moves(write, kinds, workspace, list.name(), both, ahead).await?
        ));
    }
    let all = having(write, kinds, workspace, list.name(), option.id).await?;
    Ok(if all.is_empty() {
        Ok(Vec::new())
    } else {
        Err(Stays::Linked)
    })
}

/// How these options are now, by their IDs, each with its list.
pub(in crate::records::save) async fn now(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    ids: &[Uuid],
) -> Result<HashMap<Uuid, (&'static str, Placed)>, Failure> {
    let mut found = HashMap::new();
    if ids.is_empty() {
        return Ok(found);
    }
    for list in kinds.iter().flat_map(|kind| kind.lists()) {
        for one in options(write, workspace, list.name()).await? {
            if ids.contains(&one.option.id) {
                found.insert(one.option.id, (list.name(), one));
            }
        }
    }
    Ok(found)
}
