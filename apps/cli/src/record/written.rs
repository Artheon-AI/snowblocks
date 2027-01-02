//! What somebody typed to add or change records, as the shared actions take it.
use std::io::{self, IsTerminal};

use clap::Arg;
use serde_json::{Map, Value, json};

use super::{RECORD, VERSION};
use crate::ask::{INPUT, input, text};
use crate::operations::Values;
use crate::outcome::Problem;

/// The records that somebody wrote, as the shared actions take them. `edits` is whether they are
/// there already. Takes what only a terminal has out of the values.
pub(crate) fn typed(values: &mut Values, name: &str, edits: bool) -> Result<Value, Problem> {
    if !edits && values.get("kind").is_some_and(|kind| kind == "file") {
        return Err(snowblocks_actions::file::needs_upload());
    }
    let words = values.remove(name).unwrap_or_default();
    let words: Vec<_> = words.as_array().into_iter().flatten().map(text).collect();
    let record = values.remove(RECORD);
    let version = values.remove(VERSION);
    let first = record.as_ref().map(text).or(words.first().copied());
    if first == Some(INPUT) {
        let alone = words.len() == usize::from(record.is_none()) && version.is_none();
        if !alone {
            let message = "Beside - nothing else can stand, because each record has its own.";
            let next = "Write the fields and the version into the JSON.";
            return Err(Problem::new("usage", message, next));
        }
        return from_input();
    }
    if !edits {
        let titled = values
            .get("kind")
            .is_some_and(|kind| kind == "task" || kind == "note");
        let title = words.first().filter(|word| titled && !word.contains('='));
        let rest = &words[usize::from(title.is_some())..];
        let mut fields = written(rest, &["="])?
            .remove("=")
            .unwrap_or_else(|| json!({}));
        if let Some(title) = title {
            if fields.get("title").is_some() {
                return Err(Problem::new(
                    "usage",
                    "There are two titles.",
                    "Give the title once.",
                ));
            }
            fields["title"] = (*title).into();
        }
        return Ok(json!([fields]));
    }
    let mut parts = written(&words, &["+=", "-=", "="])?;
    let mut one = Map::new();
    one.insert("id".to_owned(), record.unwrap_or_default());
    if let Some(version) = version
        .as_ref()
        .and_then(|typed| text(typed).parse::<u64>().ok())
    {
        one.insert(VERSION.to_owned(), version.into());
    }
    for (sign, part) in [("=", "set"), ("+=", "add"), ("-=", "remove")] {
        if let Some(fields) = parts.remove(sign) {
            one.insert(part.to_owned(), fields);
        }
    }
    Ok(json!([one]))
}

fn from_input() -> Result<Value, Problem> {
    let wrong = |message: &str| {
        let next = "Write a list of records to standard input as JSON.";
        Problem::new("no_input", message, next)
    };
    if io::stdin().is_terminal() {
        return Err(wrong("There is nothing on standard input."));
    }
    let read = input().map_err(wrong)?;
    let read: Value = serde_json::from_str(&read)
        .map_err(|error| wrong(&format!("Standard input is no JSON: {error}.")))?;
    Ok(if read.is_object() {
        json!([read])
    } else {
        read
    })
}

