//! Markdown shared by the server and commands. See note/format.md.
mod address;
mod line;
mod merge;
mod redact;
pub use redact::{SHORT, Said, redact};
mod write;
pub use merge::{Conflict, merge};
use serde::Serialize;
pub use write::write;

#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "lowercase")]
enum Kind {
    Paragraph,
    Heading,
    Subheading,
    Bullet,
    Tick,
    Number,
}

impl Kind {
    fn separator(self, previous: Option<Self>) -> &'static str {
        match previous {
            None => "",
            Some(kind) if self.item() && kind == self => "\n",
            Some(_) => "\n\n",
        }
    }

    fn item(self) -> bool {
        matches!(self, Self::Bullet | Self::Number | Self::Tick)
    }
}

#[derive(Debug, PartialEq, Serialize)]
pub struct Block {
    kind: Kind,
    #[serde(skip_serializing_if = "Option::is_none")]
    done: Option<bool>,
    lines: Vec<Vec<Piece>>,
}

#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct Mention {
    pub mention: String,
    pub id: String,
}

#[derive(Default, Clone, Debug, PartialEq, Serialize)]
struct Piece {
    #[serde(skip_serializing_if = "String::is_empty")]
    text: String,
    #[serde(flatten)]
    mention: Option<Mention>,
    #[serde(skip_serializing_if = "Option::is_none")]
    link: Option<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    bold: bool,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    italic: bool,
}

const SPACE: [char; 2] = [' ', '\t'];

fn sign(c: char) -> bool {
    c.is_ascii_punctuation() || c == '•'
}

fn mark(line: &str) -> Option<(Kind, Option<bool>, &str)> {
    let (start, tail) = line.split_once(SPACE).unwrap_or((line, ""));
    let tail = tail.trim_start_matches(SPACE);
    let box_text = line
        .strip_prefix("- ")
        .or_else(|| line.strip_prefix("* "))
        .unwrap_or(line);
    if let Some(("[ ]" | "[x]" | "[X]", rest)) = box_text.split_at_checked(3)
        && (rest.is_empty() || rest.starts_with(SPACE))
    {
        return Some((
            Kind::Tick,
            Some(!box_text.starts_with("[ ]")),
            rest.trim_start_matches(SPACE),
        ));
    }
    let kind = match start {
        "#" | "##" => Kind::Heading,
        "###" => Kind::Subheading,
        "-" | "•" => Kind::Bullet,
        // Without a space it is a letter, or begins bold or italic.
        "*" if line.len() > 1 => Kind::Bullet,
        _ if start.strip_suffix(['.', ')']).is_some_and(|digits| {
            matches!(digits.len(), 1..=2) && digits.bytes().all(|d| d.is_ascii_digit())
        }) =>
        {
            Kind::Number
        }
        _ => return None,
    };
    Some((kind, None, tail))
}

/// Each line has its own formats. A paragraph or an item can continue on the next line.
pub fn read(text: &str) -> Vec<Block> {
    let mut blocks: Vec<Block> = Vec::new();
    let mut open = false;
    let mut text = text.replace("\r\n", "\n");
    text.retain(|c| !matches!(c,'\0'..='\u{8}'|'\u{e}'..='\u{1f}'|'\u{7f}'));
    for raw in text.split([
        '\n', '\r', '\u{b}', '\u{c}', '\u{85}', '\u{2028}', '\u{2029}',
    ]) {
        if raw.trim_matches(SPACE).is_empty() {
            open = false;
            continue;
        }
        let (kind, done, words) = mark(raw).unwrap_or((Kind::Paragraph, None, raw));
        let pieces = line::read(words);
        if kind == Kind::Paragraph
            && open
            && let Some(last) = blocks.last_mut()
            && (last.kind == Kind::Paragraph || raw.starts_with(SPACE))
        {
            if !pieces.is_empty() {
                last.lines.push(pieces);
            }
            continue;
        }
        open = kind.item() || kind == Kind::Paragraph;
        let lines = if pieces.is_empty() {
            vec![]
        } else {
            vec![pieces]
        };
        blocks.push(Block { kind, done, lines });
    }
    blocks
}

