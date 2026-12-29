//! What a deal is worth in the currency of its workspace. This is the only place that says it, and
//! every sum asks here: `records` adds up the deals that fit a list, whichever that is, such as those
//! of a stage, of a company or of a filter. `docs/adr/0022-money-and-rates.md` has the rules.
use crate::records::{Description, Elsewhere, Type, Worth};

/// A deal in another currency has no rate yet, so nobody can say what it is worth.
const ONE: &str =
    "CASE WHEN r.currency = (SELECT w.currency FROM workspaces w WHERE w.id = $1) THEN r.total END";

pub(super) const WORTH: Worth = Worth {
    joins: &["JOIN record_options o ON o.workspace_id = r.workspace_id AND o.id = r.stage"],
    one: ONE,
    chance: "o.chance",
    lacks_rate: "r.currency <> (SELECT w.currency FROM workspaces w WHERE w.id = $1)",
};

/// A list compares and sorts deals by what they are worth, and not by numbers of two currencies.
pub(super) const VALUE: Description = Description::new(
    "value",
    "Value",
    Type::Money {
        currencies: Vec::new(),
    },
)
.elsewhere(Elsewhere {
    order: Some(ONE),
    ..Elsewhere::value("r.total")
});
