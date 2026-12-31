//! What the line about a long text says in a list: its first words without the greeting, or the
//! words around what somebody looks for once these stand further in.
use std::collections::{BTreeMap, BTreeSet, HashMap};

use serde_json::{Value, json};
use snowblocks_actions::document;
use uuid::Uuid;

use super::answer::Reading;
use super::kind::Kind;
use crate::platform::Failure;

/// Each by the ID of its record, only where it is something else than the first words.
pub(super) type Lines = BTreeMap<String, String>;

/// So many letters into a text people still see what they look for.
const SEEN: usize = 40;
/// So many letters before it say what it is about.
const BEFORE: usize = 20;
/// As long as the first words are.
const LONG: usize = 160;

/// Each line of a text in pieces: words, or a mention whose name only the database knows.
fn pieces(text: &str) -> Vec<Vec<Value>> {
    let blocks = json!(document::read(text));
    let blocks = blocks.as_array().into_iter().flatten();
    let lines = blocks.flat_map(|block| block["lines"].as_array().into_iter().flatten());
    let lines = lines.map(|line| {
        let pieces = line.as_array().into_iter().flatten();
        let pieces = pieces.map(|piece| match piece["mention"].as_str() {
            Some(kind) => json!({ "mention": kind, "id": piece["id"] }),
            None => piece["text"].as_str().unwrap_or_default().into(),
        });
        pieces.collect()
    });
    lines.collect()
}

/// The lines as one. A heading or an item has no full stop of its own, and here it needs one.
fn joined(lines: &[String]) -> String {
    let mut all = String::new();
    for line in lines {
        if !all.is_empty() {
            let is_open = all.ends_with(char::is_alphanumeric);
            all.push_str(if is_open { ". " } else { " " });
        }
        all.push_str(line);
    }
    all
}

/// Without a greeting at the top and the name at the end, which say nothing about the text.
fn gist(lines: &[String]) -> String {
    let greets = |line: &String| {
        let words = ["Hi", "Hello", "Dear", "Good morning"].into_iter();
        let mut rest = words.filter_map(|word| line.strip_prefix(word));
        line.ends_with(',') && rest.any(|rest| !rest.starts_with(char::is_alphanumeric))
    };
    let mut lines = match lines {
        [first, rest @ ..] if greets(first) => rest,
        all => all,
    };
    if let [rest @ .., last] = lines
        && !rest.is_empty()
        && !last.contains(char::is_whitespace)
    {
        lines = rest;
    }
    let all = joined(lines);
    let mut letters = all.chars();
    let first = letters.next().into_iter().flat_map(char::to_uppercase);
    first.chain(letters).collect()
}

/// The text from a little before what somebody looks for. None if the first words say it, or if
/// nothing here does. `fold` gives what the database makes of a letter with an accent.
fn passage(text: &str, looks_for: &str, fold: impl Fn(char) -> Option<String>) -> Option<String> {
    let letters: Vec<char> = text.chars().collect();
    let mut folded = String::new();
    // For each byte of it the letter that it is from.
    let mut from = Vec::new();
    for (at, letter) in letters.iter().enumerate() {
        match fold(*letter) {
            _ if letter.is_ascii() => folded.push(letter.to_ascii_lowercase()),
            Some(plain) => folded.push_str(&plain),
            None => folded.push(*letter),
        }
        from.resize(folded.len(), at);
    }
    let words: Vec<_> = looks_for.split_whitespace().collect();
    let whole = words.join(" ");
    if whole.is_empty() {
        return None;
    }
    let first = || words.iter().filter_map(|word| folded.find(word)).min();
    let at = from[folded.find(&whole).or_else(first)?];
    if at <= SEEN {
        return None;
    }
    let near = at - BEFORE;
    let space = letters[..near].iter().rposition(|one| *one == ' ');
    // A long address has no space, and nobody needs all of it before the word.
    let start = space.map_or(0, |space| space + 1);
    let start = if near - start > BEFORE { near } else { start };
    let words: String = letters[start..].iter().take(LONG).collect();
    Some(format!("…{words}"))
}

