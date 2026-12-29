//! Changes the options of a list. Whoever removes one moves its records in the same change, however
//! many there are: they are read, decided, written and remembered like in every other save, so what
//! holds for one of them that somebody moves by hand holds here too.
//!
//! A save that sets an option and one that changes one wait for each other, before any record is
//! locked. So no record gets an option that is gone, and whoever comes second hears that it was
//! removed.
use std::collections::{BTreeMap, HashMap};

use serde_json::{Map, Value, json};
use sqlx::types::Json;
use uuid::Uuid;

use super::arrange::arrange;
use super::decide::fit;
use super::enter::By;
use super::erase::earlier;
use super::read::{new_id, read};
use super::request::EditField;
use super::store::store;
use super::undo::Back;
use super::{Actor, Asked, Beside, Done, Found, Given, Stays, Yields, record};
use crate::platform::{Database, Failure, Role, Write, digest, id, valid_operation};
use crate::records::field::{Choice, Description, Part, Type, find as described};
use crate::records::kind::{Kind, Kinds};
use crate::records::options::{
    ChangeOption, ChangedOption, List, NAME, OptionChanged, OptionDid, OptionSays, OtherOption,
    PLACE, Placed, REMOVED, difference, granted, is_taken, others, stands,
};
use crate::records::shape::Shape;

/// What a record that stayed is called in `record_undo_kept` if it is an option.
pub(super) const KEPT: &str = "option";

/// Whether any of these can say an option afterwards that it does not say now.
pub(super) fn are_set(asked: &[Asked<'_>]) -> bool {
    asked.iter().any(|one| match one.given {
        Given::Add(_) => true,
        Given::Change(edits, _) => edits.iter().any(|edit| {
            // One that is not here can be a choice of the team.
            described(one.kind.fields(), &edit.field).is_none_or(|of| match &of.is {
                Type::Choice { .. } => true,
                // It can also add a record, which begins with some options.
                Type::Link(link) => link.adds.is_some() || of.parts().iter().any(is_choice),
                _ => false,
            })
        }),
    })
}

fn is_choice(part: &Part) -> bool {
    matches!(part.is.is, Type::Choice { .. })
}

/// Wait for whoever changes an option, or with `alone` also for everybody who sets one.
pub(super) async fn hold(write: &mut Write, workspace: Uuid, alone: bool) -> Result<(), Failure> {
    sqlx::query!(
        "SELECT CASE WHEN $2 THEN
                pg_advisory_xact_lock(hashtextextended($1, 0))::text
            ELSE pg_advisory_xact_lock_shared(hashtextextended($1, 0))::text END",
        format!("{workspace}/options"),
        alone,
    )
    .fetch_one(write.db())
    .await?;
    Ok(())
}

/// The list with this name, if a team can change it.
fn list_of(kinds: Kinds, name: &str) -> Option<&'static dyn List> {
    let mut all = kinds.iter().flat_map(|kind| kind.lists());
    all.find(|list| list.name() == name).copied()
}

/// All options of a list in their order, also those that were removed.
async fn options(write: &mut Write, workspace: Uuid, list: &str) -> Result<Vec<Placed>, Failure> {
    let rows = sqlx::query!(
        r#"SELECT id, name, colour, means, removed_at IS NOT NULL AS "removed!",
            trim_scale(place)::text AS "place!",
            option_numbers(o) AS "numbers!: Json<BTreeMap<String, i64>>"
        FROM record_options o WHERE workspace_id = $1 AND list = $2 ORDER BY o.place, id"#,
        workspace,
        list,
    )
    .fetch_all(write.db())
    .await?;
    let all = rows.into_iter().map(|row| Placed {
        option: Choice {
            id: row.id,
            name: row.name,
            colour: row.colour,
            means: row.means,
            removed: row.removed,
            numbers: row.numbers.0,
        },
        place: row.place,
    });
    Ok(all.collect())
}

