//! Match the visible words, even across a change of style. A mention is one
//! indivisible reference. Its kind and random ID are never somebody's words.
use super::{Block, Piece, read, write};
use std::ops::Range;

/// The reader supplies ordered, disjoint byte ranges in the unformatted text.
/// The replacement gets the style of the first letter. Remove a link destination
/// that names the person, even when its visible label says something else.
pub fn redact(
    text: &str,
    longest: usize,
    instead: &str,
    find: impl Fn(&str) -> Vec<Range<usize>>,
) -> Option<String> {
    let mut blocks = read(text);
    let mut changed = false;
    for block in &mut blocks {
        // A soft break in a paragraph or list item can fall in a name.
        // Never join across a mention or across two different list items.
        let mut pieces: Vec<_> = block
            .lines
            .iter_mut()
            .flat_map(|line| line.iter_mut().enumerate())
            .collect();
        for run in pieces.split_mut(|(_, piece)| piece.mention.is_some()) {
            let mut plain = String::new();
            for (at, piece) in run.iter() {
                if *at == 0 && !plain.is_empty() {
                    plain.push('\n');
                }
                plain.push_str(&piece.text);
            }
            let ranges = find(&plain);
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
    changed.then(|| limited(blocks, longest))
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

/// Shorten visible text, never the serialized marks or an ID.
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
