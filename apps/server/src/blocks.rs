//! The blocks of a workspace: external apps, what changed, and how each member arranged them.
mod changes;
mod external;
mod http;
mod layouts;
mod records;

pub use external::AddBlock;
pub use layouts::{ArrangeBlocks, Arrangement};
pub use records::{
    Block, BlockChange, Effect, Folder, Glyph, Layout, LayoutEntry, Paint, Point, WorkspaceName,
};

pub(crate) use self::{
    http::routes,
    // For the name of a workspace, which has its place in the same history.
    records::{few, points},
};

/// For the race test, which writes as people do.
#[cfg(test)]
pub(crate) use self::{
    external::{add, edit, remove, share},
    layouts::arrange,
};
