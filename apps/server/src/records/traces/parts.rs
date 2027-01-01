//! A name by itself in an older text. Keep the capitals that distinguish
//! "May" from "may", even though the usual comparison folds both to "may".
use super::{Letter, Name, folded, is_start, name_at, words};

#[derive(Debug, PartialEq)]
pub(super) struct Part {
    pub(super) name: Name,
    capitals: Vec<usize>,
}

impl Part {
    pub(super) fn add(parts: &mut Vec<Self>, written: &str) {
        let name = words(written);
        if name.is_empty() {
            return;
        }
        let mut capitals: Vec<_> = folded(written)
            .iter()
            .filter(|letter| letter.is.is_alphanumeric())
            .enumerate()
            .filter_map(|(i, letter)| {
                written[letter.at.start..]
                    .starts_with(char::is_uppercase)
                    .then_some(i)
            })
            .collect();
        if capitals.is_empty() {
            capitals.push(0);
        }
        let part = Self { name, capitals };
        if !parts.contains(&part) {
            parts.push(part);
        }
    }

    pub(super) fn at(&self, text: &[Letter], at: usize, original: Option<&str>) -> Option<usize> {
        if !is_start(text, at) {
            return None;
        }
        let end = name_at(&self.name, text, at)?;
        if let Some(original) = original {
            let mut letters = text[at..end]
                .iter()
                .filter(|one| one.is.is_alphanumeric())
                .enumerate();
            for &capital in &self.capitals {
                let (_, letter) = letters.find(|(i, _)| *i == capital)?;
                if !original[letter.at.start..].starts_with(char::is_uppercase) {
                    return None;
                }
            }
        }
        Some(end)
    }
}
