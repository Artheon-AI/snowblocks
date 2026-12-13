# Suite agents: Gemini in Workspace, Copilot Studio, Slackbot, Asana AI Teammates, monday agents

[Market survey](../README.md) · [Business suites](business-suites.md) · [Knowledge and search](../blocks/knowledge.md) · [Supervised work](ai-coworkers.md)

*Research snapshot: 13 December 2026. Covers the agent layers that the big work suites now ship inside their own products: Google's Gemini agent, minis and Workspace Studio flows; Microsoft Copilot Studio autonomous agents; Slack's AI Slackbot; Asana AI Teammates; and monday.com agents with Agent Factory. Vendor documentation was read on 13 December 2026. Pages that refused automated reads (help.asana.com article bodies, support.monday.com, Seeking Alpha) are cited only through their indexed search excerpts, and are marked as such. X posts from a separate discovery pass were used only as leads. They are summarised briefly in §8 and not quoted.*

---

## 0. How to read this chapter

**What this chapter traces.** Every product here takes one recurring request through the same six stages:

1. **Request:** who or what starts the run (a schedule, an email, an assignment, a mention, a data change).
2. **Context:** what the agent can read, and under whose identity.
3. **Tools:** what it can change, inside the suite and outside it.
4. **Approval:** where a human is asked, on which surface, and what happens on no answer.
5. **Return:** where the result lands and who can see it.
6. **Failure and the bill:** what stops a run, how the user finds out, and what each run costs.

**The reference journey.** One request is used as a probe across all five products: *"Every Monday at 8:00, read last week's client email and task changes for Client X, draft a status update, let me approve it, send it to the client, and file a copy."* It is a normal agency or founder chore. It touches a recurring trigger, cross-app context, an external send, an approval gate, and a filed artifact. Each section says how far a product gets with it.

**Evidence labels.**
- **[Doc]** vendor documentation or help center.
- **[Vendor]** vendor blog, press release or marketing page.
- **[Press]** independent reporting.
- **[3P]** third-party consultant or reviewer.
- **[Forum]** dated community thread (anecdote).
- **[Inference]** this chapter's reading of the evidence.
- **[Unknown]** not established from public sources.

---

## 1. Status at a glance (13 Dec 2026)

