//! The apps each company uses, and how some of its people arranged them.
use std::collections::BTreeMap;

use snowblocks_server::api::{
    AddBlock, ArrangeBlocks, Arrangement, BlockChange, Effect, Folder, Glyph, LayoutEntry, Paint,
    Point,
};

use super::Seed;
use super::people::{OATFIELD, TIDEWELL};
use crate::meaning::once;
use crate::outcome::{Outcome, Problem};

struct App {
    by: &'static str,
    name: &'static str,
    destination: &'static str,
    paint: Paint,
    glyph: Glyph,
}

const fn app(
    by: &'static str,
    name: &'static str,
    destination: &'static str,
    paint: Paint,
    glyph: Glyph,
) -> App {
    App {
        by,
        name,
        destination,
        paint,
        glyph,
    }
}

/// In the order they were added. Only the Owner and Admins can.
#[rustfmt::skip]
const APPS: [(&str, &[App]); 2] = [
    (TIDEWELL, &[
        app("adam", "Gmail", "https://mail.google.com/", Paint::Red, Glyph::Mail),
        app("adam", "Calendar", "https://calendar.google.com/", Paint::Blue, Glyph::Calendar),
        app("adam", "Slack", "https://app.slack.com/", Paint::Violet, Glyph::Chat),
        app("adam", "HubSpot", "https://app.hubspot.com/", Paint::Orange, Glyph::Contacts),
        app("adam", "Drive", "https://drive.google.com/", Paint::Green, Glyph::Document),
        app("adam", "Stripe", "https://dashboard.stripe.com/", Paint::Violet, Glyph::Cart),
        app("adam", "Xero", "https://go.xero.com/", Paint::Teal, Glyph::Money),
        app("nora", "Linear", "https://linear.app/", Paint::Slate, Glyph::Tasks),
        app("nora", "Apollo", "https://app.apollo.io/", Paint::Amber, Glyph::Building),
        app("nora", "Meta Ads", "https://adsmanager.facebook.com/", Paint::Blue, Glyph::Megaphone),
        app("nora", "Analytics", "https://analytics.google.com/", Paint::Amber, Glyph::Chart),
        app("nora", "Handbook", "https://handbook.tidewell.example/", Paint::Pink, Glyph::Book),
    ]),
    (OATFIELD, &[
        app("oscar", "Shopify", "https://admin.shopify.com/", Paint::Green, Glyph::Cart),
        app("oscar", "Gmail", "https://mail.google.com/", Paint::Red, Glyph::Mail),
        app("oscar", "Instagram", "https://www.instagram.com/", Paint::Pink, Glyph::Megaphone),
        app("oscar", "Bakery website", "https://oatfield.example/", Paint::Amber, Glyph::Globe),
        app("oscar", "QuickBooks", "https://qbo.intuit.com/", Paint::Teal, Glyph::Money),
    ]),
];

enum Spot {
    Block(&'static str),
    Folder(&'static str, Paint, &'static [&'static str]),
}
use Spot::{Block, Folder as Group};

/// Everyone else sees the blocks in the order they were added.
const LAYOUTS: [(&str, &str, &[Spot]); 2] = [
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
        ],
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
    ),
];

pub(super) async fn fill(seed: &mut Seed<'_>) -> Result<(), Outcome> {
    // By the names of the workspace and of the block.
    let mut ids = BTreeMap::new();
    let mut last = BTreeMap::new();
    for (workspace, apps) in &APPS {
        for app in *apps {
            let add = AddBlock {
                workspace: seed.within(app.by, workspace).await?,
                operation_id: once().map_err(Outcome::NotRun)?,
                seen: vec![],
                name: app.name.to_owned(),
                destination: app.destination.to_owned(),
                paint: app.paint,
                glyph: Some(app.glyph),
            };
            let change: BlockChange = seed.call("addBlock", Some(app.by), &add).await?;
            if let Effect::Block(block) = change.effect {
                ids.insert((*workspace, app.name), block.id);
            }
            last.insert(*workspace, (change.position, change.mark));
        }
    }
    for (person, workspace, spots) in &LAYOUTS {
        let operation_id = once().map_err(Outcome::NotRun)?;
        let id = |name: &&'static str| {
            ids.get(&(*workspace, *name)).cloned().ok_or_else(|| {
                let message = format!("{workspace} has no block {name} to arrange.");
                Outcome::Unknown(Problem::new(
                    "seed_unfinished",
                    message,
                    "Correct the seed.",
                ))
            })
        };
        let mut entries = Vec::new();
        // As the app notes who last placed something.
        let mut placed = Vec::new();
        for spot in *spots {
            entries.push(match spot {
                Block(name) => LayoutEntry::Block(id(name)?),
                Group(name, paint, blocks) => {
                    let folder = Folder {
                        id: folder_id()?,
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

/// As a browser draws it for a new folder.
fn folder_id() -> Result<String, Outcome> {
    let hex = once().map_err(Outcome::NotRun)?;
    Ok(format!(
        "{}-{}-4{}-a{}-{}",
        &hex[..8],
        &hex[8..12],
        &hex[13..16],
        &hex[17..20],
        &hex[20..]
    ))
}
