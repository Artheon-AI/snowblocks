//! One ordinary save. A refusal rolls back every claim made by the
//! attempted save before retrying with the remaining records.
use super::super::{
    Asked, Beside, Done, Edit, EditField, Found, Given, Move, Read, Reason, Shape, What, Yields,
    arrange, documents, fit, follows, read, store, write_change,
};
use super::{Part, ResultOfPart, Skipped};
use crate::platform::{Failure, Write, secret};
use crate::records::field::{Description, Stored, Type, find as described, id_in, unoffered};
use crate::records::kind::{Fields, find};
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};
use uuid::Uuid;

type Values = Map<String, Value>;

pub(super) fn check(
    all: &[Description],
    set: &Values,
    needs: &mut Vec<Uuid>,
) -> Result<(), Failure> {
    let mut plain = Map::new();
    for (key, value) in set {
        if let Some((link, main, part)) = through(all, key) {
            if set.contains_key(link.key.as_ref()) || set.contains_key(main.key.as_ref()) {
                return Err(Failure::InvalidRequest);
            }
            if !value.is_null() {
                part.is
                    .read(all, value)
                    .map_err(|_| Failure::InvalidRequest)?;
            }
            continue;
        }
        plain.insert(key.clone(), value.clone());
        let field = described(all, key)
            .filter(|of| of.made.is_none())
            .ok_or(Failure::FieldUnknown)?;
        if let Type::MainOf(of) = field.is
            && set.contains_key(of)
        {
            return Err(Failure::InvalidRequest);
        }
        if let Stored::Own(own) = field.stored {
            needs.push(own.id);
        }
    }
    let mut wrong = Vec::new();
    let values = read::added(all, &plain, &mut wrong);
    if !wrong.is_empty() {
        return Err(Failure::InvalidRequest);
    }
    if !unoffered(all, &Fields::new(), &values).is_empty() {
        return Err(Failure::OptionUnknown);
    }
    for (field, value) in &values {
        let Some(of) = described(all, &field.name) else {
            continue;
        };
        if matches!(of.is, Type::Choice { .. }) {
            needs.extend(id_in(value));
        }
        if let Some(link) = of.link() {
            for part in link
                .parts
                .iter()
                .filter(|p| matches!(p.is.is, Type::Choice { .. }))
            {
                needs.extend(id_in(&value[part.key()]));
            }
        }
    }
    Ok(())
}

pub(super) async fn save(
    write: &mut Write,
    part: &Part<'_>,
    set: &Values,
    trash: bool,
    options: Option<Value>,
) -> Result<ResultOfPart, Failure> {
    if trash != set.is_empty() {
        return Err(Failure::Unavailable);
    }
    let shape = Shape::read(write.db(), part.kinds, part.actor.workspace).await?;
    let mut ids = part.ids.to_vec();
    let mut result = ResultOfPart::default();
    while !ids.is_empty() {
        sqlx::query!("SAVEPOINT changing")
            .execute(write.db())
            .await?;
        let before = result.skipped.len();
        attempt(
            write,
            part,
            &shape,
            &ids,
            set,
            &mut result,
            options.as_ref(),
        )
        .await?;
        if result.mark.is_some() {
            break;
        }
        sqlx::query!("ROLLBACK TO SAVEPOINT changing")
            .execute(write.db())
            .await?;
        if result.skipped.len() == before {
            break;
        }
        let skipped: HashSet<_> = result.skipped[before..].iter().map(|one| one.id).collect();
        ids.retain(|id| !skipped.contains(id));
    }
    Ok(result)
}

fn fields(set: &Values, all: &[Description]) -> Vec<EditField> {
    let mut edits = Vec::new();
    for (key, value) in set {
        if through(all, key).is_some() {
            continue;
        }
        // Claim the proposed identity and check its link in the ordinary lock order.
        if let Some(Type::MainOf(of)) = described(all, key).map(|d| &d.is)
            && !value.is_null()
        {
            edits.push(EditField {
                field: (*of).to_owned(),
                saw: None,
                want: Some(value.clone()),
            });
        }
        let values = value
            .as_array()
            .map_or_else(|| std::slice::from_ref(value), Vec::as_slice);
        for one in values {
            edits.push(EditField {
                field: key.clone(),
                saw: None,
                want: (!one.is_null()).then(|| one.clone()),
            });
        }
    }
    edits
}

