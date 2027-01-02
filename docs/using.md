# Use Snowblocks

What you can do in a workspace, and what may surprise you. The app shows the steps where you need them. How to sign in, manage passwords and connect an agent is in [Look after accounts](accounts.md).

## Get in

A browser is all you need, also on a phone. Open the address of your Snowblocks, or the invitation that somebody sent you. An invitation is the only way to get an account after the first one. If you have an account there already, join with that.

Only someone who looks after the instance can create another workspace. Whoever creates one in the app sees **Get started**, which offers to add apps, connect an agent and invite a teammate. Once you skip or finish it, **Help** brings it back.

If the address begins with `http://127.0.0.1`, Snowblocks runs only for that machine, and nobody else can open its links. A team needs [a server](server.md).

## Who can do what

| Role | What it adds |
| --- | --- |
| Viewer | Open the blocks of the workspace, see its contacts, companies, deals, tasks, notes and files, its settings and who else is in it, arrange their own rail, and add personal blocks |
| Editor | Add and change contacts, companies, deals, tasks, notes and files |
| Admin | Add, edit and remove blocks for everyone, rename the workspace, change its settings, and invite, change and remove Editors and Viewers |
| Owner | Everything, also with Admins. Hands over or deletes the workspace. There is always exactly one |

Only somebody who can edit can be given a task. Whoever becomes a Viewer keeps the tasks they have until somebody else takes them.

An administrator of the instance looks after accounts. That opens no workspace to them.

Everyone in a workspace sees the others under **Settings → Workspace**: name, photo, username, email address and role. Only the Owner and Admins see the invitations.

## Settings of a workspace

Everyone sees them, and the Owner and Admins change them. A change applies to everyone at once.

- **Time zone**, under **Settings → Workspace**. A workspace that is created in the app starts with the time zone of the browser, and one from a terminal or an agent with UTC.
- **Workspace currency**, under **Settings → CRM**. It is the euro until somebody changes it. Another one changes no deal: each keeps its amount and its currency, and sums are in the new one. Once deals have a value, that needs a rate between the two.
- **Other currencies** for deals, so far only in a terminal or through an agent. `snowblocks crm edit --currency GBP --rate daily` adds one with the rate of the day from the European Central Bank, and `--rate 1.2` says yourself what a pound is worth in your currency. `--rate none` removes it, unless open deals would lose what they are worth. A deal without a rate is saved all the same, and a sum says how many it leaves out.
- **Create the company of a new contact**, under **Settings → CRM**. It is on until somebody turns it off.
- **Winning a deal makes its company a customer.** It is on too, and `snowblocks crm edit --won-makes-customer off` turns it off, so far only in a terminal or through an agent.

In a terminal, `snowblocks workspace edit` and `snowblocks crm edit` change them. `snowblocks workspace list` and `snowblocks crm show` say what they are.

## Blocks

A block stands for an app that your team uses. It opens the app in a new tab and gives nobody access to it, so each person still needs their own account there. Everyone in the workspace sees the full address of a block, so put nothing secret into it.

- **For everyone or for you.** The Owner and Admins add blocks for the workspace. Every member can add personal ones, which no other member sees or hears of, not even the Owner. Whoever runs the server [could read them in the database](adr/0009-personal-blocks.md).
- **Sharing is for good.** The Owner and Admins can give a personal block of theirs to everyone. It never becomes personal again.
- **Your rail is yours.** Order, folders and what you take off it change nothing for others, and follow you to each device.
- **Removing a block** takes it away from everyone. The app and its data stay as they are.

## Contacts and companies

