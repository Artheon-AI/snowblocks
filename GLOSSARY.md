# Snowblocks

Snowblocks is a company workspace for a solo founder or small team running a startup or agency, and for a go-to-market (GTM) engineer running GTM for their own business or their clients.

## Language

**Server**:
The program that keeps the data, decides who may do what and answers the **clients**.
_Avoid_: Server for the machine that it runs on

**Instance**:
One installation of the **server** on a machine. It hosts **user accounts** and **workspaces**. Moving it to a new address preserves its identity.

**Address**:
Where people open an **instance**. Its operator sets one, often the IP address of the machine. An **instance administrator** can add a domain, and both work.

**User account**:
A person's identity on one **instance**, shared across the **clients** they use to sign in there. The account can belong to several **workspaces** on that instance.

**Username**:
What a person types to sign in, and what tells their **user account** from every other on the **instance**. It never changes.

**Name** of a person:
What a person is called, as they chose it themselves. It starts as the **username**, others can have the same one, and it signs nobody in. It stands alone on **records**. The **username** stands beside it where somebody decides who gets in or what a person may do, and wherever two people have the same name.
_Avoid_: Display name, full name

**Photo**:
A small square image that a person chose for themselves. It stands beside their **name**. Without one there is the first letter of the name.
_Avoid_: Avatar, profile picture

**Picture** of a workspace:
A small square image that the Owner or an Admin chose for a **workspace**, such as its logo.
_Avoid_: Icon, avatar

**Instance administrator**:
A person who manages an **instance** and its **user accounts**. An instance can have several, all with the same powers, and always keeps one. Access to a **workspace** still requires **membership**.

**Update** of an instance:
Replacing its **server** with a newer version that keeps all data. An **instance administrator** starts it. Either the new version runs at the end, or the one from before.
_Avoid_: Upgrade

**Update** of the app or the command line:
Replacing that program on one machine with a newer version. The app does it by itself at its next start, and the command line when somebody says so. It changes no **instance**.

**Workspace**:
An independent environment for a business or team within an **instance**. It has its own members, data, **blocks** and **automations**.

**Membership**:
The relationship between a **user account** and one **workspace** on the same **instance**. Each membership carries one **workspace role**.

**Workspace role**:
The authority a member has in a **workspace**. Owner, Admin, Editor and Viewer determine what the member can change. A workspace Admin and an **instance administrator** have separate responsibilities.

**Workspace owner**:
The member responsible for a **workspace**. The person who creates it holds the Owner role until they transfer it to another member.

**Invitation**:
An offer to join one **workspace** with a specific **workspace role**. Accepting it gives a new or existing **user account** on that **instance** a **membership**.

**Client**:
What a person, or an agent for them, uses to reach their **workspaces**: the web client, the desktop client or the **CLI**. The desktop client and the CLI can connect to several **instances**. The web client opens the **instance** at the address the person visits.

**CLI**:
The **client** for a terminal, `snowblocks`. Texts for people call it the command line.

**Instance connection**:
A **client**'s remembered link to an **instance**. It can remain on the client after the person signs out. Removing it leaves the **instance** and its **user accounts** intact.

**Block**:
An app in a **workspace**. Each app is a block in its own right, whether it is a **native block**, an **external block** or a **custom block**.

**Native block**:
A **block** that Snowblocks builds and maintains, such as **Leads** or **CRM**. A **workspace** has each at most once. Together they are one suite with the CRM as its base. The CRM is always there, and the others are optional. One that is removed stops its work and keeps its data.
_Avoid_: Official block, built-in block

**External block**:
A **block** that stands for a third-party app the team already uses. The app and its data stay with that service. One app can have several, such as two accounts, each under its own name.
_Avoid_: Third-party block

**Ready-made app**:
A third-party app that Snowblocks knows by name, with its logo and its address. An **external block** made from one remembers which it is. Any other app is a team's own, with a name and an address that they type.
_Avoid_: Template, integration, catalog app

**Workspace block**:
A **block** that everyone in the **workspace** has, added by the Owner or an Admin, or a **personal block** that one of them shared with everyone. It never becomes personal again.
_Avoid_: Shared block, team block

**Personal block**:
An **external block** that one member added for themselves. Only they see it in Snowblocks, and it goes when their **membership** ends. A member can have a personal block and a **workspace block** for the same app. An operator with access to the database can read it.
_Avoid_: Private block

**Custom block**:
A **block** that someone other than Snowblocks builds for Snowblocks, for their own **workspace** or for others.

**Community block**:
A **custom block** that its author has published as a **plugin** for other people to install.

