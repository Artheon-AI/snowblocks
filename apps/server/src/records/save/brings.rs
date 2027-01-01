//! What an address brings along: a new record is linked to whoever has its domain, and they are
//! added if nobody has it. Without a database.
use std::collections::HashMap;

use serde_json::{Map, Value, json};
use uuid::Uuid;

use super::read::{place, start};
use super::{Actor, Done, Draft, Found, Happens, Identity};
use crate::records::field::{Description, Type, domain_of};
use crate::records::kind::{Field, Fields, Kind, Loaded};

/// The field, the kind and the domain of whom a new record is linked to. None if somebody said to
/// whom, or that it is nobody. The main address counts, or else the first that says a domain.
pub(in crate::records) fn whom_it_brings(
    all: &[Description],
    given: &Map<String, Value>,
    added: &Fields,
) -> Option<(Field, &'static str, String, String)> {
    let mut links = all
        .iter()
        .filter_map(|one| Some((one, one.link()?.only()?)));
    let (link, kind) = links.next()?;
    if given.get(&*link.key).is_some_and(|given| !given.is_null()) {
        return None;
    }
    let emails = all.iter().find(|one| matches!(one.is, Type::Email))?;
    let main = all
        .iter()
        .find(|one| matches!(one.is, Type::MainOf(of) if of == emails.key));
    let main = main.and_then(|main| added.get(&place(main)));
    let others = given.get(&*emails.key).and_then(Value::as_array);
    let mut addresses = main.into_iter().chain(others.into_iter().flatten());
    let (domain, written) = addresses.find_map(|address| domain_of(&emails.is, address))?;
    Some((place(link), kind, domain, written))
}

/// The domain of another website joins those that the record has. The old one stays, because mail
/// still comes from there.
pub(in crate::records) fn join_domain(all: &[Description], before: &Fields, after: &mut Fields) {
    let page = all.iter().find(|one| matches!(one.is, Type::Website));
    let domains = all.iter().find(|one| matches!(one.is, Type::Domain));
    let Some((page, domains)) = page.zip(domains) else {
        return;
    };
    let place = place(page);
    let new = after
        .get(&place)
        .filter(|new| before.get(&place) != Some(new));
    if let Some((key, written)) = new.and_then(|new| domain_of(&page.is, new)) {
        let name = domains.key.clone();
        after
            .entry(Field { name, key })
            .or_insert_with(|| written.into());
    }
}

/// Whom a new record is linked to by the domain of its address.
pub(in crate::records) enum Whom {
    There(Uuid),
    /// Nobody has the domain yet, and this is what they would say.
    New(Fields),
}

/// `holder` has the domain now. `may` says whether somebody new can be made of this kind here.
/// Nobody if somebody of another kind has it.
pub(in crate::records) fn whom(
    kind: &'static dyn Kind,
    written: &str,
    by: &Fields,
    holder: Option<&(String, Uuid)>,
    may: bool,
) -> Option<Whom> {
    match holder {
        Some((of, id)) => (of == kind.name()).then_some(Whom::There(*id)),
        None if may => kind.brought(written, by).map(Whom::New),
        None => None,
    }
}

/// Link new records to whoever has their domain, and make those that nobody is yet.
pub(super) fn link(
    places: usize,
    found: &Found,
    actor: &Actor,
    drafts: &mut [Draft<'_>],
    holders: &mut HashMap<Identity, (String, Uuid)>,
) -> Vec<Done> {
    let mut also: Vec<Done> = Vec::new();
    for draft in drafts {
        let Some(brings) = &draft.read.brings else {
            continue;
        };
        let domain = ("domain".to_owned(), brings.domain.clone());
        let may = found.brought.contains(brings.kind.name());
        let holder = holders.get(&domain);
        let id = match whom(brings.kind, &brings.written, &draft.after, holder, may) {
            None => continue,
            Some(Whom::There(id)) => id,
            Some(Whom::New(mut fields)) => {
                join_domain(brings.kind.fields(), &Fields::new(), &mut fields);
                // Whoever adds the one adds the other. The kind says everything else.
                let made = brings.kind.fields().iter().filter(|of| of.made.is_some());
                start(made, &Map::new(), actor, &mut fields);
                holders.insert(domain, (brings.kind.name().to_owned(), brings.id));
                also.push(Done {
                    at: places + also.len(),
                    kind: brings.kind,
                    happens: Happens::Added,
                    record: Loaded {
                        id: brings.id,
                        version: 1,
                        trashed_at: None,
                        fields,
                    },
                    replaced: Vec::new(),
                    effect: None,
                    caused: None,
                    follows: Vec::new(),
                });
                brings.id
            }
        };
        let place = Field {
            name: brings.field.name.clone(),
            key: id.to_string(),
        };
        draft.after.insert(place, json!({ "id": id }));
    }
    also
}