/// What somebody wants of a list.
enum Wish<'a> {
    Add(Uuid, &'a OptionSays),
    Edit(Uuid, &'a OptionSays),
    Remove(Uuid, Option<Uuid>),
}

impl<'a> Wish<'a> {
    fn of(input: &'a ChangeOption) -> Option<Self> {
        let known = match &input.id {
            Some(text) => Some(id(text)?),
            None => None,
        };
        match (&input.add, &input.edit, &input.remove) {
            (Some(says), None, None) => Some(Self::Add(known.or_else(new_id)?, says)),
            (None, Some(says), None) => Some(Self::Edit(known?, says)),
            (None, None, Some(remove)) => {
                let to = match &remove.to {
                    Some(to) => Some(id(to)?),
                    None => None,
                };
                (to != known).then_some(Self::Remove(known?, to))
            }
            _ => None,
        }
    }
}

pub(crate) async fn change(
    db: &Database,
    kinds: Kinds,
    input: ChangeOption,
    token: &str,
    destination: &str,
) -> Result<OptionChanged, Failure> {
    let list = list_of(kinds, &input.list);
    let wish = Wish::of(&input).filter(|_| valid_operation(&input.operation_id));
    let request = json!([input.list, input.id, input.add, input.edit, input.remove]);
    let operation = (&*input.operation_id, digest(&request.to_string()));
    let (Some(list), Some(wish)) = (list, wish) else {
        let workspace = input.workspace.at(destination)?;
        workspace.allows(db, token, Role::manages).await?;
        return Err(Failure::InvalidRequest);
    };
    if input.workspace.workspace_id != destination {
        return Err(Failure::InvalidRequest);
    }
    let by = By::Person {
        workspace: &input.workspace,
        token,
        agent: input.agent.as_deref(),
        may: Role::manages,
    };
    let line = format!("records/{}", input.workspace.workspace_id);
    let mut write = Write::in_line(db, &line).await?;
    let actor = by.enter(&mut write, operation.0).await?;
    if let Some((revision, _)) = earlier(&mut write, &actor, &operation).await? {
        return answered(&mut write, actor.workspace, revision).await;
    }
    hold(&mut write, actor.workspace, true).await?;
    let all = options(&mut write, actor.workspace, list.name()).await?;
    let (changed, done) = match wish {
        Wish::Add(id, says) => {
            let after = wanted(&mut write, list, &all, None, id, says).await?;
            add(&mut write, actor.workspace, list, &after).await?;
            let mut before = after.clone();
            before.option.removed = true;
            (told(list, OptionDid::Added, &before, &after, None), None)
        }
        Wish::Edit(id, says) => {
            let before = offered(&all, id)?;
            let after = wanted(&mut write, list, &all, Some(before), id, says).await?;
            let told = told(list, OptionDid::Edited, before, &after, None);
            if told.fields.is_empty() {
                return Ok(OptionChanged {
                    revision: None,
                    mark: None,
                    option: None,
                    records: 0,
                });
            }
            put(&mut write, actor.workspace, list, before, &after).await?;
            (told, None)
        }
        Wish::Remove(id, to) => {
            let before = offered(&all, id)?;
            let (rest, at) = others(&all, Some(id));
            list.may_go(&rest, &before.option)?;
            let to = match to {
                Some(to) => {
                    let to = &offered(&all, to)?.option;
                    if !list.takes(to) {
                        return Err(Failure::OptionFixed);
                    }
                    Some(to)
                }
                None => None,
            };
            let mut after = before.clone();
            after.option.removed = true;
            put(&mut write, actor.workspace, list, before, &after).await?;
            let done = match to {
                Some(to) => {
                    // The time counts from here, because many records can have it.
                    write.extend().await?;
                    Some(replace(&mut write, kinds, &actor, list, id, to.id).await?)
                }
                None => {
                    let instead = list.instead(&rest, at.unwrap_or_default());
                    let used = used(&mut write, kinds, actor.workspace, list, id, instead).await?;
                    if let Some(used) = used {
                        return Err(used);
                    }
                    None
                }
            };
            (
                told(list, OptionDid::Removed, before, &after, to.map(Into::into)),
                done,
            )
        }
    };
    let done = done.unwrap_or_default();
    let beside = Beside {
        options: Some(remembered(std::slice::from_ref(&changed))?),
        ..Beside::default()
    };
    let records = done.iter().filter(|one| one.changes()).count();
    let (revision, mark) = record(write, &actor, &operation, &done, beside).await?;
    Ok(OptionChanged {
        revision: Some(revision),
        mark: Some(mark.to_string()),
        option: Some(changed),
        records: i64::try_from(records).unwrap_or(i64::MAX),
    })
}

/// What a change that was saved before answers.
async fn answered(
    write: &mut Write,
    workspace: Uuid,
    revision: i64,
) -> Result<OptionChanged, Failure> {
    let row = sqlx::query!(
        r#"SELECT mark, options AS "options: Json<Vec<ChangedOption>>",
            (SELECT count(*) FROM changed_records r
                WHERE r.workspace_id = $1 AND r.revision = $2) AS "records!"
        FROM record_changes WHERE workspace_id = $1 AND revision = $2"#,
        workspace,
        revision,
    )
    .fetch_one(write.db())
    .await?;
    Ok(OptionChanged {
        revision: Some(revision),
        mark: Some(row.mark.to_string()),
        option: row.options.and_then(|Json(all)| all.into_iter().next()),
        records: row.records,
    })
}

fn offered(all: &[Placed], id: Uuid) -> Result<&Placed, Failure> {
    let mut all = all.iter();
    let one = all.find(|one| one.option.id == id && !one.option.removed);
    one.ok_or(Failure::OptionUnknown)
}

fn told(
    list: &dyn List,
    what: OptionDid,
    before: &Placed,
    after: &Placed,
    to: Option<OtherOption>,
) -> ChangedOption {
    ChangedOption {
        list: list.name().to_owned(),
        id: after.option.id,
        name: after.option.name.clone(),
        what,
        fields: difference(before, after),
        to,
    }
}

fn remembered(all: &[ChangedOption]) -> Result<Value, Failure> {
    serde_json::to_value(all).map_err(|_| Failure::Unavailable)
}

/// The option as somebody wants it, or why it cannot be like that.
async fn wanted(
    write: &mut Write,
    list: &dyn List,
    all: &[Placed],
    before: Option<&Placed>,
    id: Uuid,
    says: &OptionSays,
) -> Result<Placed, Failure> {
    let (rest, is_at) = others(all, before.map(|one| one.option.id));
    // Not even one that was removed has the ID of a new one.
    if before.is_none() && all.iter().any(|one| one.option.id == id) {
        return Err(Failure::InvalidRequest);
    }
    let at = stands(list, &rest, is_at, says.place)?;
    let was = before.map(|one| &one.option);
    if is_at != Some(at) && was.is_some_and(|one| !list.may_move(one)) {
        return Err(Failure::OptionFixed);
    }
    let option = granted(list, &rest, was, id, says)?;
    let place = match before {
        Some(before) if is_at == Some(at) => before.place.clone(),
        _ => {
            // One that was removed keeps its place between the others, and so finds it again.
            let place = |of: Uuid| all.iter().position(|one| one.option.id == of);
            let behind = at.checked_sub(1).and_then(|at| place(rest[at].id));
            let is_other = |one: &&Placed| one.option.id != id;
            let (low, high) = if let Some(behind) = behind {
                (Some(&all[behind]), all[behind + 1..].iter().find(is_other))
            } else {
                let first = rest.first().and_then(|one| place(one.id));
                let first = first.unwrap_or(all.len());
                (all[..first].iter().rfind(is_other), all.get(first))
            };
            between(write, low, high).await?
        }
    };
    Ok(Placed { option, place })
}

/// The place in the middle of two others. Numbers in PostgreSQL are exact, however often somebody
/// does this.
async fn between(
    write: &mut Write,
    low: Option<&Placed>,
    high: Option<&Placed>,
) -> Result<String, Failure> {
    let place = sqlx::query_scalar!(
        r#"SELECT trim_scale(CASE WHEN g.low IS NULL THEN coalesce(g.high - 1, 1)
            WHEN g.high IS NULL THEN g.low + 1 ELSE (g.low + g.high) * 0.5 END)::text AS "place!"
        FROM (SELECT $1::text::numeric AS low, $2::text::numeric AS high) g"#,
        low.map(|one| &*one.place),
        high.map(|one| &*one.place),
    )
    .fetch_one(write.db())
    .await?;
    Ok(place)
}

