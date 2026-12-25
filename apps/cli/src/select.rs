//! A question with a few answers, one of which is chosen with the arrow keys.
use std::io::{self, Read, Write};

use crate::ask::{Unseen, answer};
use crate::output;
use crate::text::{Row, Text};

/// Ask, and give the place of the answer. The one at `chosen` is marked at first. None if whoever
/// is asked ends the input.
pub(crate) fn select(question: &str, answers: &[&str], mut chosen: usize) -> Option<usize> {
    if !output::can_move(&io::stderr()) {
        return by_number(question, answers);
    }
    let keys = Unseen::keys().ok()?;
    output::ask(&Text::default().line(question));
    let mut out = io::stderr();
    write!(out, "{}", shown(answers, chosen)).ok()?;
    loop {
        match key(&mut io::stdin().lock())? {
            Key::Up => chosen = chosen.saturating_sub(1),
            Key::Down => chosen = (chosen + 1).min(answers.len() - 1),
            Key::Number(number) if number < answers.len() => chosen = number,
            Key::Enter => break,
            Key::Number(_) | Key::Other => continue,
        }
        // Back to the first answer, and over all of them.
        write!(out, "\u{1b}[{}A{}", answers.len(), shown(answers, chosen)).ok()?;
        out.flush().ok()?;
    }
    drop(keys);
    Some(chosen)
}

fn shown(answers: &[&str], chosen: usize) -> String {
    let line = |(at, answer): (usize, &&str)| {
        let mark = if at == chosen { ">" } else { " " };
        format!("\r  {mark} {answer}\u{1b}[K\n")
    };
    answers.iter().enumerate().map(line).collect()
}

#[derive(Debug, PartialEq, Eq)]
enum Key {
    Up,
    Down,
    Enter,
    /// From zero.
    Number(usize),
    Other,
}

/// The next key, or none at the end of the input.
fn key(input: &mut impl Read) -> Option<Key> {
    let mut next = || {
        let mut byte = [0];
        input.read_exact(&mut byte).ok().map(|()| byte[0])
    };
    Some(match next()? {
        b'\r' | b'\n' => Key::Enter,
        // What Ctrl-D is while each key counts by itself.
        4 => return None,
        b'k' => Key::Up,
        b'j' => Key::Down,
        number @ b'1'..=b'9' => Key::Number(usize::from(number - b'1')),
        // An arrow is one of two sequences, whatever the terminal is set to.
        0x1b if matches!(next()?, b'[' | b'O') => match next()? {
            b'A' => Key::Up,
            b'B' => Key::Down,
            _ => Key::Other,
        },
        _ => Key::Other,
    })
}

fn by_number(question: &str, answers: &[&str]) -> Option<usize> {
    let numbered = answers.iter().enumerate();
    let rows: Vec<_> = numbered
        .map(|(at, answer)| Row::new(&(at + 1).to_string(), answer))
        .collect();
    output::ask(&Text::default().line(question).rows(&rows));
    loop {
        let typed = answer().ok()??;
        let number = typed.trim().parse::<usize>().ok();
        if let Some(number) = number.filter(|number| (1..=answers.len()).contains(number)) {
            return Some(number - 1);
        }
        output::note_text(&Text::default().line("Type the number of an answer."));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arrows_letters_and_numbers_choose() {
        let mut typed = &b"\x1b[B\x1bOA\x1b[Cjk2x\r\x04"[..];
        let keys: Vec<_> = std::iter::from_fn(|| key(&mut typed)).collect();
        assert_eq!(
            keys,
            [
                Key::Down,
                Key::Up,
                Key::Other,
                Key::Down,
                Key::Up,
                Key::Number(1),
                Key::Other,
                Key::Enter
            ]
        );
    }
}
