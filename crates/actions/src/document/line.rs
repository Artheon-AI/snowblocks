//! A link cannot nest. Bold and italic pair independently, across its brackets.
use super::{Mention, Piece, SPACE, address, sign};

pub(super) fn mention(line: &str) -> Option<(Mention, &str)> {
    let start = line.strip_prefix("@[")?;
    let at = start.get(..start.len().min(8))?.find(':')?;
    let kind = start[..at].to_ascii_lowercase();
    if !matches!(kind.as_str(), "contact" | "company" | "deal" | "member") {
        return None;
    }
    let (id, rest) = start[at + 1..].split_at_checked(36)?;
    if !id.bytes().enumerate().all(|(at, c)| {
        if matches!(at, 8 | 13 | 18 | 23) {
            c == b'-'
        } else {
            c.is_ascii_hexdigit()
        }
    }) {
        return None;
    }
    Some((
        Mention {
            mention: kind,
            id: id.to_ascii_lowercase(),
        },
        rest.strip_prefix(']')?,
    ))
}

#[derive(Default)]
struct Token {
    piece: Piece,
    stars: usize,
    paired: usize,
}

fn tokens(mut input: &str, link: Option<&str>, out: &mut Vec<Token>) {
    while let Some(c) = input.chars().next() {
        let mut token = Token::default();
        let mut letters = &input[..c.len_utf8()];
        let mut rest = &input[letters.len()..];
        if c == '\\'
            && let Some(next) = rest.chars().next().filter(|&n| sign(n))
        {
            letters = &rest[..next.len_utf8()];
            rest = &rest[letters.len()..];
        } else if c == '*' {
            rest = input.trim_start_matches('*');
            letters = &input[..input.len() - rest.len()];
            if letters.len() <= 3 {
                token.stars = letters.len();
                letters = "";
            }
        } else if link.is_none()
            && c == '@'
            && let Some((who, tail)) = mention(input)
        {
            token.piece.mention = Some(who);
            letters = "";
            rest = tail;
        } else if link.is_none()
            && c == '['
            && let Some((words, url, tail)) = address::link(input)
        {
            tokens(words, Some(&url), out);
            input = tail;
            continue;
        }
        input = rest;
        if !letters.is_empty()
            && let Some(last) = out.last_mut()
            && !last.piece.text.is_empty()
            && last.piece.link.as_deref() == link
        {
            last.piece.text.push_str(letters);
        } else {
            token.piece.text = letters.into();
            token.piece.link = link.map(str::to_owned);
            out.push(token);
        }
    }
}

fn pairs(tokens: &mut [Token], size: usize) {
    let mut open: Option<usize> = None;
    for at in 0..tokens.len() {
        if tokens[at].stars & size == 0 {
            continue;
        }
        if let Some(start) = open
            && !tokens[at - 1].piece.text.ends_with(SPACE)
        {
            tokens[start].paired |= size;
            tokens[at].paired |= size;
            open = None;
        } else if tokens
            .get(at + 1)
            .is_some_and(|next| !next.piece.text.starts_with(SPACE))
        {
            open = Some(at);
        }
    }
}

pub(super) fn read(line: &str) -> Vec<Piece> {
    let mut all = Vec::new();
    tokens(line, None, &mut all);
    pairs(&mut all, 1);
    pairs(&mut all, 2);
    let mut looks = 0;
    let mut out = Vec::new();
    for Token {
        mut piece,
        stars,
        paired,
    } in all
    {
        let outside = if looks & paired != 0 {
            looks ^ paired
        } else {
            looks
        };
        looks ^= paired;
        if stars != 0 {
            if stars == paired {
                continue;
            }
            piece.text = "*".repeat(stars - paired);
        }
        piece.bold = outside & 2 != 0;
        piece.italic = outside & 1 != 0;
        join(&mut out, piece);
    }
    tidy(out)
}

fn join(out: &mut Vec<Piece>, piece: Piece) {
    if piece.mention.is_some() {
        out.push(piece);
    } else if !piece.text.is_empty() {
        if let Some(last) = out.last_mut()
            && last.mention.is_none()
            && last.bold == piece.bold
            && last.italic == piece.italic
            && last.link == piece.link
        {
            last.text.push_str(&piece.text);
        } else {
            out.push(piece);
        }
    }
}

// Spaces between two words have only the marks common to both ends and
// every piece of space in between. Leading and trailing spaces disappear.
fn tidy(pieces: Vec<Piece>) -> Vec<Piece> {
    let mut out: Vec<Piece> = Vec::new();
    let mut spaces = Piece::default();
    for mut piece in pieces {
        let words = piece.text.trim_matches(SPACE);
        let before = piece.text.len() - piece.text.trim_start_matches(SPACE).len();
        let after = before + words.len();
        if let Some(last) = out.last() {
            if spaces.text.is_empty() {
                spaces.bold = last.bold;
                spaces.italic = last.italic;
                spaces.link.clone_from(&last.link);
            }
            spaces.bold &= piece.bold;
            spaces.italic &= piece.italic;
            if spaces.link != piece.link {
                spaces.link = None;
            }
            spaces.text.push_str(&piece.text[..before]);
        }
        if words.is_empty() && piece.mention.is_none() {
            continue;
        }
        join(&mut out, std::mem::take(&mut spaces));
        if after < piece.text.len() {
            spaces = Piece {
                text: piece.text[after..].into(),
                bold: piece.bold,
                italic: piece.italic,
                link: piece.link.clone(),
                mention: None,
            };
        }
        if before != 0 || after != piece.text.len() {
            piece.text.truncate(after);
            piece.text.drain(..before);
        }
        join(&mut out, piece);
    }
    let mut linked = Vec::new();
    for mut piece in out {
        if piece.link.is_none() {
            let mut start = 0;
            for range in address::addresses(&piece.text) {
                let mut part = |text: &str, link| {
                    join(
                        &mut linked,
                        Piece {
                            text: text.into(),
                            link,
                            bold: piece.bold,
                            italic: piece.italic,
                            mention: None,
                        },
                    );
                };
                part(&piece.text[start..range.start], None);
                let url = &piece.text[range.clone()];
                part(url, Some(url.into()));
                start = range.end;
            }
            piece.text.drain(..start);
        }
        join(&mut linked, piece);
    }
    linked
}
