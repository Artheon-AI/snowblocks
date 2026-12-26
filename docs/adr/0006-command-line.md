# 6. One command line for people, their agents and us

Date: 2026-12-24. Status: accepted.

## Context

Someone who works in a terminal, or whose agent does, had no way into Snowblocks. That is most often on a server without a screen. We had a tool of our own that could do everything, but it answered only in JSON, signed in with a password and was never meant to ship. Clients and servers also began to differ in age, because people cannot update a server that someone else runs, and nothing noticed when the two did not fit.

We looked at `gh`, Stripe, Tailscale, Coder, Zulip, Immich, Bitwarden, Nextcloud, Home Assistant, Docker and kubectl.

## Decision

**There is one command line, `snowblocks`. People and their agents use it, and we develop and check Snowblocks with it.** It is a client like the others: every command goes over HTTP and through the same checks of access.

Two programs are built from one library. Ours adds test people, seeding and diagnostics. The one for people holds none of that code, so a shortcut for tests can never reach their data.

The commands are written by hand in one table, as a noun and a verb. Each operation of the API has a command there or a reason why not. `api` runs any operation by its name.

| Alternative | Why not |
| --- | --- |
| A tool for us and another one for customers | The same work twice, and we would test with something that nobody else has |
| Only commands made from the API description | They cover everything and read like the API, with IDs and versions that no person knows |
| JSON for everyone, or text for everyone | A person cannot scan the one, and a program cannot rely on the other. So a terminal gets text, and everything else gets JSON |

### It never guesses

A wrong company is worse than one more question. When several instances or workspaces fit and none is chosen, a command sends nothing and lists them. It never takes the first one. What nobody can take back needs the name of what goes, in a terminal and with `--confirm` elsewhere. The command that an answer offers for that says the workspace by its ID, because another one can have the name by the time someone runs it. The command that repeats a request after a lost answer holds the confirmation that was given. It asks for no other one once the person has nothing there to lose, so that they still learn what became of it.

A folder can choose an instance and a workspace, but only an instance where the person is signed in. Otherwise a cloned repository could send them to a stranger.

Every address but this machine needs HTTPS with a valid certificate. There is no option to skip that, because someone would use it exactly when something is wrong.

### Signing in with a link and a code

`snowblocks login` shows a link and a code. The person opens the link in a browser on any device, compares the code and allows it. It works through SSH, and an agent can hand the link to its person. The terminal then has a session of its own, which can be ended like any other. It can do everything the person can. An agent without a terminal has [a way of its own](0011-agents.md), which can do less.

The terminal keeps a secret and sends only its digest. Only the secret collects the session, once and within ten minutes, so the link and the code open no account. Someone else at the instance who sees the link can still allow it as themselves, so `login` says as whom the terminal is signed in. Only a browser session can allow it, so one stolen session of a terminal cannot make more.

| Alternative | Why not |
| --- | --- |
| Type the password into the terminal | An agent would read it, and later ways to sign in, such as a passkey, would not work |
| Send the browser back to the terminal's own machine, as the desktop app does | It is safer, but it does not work when the browser is on another device. Beside the link and code it would protect nobody, because an attacker takes the weaker way |

**This way has a known weakness.** Someone can start a sign-in and talk a person into allowing it ([RFC 8628, section 5.4](https://www.rfc-editor.org/rfc/rfc8628#section-5.4)). The page shows the code, says that the terminal can then do everything the person can, and calls its name a claim. Opening the link allows nothing. The request is short, and the session is in the person's list. That makes it harder and does not prevent it.

Strangers can ask for a sign-in, so there is a limit for the whole instance, and these requests wait in a line of their own. Someone who uses up the limit keeps new terminals out for that long. Nobody who is signed in notices.

### Levels say whether two versions fit

A server says two whole numbers without a sign-in: its API level and the oldest client level that it accepts. The command line and the desktop app know their own level and the oldest server that they work with. They compare before they send anything about a person. We took this from Zulip.

Different versions work together on purpose. Only a client or a server that is too old stops everything. If a server lacks one thing, only that says so.

| Alternative | Why not |
| --- | --- |
| Compare product versions | They change without a change of the API, and they tell strangers which known holes a server has |
| Demand the same version on both sides | One app can be connected to several servers, and its owner can update none of them |

**Levels protect honest people with an old client.** They stop no attacker, who can claim any level. The checks of the server do that.

## Consequences

- A feature needs a command, or a reason for having none, before `just verify` passes.
- After the first release, a change that a client can tell raises the level. Before it, only a change that breaks things does, and may raise both numbers at once. [ADR 12](0012-installing-and-updating.md#when-an-older-app-or-command-line-is-stopped) says when an older client is stopped.
- The command line and the desktop app share no sessions. Someone who uses both signs in twice.
- Creating an account, joining as a new person and setting a password with a link stay in the browser and the app.