fn ask<'a>(
    ids: &[Uuid],
    kind: &'static dyn crate::records::Kind,
    fields: &'a [EditField],
    trash: Option<Move>,
) -> Vec<Asked<'a>> {
    ids.iter()
        .enumerate()
        .map(|(at, &id)| Asked {
            at,
            kind,
            id: Some(id),
            named: Some(id.to_string()),
            given: Given::Change(fields, trash),
            place: None,
            replaces: false,
            yields: Yields::Nothing,
        })
        .collect()
}

async fn attempt(
    write: &mut Write,
    part: &Part<'_>,
    shape: &Shape,
    ids: &[Uuid],
    set: &Values,
    result: &mut ResultOfPart,
    options: Option<&Value>,
) -> Result<(), Failure> {
    let (actor, kinds) = (part.actor, part.kinds);
    let workspace = actor.workspace;
    let kind = find(kinds, part.name).ok_or(Failure::InvalidRequest)?;
    let fields = fields(set, shape.of(kind));
    let trash = set.is_empty().then_some(Move::ToTrash);
    let asked = ask(ids, kind, &fields, trash);
    let several = set
        .keys()
        .filter_map(|key| described(shape.of(kind), key))
        .filter_map(|field| match field.is {
            Type::MainOf(of) => Some(of),
            _ => field.most.map(|_| field.key.as_ref()),
        })
        .collect::<Vec<_>>();
    let (mut changes, mut problems) = read(&asked, kinds, shape, actor)?;
    for change in &mut changes {
        change.setting = &several;
    }
    let (mut found, also) = follows::hold(write, workspace, kinds, shape, &changes).await?;
    let before = result.skipped.len();
    links(
        write,
        part,
        &mut changes,
        &mut found,
        shape.of(kind),
        set,
        &mut result.skipped,
    )
    .await?;
    if result.skipped.len() != before {
        return Ok(());
    }
    compare(write, part, &mut changes, &found, set, &mut result.skipped).await?;
    if result.skipped.len() != before {
        return Ok(());
    }
    documents::check(write, workspace, &mut changes, &mut problems).await?;
    let beside = follows::beside(kinds, &found, &asked, &also);
    changes.extend(read(&beside, kinds, shape, actor)?.0);
    found.follows = also;
    let mut done = match fit(&mut changes, &found, actor, problems) {
        Ok(done) => done,
        Err(problems) => {
            let mut seen = HashSet::new();
            for problem in problems {
                let id = *ids.get(problem.at).ok_or(Failure::Unavailable)?;
                if seen.insert(id) {
                    result.skipped.push(Skipped {
                        id,
                        reason: if problem.reason == Reason::Invalid
                            && problem
                                .field
                                .as_deref()
                                .is_some_and(|field| kind.subjects_needed().contains(&field))
                        {
                            Reason::Alone
                        } else {
                            problem.reason
                        },
                    });
                }
            }
            return Ok(());
        }
    };
    let cause = follows::Cause::Named(&changes[..asked.len()]);
    follows::apply(write, actor, kinds, shape, (&mut found, &mut done), cause).await?;
    if !done.iter().any(Done::changes) {
        return Ok(());
    }
    store(write, workspace, kinds, &found, &done).await?;
    arrange(write, workspace, &asked, &done).await?;
    result.changed = done
        .iter()
        .filter(|one| one.at < asked.len() && one.changes())
        .map(|one| one.record.id)
        .collect();
    let operation = secret().map_err(|_| Failure::Unavailable)?;
    let (_, mark) = write_change(
        write,
        actor,
        &(&operation, Vec::new()),
        &done,
        Beside {
            job: part.run,
            options: options.cloned(),
            ..Default::default()
        },
    )
    .await?;
    result.mark = Some(mark);
    Ok(())
}

