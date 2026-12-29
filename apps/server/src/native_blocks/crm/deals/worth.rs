//! What a deal is worth in the currency of its workspace. This is the only place that says it, and
//! every sum asks here: `records` adds up the deals that fit a list, whichever that is, such as those
//! of a stage, of a company or of a filter. `docs/adr/0022-money-and-rates.md` has the rules.
use crate::records::{Description, Elsewhere, Type, Worth};

/// A deal that closed keeps its rate, and the factor leads on to the currency that the workspace has
/// now. An open one follows the rate that counts today. Nobody can say what one without a rate is
/// worth. Each list of rates and the chances of the stages are read once, however many
/// deals there are.
macro_rules! one {
    () => {
        "round(r.total * CASE
    WHEN r.rate IS NOT NULL THEN r.rate * ((SELECT jsonb_object_agg(f.currency, f.factor)
        FROM factors_of($1) f)->>r.rate_to)::numeric
    WHEN r.closed IS NULL THEN ((SELECT jsonb_object_agg(q.currency, q.rate)
        FROM rates_of($1) q)->>r.currency)::numeric END, 2)"
    };
}
macro_rules! chance {
    () => {
        "((SELECT jsonb_object_agg(o.id, o.chance) FROM record_options o
        WHERE o.workspace_id = $1 AND o.list = 'stage')->>r.stage::text)::numeric"
    };
}
const ONE: &str = one!();
/// Nothing is expected of a deal that is lost, so it says nothing there.
const LIKELY: &str = concat!("nullif(round(", one!(), " * ", chance!(), " / 100, 2), 0)");

pub(super) const WORTH: Worth = Worth {
    one: ONE,
    chance: chance!(),
    valued: "r.currency IS NOT NULL",
    expected: &EXPECTED,
};

/// What a deal is worth times the chance that it comes. An answer works it out, see `Worth`.
pub(super) const EXPECTED: Description = Description::new(
    "expected_value",
    "Expected value",
    Type::Money {
        currencies: Vec::new(),
    },
)
.follows()
.elsewhere(Elsewhere {
    order: Some(LIKELY),
    ..Elsewhere::value(LIKELY)
});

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
