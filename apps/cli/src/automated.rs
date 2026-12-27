//! Whether a program works in this terminal, and which agent it is. Each says so itself in the
//! environment of what it starts.

/// The agents that set a variable of their own, with their names.
const AGENTS: [(&str, &str); 6] = [
    ("CLAUDECODE", "Claude Code"),
    ("CODEX_SANDBOX", "Codex"),
    ("CODEX_THREAD_ID", "Codex"),
    ("CURSOR_AGENT", "Cursor"),
    ("GEMINI_CLI", "Gemini CLI"),
    ("OPENCODE", "OpenCode"),
];
/// Any other agent sets one of these, some of them to its name.
const ANY_AGENT: [&str; 2] = ["AI_AGENT", "AGENT"];
/// A script that no agent started. A person let it run, so what it does is theirs.
const SCRIPT: &str = "CI";

fn set(name: &str) -> Option<String> {
    let value = std::env::var_os(name)?.to_string_lossy().into_owned();
    (!value.is_empty()).then_some(value)
}

/// Whether no person reads what is said here, also in a terminal.
pub(crate) fn is_automated() -> bool {
    set(SCRIPT).is_some() || agent().is_some()
}

/// The agent that runs this command, as the history of a record names it.
pub(crate) fn agent() -> Option<String> {
    agent_in(set)
}

fn agent_in(set: impl Fn(&str) -> Option<String>) -> Option<String> {
    let mut known = AGENTS.into_iter();
    if let Some((_, name)) = known.find(|(variable, _)| set(variable).is_some()) {
        return Some(name.to_owned());
    }
    let said = ANY_AGENT.into_iter().find_map(set)?;
    // Some only say that there is one, such as with 1.
    let is_name = said.chars().any(char::is_alphabetic)
        && !said.eq_ignore_ascii_case("true")
        && !said.chars().any(char::is_control)
        && said.trim().chars().count() <= 100;
    Some(if is_name {
        said.trim().to_owned()
    } else {
        "An agent".to_owned()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_agent_has_the_name_that_people_know() {
        for (variable, value, name) in [
            ("CLAUDECODE", "1", Some("Claude Code")),
            ("CODEX_THREAD_ID", "7f", Some("Codex")),
            ("AI_AGENT", "helper", Some("helper")),
            ("AGENT", "1", Some("An agent")),
            ("AGENT", "true", Some("An agent")),
            ("AGENT", "a\nb", Some("An agent")),
            ("CI", "1", None),
            ("HOME", "/", None),
        ] {
            let found = agent_in(|wanted| (wanted == variable).then(|| value.to_owned()));
            assert_eq!(found.as_deref(), name, "{variable}={value}");
        }
    }
}
