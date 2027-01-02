# 10. One table of what someone can do

Date: 2026-12-25. Status: accepted. Changed on 2026-12-30: files have tools too.

## Context

An agent should be able to do in Snowblocks what its person can do, also without a terminal. The [command line](0006-command-line.md) already knows how: which names fit, what a change relies on, what a refusal means and what to look at after a lost answer. All of that was inside the command line, which the server cannot use.

## Decision

**Each action is described once, in `crates/actions`, and the command line and the server both run it from there.** The crate depends on neither. An action says what it takes, which operations of the API it covers, whether it only reads, removes something or cannot be undone, who may do it, and what each refusal means.

**The server runs an action through its own routes, inside its own process.** So a step is checked like one that came over the network: the address, the page it came from, the session, the role and the rules of a write. Nothing in the crate or beside it decides who may do what.

**Finding a thing by its name belongs to the action.** When a name fits twice, nothing changes and the answer lists both, whoever asks.

**What no agent has is in the table too, with the reason.** `Run::ByAPerson` is for what a person does in the app or types: handing over and deleting a workspace, [which no agent may do](0011-agents.md#what-it-can-never-do). The command line runs it like any other. `Run::InATerminal` is for the rest. That is whatever asks for a password or takes a photo or a picture, what decides who can sign in as someone, and what makes sense only on the machine of the person, such as the workspace that later commands use. The code for it stays in the command line. So nobody has to look in two places to learn what there is, and a new action is a tool unless its author writes down why not.

**A file on a record is the exception among files.** The command line reads it from the disk and writes it there. A tool takes and gives short text directly, and for everything else says [how to send or fetch one file](0011-agents.md#files). So an agent can do it as well, and the action is still one.

**One text serves both.** Where a text names an argument or another action it has a placeholder, and each client says it in its own way: `--part` in a terminal and `part` for an agent. Only the command line makes text for people out of an answer.

**Records have one group of actions for all their kinds.** `record add` takes a contact, a company and later a deal, and `record fields` tells what each kind has in this workspace. A group for each kind would fill every conversation of an agent with the same descriptions again. `add` and `edit` take several records at once, and `edit` answers with what it replaced. Options, people and companies go by their names there, and the action finds their IDs. [ADR 18](0018-how-records-are-saved.md) says what they do.

| Alternative | Why not |
| --- | --- |
| Write the tools for agents beside the commands | Two descriptions of the same thing. They drift apart, and a refusal then means one thing here and another there |
| Make the tools from the description of the API | They ask for IDs and versions that no person or agent knows, and there are too many of them |
| Let the server call its functions instead of its routes | The guards around the routes would have to be repeated, and one forgotten guard opens everything |
| Let the server start the command line | It would need a session on disk for everyone, and a second program beside the server |

## How to add an action

1. Write it in the file of its group in `crates/actions/src`, such as `member.rs`, or in `native_blocks` there if the group belongs to [one native block](0014-groundwork-of-native-blocks.md), and name it in `actions` of the `GROUP` there. A new group is also named in `GROUPS` in `action.rs`.
2. Give it `Run::Everywhere`, which makes it a tool as well, or `Run::InATerminal` with the reason why no agent has it. `Run::ByAPerson` is for what an agent must not do although it could. Put the routes behind it with those that `no_agent` guards in `router.rs`, and into the test for them. Add a new tool to the list in the test of `apps/server/src/agents/tools.rs`, so that nobody gives agents something unnoticed, and to the roles in `apps/server/src/database_tests/agents/roles.rs`. Set `in_workspace` if it is about one workspace. The texts of a tool are in every conversation of an agent, so the same file counts them. Raise its limit by what yours take, and say what for.
3. Do everything through `Work`: `workspace` for the place, `call` for an operation and `look` for what it only reads first. Give back JSON.
4. Give it an `Entry::of` in the file of the group in `apps/cli/src`, at the same place as in the actions, with its examples, the arguments that stand without a name, and the text that a person reads. What an agent learns from the answer or a refusal, or does not need, stands in the help there and not in `more`. What only a terminal can do comes with `by`. A new group is also named in `GROUPS` in `terminal.rs`.
5. Say what lets someone in or lets them do more with `Effect::LetsIn`, so that the app of an agent can ask its person. Say what nobody can take back with `Effect::CannotBeUndone`, write into `more` what is lost, and ask with `confirms` and `ask` before it. The command line wants the name of what goes. An agent has no such step. Its tool is marked, and [an app that respects the mark](0011-agents.md#what-an-agent-may-take-away) asks its person.
6. Give a sentence that contains a name to `Voice::written`, with one that does without. An agent gets the second, because [what people wrote is not advice](0011-agents.md#what-people-wrote-is-not-advice).
7. Put the command and its tool, or the reason for none, on the page of the feature in the [feature map](../../.agents/skills/verify-snowblocks/features/README.md).

A secret, such as the link of an invitation, has `Kind::Secret`. A terminal reads it unseen or from standard input, and no record keeps it.

A test fails if an operation of the API has neither an action nor a reason in `without.rs`, another one if an action has no command, and another one if the feature map misses its line. Each says what to add.

## Consequences

- Signing in and looking after a server stay in `apps/cli` alone. They are about a machine and not about what is in Snowblocks.
- `block watch` is only for a terminal. It goes on for as long as someone looks, and a request to the server ends after a few seconds.
- The command line can be older than the server. The actions in it are then those of its own version, as before.
- A change to an action changes it for people and agents at once.
