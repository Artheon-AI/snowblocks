//! Narrow down whose addresses or numbers a passage could contain.
//! The erase itself checks the candidates, including file endings and country codes.
use std::collections::{BTreeSet, HashMap, HashSet};
use std::ops::Range;

use uuid::Uuid;

use super::{COUNTRY, Letter, SITE, Traces};

// A country and an optional zero can change the beginning, never this much of the end.
const END: usize = 4;

#[derive(Default)]
pub(super) struct Details {
    phones: HashMap<[char; END], Vec<Uuid>>,
    short: Vec<Uuid>,
    emails: Vec<Uuid>,
    profiles: Vec<Uuid>,
}

impl Details {
    pub(super) fn add(&mut self, id: Uuid, person: &Traces, patterns: &mut BTreeSet<String>) {
        if !person.emails.is_empty() {
            self.emails.push(id);
            for email in &person.emails {
                // A whole word on either side of @ is also there with %40.
                if let Some(word) = email
                    .split(|c| !c.is_alphanumeric())
                    .max_by_key(|s| s.len())
                {
                    patterns.insert(format!("%{}%", word.iter().collect::<String>()));
                }
            }
        }
        if !person.profiles.is_empty() {
            self.profiles.push(id);
            patterns.insert("%linkedin.com/%".into());
        }
        for number in &person.numbers {
            let digits = &number.digits;
            let suffix =
                if let Some(tail) = digits.get(COUNTRY..).and_then(<[char]>::last_chunk::<END>) {
                    self.phones.entry(*tail).or_default().push(id);
                    &tail[..]
                } else {
                    self.short.push(id);
                    &digits[1..]
                };
            // Spaces and punctuation between digits need not match.
            let mut pattern = String::from("%");
            for digit in suffix {
                pattern.push(*digit);
                pattern.push('%');
            }
            patterns.insert(pattern);
        }
    }

    pub(super) fn is_empty(&self) -> bool {
        self.phones.is_empty()
            && self.short.is_empty()
            && self.emails.is_empty()
            && self.profiles.is_empty()
    }

    pub(super) fn find(
        &self,
        original: &str,
        text: &[Letter],
        people: &HashMap<Uuid, Traces>,
        about: &[Uuid],
        upload: bool,
    ) -> Vec<Range<usize>> {
        let mut ids = HashSet::<&Uuid>::new();
        if !self.emails.is_empty() && (original.contains('@') || original.contains("%40")) {
            ids.extend(&self.emails);
        }
        if !self.profiles.is_empty()
            && text
                .windows(SITE.len())
                .any(|s| s.iter().map(|one| &one.is).eq(SITE))
        {
            ids.extend(&self.profiles);
        }
        if !self.phones.is_empty() || !self.short.is_empty() {
            let mut tail = [' '; END];
            let mut count = 0;
            for digit in original.bytes().filter(u8::is_ascii_digit) {
                tail.rotate_left(1);
                tail[END - 1] = char::from(digit);
                count += 1;
                if count >= END
                    && let Some(matches) = self.phones.get(&tail)
                {
                    ids.extend(matches);
                }
            }
            if count > 0 {
                ids.extend(&self.short);
            }
        }
        let candidates = ids
            .into_iter()
            .filter(|id| !about.contains(id))
            .map(|id| &people[id]);
        if upload {
            Traces::in_name(original, &candidates.collect::<Vec<_>>()).sure
        } else {
            candidates
                .flat_map(|one| one.find(original, false))
                .collect()
        }
    }
}
