//! The blocks of a workspace: external apps, what changed, and how each member arranged them.
mod changes;
mod external;
mod http;
mod layouts;
mod records;

pub(crate) use self::http::routes;