async fn add(
    write: &mut Write,
    workspace: Uuid,
    list: &dyn List,
    new: &Placed,
) -> Result<(), Failure> {
    let numbers = new.option.numbers.iter();
    let mut row: Map<_, _> = numbers
        .map(|(name, one)| (name.clone(), (*one).into()))
        .collect();
    let own = json!({
        "workspace_id": workspace, "id": new.option.id, "list": list.name(),
        "name": new.option.name, "colour": new.option.colour, "place": new.place,
    });
    row.extend(own.as_object().cloned().unwrap_or_default());
    sqlx::query!(
        "INSERT INTO record_options
        SELECT o.* FROM jsonb_populate_record(NULL::record_options, $1) o",
        Value::Object(row),
    )
    .execute(write.db())
    .await?;
    Ok(())
}

async fn put(
    write: &mut Write,
    workspace: Uuid,
    list: &dyn List,
    before: &Placed,
    after: &Placed,
) -> Result<(), Failure> {
    sqlx::query!(
        "UPDATE record_options SET name = $3, colour = $4, place = $5::text::numeric,
            removed_at = CASE WHEN $6 THEN coalesce(removed_at, now()) END
        WHERE workspace_id = $1 AND id = $2",
        workspace,
        after.option.id,
        after.option.name,
        after.option.colour,
        after.place,
        after.option.removed,
    )
    .execute(write.db())
    .await?;
    if before.option.numbers != after.option.numbers {
        list.write(write.db(), workspace, &after.option).await?;
    }
    Ok(())
}

