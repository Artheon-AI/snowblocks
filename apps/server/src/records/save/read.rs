//! What each record of a request should become, before anybody looks at what is saved.
use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value};
use uuid::Uuid;

use super::brings::whom_it_brings;
use super::request::{EditField, Problem, Reason, SaveRecord};
use super::{Actor, Asked, Brings, Edit, Given, Identity, Kept, Move, Read, Stays, What, Yields};
use crate::platform::{Failure, id as known_id};
use crate::records::field::{Choice, Description, Start, Type, domain_of, find as described};
use crate::records::kind::{Field, Fields, Invalid, Kind, Kinds, find};
use crate::records::shape::Shape;

/// The records of a request. None if the request itself makes no sense, or has more than `most`.
pub(super) fn asked(kinds: Kinds, records: &[SaveRecord], most: usize) -> Option<Vec<Asked<'_>>> {
    if records.is_empty() || records.len() > most {
        return None;
    }
    let mut ids = HashSet::new();
    let all = records.iter().enumerate().map(|(at, record)| {
        let kind = find(kinds, &record.kind)?;
        let (id, given) = if let Some(text) = &record.append {
            if record.finish.is_some()
                || record.add.is_some()
                || record.edit.is_some()
                || record.trash.is_some()
                || record.place.is_some()
                || !kind.fields().iter().any(|f| f.document)
            {
                return None;
            }
            (known_id(record.id.as_ref()?), Given::Append(text))
        } else if let Some(finish) = record.finish {
            if record.add.is_some()
                || record.edit.is_some()
                || record.trash.is_some()
                || record.place.is_some()
            {
                return None;
            }
            let (at, by) = kind.completion()?;
            (
                known_id(record.id.as_ref()?),
                Given::Finish { finish, at, by },
            )
        } else {
            match (&record.add, &record.edit, record.trash) {
                (Some(add), None, None) => {
                    let id = match &record.id {
                        Some(id) => known_id(id)?,
                        None => new_id()?,
                    };
                    (Some(id), Given::Add(add))
                }
                (None, Some(edits), None) if !edits.is_empty() => {
                    (known_id(record.id.as_ref()?), Given::Change(edits, None))
                }
                (None, None, Some(trash)) => {
                    let to = if trash { Move::ToTrash } else { Move::Back };
                    (known_id(record.id.as_ref()?), Given::Change(&[], Some(to)))
                }
                (None, None, None) if record.place.is_some() => {
                    (known_id(record.id.as_ref()?), Given::Change(&[], None))
                }
                _ => return None,
            }
        };
        let fits = kind.board().is_some() && record.add.is_none() && record.trash.is_none();
        if record.place.is_some() && !fits {
            return None;
        }
        id.is_none_or(|id| ids.insert(id)).then_some(Asked {
            at,
            kind,
            named: record.id.clone(),
            id,
            given,
            place: record.place,
            replaces: false,
            yields: if record.trash == Some(false) {
                Yields::Taken
            } else {
                Yields::Nothing
            },
        })
    });
    all.collect()
}

