//! The order of the cards on the board of deals. Each column keeps its own as one list of IDs beside
//! the deals, so a drop changes no deal. `docs/adr/0024-the-order-on-the-board.md` says why.
use std::collections::{HashMap, HashSet};

use sqlx::PgConnection;
use uuid::Uuid;

use super::deals::{Deals, STAGE};
use crate::platform::Failure;
use crate::records::{Arranged, Arranging, Board, Description, Elsewhere, Place, Type};
use crate::records::{LONGEST_TEXT, column};

/// Which day it is in the workspace.
macro_rules! today {
    () => {
        "(statement_timestamp()
            AT TIME ZONE (SELECT w.time_zone FROM workspaces w WHERE w.id = $1))::date"
    };
}

/// A column that nobody put in order: paused deals last, then the new ones of today first, then the
/// expected close, then the name. Those that somebody gave a place come after those that nobody did,
/// so a new one is seen. A paused deal keeps its place, and takes it again when the pause is over.
const ORDER: &[Description] = &[
    Description::new("paused", "Paused", Type::Count).elsewhere(Elsewhere::value(concat!(
        "(CASE WHEN r.paused_until > ",
        today!(),
        " THEN 1 ELSE 0 END)::bigint"
    ))),
    Description::new(BY_HAND, "Place", Type::Count).elsewhere(Elsewhere {
        joins: &[
            "LEFT JOIN (SELECT o.stage, l.deal, l.place FROM deal_orders o
                CROSS JOIN LATERAL unnest(o.deals) WITH ORDINALITY l (deal, place)
                WHERE o.workspace_id = $1) placed
            ON placed.deal = r.id AND placed.stage = r.stage",
        ],
        ..Elsewhere::value("coalesce(placed.place, 0)")
    }),
    Description::new("older", "Older than today", Type::Count).elsewhere(Elsewhere::value(
        concat!(
            "(CASE WHEN r.created_at >= (",
            today!(),
            ")::timestamp AT TIME ZONE (SELECT w.time_zone FROM workspaces w WHERE w.id = $1)
            THEN 0 ELSE 1 END)::bigint"
        ),
    )),
    Description::new(
        "expected_close",
        "Expected close",
        Type::Date { ahead: true },
    )
    .elsewhere(Elsewhere::day("day(r.expected_close)", "r.expected_close")),
    Description::new("name", "Name", Type::line(LONGEST_TEXT)),
];
const BY_HAND: &str = "place";

pub(super) const BOARD: Board = Board {
    field: "stage",
    order: ORDER,
    by_hand: BY_HAND,
};

/// Write the order of each column in which a card gets a place, and take out of the others whoever
/// was moved there without one: they stand on top like a new deal.
pub(super) async fn arrange(
    db: &mut PgConnection,
    workspace: Uuid,
    arranging: &Arranging<'_>,
) -> Result<Vec<Arranged>, Failure> {
    let mut places: HashMap<Uuid, Vec<(Uuid, Place)>> = HashMap::new();
    for (deal, place) in &arranging.places {
        let stage = deal.fields.get(&STAGE).and_then(|stage| stage.as_str());
        let stage = stage.and_then(|stage| stage.parse::<Uuid>().ok());
        places
            .entry(stage.ok_or(Failure::Unavailable)?)
            .or_default()
            .push((deal.id, *place));
    }
    let given: HashSet<_> = arranging.places.iter().map(|(deal, _)| deal.id).collect();
    let stage = STAGE;
    let came: Vec<(Uuid, Uuid)> = arranging
        .says(&stage)
        .filter_map(|(id, stage)| Some((stage.as_str()?.parse().ok()?, id)))
        .collect();
    let new: HashSet<_> = came.iter().map(|(_, deal)| *deal).collect();
    let moved = came.into_iter().filter(|(_, deal)| !given.contains(deal));
    let (into, moved): (Vec<_>, Vec<_>) = moved.unzip();
    if places.is_empty() && moved.is_empty() {
        return Ok(Vec::new());
    }
    let columns: Vec<_> = places.keys().copied().collect();
    if !columns.is_empty() {
        // Won and Lost have no order by hand.
        sqlx::query!(
            "INSERT INTO deal_orders (workspace_id, stage, deals)
            SELECT $1, o.id, '{}' FROM record_options o
            WHERE o.workspace_id = $1 AND o.id = ANY($2) AND o.means IS NULL ORDER BY o.id
            ON CONFLICT DO NOTHING",
            workspace,
            &columns,
        )
        .execute(&mut *db)
        .await?;
    }
    // Everybody holds them in one order, also whoever erases deals. So two drops into one column
    // wait for each other, and the second one sees what the first one did.
    let orders = sqlx::query!(
        "SELECT stage, deals FROM deal_orders o WHERE workspace_id = $1 AND (stage = ANY($2)
            OR EXISTS (SELECT FROM unnest($3::uuid[], $4::uuid[]) AS m (stage, deal)
                WHERE m.stage = o.stage AND m.deal = ANY(o.deals)))
        ORDER BY stage FOR UPDATE",
        workspace,
        &columns,
        &into,
        &moved,
    )
    .fetch_all(&mut *db)
    .await?;
    let mut arranged = Vec::new();
    for order in orders {
        let came = into.iter().zip(&moved);
        let came = came.filter_map(|(stage, deal)| (*stage == order.stage).then_some(*deal));
        let came: HashSet<_> = came.collect();
        let mut was = order.deals;
        was.retain(|deal| !came.contains(deal));
        let Some(cards) = places.get(&order.stage) else {
            write(db, workspace, order.stage, &was).await?;
            continue;
        };
        let shown = column(db, workspace, &Deals, order.stage).await?;
        let (order_now, stood) = place(&shown, cards);
        if order_now != shown {
            let left = still_wanted(db, workspace, &was, &shown).await?;
            write(
                db,
                workspace,
                order.stage,
                &keep(&order_now, &was, &left, cards),
            )
            .await?;
            arranged.extend(cards.iter().zip(stood).map(|((id, _), stood)| Arranged {
                id: *id,
                column: order.stage,
                // It stood in another column.
                stood: stood.filter(|_| !new.contains(id)),
            }));
        } else if !came.is_empty() {
            write(db, workspace, order.stage, &was).await?;
        }
    }
    Ok(arranged)
}

