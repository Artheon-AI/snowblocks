//! The browser of this machine, and `open`, which opens the instance in it.
use std::process::{Command, Stdio};

use clap::Command as Words;
use serde_json::{Value, json};

use crate::app::App;
use crate::outcome::Outcome;
use crate::output::Here;
use crate::text::Text;

pub(crate) const NAME: &str = "open";

pub(crate) fn command() -> Words {
    Words::new(NAME)
        .about("Opens the instance in your browser, or gives its address where there is none.")
}

/// It sends nothing to the instance.
pub(crate) fn run(app: &App<'_>) -> Outcome {
    let address = app.page();
    let opened = has_browser() && open_link(&address);
    Outcome::Done(json!({ "address": address, "opened": opened }))
}

pub(crate) fn opened(answer: &Value, _: &Here) -> Text {
    let text = if answer["opened"] == true {
        Text::done("Opened Snowblocks in your browser")
    } else {
        Text::default().line("There is no browser here. Open this address on any device:")
    };
    text.address(answer["address"].as_str().unwrap_or_default())
}

/// Whoever comes through SSH sits at another machine, unless their editor passes links on.
pub(crate) fn has_browser() -> bool {
    let set = |name| std::env::var_os(name).is_some_and(|value| !value.is_empty());
    set("BROWSER")
        || (!set("SSH_CONNECTION")
            && !set("SSH_TTY")
            && (cfg!(target_os = "macos") || set("DISPLAY") || set("WAYLAND_DISPLAY")))
}

pub(crate) fn open_link(link: &str) -> bool {
    let Some(browser) = std::env::var_os("BROWSER").filter(|value| !value.is_empty()) else {
        return open::that_detached(link).is_ok();
    };
    let quiet = Stdio::null;
    let started = Command::new(browser)
        .arg(link)
        .stdin(quiet())
        .stdout(quiet())
        .stderr(quiet())
        .spawn();
    started.is_ok()
}
