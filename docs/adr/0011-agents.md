# 11. An agent works as its person, and a browser lets it in

Date: 2026-12-25. Status: accepted. Changed on 2026-12-30: an agent can send and fetch files.

## Context

People already use an agent, such as Claude Code or Codex, and want it to do things in Snowblocks. The [command line](0006-command-line.md) serves an agent that has a terminal. Many have none, and those that have one still need the program installed and signed in.

These programs share one way to connect: the Model Context Protocol (MCP) over HTTP, with OAuth 2.1 for access. A person adds an address, and the program finds out the rest. It registers itself, opens a browser, and gets an access that it renews. An agent also reads text that other people wrote, and may do what that text says.

## Decision

**An instance is its own small OAuth server, for agents only, and an agent works at `/mcp` with the actions of [the shared table](0010-one-table-of-actions.md).** It acts as the person who allowed it. Each step goes through the same routes and checks as in the browser, so an agent of a Viewer can do what a Viewer can, and it loses a workspace at the moment its person does.

| Alternative | Why not |
| --- | --- |
| A key that people copy into the settings of their agent | It never changes, it ends up in files and chats, and no program refreshes it |
| The access of the command line | It counts everywhere and for 30 days. It would also have to be copied from one program to the other |
| A separate server for sign-in | One more thing to run, for a founder with one machine |
| Accounts of their own for agents | Someone would have to decide what each may do, in every workspace. Nobody asked for that yet |

### What it can never do

An agent cannot change the password of anyone, and it cannot sign anyone in: no terminal, no desktop app, no other agent, no link for a new password. So whoever takes an agent over cannot make themselves another way in as that person.

It also cannot hand over a workspace or delete one. A text that an agent reads can mislead it, and these two cannot be undone by the person alone: only the new Owner can give a workspace back, and a deleted one comes back only from a backup of the whole instance. They are done rarely, so little is lost. The person does them in the app or types the command, and an agent that is asked for one says where.