impl Reading {
    /// The lines about those of these records whose first words are not the best ones.
    pub(super) async fn lines(
        &mut self,
        kind: &dyn Kind,
        ids: &[Uuid],
        looks_for: &str,
    ) -> Result<Lines, Failure> {
        let mut documents = kind.fields().iter().filter(|of| of.document);
        let Some(document) = documents.next().filter(|_| !ids.is_empty()) else {
            return Ok(Lines::new());
        };
        let records = kind.load(self.write.db(), self.workspace, ids).await?;
        let texts = records.iter().filter_map(|record| {
            let text = record.fields.get(&document.field(String::new()))?;
            Some((record.id, pieces(text.as_str()?)))
        });
        let texts: Vec<_> = texts.collect();
        let every = texts.iter().flat_map(|(_, lines)| lines.iter().flatten());
        let targets: BTreeSet<_> = every
            .filter(|one| one.is_object())
            .map(Value::to_string)
            .collect();
        let targets: Vec<_> = targets.into_iter().collect();
        let names = sqlx::query_scalar!(
            r#"SELECT document_name($1, one::jsonb) AS "name!"
            FROM unnest($2::text[]) WITH ORDINALITY o (one, at) ORDER BY at"#,
            self.workspace,
            &targets,
        )
        .fetch_all(self.write.db())
        .await?;
        let names: HashMap<_, _> = targets.into_iter().zip(names).collect();
        let read = |line: &Vec<Value>| {
            let pieces = line.iter().map(|one| match one.as_str() {
                Some(words) => words,
                None => names.get(&one.to_string()).map_or("", String::as_str),
            });
            pieces.collect::<String>()
        };
        let texts = texts.iter().map(|(id, lines)| {
            let lines: Vec<_> = lines.iter().map(read).collect();
            (*id, joined(&lines), gist(&lines))
        });
        let texts: Vec<_> = texts.collect();
        // What a search looks in is folded by the database, so that also says what a letter becomes.
        let letters = texts.iter().flat_map(|(_, _, gist)| gist.chars());
        let letters: BTreeSet<_> = letters.filter(|one| !one.is_ascii()).collect();
        let letters: Vec<_> = letters.iter().map(ToString::to_string).collect();
        let mut asked = letters.clone();
        asked.push(looks_for.replace(char::is_control, " "));
        let mut plain = sqlx::query_scalar!(
            r#"SELECT fold(o.one) AS "plain!" FROM unnest($1::text[]) WITH ORDINALITY o (one, at)
            ORDER BY o.at"#,
            &asked,
        )
        .fetch_all(self.write.db())
        .await?;
        let looks_for = plain.pop().unwrap_or_default();
        let folds: HashMap<_, _> = letters.into_iter().zip(plain).collect();
        let fold = |letter: char| folds.get(&letter.to_string()).cloned();
        let begins = |text: &str| text.chars().take(LONG).collect::<String>();
        let lines = texts.iter().filter_map(|(id, text, gist)| {
            let own = passage(gist, &looks_for, fold);
            let other = || Some(begins(gist)).filter(|own| *own != begins(text));
            Some((id.to_string(), own.or_else(other)?))
        });
        Ok(lines.collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain(letter: char) -> Option<String> {
        let plain = match letter {
            'ř' | 'Ř' => "r",
            'í' => "i",
            'á' => "a",
            'ß' => "ss",
            _ => return None,
        };
        Some(plain.to_owned())
    }

    #[test]
    fn it_begins_a_little_before_what_somebody_looks_for() {
        let text = "We met on the first floor and spoke about the new office near the lighthouse.";
        let found = |looks_for| passage(text, looks_for, plain);
        assert_eq!(
            found("lighthouse").as_deref(),
            Some("…new office near the lighthouse.")
        );
        // All of it together counts before one of the words, which stands at the beginning.
        assert_eq!(
            found("near the").as_deref(),
            Some("…about the new office near the lighthouse.")
        );
        // The first words of the line say one of them.
        assert_eq!(found("lighthouse floor"), None);
        assert_eq!(found("harbour"), None);
        assert_eq!(found(" "), None);
    }

    #[test]
    fn a_letter_that_becomes_two_moves_nothing() {
        let text = format!(
            "{} mit der Řezníková am Kai",
            "Straße ".repeat(8).trim_end()
        );
        let found = passage(&text, "reznikova", plain).unwrap();
        assert_eq!(found, "…Straße Straße mit der Řezníková am Kai");
        let address = format!("{}lighthouse", "a".repeat(100));
        let found = passage(&address, "lighthouse", plain).unwrap();
        assert_eq!(found, format!("…{}lighthouse", "a".repeat(20)));
    }

    #[test]
    fn a_greeting_and_a_name_at_the_end_are_left_out() {
        let read = |text: &str| {
            let lines = pieces(text).into_iter().map(|line| {
                let words = line.iter().map(|one| one.as_str().unwrap_or("Nora Lind"));
                words.collect::<String>()
            });
            gist(&lines.collect::<Vec<_>>())
        };
        for (text, line) in [
            ("Hi Nora,\n\nthe offer is out.\n\nBo", "The offer is out."),
            ("Dear all,\n\nsee you.", "See you."),
            (
                "Good morning @[member:9f1c1c86-3c0b-4a52-9d55-0d1f5a1b2c3d],\n\nyes.",
                "Yes.",
            ),
            // These greet nobody, or say nothing else.
            (
                "Highlights,\n\n- Prices\n- Terms and dates",
                "Highlights, Prices. Terms and dates",
            ),
            ("Hi Nora, the offer is out.", "Hi Nora, the offer is out."),
            ("Agreed", "Agreed"),
            (
                "# Agenda\n\n- **Terms** of @[member:9f1c1c86-3c0b-4a52-9d55-0d1f5a1b2c3d]\n- All prices",
                "Agenda. Terms of Nora Lind. All prices",
            ),
            ("", ""),
        ] {
            assert_eq!(read(text), line, "{text:?}");
        }
    }
}
