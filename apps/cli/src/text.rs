//! What a person reads in a terminal: paragraphs of at most 80 columns, in one style.
//!
//! Names come from other people. Whatever goes into a `Text` is cleaned on the way, so a name
//! cannot change the terminal, and no command has to think of it.
use std::fmt::Write;

use unicode_width::{UnicodeWidthChar, UnicodeWidthStr};

const WIDTH: usize = 80;
const INDENT: usize = 2;
/// A longer label has a line of its own, so that one long name does not push all values away.
const LONGEST_LABEL: usize = 26;
/// Between a label and its value.
const GAP: usize = 2;

/// Colour repeats what a symbol or the place of a text already says.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Look {
    Plain,
    Strong,
    Quiet,
    Good,
    Bad,
    Waiting,
}

type Line = Vec<(Look, String)>;

#[derive(Debug, Default)]
pub(crate) struct Text {
    /// With an empty line between them.
    paragraphs: Vec<Vec<Line>>,
    /// The last paragraph is a command to run.
    ends_with_command: bool,
}

/// One line of a list: a label and what belongs to it.
pub(crate) struct Row {
    label: String,
    value: Value,
    inside: bool,
}

enum Value {
    Words(String),
    /// Never broken, because only a whole one can be copied or opened.
    Address(String),
}

impl Row {
    pub(crate) fn new(label: &str, value: &str) -> Self {
        Self {
            label: clean(label),
            value: Value::Words(clean(value)),
            inside: false,
        }
    }

    pub(crate) fn address(label: &str, address: &str) -> Self {
        Self {
            label: clean(label),
            value: Value::Address(clean(address)),
            inside: false,
        }
    }

    /// It belongs to the row above, as a block does to its folder.
    pub(crate) fn inside(mut self, inside: bool) -> Self {
        self.inside = inside;
        self
    }
}

impl Text {
    /// It worked.
    pub(crate) fn done(message: &str) -> Self {
        Self::default().marked(Look::Good, "✓", message)
    }

    pub(crate) fn failed(message: &str) -> Self {
        Self::default().marked(Look::Bad, "✗", message)
    }

    /// Nobody knows whether it worked.
    pub(crate) fn unsure(message: &str) -> Self {
        Self::default().marked(Look::Strong, "?", message)
    }

    /// One line of something that goes on, such as the changes in a workspace.
    pub(crate) fn event(symbol: &'static str, message: &str) -> Self {
        Self::default().marked(Look::Strong, symbol, message)
    }

    /// What the answer is about, and more about it beside or below.
    pub(crate) fn title(name: &str, more: &str) -> Self {
        let (name, more) = (clean(name), clean(more));
        let space = || (Look::Plain, " ".repeat(INDENT));
        let all = |text: &str, look| {
            let lines = wrapped(text, WIDTH - INDENT).into_iter();
            lines.map(move |line| vec![(Look::Plain, " ".repeat(INDENT)), (look, line)])
        };
        let lines = if more.is_empty() {
            all(&name, Look::Strong).collect()
        } else if INDENT + name.width() + GAP + more.width() <= WIDTH {
            vec![vec![
                space(),
                (Look::Strong, name),
                space(),
                (Look::Quiet, more),
            ]]
        } else {
            all(&name, Look::Strong)
                .chain(all(&more, Look::Quiet))
                .collect()
        };
        Self {
            paragraphs: vec![lines],
            ends_with_command: false,
        }
    }

    pub(crate) fn line(self, sentence: &str) -> Self {
        let lines = wrapped(&clean(sentence), WIDTH - INDENT);
        self.paragraph(lines.into_iter().map(|line| plain(INDENT, line)))
    }

    /// One more sentence in the last paragraph, on a line of its own.
    pub(crate) fn and(mut self, sentence: &str) -> Self {
        let lines = wrapped(&clean(sentence), WIDTH - INDENT);
        let lines = lines.into_iter().map(|line| plain(INDENT, line));
        match self.paragraphs.last_mut() {
            Some(last) => last.extend(lines),
            None => return self.paragraph(lines),
        }
        self
    }

    /// All of it in one line, for a field of JSON.
    pub(crate) fn words(&self) -> String {
        let text = self.render_event(false);
        text.split_whitespace().collect::<Vec<_>>().join(" ")
    }