**Folder**:
A collection of **blocks** a member groups together in their **personal layout**. A folder changes where that member finds a block and has no effect on access.

**Personal layout**:
One member's arrangement of the **blocks** they have in a **workspace**. It has two parts: the order and **folders** of the blocks on their rail, and the blocks that are **off the rail**. It follows that member across **clients** and leaves other members' layouts unchanged. The **CRM** stands above it, in the same place for everyone.

**Off the rail**:
A **workspace block** that one member took off their own rail stays off it until they put it back. It stays in the **workspace**, and search, links and access to it are as before. A block that the **personal layout** does not mention is new, and stands at the end of the rail, a **personal block** after the others. A personal block is removed and never taken off the rail.
_Avoid_: Hidden, removed

**Plugin**:
An installable package that can add one or more **blocks** or extend what an existing **block** can do.

## Go-to-market blocks

**Leads**:
The **block** for finding, researching and qualifying **leads**. It keeps a lead that became a **contact**, with where it came from, and marks it as in the **CRM**.

**Lead**:
A person or **company** that a team found and has no relationship with yet. After a reply or a booking a lead becomes a **contact**, or when a member decides so.
_Avoid_: Prospect

**Outreach**:
The **block** for initiating conversations and following up across email, phone, messaging and social channels. It includes calling and campaign sequences.

**CRM**:
The **block** for managing relationships, **deals** and customer follow-ups. It holds the **contacts** and **companies** that every other **native block** works with. It is in every **workspace**, and nobody removes it or takes it off their rail.

**Contact**:
Someone outside the team that the team has a relationship with, such as a customer, a partner or somebody who replied. One **timeline** shows what happened with them in every **native block**. A contact can belong to several **companies**, each with a job title. One of them is the main one.
_Avoid_: Person

**Company**:
A business or another organization that **contacts** belong to. Its page shows what happened with all of its contacts and **deals**. It is found by its web domains, and shows its website as somebody typed it.
_Avoid_: Account

**Status** of a company:
What a **company** is to the team: a prospect, a customer, a former customer or a partner. A team can change these options. A won **deal** makes the company a customer. Its **contacts** show the same status, and a contact without a company has one of their own.
_Avoid_: Lifecycle stage

**Deal**:
A possible sale to a **contact** or **company** that a team follows until it is won or lost. It has at least one of the two. Only erasing or deleting them can leave it without. A closed deal can be opened again, and how it ended before is kept.
_Avoid_: Opportunity

**Pipeline**:
The **stages** that every **deal** of a **workspace** goes through. A workspace has one.

**Stage**:
Where a **deal** stands in the **pipeline**. A team names its stages itself. An open one has a chance that its deals are won, and can say after how many days a deal has been there too long. Won and Lost always stand at the end and can have other names.
_Avoid_: Status, phase, step

**Value** of a deal:
What the **contact** or **company** would pay: an amount once, an amount each month for a number of months, or both, in the currency of the **deal**.
_Avoid_: Amount, deal size

**Worth**:
The whole **value** of a **deal** in the currency of the **workspace**. Every sum adds up what deals are worth. It follows the rate of the day, or the one that somebody typed, until the deal is won or lost.

**Expected**:
What a **deal** is **worth** times the chance of its **stage**. Added up, it says what the open deals will probably bring.
_Avoid_: Weighted, forecast

**Role** of a contact:
What a **contact** does in one **deal**, such as deciding or signing. Not to be confused with a **workspace role**.

**Next step**:
The open **task** of a **deal** with the earliest day. One without a day comes after those that have one. A deal without a next step is marked, and nothing is blocked.

**Task**:
Something that one person has to do, with a day and what it is about: any number of **contacts**, **companies** and **deals**, or none. It has no time of day. Snowblocks makes one itself to try a lost deal again, and one to renew a won deal before it ends.
_Avoid_: To-do, activity, reminder

**Note**:
What somebody wrote down, such as what was said in a call, with a title and simple formatting. It is about any number of **contacts**, **companies** and **deals**, or none, and also stands with those that it **mentions**. Several people can write in it.
_Avoid_: Comment, document

**Mention**:
A person of the team, a **contact**, a **company** or a **deal** named with @ in a **note**. It always shows the name of today.
_Avoid_: Tag

**File**:
Something that somebody put on a **contact**, **company** or **deal**, such as an offer. It has a name that can change and a content that never does: a new version is a new file.
_Avoid_: Attachment, document

**Timeline**:
What happened with a **contact**, **company** or **deal**, newest first: its **changes**, **notes**, finished **tasks**, **files**, and what other **blocks** did. The page calls it Activity. A company also has what happened with the contacts and deals that are linked to it now.
_Avoid_: Feed, log