/// Compare under the ordinary record locks. Even a field changed and
/// changed back since selection must be left alone.
async fn compare(
    write: &mut Write,
    part: &Part<'_>,
    changes: &mut [Read<'_>],
    found: &Found,
    set: &Values,
    skipped: &mut Vec<Skipped>,
) -> Result<(), Failure> {
    let versions: HashMap<_, _> = part
        .ids
        .iter()
        .copied()
        .zip(part.versions.iter().copied())
        .collect();
    let mut newer = Vec::new();
    for one in changes {
        let id = one.asked.id.ok_or(Failure::Unavailable)?;
        let Some(record) = found.records.get(&id) else {
            skipped.push(Skipped {
                id,
                reason: Reason::Erased,
            });
            continue;
        };
        if record.trashed_at.is_some() {
            skipped.push(Skipped {
                id,
                reason: Reason::Trashed,
            });
            continue;
        }
        let What::Change(edits, _) = &mut one.what else {
            return Err(Failure::Unavailable);
        };
        let kind = one.asked.kind;
        if !kind
            .board()
            .is_some_and(|board| set.contains_key(board.field))
            && set.keys().any(|field| {
                kind.barred(
                    &crate::records::Around::alone(one.fields),
                    &record.fields,
                    field,
                )
            })
        {
            skipped.push(Skipped {
                id,
                reason: Reason::Barred,
            });
            continue;
        }
        if edits.iter().any(|edit| {
            let Some((kind, main)) = one.asked.kind.inherited(&edit.field.name) else {
                return false;
            };
            record
                .fields
                .get(&main)
                .and_then(id_in)
                .and_then(|id| found.linked.get(&(kind, id)))
                .is_some_and(|link| !link.trashed)
        }) {
            skipped.push(Skipped {
                id,
                reason: Reason::Borrowed,
            });
            continue;
        }
        // Compare with the values under lock, including the other values of this cell.
        for edit in &mut *edits {
            edit.saw = record.fields.get(&edit.field).cloned();
            // The same number alone can mean a different currency on each record.
            if let Some(currency) = edit.saw.as_ref().and_then(|value| value.get("currency"))
                && set
                    .get(edit.field.name.as_ref())
                    .is_some_and(|value| value["currency"].is_null())
                && let Some(want) = &mut edit.want
                && want.get("currency").is_some()
            {
                want["currency"] = currency.clone();
            }
        }
        if !one.setting.is_empty() {
            cells(one.fields, set, &record.fields, found, edits)?;
        }
        if versions.get(&id) != Some(&record.version) && edits.iter().any(|e| e.want != e.saw) {
            newer.push(id);
        }
    }
    if !newer.is_empty() {
        conflicts(write, part, set, &newer, skipped).await?;
    }
    Ok(())
}

async fn conflicts(
    write: &mut Write,
    part: &Part<'_>,
    set: &Values,
    newer: &[Uuid],
    skipped: &mut Vec<Skipped>,
) -> Result<(), Failure> {
    let workspace = part.actor.workspace;
    let all = find(part.kinds, part.name)
        .ok_or(Failure::Unavailable)?
        .fields();
    let mut fields = set.keys().cloned().collect::<Vec<_>>();
    for key in set.keys() {
        if let Some(Type::MainOf(of)) = described(all, key).map(|d| &d.is) {
            fields.push((*of).to_owned());
        }
        if let Some((link, main, _)) = through(all, key) {
            fields.extend([link.key.to_string(), main.key.to_string()]);
        }
    }
    let conflicts = sqlx::query_scalar!(
        "SELECT DISTINCT r.record_id FROM changed_records r
            JOIN unnest($2::uuid[],$3::bigint[]) AS was(id,v) ON was.id=r.record_id
            WHERE r.workspace_id=$1 AND r.record_id=ANY($4) AND r.version>was.v
            AND EXISTS (SELECT FROM jsonb_array_elements(r.fields) f WHERE f->>'field'=ANY($5))",
        workspace,
        part.ids,
        part.versions,
        newer,
        &fields
    )
    .fetch_all(write.db())
    .await?;
    skipped.extend(conflicts.into_iter().map(|id| Skipped {
        id,
        reason: Reason::Changed,
    }));
    Ok(())
}

/// A column such as the title at the main employer edits one part of
/// that link. Other links and the rest of the chosen link stay intact.
fn through<'a>(
    all: &'a [Description],
    key: &str,
) -> Option<(&'a Description, &'a Description, &'a crate::records::Part)> {
    let (parent, _) = key.split_once('.')?;
    let link = described(all, parent)?;
    let part = link
        .parts()
        .iter()
        .find(|p| p.is.key == key && matches!(p.is.is, Type::Text { .. }))?;
    let main = all
        .iter()
        .find(|d| matches!(d.is,Type::MainOf(of) if of==parent))?;
    Some((link, main, part))
}