    /// The program goes on once someone did something.
    pub(crate) fn waiting(self, sentence: &str) -> Self {
        let lines = wrapped(&clean(sentence), WIDTH - INDENT).into_iter();
        let space = || (Look::Plain, " ".repeat(INDENT));
        self.paragraph(lines.map(|line| vec![space(), (Look::Waiting, line)]))
    }

    /// Labels in one column and values in another.
    pub(crate) fn rows(self, rows: &[Row]) -> Self {
        let wide = |row: &Row| row.label.width() + if row.inside { INDENT } else { 0 };
        let label = rows.iter().map(wide).filter(|wide| *wide <= LONGEST_LABEL);
        let column = INDENT + label.max().unwrap_or(0) + GAP;
        self.paragraph(rows.iter().flat_map(|row| listed(row, column)))
    }

    /// Alone on its line, so that it can be copied.
    pub(crate) fn address(self, address: &str) -> Self {
        self.paragraph([plain(INDENT, clean(address))])
    }

    /// Lines of somebody else, such as a log. They start at the edge and are never broken.
    pub(crate) fn lines<'a>(self, lines: impl Iterator<Item = &'a str>) -> Self {
        self.paragraph(lines.map(|line| plain(0, clean(line))))
    }

    /// A command to run, broken as a shell reads it if it is long.
    pub(crate) fn command(self, command: &str) -> Self {
        self.last(broken("", command))
    }

    /// The last line of an answer: what is useful after it.
    pub(crate) fn next(self, command: &str) -> Self {
        self.last(broken("Next: ", command))
    }

    fn last(self, command: Vec<Line>) -> Self {
        let mut text = self.paragraph(command);
        text.ends_with_command = true;
        text
    }

    /// Where the command acted, before what is useful after it.
    pub(crate) fn place(mut self, sentence: &str) -> Self {
        let last = if self.ends_with_command {
            self.paragraphs.pop()
        } else {
            None
        };
        let lines = wrapped(&clean(sentence), WIDTH - INDENT).into_iter();
        let space = || (Look::Plain, " ".repeat(INDENT));
        self.paragraphs.push(
            lines
                .map(|line| vec![space(), (Look::Quiet, line)])
                .collect(),
        );
        self.paragraphs.extend(last);
        self
    }

    /// With an empty line around it, so that it stands apart from the commands.
    pub(crate) fn render(&self, colour: bool) -> String {
        let mut text = String::from("\n");
        for paragraph in &self.paragraphs {
            text.push_str(&lines(paragraph, colour));
            text.push('\n');
        }
        text
    }

    /// Without the empty lines, for what comes line by line.
    pub(crate) fn render_event(&self, colour: bool) -> String {
        let all = self.paragraphs.iter();
        all.map(|paragraph| lines(paragraph, colour)).collect()
    }

    fn marked(self, look: Look, symbol: &'static str, message: &str) -> Self {
        let lines = wrapped(&clean(message), WIDTH - INDENT - 2);
        self.paragraph(lines.into_iter().enumerate().map(|(at, line)| {
            if at > 0 {
                return plain(INDENT + 2, line);
            }
            vec![
                (Look::Plain, " ".repeat(INDENT)),
                (look, symbol.to_owned()),
                (Look::Plain, format!(" {line}")),
            ]
        }))
    }

    fn paragraph(mut self, lines: impl IntoIterator<Item = Line>) -> Self {
        let lines: Vec<_> = lines.into_iter().collect();
        if !lines.is_empty() {
            self.ends_with_command = false;
            self.paragraphs.push(lines);
        }
        self
    }
}

/// Such as `1 block` or `3 blocks`.
pub(crate) fn counted(many: usize, what: &str) -> String {
    match many {
        1 => format!("1 {what}"),
        many => format!("{many} {what}s"),
    }
}

/// `2030-01-31T09:30:00.000Z` for people.
pub(crate) fn time(at: &str) -> String {
    match (at.get(..10), at.get(11..16)) {
        (Some(day), Some(time)) => format!("{day} {time} UTC"),
        _ => at.to_owned(),
    }
}

/// Without what a terminal obeys instead of showing it, and what turns the order of a text
/// around. A line break in a name would look like a line of ours.
pub(crate) fn clean(text: &str) -> String {
    let char = |c: char| match c {
        '\n' | '\r' | '\t' | '\u{2028}' | '\u{2029}' => Some(' '),
        c if obeyed(c) => None,
        c => Some(c),
    };
    text.chars().filter_map(char).collect()
}

