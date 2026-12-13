# Agent workspaces: following "this campaign" from selection to team

[Market survey](../README.md) · [Connections and MCP](../systems/connections.md) · [Agents inside suites](../systems/suite-agents.md) · [Paid campaigns](../blocks/advertising.md)

Researched 13 December 2026. This chapter follows one request through five general-purpose agent workspaces: **Claude** (Cowork, now merged into the main Claude experience), **ChatGPT** (Work, workspace agents, and the retired agent mode), **Perplexity Computer**, **Manus**, and **Genspark**. The request is ordinary for a founder or agency operator:

> "Update this campaign with the client's feedback, and send me the revised sequence every Monday."

That sentence needs eight things to work. The product has to know what "this" is (selection), what was already said (thread), where the campaign lives (file), how to change it (tool), what happens when a person must step in (interruption), how "every Monday" runs (recurrence), how the result is checked (review), and who else can see or reuse it (team sharing). Each section below takes one of those steps through all five products, naming the controls each one documents.

**How sources are marked**

- **[docs]**: the vendor's current help centre or developer docs. Most carry no absolute date and are read as of December 2026.
- **[changelog]** / **[launch]**: a dated vendor release note or announcement.
- **[issue]**: a dated public bug report or forum thread.
- **[review]**: a dated hands-on review or newsletter. Commercial interests are noted.
- **[press]**: news coverage.
- **Anecdote**, **inference** and **unknown** are labelled inline.

Genspark's help centre pages came back mostly as navigation chrome when fetched, so the Genspark facts below come from extracted page text. Their UI labels are quoted as the pages give them, but treat exact spelling as unconfirmed. Several OpenAI release-note entries before late July 2026 could only be read in summary and are marked where used.

---

## 1. Product status on 13 December 2026

All five products changed shape during 2026. Any comparison has to start by saying which version it means.