| Component | Status | Evidence |
|---|---|---|
| **Gemini agent in Workspace** | Phased global rollout from 9 Dec 2026. No "GA" label. Business Standard/Plus self-service first. | [Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace) |
| **Gemini minis** (personal and team) | **Preview.** Google says team minis come first, with personal minis "in waves over the coming weeks". Press reports disagree on the order. | [Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace); [9to5Google](https://9to5google.com/2026/12/09/gemini-agent-google-workspace/); [Android Authority](https://www.androidauthority.com/gemini-agents-minis-google-workspace-3744493/) |
| **Google Workspace Studio** (flows) | GA in Business and Enterprise editions since the 19 Mar 2026 update. Connector steps are labelled Beta. Some admin controls are still "will support". | [Workspace Updates](https://workspaceupdates.googleblog.com/2025/12/workspace-studio.html); [Aug 2026](https://workspaceupdates.googleblog.com/2026/08/new-enterprise-security-controls-for-Workspace-Studio-enable-expanded-collaboration-use-cases.html) |
| **Copilot Studio event triggers** (autonomous agents) | **Preview** (Oct 2026 what's-new entry). | [Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new) |
| **Copilot Studio "Request for information"** | **Preview** (Nov 2025 entry). The doc page itself has no label. | [Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new); [Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/flows-request-for-information) |
| **Copilot Studio multistage and AI approvals** | **Preview**: "All of these capabilities are in preview." | [Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/flows-advanced-approvals) |
| **Copilot Studio computer use** | **GA** since May 2026. Standalone computer-use tools are Preview. | [Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new) |
| **Slackbot (AI)** | **GA** on Business+ and Enterprise+ from 13 Jan 2026. Free and Pro get trial or preview access only. | [Vendor](https://www.salesforce.com/news/press-releases/2026/01/13/slackbot-announcement/); [Doc](https://slack.com/help/articles/53579676130195-Slackbot-limits-and-credit-usage) |
| **Slackbot MCP client** | **GA** 17 Jun 2026. | [Vendor](https://slack.com/blog/news/slackbots-mcp-client) |
| **Slackbot recurring Tasks** | Documented "on all plans". No status label. | [Doc](https://slack.com/help/articles/56644676445715-Automate-recurring-tasks-with-Slackbot) |
| **Asana AI Teammates** | Beta from Sep 2025, then sold on Starter, Advanced, Enterprise and Enterprise+ by Q3 2026. No exact GA date was found in a readable primary source. | [Forum, 30 Sep 2026](https://forum.asana.com/t/asana-quarterly-release-maximize-productivity-with-ai-built-into-the-way-your-team-works/1156808); [Vendor, 2025](https://asana.com/press/releases/pr/asana-announces-new-ai-teammates-collaborative-agents-that-deliver-results) |
| **monday agents** (in-platform builder) | "Currently in Beta" at the 11 Mar 2026 press release. Credit billing started 8 Jun 2026 on Pro and below. Current label [Unknown]. | [IR](https://ir.monday.com/news-and-events/news-releases/news-details/2026/monday-com-Welcomes-AI-Agents-to-Its-Platform-Marking-a-Shift-in-How-Work-Gets-Done/default.aspx); [Doc excerpt](https://support.monday.com/hc/en-us/articles/29544502265746-AI-Credits) |
| **monday Agents API** | **Pre-release.** `agents` query arrives in API `2027-01`. Other operations are `dev` only. | [Doc](https://developer.monday.com/api-reference/reference/agents) |
| **monday Agent Factory** (standalone) | Sold on Free, Squad and Force tiers. No beta label on the pricing page. | [Vendor](https://monday.com/w/agentfactory/pricing) |

**Pattern [Inference].** By December 2026 every suite had shipped a chat agent as GA. The parts that run unattended and on a schedule were still mostly preview: Copilot Studio event triggers and approvals, and Gemini minis. Slack and Google Workspace Studio are the exceptions. Both offer recurring automation as a normal feature, with hard per-user run caps.

---

## 2. The reference journey across five products

| Stage | Gemini minis / agent | Workspace Studio flow | Copilot Studio autonomous agent | Slackbot Tasks | Asana AI Teammate | monday agent |
|---|---|---|---|---|---|---|
| **Monday 8:00 trigger** | Scheduled, recurring, long-running work is claimed. The event-trigger detail is unclear (§3.1). | **On a schedule** starter | **Recurrence** trigger (Preview) | **At a specific time** | Recurring task assigned to the Teammate | Scheduled run implied in a vendor scenario. Trigger catalog via API. |
| **Run-as identity** | Personal: the user. Team: the mini's own Workspace account. | The flow owner. Least-privilege agent identity on new flows. | **Maker's credentials** only, for event triggers | The member | The **triggering user's** permissions | Own `api_token` identity for connected agents. In-platform: board-scoped roles. |
| **Read email** | Gmail, and threads forwarded to the team mini | Gmail starter and steps | Outlook connector actions the maker set up | Only through connected apps or MCP. Slackbot help lists calendar and docs, not mail reading. | Gmail and Outlook Mail integrations | Gmail via Agent Factory integrations |
| **Draft** | Docs, Gmail drafts | **Draft an email** step | Agent action or generative step | Canvas or email draft | Comment, subtask or doc | Item update |
| **Approve** | Confirmation card: *Allow once / Allow for this task / Allow always / Deny* | Approvals hub, if admin policy is *Always* or *Let user decide* | Outlook form (RFI), or Teams, Outlook and Power Automate (approvals) | Canvas **Confirm**. Other approvals undocumented. | Explicit approval for "privacy-sensitive" actions. List not published. | Review after the run in the activity log. No documented gate before the action. |
| **External send** | Sends "as you" after the gate | **Reply to email** or send, approval-gated outside the org | Connector send under the maker's identity | Email drafting. Sending unconfirmed. | Through the mail integration [Unknown gate] | Agent Factory "emails handled" |
| **File the copy** | Mini's Drive: `Agents/[Agent]/[Task]` folder | Create a doc, Copy a file | Connector action (SharePoint, OneDrive) | Canvas or Lists | Task, attachment, Office file in SharePoint or OneDrive | Board item or doc |
| **Run cap or meter** | Weekly agent limits [3P] | 25 flows, a daily run cap with no published number, 100 steps | Copilot Credits per action. Blocking at 125% of prepaid capacity. | 15 automatic task runs per day | AI Requests pool. Pauses at 100%. | AI credits ($0.01 each). Pauses at 100%. |

[Inference] Only two products document a pause that holds a run open while a named human decides: Copilot Studio (RFI and approvals, both preview) and Gemini (confirmation cards in preview minis). Workspace Studio documents an approvals hub as an admin-policy gate. Slack documents a confirm step only for edits to shared canvases. Asana states the principle ("explicit user approval") but publishes no list of actions. monday's docs describe review after the run.

---

## 3. Google: Gemini agent, minis and Workspace Studio

Google now ships two separate agent surfaces that overlap. **Workspace Studio** is a deterministic flow builder: a starter, then steps, with AI steps inside. The **Gemini agent and minis** are goal-driven and run under persistent identities. They meet in the Studio UI: Flavio Copes' walkthrough puts mini management under *studio.workspace.google.com > Agents* ([3P](https://flaviocopes.com/gemini-minis/)).

### 3.1 Gemini agent and minis (preview, 9 Dec 2026)

**What shipped.** Google announced "the Gemini agent and minis in Google Workspace" on 9 Dec 2026. The agent takes "an objective, rather than step-by-step instructions" and works across Gmail, Chat, Docs, Sheets, Slides, Drive and Calendar. It is grounded by "Workspace Intelligence", with Drive described as "personal and institutional memory" ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace)). It runs in the cloud, not on the device ([9to5Google](https://9to5google.com/2026/12/09/gemini-agent-google-workspace/)). It can reach third-party systems through MCP connectors to Jira, Microsoft 365, Salesforce, ServiceNow and Slack, and admins must authorise each connector ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace); [3P](https://flaviocopes.com/gemini-minis/)). Admins can opt in to Claude models as well as Gemini. That requires pay-as-you-go usage and third-party models to be turned on in the Gemini admin console ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace)).

**Two identity models.** This is the most consequential design choice in the chapter.
- **Personal minis** run "under your own Workspace identity", with access "only to the tools and files you grant". They "cannot send external communications without your explicit approval" ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace)).
- **Team minis** each get "their own verified Workspace account", an email address (Google's example is `name@agents.yourcompany.com`), Drive storage, Calendar and "a cloud computer". They start with zero access to private data. You onboard one the way you would a new hire: share Drive folders, forward threads, invite it to a Chat space ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace); [Dev blog, 11 Dec](https://www.devalnath.com/blog/gemini-agent-minis-workspace)).
- Flaviocopes reports caps of 25 personal and 8 team minis per user. It also reports that admin docs call them "personal agents" and "coworker agents" ([3P](https://flaviocopes.com/gemini-minis/)). Google's blog does not state these caps.

**Reference journey with a team mini, step by step.** Assembled from Google's blog plus Flaviocopes' reading of the admin and help docs. Flaviocopes says he could not test it himself (no US tenant), so treat the screen labels as [3P].

1. **Admin unlocks creation.** For enterprise orgs, team mini creation "is off by default" ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace)). The reported path is *admin.google.com > AI and agents > Settings > Gemini agents > Agent creation > "Allow users to create Coworker agents"*. New Business customers who signed up after 7 Dec 2026 manage agents in *gemini.admin.google.com* instead ([3P](https://flaviocopes.com/gemini-minis/)).
2. **Create.** Describe the mini "with a natural-language prompt" and give it a "character avatar" ([9to5Google](https://9to5google.com/2026/12/09/gemini-agent-google-workspace/)). Set a name and a description of its standing responsibilities ([3P](https://flaviocopes.com/gemini-minis/)).
3. **Wait.** About 10 minutes pass before a new team mini can send or receive email ([3P](https://flaviocopes.com/gemini-minis/)).
4. **Grant context.** Share the Client X Drive folder as Viewer, Commenter or Editor. Forward or CC client threads to the mini's address. Add trusted contacts under *Manage agent > Trusted contacts > "+ Add people or spaces"*. By default only the mini's manager can trigger it by email. Mail that fails SPF, DKIM or DMARC is "silently ignore[d]" ([3P](https://flaviocopes.com/gemini-minis/)).
5. **Schedule.** Google says "Scheduled, recurring, and long-running workflows keep moving even after you close your laptop" ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace)). Flaviocopes says event-triggered flows for minis are "not supported yet". Routines are written in plain English ([3P](https://flaviocopes.com/gemini-minis/)).
6. **Draft.** The mini writes in a Doc. With Commenter access its changes arrive as suggestions. With Editor access it edits directly, and Editor access "never creates suggested edits" ([3P](https://flaviocopes.com/gemini-minis/)). Edits show in version history ([Android Authority](https://www.androidauthority.com/gemini-agents-minis-google-workspace-3744493/)).
7. **Approval gate.** Google's own example: the agent drafts outreach and "pauses at a clear confirmation gate" before email "goes out as you". It pauses a second time before sending the calendar invite ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace)). Flaviocopes reports how the cards work:
   - Cards appear before sending email, sharing a file, changing calendar guests, editing an external Jira ticket, or moving a file to Trash.
   - The user must click **Allow once**, **Allow for this task**, **Allow always** or **Deny**. Typing "yes" or "go ahead" in chat does nothing.
   - "Allow always" covers one recipient or one file. Each agent holds up to 500 such rules, and each expires after 90 days.
   - Trash always asks. Permanent delete is always blocked.
   - Source: [3P](https://flaviocopes.com/gemini-minis/).
8. **Return.** Results arrive in the Chat thread, "with the whole team seeing progress and results" ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace)). Files go to a private Drive folder `Agents/[Agent name]/[Task]` with sharing off. A 1:1 DM shows live progress and a **Stop** button ([3P](https://flaviocopes.com/gemini-minis/)).
9. **Audit.** A 7-day activity log (*Manage > Activity*) records URLs visited, searches and drafts ([3P](https://flaviocopes.com/gemini-minis/)). Admins get HITL rule configuration, usage and spend views, and audit trails in *gemini.admin.google.com* ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace)).

**Data ownership and offboarding [3P].** Flaviocopes reports the following, as his reading of Google's admin docs ([3P](https://flaviocopes.com/gemini-minis/)):
- Suspending a mini wipes its VM and stored context.
- Deleting a mini is permanent.
- A domain merger deletes all agents, schedules, memory and task history.
- Vault cannot search, retain or hold agent prompts, tasks or schedules.
- Turning Gemini Beta off blocks new agents but leaves existing ones running.

[Inference] Taken together, a team mini's working memory is not a retained business record. Only its Drive output and sent mail are.

**Plan and platform boundaries** ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace) unless noted):
- **First access:** new self-service Business Standard and Business Plus customers get the agent inside apps and standalone.
- **Business Starter:** standalone agent only.
- **Existing eligible Business and Enterprise customers:** phased "over the coming weeks", or through Gemini Beta, "starting with Plus plans".
- **Excluded:** Enterprise Starter, Education and personal Google One.
- **US-only, per Flaviocopes:** eligibility is limited to US-headquartered organisations with US-based admins and users ([3P](https://flaviocopes.com/gemini-minis/)).
- **Compliance gaps:** residency and compliance controls for regulated organisations arrive "progressively in early 2027". Custom DLP is "coming soon". Flaviocopes lists HIPAA/BAA, SOC, ISO, FedRAMP and Data Regions as not yet covered for minis.
- **Limits:** weekly agent limits reset Sunday 00:00 PT. Promotional higher limits run to 31 Jan 2027. An "AI Expanded Access" add-on raises them. No per-run price is published ([3P](https://flaviocopes.com/gemini-minis/)).

**Contested facts. Do not resolve these from one source:**
- *Which minis come first.* Google says team. 9to5Google and Android Authority say personal ([9to5Google](https://9to5google.com/2026/12/09/gemini-agent-google-workspace/); [Android Authority](https://www.androidauthority.com/gemini-agents-minis-google-workspace-3744493/)).
- *Browser and computer use.* Google gives team minis "a cloud computer" and says browsing runs "inside isolated, temporary sandboxes". Flaviocopes says Google's beta page lists browser and computer use as unsupported ([3P](https://flaviocopes.com/gemini-minis/)).
- *MCP on team minis.* Flaviocopes says team minis do not support external MCP connectors yet. Google's post gives no caveat.
- *Who can email a team mini from outside.* TechTimes notes Google's posts "don't say who can email them", and asks whether hidden instructions in an inbound email could steer a mini ([Press, 10 Dec](https://www.techtimes.com/articles/332442/20261210/gemini-agent-rollout-gives-ai-team-minis-work-email-googles-posts-dont-say-who-can-email-them.htm)).

### 3.2 Workspace Studio flows (GA, with beta parts)

**Build path** ([Doc](https://support.google.com/workspace-studio/answer/16447954?hl=en)):
1. Go to *studio.workspace.google.com* and click **New flow**.
2. Click **Starter** to pick the trigger.
3. Click **Choose a step**. Insert variables with the **Variables +** chip, for example "Step 1: When I get an email > Email subject".
4. Rename the flow with the pencil icon.
5. Optionally click **Test run > Start**. "Run Completed" means success.
6. Click **Turn on**.

Google's worked example has an Invoice email produce a Gmail draft.

**Starters** ([Doc](https://support.google.com/workspace-studio/answer/16765661?hl=en)):
- **Start manually**: Gemini Beta only.
- **On a schedule**
- **When I get an email**: filters on words, attachments and size. Only default Gmail labels work; custom labels do not.
- **When I get a chat message**, **When I'm mentioned**, **When an emoji reaction is added**
- **When someone joins a space**: work and school accounts only.
- **When a sheet changes**, **When an item is added to a folder**, **When a file is edited**, **When an item in a folder is edited**
- **Based on a meeting**, **When meeting outputs are ready** (work and school only)
- **When a form response comes in**

Each flow has exactly one starter.

**Steps:**
- **AI steps:**
  - **Ask Gemini** returns Text or List; a List can loop through **Repeat for each**.
  - **Ask a Gem** is deprecated, with "Action required by March 2027".
  - **Decide**, **Extract**, **Summarize**, **Recap unread emails** (it exists because Ask Gemini cannot tell read from unread).
  - **Create with Gemini**, **Deep Research**.
  - Source: [Doc](https://support.google.com/workspace-studio/answer/16431105?hl=en); [Doc](https://support.google.com/workspace-studio/answer/16765661?hl=en).
- **Control steps:** **Check if**, **Filter a list**, **Wait until**.
- **App actions:**
  - Calendar: **Block time**, **Set up a meeting**, **Add guests to a meeting**.
  - Chat: **Notify me in Chat**, **Send a message**, **Post in a space**, **Reply to a message**.
  - Docs: **Create a doc**, **Add to a doc**.
  - Drive: **Add email attachments to Drive**, **Create a folder**, **Copy a file or folder**, **Move files or folders**.
  - Gmail: **Draft an email**, label, read state, star and archive actions.
  - Source: [Doc](https://support.google.com/workspace-studio/answer/16765661?hl=en).
- **Added 2 Sep 2026:** **Reply to email** and **Send a Chat reply** (with Markdown), plus Drive copy and move steps ([Workspace Updates](https://workspaceupdates.googleblog.com/2026/09/automate-drive-gmail-and-google-chat-actions-with-new-steps-in-Workspace-Studio.html)).
- **Third-party:** connector steps for Asana, Confluence, Jira, Mailchimp and Slack, all labelled Beta and limited to work accounts. These appear in the page's tail, which was read only in summary. Webhooks and Apps Script custom steps are also available ([Workspace Updates](https://workspaceupdates.googleblog.com/2025/12/workspace-studio.html)).

**Context rule.** Ask Gemini and Ask a Gem default to web plus Workspace plus connector data. Setting **Web only** keeps Workspace data out of the prompt ([Doc](https://support.google.com/workspace-studio/answer/16431105?hl=en)).

**Approval** ([Doc, updated 10 Dec 2026](https://knowledge.workspace.google.com/p/studio-require-user-approval); [Vendor blog, 26 Aug 2026](https://workspace.google.com/blog/identity-and-security/defend-against-agentic-risks-with-multi-layered-protections-in-google-workspace-studio)):
- **Admin path:** *Apps > Google Workspace > Workspace Studio > Collaboration & approvals*.
- **Three categories:**
  - **Sensitive steps** (steps that share data with external users). Default: **Let user decide**.
  - **Custom steps.** Default: **Never**.
  - **Third-party Connectors steps.** Default: **Never**.
- **Values:** **Always**, **Let user decide** (approve once, approve permanently, or deny) and **Never**.
- **Gap:** Google notes that for sensitive steps, "Let user decide" currently behaves like Always.
- **Where requests appear:** in a dedicated **approvals hub** page inside Studio.
- **Collaboration steps setting:** set to **Restricted**, it blocks sends to other recipients, posts in spaces, edits to shared files and calendar guests. A blocked step stays in the editor with an "administrator blocked" error.
- **Propagation:** changes take up to 24 hours.

**Identity.** From August 2026, newly created flows run under a "least-privilege agent identity" with scoped OAuth. The flow name shows as the actor (Beta attribution, on by default). An **Agent access management** dashboard lets admins suspend flows or revoke scopes. Existing flows get this "in the future" ([Workspace Updates, 17 Aug 2026](https://workspaceupdates.googleblog.com/2026/08/new-enterprise-security-controls-for-Workspace-Studio-enable-expanded-collaboration-use-cases.html)).

**Failure and recovery** ([Doc](https://support.google.com/workspace-studio/answer/16430806?hl=en); [Doc](https://support.google.com/workspace-studio/answer/16765942?hl=en)):
- **Where failures show:** a red dot on the Studio icon in Gmail, a message on **My flows**, and a red dot on **Activity**.
- **Errors named:**
  - "After trying several times, your flow couldn't complete this run"
  - "Flow was automatically turned off because it hasn't run in 6 months"
  - "This flow was suspended by your Workspace admin"
  - A prompt cap of ~144,000 characters, including content pulled in through variables
  - "Couldn't turn on flow" when the user already has 100 flows on, or 25 active Gmail-starter flows
- **Prompt injection:** a classifier "instantly halts flow execution" on suspected injection ([Vendor](https://workspace.google.com/blog/identity-and-security/defend-against-agentic-risks-with-multi-layered-protections-in-google-workspace-studio)).
- **Limits:** a maximum of 25 created flows and 100 steps per flow. The limits page conflicts with the troubleshooting page's "100 flows turned on". When the unpublished **daily run limit** is reached, "your active flows stop running" until the 24-hour reset.
- **Dismissal:** a flow counts as "with issues" until the user dismisses the warning.
- **Enforcement date [3P]:** a third-party post dated 17 Oct 2026 says Google's AI-limits page shows Studio on "Promotional access", with enforcement from 1 Nov 2026. It also says the date earlier pointed to 1 Sep 2026, and it claims a 20-step cap that conflicts with Google's 100 ([3P](https://superdupr.com/blog/google-workspace-studio)).

**Reference journey verdict [Inference].** Feasible as a flow: **On a schedule** → Gmail search via Ask Gemini → **Draft an email** → a human sends it from Gmail drafts. The draft itself is the approval surface. The alternative is a **Reply to email** step with the external-send approval. Not feasible natively: reading Asana or monday task changes, except through Beta connectors.

---

## 4. Microsoft Copilot Studio: autonomous agents

**What a recurring agent is here.** An agent with *generative orchestration* turned on, plus one or more **event triggers**. Each trigger fires a Power Automate flow, which sends "a JSON or plain text message" payload to the agent as if a user had typed it ([Doc, updated 4 Nov 2026](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-triggers-about)).

**Reference journey, step by step.**
1. **Environment prerequisites.** Generative orchestration on. Solution-aware cloud flow sharing on. Available triggers depend on the admin's Power Automate data policies ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-triggers-about)).
2. **Add the trigger.** Choose **Recurrence**. Other listed triggers include "When an item is created in SharePoint", "When a file is created in OneDrive", "When a task is completed in Planner", and Dataverse "When a row is added, modified or deleted". Each trigger carries default payload text, for example "Use content from `Body`", plus optional *payload instructions* that apply to that event only ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-triggers-about)).
3. **Define tools.** The agent "does not create new actions". The maker defines the actions and topics it may pick from. Microsoft advises fewer than 15 consecutive actions. Workflows and MCP servers can be added as tools (preview, Jul 2026) ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-triggers-about); [Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new)).
4. **Identity.** "Event triggers can only use the agent maker's credentials for authentication." Actions must use maker authentication "that doesn't require user input". An action that needs user sign-in stops the session ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-triggers-about)). An October 2026 what's-new entry says autonomous agents can be shared so others run them "with their own credentials". That conflicts with the triggers page ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new)). From July 2026, every new agent automatically gets a **Microsoft Entra Agent ID**, with no environment-level opt-out. An agent's own account, with a mailbox and Entra identity, is in Preview (Oct 2026) ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new)).
5. **Publish.** Triggers do nothing until the agent is published ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-triggers-about)).
6. **Pause for a human.** Two preview mechanisms, both available only inside *agent flows*:
   - **Request for information** (*Insert a new action > Human review*). Fields are **Title** (the email subject), **Message** and **Assigned to**. Inputs can be Text, Yes/No, Email, Number or Date. "All requests are currently sent via Outlook only." The first responder wins and later responses are ignored. Requests cannot go outside the tenant. No timeout or reject path is documented ([Doc, updated 15 Oct 2026](https://learn.microsoft.com/en-us/microsoft-copilot-studio/flows-request-for-information)).
   - **Run a multistage approval.** Stages can be **Manual** ("First to respond" or "Everyone must approve") or **AI** (Approve or Reject with a rationale, and possibly "Analysis failed"). Approvers respond in the **Teams approvals app**, **Outlook** or the **Power Automate portal**. Limits: no attachments, no ALM, and no sharing (imported flows must recreate the approval). "Without sufficient Copilot Credits your approval stalls and doesn't proceed" ([Doc, updated 15 Oct 2026](https://learn.microsoft.com/en-us/microsoft-copilot-studio/flows-advanced-approvals)).
   - **Computer-use human supervision** is the one documented case with an expiry. It emails a reviewer when the agent detects potentially harmful instructions. If no one answers within the response time limit, the run stops ([Doc, updated 5 Dec 2026](https://learn.microsoft.com/en-us/microsoft-copilot-studio/computer-use)).
7. **Return.** Results are whatever the agent's actions produce, such as a sent email, a To Do task or a SharePoint file. No separate results inbox is documented. The **Activity** page shows "a step-by-step record of your agent's triggers and reactions", with an activity map that flags missing inputs. Agent flows can use asynchronous responses to run past the two-minute limit ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-triggers-about); [Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new)).

**Computer use** ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/computer-use)):
- **Setup:** *Tools > Add tool > New tool > Computer use*, with **Name**, **Description**, **Model** and **Instructions**.
- **Machine:** managed through Power Automate machines. The Windows 365 for Agents MCP server is GA (Jun 2026).
- **Credentials:** **Maker-provided** (the default) or **End user**. Microsoft warns that sharing with maker credentials lets others "act with the original author's access".
- **Secrets:** stored in Power Platform internal storage or **Azure Key Vault**.
- **Models and cost:** OpenAI CUA, GPT-6 Sol and Claude Sonnet 4.5 are GA at 5 credits per step. Claude Opus 4.6 is Experimental at 15 per step.
- **Limits:** not supported in agents published to Microsoft Copilot or Teams, and no coauthoring.

**The bill** ([Doc, updated 4 Dec 2026](https://learn.microsoft.com/en-us/microsoft-copilot-studio/requirements-messages-management); [Pricing](https://www.microsoft.com/en-us/microsoft-365/copilot/pricing/copilot-studio); [Licensing](https://www.microsoft.com/licensing/guidance/Microsoft-Copilot-Studio)):

| Meter | Copilot Credits |
|---|---|
| Classic answer | 1 |
| Generative answer | 2 |
| Agent action | 5 |
| Tenant graph grounding | 10 |
| Agent flow actions | 13 per 100 |
| Computer use step | 5 (standard) / 15 (premium) |
| Reasoning models | +10 per 1,000 billed tokens |

- **Price:** packs of 25,000 credits at $200 per tenant per month. Pay-as-you-go at $0.01 per credit.
- **Triggers are messages:** each trigger payload is "processed like a message from a user". A recurrence every 10 minutes bills every 10 minutes ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-triggers-about)).
- **Failed polls bill too:** each agent-flow trigger execution counts as one flow action, "including failed polling evaluations".
- **The M365 Copilot licence does not cover autonomous runs.** The no-charge column applies only when a licensed user is interacting. Autonomous runs "are charged at the standard rate, even for licensed users".
- **Enforcement:** at 125% of prepaid capacity, the environment's agents are blocked. Pay-as-you-go environments are not blocked. Spend caps are now also set from the Microsoft 365 admin center's Cost management, with policies that are opt-in per scope ([Doc, updated 10 Dec 2026](https://learn.microsoft.com/en-us/copilot/plan/usage-based-billing-overview-copilot-credits)).

**Failure modes in the wild.**
- **[3P, 28 Aug 2026]** Frontrow recounts a consultant's agent wired to a Teams channel. It replied to its own posts "every minute or so, for about three and a half hours": 16,376 credits, about AU$250. Billing data lagged about a day. Building and preview-testing had used ~447 credits before the loop started. Frontrow lists the cap controls: per-agent monthly limits under *Power Platform admin centre > Licensing > Copilot Studio > Manage Agents* ("off by default"), 90% notifications (not on by default), blocking the Copilot Studio connector in data policy, and unlinking the billing policy as an emergency stop ([3P](https://frontrowtech.com.au/insights/copilot-studio-bill-shock-diagnose-cap-spend); the original post is at [CIAOPS](https://blog.ciaops.com/2026/08/21/stung-by-my-own-stupidity/), not read).
- **[Forum]** "Agent trigger executes only in test mode." Flow run history shows the trigger fired, but "Copilot Studio ignores this execution" in production ([Power Platform Community](https://community.powerplatform.com/forums/thread/details/?threadid=53ea803c-ee00-f011-bae3-7c1e5248e2ba)).
- **[Forum, 2026]** A Microsoft Q&A answer: "there isn't a supported capability to automatically start a conversation with an agent on a recurring schedule". The workaround is to schedule the flow instead ([Q&A](https://learn.microsoft.com/en-gb/answers/questions/5933189/scheduled-prompt-trigger-not-working-for-custom-co)).
- **[Forum, Dec 2026]** Another Q&A answer: autonomous triggers are missing from some editors and are tied to the newer Microsoft Copilot harness, still in preview ([Q&A](https://learn.microsoft.com/en-us/answers/questions/6089984/no-aparece-la-opci-n-autonomous-agent-triggers-en)).

**Reference journey verdict [Inference].** Buildable: **Recurrence** → an Outlook connector search under the maker's identity → a generative draft → **Request for information** or a multistage approval in Outlook or Teams → a send action. The approval steps are preview. The send goes out as the maker, not as the account manager who approved. Credits accrue on every trigger. The Outlook-only RFI and the in-tenant limit mean a client cannot be the approver.

---

## 5. Slackbot (Slack / Salesforce)

**What it is.** The rebuilt Slackbot is a personal agent. It went GA for Business+ and Enterprise+ on 13 Jan 2026, rolling out through February ([Vendor](https://www.salesforce.com/news/press-releases/2026/01/13/slackbot-announcement/); [TechCrunch](https://techcrunch.com/2026/01/13/slackbot-is-an-ai-agent-now)). It can read "all of the public information in your workspace … (and any private information you can access)", and "no one using Slackbot can see anything they don't have permission to view" ([Doc](https://slack.com/help/articles/202026038-How-to-use-Slackbot)).

**Context sources** ([Doc](https://slack.com/help/articles/202026038-How-to-use-Slackbot)):
- Channels, DMs, canvases and Lists.
- Files: PDF up to 4.5 MB or 100 pages; CSV and TXT up to 1 MB; images up to 30 MB.
- Google or Outlook calendar.
- Salesforce.
- Installed apps and enterprise search sources.
- Box links, but only from the company's own `app.box.com` domain.

**Tools.**
- **Native actions** ([Doc](https://slack.com/help/articles/47249718368019-Manage-Slackbot-access-and-settings)):
  - Create and edit canvases.
  - Create Google Docs and Slides, and OneDrive Office files, once those accounts are connected.
  - Check availability and create, update or RSVP to calendar events.
  - Draft email. The admin toggle is labelled "Allow Slackbot to draft emails", so whether it can send is unconfirmed.
  - Read and write Salesforce records.
  - Internet search, which is off by default.
  - Deep research, up to 10 minutes, desktop only.
- **The MCP client** (GA 17 Jun 2026) lets Slackbot call tools from installed apps. Partners include Atlassian, Linear, Box, Canva, Docusign and Zoom, with Notion, Adobe, PagerDuty and Tableau Next listed as "coming soon". Members connect their own accounts ([Vendor](https://slack.com/blog/news/slackbots-mcp-client); [Doc](https://slack.com/help/articles/52414744085139-Connect-Slackbot-to-other-apps-with-MCP)).
- **The Slack MCP server and Real-Time Search API** (GA 17 Feb 2026) go the other way: outside agents can query Slack ([Vendor](https://slack.com/blog/news/mcp-real-time-search-api-now-available)).

**Recurring request** ([Doc](https://slack.com/help/articles/56644676445715-Automate-recurring-tasks-with-Slackbot)):
1. Click Slackbot and open the **Tasks** tab.
2. Click **Add Task > Create with Slackbot** and describe the task.
3. Review the draft and click **Create task**.
4. Triggers: *at a specific time*, someone joins a channel, a message is posted in a channel, an emoji reaction, or a list item is updated.
5. Hover a task to **Pause** or **Edit**. Delete it from the ⋯ menu.

Limits: "no limit on the number of tasks", but "fifteen automatic task runs per day", resetting at midnight local time. Tasks are "available on all plans", with access varying by plan. Where task output is delivered is not stated in the Tasks article. The MCP blog says output can be shared into a channel ([Vendor](https://slack.com/blog/news/slackbots-mcp-client)).

**Approval.**
- **Shared canvases:** "you'll need to click Confirm before new content is added." **Cancel** makes no change ([Doc](https://slack.com/help/articles/202026038-How-to-use-Slackbot)).
- **Approval bypass:** admins can allow members to skip repeated approvals with **Files approval bypass** ("Allow users to skip repeated action approvals") ([Doc](https://slack.com/help/articles/47249718368019-Manage-Slackbot-access-and-settings)).
- **MCP write tools:** no per-call confirmation is documented. Enterprise+ admins can set default permissions by tool class (read-only, write, other) and per tool. "Managing MCP server and tool access is not possible" on Pro, Business+ or Enterprise Select ([Doc](https://slack.com/help/articles/52414744085139-Connect-Slackbot-to-other-apps-with-MCP)).
- **Missing credentials:** "If someone doesn't have credentials for a restricted database or a third-party project, Slackbot blocks the request automatically" ([Vendor](https://slack.com/blog/news/slackbots-mcp-client)).

**Return.** Conversations are auto-named and stored in **History**. Output can be shared into channels or threads, and apps can render Block Kit tables and buttons. Prompts can be forwarded with **Forward as prompt**, and the recipient clicks **Send to Slackbot** ([Doc](https://slack.com/help/articles/202026038-How-to-use-Slackbot); [Vendor](https://slack.com/blog/news/slackbots-mcp-client)).

**Plan boundaries and metering** ([Doc](https://slack.com/help/articles/53579676130195-Slackbot-limits-and-credit-usage)):
- **Business+:** "15 messages to Slackbot per week" per member, resetting Monday 00:00.
- **Enterprise+:** no weekly or lifetime message caps.
- **Free and Pro:** access only "during a trial or preview". The allowance does not reset. After it runs out, users upgrade or turn on **Flex Credits** (this needs a connected Salesforce org, plus both a Slack admin and a Salesforce admin).
- **Action classes:** Standard actions are search, record, canvas, list, calendar and message actions, plus MCP calls. Advanced actions are deep research and third-party document creation. Advanced actions have "no limits … yet".
- **Conflict:** Salesforce's marketing page says Free and Pro users get "a set of included conversations" from "April" ([Vendor](https://www.salesforce.com/slack/slackbot/agent-orchestration/)). The help center describes trial or preview access only.

**Data handling.** "Always respects your permissions" ([Vendor](https://www.salesforce.com/news/press-releases/2026/01/13/slackbot-announcement/)). Internet search "may send your data outside of the FedRAMP authorization boundary" ([Doc](https://slack.com/help/articles/47249718368019-Manage-Slackbot-access-and-settings)). This pass did not find a model-training statement in the pages read [Unknown].

**Reference journey verdict [Inference].** A **Task** at 8:00 Monday can gather channel and DM traffic and draft into a canvas. Reading client email and Asana or monday changes depends on MCP-connected apps and each member's own connections. No documented gate holds an external email for approval. On Business+, the 15-messages-per-week allowance limits iteration. Whether the 15 daily automatic task runs also count against that allowance is [Unknown].

---

## 6. Asana AI Teammates

**Status history.**
- **Sep 2025:** announced in beta, with GA "expected in Q1 FY27" (roughly Feb–Apr 2026) ([Vendor](https://asana.com/press/releases/pr/asana-announces-new-ai-teammates-collaborative-agents-that-deliver-results)).
- **Oct 2025 beta:** access for AI Studio Pro customers "on a request basis", with a separate credit pool ([Forum, 10 Oct 2025](https://forum.asana.com/t/an-early-look-at-ai-teammates-aka-what-you-might-be-wondering-already-after-the-announcement/1102527)).
- **Q3 2026:** a release Q&A states "AI Teammates are available on Starter, Advanced, Enterprise, and Enterprise+ plans". The free Personal plan is excluded ([Forum, 30 Sep / 29 Oct 2026](https://forum.asana.com/t/asana-quarterly-release-maximize-productivity-with-ai-built-into-the-way-your-team-works/1156808)).
- **Plan conflict:** the product page says they are "available automatically as part of all paid plans" ([Vendor](https://asana.com/product/ai/ai-teammates)). The same Q&A says a user "may need an AI Teammates license assigned by an admin".
- **GA date:** a Seeking Alpha item is titled "Asana outlines AI teammates general availability" but was not readable ([title only](https://seekingalpha.com/news/4527894-asana-outlines-ai-teammates-general-availability-and-raises-fy-2026-guidance-amid-9-percent)). The exact GA date is [Unknown].

**Configure** ([Forum Q&A](https://forum.asana.com/t/asana-quarterly-release-maximize-productivity-with-ai-built-into-the-way-your-team-works/1156808)):
- **Find one:** the project's **Agents** tab, or a gallery of 30+ prebuilt teammates ([Vendor](https://asana.com/product/ai/ai-teammates)).
- **Integrations:** open the teammate and choose **Customize > Access > Apps**. Named integrations are Google Drive, OneDrive, Gmail, Google Calendar, Outlook Mail and Calendar, Slack, MS Teams, Canva and HubSpot. Notion is "Not at this time".
- **Skills:** a **Skills** tab with a Skills Library. You can upload `.md` instructions as a custom skill.
- **Memory:** a section on the profile.
- **Sharing:** a teammate is "private to its creator until shared". Customizing needs Admin or Editor access.
- **Limits:** a teammate cannot build rules.

**Request (triggers).**
- **Help center excerpt:** "Trigger on task assignment", "Trigger on @mention", and "Trigger on updates to objects that the Teammate is a collaborator on" ([Doc excerpt](https://help.asana.com/s/article/ai-teammates?language=en_US)).
- **Release Q&A:** triggers also include "a rule, a schedule, or a form submission". Recurring tasks assigned to a teammate are supported. A reply to an Asana notification email becomes a comment the teammate can act on. Standalone emails are not processed ([Forum](https://forum.asana.com/t/asana-quarterly-release-maximize-productivity-with-ai-built-into-the-way-your-team-works/1156808)).
- **Beta-era timing:** the teammate likes the task as an acknowledgement, posts a plan comment in about a minute, then works through subtasks in "5-15 minutes depending on complexity". Agents "won't respond to other agents". Users cannot pick the model ([Forum, Oct 2025](https://forum.asana.com/t/an-early-look-at-ai-teammates-aka-what-you-might-be-wondering-already-after-the-announcement/1102527)).

**Identity and approval.**
- "A teammate follows the permissions of the person who triggers it." It "can only use documents the triggering user can access" ([Forum Q&A](https://forum.asana.com/t/asana-quarterly-release-maximize-productivity-with-ai-built-into-the-way-your-team-works/1156808)).
- Asana's blog calls this a hard constraint: effective access is bounded by the triggerer, and "before performing any privacy-sensitive action, Teammates must get explicit user approval" ([Vendor, search excerpt](https://asana.com/inside-asana/ai-agents-built-for-teams-context-transparency)).
- Third-party integrations work only "within that user's own HubSpot permissions" ([Doc excerpt](https://help.asana.com/s/article/understanding-access-control-for-ai-teammates)).
- Which actions count as "privacy-sensitive" is not published in any readable page [Unknown].
- The product page claims "an identity, scoped permissions, spend controls, and an audit trail" for every teammate ([Vendor](https://asana.com/product/ai/ai-teammates)).

**Return.** Subtasks, comments, dependencies and blocked-work flags. Edits in projects where the teammate is an editor. Office files in SharePoint or OneDrive ([Forum Q&A](https://forum.asana.com/t/asana-quarterly-release-maximize-productivity-with-ai-built-into-the-way-your-team-works/1156808)). Results stay in the task graph, so the record of the work is the Asana task itself.

**Bill and failure** ([Forum Q&A](https://forum.asana.com/t/asana-quarterly-release-maximize-productivity-with-ai-built-into-the-way-your-team-works/1156808); [Doc excerpt](https://help.asana.com/s/article/understanding-asana-ai-requests-and-usage-allocation)):
- **Two meters:** Teammates and Dash use **AI Requests**. AI Studio uses **AI Credits**, a separate pool.
- **Enterprise allocation:** "5 AI Requests per user per month … capped at 250 per account", plus 200K AI Studio credits.
- **Starter Pack:** an "AI Teammates Starter Pack" covers up to 60 seats and 6,000 requests per month.
- **What counts:** one successful run on a task is one request. The pool does not roll over.
- **Alerts:** at 65%, 85% and 100%; the thresholds are fixed. "At the limit, request-based AI actions pause until the next reset." A recurring task showing **paused** "probably" hit the limit.
- **Overage cap:** admins can set the overage cap to $0.

**Practitioner signal [Forum].**
- *14 Sep 2026, Arthur_BEGOU (user, Product Ideas):* teammates "react to comments in the tasks they follow". One reacted to a user talking to themselves: "Noise" and "Cost. That run counted as a request." The post asks that the default flip from **act** to **check**. A reply on 15 Sep proposes read and write permission defaults by risk. No staff reply is visible ([Forum](https://forum.asana.com/t/ai-teammates-ask-before-acting-when-unsure-they-were-addressed/1155388)).
- *15–16 Oct 2026, ka_nishiyama:* setting up a daily summary report "requires a solid understanding of Asana's structure". A reply concedes the first configuration "can feel challenging" ([Forum](https://forum.asana.com/t/do-you-find-it-difficult-to-ask-ai-teammates-to-take-on-tasks/1158693)).
- *Late 2025 (thread ~a year old at snapshot):* teammates "can't be added via automation rules yet". This was later superseded by rule triggers ([Forum](https://forum.asana.com/t/adding-teammates-to-work-ai-teammates-as-collaborators-not-allowed/1114854)).
- *Oct 2025, partner Bastien_Siebman:* model choice is missing, which "turns the teammate into kind of a black box", and credit pools need someone watching them ([Forum](https://forum.asana.com/t/an-early-look-at-ai-teammates-aka-what-you-might-be-wondering-already-after-the-announcement/1102527)).

**Cross-system reach.** Asana closed its acquisition of StackAI, a no-code agent builder, on 28 May 2026. TechCrunch reported a ~$75M price; Asana did not state one. StackAI keeps its brand. Asana describes teammates pulling Work Graph context into StackAI workflows and writing results back ([TechCrunch](https://techcrunch.com/2026/05/28/asana-acquires-no-code-agent-builder-stack-ai/); [Business Wire](https://secure.businesswire.com/news/home/20260528515345/en/Asana-Acquires-StackAI-Adding-Cross-System-Execution-for-Human-Agent-Teams)). No teammate-level StackAI control was visible in the pages read [Unknown].

**Reference journey verdict [Inference].** A recurring Asana task assigned to a teammate on Monday can summarise project activity and draft the update as a comment or doc, using the Gmail or Outlook integration under the triggering user's grants. Whether it sends to the client and asks first depends on the unpublished "privacy-sensitive" list. Each weekly run spends one request. An Enterprise account capped at 250 requests per month is the binding constraint for a small team running many such tasks.

---

## 7. monday.com: agents, Agent Factory, Sidekick

monday sells three different agent products, and they are easy to confuse:

1. **monday agents (in-platform).** Built with the "monday agent builder" and run on boards. Beta at the 11 Mar 2026 announcement ([IR](https://ir.monday.com/news-and-events/news-releases/news-details/2026/monday-com-Welcomes-AI-Agents-to-Its-Platform-Marking-a-Shift-in-How-Work-Gets-Done/default.aspx)). They draw on monday **AI credits**.
2. **Agent Factory.** A standalone product with its own **Agent Credits**, its own terms, and no monday account required. Templates include Feedback collector, Support Specialist, RSVP agent and SDR Expert. Integrations are Gmail, Google Calendar and Slack ([Vendor](https://monday.com/w/agentfactory/pricing); [Doc excerpt](https://support.monday.com/hc/en-us/articles/29545836087570-Create-a-custom-AI-Agent-with-Agent-Factory)).
3. **monday sidekick.** The built-in assistant, which monday calls its "first operational AI agent" ([IR](https://ir.monday.com/news-and-events/news-releases/news-details/2026/monday-com-Welcomes-AI-Agents-to-Its-Platform-Marking-a-Shift-in-How-Work-Gets-Done/default.aspx)).

External agents such as Claude managed agents can also be imported and assigned. That path is a separate one in Beta ([Doc excerpt](https://support.monday.com/hc/en-us/articles/36885999990930-Bring-your-external-agent-into-monday-com); [Doc excerpt](https://support.monday.com/hc/en-us/articles/35543442178450-Importing-Claude-managed-agents-into-monday-com)).

**Build and request.**
- **Builder:** three steps: "Describe the role and triggers", "Connect relevant knowledge and integrations", "Test and refine" ([Vendor](https://monday.com/blog/ai-agents/monday-ai-credits/)).
- **Triggers:** assigning the agent to an item is the board trigger. Owners can grant others **Editor** or **Can use** roles ([Doc excerpt](https://support.monday.com/hc/en-us/articles/38411316441874-Run-and-manage-your-AI-agents)). A vendor scenario describes an agent that "runs once each workday without anyone needing to trigger it" ([Vendor](https://monday.com/blog/ai-agents/monday-ai-credits/)).
- **Agents API (pre-release):**
  - Agents start `INACTIVE` and must be activated.
  - `run_agent` is asynchronous: "the response only confirms that the run was accepted and enqueued".
  - Webhook trigger types are `chat`, `assigned` and `mention`. Automation is a third trigger path.
  - `deactivate_agent` records `inactive_reason` values: `ACCOUNT_LEVEL_BLOCKING`, `DEACTIVATED_BY_USER` and `RUNS_RATE_LIMIT_EXCEEDED`.
  - Source: [Doc, updated 5 Nov 2026](https://developer.monday.com/api-reference/reference/agents); [Doc](https://developer.monday.com/api-reference/docs/build-on-monday-with-ai).

**Identity and context.**
- **Connected agents:** a connected agent acts through its own `api_token`. Data it creates "is attributed to the agent". The agent "must have explicit access to the board — your own account's access does not carry over" ([Doc](https://developer.monday.com/api-reference/reference/agents)).
- **Resource grants:** set per board or doc, as `READ` or `READ_WRITE` (`add_agent_resource_access`).
- **Restricted columns:** an agent can edit one only if it is the board owner or is named in the column's permissions ([Doc excerpt](https://support.monday.com/hc/en-us/articles/38410374155026-Troubleshooting-AI-agents)).
- **External agents:** start with no access to account content. An admin must grant **External agents** permission in AI permissions ([Doc excerpt](https://support.monday.com/hc/en-us/articles/36885999990930-Bring-your-external-agent-into-monday-com)).
- **MCP:** platform MCP calls execute "in the context of the authenticated user … No privilege elevation is possible". Connecting through MCP "doesn't consume AI credits", but MCP calls count against API limits ([Doc](https://developer.monday.com/api-reference/docs/build-on-monday-with-ai); [Vendor](https://monday.com/blog/ai-agents/monday-ai-credits/)).

**Approval and return.**
- monday's human-in-the-loop guidance is to "Review each agent run in the Activity tab and refine its instructions before scaling it up" ([Vendor](https://monday.com/blog/ai-agents/monday-ai-credits/)). That is review after the run.
- The support docs point to a **Chats and activity** pane with a run log described as a transparent record of actions and reasoning ([Doc excerpt](https://support.monday.com/hc/en-us/articles/38410374155026-Troubleshooting-AI-agents)).
- No action-level approval step was found in any readable source [Unknown].
- A **Paused** agent can be edited but not run until it is taken live again ([Doc excerpt](https://support.monday.com/hc/en-us/articles/33347027353746-AI-Agents-on-monday-com)).
- Admins can see account-wide agent activity under *Administration → AI governance → Credits Usage* ([Vendor](https://monday.com/blog/ai-agents/monday-ai-credits/)).

**Bill and failure** ([Vendor, updated 1 Nov 2026](https://monday.com/blog/ai-agents/monday-ai-credits/); [Doc excerpt](https://support.monday.com/hc/en-us/articles/29544502265746-AI-Credits); [Vendor](https://monday.com/w/agentfactory/pricing)):
- **Credit price:** one AI credit costs $0.01.
- **Agent tasks:** Simple ~10–50, Intermediate ~50–150, Complex ~150–250, Extra complex ~250+ credits. "One run can include several tasks".
- **Other costs:** sidekick costs ~10–150+ per message. AI blocks cost 8 per action.
- **Monthly minimums** (for customers who joined on or after 6 May 2026): Basic 1,000, Standard 2,000, Pro 3,000.
- **Billing start:** agent credit consumption began 8 Jun 2026 for Pro and below. Enterprise was exempt at the time. A third party dates sidekick billing from 27 Jul 2026 ([3P](https://www.breeze.pm/articles/monday-ai-credits-run-out)).
- **Running out:** alerts come at 80% and 100%. "Some AI capabilities keep running for a short period", then credit-consuming usage pauses.
- **Agent Factory tiers:** Free (1 active agent, 200 Agent Credits), Squad ($49/month, 10 agents, 5,000), Force ($299/month, 75 agents, 30,000). An extra 10,000 credits cost $99/month. "When you reach your credit limit, your agents will pause." The Free tier's 200 credits conflicts with a "500 monthly credits" trial figure on the same page.

**Reference journey verdict [Inference].** A daily or weekly board agent can summarise item changes and write an update, attributed to the agent. Email to the client goes through Agent Factory's Gmail integration or an automation. No pre-send approval gate is documented, so the approval has to be modelled as a board status a human changes. That inference rests on missing documentation, not on a confirmed absence.

---

## 8. Cross-product patterns

### 8.1 Three identity models for the same request

| Model | Products | Consequence for the reference journey |
|---|---|---|
| **Run as the triggering human** | Asana Teammates, Slackbot, personal Gemini minis, monday MCP | Context matches what that person can see. The approval is naturally theirs. When a different person triggers the run, the agent's reach changes. |
| **Run as the builder ("maker")** | Copilot Studio event triggers; Workspace Studio flows (owner, moving to a least-privilege agent identity) | Recurring runs work unattended. Anyone who benefits from the agent borrows the maker's access, which Microsoft warns about explicitly. |
| **Agent is its own principal** | Gemini team minis (own account, mail, Drive), monday connected agents (`api_token`), Copilot Studio agent accounts (preview), Entra Agent ID | Starts with zero access and is onboarded like a hire. Output is attributed to the agent. Offboarding and record retention become separate questions: Vault does not cover mini memory [3P]. |

Sources as cited in §§3–7.

### 8.2 Where approval appears

- **Inline confirmation card in the agent surface:** Gemini (Allow once / for this task / always / Deny, per [3P](https://flaviocopes.com/gemini-minis/)); Slackbot canvas **Confirm** ([Doc](https://slack.com/help/articles/202026038-How-to-use-Slackbot)).
- **Separate approvals inbox:** Workspace Studio approvals hub ([Vendor](https://workspace.google.com/blog/identity-and-security/defend-against-agentic-risks-with-multi-layered-protections-in-google-workspace-studio)).
- **Email or Teams form outside the agent:** Copilot Studio RFI (Outlook only) and multistage approvals (Teams, Outlook, Power Automate) ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/flows-request-for-information); [Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/flows-advanced-approvals)).
- **Admin policy instead of a per-run decision:** Studio *Always / Let user decide / Never*; Slack Enterprise+ MCP read and write defaults; Asana super-admin integration approval.
- **Review after the run only:** monday Activity and run log.

[Inference] "Approve always" exists in two forms. Gemini scopes it to one recipient or file and expires it after 90 days. Slack's **Files approval bypass** is a workspace-wide admin toggle. These are very different blast radii under the same user-facing idea.

### 8.3 Recurrence is capped everywhere, in different units

| Product | Unit | Cap |
|---|---|---|
| Slackbot Tasks | automatic runs | 15 per day ([Doc](https://slack.com/help/articles/53579676130195-Slackbot-limits-and-credit-usage)) |
| Workspace Studio | runs across all flows | daily cap, number unpublished; 25 flows ([Doc](https://support.google.com/workspace-studio/answer/16765942?hl=en)) |
| Gemini agent and minis | weekly agent limit | resets Sunday PT; promo to 31 Jan 2027 [3P] |
| Copilot Studio | Copilot Credits | each trigger is a billed message; block at 125% of prepaid ([Doc](https://learn.microsoft.com/en-us/microsoft-copilot-studio/requirements-messages-management)) |
| Asana | AI Requests | Enterprise 5/user/month, 250 per account cap ([Forum Q&A](https://forum.asana.com/t/asana-quarterly-release-maximize-productivity-with-ai-built-into-the-way-your-team-works/1156808)) |
| monday | AI credits / Agent Credits | pause at 100% after a short grace ([Vendor](https://monday.com/blog/ai-agents/monday-ai-credits/)) |

[Inference] When the cap is reached, the outcome varies: a silent skip, a paused run, a blocked environment, or pay-as-you-go overage. No product in this set documents re-running a missed scheduled run after the limit resets.

### 8.4 Where the result lives decides who owns it

- **Google:** in the mini's own Drive folder with sharing off, or in a Doc's version history.
- **Microsoft:** wherever the connector action wrote it.
- **Slack:** in Slackbot History or a canvas.
- **Asana:** in the task.
- **monday:** on the item, attributed to the agent.

[Inference] Only Asana and monday tie the result to a work object by default. Google and Slack keep it in an agent-specific space unless a step moves it.

### 8.5 Failure visibility

| Product | Where failure shows | Documented quality |
|---|---|---|
| Workspace Studio | red dots, **My flows**, **Activity**; auto-off after 6 months idle | most explicit ([Doc](https://support.google.com/workspace-studio/answer/16430806?hl=en)) |
| Copilot Studio | **Activity** page, activity map | a test-vs-production trigger gap is reported in forums |
| Asana | "paused" recurring task; usage emails at 65%, 85%, 100% | partial |
| monday | run log; `inactive_reason` codes in the API | partial |
| Slackbot | no failure surface for Tasks in the pages read | [Unknown] |

---

## 9. Practitioner praise and dissent (Mar–Dec 2026)

**Dissent and friction:**
- **Asana teammates act by default.** A user asks for "check" instead of "act" after an unaddressed comment cost a request ([Forum, 14 Sep 2026](https://forum.asana.com/t/ai-teammates-ask-before-acting-when-unsure-they-were-addressed/1155388)).
- **Asana setup needs structure knowledge.** A daily report needs "a solid understanding of Asana's structure" ([Forum, 15 Oct 2026](https://forum.asana.com/t/do-you-find-it-difficult-to-ask-ai-teammates-to-take-on-tasks/1158693)).
- **Copilot Studio runaway self-trigger.** 16,376 credits in ~3.5 hours, a day of billing lag, caps off by default ([3P, 28 Aug 2026](https://frontrowtech.com.au/insights/copilot-studio-bill-shock-diagnose-cap-spend)).
- **Copilot Studio triggers "non-deterministic".** A Q&A moderator called preview event triggers "non-deterministic and unreliable for production use", citing identity mismatches and throttling (via [search excerpt](https://learn.microsoft.com/en-us/answers/questions/5833512/problem-with-triggers-in-copilot-studio), not opened).
- **Gemini team minis need IT sign-off.** "One wrong permission share or misfired external draft will make cautious managers turn them right back off." Rollout "will depend more on IT sign-off than on model quality" ([Personal blog, 11 Dec 2026](https://www.devalnath.com/blog/gemini-agent-minis-workspace); the author has not run team minis).
- **Gemini minis and inbound email.** An inbox is untrusted input, and Google has not said who outside can email a mini ([Press, 10 Dec 2026](https://www.techtimes.com/articles/332442/20261210/gemini-agent-rollout-gives-ai-team-minis-work-email-googles-posts-dont-say-who-can-email-them.htm)). Flaviocopes concludes minis are weaker than self-hosted agents for logged-in browser sessions, local CLIs and custom scripts ([3P, 9 Dec 2026](https://flaviocopes.com/gemini-minis/)).

**Praise (mostly vendor or launch-day):**
- Slack frames Slackbot as the "last mile". Coverage notes the AI revenue at stake is small relative to Salesforce's total ([TechCrunch, 13 Jan 2026](https://techcrunch.com/2026/01/13/slackbot-is-an-ai-agent-now)).
- Google's launch post quotes customers. These are marketing.

**X discovery leads (anecdote, Sep–Dec 2026, not re-verified).**
- An ~15-person agency reports cancelling ClickUp, citing about $9.4k a year in AI add-ons, and moving client updates into Slack with agents watching channels.
- A cofounder argues Notion, Linear and Airtable now matter mainly "as context" for Claude-in-Slack agents. A reply from an ex-Airtable founder asks where the system of record lives.
- An agency CEO keeps a Notion "company brain" that agents must read first.
- A ~20-person agency runs its "company OS" from a Git repository with Airtable as the automation backend.

Together these suggest some small teams route around suite agents, using a general-purpose agent with connectors over the suite as a data store. They are not evidence about the suite agents' quality.

---

## 10. Unknowns and open conflicts

1. **Gemini minis:** rollout order, browser and computer-use support, MCP on team minis, external-sender policy, per-run pricing and a GA date ([Vendor](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace) vs press and [3P](https://flaviocopes.com/gemini-minis/)).
2. **Workspace Studio:** the daily run number. Whether the cap is 25 created flows or "100 flows turned on". When enforcement started (1 Sep vs 1 Nov 2026) ([Doc](https://support.google.com/workspace-studio/answer/16765942?hl=en); [3P](https://superdupr.com/blog/google-workspace-studio)).
3. **Copilot Studio:** whether event-triggered agents can run on end-user credentials (October what's-new vs the triggers page). RFI and approval timeouts. The GA timing for triggers and approvals.
4. **Slackbot:** whether email can be sent, not just drafted. A confirmation step for MCP write tools. Where Task output is delivered. Whether Task runs count against the Business+ weekly message allowance. The Free and Pro included-conversation count.
5. **Asana:** the GA date. Which actions count as "privacy-sensitive". Per-plan AI Request allocations below Enterprise. Teammate-level StackAI controls.
6. **monday:** the current beta or GA label for the in-platform builder. Any pre-action approval control. Which identity an in-platform agent acts as. The Agent Factory free-credit figure (200 vs 500).

---

## Source index

**Google:**
- [Gemini agent and minis announcement, 9 Dec 2026](https://workspace.google.com/blog/product-announcements/introducing-the-gemini-agent-and-minis-in-google-workspace)
- Press: [9to5Google](https://9to5google.com/2026/12/09/gemini-agent-google-workspace/) · [Android Authority](https://www.androidauthority.com/gemini-agents-minis-google-workspace-3744493/) · [TestingCatalog](https://www.testingcatalog.com/google-brings-gemini-agent-and-minis-to-google-workspace.md) · [TechTimes](https://www.techtimes.com/articles/332442/20261210/gemini-agent-rollout-gives-ai-team-minis-work-email-googles-posts-dont-say-who-can-email-them.htm)
- Third-party: [Flavio Copes guide](https://flaviocopes.com/gemini-minis/) · [Deval Nath](https://www.devalnath.com/blog/gemini-agent-minis-workspace) · [SuperDupr](https://superdupr.com/blog/google-workspace-studio)
- Workspace Studio help: [Starters & Steps](https://support.google.com/workspace-studio/answer/16765661?hl=en) · [Create a flow](https://support.google.com/workspace-studio/answer/16447954?hl=en) · [AI steps](https://support.google.com/workspace-studio/answer/16431105?hl=en) · [Troubleshoot](https://support.google.com/workspace-studio/answer/16430806?hl=en) · [Limits](https://support.google.com/workspace-studio/answer/16765942?hl=en) · [Approvals admin](https://knowledge.workspace.google.com/p/studio-require-user-approval)
- Workspace Updates and blog: [Studio launch](https://workspaceupdates.googleblog.com/2025/12/workspace-studio.html) · [Aug 2026 controls](https://workspaceupdates.googleblog.com/2026/08/new-enterprise-security-controls-for-Workspace-Studio-enable-expanded-collaboration-use-cases.html) · [Sep 2026 steps](https://workspaceupdates.googleblog.com/2026/09/automate-drive-gmail-and-google-chat-actions-with-new-steps-in-Workspace-Studio.html) · [Agentic risk blog](https://workspace.google.com/blog/identity-and-security/defend-against-agentic-risks-with-multi-layered-protections-in-google-workspace-studio)

**Microsoft:**
- Copilot Studio docs: [Triggers](https://learn.microsoft.com/en-us/microsoft-copilot-studio/authoring-triggers-about) · [Request for information](https://learn.microsoft.com/en-us/microsoft-copilot-studio/flows-request-for-information) · [Multistage approvals](https://learn.microsoft.com/en-us/microsoft-copilot-studio/flows-advanced-approvals) · [Computer use](https://learn.microsoft.com/en-us/microsoft-copilot-studio/computer-use) · [Billing rates](https://learn.microsoft.com/en-us/microsoft-copilot-studio/requirements-messages-management) · [What's new](https://learn.microsoft.com/en-us/microsoft-copilot-studio/whats-new) · [Usage-based billing](https://learn.microsoft.com/en-us/copilot/plan/usage-based-billing-overview-copilot-credits)
- Pricing: [Pricing page](https://www.microsoft.com/en-us/microsoft-365/copilot/pricing/copilot-studio) · [Licensing guidance](https://www.microsoft.com/licensing/guidance/Microsoft-Copilot-Studio)
- Third-party and forums: [Frontrow](https://frontrowtech.com.au/insights/copilot-studio-bill-shock-diagnose-cap-spend) · [PP Community thread](https://community.powerplatform.com/forums/thread/details/?threadid=53ea803c-ee00-f011-bae3-7c1e5248e2ba) · [Q&A 5933189](https://learn.microsoft.com/en-gb/answers/questions/5933189/scheduled-prompt-trigger-not-working-for-custom-co) · [Q&A 6089984](https://learn.microsoft.com/en-us/answers/questions/6089984/no-aparece-la-opci-n-autonomous-agent-triggers-en)

**Slack:**
- Help: [How to use Slackbot](https://slack.com/help/articles/202026038-How-to-use-Slackbot) · [Limits & credits](https://slack.com/help/articles/53579676130195-Slackbot-limits-and-credit-usage) · [Admin settings](https://slack.com/help/articles/47249718368019-Manage-Slackbot-access-and-settings) · [Recurring Tasks](https://slack.com/help/articles/56644676445715-Automate-recurring-tasks-with-Slackbot) · [MCP connections](https://slack.com/help/articles/52414744085139-Connect-Slackbot-to-other-apps-with-MCP)
- Vendor: [MCP client GA](https://slack.com/blog/news/slackbots-mcp-client) · [MCP server/RTS GA](https://slack.com/blog/news/mcp-real-time-search-api-now-available) · [Salesforce GA release](https://www.salesforce.com/news/press-releases/2026/01/13/slackbot-announcement/) · [Agent orchestration page](https://www.salesforce.com/slack/slackbot/agent-orchestration/)
- Press: [TechCrunch](https://techcrunch.com/2026/01/13/slackbot-is-an-ai-agent-now) · [Salesforce Ben](https://www.salesforceben.com/new-slackbot-is-now-generally-available-so-whats-changed/)

**Asana:**
- Vendor: [2025 launch release](https://asana.com/press/releases/pr/asana-announces-new-ai-teammates-collaborative-agents-that-deliver-results) · [Product page](https://asana.com/product/ai/ai-teammates)
- Help (excerpts only): [AI Teammates](https://help.asana.com/s/article/ai-teammates?language=en_US) · [Access control](https://help.asana.com/s/article/understanding-access-control-for-ai-teammates) · [AI requests](https://help.asana.com/s/article/understanding-asana-ai-requests-and-usage-allocation)
- Forum: [Q3 release Q&A](https://forum.asana.com/t/asana-quarterly-release-maximize-productivity-with-ai-built-into-the-way-your-team-works/1156808) · [Beta FAQ](https://forum.asana.com/t/an-early-look-at-ai-teammates-aka-what-you-might-be-wondering-already-after-the-announcement/1102527) · [Ask before acting](https://forum.asana.com/t/ai-teammates-ask-before-acting-when-unsure-they-were-addressed/1155388) · [Hard to ask](https://forum.asana.com/t/do-you-find-it-difficult-to-ask-ai-teammates-to-take-on-tasks/1158693)
- Press: [StackAI acquisition, TechCrunch](https://techcrunch.com/2026/05/28/asana-acquires-no-code-agent-builder-stack-ai/)

**monday.com:**
- Vendor: [Agents press release, 11 Mar 2026](https://ir.monday.com/news-and-events/news-releases/news-details/2026/monday-com-Welcomes-AI-Agents-to-Its-Platform-Marking-a-Shift-in-How-Work-Gets-Done/default.aspx) · [AI credits guide](https://monday.com/blog/ai-agents/monday-ai-credits/) · [Agent Factory pricing](https://monday.com/w/agentfactory/pricing)
- Developer docs: [Agents API](https://developer.monday.com/api-reference/reference/agents) · [Build on monday with AI](https://developer.monday.com/api-reference/docs/build-on-monday-with-ai)
- Support (excerpts only): [AI Agents](https://support.monday.com/hc/en-us/articles/33347027353746-AI-Agents-on-monday-com) · [Run and manage](https://support.monday.com/hc/en-us/articles/38411316441874-Run-and-manage-your-AI-agents) · [Troubleshooting](https://support.monday.com/hc/en-us/articles/38410374155026-Troubleshooting-AI-agents) · [AI Credits](https://support.monday.com/hc/en-us/articles/29544502265746-AI-Credits) · [BYO agent](https://support.monday.com/hc/en-us/articles/36885999990930-Bring-your-external-agent-into-monday-com)
- Third-party: [Breeze](https://www.breeze.pm/articles/monday-ai-credits-run-out)
