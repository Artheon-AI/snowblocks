//! The group `agent`: the programs that someone allowed to work for them, such as Claude Code.
//!
//! Connecting one is not here, because the program begins it and a browser allows it.
use serde_json::{Value, json};

use crate::action::{Action, Argument, Effect, Group, Need, Run};
use crate::lookup::one;
use crate::outcome::{Outcome, Problem};
use crate::text;
use crate::words::time;
use crate::work::Work;

/// So much of an ID is enough to name one.
const SHORT: usize = 8;

pub const GROUP: Group = Group {
    name: "agent",
    about: "Lists and disconnects the agents that work for you.",
    actions: &[LIST, DISCONNECT],
    refusals: &[],
};

pub const LIST: Action = Action {
    name: "list",
    about: "Lists the agents that work for you here, such as Claude Code or Codex.",
    more: "Nobody else sees them, and you never see those of someone else. An agent that asks for \
           this finds itself as the current one. You connect one with the address of the instance \
           and /mcp at its end. Settings, Agents in the app has the command.",
    arguments: &[],
    in_workspace: false,
    operations: &["listAgents"],
    effect: Effect::Reads,
    who: "Everyone sees only their own agents.",
    look: None,
    run: Run::Everywhere(|work| Box::pin(list(work))),
};

pub const DISCONNECT: Action = Action {
    name: "disconnect",
    about: "Disconnects an agent, which can do nothing here from then on.",
    more: "What it did stays. It can come back only if you connect it again. An agent can also \
           disconnect itself, and hears nothing here after that.",
    arguments: &[Argument::text(
        "agent",
        "AGENT",
        "Its name, its ID or the first 8 characters of it",
    )
    .needed(Need::Required)],
    in_workspace: false,
    operations: &["disconnectAgent"],
    effect: Effect::Removes,
    who: "Everyone disconnects only their own agents.",
    look: Some("agent list"),
    run: Run::Everywhere(|work| Box::pin(disconnect(work))),
};

async fn list(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let agents = work.call("listAgents", json!({})).await?;
    Ok(json!({ "agents": agents }))
}

async fn disconnect(work: &mut Work<'_>) -> Result<Value, Outcome> {
    let agents = work.look("listAgents", json!({})).await?;
    let known = agents.as_array().map_or(&[][..], Vec::as_slice);
    let found = find(known, work.text("agent").unwrap_or_default())?;
    work.call("disconnectAgent", json!({ "agent_id": found["id"] }))
        .await?;
    Ok(json!({ "disconnected": found }))
}

/// Programs name themselves, so several can have the same name. Their dates tell them apart.
fn find(agents: &[Value], wanted: &str) -> Result<Value, Problem> {
    let start = wanted.to_ascii_lowercase();
    let mut fits = agents
        .iter()
        .filter(|agent| start.len() >= SHORT && text(&agent["id"]).starts_with(&start));
    if let (Some(agent), None) = (fits.next(), fits.next()) {
        return Ok(agent.clone());
    }
    let known: Vec<_> = agents
        .iter()
        .map(|agent| {
            let mut agent = agent.clone();
            agent["about"] = about(&agent).into();
            agent
        })
        .collect();
    let mut found = one("agent", wanted, &known, "id", "name")?;
    if let Some(fields) = found.as_object_mut() {
        fields.remove("about");
    }
    Ok(found)
}

/// Since when it is connected, and whether anyone still uses it.
pub fn about(agent: &Value) -> String {
    let at = |field: &str| time(text(&agent[field]));
    let place = agent["goes_to"].as_str();
    let place = place.map(|place| format!(" for {place}"));
    format!(
        "connected {}{}, last used {}",
        at("created_at"),
        place.unwrap_or_default(),
        at("used_at"),
    )
}
