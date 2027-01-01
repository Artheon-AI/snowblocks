//! Match the visible words, even across a change of style. A mention is one
//! indivisible reference. Its kind and random ID are never somebody's words.
use super::{Block, Piece, read, write};
use std::ops::Range;

/// What a text says, for whoever looks for a name in it before `redact` takes it out. Both look in
/// the same stretches, so neither finds a name that the other does not.
pub struct Said {
    text: String,
    stretches: Vec<Range<usize>>,
    /// The addresses that no label shows.
    links: Vec<String>,
}

impl Said {
    /// A text without formats.
    pub fn plain(text: String) -> Self {
        Self {
            stretches: std::iter::once(0..text.len()).collect(),
            text,
            links: Vec::new(),
        }
    }

    pub fn document(text: &str) -> Self {
        let mut said = Self::plain(String::new());
        said.stretches.clear();
        for block in read(text) {
            if !said.text.is_empty() {
                said.text.push(' ');
            }
            let pieces: Vec<_> = pieces(block.lines.iter().map(|line| line.iter())).collect();
            for (i, run) in pieces.split(|(_, one)| one.mention.is_some()).enumerate() {
                if i > 0 {
                    said.text.push(' ');
                }
                let start = said.text.len();
                let plain = stretch(run.iter().map(|(at, piece)| (*at, &**piece)));
                said.text.push_str(&plain);
                said.stretches.push(start..said.text.len());
            }
            for run in pieces.chunk_by(|(_, a), (_, b)| a.link == b.link) {
                let Some(link) = &run[0].1.link else {
                    continue;
                };
                let label: String = run.iter().map(|(_, one)| one.text.as_str()).collect();
                if *link != label && link.strip_prefix("https://") != Some(&label) {
                    said.links.push(link.clone());
                }
            }
        }
        said
    }

    /// The places in the text, then those in each address. Without a place there is no entry.
    pub fn find(&self, find: impl Fn(&str) -> Vec<Range<usize>>) -> Vec<(&str, Vec<Range<usize>>)> {
        let words = self.stretches.iter().flat_map(|part| {
            let found = find(&self.text[part.clone()]).into_iter();
            found.map(|one| one.start + part.start..one.end + part.start)
        });
        let links = self.links.iter().map(|one| (one.as_str(), find(one)));
        std::iter::once((self.text.as_str(), words.collect()))
            .chain(links)
            .filter(|(_, places): &(_, Vec<_>)| !places.is_empty())
            .collect()
    }
}

/// A soft break in a paragraph or list item can fall in a name. Never join across a mention or
/// across two different list items. Each piece comes with its place in its own line.
fn pieces<T>(
    lines: impl Iterator<Item = impl Iterator<Item = T>>,
) -> impl Iterator<Item = (usize, T)> {
    lines.flat_map(Iterator::enumerate)
}

fn stretch<'a>(run: impl Iterator<Item = (usize, &'a Piece)>) -> String {
    let mut plain = String::new();
    for (at, piece) in run {
        if at == 0 && !plain.is_empty() {
            plain.push('\n');
        }
        plain.push_str(&piece.text);
    }
    plain
}

/// The reader supplies ordered, disjoint byte ranges in the unformatted text.
/// The replacement gets the style of the first letter. Remove a link destination
/// that names the person, even when its visible label says something else.
/// In a text that has no room for the replacement, `…` stands for it, so no other word has to go.
pub fn redact(
    text: &str,
    longest: usize,
    instead: &str,
    find: impl Fn(&str) -> Vec<Range<usize>>,
) -> Option<String> {
    let full = write(&without(text, instead, &find)?);
    if full.chars().count() <= longest {
        return Some(full);
    }
    Some(limited(without(text, SHORT, &find)?, longest))
}

/// Never longer than what it stands for.
pub const SHORT: &str = "…";

fn without(
    text: &str,
    instead: &str,
    find: impl Fn(&str) -> Vec<Range<usize>>,
) -> Option<Vec<Block>> {
    let mut blocks = read(text);
    let mut changed = false;
    for block in &mut blocks {
        let mut pieces: Vec<_> =
            pieces(block.lines.iter_mut().map(|line| line.iter_mut())).collect();
        for run in pieces.split_mut(|(_, piece)| piece.mention.is_some()) {
            let ranges = find(&stretch(run.iter().map(|(at, piece)| (*at, &**piece))));
            let mut start = 0;
            for (at, piece) in run {
                if piece
                    .link
                    .as_deref()
                    .is_some_and(|url| !find(url).is_empty())
                {
                    piece.link = None;
                    changed = true;
                }
                if *at == 0 && start > 0 {
                    start += 1;
                }
                let end = start + piece.text.len();
                let first = ranges.partition_point(|range| range.end <= start);
                let last = ranges.partition_point(|range| range.start < end);
                if first < last {
                    changed = true;
                    replace(piece, start, end, &ranges[first..last], instead);
                }
                start = end;
            }
        }
        for line in &mut block.lines {
            line.retain(|one| one.mention.is_some() || !one.text.is_empty());
            if let Some(first) = line.first_mut() {
                first.text = first.text.trim_start_matches(super::SPACE).to_owned();
            }
        }
        block.lines.retain(|line| !line.is_empty());
    }
    changed.then_some(blocks)
}

fn replace(piece: &mut Piece, start: usize, end: usize, ranges: &[Range<usize>], instead: &str) {
    let mut text = String::new();
    let mut from = 0;
    for place in ranges {
        if place.start >= start {
            text.push_str(&piece.text[from..place.start - start]);
            text.push_str(instead);
        }
        from = place.end.min(end) - start;
    }
    text.push_str(&piece.text[from..]);
    piece.text = text;
}

/// A mark that a letter needs now can still make it longer than it was. Shorten visible text, never
/// the serialized marks or an ID.
fn limited(mut blocks: Vec<Block>, longest: usize) -> String {
    loop {
        let text = write(&blocks);
        let mut excess = text.chars().count().saturating_sub(longest);
        if excess == 0 {
            return text;
        }
        for block in blocks.iter_mut().rev() {
            for line in block.lines.iter_mut().rev() {
                for piece in line.iter_mut().rev() {
                    let count = piece.text.chars().count();
                    let keep = count.saturating_sub(excess);
                    let end = piece
                        .text
                        .char_indices()
                        .nth(keep)
                        .map_or(piece.text.len(), |(i, _)| i);
                    piece.text.truncate(end);
                    excess = excess.saturating_sub(count);
                    if excess == 0 {
                        break;
                    }
                }
                line.retain(|one| one.mention.is_some() || !one.text.is_empty());
                if excess == 0 {
                    break;
                }
            }
            block.lines.retain(|line| !line.is_empty());
            if excess == 0 {
                break;
            }
        }
        blocks.retain(|block| !block.lines.is_empty());
        if excess > 0 {
            return write(&blocks);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_name_across_a_line_leaves_the_marks_and_the_rest_of_the_list() {
        let find = |line: &str| {
            line.match_indices("Jo\nLee")
                .map(|(i, name)| i..i + name.len())
                .collect()
        };
        let text = "- Ask **Jo**\n  Lee tomorrow\n- Leave this";
        let result = redact(text, 50000, "Removed contact", find);
        assert_eq!(
            result.as_deref(),
            Some("- Ask **Removed contact**\n  tomorrow\n- Leave this")
        );
    }
}
