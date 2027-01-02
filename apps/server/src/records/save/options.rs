//! Changes the options of a list. Whoever removes one moves its records in the same change, however
//! many there are: they are read, decided, written and remembered like in every other save, so what
//! holds for one of them that somebody moves by hand holds here too.
//!
//! A save that sets an option and one that removes it wait for each other, before any record is
//! locked. So no record gets an option that is gone, and whoever comes second hears that it was
//! removed. A save that sets another one goes on meanwhile, because a removal can take a second.
mod back;
pub(super) mod form;
pub(super) mod inline;
pub(super) mod moving;
use moving::{having, moves, replace, used};

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value, json};
use sqlx::types::Json;
use uuid::Uuid;

pub(super) use self::back::{Returned, give_back, now};
use super::ahead::Ahead;
use super::enter::By;
use super::erase::earlier;
use super::read::new_id;
use super::{Asked, Beside, Given, record};
use crate::platform::{Database, Failure, Role, Write, digest, id, valid_operation};
use crate::records::field::{Choice, Description, Start, Type, find as described};
use crate::records::kind::{Kinds, find};
use crate::records::options::{
    ChangeOption, ChangedOption, List, OptionChanged, OptionDid, OptionSays, OtherOption, Placed,
    Plain, changed as changed_since, difference, granted, others, stands,
};

/// What a record that stayed is called in `record_undo_kept` if it is an option.
pub(super) const KEPT: &str = "option";

/// The options that a save gives to records, of the lists that a team can change.
pub(super) enum Sets {
    /// These, which is nothing for most saves.
    These(BTreeSet<Uuid>),
    /// The rules of a kind choose one, such as the first stage for a new deal.
    Any,
}

impl Sets {
    pub(super) fn of(kinds: Kinds, asked: &[Asked<'_>]) -> Self {
        let mut these = BTreeSet::new();
        for one in asked {
            // The description is read after these locks. An own field may
            // disappear or be a choice whose options the team can change.
            match one.given {
                // A move changes how many live records have a value.
                Given::Change(_, Some(_)) if one.kind.own_fields().is_some() => return Self::Any,
                Given::Add(given) if given.keys().any(|key| key.starts_with("own.")) => {
                    return Self::Any;
                }
                Given::Change(edits, _) if edits.iter().any(|e| e.field.starts_with("own.")) => {
                    return Self::Any;
                }
                _ => {}
            }
            let all = one.kind.fields();
            let fits = match one.given {
                Given::Append(_) | Given::Finish { .. } => true,
                Given::Add(given) => all.iter().all(|of| match given.get(&*of.key) {
                    Some(value) => names(kinds, of, Some(value), &mut these),
                    None => {
                        !matches!(of.starts, Start::First | Start::Means(_))
                            || !can_change(kinds, &of.is)
                    }
                }),
                Given::Change(edits, _) => edits.iter().all(|edit| {
                    let of = described(all, &edit.field);
                    of.is_none_or(|of| names(kinds, of, edit.want.as_ref(), &mut these))
                }),
            };
            if !fits {
                return Self::Any;
            }
        }
        Self::These(these)
    }
}

/// Collect the options that this value says. False if somebody else chooses one because of it.
fn names(
    kinds: Kinds,
    of: &Description,
    value: Option<&Value>,
    these: &mut BTreeSet<Uuid>,
) -> bool {
    if can_change(kinds, &of.is) {
        // Whoever empties the stage of a lost deal opens it again.
        let Some(value) = value.filter(|value| !value.is_null()) else {
            return false;
        };
        these.extend(value.as_str().and_then(id));
    }
    let Some(link) = of.link() else { return true };
    let several = value.and_then(Value::as_array).map(Vec::as_slice);
    let one = value.map_or(&[][..], std::slice::from_ref);
    several.unwrap_or(one).iter().all(|value| {
        let parts = link.parts.iter();
        let parts = parts.filter(|part| can_change(kinds, &part.is.is));
        these.extend(parts.filter_map(|part| id(value[part.key()].as_str()?)));
        // It adds another record, which can begin with an option.
        value["new"].is_null()
            || link
                .target(value)
                .and_then(|kind| find(kinds, kind))
                .is_none_or(|kind| kind.lists().is_empty())
    })
}

/// Whether a team can change the options of this field.
fn can_change(kinds: Kinds, is: &Type) -> bool {
    matches!(is, Type::Choice { list, .. } if list_of(kinds, list).is_some())
}

/// Wait for whoever removes one of these options, and keep it until this save is over.
pub(super) async fn hold(write: &mut Write, workspace: Uuid, sets: &Sets) -> Result<(), Failure> {
    let these = match sets {
        Sets::Any => vec![format!("{workspace}/options")],
        Sets::These(these) => these.iter().map(|id| key(workspace, *id)).collect(),
    };
    if !these.is_empty() {
        sqlx::query!(
            "SELECT pg_advisory_xact_lock_shared(hashtextextended(key, 0))::text
            FROM unnest($1::text[]) key",
            &these,
        )
        .fetch_all(write.db())
        .await?;
    }
    Ok(())
}

/// Wait for whoever else changes options, and for the saves that leave the choice to us.
pub(super) async fn alone(write: &mut Write, workspace: Uuid) -> Result<(), Failure> {
    take(write, vec![format!("{workspace}/options")]).await
}

/// Wait for whoever gives one of these to a record. Nobody does until this change is over, so whoever
/// looks now for the records that have them finds all. Only for whoever is `alone`.
async fn go(write: &mut Write, workspace: Uuid, options: BTreeSet<Uuid>) -> Result<(), Failure> {
    let options = options.into_iter().map(|id| key(workspace, id));
    take(write, options.collect()).await
}

fn key(workspace: Uuid, option: Uuid) -> String {
    format!("{workspace}/option/{option}")
}

async fn take(write: &mut Write, keys: Vec<String>) -> Result<(), Failure> {
    sqlx::query!(
        "SELECT pg_advisory_xact_lock(hashtextextended(key, 0))::text FROM unnest($1::text[]) key",
        &keys,
    )
    .fetch_all(write.db())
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
            successor: None,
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
    Remove(Uuid, Option<Uuid>, bool),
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
                    Some(to) if to == "none" => None,
                    Some(to) => Some(id(to)?),
                    None => None,
                };
                (to != known).then_some(Self::Remove(known?, to, remove.to.is_some()))
            }
            _ => None,
        }
    }
}

