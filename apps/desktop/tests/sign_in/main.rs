#![expect(
    clippy::expect_used,
    reason = "integration test helper functions fail fast via expect"
)]
//! A person signs in through their browser. These checks play the browser and
//! the instance, and watch what the native host accepts, sends and keeps.

mod connections;
mod desk;
mod forwarded;
mod signing_in;
mod slow;
mod versions;