/// Read the values of all records. Those that do not fit are problems.
pub(super) fn read<'a>(
    asked: &'a [Asked<'a>],
    kinds: Kinds,
    shape: &'a Shape,
    actor: &Actor,
) -> Result<(Vec<Read<'a>>, Vec<Problem>), Failure> {
    let (mut all, mut problems) = (Vec::new(), Vec::new());
    // Several new ones of one domain bring the same one along.
    let mut brought: HashMap<String, Uuid> = HashMap::new();
    for one in asked {
        let (fields, mut wrong) = (shape.of(one.kind), Vec::new());
        let (mut brings, mut kept) = (None, Vec::new());
        let what = match one.given {
            Given::Add(given) => {
                let mut added = added(fields, given, &mut wrong);
                start(fields.iter(), given, actor, &mut added);
                if let Some((field, of, domain, written)) = whom_it_brings(fields, given, &added) {
                    let id = match brought.get(&domain) {
                        Some(id) => *id,
                        None => new_id().ok_or(Failure::Unavailable)?,
                    };
                    brought.insert(domain.clone(), id);
                    brings = find(kinds, of).map(|kind| Brings {
                        field,
                        kind,
                        domain,
                        written,
                        id,
                    });
                }
                What::Add(added)
            }
            Given::Append(_) | Given::Finish { .. } => What::Change(Vec::new(), None),
            Given::Change(edits, moves) => {
                // What only the save says is in the history too, and an undo puts it back.
                let made = one.yields == Yields::Everything;
                What::Change(edited(fields, edits, made, &mut wrong), moves)
            }
        };
        if one.yields.to(Reason::Invalid) {
            // Such as the option of a list that a team removed.
            kept.extend(wrong.drain(..).map(|wrong| {
                let name = wrong.field.unwrap_or_default();
                let several = described(fields, &name).is_some_and(|of| of.most.is_some());
                let value = wrong.want.as_ref().or(wrong.saw.as_ref());
                let key = value.filter(|_| several).map_or_default(Value::to_string);
                Kept {
                    field: Some(Field {
                        name: name.into(),
                        key,
                    }),
                    want: wrong.want,
                    because: Stays::Invalid,
                }
            }));
        }
        problems.extend(wrong.into_iter().map(|wrong: Problem| Problem {
            field: wrong.field,
            saw: wrong.saw,
            want: wrong.want,
            ..one.problem(Reason::Invalid)
        }));
        all.push(Read {
            asked: one,
            setting: &[],
            fields,
            what,
            brings,
            kept,
        });
    }
    Ok((all, problems))
}

pub(in crate::records) fn added(
    all: &[Description],
    given: &Map<String, Value>,
    wrong: &mut Vec<Problem>,
) -> Fields {
    let mut fields = Fields::new();
    for (name, value) in given {
        let (several, values) = match value {
            Value::Array(all) => (true, &all[..]),
            one => (false, std::slice::from_ref(one)),
        };
        let known = described(all, name).filter(|of| of.made.is_none());
        let of = known.filter(|of| of.most.is_some() == several);
        if values.is_empty() && of.is_none() {
            wrong.push(Problem {
                field: Some(name.clone()),
                want: Some(value.clone()),
                ..Problem::default()
            });
        }
        for value in values {
            match of.map(|of| of.read(all, value)) {
                Some(Ok((field, mut value))) => {
                    if let Some((link, value)) = of.and_then(Description::link).zip(value.as_mut())
                    {
                        // One ID cannot be two kinds, even if the first value would fit.
                        if link.only().is_none()
                            && let Some(previous) = fields.get(&field)
                            && link.target(previous) != link.target(value)
                        {
                            wrong.push(Problem {
                                field: Some(name.clone()),
                                want: Some(value.clone()),
                                ..Problem::default()
                            });
                            continue;
                        }
                        link.put(&field, value, &fields);
                    }
                    // The same address twice is one, as it was typed first.
                    fields.entry(field).or_insert(value.unwrap_or_default());
                }
                // Nothing at all is no list either.
                _ if value.is_null() && !several && known.is_some() => {}
                _ => wrong.push(Problem {
                    field: Some(name.clone()),
                    want: Some(value.clone()),
                    ..Problem::default()
                }),
            }
        }
    }
    fields.retain(|_, value| !value.is_null());
    // Of several the first one is the main one, unless somebody said it.
    for main in all {
        let Type::MainOf(of) = main.is else { continue };
        let first = given.get(of).and_then(|several| several.get(0));
        let read = first.and_then(|first| main.read(all, first).ok());
        if let Some((field, Some(value))) = read {
            fields.entry(field).or_insert(value);
        }
    }
    fields
}

/// Say what nobody decided about a new record.
pub(super) fn start<'a>(
    all: impl Iterator<Item = &'a Description>,
    given: &Map<String, Value>,
    actor: &Actor,
    fields: &mut Fields,
) {
    for of in all.filter(|of| !given.contains_key(&*of.key)) {
        let value: Option<Value> = match (of.starts, &of.is) {
            (Start::First, Type::Choice { options, .. }) => {
                let first = options.iter().find(|one| one.offered());
                first.map(|one| one.id.to_string().into())
            }
            (Start::Means(wanted), Type::Choice { options, .. }) => {
                let means = |one: &&Choice| one.means.as_deref() == Some(wanted) && one.offered();
                let option = options
                    .iter()
                    .find(means)
                    .or_else(|| options.iter().find(|one| one.offered()));
                option.map(|one| one.id.to_string().into())
            }
            (Start::Adder, _) => actor.account.map(|account| account.to_string().into()),
            (Start::Agent, _) => actor.agent.clone().map(Into::into),
            _ => None,
        };
        if let Some(value) = value {
            fields.entry(place(of)).or_insert(value);
        }
    }
}