async fn before_removing(
    write: &mut Write,
    kinds: Kinds,
    workspace: Uuid,
    list: &str,
    wish: &Wish<'_>,
) -> Result<Ahead, Failure> {
    Ok(if let Wish::Remove(id, _, true) = *wish {
        write.extend().await?;
        let those = having(write, kinds, workspace, list, id).await?;
        if those.iter().map(|(_, ids)| ids.len()).sum::<usize>() <= super::MOST {
            Ahead::read(write, workspace, &those).await?
        } else {
            Ahead::default()
        }
    } else {
        Ahead::default()
    })
}

pub(crate) async fn change(
    db: &Database,
    kinds: Kinds,
    input: ChangeOption,
    token: &str,
    destination: &str,
) -> Result<OptionChanged, Failure> {
    let plain = Plain::own(&input.list);
    let fixed = list_of(kinds, &input.list);
    let list: &dyn List = match fixed {
        Some(list) => list,
        None => &plain,
    };
    let own = fixed.is_none() && input.list.contains(".own.");
    let may = if own { Role::edits } else { Role::manages };
    let wish = Wish::of(&input).filter(|_| valid_operation(&input.operation_id));
    let request = json!([
        input.list,
        input.id,
        input.add,
        input.edit,
        input.remove,
        input.saw
    ]);
    let operation = (&*input.operation_id, digest(&request.to_string()));
    let Some(wish) = wish.filter(|_| fixed.is_some() || own) else {
        let workspace = input.workspace.at(destination)?;
        workspace.allows(db, token, may).await?;
        return Err(Failure::InvalidRequest);
    };
    if input.workspace.workspace_id != destination {
        return Err(Failure::InvalidRequest);
    }
    let by = By::Person {
        workspace: &input.workspace,
        token,
        agent: input.agent.as_deref(),
        may,
    };
    let line = format!("records/{}", input.workspace.workspace_id);
    let mut write = Write::in_line(db, &line).await?;
    let actor = by.enter(&mut write, operation.0).await?;
    if let Some((revision, _)) = earlier(&mut write, &actor, &operation).await? {
        return answered(&mut write, actor.workspace, revision).await;
    }
    let ahead = before_removing(&mut write, kinds, actor.workspace, list.name(), &wish).await?;
    alone(&mut write, actor.workspace).await?;
    if own {
        let shape = super::Shape::read(write.db(), kinds, actor.workspace).await?;
        if !kinds.iter().any(|kind| {
            shape
                .of(*kind)
                .iter()
                .any(|field| matches!(&field.is,Type::Choice{list,..} if list==&input.list))
        }) {
            return Err(Failure::FieldUnknown);
        }
    }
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
            let saw = input.saw.as_ref();
            match edited(&mut write, actor.workspace, list, &all, id, says, saw).await? {
                Some(told) => (told, None),
                None => return Ok(OptionChanged::default()),
            }
        }
        Wish::Remove(id, to, decided) => {
            remove(
                &mut write,
                kinds,
                &actor,
                list,
                &all,
                (id, to, decided),
                ahead,
            )
            .await?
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

async fn remove(
    write: &mut Write,
    kinds: Kinds,
    actor: &super::Actor,
    list: &dyn List,
    all: &[Placed],
    (id, to, decided): (Uuid, Option<Uuid>, bool),
    ahead: Ahead,
) -> Result<(ChangedOption, Option<Vec<super::Done>>), Failure> {
    if decided && to.is_none() && !list.allows_empty() {
        return Err(Failure::OptionFixed);
    }
    go(write, actor.workspace, BTreeSet::from([id])).await?;
    let before = offered(all, id)?;
    let (rest, at) = others(all, Some(id));
    list.may_go(&rest, &before.option)?;
    let to = to.map(|to| offered(all, to)).transpose()?;
    let to = to.map(|to| &to.option);
    if to.is_some_and(|to| !list.takes(to)) {
        return Err(Failure::OptionFixed);
    }
    let mut after = before.clone();
    after.option.removed = true;
    after.option.successor = to.map(|one| one.id);
    put(write, actor.workspace, list, before, &after).await?;
    let done = if decided {
        // The time counts from here, because many records can have it.
        write.extend().await?;
        Some(
            replace(
                write,
                kinds,
                actor,
                list.name(),
                &BTreeMap::from([(id, after.option.successor)]),
                ahead,
            )
            .await?,
        )
    } else {
        let instead = list.instead(&rest, at.unwrap_or_default());
        let used = used(write, kinds, actor.workspace, list, id, instead).await?;
        if let Some(used) = used {
            return Err(used);
        }
        None
    };
    let mut change = told(list, OptionDid::Removed, before, &after, to.map(Into::into));
    change.empty = decided && to.is_none();
    Ok((change, done))
}

/// Change what an option says. Nothing if it says that already, and refused if whoever asks saw
/// something else there.
async fn edited(
    write: &mut Write,
    workspace: Uuid,
    list: &dyn List,
    all: &[Placed],
    id: Uuid,
    says: &OptionSays,
    saw: Option<&OptionSays>,
) -> Result<Option<ChangedOption>, Failure> {
    let before = offered(all, id)?;
    if let Some(field) = saw.and_then(|saw| changed_since(before, saw, says)) {
        return Err(by_whom(write, workspace, before, &field).await?);
    }
    let after = wanted(write, list, all, Some(before), id, says).await?;
    let told = told(list, OptionDid::Edited, before, &after, None);
    if told.fields.is_empty() {
        return Ok(None);
    }
    put(write, workspace, list, before, &after).await?;
    Ok(Some(told))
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

/// Who made this field of an option say what it says, for whoever saw something else there.
async fn by_whom(
    write: &mut Write,
    workspace: Uuid,
    option: &Placed,
    field: &str,
) -> Result<Failure, Failure> {
    let said = json!([{ "id": option.option.id, "fields": [{ "field": field }] }]);
    let last = sqlx::query!(
        r#"SELECT a.name AS "name?", c.agent FROM record_changes c
        LEFT JOIN accounts a ON a.id = c.account_id
        WHERE c.workspace_id = $1 AND c.options IS NOT NULL AND c.options @> $2
        ORDER BY c.revision DESC LIMIT 1"#,
        workspace,
        said,
    )
    .fetch_optional(write.db())
    .await?;
    let (by, agent) = last.map_or((None, None), |last| (last.name, last.agent));
    Ok(Failure::OptionChanged { by, agent })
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
        empty: false,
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
    let saved = sqlx::query!(
        "INSERT INTO record_options
        SELECT o.* FROM jsonb_populate_record(NULL::record_options, $1) o ON CONFLICT DO NOTHING",
        Value::Object(row),
    )
    .execute(write.db())
    .await?;
    if saved.rows_affected() == 0 {
        return Err(Failure::InvalidRequest);
    }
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
            successor=CASE WHEN $6 THEN coalesce($7,successor) END, removed_at = CASE WHEN $6 THEN coalesce(removed_at, clock_timestamp()) END
        WHERE workspace_id = $1 AND id = $2",
        workspace,
        after.option.id,
        after.option.name,
        after.option.colour,
        after.place,
        after.option.removed,after.option.successor,
    )
    .execute(write.db())
    .await?;
    if before.option.numbers != after.option.numbers {
        list.write(write.db(), workspace, &after.option).await?;
    }
    Ok(())
}
