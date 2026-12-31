//! Links with labels, and addresses that link to themselves.
use super::{SPACE, sign};
use std::ops::Range;

const LONGEST: usize = 2000;
fn gap(c: char) -> bool {
    matches!(
        c,
        '\0'..=' ' | '\u{7f}' | '\u{85}' | '\u{a0}' | '\u{1680}' | '\u{2000}'..='\u{200a}'
            | '\u{2028}' | '\u{2029}' | '\u{202f}' | '\u{205f}' | '\u{3000}' | '\u{feff}'
    )
}

fn prefix(text: &str, start: &str) -> bool {
    text.get(..start.len())
        .is_some_and(|s| s.eq_ignore_ascii_case(start))
}

fn address(raw: &str) -> Option<String> {
    if raw.contains(gap) || raw.chars().count() > LONGEST {
        return None;
    }
    if ["http://", "https://", "mailto:", "tel:"]
        .iter()
        .any(|s| prefix(raw, s) && raw.len() > s.len())
    {
        return Some(raw.into());
    }
    let at = raw.find(['/', ':', '?', '#']).unwrap_or(raw.len());
    let (host, tail) = raw.split_at(at);
    if !host.contains('.')
        || host.split('.').any(str::is_empty)
        || host
            .chars()
            .any(|c| c.is_ascii() && !c.is_ascii_alphanumeric() && !matches!(c, '-' | '.'))
    {
        return None;
    }
    if let Some(port) = tail.strip_prefix(':') {
        let port = port.split(['/', '?', '#']).next()?;
        if port.is_empty() || !port.bytes().all(|n| n.is_ascii_digit()) {
            return None;
        }
    }
    let link = format!("https://{raw}");
    (link.chars().count() <= LONGEST).then_some(link)
}

/// Label, checked destination and remaining letters.
pub(super) fn link(line: &str) -> Option<(&str, String, &str)> {
    let line = line.strip_prefix('[')?;
    let mut chars = line.char_indices().peekable();
    let mut words = false;
    let end = loop {
        let (at, c) = chars.next()?;
        match c {
            '[' => return None,
            ']' => break at,
            '\\' if chars.next_if(|&(_, c)| sign(c)).is_some() => words = true,
            _ if !SPACE.contains(&c) && c != '*' => words = true,
            _ => {}
        }
    };
    if !words {
        return None;
    }
    let rest = line[end + 1..].strip_prefix('(')?;
    let mut depth = 0;
    let mut chars = rest.char_indices().peekable();
    let mut raw = String::new();
    for _ in 0..=LONGEST {
        let (at, c) = chars.next()?;
        match c {
            ')' if depth == 0 => return Some((&line[..end], address(&raw)?, &rest[at + 1..])),
            '(' if depth == 32 => return None,
            '(' => depth += 1,
            ')' => depth -= 1,
            '\\' => {
                if let Some((_, escaped)) = chars.next_if(|&(_, c)| matches!(c, '(' | ')' | '\\')) {
                    raw.push(escaped);
                    continue;
                }
            }
            _ if gap(c) => return None,
            _ => {}
        }
        raw.push(c);
    }
    None
}

pub(super) fn addresses(text: &str) -> Vec<Range<usize>> {
    let mut found = Vec::new();
    let mut skip = 0;
    for (from, _) in text.match_indices(['h', 'H']) {
        if from < skip
            || from > 0
                && (text.as_bytes()[from - 1].is_ascii_alphanumeric()
                    || text.as_bytes()[from - 1] == b'_')
        {
            continue;
        }
        let rest = &text[from..];
        let Some(scheme) = ["https://", "http://"]
            .into_iter()
            .find(|s| prefix(rest, s))
        else {
            continue;
        };
        let ends = |c| gap(c) || "<>\"[]\\\x60|".contains(c);
        let mut link = &rest[..rest.find(ends).unwrap_or(rest.len())];
        let mut extra = link
            .matches(')')
            .count()
            .saturating_sub(link.matches('(').count());
        while let Some(last) = link.chars().next_back() {
            if extra > 0 && last == ')' {
                extra -= 1;
            } else if !".,;:!?".contains(last) {
                break;
            }
            link = &link[..link.len() - 1];
        }
        skip = from + link.len();
        if link.len() > scheme.len() && link.chars().count() <= LONGEST {
            found.push(from..skip);
        }
    }
    found
}
