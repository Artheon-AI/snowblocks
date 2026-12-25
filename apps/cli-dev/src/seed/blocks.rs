//! The apps each company uses, and how some of its people arranged them.
use std::collections::BTreeMap;

use snowblocks_cli::{Outcome, Problem, new_id, once};
use snowblocks_local::catalog::Catalog;
use snowblocks_server::api::{
    AddBlock, ArrangeBlocks, Arrangement, BlockChange, Effect, Folder, Glyph, LayoutEntry, Paint,
    Point,
};

use super::Seed;
use super::people::{OATFIELD, TIDEWELL};

struct App {
    by: &'static str,
    name: &'static str,
    from: From,
    paint: Paint,
}

enum From {
    /// A ready-made app by its ID, with its own logo and address.
    Ready(&'static str),
    /// One with an address for each customer, and the part of this one.
    Part(&'static str, &'static str),
    /// Any other app, by its address and with a symbol.
    Own(&'static str, Glyph),
}
use From::{Own, Part, Ready};

const fn app(by: &'static str, name: &'static str, from: From, paint: Paint) -> App {
    App {
        by,
        name,
        from,
        paint,
    }
}

/// In the order they were added. Only the Owner and Admins can.
#[rustfmt::skip]
const APPS: [(&str, &[App]); 2] = [
    (TIDEWELL, &[
        app("adam", "Gmail", Ready("gmail"), Paint::Red),
        app("adam", "Calendar", Ready("google-calendar"), Paint::Blue),
        app("adam", "Slack", Ready("slack"), Paint::Violet),
        app("adam", "HubSpot", Ready("hubspot"), Paint::Orange),
        app("adam", "Drive", Ready("google-drive"), Paint::Green),
        app("adam", "Stripe", Ready("stripe"), Paint::Violet),
        app("adam", "Xero", Own("https://go.xero.com/", Glyph::Money), Paint::Teal),
        app("nora", "Linear", Ready("linear"), Paint::Slate),
        app("nora", "Apollo", Ready("apollo"), Paint::Amber),
        app("nora", "Meta Ads", Ready("meta-ads-manager"), Paint::Blue),
        app("nora", "Analytics", Own("https://analytics.google.com/", Glyph::Chart), Paint::Amber),
        app("nora", "Handbook", Own("https://handbook.tidewell.example/", Glyph::Book), Paint::Pink),
        app("nora", "Wiki", Ready("notion"), Paint::Slate),
        app("nora", "Client wiki", Ready("notion"), Paint::Teal),
        app("nora", "n8n", Part("n8n", "tidewell"), Paint::Pink),
    ]),
    (OATFIELD, &[
        app("oscar", "Shopify", Own("https://admin.shopify.com/", Glyph::Cart), Paint::Green),
        app("oscar", "Gmail", Ready("gmail"), Paint::Red),
        app("oscar", "Instagram", Own("https://www.instagram.com/", Glyph::Megaphone), Paint::Pink),
        app("oscar", "Bakery website", Own("https://oatfield.example/", Glyph::Globe), Paint::Amber),
        app("oscar", "QuickBooks", Own("https://qbo.intuit.com/", Glyph::Money), Paint::Teal),
    ]),
];

/// What people added only for themselves. Everyone in Tidewell has the workspace's Gmail beside it.
#[rustfmt::skip]
const PERSONAL: [(&str, &[App]); 1] = [
    (TIDEWELL, &[
        app("felix", "My Gmail", Ready("gmail"), Paint::Red),
        app("felix", "Canva", Ready("canva"), Paint::Teal),
        app("mia", "Travel", Own("https://travel.example/", Glyph::Globe), Paint::Green),
    ]),
];

/// The app that a block stands for, its address and its picture.
fn details(app: &App) -> Option<(Option<&'static str>, String, Glyph)> {
    let ready = |id| Catalog::today().app(id);
    let (id, destination) = match app.from {
        Own(destination, glyph) => return Some((None, destination.to_owned(), glyph)),
        Ready(id) => (id, ready(id)?.address.clone()?),
        Part(id, part) => (id, ready(id)?.ask.as_ref()?.address(part)?),
    };
    Some((Some(id), destination, Glyph::Logo))
}

enum Spot {
    Block(&'static str),
    Folder(&'static str, Paint, &'static [&'static str]),
}
use Spot::{Block, Folder as Group};

/// Everyone else sees the blocks in the order they were added. The last list is what someone
/// took off their rail.
const LAYOUTS: [(&str, &str, &[Spot], &[&str]); 2] = [
    (
        "adam",
        TIDEWELL,
        &[
            Block("Gmail"),
            Block("Calendar"),
            Block("Slack"),
            Group("Sales", Paint::Orange, &["HubSpot", "Apollo"]),
            Group("Marketing", Paint::Blue, &["Meta Ads", "Analytics"]),
            Group("Finance", Paint::Teal, &["Stripe", "Xero"]),
            Block("Linear"),
            Block("Drive"),
            Block("Handbook"),
            Group("Knowledge", Paint::Slate, &["Wiki", "Client wiki"]),
            Block("n8n"),
        ],
        &[],
    ),
    (
        "felix",
        TIDEWELL,
        &[
            Block("Linear"),
            Block("Slack"),
            Group(
                "Campaigns",
                Paint::Pink,
                &["Meta Ads", "Analytics", "Drive"],
            ),
        ],
        &["Stripe", "Xero"],
    ),
];

fn broken(message: String) -> Outcome {
    Outcome::Unknown(Problem::new(
        "seed_unfinished",
        message,
        "Correct the seed.",
    ))
}

pub(super) async fn fill(seed: &mut Seed<'_>) -> Result<(), Outcome> {
    // By the names of the workspace and of the block.
    let mut ids = BTreeMap::new();
    let mut last = BTreeMap::new();
    let all = APPS.iter().map(|one| (one, false));
    for ((workspace, apps), personal) in all.chain(PERSONAL.iter().map(|one| (one, true))) {
        for app in *apps {
            let (from, destination, glyph) = details(app)
                .ok_or_else(|| broken(format!("The app of {} is not in the list.", app.name)))?;
            let add = AddBlock {
                workspace: seed.within(app.by, workspace).await?,
                operation_id: once().map_err(Outcome::NotRun)?,
                seen: vec![],
                name: app.name.to_owned(),
                destination,
                app: from.map(str::to_owned),
                paint: app.paint,
                glyph: Some(glyph),
                personal,
            };
            let change: BlockChange = seed.call("addBlock", Some(app.by), &add).await?;
            if let Effect::Block(block) = change.effect {
                ids.insert((*workspace, app.name), block.id);
            }
            last.insert(*workspace, (change.position, change.mark));
        }
    }
    for (person, workspace, spots, off) in &LAYOUTS {
        let operation_id = once().map_err(Outcome::NotRun)?;
        let id = |name: &&'static str| {
            ids.get(&(*workspace, *name))
                .cloned()
                .ok_or_else(|| broken(format!("{workspace} has no block {name} to arrange.")))
        };
        let mut entries = Vec::new();
        // As the app notes who last placed something.
        let mut placed = Vec::new();
        for spot in *spots {
            entries.push(match spot {
                Block(name) => LayoutEntry::Block(id(name)?),
                Group(name, paint, blocks) => {
                    let folder = Folder {
                        id: new_id().map_err(Outcome::NotRun)?,
                        name: (*name).to_owned(),
                        paint: Some(*paint),
                        blocks: blocks.iter().map(id).collect::<Result<_, _>>()?,
                    };
                    placed.push(folder.id.clone());
                    placed.extend(folder.blocks.iter().cloned());
                    LayoutEntry::Folder(folder)
                }
            });
        }
        let off = off.iter().map(id).collect::<Result<Vec<_>, _>>()?;
        placed.extend(off.iter().cloned());
        let point = last.get(workspace).map(|(position, mark)| Point {
            position: *position,
            mark: mark.clone(),
        });
        let arrange = ArrangeBlocks {
            workspace: seed.within(person, workspace).await?,
            seen: point.into_iter().collect(),
            version: 0,
            layout: Arrangement {
                entries,
                off,
                changed: placed
                    .into_iter()
                    .map(|id| (id, operation_id.clone()))
                    .collect(),
            },
            operation_id,
        };
        let _: BlockChange = seed.call("arrangeBlocks", Some(person), &arrange).await?;
    }
    Ok(())
}