/// The refusal for one that records still have.
async fn used(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    list: &dyn List,
    option: Uuid,
    instead: Option<&Choice>,
) -> Result<Option<Failure>, Failure> {
    let (mut records, mut trashed) = (0, 0);
    for (kind, ids) in having(write, kinds, workspace, list.name(), option).await? {
        let all = kind.load(write.db(), workspace, &ids).await?;
        let in_trash = all.iter().filter(|one| one.trashed_at.is_some());
        trashed += i64::try_from(in_trash.count()).unwrap_or(i64::MAX);
        records += i64::try_from(all.len()).unwrap_or(i64::MAX);
    }
    Ok((records > 0).then(|| Failure::OptionUsed {
        records,
        trashed,
        to: instead.map(|one| one.id.to_string()),
    }))
}

/// The records of each kind that say this option.
async fn having(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    list: &str,
    option: Uuid,
) -> Result<Vec<(&'static dyn Kind, Vec<Uuid>)>, Failure> {
    let mut all = Vec::new();
    for kind in kinds {
        if kind.lists().iter().any(|one| one.name() == list) {
            let ids = kind.having(write.db(), workspace, list, option).await?;
            if !ids.is_empty() {
                all.push((*kind, ids));
            }
        }
    }
    Ok(all)
}

/// What gives each record that says this option another one. Nobody can give it to a record or take
/// it away meanwhile, so what is read here still holds when the records are locked.
pub(super) async fn moves(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    list: &str,
    (from, to): (Uuid, Uuid),
) -> Result<Vec<Back>, Failure> {
    let mut all = Vec::new();
    for (kind, ids) in having(write, kinds, workspace, list, from).await? {
        for record in kind.load(write.db(), workspace, &ids).await? {
            let edits = record.fields.iter().filter_map(|(field, value)| {
                let of = described(kind.fields(), &field.name).filter(|of| of.made.is_none())?;
                let want = replaced(of, value, list, (from, to))?;
                Some(EditField {
                    field: field.name.to_string(),
                    saw: Some(value.clone()),
                    want: Some(want),
                })
            });
            all.push(Back {
                kind,
                id: record.id,
                edits: edits.collect(),
                moves: None,
            });
        }
    }
    Ok(all)
}