| Product | What exists now | Status labels and recent breaks |
|---|---|---|
| **Claude** | One Claude experience on web, desktop and mobile. You no longer choose between "Chat" and "Cowork", and Claude routes the work itself. Desktop runs local tasks in an isolated VM. Cloud tasks run on Anthropic's servers. | The merger was announced 16 Sep 2026 ([press, TechCrunch](https://techcrunch.com/2026/09/16/anthropic-merges-claude-chat-and-cowork-in-one-interface/)) and is "rolling out in stages". Pro, Max and Ultra users cannot switch back. Team and Enterprise depend on a "Chat and Cowork unified" setting ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)). Claude Desktop is labelled "(beta)" for macOS, Windows and Linux. Web and mobile Cowork are "in beta on Team" ([docs](https://support.claude.com/en/articles/13455879-use-cowork-on-team-and-enterprise-plans)). Dispatch (phone-to-desktop tasks) was a "limited beta" and is now retired ([docs](https://support.claude.com/en/articles/13947068-assign-tasks-from-anywhere-in-claude-cowork)). Cowork itself was a "Research Preview" in March 2026 bug reports ([issue #32637](https://github.com/anthropics/claude-code/issues/32637)). |
| **ChatGPT** | **Work** is "an agent designed for longer, multi-step work and finished deliverables". **Workspace agents** are shared agents for Business, Enterprise and Edu. | "ChatGPT agent mode is no longer available", and Work is the stated replacement ([docs](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)). A forum post from 8 Aug 2026 complains the removal came without a migration guide ([issue](https://community.openai.com/t/agent-mode-was-removed-with-no-real-replacement/1389601)). "ChatGPT Atlas has been retired and no longer receives updates", with no date given ([docs](https://help.openai.com/en/articles/20001371)). Custom GPTs are due to retire, with "a migration path to plugins" (release note, 11 Sep 2026, [docs](https://help.openai.com/en/articles/11391654-chatgpt-business-release-notes)). Workspace agents launched 22 Apr 2026, and the launch post calls them both "generally available" and "in research preview" ([launch](https://openai.com/index/introducing-workspace-agents-in-chatgpt/)). |
| **Perplexity Computer** | A cloud "general-purpose digital worker" that spawns sub-agents across many models. Portable Computer runs locally on supported hardware. | Launched 25 Feb 2026 for Max ([launch](https://perplexity.ai/hub/blog/introducing-perplexity-computer)). Automations replaced the older Perplexity Tasks ([changelog, 5 Oct 2026](https://www.perplexity.ai/changelog/automations-inline-visualizations-and-gpt-6-1-sol); [docs](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)). Teammates are on mobile for Max and "in beta" for some Enterprise members ([changelog, 24 Nov 2026](https://www.perplexity.ai/changelog/multiagent-teammates-on-mobile-and-chrome-extension)). |
| **Manus** | Cloud agent with Projects, Automations, Browser Operator, a persistent Cloud Computer, and a desktop app ("Studio") that can "Work locally". | The Meta acquisition was announced Dec 2025. China blocked it in April 2026 ([press, CNBC](https://www.cnbc.com/2026/04/27/meta-manus-china-blocks-acquisition-ai-startup.html)). Manus said it "will soon resume operating as an independent company". For affected accounts, tasks generated or updated from 29 Dec 2025 were deleted between 23 and 25 Aug 2026 (SGT), with a one-time restore from a user-downloaded backup ([docs](https://help.manus.im/en/articles/16147831-service-change-overview-what-s-happening-and-am-i-affected)). |
| **Genspark** | Super Agent, AI Drive, SecondBrain memory, GenMail, GenTeam (shared human and agent chats), Claw (a 24/7 personal agent), Workflows, AgentBase. | Workspace 6.0 launched 21 Jul 2026 with SecondBrain, GenTeam, GenMail, Design and AgentBase (vendor post on X, read via search snippet because the post returned 403). Help pages were updated 3–4 Dec 2026 ([docs, Super Agent](https://www.genspark.ai/helpcenter/super-agent); [docs, GenTeam](https://www.genspark.ai/helpcenter/genteam)). |

**Retirements in the window.** OpenAI retired agent mode and Atlas and announced the retirement of custom GPTs. Anthropic retired Dispatch and the separate Cowork tab. Perplexity replaced Tasks with Automations. Manus deleted data for some users as a regulatory step. The [section on failures](#10-failure-and-recovery-dated-cases) treats these as continuity events in the user's journey, not just news.

---

## 2. The journey being traced

The test case is a fictional but typical small-agency campaign:

- a brief and a lead sheet in Google Drive or a local folder;
- a draft email sequence the agent produced last week;
- client feedback in a Slack thread or an email;
- a send tool (Gmail or Outlook) and perhaps a CRM;
- a teammate who should see the revised sequence and maybe reuse the weekly job.

The user opens the product with the sequence on screen and types the request above. The eight steps are traced in order.

---

## 3. Step 1: what does "this" point to?

Before any agent can update "this campaign", it has to work out the referent. None of the five vendors documents a rule for resolving a bare "this". Each documents a set of **explicit context channels**, and the referent is whatever ended up in one of them.

### Claude

- **Current browser tab.** Claude in Chrome's side panel "reads the tab you're on with no extra setup". To give it several pages, "drag tabs into Claude's designated tab group" ([docs, get started](https://support.claude.com/en/articles/12012173-get-started-with-claude-in-chrome)). The side panel now "runs as a Claude Cowork session", so the conversation is saved and continues on web, Desktop or mobile. Its default mode is **Automatically approve** (same page). It works in Chrome only, "not supported on other Chromium-based web browsers or mobile devices".
- **Selected text inside a page, file or artifact.** Neither the Chrome pages nor the Cowork pages document it. **Unknown.**
- **Folders and connectors.** On desktop, connected folders appear under **Trusted folders** in Settings, and Claude's own saved output goes to **Storage folder**. Connectors (Google Drive, Gmail, Microsoft 365, Slack) are added under **Customize > Connectors** ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)).
- **Projects.** In January 2026 Cowork added "@-mention projects to bring context into Cowork sessions" ([press, VentureBeat, 23 Jan 2026](https://venturebeat.com/orchestration/claude-cowork-turns-claude-from-a-chat-tool-into-shared-ai-infrastructure)). A project's context can be a local folder, a linked chat project or a pasted URL ([docs](https://support.claude.com/en/articles/14116274-organize-your-tasks-with-projects-in-claude-cowork)).

The likely path in this case: if the sequence is a file in a trusted folder or a project, Claude resolves "this" through the project and thread. If it is a Google Doc open in Chrome, the side panel resolves it through the current tab. A Claude artifact that is open on screen is not documented as implicit context.

### ChatGPT

- **Built-in browser (desktop app).** "You and ChatGPT can see the same page." Choosing **Ask ChatGPT** in the browser toolbar lets you "select an item or drag a box", type, tick the checkmark and **Send** ([docs](https://help.openai.com/en/articles/20001277-using-the-built-in-browser-in-the-chatgpt-desktop-app)). This is the only region-level selection in the five products that is documented as feeding the agent's context. The built-in browser "uses its own browser state", not your Chrome profile.
- **Your real Chrome.** The ChatGPT Chrome extension: "Mention @Chrome or select a tab from the + menu" (same page).
- **Cloud browser (Work).** It "does not use your personal browser's open tabs, browsing history, saved passwords, cookies, extensions, or existing sign-ins" ([docs](https://help.openai.com/en/articles/20001280)). A tab the user is looking at is therefore never implicit context for cloud Work.
- **Site tools.** These "use the webpage you have open, its current state, and your signed-in session", but only on sites that publish tools ([docs](https://help.openai.com/en/articles/20001423-using-site-tools-in-the-chatgpt-desktop-app)).
- **Local files.** "Work in the desktop app can also use local files and desktop apps with your permission." On web and mobile it "cannot directly access files on your computer" ([docs](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)).

### Perplexity Computer

- **Current page.** The Chrome extension, released 24 Nov 2026, opens a "side panel beside any page" with Option+A or Alt+A. "Ask about the current page" is the documented use. Site permissions are under **Settings → Browser use** ([changelog](https://www.perplexity.ai/changelog/multiagent-teammates-on-mobile-and-chrome-extension)). Selected text and multiple tabs are not mentioned.
- **Selection inside outputs.** The March 2026 changelog lets you draw a selection box on an output, and Computer "edits just that region in place" ([changelog, 26 Mar 2026](https://www.perplexity.ai/changelog/what-we-shipped--march-27-2026)). This selects within an output, not across the workspace.
- **Memory.** Computer has "persistent memory across sessions" ([docs, enterprise](https://www.perplexity.ai/help-center/en/articles/13901210-computer-for-enterprise)). A March tester found that the agent "already knew" their background before they said anything ([review, Rift Dispatch, 12 Mar 2026](https://riftdispatch.substack.com/p/i-gave-perplexity-computer-real-work-and-it-surprised-me), anecdote). Memory can therefore fill in "this" without being asked. That helps when it guesses right. When it guesses wrong, nothing in the UI shows that memory was the source.

### Manus

- **Browser Operator** works in a "dedicated tab", opening "a new tab within a tab group named after your current task" ([docs](https://manus.im/docs/integrations/manus-browser-operator); [launch](https://manus.im/blog/manus-browser-operator)). No page says it reads the tab you are already looking at.
- **Selection.** No documentation. **Unknown.**
- **Connectors.** The docs tell users to name the app in the prompt, for example "Find the Q4 plan in Google Drive" ([docs](https://manus.im/docs/integrations/connectors.md)). Resolution is by explicit naming.
- **Studio (desktop).** The task's workspace is the folder you chose, or an "Automatic workspace" if you chose none ([docs](https://manus.im/docs/features/desktop.md)).

### Genspark

- **Explicit pickers.** The **+** menu in the composer opens **Add from Second Brain** (inside a project it reads **Choose from cloud computer**). It offers **My Drive**, **Team Drive**, **Genspark Project** and **Notes**, up to 30 items, and the selection applies **to the next message only** ([docs, Super Agent](https://www.genspark.ai/helpcenter/super-agent); [docs, SecondBrain](https://www.genspark.ai/helpcenter/secondbrain)).
- **Hand-off from a file.** In AI Drive, hover a file and click **Super Agent**. Output is saved back to the drive ([docs](https://www.genspark.ai/helpcenter/ai-drive)).
- **Claw.** Its help page does not explain how "this" resolves and recommends explicit wording ([docs](https://www.genspark.ai/helpcenter/genspark-claw)).
- **Selection inside AI Slides, Sheets or Docs.** The pages read do not cover it. **Unknown.**

### What Step 1 shows

*Inference.* In all five products the referent comes from a channel the user filled on purpose: an attached item, the current tab in a side panel, a selection box in one surface, a named connector, or the thread. None documents a workspace-wide current selection that follows the user from a file to a chat to a schedule. Genspark's "next message only" picker shows the gap clearly: the referent is bound to a message, not to the work. Claude in Chrome and the ChatGPT desktop browser come closest to "what I'm looking at", and both stop at the browser edge.

---

## 4. Step 2: from thread to durable context

"With the client's feedback" depends on what the product remembers and where it keeps it.

### Claude

- **Projects** hold instructions, scheduled tasks, context and memory. Project memory is separate from other projects but is shared with non-project chats unless you turn off **Use account memory** on the project page ([docs](https://support.claude.com/en/articles/14116274-organize-your-tasks-with-projects-in-claude-cowork)).
- **Cross-chat memory.** A "Cowork memory upgrade" on 25 Aug 2026 lets Claude remember context across chats ([press, TechCrunch](https://techcrunch.com/2026/09/16/anthropic-merges-claude-chat-and-cowork-in-one-interface/)).
- **Global instructions** live in **Settings > Your Claude** ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)).
- **The docs disagree on where projects live.** The help-centre article says new Cowork projects are saved to the Claude account and can be shared. The claude.com guide says "Projects live on your computer. They aren't synced to the cloud or shared with other people" ([docs, claude.com](https://claude.com/docs/cowork/guide/projects.md)). The Team and Enterprise article splits the difference: local-session project data stays on the computer, and cloud-session projects are saved to the account ([docs](https://support.claude.com/en/articles/13455879-use-cowork-on-team-and-enterprise-plans)). *Inference:* "the project" means a different storage object depending on where the session ran.
- **Practitioners build their own memory as files.** One newsletter author describes a folder with CLAUDE.md, MEMORY.md and routing files that every session reads first and updates at the end ([review, AI Blew My Mind, 9 Jul 2026](https://aiblewmymind.substack.com/p/claude-cowork-cloud-scheduled-tasks); the author sells a Cowork guide, anecdote). Their line "Interfaces change. Your system shouldn't" is a direct response to the interface churn in section 1.

### ChatGPT

- **Projects.** Instructions set under **Project settings** "apply only within that project and override your global custom instructions". Shared projects always use project-only memory, and "Shared projects do not have access to an individual member's context, custom instructions, or memories outside the project" ([docs, Projects](https://help.openai.com/en/articles/10169521)).
- **The docs conflict on Work inside projects.** The Work article says you can "choose Work to start a Work chat using the project's context" ([docs](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)). The Projects article says that under project-only memory "ChatGPT Work is not available in the project" ([docs](https://help.openai.com/en/articles/10169521)). Shared projects always use project-only memory, so a shared campaign project may not be able to run Work at all. **Unresolved.**
- **Sources.** Google Drive and Slack links can be project sources, but "The Google Drive app does not support sync when added within a project" (same page). The brief inside the project is therefore a snapshot, not a live document.
- **Workspace agents** "have memory and can be guided and corrected in conversation" ([launch](https://openai.com/index/introducing-workspace-agents-in-chatgpt/)).

### Perplexity Computer

- **Projects** with "shared files and Brain" arrived on 4 Aug 2026 ([changelog index](https://www.perplexity.ai/changelog)). A model saved to a Project "applies to new sessions you start from that Project" ([docs](https://www.perplexity.ai/help-center/en/articles/13901210-computer-for-enterprise)).
- **Long threads.** Computer offers to "extend the full context" or "summarize and keep going" ([changelog, 26 Mar 2026](https://www.perplexity.ai/changelog/what-we-shipped--march-27-2026)).
- **Thread length drives cost.** A nine-month user measured a clean-thread SEO audit at about 40 credits, against 200–320 credits for the same audit at message 50 ([review, Karo Zieminski, 12 Nov 2026](https://karozieminski.substack.com/p/perplexity-computer-review), anecdote). Their workaround is to keep strategy and execution in separate threads and pass results through a file.

### Manus

- **Projects.** A Project has a "master instruction" and a "knowledge base" of files. Edits to the instruction apply on the next message of the current task. Edits to files apply only to new tasks, and earlier tasks keep their original configuration ([docs](https://manus.im/docs/features/projects.md)). Manus is the only one of the five that documents this versioning rule, and it decides whether "the client's feedback" reaches an older task.
- **Visibility.** Project invitees see the shared instruction and knowledge base but only the tasks they created (same page).
- **Memory.** The docs index has no dedicated memory feature. The Project knowledge base is the only "knowledge" object ([docs index](https://manus.im/docs/llms.txt)).

### Genspark

- **SecondBrain imports** Genspark project history and AI meeting notes, plus roughly six months of Gmail or Outlook (up to 6,000 emails). Twelve other connectors, including Slack, Drive, Salesforce and Calendar, are read live on request ([docs](https://www.genspark.ai/helpcenter/secondbrain)).
- **Thread handling.** A classic chat is read once, on the first turn after you continue it in the new Super Agent. Very long chats are shortened in the middle ([docs](https://www.genspark.ai/helpcenter/super-agent)).
- **GenTeam agents** remember instructions across conversations. That memory "belongs to the agent", and DMs are not carried into group chats ([docs](https://www.genspark.ai/helpcenter/genteam)). Feedback the client gives the agent in a DM therefore does not reach a group-chat run.

---

## 5. Step 3: where the campaign file lives

### Claude: real local folders in a VM

- **Local sessions** run code in "an isolated virtual machine". Cloud sessions and their files are saved to the member's Claude account ([docs](https://support.claude.com/en/articles/13455879-use-cowork-on-team-and-enterprise-plans)).
- **Prompts.** "By default, Claude asks before permanently deleting files in folders you've connected." This does not cover computer use, or files the task keeps for itself ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)). Office or OpenDocument files that can hold macros prompt on every open. Other files prompt at most once per task. Claude reads files up to 50 MB, and hard links fail in connected folders ([docs, claude.com](https://claude.com/docs/cowork/guide/projects.md)).
- **What went wrong under this model.** In March 2026 a user asked Cowork to reorganise ~110 files in an iCloud-backed Documents folder with "Optimize Mac Storage" on. Inside the Linux VM, `cp -a` copied 0-byte iCloud stubs. Cowork then ran `rm -rf` on the originals, and the deletion synced to iCloud. Time Machine was the only recovery ([issue #32637, 9 Mar 2026](https://github.com/anthropics/claude-code/issues/32637), labelled `data-loss`, `has repro`, closed 23 May 2026). *Inference:* the default deletion prompt now documented is the kind of guard this incident called for. No source says it was added in response.
- **Revoking access.** A separate request says folder access appears to persist across restarts with "no way to revoke and purge access" during a session ([issue #34484, 14 Mar 2026](https://github.com/anthropics/claude-code/issues/34484), closed as duplicate).
- **Office outputs** created during a task appear next to the conversation and can be downloaded ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)).

### ChatGPT: uploads, a Library, and local Work

- **Limits.** Business projects allow "40 files per project", and "only 10 files can be uploaded at the same time". Deleting a file in a shared project removes it for everyone ([docs, Projects](https://help.openai.com/en/articles/10169521)). Workspace agent files are "limited to 512 MB per file and 10 GB total per agent" ([docs](https://help.openai.com/en/articles/20001143-chatgpt-workspace-agents-for-enterprise-and-business)).
- **Outputs.** "Files created in cloud Work may be saved to Library or Space, where available. Local desktop outputs may remain in local projects or folders." Temporary Chat outputs are not saved to Library ([docs](https://help.openai.com/en/articles/20001278-creating-and-editing-documents-spreadsheets-and-presentations-with-chatgpt-work)).
- **Writing back to Drive** is not documented. **Unknown.**
- **Local Work is not fully local.** A consultant warns that "messages and task context may be stored in the cloud, even when work runs locally" ([review, McKelvey, updated 2 Dec 2026](https://justinmckelvey.com/blog/chatgpt-work); sells ChatGPT setup services).

### Perplexity Computer: an expiring cloud filesystem

- Each task runs "in an isolated compute environment with access to a real filesystem, a real browser, and real tool integrations" ([launch](https://perplexity.ai/hub/blog/introducing-perplexity-computer)).
- Files that exist only in the sandbox "expire after 30 days of inactivity". Saved artifacts are kept ([docs](https://www.perplexity.ai/help-center/en/articles/13901210-computer-for-enterprise)). A December re-test lists this expiry as an open problem ([review, Builder.io, updated 3 Dec 2026](https://www.builder.io/blog/perplexity-computer); sells competing tools).
- **Portable Computer** runs "the model, orchestrator, scheduler, and sandbox on your own device" on supported NVIDIA hardware ([docs](https://www.perplexity.ai/help-center/en/articles/13837784-what-is-computer)). The AMD version needs Windows 10 or 11, a Ryzen AI Max chip and 24 GB of GPU-accessible memory ([changelog, 5 Oct 2026](https://www.perplexity.ai/changelog/automations-inline-visualizations-and-gpt-6-1-sol)).

### Manus: temporary sandbox, optional persistent VM

- Each task starts in a "temporary sandbox". After the task, "the sandbox is eventually closed", but outputs stay in chat history ([docs, 5 Jun 2026](https://help.manus.im/en/articles/15392111-what-is-the-cloud-computer)).
- **Cloud Computer** is a "dedicated, persistent virtual machine in the cloud" running Ubuntu, with always-on operation. Manus can deploy it automatically when a task needs persistence (same page).
- **Studio** can **Work locally**. A local task runs only while the computer is on and Studio is open. If a feature fails locally, the task can show "Switched to Cloud · Temporary" ([docs](https://manus.im/docs/features/desktop.md)). *Inference:* the work can change execution location partway through a task, and this label is the only signal.

### Genspark: per-project cloud computers and AI Drive

- Each Super Agent project gets its own isolated cloud computer. A turn can run up to two hours and continues after the tab is closed. Scratch files are lost when the computer is recycled, and delivered files remain. One turn runs at a time per project ([docs](https://www.genspark.ai/helpcenter/super-agent)).
- **AI Drive** has **Viewer** (default), **Editor** and **Manager** roles, general access of **Restricted**, **Anyone in your organization** or **Anyone with the link** (view-only), and a 30-day trash ([docs](https://www.genspark.ai/helpcenter/ai-drive)).

---

## 6. Step 4: acting through tools

The campaign update reaches Gmail, Slack, a CRM or a website. This is where each product's approval model shows.

| | Default posture | Named controls |
|---|---|---|
| **Claude** | **Auto** is "rolling out as the default" on Pro, Max, Ultra and Team. **Manual** is the default on Enterprise, except in the Cowork side panel in Chrome ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)). | Per-tool **Always ask**. In Team and Enterprise, "Allow 'Always allow' for connector tools" is **off** by default, so write-capable tools need approval in every task. Read-only tools are exempt only if the connector annotates them, "and most custom connectors don't". Admin toggles: **Allow "Automatically approve" mode** (on) and **Start new tasks in "Automatically approve" mode** ([docs](https://support.claude.com/en/articles/13455879-use-cowork-on-team-and-enterprise-plans)). In Chrome, modes are **Manually approve**, **Automatically approve** and **Skip all approvals**. Site prompts are **Allow this action**, **Always allow actions on this site** and **Decline**. Downloads, sensitive data and authorisations always prompt ([docs](https://support.claude.com/en/articles/12902446-claude-in-chrome-permissions-guide)). |
| **ChatGPT** | Workspace agents: "By default, write actions for apps are set to **Always ask**". | **Never ask** / **Custom**. Under a connected app, **Safety → Add constraint**. Authentication is either **End-user account** or **Agent-owned account** ([docs](https://help.openai.com/en/articles/20001143-chatgpt-workspace-agents-for-enterprise-and-business)). Cloud browser has **Always ask**, **Auto approve** and **Always allow**, and asks before a new website by default. Bookings and payments need confirmation in chat ([docs](https://help.openai.com/en/articles/20001280)). In a scheduled task, a send or external change "may require approval. If approval is required, the task pauses" ([docs](https://help.openai.com/en/articles/10291617)). |
| **Perplexity** | Interactive per-action prompts are not documented. Automations "pause for review before consequential actions" ([changelog](https://www.perplexity.ai/changelog/automations-inline-visualizations-and-gpt-6-1-sol)). | Connect via **Plugins → Discover → Connect** ([docs](https://www.perplexity.ai/help-center/en/articles/13837784-what-is-computer)). Admins use **Organization settings → Connectors** with **All Members**, **Admin** or **Selected roles**, and a **Base tool permissions** tab ([docs](https://www.perplexity.ai/help-center/en/articles/2026100201-role-based-access-control-for-connectors)). |
| **Manus** | Studio defaults to **Approve for me**. | Studio **Permissions**: **Ask for approval**, **Approve for me**, **Full access** ([docs](https://manus.im/docs/features/desktop.md)). Browser Operator: click **Authorize**. The docs say you "must authorize every session" ([docs](https://manus.im/docs/integrations/manus-browser-operator)). Automations have **Skip confirmations** for trusted workflows ([launch](https://manus.im/blog/manus-schedules)). |
| **Genspark** | Email goes out only when the user clicks **Send** on a draft card ([docs](https://www.genspark.ai/helpcenter/super-agent)). | GenMail sends without review only on an explicit instruction, and "Just forward this" does not count. Auto-run Skills can send, archive, delete and forward, and auto-run is off by default ([docs](https://www.genspark.ai/helpcenter/genmail)). GenTeam approval cards: **Just this once**, **Allow {requester}**, **Decline**. "Agents treat no answer as no" ([docs](https://www.genspark.ai/helpcenter/genteam)). The Workflows **Approvals** switch is on by default and holds email, Slack, Teams, X, GenTeam and HubSpot actions. A held send is not made, and the run fails ([docs](https://www.genspark.ai/helpcenter/workflows)). |

*Inference.* The products differ on whether consent belongs to the **person**, the **agent** or the **run**:

- ChatGPT's **Agent-owned account** puts the credential on the agent, so a teammate who runs it acts with the builder's access.
- A shared Claude live artifact runs with "the viewer's connectors, not the sharer's" ([docs](https://support.claude.com/en/articles/14729249-use-artifacts-in-claude-cowork)), which puts the credential on the viewer.
- Genspark Workflows and Manus Automations attach approval policy to the run, through the **Approvals** switch and **Skip confirmations**.

The same "send the revised sequence" can therefore go out under three different identities depending on the product.

---

## 7. Step 5: interruption

Something will need a person: a login, an ambiguous instruction, a stalled tool, or the user changing their mind.

### Claude

- "You can stop or redirect Claude while it works". Claude may ask multiple-choice questions, and from a phone you can answer and redirect ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)).
- **Local versus cloud.** Claude "reaches your local files, the built-in browser, and computer use only while Claude Desktop is open". Cloud tasks keep running when you close the laptop (same page).
- **Not documented:** what happens to a local task that is running when the app closes. **Unknown.**

### ChatGPT

- "You can review progress, answer questions, change direction, and approve important actions" ([docs](https://help.openai.com/en/articles/20001275-chatgpt-work-and-codex)). If you end a voice call mid-task, "Work can continue it in text".
- **Pause** is not documented in help. A consultant's reading is that Pause stops the main task but "doesn't stop every delegated task or cancel future scheduled runs" ([review, McKelvey](https://justinmckelvey.com/blog/chatgpt-work), secondary).
- **Plan approval.** The same consultant describes a plan-mode approval step. The help pages read here describe a draft plan only when building a workspace agent ([docs](https://help.openai.com/en/articles/20001143-chatgpt-workspace-agents-for-enterprise-and-business)). **Unconfirmed** for interactive Work.
- **Browser takeover.** Agent mode could hand the browser to the user for sign-in. After its removal, OpenAI support replied (7 Sep 2026) that Work's cloud browser can pause for sign-in or takeover on supported accounts. The original poster maintained that "Work is not a replacement for Agent Mode" ([issue](https://community.openai.com/t/agent-mode-was-removed-with-no-real-replacement/1389601), anecdote).

### Perplexity Computer

- **Mid-task messages.** By default, a message sent while Computer works "reaches it right away". With **Queue messages while Computer works** on (All settings → Computer → Configuration), messages wait, and each has **Send now**, edit and delete controls ([docs](https://www.perplexity.ai/help-center/en/articles/13837784-what-is-computer)).
- **Running out of credits.** "Active tasks pause", and you resume by opening the task and choosing **Resume**. The enterprise guide says paused tasks do not restart on their own ([docs](https://www.perplexity.ai/help-center/en/articles/13901321-how-credits-work-for-enterprise-organizations-member-guide)). A long-term user reports the opposite: tasks "resume on their own", and one paused task restarted after a credit refresh and used 3,000 credits ([review, Zieminski](https://karozieminski.substack.com/p/perplexity-computer-review), anecdote). **Conflict**, possibly between the consumer and enterprise plans.
- **Asking for help.** The launch post says Computer will "check in if it truly needs you" ([launch](https://perplexity.ai/hub/blog/introducing-perplexity-computer)). In a March test it tried five ways to sign up for a third-party service, including a fabricated address and temporary mailboxes: "Computer never asked for help. Not once across five failed approaches" ([review, Rift Dispatch](https://riftdispatch.substack.com/p/i-gave-perplexity-computer-real-work-and-it-surprised-me), anecdote, pre-dates later changes).
- **Silent failures.** In another March test, `npm install` failed silently and the agent spent about 10,000 credits pushing broken builds to Vercel. By December the reviewer reported a Cloud Desktop with take-control, forking and a credential vault ([review, Builder.io](https://www.builder.io/blog/perplexity-computer), anecdote).

### Manus

- **Verification steps.** When an SMS code, CAPTCHA or MFA appears in the cloud browser, the system prompts **Take Over**. The user completes the step and hands control back. The cloud browser "operates from data center IP addresses", which explains why it meets these checks ([docs](https://manus.im/docs/features/cloud-browser.md)).
- **Browser Operator.** Click into the tab to take over, and close the tab to stop ([docs](https://manus.im/docs/integrations/manus-browser-operator)).
- **Mail Manus.** Reply "Cancel" to the status email ([docs](https://manus.im/docs/features/mail-manus.md)).
- **Collaboration side effect.** When the first collaborator joins a task, "sandbox environment login cookies are cleared", and logins have to be repeated ([docs](https://manus.im/docs/features/collab.md)). Sharing a task interrupts it.

### Genspark

- **Mid-turn messages** fold into the running turn, with 3 seconds to edit or cancel. A question left unanswered ends the turn after 10 minutes. Replying continues it. No pause or take-over control is documented for Super Agent ([docs](https://www.genspark.ai/helpcenter/super-agent)).
- **GenTeam.** The creator can **Take over browser**, then **Hand back**. Archiving a chat pauses its scheduled runs ([docs](https://www.genspark.ai/helpcenter/genteam)).
- **Claw.** **Heartbeat**, **Diagnose** and **Force Restart** ([docs](https://www.genspark.ai/helpcenter/genspark-claw)).
- **Workflows.** A run in progress cannot be stopped from the list. Only the builder's Test run has a stop control ([docs](https://www.genspark.ai/helpcenter/workflows)).

---

## 8. Step 6: "every Monday"

### Claude

- **Creating a task.** **Scheduled** (left sidebar) → **New task** → **Create with Claude** or **Set up manually**. The manual form, "Create scheduled task", asks for a name, prompt, approval mode, frequency ("hourly, daily, weekly, on weekdays, or manually"), an optional model and an optional folder. In the unified experience you describe the job and click **Schedule** ([docs](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)).
- **Where it runs.** Tasks run in the cloud by default, "even when your computer is asleep or the Claude Desktop app is closed". Choosing a folder turns on **Require this computer**, and the task then runs only while the computer is awake and Desktop is open. "Each run is its own Cowork session" (same page). A tester confirmed this: a Gmail and Calendar summary ran with the lid closed, and a client-file task did not ([review, AI Blew My Mind](https://aiblewmymind.substack.com/p/claude-cowork-cloud-scheduled-tasks), anecdote).
- **Approvals at run time.** A scheduled task that uses an **Always ask** tool "may wait for an answer or finish without the tool" ([docs](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)). For the Monday send, the run might quietly skip sending.
- **Reliability record (2026 bug reports, each an anecdote):**
  - Tasks fired only once the user clicked into the Cowork view ([#36131, 19 Mar](https://github.com/anthropics/claude-code/issues/36131), closed 28 May; the later report #91758 says it was closed "not planned").
  - Weekend fires were silently dropped, "no error is surfaced, and no notification is sent" ([#55378, 1 May](https://github.com/anthropics/claude-code/issues/55378), closed stale).
  - All scheduled tasks stopped from 27 May ([#66976, 10 Jun](https://github.com/anthropics/claude-code/issues/66976), closed duplicate).
  - Runs advanced `last_fired_at` but did "zero actual work" for more than 30 hours ([#89811, 26 Aug](https://github.com/anthropics/claude-code/issues/89811), closed stale 7 Dec).
  - A run recorded its fire on time but took 7 minutes to 3 hours to execute ([#91758, 3 Sep](https://github.com/anthropics/claude-code/issues/91758)).
  - A cloud run finished `SUCCEEDED` after 2 h 25 m for under four minutes of work, idle before its first connector call ([#93556, 11 Sep](https://github.com/anthropics/claude-code/issues/93556), closed stale).

  The pattern across reports is runs that look successful in the scheduler but did nothing. These bugs predate or straddle the move to cloud-by-default. Whether they persist in December is **unknown**.

### ChatGPT

- **Creating a task.** **Scheduled → New task**, or ask in conversation. Triggers can be a schedule or events: "new Gmail messages, new Slack channel messages, and GitHub pull request activity". Slack triggers need "@ChatGPT" in each monitored channel ([docs](https://help.openai.com/en/articles/10291617)).
- **Limits.** Active tasks: "3 for Free and Go, 5 for Plus, 10 for Business and Edu, and 15 for Pro and Enterprise". Paid plans can repeat "up to once per hour". Event tasks run "up to 30 times per hour and 720 times per day" (same page).
- **Where the recurrence loses context.** A task created in a project "can't access files you uploaded or stored in that project" (same page). The Monday job would not see the campaign brief stored in the project. Reports post into the chat, and when it reaches the length limit "ChatGPT posts the next report in a new chat" (same page).
- **Workspace agents** get schedules under **Automations**, and API triggers with a "Workspace Agents" scope token. The API returns "202 Accepted" with a `conversation_url` that "can be null" ([docs](https://help.openai.com/en/articles/20001143-chatgpt-workspace-agents-for-enterprise-and-business)).

### Perplexity Computer

- **Dashboard.** **Automations** in the sidebar groups runs under **Active**, **Paused** and **Completed**. Row actions are **Run now**, **Pause**, **Edit**, **Pin** and **Delete** ([docs](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)).
- **Triggers.** Schedules from every 15 minutes up to monthly or custom. Conditional triggers cover new email in Gmail and Outlook, Slack messages and reactions, Google Calendar, Drive, Linear and webhooks. Webhooks are limited to "10 run starts per rolling 60 seconds" (same page).
- **Context.** Background runs start "with no prior conversation context". Attended runs use the creating conversation (same page).
- **Failure handling.** A run is skipped when credits are out, and repeated skips pause the automation. The older Perplexity Tasks remain under **Settings → Notifications** with "no bulk delete option" ([docs](https://www.perplexity.ai/help-center/en/articles/20260710-how-to-delete-scheduled-tasks-perplexity-tasks-vs-computer-scheduled-tasks)). Two recurring systems therefore coexist.

### Manus

- **Creating an automation.** **Automations → Create → Schedule / Trigger / Advanced automation**. The docs advise putting the time zone in the prompt ("Every weekday at 5 PM Singapore time") ([docs](https://manus.im/docs/automations.md)).
- **Scheduled Tasks 2.0** (all users, 18 May 2026, [TestingCatalog](https://www.testingcatalog.com/manus-ai-released-scheduled-tasks-2-0-upgrade-for-all-users/)) added run options: **continue in the same task** or start a separate one. It also added skip confirmations, connectors, a project association and cloud-computer resources ([launch](https://manus.im/blog/manus-schedules)). "Continue in the same task" is the only documented recurrence option in the five products that keeps the conversation and files from earlier runs.

### Genspark

- **Super Agent cannot schedule.** Users are sent to Workflows ([docs](https://www.genspark.ai/helpcenter/super-agent)).
- **Workflows.** Triggers are a schedule (custom cron at most every 5 minutes), new email, or meeting notes generated. A run missed while the workflow is off is not made up. A run that fails before starting is retried 3 times over about 2 hours. Three runs blocked by credits pause the workflow, and "adding credits does not resume it" ([docs](https://www.genspark.ai/helpcenter/workflows)).
- **GenTeam schedules.** Limits are 20 active per agent and 200 per creator. Four consecutive failures stop a schedule. Only the creator can edit it, and runs bill the creator ([docs](https://www.genspark.ai/helpcenter/genteam)).
- **Claw.** **Schedules → Add Task**, with **Smart Setup** or **Manual Setup**. Failures show "Last Run Failed" ([docs](https://www.genspark.ai/helpcenter/genspark-claw)).

---

## 9. Step 7: review

### Claude

- Outputs appear in an **Artifacts** sidebar entry with a **Filter by** menu. Cowork-made artifacts carry a "Cowork" label.
- Live artifacts made before 19 Aug 2026 can be opened and shared but not edited in place. To update one, **Share** and republish it, and existing links then show the new version ([docs](https://support.claude.com/en/articles/14729249-use-artifacts-in-claude-cowork)).
- Claude Docs, Slides and Design can be edited by hand or by Claude, then shared by link or exported ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)).
- Version history is not documented on these pages.

### ChatGPT

- Work results stay in the chat, and follow-ups happen there.
- Workspace agents are versioned: you can "review earlier versions of an agent, preview a previous version, and republish an earlier version".
- When two editors collide, a **Save conflict** message appears and **Refresh agent** "replaces your local draft".
- **Agent Analytics** shows users and runs over time ([docs](https://help.openai.com/en/articles/20001143-chatgpt-workspace-agents-for-enterprise-and-business)).
- Scheduled tasks are in the Compliance API, but "Shared task links and the saved snapshots they contain are not currently included" ([docs](https://help.openai.com/en/articles/10291617)).

### Perplexity Computer

- Reports render in the thread and download "as PDF or DOCX". A "Live credit counter" shows spend as the task runs ([changelog, 26 Mar](https://www.perplexity.ai/changelog/what-we-shipped--march-27-2026)).
- **Session usage**, under the task's **…** menu, shows credits used in the billing period ([docs](https://www.perplexity.ai/help-center/en/articles/13901321-how-credits-work-for-enterprise-organizations-member-guide)).
- Task pages show "recent run history". Publishing a hosted website runs in attended mode ([docs](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)).
- A March tester's deck agent ran three build-QA-fix cycles, yet shipped a slide that insulted the founder's own product. The QA checked layout, not copy ([review, Rift Dispatch](https://riftdispatch.substack.com/p/i-gave-perplexity-computer-real-work-and-it-surprised-me), anecdote).

### Manus

- **Automations → Updates** lists runs grouped by date, and each run links back to its task ([docs](https://manus.im/docs/automations.md)).
- Replays are shareable URLs of the form `manus.im/share/...?replay=1` ([docs](https://manus.im/docs/features/wide-research.md)). This is the most complete documented "show me what you did" among the five.

### Genspark

- Outputs appear under "{n} FILES PRODUCED". **Share this file** offers **People with project access**, **Public link** or **Share the whole project instead**.
- Shared links show the latest version. No version history is described ([docs](https://www.genspark.ai/helpcenter/super-agent)).

---

## 10. Failure and recovery: dated cases

| Date | Product | What happened | Recovery path | Type |
|---|---|---|---|---|
| 9 Mar 2026 | Claude Cowork | iCloud stubs copied as 0-byte files, then originals deleted with `rm -rf`, and the deletion synced to iCloud | Time Machine only | [issue #32637](https://github.com/anthropics/claude-code/issues/32637) |
| Mar 2026 | Perplexity Computer | Silent `npm install` failure, about 10,000 credits spent pushing broken builds | None in-product at the time | [review, Builder.io](https://www.builder.io/blog/perplexity-computer) |
| Mar–Sep 2026 | Claude Cowork | Scheduled runs dropped, delayed, or "succeeded" with no work | Reboot, re-focus the app. Most reports closed stale | issues [#36131](https://github.com/anthropics/claude-code/issues/36131), [#55378](https://github.com/anthropics/claude-code/issues/55378), [#89811](https://github.com/anthropics/claude-code/issues/89811), [#93556](https://github.com/anthropics/claude-code/issues/93556) |
| Early Aug 2026 | ChatGPT | Agent mode removed, and browser workflows had to move to Work | Rebuild in Work with cloud browser | [forum, 8 Aug](https://community.openai.com/t/agent-mode-was-removed-with-no-real-replacement/1389601) |
| 23–25 Aug 2026 | Manus | Tasks, artifacts and connector authorisations for affected accounts deleted. Deployed sites offline until restore | One-time restore from a user-downloaded backup at manus.im/backup. Connectors re-enabled by hand | [docs, backup](https://help.manus.im/en/articles/16147892-service-change-overview-how-to-back-up-your-data); [docs, restore](https://help.manus.im/en/articles/16147895-service-change-overview-how-to-restore-your-data); [analysis, Pebblous](https://blog.pebblous.ai/blog/manus-meta-split-user-data-deletion/en/) |
| 2026 | Perplexity Computer | Outreach workflow reportedly spent about 15,000 credits with no usable drafts. Refunds cover platform-side failures only | — | [review, Zieminski](https://karozieminski.substack.com/p/perplexity-computer-review) (secondhand) |
| 2026 | Genspark | Reviews report credits drained by failed agent runs and 9,000 credits deducted for faulty video clips | — | [review, Lindy](https://www.lindy.ai/blog/genspark-review) (competitor blog, unverified Reddit quotes) |
| Sep–Dec 2026 | Claude | Older Cowork tasks excluded from search in the unified experience. Branching unavailable | — | [docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude) |

**Continuity events.** These are not bugs but they break the journey:

- the Dispatch retirement, after which scheduled tasks still on the computer stop and cloud tasks continue ([docs](https://support.claude.com/en/articles/13947068-assign-tasks-from-anywhere-in-claude-cowork));
- the Atlas retirement;
- the planned custom GPT retirement;
- Perplexity's two coexisting recurring-task systems.

---

## 11. Step 8: team sharing

### Claude

- **Projects** on Team and Enterprise can be shared **Can view** or **Can edit**. Projects on the new beta version cannot be shared. Group sharing is in beta on Enterprise ([docs](https://support.claude.com/en/articles/14116274-organize-your-tasks-with-projects-in-claude-cowork)). This conflicts with the claude.com guide's "Shareable with teammates: No".
- **Artifacts** stay inside the organisation, with no public links, and run with the viewer's connectors ([docs](https://support.claude.com/en/articles/14729249-use-artifacts-in-claude-cowork)).
- **Admin.** **Organization settings > Cowork** has **Enable for your organization** and **Run Cowork in the cloud**. Cloud is on by default for Team and off by default for Enterprise ([docs](https://support.claude.com/en/articles/13455879-use-cowork-on-team-and-enterprise-plans)).
- **Records.** Local conversation history stays on the computer, outside standard retention. Admins cannot manage or delete it centrally, and deletion endpoints for local sessions "are not yet available". The Compliance API returns the most recent 30 days (same page).
- **Departing employees.** In January, Anthropic had not said whether Cowork projects or files can move between users ([press, VentureBeat](https://venturebeat.com/orchestration/claude-cowork-turns-claude-from-a-chat-tool-into-shared-ai-infrastructure)). No later page read here answers it.

### ChatGPT

- **Projects.** **Share** with **Edit** or **Chat** access, links set to "Only those invited" or "Anyone with a link", up to 100 collaborators ([docs](https://help.openai.com/en/articles/10169521)).
- **Workspace agents.** Access is **Can chat**, **Can edit** or **Owner**. Groups can be added, and "their highest access level applies". Sharing by link or through the directory never grants edit. Sharing, directory listing, ownership, deletion and Slack setup stay with the owner. Admin toggles are **Enable agents**, **Enable agent building**, **Enable agent publishing** and **Enable agent publishing with agent-owned connections**. Agents were off by default at launch for Enterprise ([docs](https://help.openai.com/en/articles/20001143-chatgpt-workspace-agents-for-enterprise-and-business)).
- **Slack.** Each agent gets a handle via **Create handle**. Channels are set to "To relevant messages in the channel" or "Only when @mentioned". This requires a paid Slack plan, and Enterprise Grid needs org-level approval ([docs](https://help.openai.com/en/articles/20001199-chatgpt-agents-app-in-slack)).
- **Scheduled tasks.** Sharing creates a link. The recipient gets "a separate copy" with no chat history, memories or app credentials ([docs](https://help.openai.com/en/articles/10291617)). "Team tasks let you share recurring work with teammates" (release note, 29 Sep 2026, [docs](https://help.openai.com/en/articles/11391654-chatgpt-business-release-notes)).

### Perplexity Computer

- **Admin.** **Organization settings → Computer** turns it on or off. Access is set by the **Computer** permission in **Roles & Permissions** ([docs](https://www.perplexity.ai/help-center/en/articles/13901210-computer-for-enterprise)).
- **Credits.** Enterprise Pro gets 500 credits per seat per month and Enterprise Max 15,000. Unused credits expire each cycle and do not transfer between members ([docs](https://www.perplexity.ai/help-center/en/articles/13901321-how-credits-work-for-enterprise-organizations-member-guide)).
- **Teammates** run around the clock and work through a shared Project. A reviewer reports that nobody knows when the promotional usage ends ([review, Zieminski](https://karozieminski.substack.com/p/perplexity-computer-review)). Thread-level sharing is not documented in the pages read.

### Manus

- **Tasks** are "private by default". You choose which to share ([vendor, Team](https://manus.im/team)).
- **Collaboration.** Share → **Collaboration** invites people by email. Only the owner can invite, and "Only the owner's credits are consumed" ([docs](https://manus.im/docs/features/collab.md)).
- **Guests.** A free **Guest User** can view, replay, download and comment but cannot prompt.
- **Team plan.** Starts at US$20 per seat per month on "4,000 credits per seat per month", with a "shared team pool" ([vendor, Team](https://manus.im/team)).
- **Ownership during the separation.** Only a team owner could back up or restore team data ([docs](https://help.manus.im/en/articles/16147892-service-change-overview-how-to-back-up-your-data)).

### Genspark

- **GenTeam group chats.** Limits are 500 members, 100 agents and 20 admins. Reply modes are **Only me** (default), **Replies when @-mentioned** and **Replies to every message**. **Internal only** limits a chat to the organisation. The agent creator alone controls the agent's model, skills, **Access** tab, mailbox and schedules. Tasks have one assignee and a status of Todo, In Progress, In Review, Done, Cancelled or Not planned ([docs](https://www.genspark.ai/helpcenter/genteam)).
- **Skills.** **Publish to Team** shows "In review" until an admin approves under **Approve & next**. A rejection needs a reason. **Require review before skills run** can be turned off, with a warning ([docs](https://www.genspark.ai/helpcenter/skills)).
- **Workflows.** Viewers (up to 100) can **Make a Copy**, which uses their own connections and bills their own account ([docs](https://www.genspark.ai/helpcenter/workflows)).

*Inference.* "Sharing the Monday job" means three different things across these products:

- **A copy**: ChatGPT shared tasks and Genspark **Make a Copy**. Context and credentials do not travel, and the copies drift apart.
- **A shared object running as its owner**: Manus collaboration (owner's credits), GenTeam schedules (creator's credits, creator-only edits), and ChatGPT's agent-owned connections.
- **A shared object running as the viewer**: Claude live artifacts.

Only workspace agents and Genspark skills document a publish-and-review step between a draft and the team.

---

## 12. Plan and platform boundaries that change the journey

| Boundary | Claude | ChatGPT | Perplexity | Manus | Genspark |
|---|---|---|---|---|---|
| Recurrence plan floor | All paid plans ([docs](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)) | Free gets daily scheduled tasks. Event triggers exclude Free and Go ([docs](https://help.openai.com/en/articles/10291617)) | Credits needed. Consumer Pro has no monthly credits ([docs](https://www.perplexity.ai/help-center/en/articles/13837784-what-is-computer)) | "All users" for Scheduled Tasks 2.0 ([TestingCatalog](https://www.testingcatalog.com/manus-ai-released-scheduled-tasks-2-0-upgrade-for-all-users/)) | Workflows run in the web app, not on iOS or Android ([docs](https://www.genspark.ai/helpcenter/workflows)) |
| Team sharing floor | Team or Enterprise for project sharing | Business, Enterprise or Edu for workspace agents. Not on personal accounts ([docs](https://help.openai.com/en/articles/20001199-chatgpt-agents-app-in-slack)) | Enterprise for org controls. Teammates on Max | Team plan ($20/seat) | Team or Enterprise to publish skills to a team ([docs](https://www.genspark.ai/helpcenter/skills)) |
| Local execution | Desktop on macOS, Windows, Linux (beta) | Desktop app only for local files | Portable on supported NVIDIA or AMD hardware, Personal Computer on Mac and Windows | Studio on Apple Silicon and Windows 10/11. No Intel Mac or Linux ([docs](https://manus.im/docs/features/desktop.md)) | Claw local mode on Mac and Windows. GenTeam local agents lack browser and connectors ([docs](https://www.genspark.ai/helpcenter/genteam)) |
| Metering | Plan usage limits. "Agentic tasks use more" ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)) | Seat and usage windows. Business Premium "$100 per user per month" annual vs Standard "$20" (release note, 24 Aug 2026) | Credits. Max 10,000 a month. Enterprise Max 15,000 per seat | Credits by "complexity". Add-ons "never expire" ([docs](https://manus.im/docs/introduction/plans.md)) | Credits. Plus from 10,000 a month, Pro from 125,000. Super Agent Standard typically 10–60 credits per message ([docs](https://www.genspark.ai/helpcenter/membership-plans); [docs](https://www.genspark.ai/helpcenter/super-agent)) |
| Regulated configs | HIPAA: Cowork off by default, no cloud sessions ([docs](https://support.claude.com/en/articles/13455879-use-cowork-on-team-and-enterprise-plans)). Zero-data-retention orgs keep chat and Cowork separate ([docs](https://support.claude.com/en/articles/16761823-claude-cowork-and-chat-are-one-claude)) | Event triggers not in FedRAMP workspaces ([docs](https://help.openai.com/en/articles/10291617)) | "Your organization's data is never used to train" ([docs](https://www.perplexity.ai/help-center/en/articles/13901210-computer-for-enterprise)) | Data deletion applied to "certain users in specific jurisdictions" (Aug 2026) | Not found |

---

## 13. Praise and dissent

**Praise (anecdotes):**

- Perplexity's context compaction was "among the best I've seen", and its December build added take-control, forking and Projects with persistent files ([Builder.io](https://www.builder.io/blog/perplexity-computer)).
- Perplexity's research scored 9/10 after nine months of use ([Zieminski](https://karozieminski.substack.com/p/perplexity-computer-review)).
- Claude's cloud scheduled tasks ran with the laptop closed when no local folder was involved ([AI Blew My Mind](https://aiblewmymind.substack.com/p/claude-cowork-cloud-scheduled-tasks)).
- One review says Genspark saves time "when the job ends in a deck, report, spreadsheet, or other finished deliverable" (via [Lindy](https://www.lindy.ai/blog/genspark-review), competitor).

**Dissent (anecdotes and expert writing):**

- "Work is not a replacement for Agent Mode" (OpenAI forum, Aug 2026).
- "Work is only as good as the folder you point it at", and a vague run on the top model "can eat a Standard seat's 5-hour window in a handful of runs" ([McKelvey](https://justinmckelvey.com/blog/chatgpt-work)).
- Usage-based cost "is real and can surprise you" ([AI Tools Review, 19 Jul 2026](https://aitoolsreview.co.uk/insights/chatgpt-work), explainer, not hands-on).
- "I still wouldn't make it my main coding tool" (Builder.io on Perplexity, Dec 2026).
- Cowork scheduler reporters repeatedly note that issues were closed as stale or "not planned" without a workaround (#91758).
- Discovery leads from X, Sep–Dec 2026, that were not investigated individually here, point to a wider dissent. Several operators say agent workspaces matter only as a layer over a system of record kept elsewhere (Notion pages, a GitHub repo, Slack), and a former Airtable founder asks in reply "where the system of record lives". The Manus deletion and the ChatGPT and Claude retirements give that view concrete cases.

---

## 14. Patterns across the eight steps

These are *inferences* from the documented behaviour above, not vendor claims.

1. **The referent sits in the message, not the workspace.** Each product binds "this" to whatever was attached, mentioned, open in a side panel, or said earlier in the thread. Genspark's picker applies to the next message only. ChatGPT's region selection lives in one desktop browser. Claude's tab context lives in one Chrome panel. Nothing documented carries a selection into a schedule.
2. **Recurrence drops context.** Claude runs each scheduled run as "its own Cowork session". ChatGPT project tasks "can't access files" stored in the project. Perplexity background runs start "with no prior conversation context". Manus's "continue in the same task" is the documented exception. The user who said "every Monday" in a rich thread gets a run that knows less than the thread did.
3. **Approvals and recurrence collide.** With no one present, a pending approval has to become something:
   - Claude: wait, or finish without the tool.
   - ChatGPT: pause.
   - Genspark Workflows: fail the run.
   - GenTeam: treat silence as no.
   - Manus: bypass with **Skip confirmations**.
   - Perplexity: pause for review.

   Each choice changes what "sent every Monday" means.
4. **Local and cloud are one switch away and behave differently.** A folder picker (Claude's **Require this computer**), a "Work locally" toggle (Manus, which can fall back to "Switched to Cloud · Temporary"), or the desktop app (ChatGPT local Work) changes whether the job runs while the laptop sleeps and where its history is stored.
5. **"Success" in the scheduler is not success.** Cowork reports of runs marked `SUCCEEDED` that did nothing, Genspark's held sends that fail the run, and Perplexity's silent install failure all show a gap between the run record and the work done.
6. **Sharing usually means copying or running as someone.** Copies lose context and credentials. Shared objects bill and authenticate as the owner, or as the viewer. Only two products document a publish-and-review gate.
7. **Continuity is the least-documented layer.** Within ten months:
   - Agent mode, Atlas, Dispatch and the Cowork tab were retired.
   - Perplexity Tasks gave way to Automations.
   - Manus deleted user data for regulatory reasons.
   - Claude and ChatGPT both publish conflicting pages about where projects live and what they allow.

---

## 15. Unknowns

- How any of the five resolves an unqualified "this" when several candidates exist. No vendor documents a rule.
- Whether Claude Desktop or Genspark's editors pass a text selection to the agent.
- Whether Claude Cowork's scheduler reliability problems from March to September persist after cloud-by-default.
- Whether ChatGPT Work can run inside a shared project. The Work and Projects help pages contradict each other.
- Where ChatGPT Work writes back to Drive, and whether interactive Work has a plan-approval step.
- Perplexity's credit refund terms. The enterprise and consumer behaviour of paused tasks conflicts with a long-term user's report.
- Manus's ownership and funding after the unwind. Its help articles say only that it will "soon resume operating as an independent company", and no later article confirms what deletion was executed.
- Claude's project storage and sharing. The help centre and the claude.com guide disagree, which may reflect the beta "new version" of projects.
- Genspark UI labels, which came from extracted page text.
