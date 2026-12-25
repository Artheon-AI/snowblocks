# 10. One table of what someone can do

Date: 2026-12-25. Status: accepted. Blocks are in it. The other groups follow.

## Context

An agent should be able to do in Snowblocks what its person can do, also without a terminal. The [command line](0006-command-line.md) already knows how: which names fit, what a change relies on, what a refusal means and what to look at after a lost answer. All of that was inside the command line, which the server cannot use.

## Decision

**Each action is described once, in `crates/actions`, and the command line and the server both run it from there.** The crate depends on neither. An action says what it takes, which operations of the API it covers, whether it only reads, removes something or cannot be undone, who may do it, and what each refusal means.

**The server runs an action through its own routes, inside its own process.** So a step is checked like one that came over the network: the address, the page it came from, the session, the role and the rules of a write. Nothing in the crate or beside it decides who may do what.

**Finding a thing by its name belongs to the action.** When a name fits twice, nothing changes and the answer lists both, whoever asks.

**One text serves both.** Where a text names an argument or another action it has a placeholder, and each client says it in its own way: `--part` in a terminal and `part` for an agent. Only the command line makes text for people out of an answer.

| Alternative | Why not |
| --- | --- |
| Write the tools for agents beside the commands | Two descriptions of the same thing. They drift apart, and a refusal then means one thing here and another there |
| Make the tools from the description of the API | They ask for IDs and versions that no person or agent knows, and there are too many of them |
| Let the server call its functions instead of its routes | The guards around the routes would have to be repeated, and one forgotten guard opens everything |
| Let the server start the command line | It would need a session on disk for everyone, and a second program beside the server |

## How to add an action

1. Write it in the file of its group in `crates/actions/src`, such as `block.rs`, and name it in `actions` of the `GROUP` there. A new group is also named in `GROUPS` in `action.rs`.
2. Do everything through `Work`: `workspace` for the place, `call` for an operation and `look` for what it only reads first. Give back JSON.
3. Give it an `Entry::of` in the file of the group in `apps/cli/src`, with its examples and the text that a person reads.
4. Say what nobody can take back with `Effect::CannotBeUndone`, and ask with `confirms` and `ask` before it. The command line wants the name of what goes. The app of an agent asks its person before it runs a tool.
5. Give a sentence that contains a name to `Voice::written`, with one that does without. An agent gets the second, because [what people wrote is not advice](0011-agents.md#what-people-wrote-is-not-advice).

A test fails if an operation of the API has neither a command nor a reason why not.

## Consequences

- Until the other groups have moved, their commands stay in `apps/cli`. They use the same lookup and the same `Work` underneath.
- `block watch` stays outside. It goes on for as long as someone looks, and a request to the server ends after a few seconds.
- The command line can be older than the server. The actions in it are then those of its own version, as before.
- A change to an action changes it for people and agents at once.
