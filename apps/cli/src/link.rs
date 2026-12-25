//! What a person is told about a link that hands someone access. `crates/actions` makes them.
use crate::text::Text;

/// Whether nobody else can open it.
pub(crate) fn is_local(link: &str) -> bool {
    link.split_once("://").is_some_and(|(scheme, rest)| {
        let authority = rest.split('/').next().unwrap_or_default();
        snowblocks_local::is_local_authority(scheme, authority)
    })
}

/// Say so if nobody else can open it.
pub(crate) fn for_whom(made: Text, link: &str) -> Text {
    if is_local(link) {
        made.line("Only this machine can open it, because the instance has no other address.")
    } else {
        made
    }
}
