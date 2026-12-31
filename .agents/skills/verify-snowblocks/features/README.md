# Feature map

| Feature | Covers |
| --- | --- |
| [Set up a server](setup-a-server.md) | Installing Snowblocks on a machine for others, repairs, an own proxy, Docker Compose |
| [Look after a server](look-after-a-server.md) | Whether it runs, its logs, starting with the machine, a lost password, removing it |
| [Setup and accounts](setup-and-accounts.md) | The first account, everyone's accounts, links for a new password, the address and the domain |
| [Administrators](administrators.md) | Several people who look after the instance and help each other back in |
| [Versions and updates](updates.md) | A newer version, who hears of it, updating from the app, what everybody sees meanwhile |
| [Sign-in and sessions](sign-in-and-sessions.md) | Signing in and out in a browser, sessions, a person's own name, email address and password |
| [Workspaces](workspaces.md) | Create, switch, rename, hand over, leave and delete |
| [Invitations and members](invitations-and-members.md) | Inviting, joining, roles, removing someone |
| [Adding apps](adding-apps.md) | The window behind the plus: several apps at once, their own app, what is off the rail |
| [Blocks and personal layouts](blocks-and-layouts.md) | Adding, opening, editing and removing blocks, folders and order, live changes |
| [Contacts and companies](contacts.md) | The table of the people a workspace knows, adding, editing and following them and their companies, conflicts, look-alikes, and who changed them |
| [Deals](deals.md) | What the team hopes to sell, to whom and how far it is: adding, moving through the stages, roles, who was faster |
| [Tasks](tasks.md) | Who has to do what, on which day and about whom |
| [Notes](notes.md) | Write a note, and find it among all of them |
| [Files](files.md) | File records and what they are about |
| [Connecting the desktop app](desktop-connection.md) | Approving the app, its session, several instances |
| [Snowblocks on this machine](this-machine.md) | Setting it up from the desktop app, starting at login, stopping and removing it |
| [Agents](agents.md) | Letting a program work as its person, what it can do and what ends that |
| [The command line](command-line.md) | Signing a terminal in, several instances, text and JSON, versions |

## Write a page

Start with one sentence on what a person can do. Then use these five sections:

1. **Sub-features**, one line each.
2. **How to get to it**, every way a person reaches it in the app.
3. **Commands and tools**, each command with the tool that an agent has for it. Where there is none, say why. Leave this out if there is no command.
4. **Driving it**, commands and browser steps with the result that proves each one. Put back what you change, or say what stays changed.
5. **Gotchas**, only what misled someone.

Write commands in full, with `just snowblocks` in front. Use the commands for people, such as `block add`, and `api` only where there is none or a check needs a value that they do not take. A test in `just check` parses each one and looks for commands and operations without a page. It also says which line is missing or wrong under **Commands and tools**. Run it alone with `cargo nextest run -p snowblocks-cli-dev map`.

## Operations without a page

| Operation | Why |
| --- | --- |
| `getHealth` | `doctor` calls it, and people never see it. |
| `startTerminalSignIn` | `just snowblocks login` calls it and keeps the secret that belongs to it. |
| `previewTerminalSignIn` | Only the page behind the link of `just snowblocks login` calls it, in a browser. |
| `answerTerminalSignIn` | Only that page calls it, for whoever is signed in there. |
| `collectTerminalSession` | `just snowblocks login` calls it until someone answers. |
| `previewAgent` | Only the page that a program opens calls it, in a browser. |
| `answerAgent` | Only that page calls it, for whoever is signed in there. |
| `dismissVersionNotice` | Only the notice in the app calls it. `version show` says the same at any time. |
| `proveDomain` | `address use` and the settings fetch it at the domain that is checked. It answers nowhere else. |
| `findInRecords` | Only the search in a table calls it, for the cells that it marks. `record list` with a search finds the records. |
| `findSubjects` | Only **About anything** on the page with all notes calls it, for the names that it offers. `record list` finds the same records. |
| `readRun` | Only the window with what an agent changed calls it. `record history` with the run has the same changes one by one. |
| `keepRun` | Only that window and the line over the pages call it, for whoever's agent it was. |
| `allowCertificate` | Only a proxy on the machine of the instance asks it. |