A workspace keeps the people it knows. **CRM** below **Home** shows them in a table that everyone works in at once, and you see what others change as they do it. Select a cell and type, or press Enter to change what is there. Enter saves it and Esc takes it back. **New contact** or N adds somebody. A click on a name opens their page, and Esc brings you back to where you were in the table. The icon in the row, or Space, opens them beside the table. **Help** lists all the keys. Your agent can do the same, and so can a terminal, where `snowblocks record --help` shows the commands. A deal can say what it is worth, such as `1,500 + 600/month for 24 months`, and a list of deals ends with their sum. It can be in any currency of the workspace, such as `£6,600`, and counts with what that is worth in yours. `stage=Won` wins a deal, and `stage=Lost lost_because=Price` loses it, with `lost_note=` and `try_again_on=` if you like. Any open stage opens it again, and `stage=` chooses one for you: where it was lost, or the last open one after a win. `paused_until=2030-01-11` pauses an open deal until that day.

**Deals** opens with the pipeline: a column for each stage, what its deals are worth together and what is expected of them, and at the edge what was won and lost this month. A press on a card opens the deal. Each open deal shows its next step, which you finish with the round box, and the card then asks what comes next. **What a card shows** chooses its fields for you, and **As a table** shows the same deals in rows. Deals are added, changed and moved in a terminal or through an agent so far.

- **Several people can edit one contact.** Different fields are all saved. If somebody changed the same field meanwhile, yours is not saved. You see both values and who the other one is from, and choose.
- **What is not saved stays with you.** Above the table stands which cells wait for you, also after you lost the connection. Closing or reloading the page loses them, and signing out says so first.
- **An email address belongs to one contact or company.** So does a LinkedIn profile, and a web domain to one company. Another one with it is refused, and you hear who has it. If only the name or the phone is alike, it is added and you hear of both.
- **A new contact comes with their company.** It is the one with the domain of their work address, and a new one if nobody has it yet. Addresses at free mail services say nothing. **No company** adds somebody without one, and `companies=` does it in a terminal.
- **Deleting can be taken back.** What somebody deletes stays in the trash for 30 days, which is in the menu above each table, and **Undo** in the message or ⌘Z brings it back at once. After the 30 days it is erased for good, and with a company, contact or deal go the notes, tasks and files that are about nothing else. The Owner and Admins can erase it before that. The deals of an erased contact stay and say "Removed contact", and texts with only their first or last name are listed for you to correct first.
- **You see what your agent changed.** A line above the pages of the CRM says how much it was. Behind **Show** is each value before and after, and you take back one, or all of them, or keep the changes. Your team sees on each record what an agent changed there.
- **The history stays.** **Recent changes** has everything, and takes back one change or all that an agent did in one go. It names who changed what, and which agent did it for them. Every member of the workspace can read it.

### Tasks, notes and files

Open a contact, company or deal and choose **Tasks**, **Notes** or **Files**. A company also shows those of its contacts and deals. Everyone in the workspace can read them.

- **Tasks** in the CRM shows your tasks or everyone’s. The day changes at midnight in the workspace. On a deal the earliest open task is its next step.
- **Notes** in the CRM searches the words inside notes. Use it to find a note. The search with ⌘K opens pages but does not find individual tasks, notes or files.
- Under **Files**, choose **Add a file**. Each file can be up to 25 MB. Choose its name to preview or download it. If a PDF needs a closer look, download it. The preview has no zoom and can miss fonts and form values.

In a terminal, use the name of a company you have in place of Lind:

```sh
snowblocks record add task "Send proposal" due=tomorrow about=Lind
snowblocks record add note "First meeting" about=Lind text="Call in March."
snowblocks file add offer.pdf --about Lind
snowblocks file get offer.pdf --to ~/Downloads
```

**Before erasing a record**, look at what goes with it. Notes, tasks and files only about that record go too, even those in the trash. Those also about others stay. A first name alone can stay in a note, task or file name. The separate list of whole names covers tasks, notes, file names, deals and their losses, company names and descriptions, and job titles. These may mean somebody else. What you leave there stays. Read the passages shown and check the files that stay yourself. Snowblocks does not look inside them.

## Invite people

The Owner and Admins make a link under **Settings → Workspace** and send it themselves, because Snowblocks sends no messages. The Owner can invite Admins, Editors and Viewers, and an Admin only Editors and Viewers.

