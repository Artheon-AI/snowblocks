//! Write a line backwards. Whether a letter needs a backslash depends on what follows it.
use super::{Block, Kind, Piece, SPACE, address, line, mark, sign};

pub fn write(blocks: &[Block]) -> String {
    let mut text = String::new();
    let mut last = None;
    let mut number = 0;
    for block in blocks {
        let kind = block.kind;
        if last.is_some() {
            text.push_str(if kind.item() && Some(kind) == last {
                "\n"
            } else {
                "\n\n"
            });
        }
        last = Some(kind);
        number = if kind == Kind::Number {
            (number + 1).min(99)
        } else {
            0
        };
        if kind == Kind::Number {
            text.push_str(&number.to_string());
        }
        text.push_str(match kind {
            Kind::Paragraph => "",
            Kind::Heading => "##",
            Kind::Subheading => "###",
            Kind::Tick if block.done == Some(true) => "- [x]",
            Kind::Tick => "- [ ]",
            Kind::Bullet => "-",
            Kind::Number => ".",
        });
        for (at, pieces) in block.lines.iter().enumerate() {
            let mut line = written(pieces);
            if at > 0 {
                text.push_str(if kind.item() { "\n  " } else { "\n" });
            } else if kind != Kind::Paragraph {
                text.push(' ');
            }
            if let Some((begins, ..)) = mark(&line) {
                if kind == Kind::Paragraph {
                    let escape = if begins == Kind::Number {
                        line.find(['.', ')']).unwrap_or(0)
                    } else {
                        0
                    };
                    line.insert(escape, '\\');
                } else if kind == Kind::Bullet
                    && at == 0
                    && begins == Kind::Tick
                    && line.starts_with('[')
                {
                    line.insert(0, '\\');
                }
            }
            text.push_str(&line);
        }
    }
    text
}

/// Only a whole link which reads back as itself can lose its brackets.
fn brackets(line: &[Piece]) -> Vec<Option<&str>> {
    let mut links: Vec<_> = line.iter().map(|p| p.link.as_deref()).collect();
    let plain = |at: usize| {
        let piece = &line[at];
        piece.mention.is_none()
            && (piece.link.is_none()
                || (piece.link.as_deref() == Some(&piece.text)
                    && (at == 0 || line[at - 1].link != piece.link)
                    && line.get(at + 1).is_none_or(|next| next.link != piece.link)))
    };
    let mut at = 0;
    while at < line.len() {
        let start = at;
        let first = &line[start];
        if !plain(at) {
            at += 1;
            continue;
        }
        let mut words = String::new();
        while at < line.len()
            && plain(at)
            && line[at].bold == first.bold
            && line[at].italic == first.italic
        {
            words.push_str(&line[at].text);
            at += 1;
        }
        let ranges = address::addresses(&words);
        let mut from = 0;
        for i in start..at {
            let to = from + line[i].text.len();
            if ranges
                .binary_search_by_key(&from, |r| r.start)
                .is_ok_and(|idx| ranges[idx].end == to)
            {
                links[i] = None;
            }
            from = to;
        }
    }
    links
}

fn written(line: &[Piece]) -> String {
    let links = brackets(line);
    let mut out = Vec::new();
    for at in (0..=line.len()).rev() {
        let before = &line[..at];
        let after = &line[at..];
        let left = before.last();
        let right = after.first();
        let old = links[..at].last().copied().flatten();
        let new = links[at..].first().copied().flatten();
        let (mut ending, mut outside, mut beginning) = (0, 0, 0);
        // A mark that covers only part of a link begins or ends inside it.
        for size in [2, 1] {
            let marked = |p: &Piece| if size == 2 { p.bold } else { p.italic };
            if left.is_some_and(marked) == right.is_some_and(marked) {
                continue;
            }
            if old != new
                && old.is_some()
                && left.is_some_and(marked)
                && before
                    .iter()
                    .rev()
                    .take_while(|p| p.link.as_deref() == old)
                    .any(|p| !marked(p))
            {
                ending += size;
            } else if old != new
                && new.is_some()
                && right.is_some_and(marked)
                && after
                    .iter()
                    .take_while(|p| p.link.as_deref() == new)
                    .any(|p| !marked(p))
            {
                beginning += size;
            } else {
                outside += size;
            }
        }
        out.extend(std::iter::repeat_n('*', beginning));
        if new.is_some() && old != new {
            out.push('[');
        }
        out.extend(std::iter::repeat_n('*', outside));
        if old != new
            && let Some(url) = old
        {
            out.push(')');
            for c in url.chars().rev() {
                out.push(c);
                if matches!(c, '(' | ')' | '\\') {
                    out.push('\\');
                }
            }
            out.extend(['(', ']']);
        }
        out.extend(std::iter::repeat_n('*', ending));
        let Some(piece) = left else { break };
        if let Some(who) = &piece.mention {
            out.extend(format!("@[{}:{}]", who.mention, who.id).chars().rev());
            continue;
        }
        let mut letters = piece.text.chars().rev().peekable();
        let gap = |c: Option<char>| c.is_none_or(|c| SPACE.contains(&c));
        let mut next = right.map(|p| p.text.chars().next().unwrap_or('@'));
        while let Some(c) = letters.next() {
            let written = out.last().copied();
            let escape = match c {
                '\\' => written.is_some_and(sign),
                '[' => old.is_some(),
                ']' => old.is_some() || written == Some('('),
                '@' if written == Some('[') => line::mention(
                    &std::iter::once('@')
                        .chain(out.iter().rev().copied().take(48))
                        .collect::<String>(),
                )
                .is_some(),
                '*' => {
                    let prior = letters.peek().copied().or_else(|| {
                        at.checked_sub(2)
                            .map(|i| line[i].text.chars().next_back().unwrap_or('@'))
                    });
                    piece.bold || piece.italic || piece.link.is_some() || !gap(prior) || !gap(next)
                }
                _ => false,
            };
            out.push(c);
            if escape {
                out.push('\\');
            }
            next = Some(c);
        }
    }
    out.into_iter().rev().collect()
}
