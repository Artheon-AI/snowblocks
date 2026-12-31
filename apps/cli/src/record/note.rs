use crate::terminal::{Entry, Group};
use crate::text::Text;
use snowblocks_actions::record::note as shared;

pub(crate) const GROUP: Group = Group {
    of: &shared::GROUP,
    help: "",
    commands: &[Entry::of(
        &shared::APPEND,
        "Use @PATH for a UTF-8 file, - for standard input or @@ for a literal @.\n\nExample:\n  NAME note append \"A visit\" @minutes.md",
        &["note", "text"],
        |answer, _| {
            Text::done(&format!(
                "Added to the note (version {}).",
                answer["record"]["version"]
            ))
        },
    )],
};
