//! What a deal is worth in the currency of its workspace. This is the only place that says it, and
//! every sum asks here: `records` adds up the deals that fit a list, whichever that is, such as those
//! of a stage, of a company or of a filter. `docs/adr/0022-money-and-rates.md` has the rules.
use crate::records::{Adds, Description, Elsewhere, Type, Worth};

/// A deal that closed keeps its rate, and the factor leads on to the currency that the workspace has
/// now. An open one follows the rate that counts today. Nobody can say what one without a rate is
/// worth. Each list of rates and the chances of the stages are read once, however many
/// deals there are. In the workspace currency the factor is exactly one,
/// so no lookup in the map or conversion from text is needed.
macro_rules! one {
    ($deal:literal) => {
        concat!(
            "CASE WHEN ",
            $deal,
            ".rate_to = (SELECT currency FROM workspaces WHERE id = $1) THEN CASE WHEN ",
            $deal,
            ".rate = 1 THEN ",
            $deal,
            ".total ELSE round(",
            $deal,
            ".total * ",
            $deal,
            ".rate, 2) END
    WHEN ",
            $deal,
            ".rate IS NOT NULL THEN round(",
            $deal,
            ".total * (",
            $deal,
            ".rate * ((SELECT all_factors($1))->>",
            $deal,
            ".rate_to)::numeric), 2)
    WHEN ",
            $deal,
            ".closed IS NULL THEN CASE WHEN ",
            $deal,
            ".currency = (SELECT currency FROM workspaces WHERE id = $1) THEN ",
            $deal,
            ".total ELSE round(",
            $deal,
            ".total * ((SELECT all_rates($1))->>",
            $deal,
            ".currency)::numeric, 2) END END"
        )
    };
}
macro_rules! chance {
    () => {
        "((SELECT all_chances($1))->r.stage::text)::numeric"
    };
}
const ONE: &str = one!("r");
/// Nothing is expected of a deal that is lost, so it says nothing there. Of any other one nothing is an
/// answer as well.
const LIKELY: &str = concat!(
    "CASE WHEN r.closed IS NULL OR ",
    chance!(),
    " > 0 THEN round(",
    one!("r"),
    " * ",
    chance!(),
    " / 100, 2) END"
);

pub(super) const WORTH: Worth = Worth {
    one: ONE,
    joins: " LEFT JOIN record_options probability ON probability.workspace_id = r.workspace_id
             AND probability.list = 'stage' AND probability.id = r.stage",
    chance: "probability.chance",
    valued: "r.currency IS NOT NULL",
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

/// What the open deals `d` of somebody are worth together. Each is rounded before it is added, as in
/// every other sum. One without a rate is left out, and whoever has no open deal says nothing.
macro_rules! open {
    () => {
        concat!("coalesce(sum(", one!("d"), "), 0)")
    };
}
const AMOUNT: Type = Type::Money {
    currencies: Vec::new(),
};
/// The open deals of a company. A list reads all deals once, and an answer about a few companies
/// only theirs.
pub(in crate::native_blocks::crm) const OPEN_OF_COMPANY: Description =
    Description::new("open_deals", "Open deals", AMOUNT)
        .follows()
        .elsewhere(Elsewhere {
            joins: &[concat!(
                "LEFT JOIN (SELECT d.company AS id, ",
                open!(),
                " AS worth, count(*) FILTER (WHERE d.currency IS NOT NULL AND ",
                one!("d"),
                " IS NULL) AS without_rate
                FROM deals d WHERE d.workspace_id = $1 AND d.company IS NOT NULL
                    AND d.closed IS NULL AND d.trashed_at IS NULL
                GROUP BY d.company) of_open ON of_open.id = r.id"
            )],
            of_few: Some(concat!(
                "(SELECT ",
                open!(),
                " FROM deals d WHERE d.workspace_id = $1 AND d.company = r.id
                    AND d.closed IS NULL AND d.trashed_at IS NULL HAVING count(*) > 0)"
            )),
            reads: Some("deal"),
            ..Elsewhere::value("of_open.worth")
        });
/// Under a list of companies stands what all of their open deals are worth. A deal can have several
/// contacts, so a list of those would count it more than once and says nothing.
pub(in crate::native_blocks::crm) const OF_COMPANIES: Adds = Adds {
    field: &OPEN_OF_COMPANY,
    without_rate: "of_open.without_rate",
};
/// The same of the deals that a contact is in, and not of all that their company has.
pub(in crate::native_blocks::crm) const OPEN_OF_CONTACT: Description =
    Description::new("open_deals", "Open deals", AMOUNT)
        .follows()
        .elsewhere(Elsewhere {
            joins: &[concat!(
                "LEFT JOIN (SELECT l.contact_id AS id, ",
                open!(),
                " AS worth FROM deals d JOIN deal_contacts l
                    ON l.workspace_id = d.workspace_id AND l.deal_id = d.id
                WHERE d.workspace_id = $1 AND d.closed IS NULL AND d.trashed_at IS NULL
                GROUP BY l.contact_id) of_open ON of_open.id = r.id"
            )],
            of_few: Some(concat!(
                "(SELECT ",
                open!(),
                " FROM deal_contacts l JOIN deals d
                    ON d.workspace_id = l.workspace_id AND d.id = l.deal_id
                WHERE l.workspace_id = $1 AND l.contact_id = r.id
                    AND d.closed IS NULL AND d.trashed_at IS NULL HAVING count(*) > 0)"
            )),
            reads: Some("deal"),
            ..Elsewhere::value("of_open.worth")
        });