async fn links(
    write: &mut Write,
    part: &Part<'_>,
    changes: &mut [Read<'_>],
    found: &mut Found,
    all: &[Description],
    set: &Values,
    skipped: &mut Vec<Skipped>,
) -> Result<(), Failure> {
    for (key, value) in set {
        let Some((link, main, of)) = through(all, key) else {
            continue;
        };
        let kind = link
            .link()
            .and_then(crate::records::field::Link::only)
            .and_then(|name| find(part.kinds, name))
            .ok_or(Failure::InvalidRequest)?;
        let main = main.field(String::new());
        let target = |id: &Uuid| found.records.get(id)?.fields.get(&main).and_then(id_in);
        let ids = found.records.keys().filter_map(target).collect::<Vec<_>>();
        if !ids.is_empty() {
            for row in kind.load(write.db(), part.actor.workspace, &ids).await? {
                found.linked.insert(
                    (kind.name(), row.id),
                    super::super::There::new(kind, &row.fields, row.trashed_at.is_some()),
                );
            }
        }
        for one in &mut *changes {
            let id = one.asked.id.ok_or(Failure::Unavailable)?;
            let Some(record) = found.records.get(&id) else {
                continue;
            };
            if record.trashed_at.is_some() {
                continue;
            }
            let Some(to) = target(&id).filter(|to| {
                found
                    .linked
                    .get(&(kind.name(), *to))
                    .is_some_and(|row| !row.trashed)
            }) else {
                if !value.is_null() {
                    skipped.push(Skipped {
                        id,
                        reason: Reason::Nowhere,
                    });
                }
                continue;
            };
            let field = link.field(to.to_string());
            let mut want = record
                .fields
                .get(&field)
                .ok_or(Failure::Unavailable)?
                .clone();
            want[of.key()] = value.clone();
            let (_, want) = link.read(all, &want).map_err(|_| Failure::InvalidRequest)?;
            let What::Change(edits, _) = &mut one.what else {
                return Err(Failure::Unavailable);
            };
            edits.push(Edit {
                field,
                saw: None,
                want,
            });
        }
    }
    Ok(())
}

/// Match the page's cell edits. Replacing the main value removes just
/// that value. A link nobody sees is never removed by emptying a cell.
fn cells(
    all: &[Description],
    set: &Values,
    before: &Fields,
    found: &Found,
    edits: &mut Vec<Edit>,
) -> Result<(), Failure> {
    let hidden = |of: &Description, value: &Value| {
        let target = of.link().and_then(|l| l.target(value)).zip(id_in(value));
        target
            .and_then(|key| found.linked.get(&key))
            .is_some_and(|row| row.trashed)
    };
    for key in set.keys() {
        let Some(main) = described(all, key) else {
            continue;
        };
        let of = match main.is {
            Type::MainOf(name) => described(all, name).ok_or(Failure::Unavailable)?,
            _ if main.most.is_some() => main,
            _ => continue,
        };
        // A link already there keeps its place and everything the team wrote on it.
        if of.link().is_some() {
            for edit in edits
                .iter_mut()
                .filter(|e| e.field.name == of.key && e.saw.is_some() && e.want.is_some())
            {
                edit.want = edit.saw.clone();
            }
        }
        if let Type::MainOf(_) = main.is {
            let Some(chosen) = edits.iter_mut().find(|e| e.field.name == main.key) else {
                continue;
            };
            let Some(old) = chosen.saw.as_ref() else {
                continue;
            };
            let (field, _) = of.read(all, old).map_err(|_| Failure::Unavailable)?;
            if hidden(of, old) {
                if chosen.want.is_none() {
                    chosen.want = chosen.saw.clone();
                }
            } else if !edits.iter().any(|e| e.field == field) {
                edits.push(Edit {
                    saw: before.get(&field).cloned(),
                    field,
                    want: None,
                });
            }
        } else {
            for (field, value) in before.iter().filter(|(f, _)| f.name == main.key) {
                if !hidden(main, value) && !edits.iter().any(|e| e.field == *field) {
                    edits.push(Edit {
                        field: field.clone(),
                        saw: Some(value.clone()),
                        want: None,
                    });
                }
            }
        }
    }
    Ok(())
}