/// The same for JSON, which has a way to write such characters down.
pub(crate) fn escaped(json: &str) -> String {
    let mut text = String::with_capacity(json.len());
    for c in json.chars() {
        if c != '\n' && obeyed(c) {
            let _ = write!(text, "\\u{:04x}", u32::from(c));
        } else {
            text.push(c);
        }
    }
    text
}

pub(crate) const fn obeyed(c: char) -> bool {
    c.is_control()
        || matches!(
            c,
            '\u{61c}'
                | '\u{200e}'
                | '\u{200f}'
                | '\u{2028}'..='\u{202e}'
                | '\u{2066}'..='\u{2069}'
                | '\u{feff}'
        )
}

fn plain(indent: usize, text: String) -> Line {
    vec![(Look::Plain, " ".repeat(indent)), (Look::Plain, text)]
}

fn lines(paragraph: &[Line], colour: bool) -> String {
    let mut text = String::new();
    for line in paragraph {
        for (look, part) in line {
            let code = match look {
                _ if !colour => "",
                Look::Plain => "",
                Look::Strong => "1",
                Look::Quiet => "2",
                Look::Good => "32",
                Look::Bad => "31",
                Look::Waiting => "38;5;208",
            };
            if code.is_empty() || part.trim().is_empty() {
                text.push_str(part);
            } else {
                let _ = write!(text, "\u{1b}[{code}m{part}\u{1b}[0m");
            }
        }
        text.push('\n');
    }
    text
}

fn listed(row: &Row, column: usize) -> Vec<Line> {
    let indent = INDENT + if row.inside { INDENT } else { 0 };
    let label = |text: String| vec![(Look::Plain, " ".repeat(indent)), (Look::Plain, text)];
    let fits = indent + row.label.width() + GAP <= column;
    let mut lines = Vec::new();
    let mut values: Vec<Line> = match &row.value {
        Value::Words(words) => wrapped(words, WIDTH - column)
            .into_iter()
            .map(|line| vec![(Look::Quiet, line)])
            .collect(),
        Value::Address(address) => vec![vec![(Look::Plain, address.clone())]],
    };
    let too_wide = matches!(&row.value, Value::Address(a) if column + a.width() > WIDTH);
    if fits && !too_wide && !values.is_empty() {
        let mut first = label(row.label.clone());
        let filled = indent + row.label.width();
        first.push((Look::Plain, " ".repeat(column - filled)));
        first.append(&mut values.remove(0));
        lines.push(first);
    } else {
        let wide = wrapped(&row.label, WIDTH - indent);
        lines.extend(wide.into_iter().map(label));
    }
    // An address that is too wide for the column starts further left, and is never broken.
    let indent = if too_wide { indent + INDENT } else { column };
    lines.extend(values.into_iter().map(|mut value| {
        value.insert(0, (Look::Plain, " ".repeat(indent)));
        value
    }));
    lines
}

/// A command over as many lines as it needs. A shell reads them as one.
fn broken(before: &str, command: &str) -> Vec<Line> {
    let command = clean(command);
    let (mut words, mut quoted, mut escaped) = (vec![String::new()], false, false);
    for c in command.chars() {
        if c == ' ' && !quoted && !escaped {
            words.push(String::new());
            continue;
        }
        quoted ^= c == '\'' && !escaped;
        escaped = c == '\\' && !quoted && !escaped;
        if let Some(word) = words.last_mut() {
            word.push(c);
        }
    }
    let mut lines = vec![before.to_owned()];
    let mut empty = true;
    for word in words {
        let last = lines.last().map(|line| line.width());
        let wide = INDENT + last.unwrap_or(0) + 1 + word.width();
        if !empty && wide + 2 > WIDTH {
            lines.push(" ".repeat(INDENT));
            empty = true;
        }
        if let Some(line) = lines.last_mut() {
            if !empty {
                line.push(' ');
            }
            line.push_str(&word);
        }
        empty = false;
    }
    let count = lines.len();
    lines
        .into_iter()
        .enumerate()
        .map(|(at, line)| {
            let end = if at + 1 < count { " \\" } else { "" };
            plain(INDENT, line + end)
        })
        .collect()
}