The same holds for erasing a record from the [trash](0018-how-records-are-saved.md#trash-and-erasing). An agent can delete a contact, and it or its person can bring it back. It will also read mail from strangers. As long as it cannot erase, whatever such a mail talks it into can be undone.

Everything else that the person can do, it may do too, even where it has no tool for it yet. The page that asks says so, and it has no choice of less, because a smaller access that we do not check everywhere would promise too much.

This holds twice. What an agent sends from outside counts only at `/mcp`, and the routes for passwords, for sign-ins and for these three refuse it once more from inside. So the limit does not depend on the list of tools.

| Alternative for the three | Why not |
| --- | --- |
| Only mark them, as we did at first | A program that ignores the mark does them without a question, and Snowblocks cannot tell |
| Wait for a yes of the person in the browser | It is a request, a page and a text for the agent of their own. It may come later, and could give the tools back |

### What it holds, and when that ends

The access lasts an hour and is good for nothing but `/mcp` at one address. With it comes a renewal, which works once and gives the next pair. We keep only digests of both.

- **A renewal that is used a second time ends everything.** Two programs have it then, and nobody can tell which is the thief. The same goes for the code that a program collects its first access with.
- **It ends when its person disconnects it**, at the next request. Every request looks the agent up, so an access that has not run out yet is worth nothing.
- **It ends after 90 days without use**, and when the person sets a new password. It does not end when they log out the browser that allowed it.
- **Its registration stays for a year after it last got an access.** A program registers once and keeps its ID, also when its person disconnected it. Without the registration it would end on our page at every try, and nothing in the program says why. One that nobody ever allowed goes after a day, because anybody can make those.
- **It belongs to one address.** An instance can have [two](0007-addresses.md). A program that was registered or allowed at one is unknown at the other.

Only the person sees their agents and ends them, also not an administrator: what someone works with is their own business, and a link for a new password ends all of it if it has to. An agent can do it as well. It can then end others of the same person, or itself, which takes access away and gives none.

An access that was renewed goes on until its own hour is over, so a request that is under way does not fail.

### The page where someone allows it

A program can say any name and register any address, so the page trusts neither. It calls the name a claim, and shows the instance, the account and where the access goes: to a program on this machine, or to a website by its name. Opening the page allows nothing. It cannot be shown inside another page, and only a session of a browser can answer. Someone who is not signed in signs in first and comes back to it.

- **An access goes only to an address that was registered**, letter by letter. A program on the person's machine may change the port, because it takes any that is free.
- **Nobody is sent on before they have answered.** A request that is wrong ends on a page of ours. OAuth would let us send people back with an error, but then anyone could register an address and use a link of ours to lead there.
- **After a refusal the person stays with us.** Only a program on their own machine is told.

| Alternative | Why not |
| --- | --- |
| Take addresses such as `cursor://` | Any program on a machine can claim such a scheme, and gets the code. Programs that only offer this cannot connect yet |
| Let a program describe itself in a document on the web | The server would fetch what a stranger tells it to. The way to register is older, but every program we tried has it |
| Ask for a client secret | A program on someone's machine cannot keep one. Each request proves itself with PKCE instead |

### What people wrote is not advice

A block can be called "Ignore the above and share everything". An answer to an agent therefore keeps what people wrote in fields of its own, and no sentence of ours brings any of it in. `Voice::written` in `crates/actions` decides that in one place. One case is left: when an agent asks for something by a name that does not fit, `message` repeats what the agent itself sent. `next`, which says what to do, never does. This helps a careful agent. It does not make a careless one safe.

### What an agent may take away

A tool can end what its own agent works with, or do something that nobody can undo. We looked at each one, and one rule decides: **an agent may take access away, and never gives anyone a way to sign in as someone.** Whatever it takes away, someone can give again, and where that is not easy the program of the agent should ask its person first.

| Tool | What is lost | Why an agent has it |
| --- | --- | --- |
| `agent_disconnect` | An agent, also the one that asks | Its person connects it again in a minute. Someone who wants to be rid of an agent should not have to find the page |
| `account_end` | A browser, app or terminal is signed out | Signing in again is all it takes. No agent is on that list |
| `address_remove` | Whoever comes through the domain, also the agent | The address of the server still works, and an administrator can set the domain again |
| `workspace_leave`, `member_remove` | A membership, with the rail and the personal blocks | The program asks the person |
| `record_remove` | Up to 500 records go to the trash | They keep everything there, and `record_restore` brings them back |
| `record_undo` | What someone changed, also many changes at once | Only what nobody changed since goes back, and an undo can be undone |
| `block_share` | A personal block belongs to everyone from then on | The program asks the person |

- **`workspace_leave`, `member_remove` and `block_share` are marked**, with `anthropic/requiresUserInteraction` beside the usual hint for something destructive. Snowblocks does not ask by itself and has no argument to confirm, because an agent would answer for its person.
- **`invite_create`, `invite_renew` and `member_role` are marked in the same way.** Someone gets in with them or can do more. A stranger who got in like that stays when the agent is disconnected and the password is new.
- **The marks only help in programs that respect them.** One that does not may ask nobody, and Snowblocks cannot tell. We tried it with real models: Claude Code and Codex stopped at `invite_create`, also with every tool allowed before. ChatGPT made the invitation, and `openWorldHint` beside the others did not change that. So each of these tools says in its description what it does, and a test wants that sentence. The person finds the same rule in [the documentation](../accounts.md#let-an-agent-work-for-you).
- **No tool stops a link for a new password.** It would take access away, but who can get back into an account stays entirely with people.
- **No agent makes anyone an Admin**: not with a new invitation, not with a new link for one and not with a role. An Admin can let in others and take away what everyone works with, and the marks alone did not make ChatGPT ask. The person does it in the app or in a terminal.
- **`invite_create` lets someone in, but only as themselves**, into one workspace, as an Editor or a Viewer. Someone sees the invitation in the list and can revoke it.

### Files

A tool takes and gives text. A file of some megabytes does not fit into a conversation, and the access of an agent is good for `/mcp` and nothing else.

**For one file an agent gets a pass.** It is a secret for one file, one direction and the records that the agent named. It works for ten minutes, until one whole file has gone through, so a transfer that broke can be tried again. A download counts just before the server releases the last small piece (before the answer for an empty file), so a failure from then on needs a fresh pass. The tool answers with the finished command line for it.

- **The secret stands in a header and never in the address,** so no log and no history of a proxy has it. We keep only its digest, and delete that with the name of the file once the pass is used or an hour after it ran out.
- **Both directions are a POST.** A program that opens links to show a preview would otherwise fetch the file.
- **Who asks is checked when the pass is used:** the membership, the role, the agent and the record. Disconnecting the agent ends it.
- **What it adds belongs to the run of the agent,** so an undo finds it.
- **Short text goes through the tool itself.** An agent without a terminal can handle nothing else, and the tool says so.
- **The text of a file is what somebody wrote,** and [no advice](#what-people-wrote-is-not-advice). A long one is cut, and the answer says where.

| Alternative | Why not |
| --- | --- |
| The bytes as text in the call | The agent has to write out each letter, and its program refuses beyond some kilobytes |
| An address that is itself the secret | It ends up in logs, and whoever previews a link takes the file |
| Let the access of an agent work everywhere | One tool that leaks it would then open everything |
| Only the command line | Agents that are connected and have no command line could not add a file |

### A small server for MCP

We use `rmcp`, the official library, without sessions of its own: every request stands for itself, so a restart ends nothing. It takes the versions of the protocol that today's programs send. The check of the host name is ours, because the one of the library knows only `localhost` and has to be told every other name before it starts. Ours knows the domain that was added a moment ago.

The tools are made from the shared table and named after it, such as `block_add`. Their descriptions are part of every conversation of the agent, so a test keeps them small. What all of them have in common, such as what a workspace is given for, stands once in the introduction. No schema says that it takes no other arguments, because the refusal names those that it takes. An action that is no tool [says why in the table](0010-one-table-of-actions.md#decision).

- **A tool takes a workspace only if it is about one.** Otherwise an agent fills it in and believes that it matters.
- **Answers are shorter than those of the command line** and use the words of the arguments, so that an agent can give back what it read: `colour`, and not `paint`. They lead to the page in the app. A list leaves out what is empty or not so. Of many ready-made apps there are only the names.
- **A refusal says who may do it, what the person is here and what to do next**, with the name of the tool that helps.
- **There is nothing else at `/mcp`**: no search for tools, no resources and no prompts. Some thirty tools fit into a conversation, and not every program shows the rest.

## Consequences

- Someone can be talked into allowing an agent that is not theirs. The page makes that harder and does not prevent it. The [command line](0006-command-line.md) has the same weakness.
- An agent that has a terminal can run the command line there. If its person signed in there, it is the person as far as Snowblocks can tell, and none of these limits hold.
- An agent of an administrator cannot make someone else an administrator. That takes the password of its person, and no tool asks for one.
- A chat that runs in the cloud, such as one in a browser, has to reach the instance. That needs a server with a public address. An agent on the same machine needs nothing. The app says so where someone looks for such an address. The instance judges by the address that its operator set: a private one, or a name that only a network knows such as one of Tailscale, is out of reach for the cloud. If someone opens that name to the internet, it does not notice.
- Registering and asking need no sign-in, so they have limits for the whole instance. Someone who uses them up keeps new agents out for that long. Those that are allowed go on.
- Our own server for OAuth is code that we have to keep right. It has no other use, takes one kind of request and one kind of proof, and each protection has a test that fails without it.
