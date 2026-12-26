//! What a person is told about a link that hands someone access. `crates/actions` makes them.
pub(crate) use snowblocks_actions::link::is_local;

use crate::text::Text;

/// Say so if nobody else can open it.
pub(crate) fn for_whom(made: Text, link: &str) -> Text {
    if is_local(link) {
        made.line("Only this machine can open it, because the instance has no other address.")
    } else {
        made
    }
}