**List**:
**Contacts**, **companies** or **deals** that a team put together by hand for one purpose, such as the guests of an event. It can have **stages** and **fields** of its own, which exist only there. Deleting it leaves its records as they are. What can be won or lost for money is a **deal**, and everything else that a team follows is a list.
_Avoid_: Segment, second pipeline

**Entry**:
A **record** in one **list**, with its **stage** and the **fields** of that list. A record is in a list once. Texts for people name the record or say "in the list".
_Avoid_: Member, row, list item

**View**:
A saved way to look at records, with its **filter**, order, columns, group, calculations and layout. Records come and go as they match. It belongs to one member or to everyone. Nobody else learns of a view that belongs to one member.
_Avoid_: Smart list, segment

**Filter**:
The conditions that say which records a **view** shows, joined by "and" or "or". A condition on something that was deleted stops the whole filter.
_Avoid_: Query, rule

**Advertising**:
The **block** for managing paid campaigns across ad platforms, including budgets, placement and results.

**Content**:
The **block** for planning, preparing, publishing and measuring organic content.

**Booking**:
The **block** for sharing availability, scheduling meetings and sending invitations.

**Connection**:
An account at another service that a member allowed Snowblocks to use, such as their Gmail. It belongs to that member until they share it, and each **block** chooses which one it uses. Not to be confused with an **instance connection**.
_Avoid_: Integration, linked account

## Records

**Record**:
One thing that a **native block** keeps many of, such as a **contact**, a **company**, a **deal**, a **task**, a **note** or a **file**. All of them are saved, listed and taken back in the same way. The **blocks** of a **workspace** and its members are no records.
_Avoid_: Object, entity, item

**Field**:
One thing that a **record** says, such as the city of a **company**. Some are ours, and a field that a team adds is its **own field**. Both work the same way. A field of a **list** exists only there.
_Avoid_: Property, attribute, custom field

**Option**:
One of the answers that a **field** with a choice offers, such as Customer in the **status**. It has a name and a colour, and a team can change both. Whoever removes one says which other one its records get.

**Main one**:
The email address, number or **company** of a **contact** that shows where there is room for one.
_Avoid_: Primary, default

**Change**:
What one person, **agent**, import or **block** saved at one moment. It can touch several **records**, and is undone as one.
_Avoid_: Event, activity

**History**:
All **changes** to a **record**, each with who made it and the values before and after. That of a **note** has one version for each stretch of writing. Undoing a change adds another one.
_Avoid_: Audit log, versions

**Run**:
The **changes** that an **agent**, an import, an **automation** or a **large change** made in one go. A person can look through them, undo them together or one by one, or keep them.
_Avoid_: Session, batch

**Large change**:
One change of more than 500 **records**, which the **server** makes in parts. It goes on when the page is closed, can be stopped, and is undone as one.
_Avoid_: Bulk job, batch, mass update

**Duplicate**:
A second **record** for somebody who is there already. The same email address, profile or web domain is certain, and nobody can add it twice. The same name or phone number is only a hint.

**Trash**:
Where a deleted **record** waits for 30 days. It can be brought back from there with everything it had.
_Avoid_: Archive, bin

**Erase**:
To remove a **record** in the **trash** for good, with all that its **history** says about it. A **contact** also goes out of every **deal** that they were in, which then says "Removed contact", and out of every **note**, **task** and name of a **file**. What was only about them is erased with them. Nobody can undo it, and no **agent** can do it. Deleting only moves to the trash.
_Avoid_: Purge, delete permanently

## Company operations

**Knowledge**:
The **block** where people and their agents maintain company guidance, decisions and explanations, with links to the sources behind them.

**Projects**:
The **block** for coordinating work on a product, a client engagement or an internal initiative.

## Agents and automations

**Automation**:
Repeatable work that a person, a schedule or an event can start. It can act across **blocks** and ask a person for a decision.

**Automations block**:
The optional **block** where people create and manage **automations** across the **workspace**. Other **blocks** can run their own scheduled work independently.

**Agent**:
A program that a person already uses and that acts for them, such as Claude Code or Codex. It is never part of Snowblocks.
_Avoid_: Personal agent, assistant, bot

**Connected agent**:
An **agent** that one person allowed to use one **instance** as them, through **Snowblocks MCP**. It can do what they can, except change passwords and sign anyone in. They can disconnect it at any time.
_Avoid_: Integration, service account

**Snowblocks MCP**:
The interface through which a **connected agent** uses Snowblocks.