- Whoever has the link can use it, once and within seven days. Send it only to the person it is for.
- It is shown once. **New link** replaces one that got lost, and **Revoke** ends it.
- It stops working when whoever made it leaves or may no longer give that role.
- Someone who is a member already keeps their role, and the link stays good for somebody else.
- A workspace can have 50 open invitations.

## Transfer, leave or delete

All three are at the end of **Settings → Workspace**.

- **Transfer.** The new Owner has everything at once, and the former one becomes an Admin. Only the new Owner can give it back. Open invitations for Admins stop working until the new Owner replaces them.
- **Leave.** You lose access at once, together with your rail and your personal blocks. Blocks that you added for everyone stay. The Owner has to transfer the workspace first, or delete it.
- **Delete.** Blocks, contacts, companies, deals, tasks, notes and files with their history, rails, memberships and invitations are gone for good. Accounts, other workspaces and the apps behind the blocks stay. An earlier [copy of the database](restore.md) still has the workspace.

## Changes by several people

What someone changes appears on the open pages of the others, usually within a second. So does a new role or the end of someone's access.

If two people change different fields of a block, both changes are saved. If they change the same one, the second sees both values and chooses. What you typed stays in the form in the meantime.

### When the connection drops

The page keeps what it had, says that it may be out of date and catches up by itself.

The page has to be open already, because Snowblocks does not open without a connection. A change that you could not save waits on the open page until you try again, and closing the page discards it. **Not confirmed** means that the answer got lost, so nobody knows yet whether the change was saved. Trying again never makes it twice.

**Notes are the exception.** You can go on writing in a note and begin new ones, and each says **Not saved yet**. They wait in this browser, also after you close it or your session ends, and are saved by themselves once you are signed in and Snowblocks is open again. Logging out asks first and then removes them. If the note or your access is gone meanwhile, you can still copy your text.

Until they are saved, these words are on this machine only and not encrypted, so somebody who uses the same browser profile could read them with its tools. Safari removes them after seven days without a visit.

If someone puts back an earlier copy of the database, the page says that the workspace was restored. It drops what is gone and leaves your unsaved work to you.

## The desktop app

It works like the browser and has a session of its own. On Linux, dragging a file into the desktop app does nothing. Use **Add a file** instead. It can also be connected to several independent instances, for example one for each business. **Connections** in the workspace menu lists them.

- No instance learns of another one, and each has its own account and tabs.
- **Log out** ends the session and keeps the connection. **Forget** also removes everything that this device keeps of it. If the instance cannot be reached then, you may still be signed in there, and the app says so.
- **New address** is for an instance that moved. The app checks that it is the same one, and you sign in again.
- If another instance answers at an address you know, the app says so and sends nothing private.
- The app cannot allow a terminal or an agent, or change the password. Do that in a browser.

It can be downloaded from the first release on, for a Mac with Apple silicon and macOS 15 or newer. Apple has not checked it, so macOS stops it the first time. Choose **Done**, then **Open Anyway** under **System Settings → Privacy & Security**. Until it has a certificate from Apple, another program that runs as you could get its sign-ins.

## A terminal or an agent

`snowblocks` does in a terminal what people do in the app, in text for you and in JSON for a script. Your own agent can work here too, as you. [Sign in from a terminal](accounts.md#sign-in-from-a-terminal) and [Let an agent work for you](accounts.md#let-an-agent-work-for-you) say how, and what an agent may never do.

## New versions

From the first release on, each part is updated on its own:

- **The server** when an administrator starts it. Open pages connect again by themselves.
- **The desktop app** gets a new version in the background and uses it at its next start.
- **The command line** when you run `snowblocks update`.

Different versions work together. If one is too old for that, it stops and says who has to update what. A page in a browser then asks for a reload, and what is on it stays until you do.

The app and the command line ask GitHub for new versions and say nothing about you. `SNOWBLOCKS_UPDATES=off` stops that.
