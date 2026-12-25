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

**Instance administrator**:
A person who manages an **instance** and its **user accounts**. Access to a **workspace** still requires **membership**.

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
An independently useful app in a **workspace**. Each app is a block in its own right, whether it is a **native block**, an **external block** or a **custom block**.

**Native block**:
A **block** that Snowblocks builds and maintains, such as **Leads** or **CRM**.
_Avoid_: Official block, built-in block

**External block**:
A **block** that opens a web app the team already uses. The app and its data stay with that service. One app can have several, such as two accounts, each under its own name.
_Avoid_: Third-party block

**Workspace block**:
A **block** that everyone in the **workspace** has, added by an Owner or Admin. **Native blocks** and **custom blocks** are always workspace blocks.
_Avoid_: Shared block, team block

**Personal block**:
An **external block** that one member added for themselves. Only they see it, and it goes when their **membership** ends. An Owner or Admin can turn one of their own into a **workspace block**, and nothing turns it back. A member can have a personal block and a **workspace block** for the same app.
_Avoid_: Private block

**Custom block**:
A **block** that someone other than Snowblocks builds for Snowblocks, for their own **workspace** or for others.

**Community block**:
A **custom block** that its author has published as a **plugin** for other people to install.

**Folder**:
A collection of **blocks** a member groups together in their **personal layout**. A folder changes where that member finds a block and has no effect on access.

**Personal layout**:
One member's arrangement of the **blocks** they have in a **workspace**. The order and **folders** follow that member across **clients** and leave other members' layouts unchanged. A member can take a **workspace block** off their own rail and put it back. It stays in the workspace, and search and links still open it. Resetting the layout gives the one a new member gets, with their own **personal blocks** at the end.

**Plugin**:
An installable package that can add one or more **blocks** or extend what an existing **block** can do.

## Go-to-market blocks

**Leads**:
The **block** for finding, researching and qualifying prospects. A prospect can stay in Leads without entering the **CRM**.

**Outreach**:
The **block** for initiating conversations and following up across email, phone, messaging and social channels. It includes calling and campaign sequences.

**CRM**:
The **block** for managing relationships, active sales opportunities and customer follow-ups.

**Advertising**:
The **block** for managing paid campaigns across ad platforms, including budgets, placement and results.

**Content**:
The **block** for planning, preparing, publishing and measuring organic content.

**Booking**:
The **block** for sharing availability, scheduling meetings and sending invitations.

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

**Snowblocks MCP**:
The interface through which a person's agent can use Snowblocks on their behalf, within the access they grant.