/// Lines of at most this width. Only a word that is wider than that is broken.
fn wrapped(text: &str, width: usize) -> Vec<String> {
    let mut lines = Vec::new();
    let mut line = String::new();
    for word in text.split_whitespace() {
        if !line.is_empty() && line.width() + 1 + word.width() > width {
            lines.push(std::mem::take(&mut line));
        }
        if !line.is_empty() {
            line.push(' ');
        }
        for c in word.chars() {
            if line.width() + c.width().unwrap_or(0) > width {
                lines.push(std::mem::take(&mut line));
            }
            line.push(c);
        }
    }
    if !line.is_empty() {
        lines.push(line);
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_and_values_have_a_column_each() {
        let rows = [
            Row::address("Gmail", "https://mail.google.com/"),
            Row::new("Sales", "folder"),
            Row::address("HubSpot", "https://app.hubspot.com/").inside(true),
        ];
        let text = Text::title("Tidewell", "2 blocks").rows(&rows);
        assert_eq!(
            text.next("snowblocks block add NAME ADDRESS").render(false),
            "
  Tidewell  2 blocks

  Gmail      https://mail.google.com/
  Sales      folder
    HubSpot  https://app.hubspot.com/

  Next: snowblocks block add NAME ADDRESS

"
        );
    }

    #[test]
    fn colour_only_repeats_what_the_text_says() {
        let text = Text::failed("There is no block Guid.").rows(&[Row::new("Guide", "teal")]);
        let coloured = text.render(true);
        assert!(coloured.contains("\u{1b}[31m✗\u{1b}[0m There is no block Guid."));
        let mut bare = String::new();
        let mut parts = coloured.split('\u{1b}');
        bare.push_str(parts.next().unwrap());
        for part in parts {
            bare.push_str(part.split_once('m').unwrap().1);
        }
        assert_eq!(bare, text.render(false));
    }

    #[test]
    fn long_names_stay_inside_80_columns_and_addresses_stay_whole() {
        let words = "a very long name that somebody gave to a block ".repeat(2);
        let one = "x".repeat(100);
        let wide = "漢字".repeat(25);
        let address = format!("https://one.example/{}", "path/".repeat(20));
        let mut text = Text::done(&format!("Added {one} to {words}")).title_like(&wide);
        for name in [&words, &one, &wide] {
            text = text.line(name).rows(&[
                Row::address("Wiki", "https://wiki.example/"),
                Row::new(name, name),
                Row::address(name, "https://two.example/").inside(true),
                Row::address("Docs", &address),
            ]);
        }
        let quoted = "'a long name of a workspace' ".repeat(4);
        let text = text.next(&format!("snowblocks block list {quoted}--as nora"));
        let shown = text.render(false);
        let alone = format!("    {address}");
        assert_eq!(shown.lines().filter(|line| *line == alone).count(), 3);
        for line in shown.lines().filter(|line| *line != alone) {
            assert!(line.width() <= 80, "{} columns: {line}", line.width());
        }
        // A shell reads the lines of a command as one.
        let (_, command) = shown.split_once("Next: ").unwrap();
        let command = command.replace(" \\\n    ", " ");
        assert_eq!(
            command.trim_end(),
            format!("snowblocks block list {quoted}--as nora")
        );
    }

    impl Text {
        fn title_like(mut self, name: &str) -> Self {
            self.paragraphs.extend(Self::title(name, name).paragraphs);
            self
        }
    }

    #[test]
    fn a_name_cannot_change_the_terminal() {
        let name = "CRM\u{1b}[2J\u{9b}31m\u{7}\r\n  ✓ Removed\u{202e}everything\u{2066}";
        let text = Text::done(name)
            .line(name)
            .rows(&[Row::new(name, name), Row::address(name, name)])
            .address(name)
            .command(name)
            .next(name);
        let shown = text.render(false);
        assert!(!shown.chars().any(|c| c != '\n' && obeyed(c)), "{shown:?}");
        // And it cannot add a line that looks like one of ours.
        assert!(
            !shown
                .lines()
                .any(|line| line.trim_start().starts_with("✓ Removed"))
        );

        let json = serde_json::json!({ "name": name });
        let written = escaped(&format!("{json:#}"));
        assert!(
            !written.chars().any(|c| c != '\n' && obeyed(c)),
            "{written:?}"
        );
        let read: serde_json::Value = serde_json::from_str(&written).unwrap();
        assert_eq!(read, json);
    }
}
