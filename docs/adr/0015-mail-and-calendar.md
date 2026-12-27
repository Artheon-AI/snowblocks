# 15. Mail and calendar come through each member's own account

Date: 2026-12-27. Status: accepted.

## Context

A CRM is only as good as what it knows, and nobody likes to type in what was said. When the CRM reads the mailbox and the calendar of each member, contacts, meetings and the last contact fill in by themselves. We want that from the first version of the [CRM](0013-one-suite-on-the-crm.md), without an automation that somebody has to build.

Google lets a program read Gmail only through an app that is registered with Google. Most services do that once for all customers. Snowblocks runs on servers of its customers, at addresses that we do not know.

Nothing of this is built yet.

## Decision

**Each instance has its own Google app.** Its operator registers one with Google and enters its ID and its secret in Snowblocks. After that every member connects with one click. The app asks for these values and links to a guide, and does not repeat the guide on the screen. Microsoft works the same way.

**A mailbox belongs to a member, and every block can use it.** It is connected once. The CRM reads mail and meetings, and later blocks use the same account for conversations, sequences and free times. What a block does with it is a setting of that block.

**One page in Settings holds all connections.** It shows each app once, with its accounts behind it. A member who has none can connect where they need it, such as in the CRM, and it appears on that page too. A connection belongs to the member who made it until they share it. Automations will choose from the same page. A block shows its account only when something is wrong with it.

**A member can write to a contact from the CRM.** The message goes out from their own mailbox. Templates and mail to many people belong to Outreach, and shared conversations to the Inbox.

**Only people that a member wrote to or met become contacts.** The Owner and Admins can change that to everyone or to nobody. Newsletters would otherwise fill the CRM.

| Alternative | Why not |
| --- | --- |
| One app of ours, with its secret in the code | [Google's terms](https://developers.google.com/terms) forbid credentials in open source projects |
| One app of ours, behind a service that we run | Easiest for customers. But mail stops everywhere when our service does. Anybody could collect access in our name with a server of their own. Google reviews such an app, and probably again each year, for servers that we do not control |
| A service that keeps connections for us | One more company holds the keys to every mailbox |
| Mail over IMAP with an app password | No calendar, no Microsoft, and a password that opens the whole mailbox |

## Who sees what

- Colleagues see who wrote to whom, when, and the subject. The member can show less, or open one message, one contact or the whole mailbox. A colleague can ask for it.
- Mail between colleagues is never shown. A member can keep single addresses out, and an Admin can do that for everyone.
- Meetings are visible, unless they are marked private in the calendar.
- An [agent](0011-agents.md) sees what its person sees.

A member who disconnects a mailbox takes its mail out of Snowblocks. When somebody leaves the workspace, the Owner or an Admin chooses whether to keep it. The default keeps what colleagues could already see, and nothing else. The dates of past contact always stay.

## Consequences

- Setting up Google takes an administrator some steps outside Snowblocks, once for each instance. The guide has to be exact.
- Google sends people back only to a domain with HTTPS or to `localhost`. An instance that is reached by its IP address needs a [domain](0007-addresses.md) first.
- A company with Google Workspace registers its app as internal, and Google reviews nothing. With ordinary Gmail accounts people see a warning, and an app takes 100 of them at most.
- We keep the exchange of keys with Google in one place and note which app a connection came from. An app of ours can then be added later, and people would connect again.
- From February 2027 Google wants outside AI agents to use its own tools instead of its API, except inside a company. Whether that touches an agent that reads mail saved in Snowblocks is not clear. Check it before building.