/// Where a value stands that a record has once.
pub(super) fn place(of: &Description) -> Field {
    Field {
        name: of.key.clone(),
        key: String::new(),
    }
}

fn edited(
    all: &[Description],
    given: &[EditField],
    made: bool,
    wrong: &mut Vec<Problem>,
) -> Vec<Edit> {
    let mut edits: Vec<Edit> = Vec::new();
    for edit in given {
        let of = described(all, &edit.field).filter(|of| made || of.made.is_none());
        let read = |value: &Option<Value>| {
            let value = value.as_ref();
            let of = of.ok_or(Invalid)?;
            // Only undo supplies made fields. Restore its saved moment verbatim.
            if made && matches!(of.is, Type::Moment) {
                return Ok(value.map(|at| (place(of), Some(at.clone()))));
            }
            value.map(|value| of.read(all, value)).transpose()
        };
        // An omitted currency means the one on the amount the writer saw.
        // The ordinary comparison below still checks that amount under lock.
        let mut want = std::borrow::Cow::Borrowed(&edit.want);
        if of.is_some_and(|of| {
            matches!(of.is, Type::Money { .. })
                && matches!(of.stored, crate::records::field::Stored::Own(_))
        }) && let Some(currency) = edit.saw.as_ref().and_then(|v| v.get("currency"))
            && let Some(Value::Object(parts)) = want.to_mut()
            && parts.get("currency").is_none_or(Value::is_null)
        {
            parts.insert("currency".to_owned(), currency.clone());
        }
        let read = read(&edit.saw).and_then(|saw| Ok((saw, read(&want)?)));
        let edit_of = match read {
            Ok((Some((field, saw)), Some((same, want)))) if field == same => {
                Some(Edit { field, saw, want })
            }
            Ok((Some((field, saw)), None)) => Some(Edit {
                field,
                saw,
                want: None,
            }),
            Ok((None, Some((field, want)))) => Some(Edit {
                field,
                saw: None,
                want,
            }),
            // Whoever empties what is empty says nothing about which of several values it is.
            Ok((None, None)) => of.filter(|of| of.most.is_none()).map(|of| Edit {
                field: place(of),
                saw: None,
                want: None,
            }),
            _ => None,
        };
        // Each field once, or it would not be clear which value it should get.
        let once = edit_of.filter(|one| edits.iter().all(|other| other.field != one.field));
        if let Some(one) = once {
            edits.push(one);
        } else {
            wrong.push(Problem {
                field: Some(edit.field.clone()),
                saw: edit.saw.clone(),
                want: edit.want.clone(),
                ..Problem::default()
            });
        }
    }
    edits
}

/// What this value says about who somebody is. That is also the domain of a website.
pub(in crate::records) fn identified(
    all: &[Description],
    field: &Field,
    value: &Value,
) -> impl Iterator<Item = Identity> {
    let of = described(all, &field.name);
    let own = of.and_then(|of| of.identity(field, value));
    let page = of.filter(|of| matches!(of.is, Type::Website));
    let page = page.and_then(|of| domain_of(&of.is, value));
    let page = page.map(|(domain, _)| ("domain".to_owned(), domain));
    own.into_iter().chain(page)
}

/// What a value of this field identifies somebody by. None for most fields.
pub(super) fn identity_of(kind: &'static dyn Kind, field: &str, value: &Value) -> Option<Identity> {
    let of = described(kind.fields(), field)?;
    let (field, value) = of.read(kind.fields(), value).ok()?;
    of.identity(&field, &value?)
}

pub(super) fn new_id() -> Option<Uuid> {
    let mut bytes = [0; 16];
    getrandom::fill(&mut bytes).ok()?;
    Some(uuid::Builder::from_random_bytes(bytes).into_uuid())
}