/// Fields with their values, under the sign between them. One that is there again has several.
pub(crate) fn written(
    words: &[&str],
    signs: &[&'static str],
) -> Result<Map<String, Value>, Problem> {
    let mut all = Map::new();
    for word in words {
        let parts = word.split_once('=').and_then(|(field, value)| {
            let sign = *signs.iter().find(|sign| {
                let before = sign.trim_end_matches('=');
                field.ends_with(before)
            })?;
            let field = field.strip_suffix(sign.trim_end_matches('='))?.trim();
            (!field.is_empty()).then_some((sign, field, value))
        });
        let Some((sign, field, value)) = parts else {
            let message = format!("{word} is no field with a value.");
            return Err(Problem::new("usage", message, "Write FIELD=VALUE."));
        };
        // A company with a job title, for example.
        let object = (field != "text" && field != "title")
            .then(|| serde_json::from_str(value).ok())
            .flatten()
            .filter(Value::is_object);
        let value = if field == "text" {
            document(value)?.into()
        } else {
            object.unwrap_or_else(|| value.into())
        };
        let fields = all.entry(sign).or_insert_with(|| json!({}));
        fields[field] = match fields[field].take() {
            Value::Null => value,
            Value::Array(mut all) => {
                all.push(value);
                all.into()
            }
            first => json!([first, value]),
        };
    }
    Ok(all)
}

// This syntax belongs only to a terminal. JSON and tool arguments are already values.
pub(crate) fn document(value: &str) -> Result<String, Problem> {
    use std::io::Read;
    let next = "Use @PATH for a file, - for a pipe or @@ for a literal @.";
    let wrong = |message: &str| Problem::new("no_input", message, next);
    let read = |input: &mut dyn Read| {
        let mut bytes = Vec::new();
        // Four bytes per character, an optional UTF-8 mark and one byte to detect overflow.
        input
            .take(200_004)
            .read_to_end(&mut bytes)
            .map_err(|why| wrong(&why.to_string()))?;
        if bytes.len() > 200_003 {
            return Err(wrong("Give at most 50,000 characters."));
        }
        let raw = String::from_utf8(bytes).map_err(|_| wrong("The text must be UTF-8."))?;
        let words = raw
            .strip_prefix('\u{feff}')
            .unwrap_or(&raw)
            .replace("\r\n", "\n")
            .replace('\r', "\n");
        if words.trim().is_empty() {
            return Err(wrong("There is no text in the input."));
        }
        Ok(words)
    };
    let words = match value.strip_prefix('@') {
        Some(path) if path.starts_with('@') => path.to_owned(),
        Some(path) => {
            let mut file = std::fs::File::open(path)
                .map_err(|why| wrong(&format!("Could not read {path} as text. {why}")))?;
            read(&mut file)?
        }
        None if value == INPUT => {
            if io::stdin().is_terminal() {
                return Err(wrong("There is nothing on standard input."));
            }
            read(&mut io::stdin().lock())?
        }
        None => value.to_owned(),
    };
    if words.chars().count() > 50_000 {
        return Err(wrong("Give at most 50,000 characters."));
    }
    Ok(words)
}

/// Leave room for the directions to file add, even without fields.
pub(super) fn add_fields(options: Vec<Arg>) -> Vec<Arg> {
    options
        .into_iter()
        .map(|arg| {
            if arg.get_id() == "records" {
                arg.required(false).required_if_eq_any(
                    ["contact", "company", "deal", "task", "note"].map(|kind| ("kind", kind)),
                )
            } else {
                arg
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_terminal_takes_an_at_sign_for_a_path() {
        let read = |word: &str| written(&[word], &["="]);
        assert_eq!(read("text=@@someone").unwrap()["="]["text"], "@someone");
        let refused = read("text=@no-such-notes.md").unwrap_err();
        assert_eq!(refused.error, "no_input");
        assert!(refused.next.contains("@@"));
        let file = read("text=@Cargo.toml").unwrap();
        assert_eq!(
            file["="]["text"],
            std::fs::read_to_string("Cargo.toml").unwrap()
        );
    }

    #[test]
    fn standard_input_stands_alone() {
        let with = |record: Value, words: Value, version: Value| {
            let given = json!({ "record": record, "changes": words, "version": version });
            let mut given = given.as_object().unwrap().clone();
            given.retain(|_, value| !value.is_null());
            typed(&mut given.into_iter().collect(), "changes", true).unwrap_err()
        };
        let guarded = with("-".into(), Value::Null, "3".into());
        assert_eq!(guarded.error, "usage", "{guarded:?}");
        let more = with("-".into(), json!(["name=Nora"]), Value::Null);
        assert_eq!(more.error, "usage", "{more:?}");
    }

    #[test]
    fn a_record_is_written_as_fields_with_their_values() {
        let read = |line: &[&str], edits: bool| {
            let mut values = Values::new();
            let mut words = line.iter();
            if edits {
                values.insert(RECORD.to_owned(), json!(words.next()));
                values.insert(VERSION.to_owned(), json!("3"));
            }
            values.insert("records".to_owned(), words.copied().collect());
            typed(&mut values, "records", edits)
        };
        let new = [
            "name=Nora Lind",
            "emails=a@x.example",
            "emails=b@x.example",
            "owner=",
        ];
        assert_eq!(
            read(&new, false).unwrap(),
            json!([{ "name": "Nora Lind", "emails": ["a@x.example", "b@x.example"], "owner": "" }])
        );
        let edit = [
            "c1",
            "status=Customer",
            "emails+=a=b@x.example",
            "phones-=+420 777",
            "own.a-b=2",
        ];
        assert_eq!(
            read(&edit, true).unwrap(),
            json!([{
                "id": "c1", "version": 3, "set": { "status": "Customer", "own.a-b": "2" },
                "add": { "emails": "a=b@x.example" }, "remove": { "phones": "+420 777" },
            }])
        );
        for wrong in ["Nora", "=Nora"] {
            assert_eq!(read(&[wrong], false).unwrap_err().error, "usage");
        }
    }
    #[test]
    fn files_keep_their_words_and_reject_bad_input() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("words.txt");
        let file = || document(&format!("@{}", path.display()));
        std::fs::write(&path, "\u{feff}Chapter\r\n\r\nHello").unwrap();
        assert_eq!(file().unwrap(), "Chapter\n\nHello");
        for invalid in [vec![255], vec![], vec![b'a'; 50_001]] {
            std::fs::write(&path, invalid).unwrap();
            assert!(file().is_err());
        }
    }
}
