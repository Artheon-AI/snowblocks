//! What a team can change about the choices of a deal: its stages with their chance and their days,
//! why it was lost, its types and the roles of its contacts. What holds for the options of any list
//! is in `src/records/options.rs`.
use sqlx::PgConnection;
use uuid::Uuid;

use crate::platform::Failure;
use crate::records::{Choice, List, Pending};

const CHANCE: &str = "chance";
const MOST_DAYS: &str = "most_days";
/// A board with more open stages than this shows nobody anything.
const MOST_OPEN: usize = 20;
const MOST: usize = 50;

pub(super) const LISTS: &[&dyn List] = &[
    &Stages,
    &Plain {
        name: "lost_because",
        // Nobody could lose a deal without one.
        least: 1,
    },
    &Plain {
        name: "type",
        least: 0,
    },
    &Plain {
        name: "role",
        least: 0,
    },
];

/// The open ones stand in the order in which a deal goes through them. Won and Lost come behind them
/// and stay what they are, whatever a team calls them.
struct Stages;

impl List for Stages {
    fn name(&self) -> &'static str {
        "stage"
    }

    fn settle(
        &self,
        others: &[&Choice],
        before: Option<&Choice>,
        after: &mut Choice,
    ) -> Result<(), Failure> {
        if let Some(before) = before.filter(|before| before.means.is_some()) {
            let same = after.colour == before.colour && after.numbers == before.numbers;
            return same.then_some(()).ok_or(Failure::OptionFixed);
        }
        let open: Vec<_> = others.iter().filter(|one| one.means.is_none()).collect();
        if before.is_none() {
            if open.len() >= MOST_OPEN {
                return Err(Failure::OptionLimit { most: MOST_OPEN });
            }
            if !after.numbers.contains_key(CHANCE) {
                let last = open.last().and_then(|one| one.numbers.get(CHANCE));
                let halfway = last.copied().unwrap_or_default().midpoint(100);
                after.numbers.insert(CHANCE.to_owned(), halfway);
            }
        }
        let fits = after.numbers.iter().all(|(name, value)| match &**name {
            CHANCE => (0..=100).contains(value),
            MOST_DAYS => (1..=9999).contains(value),
            _ => false,
        });
        (fits && after.numbers.contains_key(CHANCE))
            .then_some(())
            .ok_or(Failure::InvalidRequest)
    }

    fn can_follow(&self, before: Option<&Choice>) -> bool {
        before.is_none_or(|before| before.means.is_none())
    }

    fn may_move(&self, option: &Choice) -> bool {
        option.means.is_none()
    }

    fn may_go(&self, others: &[&Choice], option: &Choice) -> Result<(), Failure> {
        if option.means.is_some() {
            Err(Failure::OptionFixed)
        } else if others.iter().all(|one| one.means.is_some()) {
            Err(Failure::LastOption)
        } else {
            Ok(())
        }
    }

    /// No deal is won or lost because a stage goes.
    fn takes(&self, option: &Choice) -> bool {
        option.means.is_none()
    }

    /// The one before it, so that what is expected in all does not become too high.
    fn instead<'a>(&self, others: &[&'a Choice], at: usize) -> Option<&'a Choice> {
        let open = |one: &&Choice| self.takes(one);
        let before = others.iter().take(at).copied().rfind(open);
        before.or_else(|| others.iter().skip(at).copied().find(open))
    }

    fn write<'a>(
        &'a self,
        db: &'a mut PgConnection,
        workspace: Uuid,
        option: &'a Choice,
    ) -> Pending<'a, ()> {
        Box::pin(async move {
            let number = |name| option.numbers.get(name).copied();
            sqlx::query!(
                "UPDATE record_options SET chance = $3::bigint, most_days = $4::bigint
                WHERE workspace_id = $1 AND id = $2",
                workspace,
                option.id,
                number(CHANCE),
                number(MOST_DAYS),
            )
            .execute(db)
            .await?;
            Ok(())
        })
    }
}

/// A list of names and colours.
struct Plain {
    name: &'static str,
    /// So many always stay.
    least: usize,
}

impl List for Plain {
    fn name(&self) -> &'static str {
        self.name
    }

    fn settle(
        &self,
        others: &[&Choice],
        before: Option<&Choice>,
        after: &mut Choice,
    ) -> Result<(), Failure> {
        if !after.numbers.is_empty() {
            return Err(Failure::InvalidRequest);
        }
        if before.is_none() && others.len() >= MOST {
            return Err(Failure::OptionLimit { most: MOST });
        }
        Ok(())
    }

    fn may_go(&self, others: &[&Choice], _option: &Choice) -> Result<(), Failure> {
        (others.len() >= self.least)
            .then_some(())
            .ok_or(Failure::LastOption)
    }
}

/// The deals that say this option, also those in the trash. Each part has an index.
pub(super) async fn having(
    db: &mut PgConnection,
    workspace: Uuid,
    list: &str,
    option: Uuid,
) -> Result<Vec<Uuid>, Failure> {
    let ids = sqlx::query_scalar!(
        r#"SELECT DISTINCT found.id AS "id!" FROM (
            SELECT id FROM deals WHERE $2 = 'stage' AND workspace_id = $1 AND stage = $3
            UNION ALL
            SELECT id FROM deals WHERE $2 = 'lost_because' AND workspace_id = $1
                AND lost_because = $3
            UNION ALL
            SELECT id FROM deals WHERE $2 = 'type' AND workspace_id = $1 AND type = $3
            UNION ALL
            SELECT deal_id FROM deal_contacts WHERE $2 = 'role' AND workspace_id = $1 AND role = $3
        ) found (id) ORDER BY 1"#,
        workspace,
        list,
        option,
    )
    .fetch_all(db)
    .await?;
    Ok(ids)
}
