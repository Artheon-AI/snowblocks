//! Whole names, addresses and numbers in texts that were never about these people.
use std::collections::{BTreeSet, HashMap};
use std::ops::Range;

use uuid::Uuid;

use super::details::Details;
use super::{Traces, combine, folded, is_start, names_at};

type People<'a> = Vec<(Uuid, &'a Traces)>;

pub(in crate::records) struct Identifiers<'a> {
    people: &'a HashMap<Uuid, Traces>,
    details: Details,
    first: HashMap<&'a [char], People<'a>>,
    // The first word of O'Brien may run into the second. Its initial still has to match.
    joined: HashMap<char, People<'a>>,
    pub(in crate::records) patterns: Vec<String>,
}

impl<'a> Identifiers<'a> {
    pub(in crate::records) fn of(people: &'a HashMap<Uuid, Traces>) -> Self {
        let mut all = Self {
            people,
            details: Details::default(),
            first: HashMap::new(),
            joined: HashMap::new(),
            patterns: Vec::new(),
        };
        let mut words = BTreeSet::new();
        for (&id, traces) in people {
            all.details.add(id, traces, &mut words);
            for name in &traces.names {
                let first = &name[0].0;
                let here = if name.get(1).is_some_and(|(_, joined)| *joined) {
                    all.joined.entry(first[0]).or_default()
                } else {
                    all.first.entry(first).or_default()
                };
                if here.last().is_none_or(|(last, _)| *last != id) {
                    here.push((id, traces));
                }
                // Words contain only letters and digits, so none can change a LIKE pattern.
                if let Some((word, _)) = name.iter().max_by_key(|(word, _)| (word.len(), word)) {
                    words.insert(format!("%{}%", word.iter().collect::<String>()));
                }
            }
        }
        // Beyond a handful it is cheaper to stream the texts once.
        if words.len() <= 8 {
            all.patterns = words.into_iter().collect();
        }
        all
    }

    pub(in crate::records) fn is_empty(&self) -> bool {
        self.first.is_empty() && self.joined.is_empty() && self.details.is_empty()
    }

    pub(in crate::records) fn find(
        &self,
        text: &str,
        about: &[Uuid],
        upload: bool,
    ) -> Vec<Range<usize>> {
        let original = text;
        let text = folded(text);
        let mut word = Vec::new();
        let mut places = Vec::new();
        let mut through = HashMap::new();
        let mut ends = Vec::new();
        for (at, letter) in text.iter().enumerate() {
            if !letter.is.is_alphanumeric() || !is_start(&text, at) {
                continue;
            }
            word.clear();
            word.extend(
                text[at..]
                    .iter()
                    .map(|one| one.is)
                    .take_while(|c| c.is_alphanumeric()),
            );
            let here = [self.first.get(word.as_slice()), self.joined.get(&letter.is)];
            for &(id, person) in here.into_iter().flatten().flatten() {
                if about.contains(&id) || through.get(&id).is_some_and(|end| *end > at) {
                    continue;
                }
                if let Some(end) = names_at(&person.names, &text, at) {
                    through.insert(id, end);
                    ends.push(text[end - 1].at.end);
                }
            }
            // Hundreds of namesakes can all name the same place in a long text.
            ends.sort_unstable();
            ends.dedup();
            places.extend(ends.drain(..).map(|end| letter.at.start..end));
        }
        places.extend(
            self.details
                .find(original, &text, self.people, about, upload),
        );
        combine(&mut places);
        // This may be a namesake of someone the record was about.
        for person in about.iter().filter_map(|id| self.people.get(id)) {
            if upload && !places.is_empty() {
                let taken = Traces::in_name(original, &[person]).sure;
                places.retain(|place| {
                    !taken
                        .iter()
                        .any(|r| r.start < place.end && r.end > place.start)
                });
            } else {
                person.omit_sure(original, &mut places);
            }
        }
        places
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_number_or_profile_is_enough_to_find_a_person_without_a_name() {
        for (number, written) in [
            ("+44 20 7946 0958", "020 7946 0958"),
            ("+44 20 7946 0958", "+44 (0)20 7946 0958"),
            ("777 123 456", "00420 777 123.456"),
            ("123456", "123-456"),
            ("", "https://linkedin.com/in/jo-lee?from=home"),
        ] {
            let mut person = Traces::default();
            if number.is_empty() {
                person.profile("in/jo-lee");
            } else {
                person.number(number);
            }
            let id = Uuid::new_v4();
            let people = HashMap::from([(id, person)]);
            let index = Identifiers::of(&people);
            assert!(!index.is_empty());
            let text = format!("Ask {written} today");
            let found = index.find(&text, &[], false);
            assert_eq!(found, people[&id].find(&text, false));
            assert_eq!(&text[found[0].clone()], written);
            assert_eq!(index.find(&text, &[id], false), [] as [Range<usize>; 0]);
        }
    }
}
