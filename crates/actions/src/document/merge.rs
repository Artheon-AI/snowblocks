//! Align each writer's lines with their common starting text. An edit is about one
//! original line, while an insertion is about the gap before it (or after the last).
use imara_diff::{Algorithm, Diff, InternedInput};

#[derive(Debug)]
pub struct Conflict {
    /// Its place in the merged text.
    pub line: usize,
    /// Its place in the text of the later writer. Another line there can say the same.
    pub want_line: usize,
    pub saw: String,
    pub saved: Option<String>,
    pub want: Option<String>,
}

/// An item's number depends on its neighbours. Only its words count.
fn key(line: &str) -> (bool, &str) {
    let tail = line.trim_start_matches(|c: char| c.is_ascii_digit());
    if matches!(line.len() - tail.len(), 1..=2) && (tail == "." || tail.starts_with(". ")) {
        (true, tail)
    } else {
        (false, line)
    }
}

#[derive(Default)]
struct Change<'a> {
    added: &'a [&'a str],
    // None removes this line.
    says: Option<&'a str>,
}

fn changes<'a>(base: &[&'a str], other: &'a [&'a str]) -> Vec<Change<'a>> {
    let mut input = InternedInput::default();
    input.update_before(base.iter().copied().map(key));
    input.update_after(other.iter().copied().map(key));
    let mut changes: Vec<_> = base
        .iter()
        .map(|line| Change {
            says: Some(*line),
            added: &[],
        })
        .collect();
    changes.push(Change::default());
    for hunk in Diff::compute(Algorithm::Histogram, &input).hunks() {
        let start = hunk.before.start as usize;
        let end = hunk.before.end as usize;
        let mut lines = other[hunk.after.start as usize..hunk.after.end as usize].iter();
        for change in &mut changes[start..end] {
            change.says = lines.next().copied();
        }
        changes[end].added = lines.as_slice();
    }
    changes
}

/// Merge three texts in written form. A conflict keeps what was saved first.
/// Both places count nonempty lines, so tidying block separators cannot move them.
pub fn merge(saw: &str, saved: &str, want: &str) -> (String, Vec<Conflict>) {
    let base: Vec<_> = saw.lines().collect();
    let first: Vec<_> = saved.lines().collect();
    let next: Vec<_> = want.lines().collect();
    let mut conflicts = Vec::new();
    let mut result = Vec::new();
    let (mut line, mut want_line) = (0, 0);
    for (at, (a, b)) in changes(&base, &first)
        .into_iter()
        .zip(changes(&base, &next))
        .enumerate()
    {
        let equal = a
            .added
            .iter()
            .copied()
            .map(key)
            .eq(b.added.iter().copied().map(key));
        let more = if equal { &[][..] } else { b.added };
        for &added in a.added.iter().chain(more) {
            result.push(added);
            line += usize::from(!added.is_empty());
        }
        want_line += b.added.iter().filter(|line| !line.is_empty()).count();
        let Some(&was) = base.get(at) else { break };
        let chosen = if a.says == Some(was) {
            b.says
        } else {
            if b.says != Some(was) && a.says.map(key) != b.says.map(key) {
                conflicts.push(Conflict {
                    line,
                    want_line,
                    saw: was.into(),
                    saved: a.says.map(str::to_owned),
                    want: b.says.map(str::to_owned),
                });
            }
            a.says
        };
        want_line += usize::from(b.says.is_some_and(|line| !line.is_empty()));
        if let Some(text) = chosen {
            result.push(text);
            line += usize::from(!text.is_empty());
        }
    }
    (super::write(&super::read(&result.join("\n"))), conflicts)
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn additions_at_one_place_follow_save_order_and_lists_get_new_numbers() {
        for (base, first, next, expected) in [
            ("", "first", "next", "first\nnext"),
            ("a\nb", "a\nfirst\nb", "a\nnext\nb", "a\nfirst\nnext\nb"),
            ("a", "a\nb", "a\nb", "a\nb"),
            ("a\nb", "a\nB", "a\nB", "a\nB"),
            (
                "1. a\n2. b",
                "1. new\n2. a\n3. b",
                "1. a\n2. B",
                "1. new\n2. a\n3. B",
            ),
            ("a\nb\nc", "b\nc", "a\nb\nC", "b\nC"),
        ] {
            let (merged, disputed) = merge(base, first, next);
            assert!(disputed.is_empty(), "{disputed:?}");
            assert_eq!(merged, expected);
        }
    }

    /// The page has a copy of this for its own tests, which has to say the same. See
    /// `apps/web/test/native-blocks/notes/server.ts`.
    #[test]
    fn merges_the_shared_examples() {
        #[derive(Debug, PartialEq, serde::Deserialize)]
        struct Example {
            texts: [String; 3],
            text: String,
            conflicts: Vec<Kept>,
        }
        #[derive(Debug, PartialEq, serde::Deserialize)]
        struct Kept {
            line: usize,
            want_line: usize,
            saw: String,
            saved: Option<String>,
            want: Option<String>,
        }
        let examples: Vec<Example> =
            serde_json::from_str(include_str!("../note/merges.json")).unwrap();
        for one in examples {
            let [saw, saved, want] = &one.texts;
            let (text, conflicts) = merge(saw, saved, want);
            let conflicts = conflicts.into_iter().map(|kept| Kept {
                line: kept.line,
                want_line: kept.want_line,
                saw: kept.saw,
                saved: kept.saved,
                want: kept.want,
            });
            assert_eq!(
                (text, conflicts.collect::<Vec<_>>()),
                (one.text, one.conflicts),
                "{:?}",
                one.texts
            );
        }
    }

    #[test]
    fn deleting_a_line_that_the_other_changed_needs_a_choice() {
        let (merged, disputed) = merge("a\nb\nc", "a\nc", "A\nB\nc");
        assert_eq!(merged, "A\nc");
        assert_eq!(disputed[0].line, 1);
        assert_eq!(disputed[0].saved, None);
        assert_eq!(disputed[0].want.as_deref(), Some("B"));
    }

    #[test]
    fn pairs_of_changes_keep_both_writers_words() {
        let lines: Vec<_> = (0..32).map(|i| format!("line {i}")).collect();
        let base = lines.join("\n");
        for a in 0..lines.len() {
            for b in 0..lines.len() {
                let mut first = lines.clone();
                first[a] = "first".into();
                let mut second = lines.clone();
                second[b] = "second".into();
                let (text, conflicts) = merge(&base, &first.join("\n"), &second.join("\n"));
                if a == b {
                    let [both] = conflicts.as_slice() else {
                        panic!("{conflicts:?}")
                    };
                    assert_eq!((both.line, both.want_line), (a, a));
                    assert_eq!(both.saw, lines[a]);
                    assert_eq!(both.saved.as_deref(), Some("first"));
                    assert_eq!(both.want.as_deref(), Some("second"));
                } else {
                    assert!(conflicts.is_empty());
                    first[b] = "second".into();
                }
                assert_eq!(text, first.join("\n"));
            }
        }
    }
}