/// This value with the other option, if it says the first one.
fn replaced(
    of: &Description,
    value: &Value,
    list: &str,
    (from, to): (Uuid, Uuid),
) -> Option<Value> {
    let from = Value::from(from.to_string());
    let is_it = |is: &Type| matches!(is, Type::Choice { list: own, .. } if own == list);
    if is_it(&of.is) {
        return (*value == from).then(|| to.to_string().into());
    }
    let parts = of.parts().iter().filter(|part| is_it(&part.is.is));
    let says: Vec<_> = parts.filter(|part| value[part.key()] == from).collect();
    (!says.is_empty()).then(|| {
        let mut value = value.clone();
        for part in says {
            value[part.key()] = to.to_string().into();
        }
        value
    })
}

/// Give every record that says this option the other one, as if somebody did it with each of them.
async fn replace(
    write: &mut Write,
    kinds: Kinds,
    actor: &Actor,
    list: &dyn List,
    from: Uuid,
    to: Uuid,
) -> Result<Vec<Done>, Failure> {
    let moves = moves(write, kinds, actor.workspace, list.name(), (from, to)).await?;
    if moves.is_empty() {
        return Ok(Vec::new());
    }
    let asked: Vec<_> = moves
        .iter()
        .enumerate()
        .map(|(at, one)| one.asked(at, Yields::Nothing, true))
        .collect();
    // It has the option that goes as one that was removed, and what already says that still fits.
    let shape = Shape::read(write.db(), kinds, actor.workspace).await?;
    let (mut read, problems) = read(&asked, kinds, &shape, actor)?;
    let nobody = std::collections::BTreeSet::new();
    let found = Found::hold(write, actor.workspace, kinds, &shape, &read, &nobody).await?;
    // Somebody may have erased one since.
    read.retain(|one| {
        one.asked
            .id
            .is_some_and(|id| found.records.contains_key(&id))
    });
    let done = fit(&mut read, &found, actor, problems).map_err(|_| Failure::Unavailable)?;
    store(write, actor.workspace, kinds, &found, &done).await?;
    arrange(write, actor.workspace, &asked, &done).await?;
    Ok(done)
}

/// What an undo does to the options of a change.
#[derive(Default)]
pub(super) struct Returned {
    pub(super) options: Vec<ChangedOption>,
    /// What stays as it is: the option, the field or nothing for all of it, what the undo wanted, and
    /// why.
    pub(super) kept: Vec<(Uuid, String, Option<Value>, Stays)>,
    /// The fields that this undo could put back.
    pub(super) fits: Vec<(Uuid, String)>,
    /// The records that say an option which goes again.
    pub(super) moves: Vec<Back>,
}

impl Returned {
    pub(super) fn remembered(&self) -> Result<Option<Value>, Failure> {
        let any = !self.options.is_empty();
        any.then(|| remembered(&self.options)).transpose()
    }
}

/// The options that a change was about.
pub(super) async fn changed_by(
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
pub(super) async fn give_back(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    changed: &[ChangedOption],
) -> Result<Returned, Failure> {
    let mut returned = Returned::default();
    for was in changed {
        let Some(list) = list_of(kinds, &was.list) else {
            continue;
        };
        let all = options(write, workspace, list.name()).await?;
        let Some(before) = all.iter().find(|one| one.option.id == was.id) else {
            continue;
        };
        let (rest, _) = others(&all, Some(was.id));
        let goes = |one: &&super::Replaced| one.field == REMOVED && one.before.is_some();
        if was.fields.iter().any(|one| goes(&one)) && !before.option.removed {
            let to = was.to.as_ref().and_then(|to| offered(&all, to.id).ok());
            match away(write, kinds, workspace, list, (&rest, &before.option), to).await? {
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
) -> Result<Result<Vec<Back>, Stays>, Failure> {
    if list.may_go(rest, option).is_err() {
        return Ok(Err(Stays::Last));
    }
    if let Some(to) = to {
        let both = (option.id, to.option.id);
        return Ok(Ok(moves(write, kinds, workspace, list.name(), both).await?));
    }
    let all = having(write, kinds, workspace, list.name(), option.id).await?;
    Ok(if all.is_empty() {
        Ok(Vec::new())
    } else {
        Err(Stays::Linked)
    })
}

/// How these options are now, by their IDs, each with its list.
pub(super) async fn now(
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