/// Take these out of every order, because they are erased.
pub(super) async fn forget(
    db: &mut PgConnection,
    workspace: Uuid,
    deals: &[Uuid],
) -> Result<(), Failure> {
    // Held one after the other as in a drop, or the two could wait for each other.
    let stages = sqlx::query_scalar!(
        "SELECT stage FROM deal_orders WHERE workspace_id = $1 AND deals && $2
        ORDER BY stage FOR UPDATE",
        workspace,
        deals,
    )
    .fetch_all(&mut *db)
    .await?;
    if stages.is_empty() {
        return Ok(());
    }
    sqlx::query!(
        "UPDATE deal_orders o SET deals = ARRAY(SELECT l.deal
            FROM unnest(o.deals) WITH ORDINALITY l (deal, at) WHERE l.deal <> ALL($3) ORDER BY l.at)
        WHERE o.workspace_id = $1 AND o.stage = ANY($2)",
        workspace,
        &stages,
        deals,
    )
    .execute(db)
    .await?;
    Ok(())
}

async fn write(
    db: &mut PgConnection,
    workspace: Uuid,
    stage: Uuid,
    deals: &[Uuid],
) -> Result<(), Failure> {
    sqlx::query!(
        "UPDATE deal_orders SET deals = $3 WHERE workspace_id = $1 AND stage = $2",
        workspace,
        stage,
        deals,
    )
    .execute(db)
    .await?;
    Ok(())
}

/// Those that left this column and can still come back to their place by an undo: they are in the
/// trash, or went elsewhere in the last 30 days. Without an end the list would have every deal that
/// ever was in the stage.
async fn still_wanted(
    db: &mut PgConnection,
    workspace: Uuid,
    was: &[Uuid],
    shown: &[Uuid],
) -> Result<HashSet<Uuid>, Failure> {
    let shown: HashSet<_> = shown.iter().collect();
    let left = was.iter().filter(|deal| !shown.contains(deal)).copied();
    let left: Vec<_> = left.collect();
    if left.is_empty() {
        return Ok(HashSet::new());
    }
    let left = sqlx::query_scalar!(
        "SELECT d.id FROM deals d WHERE d.workspace_id = $1 AND d.id = ANY($2)
            AND (d.trashed_at IS NOT NULL OR EXISTS (SELECT FROM deal_stays s
                WHERE s.workspace_id = $1 AND s.deal_id = d.id
                    AND s.entered_at > now() - interval '30 days'))",
        workspace,
        &left,
    )
    .fetch_all(db)
    .await?;
    Ok(left.into_iter().collect())
}

/// Put these cards into a column one after the other, each below or above another one, or on top if
/// that is not there. Gives the column, and where each of them stood in it.
fn place(shown: &[Uuid], cards: &[(Uuid, Place)]) -> (Vec<Uuid>, Vec<Option<Place>>) {
    let stood = cards.iter().map(|(card, _)| {
        let at = shown.iter().position(|one| one == card)?;
        let above = at.checked_sub(1).and_then(|at| shown.get(at));
        // The one on top goes first when several are taken back, so it needs one that stayed.
        let stays = |one: &&Uuid| cards.iter().all(|(card, _)| card != *one);
        let rest = shown.get(at + 1..).unwrap_or_default();
        let below = rest.iter().find(stays).or_else(|| rest.first());
        let below = || below.map(|one| Place::Above(*one));
        above.map(|one| Place::Below(*one)).or_else(below)
    });
    let stood = stood.collect();
    let mut column = shown.to_vec();
    for (card, place) in cards {
        let (Place::Below(other) | Place::Above(other)) = place;
        // Next to itself it stays where it is.
        if other == card {
            continue;
        }
        column.retain(|one| one != card);
        let at = column.iter().position(|one| one == other);
        let at = match place {
            Place::Below(_) => at.map(|at| at + 1),
            Place::Above(_) => at,
        };
        column.insert(at.unwrap_or(0), *card);
    }
    (column, stood)
}

