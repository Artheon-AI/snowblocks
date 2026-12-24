//! The browser of this machine, and `open`, which opens the instance in it.
use std::process::{Command, Stdio};

use clap::Command as Words;
use serde_json::{Value, json};

use crate::app::App;
use crate::link::is_local;
use crate::outcome::Outcome;
use crate::output::Here;
use crate::text::Text;

pub(crate) const NAME: &str = "open";

pub(crate) fn command() -> Words {
    Words::new(NAME)
        .about("Opens the instance in your browser, or gives its address where there is none.")
}

/// For whoever came through SSH to the machine of the instance.
pub(crate) const ELSEWHERE: &str =
    "On another one, use the address that others use for this instance.";

/// It sends nothing to the instance.
pub(crate) fn run(app: &App<'_>) -> Outcome {
    let address = app.page();
    let opened = has_browser() && open_link(&address);
    Outcome::Done(json!({ "address": address, "opened": opened }))
}

pub(crate) fn opened(answer: &Value, _: &Here) -> Text {
    let address = answer["address"].as_str().unwrap_or_default();
    if answer["opened"] == true {
        return Text::done("Opened Snowblocks in your browser").address(address);
    }
    let text = Text::default();
    if is_local(address) {
        text.line("There is no browser here, and this address works only on this machine:")
            .address(address)
            .line(ELSEWHERE)
    } else {
        text.line("There is no browser here. Open this address on any device:")
            .address(address)
    }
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_is_only_for_this_machine_or_for_any() {
        let text = |address: &str| {
            let answer = json!({ "address": address, "opened": false });
            opened(&answer, &Here::default()).render(false)
        };
        let shared = text("https://blocks.example.com");
        assert!(shared.contains("on any device"), "{shared}");
        let local = text("http://127.0.0.1:3001");
        assert!(!local.contains("on any device"), "{local}");
        assert!(local.contains("only on this machine"), "{local}");
    }
}
