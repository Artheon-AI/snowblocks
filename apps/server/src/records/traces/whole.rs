//! All the names in one pass over a text. Match with the same rule as `Traces::find`,
//! but never look for a number, address or part of a name.
use std::collections::{BTreeSet, HashMap};
use std::ops::Range;

use uuid::Uuid;

use super::{Traces, folded, is_start, names_at};

type People<'a> = Vec<(Uuid, &'a Traces)>;

pub(in crate::records) struct WholeNames<'a> {
    people: &'a HashMap<Uuid, Traces>,
    first: HashMap<&'a [char], People<'a>>,
    // The first word of O'Brien may run into the second. Its initial still has to match.
    joined: HashMap<char, People<'a>>,
    pub(in crate::records) patterns: Vec<String>,
}

impl<'a> WholeNames<'a> {
    pub(in crate::records) fn of(people: &'a HashMap<Uuid, Traces>) -> Self {
        let mut all = Self {
            people,
            first: HashMap::new(),
            joined: HashMap::new(),
            patterns: Vec::new(),
        };
        let mut words = BTreeSet::new();
        for (&id, traces) in people {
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
                    words.insert(word);
                }
            }
        }
        // Beyond a handful it is cheaper to stream the texts once.
        if words.len() <= 8 {
            all.patterns = words
                .into_iter()
                .map(|word| format!("%{}%", word.iter().collect::<String>()))
                .collect();
        }
        all
    }

    pub(in crate::records) fn is_empty(&self) -> bool {
        self.first.is_empty() && self.joined.is_empty()
    }

    pub(in crate::records) fn find(&self, text: &str, about: &[Uuid]) -> Vec<Range<usize>> {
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
        // This may be a namesake of someone the record was about.
        for person in about.iter().filter_map(|id| self.people.get(id)) {
            person.omit_sure(original, &mut places);
        }
        places
    }
}