/// The new list of a column, in which those that left keep their place beside the ones that stayed.
fn keep(column: &[Uuid], was: &[Uuid], left: &HashSet<Uuid>, cards: &[(Uuid, Place)]) -> Vec<Uuid> {
    let cards: HashSet<_> = cards.iter().map(|(card, _)| card).collect();
    let there: HashSet<_> = column.iter().collect();
    // Each of them goes behind the one that stood before it, or before the first one that stayed.
    let (mut behind, mut first) = (HashMap::<Uuid, Vec<Uuid>>::new(), Vec::new());
    let mut last = None;
    for deal in was {
        if there.contains(deal) {
            if !cards.contains(deal) {
                last = Some(*deal);
            }
        } else if left.contains(deal) {
            last.map_or(&mut first, |last| behind.entry(last).or_default())
                .push(*deal);
        }
    }
    let stayed = was
        .iter()
        .find(|deal| there.contains(deal) && !cards.contains(deal));
    let mut all = Vec::with_capacity(column.len() + left.len());
    if stayed.is_none() {
        all.append(&mut first);
    }
    for deal in column {
        if Some(deal) == stayed {
            all.append(&mut first);
        }
        all.push(*deal);
        all.extend(behind.remove(deal).into_iter().flatten());
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;

    const fn id(number: u128) -> Uuid {
        Uuid::from_u128(number)
    }

    fn ids(numbers: &[u128]) -> Vec<Uuid> {
        numbers.iter().copied().map(id).collect()
    }

    #[test]
    fn a_card_goes_beside_another_one_or_on_top() {
        let shown = ids(&[1, 2, 3, 4]);
        let (below, above) = (
            |other| Place::Below(id(other)),
            |other| Place::Above(id(other)),
        );
        for (cards, now) in [
            (vec![(4, below(1))], [1, 4, 2, 3]),
            (vec![(1, above(4))], [2, 3, 1, 4]),
            (vec![(4, above(1))], [4, 1, 2, 3]),
            // It is not there any more.
            (vec![(3, below(9))], [3, 1, 2, 4]),
            (vec![(3, above(9))], [3, 1, 2, 4]),
            (vec![(3, below(3))], [1, 2, 3, 4]),
            (vec![(3, below(2))], [1, 2, 3, 4]),
            // Several go together, each below the one before it.
            (vec![(1, below(4)), (3, below(1))], [2, 4, 1, 3]),
        ] {
            let cards: Vec<_> = cards.iter().map(|(card, to)| (id(*card), *to)).collect();
            assert_eq!(place(&shown, &cards).0, ids(&now), "{cards:?}");
        }
    }

    #[test]
    fn where_cards_stood_takes_a_drop_back() {
        let shown = ids(&[1, 2, 3, 4, 5]);
        for cards in [
            vec![1],
            vec![3],
            vec![5],
            vec![2, 3],
            vec![1, 2, 4],
            vec![1, 2],
            vec![1, 2, 3, 4],
        ] {
            let cards: Vec<_> = cards.into_iter().map(id).collect();
            let mut below = id(5);
            let drop = cards.iter().map(|card| {
                let to = (*card, Place::Below(below));
                below = *card;
                to
            });
            let (now, stood) = place(&shown, &drop.collect::<Vec<_>>());
            let back = cards
                .iter()
                .zip(stood)
                .map(|(card, to)| (*card, to.unwrap()));
            assert_eq!(place(&now, &back.collect::<Vec<_>>()).0, shown, "{cards:?}");
        }
    }

    #[test]
    fn whoever_left_keeps_their_place_beside_those_that_stayed() {
        let left = |numbers: &[u128]| ids(numbers).into_iter().collect::<HashSet<_>>();
        let card = |number: u128| [(id(number), Place::Below(id(0)))];
        let was = ids(&[8, 1, 2, 9, 3]);
        for (column, gone, dropped, now) in [
            // 3 was put on top.
            (vec![3, 1, 2], vec![8, 9], 3, vec![3, 8, 1, 2, 9]),
            // The one before 9 is what somebody moved.
            (vec![1, 3, 2], vec![8, 9], 2, vec![8, 1, 9, 3, 2]),
            // Nobody can bring 8 back any more.
            (vec![1, 3, 2], vec![9], 3, vec![1, 3, 2, 9]),
            // Nobody stayed.
            (vec![7], vec![8, 9], 7, vec![8, 9, 7]),
        ] {
            let all = keep(&ids(&column), &was, &left(&gone), &card(dropped));
            assert_eq!(all, ids(&now), "{column:?}");
        }
    }
}