/// Characters between the two documents when they are written together.
pub fn gap(before: &[Block], after: &[Block]) -> usize {
    after.first().map_or(0, |block| {
        block
            .kind
            .separator(before.last().map(|one| one.kind))
            .len()
    })
}

/// In reading order, including repeated mentions.
pub fn mentions(blocks: &[Block]) -> impl Iterator<Item = &Mention> {
    blocks
        .iter()
        .flat_map(|b| b.lines.iter().flatten())
        .filter_map(|p| p.mention.as_ref())
}

/// Turn unknown targets back into ordinary, escaped words without losing their style.
pub fn keep_mentions(blocks: &mut [Block], known: impl Fn(&Mention) -> bool) {
    for piece in blocks.iter_mut().flat_map(|b| b.lines.iter_mut().flatten()) {
        if let Some(target) = &piece.mention
            && !known(target)
        {
            piece.text = format!("@[{}:{}]", target.mention, target.id);
            piece.mention = None;
        }
    }
}

/// The words people see. Only the reader can supply a name, so preserve each
/// mention as a single reference in the first words, and search names separately.
pub struct Words {
    pub search: String,
    pub excerpt: Vec<serde_json::Value>,
}

pub fn words(blocks: &[Block]) -> Words {
    let mut search = String::new();
    let mut excerpt = Vec::new();
    let mut left = 160;
    let mut part = String::new();
    // A heading or an item has no full stop of its own, and here it stands beside the next line.
    let mut is_open = false;
    for line in blocks.iter().flat_map(|b| &b.lines) {
        if !search.is_empty() {
            search.push(' ');
            for c in if is_open { ". " } else { " " }.chars().take(left) {
                part.push(c);
                left -= 1;
            }
        }
        for piece in line {
            is_open = piece.mention.is_some() || piece.text.ends_with(char::is_alphanumeric);
            if let Some(who) = &piece.mention {
                search.push(' ');
                if left > 0 {
                    if !part.is_empty() {
                        excerpt.push(std::mem::take(&mut part).into());
                    }
                    excerpt.push(serde_json::json!(who));
                    left -= 1;
                }
            } else {
                search.push_str(&piece.text);
                for c in piece.text.chars().take(left) {
                    part.push(c);
                    left -= 1;
                }
            }
        }
    }
    if !part.is_empty() {
        excerpt.push(part.into());
    }
    Words { search, excerpt }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{Value, json};
    use std::process::Command;

    fn agrees(example: &Value) {
        let text = example["text"].as_str().unwrap();
        let blocks = read(text);
        let written = write(&blocks);
        let mut means = example["means"].clone();
        for block in means.as_array_mut().unwrap() {
            for line in block["lines"].as_array_mut().unwrap() {
                for piece in line.as_array_mut().unwrap() {
                    if piece.is_string() {
                        *piece = json!({"text":piece});
                    }
                }
            }
        }
        assert_eq!(json!(blocks), means, "{text:?}");
        assert_eq!(
            written,
            example["written"].as_str().unwrap_or(text),
            "{text:?}"
        );
        assert_eq!(read(&written), blocks, "{text:?}");
    }

    #[test]
    fn reads_and_writes_the_shared_examples() {
        let examples: Value = serde_json::from_str(include_str!("note/examples.json")).unwrap();
        for example in examples["read"].as_array().unwrap() {
            agrees(example);
        }
    }

    #[test]
    fn reads_generated_texts_as_the_page_does() {
        let page = Command::new("bun")
            .arg("../../apps/web/test/native-blocks/notes/for-server.ts")
            .output()
            .unwrap();
        assert!(
            page.status.success(),
            "{}",
            String::from_utf8_lossy(&page.stderr)
        );
        let texts = String::from_utf8(page.stdout).unwrap();
        assert!(texts.lines().count() >= 1000);
        for line in texts.lines() {
            agrees(&serde_json::from_str(line).unwrap());
        }
    }
}
