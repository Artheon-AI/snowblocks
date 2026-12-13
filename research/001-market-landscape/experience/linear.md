# Linear: experience and engineering teardown, with Asana and GitHub Projects

[Market survey](../README.md) · [Workspace navigation](navigation.md) · [Issue to agent](../fieldwork/issue-to-agent.md) · [Local-first software](../systems/local-first.md)

Researched 13 December 2026. Asana and GitHub Projects provide comparisons for specific interactions. See the [Orbit study](../fieldwork/issue-to-agent.md) for the December agent announcements.

Source labels:

- **[docs]**: the vendor's current help, developer or pricing pages. They are undated, so they describe the product as of December 2026.
- **[changelog]**: a dated vendor release note.
- **[eng]**: a dated engineering or product post by the vendor or its staff.
- **[RE]**: independent reverse engineering by someone outside the company.
- **[forum]**: a dated thread on a vendor-run community forum. Posts by staff are marked as staff.
- **[HN]**: a dated Hacker News thread. These are anecdotes from individual commenters.
- **[3p]**: a third-party review, news piece or compilation.
- **Inference** marks a conclusion this chapter draws itself. **Unknown** marks something no source settled.

Linear ships continuously. A mechanism described in a 2021–2024 source is treated as historical unless a 2026 source confirms it.

---

## 1. Status, plans and billing boundaries (verified December 2026)

### 1.1 Linear

The plan table now comes from Linear's own pricing page ([docs, pricing](https://linear.app/pricing)).

| | Free | Basic | Business | Enterprise |
|---|---|---|---|---|
| Price (per user/month, billed yearly) | $0 | $10 | $16 | Custom, annual billing only |
| Teams | 2 | 5 | Unlimited | Unlimited |
| Issues | 250 | Unlimited | Unlimited | Unlimited |
| File upload | 10 MB | Unlimited | Unlimited | Unlimited |
| Sub-teams | — | — | 1 level | 5 levels |
| Private teams, guests | — | — | Yes | Yes |
| Triage responsibility, rules, Intelligence | — | — | Yes | Yes |
| Issue SLAs, Insights, Slack and email intake | — | — | Yes | Yes |
| Dashboards, web forms, sub-initiatives, audit log, SAML, SCIM | — | — | — | Yes |
| Releases | — | — | 15 pipelines | Unlimited |
| Guided reviews | — | Yes | Yes | Yes |
| API rate limit | Standard | Standard | 2× | 5× |
| Linear Agent, MCP, agent platform, Workbench, review queue | Included on every plan | | | |
| Cloud coding agent, Automations, Review agent | Usage-based (AI credits) | | | |

**The pricing page shows only yearly rates.** The billing docs say monthly billing exists and that yearly gets "discounted rates", but neither page gives a monthly figure ([docs, billing](https://linear.app/docs/billing-and-plans)). Third-party aggregators report $12 and $18 per user per month when billed monthly ([3p, Activepieces](https://www.activepieces.com/blog/linear-app-pricing-every-plan-and-seat-cost-2026)). **Unknown:** no Linear page confirms those monthly figures.

**How seats are counted** ([docs, billing](https://linear.app/docs/billing-and-plans)):

- Linear bills for "unsuspended users in any role". Guest accounts are a Business feature, so on the reading of "any role", guests count as billed seats. **Inference**, consistent with an April 2026 complaint about paying full price for read-only stakeholders that this study could not trace to its original post ([3p, IntentBus](https://intentbus.com/what-people-say-about/linear/)).
- On yearly plans, adding a user mid-year creates a pro-rated charge, billed as a monthly true-up. Suspending a user creates a pro-rated credit that is applied to future invoices and never refunded. Issued invoices are not edited.
- A cancellation takes effect at the end of the period. "Nothing will be deleted", but a workspace with more than 250 issues can no longer create issues. All members become Admins, "as all users are Admins on free plans".
- Startups with a partner affiliation get up to 6 months of Business free. Non-profits and education users get 75% off Basic and Business.

**AI credits** are a separate prepaid, workspace-wide US-dollar balance ([docs, AI credits](https://linear.app/docs/ai-credits)):

- They pay for the cloud coding agent, Automations and Linear Review. Other AI features are included in the plan.
- Automations runs typically cost $0.07–$0.20 when no coding session is started. A Standard review costs $0.98 and a Deep review $2.60. Failed or canceled reviews are free, but other failed runs are billed for the resources they used.
- The sandbox is billed per 5 minutes by size: $0.03125 (Small, 1 vCPU and 8 GB) up to $0.25 (XL, 8 vCPUs and 64 GB). In August 2026 the flat price was "$0.25 per 20-minute block" ([changelog, 20 Aug 2026](https://linear.app/changelog/2026-08-20-coding-environments)). The per-size table replaced it.
- The minimum top-up is $10, and the minimum automatic reload is $50. Only credit cards are accepted. Credits expire 12 months after purchase.
- "Can an admin… control who… has access to use credits? Not at this time." Anyone who can use a credit-consuming feature spends from the shared balance. Guests can be blocked from agents with a security toggle. Balances can go "slightly negative" because they are not updated in real time.

### 1.2 Asana

From Asana's pricing page ([docs, Asana pricing](https://asana.com/pricing); [markdown copy](https://asana.com/pricing.md)):

| | Personal | Starter | Advanced | Enterprise, Enterprise+ |
|---|---|---|---|---|
| Price per user/month | $0 | $10.99 yearly, $13.49 monthly | $24.99 yearly, $30.49 monthly | Contact sales |
| Users | 2 | No seat limit | No seat limit | No seat limit |
| Views | List, board, calendar | Adds timeline and Gantt | Adds portfolios, goals, resource management, approvals, tables | Adds capacity planning, view-only licences, SAML, SCIM |
| AI Teammates and Asana Dash | — | 5 requests per user per month, max 50 per account | Same | 5 per user, max 250 per account |
| AI Studio credits per billing account per month | — | 50K | 75K | 200K |

- **Seats are sold in blocks.** Between 2 and 5 users, seats are added one at a time. Up to 30 users, in blocks of 5. Up to 100, in blocks of 10. Up to 500, in blocks of 25. Above that, in blocks of 50 ([docs, pricing](https://asana.com/pricing.md)). A 12-person team pays for 15 seats. Linear and GitHub bill per user.
- **AI requests beyond the allotment** cost $0.50 each if prepaid or $0.60 pay-as-you-go. Failed, timed-out or canceled tasks are not charged. Admins get alerts at 65%, 85% and 100% and can set a monthly spending cap.
- **Product status.** AI Teammates are "now available to all paid customers", according to a staff reply on 2 Oct 2026. In mid-September an Advanced customer had still been on a waiting list ([forum, 14 Sep–2 Oct 2026](https://forum.asana.com/t/1155373)). **Command by Asana**, Asana's engineering-planning product and the one aimed at Linear's market, was announced as available on 24 Sep 2026. It is sales-led: "Reach out to your Account Manager for details on rollout and access", and pricing is quote-only ([eng, Asana, 24 Sep 2026](https://asana.com/inside-asana/command-by-asana); [docs, Command](https://asana.com/product/command)). On 1 Oct 2026 a forum user who runs product development on Linear said they would test Command "when it becomes fully self-service" ([forum](https://forum.asana.com/t/1156506)). In December its GM wrote, "We're still early" ([eng, Trevin Chow](https://asana.com/inside-asana/why-i-joined-asana-to-build-command)).

### 1.3 GitHub

- GitHub Free is $0, Team is $4 per user per month and Enterprise is $21 per user per month ([docs, GitHub pricing](https://github.com/pricing)). Projects is part of every plan.
- **Limits by plan.** Auto-add workflows per project: 1 on Free, 5 on Pro and Team, 20 on Enterprise ([docs, adding items automatically](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/adding-items-automatically)). A project holds up to 50 fields and 50,000 items, counting the archive ([docs, about Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/learning-about-projects/about-projects); [archiving](https://docs.github.com/en/issues/planning-and-tracking-with-projects/managing-items-in-your-project/archiving-items-from-your-project)).
- **Preview status matters here.** Issue statuses and repository boards are in public preview (§5.3). The GitHub Command Palette is in public preview and "deactivated by default" (§3.3).

---

## 2. Object model

### 2.1 Linear

- **The workspace contains teams, and teams are the main unit.** Each team owns its workflow statuses, triage queue and cycles. An issue belongs to exactly one team ([docs, conceptual model](https://linear.app/docs/conceptual-model)).
- **Sub-teams** inherit cycles, statuses, estimates, labels and templates from their parent. Business allows one level and Enterprise five ([docs, pricing](https://linear.app/pricing)). Linear's November guidance is to start with "the smallest possible number of parent teams" and to use labels, not sub-teams, for categories of work ([eng, Tyler Black, 10 Nov 2026](https://linear.app/now/best-practices-large-workspaces-teams)).
- **Projects** group issues around one outcome and can span several teams. "Issues can only be associated with one project at a time." The suggested workaround is sub-issues in different projects. A project has a single lead, and members "have to opt-in to receive notifications". IDs follow the form `P-TEAM-123` ([docs, projects](https://linear.app/docs/projects)). Project and initiative IDs shipped on 24 Sep 2026 ([changelog](https://linear.app/changelog)).
- **The project's lead team** decides which project statuses it can use. Team-specific project statuses require Business ([docs, project status](https://linear.app/docs/project-status)).
- **Initiatives** sit above projects. Sub-initiatives require Enterprise.
- **Documents** gained company-wide and team homes on 3 Dec 2026 (§9.6).

The issue remains the single carrier object. Triage, cycles, project progress, agent delegation and Diffs code review are all states, fields or attachments of an issue.

### 2.2 Asana: one task, many projects

Asana's model is the reverse on the most important point. A task can be **multi-homed**, meaning it lives in several projects at once. Removing it from one project with `Tab P` keeps it in the others, while deleting it removes it from all of them ([forum, multi-homing best practices, updated 3 Oct 2026](https://forum.asana.com/t/229957)). Custom fields belong to projects. Since early 2026 the task pane groups fields under each project. That change drew a 144-post, 462-like thread asking for the old consolidated list back ([forum, Jan–Sep 2026](https://forum.asana.com/t/1117994)). One poster in that thread said the change was "a primary driver behind us moving more of our work over to Linear" (24 Sep 2026).

Asana's work-management core has no team-owned workflow states and no built-in cycle object on the pages read. Status usually lives in sections or custom fields. A November 2026 forum thread shows the limits of reporting across projects. A partner consultant listed them, and an Asana staff member confirmed that outside portfolios "Universal Reporting is the main way" to report across projects, and that "There isn't a cross‑project task Gantt". The workaround is a tracker project that multi-homes the key tasks ([forum, 6–9 Nov 2026](https://forum.asana.com/t/1160967)).

### 2.3 GitHub: issues live in repositories, Projects sit on top

A GitHub issue belongs to one repository. A Project is a separate table, board or roadmap at user or organisation level that references issues and pull requests from any number of repositories. Edits sync both ways: changing an assignee in the project changes the issue ([docs, about Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/learning-about-projects/about-projects)). In 2026 GitHub moved structure down onto the issue itself:

- **Issue fields** became generally available on 2 Jul 2026, after "more than 40,000 organizations" adopted them in preview. Every organisation gets Priority, Effort, Start date and Target date by default ([changelog, 2 Jul 2026](https://github.blog/changelog/2026-07-02-issue-fields-are-now-generally-available)).
- **Issue statuses** have been in public preview since 23 Nov 2026 (§5.3). They are the closest thing in the three products to Linear's workflow categories.

**Inference:** GitHub is converging on Linear's model, with typed statuses and fields on the issue, while keeping the repository as the owner. Asana keeps the opposite model, where one task can belong to many projects.

---

## 3. Keyboard grammar

### 3.1 Linear

Linear still has no fetchable shortcut reference. `linear.app/docs/keyboard-shortcuts` returns 404. In the app, `?` opens a searchable shortcut panel ([changelog, 25 Mar 2021](https://linear.app/changelog/2021-03-25-keyboard-shortcuts-help); [changelog, 2022 desktop app](https://linear.app/changelog/2022-03-15-new-desktop-app)). Individual feature pages confirm the following shortcuts.

| Layer | Keys | Source |
|---|---|---|
| Command menu | `Cmd/Ctrl K`. Typing `i`, `p`, `u`, `t`, `l`, `f` or `d` followed by a space scopes the menu to issues, projects, users, teams, labels, favourites or documents | [docs, search](https://linear.app/docs/search) |
| Search | `/` searches the whole workspace, capped at 500 results, with common English stop words removed unless the query is quoted. `Cmd/Ctrl F` filters the current view or the Inbox. `O I` searches recent issues by title or ID | [docs, search](https://linear.app/docs/search) |
| Go-to | `G I` Inbox, `G M` My issues, `G S` settings, `G X` archives | [docs, inbox](https://linear.app/docs/inbox); [my issues](https://linear.app/docs/my-issues); [project notifications](https://linear.app/docs/project-notifications); [delete/archive](https://linear.app/docs/delete-archive-issues) |
| Open | `O P` project, `O G` linked pull request or synced GitHub issue (added around Aug–Sep 2026), `O B` Workbench chat | [docs, project notifications](https://linear.app/docs/project-notifications); [changelog index](https://linear.app/changelog); [docs, Workbench](https://linear.app/docs/workbench) |
| Property verbs | `Shift P` project, `Shift M` milestone, `F` filter, `Cmd/Ctrl I` details sidebar (which holds the project and cycle graphs), `Cmd/Ctrl Shift I` Insights panel | [docs, projects](https://linear.app/docs/projects); [milestones](https://linear.app/docs/project-milestones); [insights](https://linear.app/docs/insights) |
| Other single keys | `A` assignee, `I` assign to me, `L` label, `S` status, `P` priority, `Shift C` cycle and `R` rename come from a community table and are not on a Linear page that was read | [3p, KeyCombiner](https://keycombiner.com/collections/linear/) |
| Clipboard and export | `Cmd Opt C` copies an issue or document as Markdown "for use in AI chat tools", including comments and customer requests. It works on several selected issues | [docs, exporting data](https://linear.app/docs/exporting-data) |
| Agent | `Cmd/Ctrl J` opens Linear Agent. In Workbench, `B` starts a new chat | [docs, Linear Agent](https://linear.app/docs/linear-agent); [Workbench](https://linear.app/docs/workbench) |

Contexts reuse keys for their own verbs:

- **Triage:** `1` accept, `2` decline, `3` or `MM` duplicate, `H` snooze ([docs, triage](https://linear.app/docs/triage)).
- **Inbox:** `Backspace` deletes, `Shift Backspace` deletes all read, `U` toggles read, `Alt U` marks all read, `H` snoozes ([docs, inbox](https://linear.app/docs/inbox)). On an issue, `H` sets a reminder instead.
- **Subscriptions:** Linear's own pages disagree. The Notifications page says `Shift S` subscribes and `Cmd/Ctrl Shift S` unsubscribes. The My Issues page says `Shift S` toggles subscription and `Cmd/Ctrl Shift S` "manage[s] subscribers". The Inbox page says `Shift S` unsubscribes ([docs, notifications](https://linear.app/docs/notifications); [my issues](https://linear.app/docs/my-issues); [inbox](https://linear.app/docs/inbox)).

**The keyboard layer is under strain from new surfaces.** The 5 Nov 2026 changelog fixed "↑/↓ and j/k scrolling the diff instead of moving through the Inbox when a review's diff tab is open". It also added `Alt E` to expand all unchanged code in Diffs. On 12 Nov "Commands that exactly match your search now rank above an issue with the same title" ([changelog index](https://linear.app/changelog)). One X user reported on 12 Dec 2026 that a custom "send ticket to agent" action had lost its menu button to Linear's own build actions and could now be reached only by shortcut (anecdote, [X](https://x.com/NickyHajal/status/2131793737323892807)).

**Platform boundary.** The desktop app is recommended partly because "Keyboard shortcuts have less risk of conflicting with browser-based presets" ([docs, get the app](https://linear.app/docs/get-the-app)).

### 3.2 Asana: `Tab` chords

Asana's shortcuts use `Tab` plus a letter, and `Cmd/Ctrl /` opens the full in-app list. Asana's help centre pages sit behind a Salesforce login redirect for automated fetches, so the keys below come from dated forum posts:

- `Tab Q` quick add, `Tab M` assign to me, `Tab P` add to project, `Tab O` collapse sidebar, `Tab X` full screen, `Cmd/Ctrl Shift +` new task from the desktop app in the background ([forum, power-user guide, 17 Dec 2025](https://forum.asana.com/t/1110390)).
- `Tab I` Inbox and `Tab H` Home ([forum, user reply, 14 Aug 2026](https://forum.asana.com/t/1152193)).

There is **no setting to turn shortcuts off**. A November 2026 request says stray keystrokes "do things I didn't anticipate". The suggested workaround is to click an empty spot before typing and to rely on the Undo toast ([forum, 6–8 Nov 2026](https://forum.asana.com/t/1161029)). A request for a keyboard-only "copy task link" was filed as an accessibility gap on 2 Oct 2026 ([forum](https://forum.asana.com/t/1157384)).

### 3.3 GitHub

- **Site-wide keys:** `S` or `/` search, `G N` notifications. On issue lists, `C` creates an issue, and `L`, `M` and `A` filter by or edit labels, milestones and assignees ([docs, keyboard shortcuts](https://docs.github.com/en/get-started/accessibility/keyboard-shortcuts)).
- **Inside a project**, the grammar is spreadsheet-like. Arrow keys move between cells, `Enter` edits a cell, `Shift Space` selects an item, `Space` opens it, `e` archives the selection, and `Cmd/Ctrl Shift \` opens the row actions menu. Cards on a board are moved with `Enter` then the arrow keys.
- **Notifications:** `E` marks as done, `Shift U` unread, `Shift I` read, `Shift M` unsubscribe.
- **Command Palette** (`Cmd/Ctrl K`) is in public preview and **off by default**. Inside a project, a project-specific palette replaces it ([docs, command palette](https://docs.github.com/en/get-started/accessibility/github-command-palette)).

**Contrast.** Linear's keys act on issue properties by default. GitHub Projects' keys act on table cells, and property editing goes through the cell editor. Asana gates its verbs behind `Tab`, which avoids clashes with typing but costs an extra key on every action.

---

## 4. Selection and bulk action

From the "Select issues" section of [docs, creating issues](https://linear.app/docs/creating-issues):

- `J/K` or the arrow keys move focus, `X` selects, `Shift ↑/↓` extends the selection, `Cmd/Ctrl A` selects everything the current filter shows, and `Esc` clears. The usual pattern is to filter, select all, then act.
- The same commands are available three ways: `Cmd/Ctrl K`, the right-click menu, or a bulk toolbar at the bottom of the view.
- **Manual order is shared across the workspace.** Reordering by keyboard (`Alt ↑/↓`, or `Alt Shift ↑/↓` to move to the top or bottom) needs no grouping and Manual ordering, and the change "will update the manual order for everyone in the workspace" ([docs, display options](https://linear.app/docs/display-options)). A 5 Nov 2026 fix stopped status and cycle changes from reshuffling manually ordered lists ([changelog index](https://linear.app/changelog)).
- **Moving issues to another team** (`Cmd/Ctrl Shift M`) maps statuses to the closest match in the destination. Undo is partial: labels, subscribers, estimates and access-related changes "may remain".

GitHub Projects selects with `Shift Space` and `Shift ↑/↓`, and archives the selection with `e` ([docs, keyboard shortcuts](https://docs.github.com/en/get-started/accessibility/keyboard-shortcuts)). Asana uses `Cmd/Ctrl`-click and `Shift`-click ([forum guide](https://forum.asana.com/t/1110390)).

---

## 5. Inbox and notifications

### 5.1 Linear

From [docs, inbox](https://linear.app/docs/inbox) and [docs, notifications](https://linear.app/docs/notifications):

- **Subscriptions.** A user is subscribed automatically to issues they create, are assigned or are mentioned in. Being mentioned in a comment thread subscribes the user to that thread only, not to the whole issue.
- **The user cannot choose what reaches the Inbox.** "All notifications will arrive there". Other channels (desktop, mobile, Slack and email) are toggled by category, and categories are bundled: "You cannot select only status changes." To be notified when issues enter a particular status, the docs point to subscribing to a view.
- **Priority tab.** Since 3 Sep 2026 the Inbox has had a Priority tab that "separates what needs your attention from what can wait, so something like a review blocking a release never gets buried" ([changelog, 3 Sep 2026](https://linear.app/changelog/2026-09-03-priority-inbox)). Linear picks what goes there by default. Users can change it through notification sources or a filter.
- **Triage controls.** `Cmd/Ctrl F` searches by title, ID, type, assignee, team, project or priority. Snooze hides a notification until a set time. A reminder (`H` on an issue, document, project or initiative) creates a notification later. Custom dates must be typed in full ("*next quarter* not *next quar*").
- **No archive, and a cap.** "We don't support archiving notifications". The Inbox holds at most 2,000 open notifications, and anything older is automatically archived.
- **Delivery.** Desktop, mobile and Slack notifications are sent in real time. Email digests are delayed according to urgency and sent only if the Inbox item is still unread. Browser push is not supported: "For real-time desktop notifications, use the Linear desktop app."

### 5.2 Asana

- **Tabs.** Asana's Inbox has Activity, Bookmarks and Archive tabs. Users can archive, bookmark, mark unread, filter by type, create a follow-up task from a notification in one click, and pause notifications on a schedule ([docs, Inbox features](https://asana.com/features/project-management/inbox)).
- **Open requests in 2026.** Users asked for a filter that hides rule-generated notifications (31 Mar), grouping by project or person (20 May), and a right-click menu inside the Inbox (28 Jul) ([forum](https://forum.asana.com/t/1133955); [forum](https://forum.asana.com/t/1141778); [forum](https://forum.asana.com/t/1149855)).
- **Inbox moved under a mode.** In Asana's new navigation, the Inbox sits under the Work mode. One team lead said reaching it now takes extra clicks, where it used to be one click ([forum, 14 Aug 2026](https://forum.asana.com/t/1152193)). Asana tested the mode-based sidebar from October 2025 with four modes: Work, Plan, Workflow and Company ([forum, staff, 27 Oct 2025](https://forum.asana.com/t/1104749)). It shipped as part of the Q3 2026 release ([forum, staff, 30 Sep 2026](https://forum.asana.com/t/1156808)).

### 5.3 GitHub

- **Inbox actions.** The notifications inbox offers Done (kept for 3 months), Save (kept indefinitely), Unsubscribe, Read and Unread. Default filters cover assigned, participating, review-requested and mentioned. Users can add up to 15 custom query filters, such as `repo:… reason:participating` ([docs, managing notifications](https://docs.github.com/en/subscriptions-and-notifications/how-tos/viewing-and-triaging-notifications/managing-notifications-from-your-inbox)).
- **Prerequisite.** Using the inbox on web and mobile requires both Email and On GitHub notifications to be enabled.

**Contrast.** GitHub's inbox is closest to email: Done, Save and query filters. Linear's has a capped queue, a system-chosen Priority tab and no archive. Asana's has an Archive tab and turns notifications into follow-up tasks.

---

## 6. Intake and triage

### 6.1 Linear

**What lands in triage.** An issue goes to triage if an integration creates it (such as Slack or Sentry), if it is created inside the Triage view, or if a workspace member outside the team creates it. Default templates can override this. A team turns triage on under Team Settings → Automations → Triage, and can require a priority before an issue leaves triage ([docs, triage](https://linear.app/docs/triage)).

**The four decisions:**

- **Accept** (`1`) moves the issue into the workflow.
- **Decline** (`2`) moves it to a Canceled-type status and offers a comment box.
- **Duplicate** (`3` or `MM`) merges it into a chosen issue, moves its attachments and customer requests there, and cancels it.
- **Snooze** (`H`) hides it until a chosen time "or when there's new activity on that issue: whichever comes first". Snoozing "hides the issue in Triage from other users by default as well".

**Routing automation** (Business and Enterprise):

- **Triage responsibility** rotates through a fixed list of people and skips anyone inactive, without team access or out of office. It "does not balance members' existing workloads". It can follow PagerDuty, OpsGenie, Rootly or Incident.io schedules.
- **Triage rules** run "in order from the top down". When a rule moves an issue to another team, that team's rules run as well. Conflicts between rules are shown in the UI.
- **Triage Intelligence** suggests properties and flags likely duplicates ([docs, Triage Intelligence](https://linear.app/docs/triage-intelligence)). In January 2024 the duplicate detection ran on pgvector with OpenAI ada embeddings ([eng, Google Cloud blog, 17 Jan 2024](https://cloud.google.com/blog/products/databases/product-workflow-tool-linear-uses-google-cloud-databases)). A third-party breakdown from May 2026 lists turbopuffer for "similar-issue detection" ([RE, performance.dev, 3 May 2026](https://performance.dev/how-is-linear-so-fast-a-technical-breakdown)). **Unknown:** Linear has not confirmed the current design.
- **Automations** can trigger on "An issue is in triage". A Linear customer story says Cal.com went "from nearly 600 bugs in triage to zero in a few weeks" using Automations and the cloud coding agent. That is a vendor-published claim with no method given ([Linear, 1 Dec 2026](https://linear.app/learn/workflows/cal)).

### 6.2 Asana and GitHub

- **Asana** routes intake through forms, rules and, since Q3 2026, "native round robin assignment" ([forum, staff, 30 Sep 2026](https://forum.asana.com/t/1156808)). One gap surfaced in October 2026: tasks that clients add through the Client Management portal "don't seem to get added to any project by default", there is "no aggregated inbox across all clients", and rules cannot act on them. The poster said Linear "does a great job at this with its Triage" ([forum, 9 Oct 2026](https://forum.asana.com/t/1158034)).
- **GitHub** has no triage queue. Its pieces are the Backlog status, auto-add workflows and saved views. An auto-add workflow adds items when they are created or updated; existing items that match the filter "will not be added" ([docs, adding items automatically](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/adding-items-automatically)). New and reopened issues get Backlog unless another status is chosen ([docs, issue statuses](https://docs.github.com/en/issues/tracking-your-work-with-issues/learning-about-issues/about-issue-statuses)).


---

## 7. Issue creation

Unless marked otherwise, details are from [docs, creating issues](https://linear.app/docs/creating-issues).

- **Composer.** `C` opens it and `Alt C` opens it from a template. `Cmd/Ctrl Shift Enter` creates the issue and reopens the composer with the same assignee ([docs, preferences](https://linear.app/docs/account-preferences)). Users can turn on auto-assign to self when they create an issue or move it to Started.
- **Pre-filled URLs.** `linear.new` and `linear.app/team/<id>/new` take parameters for title, description, status, priority, assignee, estimate, cycle, labels, project, milestone, links and template.
- **Asks and email.** Linear Asks takes requests from Slack and email, both Business features, and web forms, an Enterprise feature ([docs, pricing](https://linear.app/pricing)). Senders who use the team email address get no confirmation.
- **Recurring issues** are created at 00:01 in the team's timezone on the day after the previous one's due date.
- **Drafts.** A local draft is lost on logout or restart. A saved draft syncs across clients and is deleted after 6 months.
- **Grace period.** Property changes in the first 3 minutes after creation are not logged as activity.
- **Agents as authors.** In March 2026 Linear's CEO wrote that agents "authored nearly 25% of new issues" ([eng, Saarinen, 24 Mar 2026](https://linear.app/next)).

**Asana** offers `Tab Q` quick add from anywhere and email forwarding into projects. One practitioner described routing "every actionable email" into project inboxes ([forum, 14 May 2026](https://forum.asana.com/t/1141082)). **GitHub** sets a status when an issue is created (preview) and, since 10 Dec 2026, can create an issue from a Slack thread with the thread attached as an "issue artifact" ([changelog, 10 Dec 2026](https://github.blog/changelog/2026-12-10-issue-artifacts-ga/)).

---

## 8. Views and display

Sources: [docs, custom views](https://linear.app/docs/custom-views); [display options](https://linear.app/docs/display-options); [board layout](https://linear.app/docs/board-layout); [timeline](https://linear.app/docs/timeline).

- **Filters and display options are separate controls.** Filters decide which items appear. Display options set layout, grouping, ordering and visible properties. Display changes are personal until someone presses "Set as default", which becomes the starting view for every member, who can still apply their own preferences on top.
- **Layouts.** Issues show as a list or board. Projects show as a list, board or timeline. "Individual issues cannot be viewed on the timeline", by design, "to keep project planning work cleanly separated from granular issue implementation."
- **Saved views.** A view can show issues, projects or initiatives. Saved initiative views require Enterprise. Sharing a view's link does not grant access. Users can subscribe to a view to be notified when issues enter it or are completed or canceled, in the Inbox or in Slack. Project views can be attached as tabs inside a project, and Linear gives a "standup" view filtered to In Progress as an example ([docs, projects](https://linear.app/docs/projects)).

**GitHub Projects** has table, board and roadmap layouts, up to 50 fields and 50,000 items. Dragging a card between groups writes that group's value to the item. Repository saved views gained a board layout on 23 Nov 2026 ([changelog, 23 Nov 2026](https://github.blog/changelog/2026-11-23-issue-statuses-and-repository-boards-are-in-public-preview/)), so an issue board no longer requires a Project.

**Asana** offers list, board and calendar on every plan, timeline and Gantt from Starter, and portfolios and tables from Advanced ([docs, pricing](https://asana.com/pricing)). Large projects slow down. A media team reported a board with "hundreds of tasks" and thumbnails "beginning to run slow", and staff suggested moving completed tasks into archive projects by rule ([forum, 16–20 Apr 2026](https://forum.asana.com/t/1136771)). A consultant reported that "Items load 50 at a time" and subtasks 25 at a time. That is an anecdote, not confirmed by staff in the thread ([forum, 6 Nov 2026](https://forum.asana.com/t/1160967)).

---

## 9. Projects: milestones, dependencies, graph and timeline

### 9.1 Project surface

From [docs, projects](https://linear.app/docs/projects):

- **Creation** needs only a name and a status. A project's start and target dates can be a year, half-year, quarter, month or exact day, to match how certain the plan is.
- **The overview** holds the summary, properties, resources (documents and links), a description and the list of milestones. `Cmd/Ctrl I` opens the details sidebar.
- **Deleted projects** stay in the team archive's "Recently deleted projects" for 30 days.
- **Ongoing work** is discouraged. The FAQ suggests time-boxed projects or a custom "Maintenance" status instead.

### 9.2 Milestones

From [docs, project milestones](https://linear.app/docs/project-milestones):

- `Shift M` sets an issue's milestone. When an issue is created in a project with milestones, Linear suggests one.
- **Progress** counts an issue once it moves to a started status and more when it is completed. The next unfinished milestone shows a yellow "focus" icon, which cannot be turned off even when teams run milestones in parallel.
- **Milestones cannot be shared** across projects and must be recreated in each. A milestone that grows can be converted into its own project.

### 9.3 Dependencies

From [docs, project dependencies](https://linear.app/docs/project-dependencies):

- Only end-to-start dependencies are supported. They are created from `Cmd/Ctrl K` → Dependencies, or by dragging from the end of one bar to another on the timeline.
- **Dragging a project** bumps any backlog or planned projects later in the dependency chain. Holding `Cmd/Ctrl` keeps the chain in place, and holding `Shift` moves the whole chain regardless of status.
- A red line marks a violated dependency. "Project has violated dependencies" is available as a filter.

### 9.4 Graph and prediction

From [docs, project graph](https://linear.app/docs/project-graph):

- The graph appears once a project is Started and enough data exists. It updates hourly and plots a point every 7 days.
- **Velocity** is completed points per week, with recent weeks weighted more. Remaining work counts in-progress issues at ¼. Optimistic and pessimistic dates add a buffer of about ±40%. At least one week of data is needed.
- **Progress can go down** when scope is cut, for example when issues are removed or canceled. If a team does not use estimates, each issue counts as 1 point.

### 9.5 Timeline

Timeline shows projects only. It zooms by day, week, month or quarter, can group by initiative, and can overlay a team's cycles ([docs, timeline](https://linear.app/docs/timeline)).

### 9.6 Documents

Linear Documents expanded on 3 Dec 2026 ([eng, Saarinen, 3 Dec 2026](https://linear.app/now/documents); [changelog](https://linear.app/changelog/2026-12-03-linear-documents)):

- **Where documents live.** A document can be a private draft, sit in a project, on a team home or on the workspace home.
- **Format and history.** Documents are built on Markdown, can be read and written through MCP, and keep a restorable version history.
- **Automation.** Automations can update documents on a schedule.
- **Vendor claims.** Saarinen wrote that documents "open in under a second" and that about 8,000 documents had moved from Google Docs and Notion into Linear "including our company handbook". Migration means connecting the old tool via MCP and asking Linear Agent.

### 9.7 Comparison

- **Asana** offers dependencies, portfolios and goals (portfolios and goals from Advanced) and Pages for planning (Q3 2026) ([forum, staff, 30 Sep 2026](https://forum.asana.com/t/1156808)). It has no Gantt across projects (§2.2).
- **GitHub Projects** has a roadmap layout with date or iteration fields, and status updates (§11). The pages read describe no dependency lines between projects and no completion prediction. Its "Relates to" relationship became generally available on 25 Sep 2026 (listed on [GitHub's changelog index](https://github.blog/changelog/2026-12-10-issue-artifacts-ga/)).

---

## 10. Cycles, iterations and sprints

### 10.1 Linear cycles

From [docs, cycles](https://linear.app/docs/use-cycles):

- **Schedule.** A cycle lasts 1–8 weeks on a repeating schedule and starts at 12:00 AM in the team's timezone. Up to 15 future cycles exist at once. An optional cooldown can follow each cycle, but "Issues cannot be assigned to a cooldown."
- **Editing dates.** Future cycles can be moved one at a time. Shortening one leaves a gap marked "Cycles paused", and extending one eats into the next. Past dates cannot be edited. "Start cycle today" completes the current cycle at once, moves its open issues forward, and "you cannot revert this change."
- **Rollover is automatic and cannot be turned off:** "There is no way to keep unfinished issues in a closed cycle." Issues moved to backlog, triage, canceled or completed during the cooldown do not roll over. Issues completed shortly after a cycle closes, before the next one starts, can still count toward it.
- **Historical record.** The completed cycle's graph and statistics "are preserved as historical snapshots". The issue list can later diverge from them as issues are reopened or moved.
- **Measurement.**
  - Capacity comes from the velocity of the previous three completed cycles.
  - Cycle success counts completed issues fully and started issues as 25%. The docs' example: 5 completed, 4 started and 1 untouched gives 60%.
  - The target line flattens over weekends.
  - Cycle descriptions are limited to about 255 characters.
- **Calendars.** A team's cycles can be subscribed to as a calendar in Google Calendar, by feed URL or as an `.ics` file.
- **Sub-teams** inherit their parent's cycle schedule.
- **2026 fixes.** Fixes on 5 Nov 2026 covered DST overlaps and next-cycle dates shifting by a week ([changelog index](https://linear.app/changelog)).

### 10.2 GitHub iterations

An iteration field can have any length and can include breaks. Creating one generates three iterations, and filters support `@current`, `@previous` and `@next`. **Rollover is manual**: group by iteration, then "Move items to…" ([docs, iteration fields](https://docs.github.com/en/issues/planning-and-tracking-with-projects/understanding-fields/about-iteration-fields)).

### 10.3 Asana

The pages read show no native cycle or sprint object in Asana's work-management core. Command by Asana describes tickets "planned into cycles" with predicted ship dates ([docs, Command](https://asana.com/product/command)). **Unknown:** how Command's cycles behave. It is sales-led and its help pages were not accessible.


---

## 11. Upward communication: status updates

### 11.1 Linear

From [docs, updates](https://linear.app/docs/initiative-and-project-updates) and [Pulse](https://linear.app/docs/pulse):

- **An update** is a health value (On track, At risk or Off track) plus rich text.
- **Reminders** go to the lead of an In Progress project on a cadence admins set, with follow-ups one and two working days later.
- **"Update Missing"** fires only when the last update was On Track and the project is one reminder cycle plus 3 days overdue.
- **Automatic progress overview.** When progress has moved by more than 2%, each update gets an automatic overview of progress since the last one, and on web and desktop it cannot be hidden.
- **"Write with Agent"** drafts an update from changes since the last one and from the linked Slack channel.
- **Pulse** is a feed of updates with a summary delivered to the Inbox around 06:00. It can be played as audio and is not available to guests.

### 11.2 GitHub

A status update has a status ("On track" or "At risk" are the examples given), start and target dates, and a Markdown message. Anyone with write access can post one. A new update defaults to the previous update's values ([docs, sharing project updates](https://docs.github.com/en/issues/planning-and-tracking-with-projects/learning-about-projects/sharing-project-updates)). The pages read describe no reminders or staleness flag.

### 11.3 Asana

Status updates are on every plan, including Personal. AI Teammates such as "Insights Analyst" are pitched at portfolio status reports ([docs, pricing](https://asana.com/pricing); [AI Teammates](https://asana.com/product/ai/ai-teammates)).

---

## 12. Agents and the issue

### 12.1 Linear's delegate model and protocol

- **Delegate, not assignee.** Assigning an issue to an agent app makes the app its `delegate`, while a human stays the assignee. Agents are not billable seats ([developer docs, agents](https://linear.app/developers/agents)).
- **Session protocol.**
  - Sessions have six states: `pending`, `active`, `awaitingInput`, `error`, `complete` and `stale`.
  - The webhook receiver must answer within 5 s, and the agent must send an activity or set an external URL within 10 s or the session is marked unresponsive.
  - Plans, a tech preview, must be replaced whole on every update ([developer docs, agent interaction](https://linear.app/developers/agent-interaction)).
- **Signals.** Users can send a **`stop` signal** to a third-party agent. The agent "must not perform any further actions" and should emit a final `response` or `error`. In Linear's menu the entry is "Send stop request". Agents can send `auth` to ask the user to link an account, and `select` to offer options, which users may ignore and answer in free text ([developer docs, signals](https://linear.app/developers/agent-signals)).

### 12.2 Linear's own agent

**2026 timeline:**

- **24 Mar:** Linear Agent public beta.
- **28 May:** Diffs, code review inside Linear, available on every plan ([eng, Artman, 28 May 2026](https://linear.app/now/code-review-should-be-fast)).
- **11 Jun:** cloud coding sessions.
- **20 Jul:** Loops, later renamed **Automations** ([docs, AI credits](https://linear.app/docs/ai-credits)).
- **20 Aug:** configurable environments.
- **24 Sep:** adaptive model routing, environment secrets and open-weight models.
- **8 Oct:** stacked pull requests and a credit usage explorer.
- **5 Nov:** Diffs on mobile.
- **12 Nov:** BYOK (bring your own key), which needs an API key, "not a ChatGPT or Claude subscription". Users can also now stop Linear Agent in a comment thread, and a coding session whose sandbox fails to start shows an error instead of "looking busy".
- **3 Dec:** Automation dry runs, run history summaries, webhook triggers and team-scoped MCP access.

Sources: [changelog index](https://linear.app/changelog) and linked entries.

**Workbench** is an opt-in beta ([docs, Workbench](https://linear.app/docs/workbench)):

- It is a chat-and-code home that can be set as the default Home. Each chat is either **Chat** or **Code**.
- Chats can be pinned, snoozed "until attention is needed", woken, marked done or marked unread. That gives agent conversations their own inbox-like state.
- **Local coding agents.** A user can connect a computer through the desktop app to run Codex or Claude Code "with your existing subscription".

**Inference:** Linear has two separate billing routes. The cloud coding agent requires AI credits plus either Linear-billed tokens or an API key. A local agent runs on the user's own machine under their own subscription.

### 12.3 Asana and GitHub

- **Asana's AI Teammates** are assigned "the same way you assign people", and "each has an identity, permissions, spend controls, and an audit trail" ([docs, AI Teammates](https://asana.com/product/ai/ai-teammates)). Asana separates AI Teammates, which have their own membership and permissions, from features that act as the user ([eng, Asana security](https://asana.com/inside-asana/how-asana-thinks-about-agentic-ai-security)). Practitioner friction in Oct 2026: a user could not stop a custom Teammate from "answering every comment" ([forum, 19 Oct 2026](https://forum.asana.com/t/1158978)), and another found it hard to set up a daily summary through Dash ([forum, 15 Oct 2026](https://forum.asana.com/t/1158693)).
- **GitHub:** with issue statuses, "Assigning an agent to an issue moves it to In progress" ([changelog, 23 Nov 2026](https://github.blog/changelog/2026-11-23-issue-statuses-and-repository-boards-are-in-public-preview/)). Issue artifacts, generally available since 10 Dec 2026, attach plans, research and HTML mockups produced by agents to the issue, and `gh issue artifact` manages them from the command line ([changelog](https://github.blog/changelog/2026-12-10-issue-artifacts-ga/)).

**Contrast.** Linear keeps the human as assignee and the agent as delegate. GitHub moves the issue's status when an agent is assigned. Asana gives each agent a workspace identity.

### 12.4 Review as the safeguard (vendor data)

Linear's own data, with no statistical method stated ([eng/data, "Code review at Linear", Tim Qi, 16 Nov 2026](https://linear.app/data/code-review)):

- Merged pull requests rose 153%, from 2,111 in January to 5,341 in October 2026, while the number of human authors went from 58 to 71.
- The share merged with no second human reviewer was about 1–4% through June, then rose month by month to 53% in October. Auth, infrastructure and deploy configuration still require a human reviewer.

---

## 13. Journeys, step by step

### J1. A customer bug arrives in Slack and ships as a fix

**Linear** (Business plan):

1. Someone mentions `@Linear` on a Slack thread, or the thread is captured by Asks. The issue lands in the owning team's **Triage**, because integration-created issues always do.
2. A triage rule sets the label and routes it to the Mobile sub-team. That team's rules then run too. Triage responsibility assigns the next person on the rota.
3. The triager presses `3` to merge it into an existing bug. The customer request moves with it, and the duplicate is canceled. If the bug is new, the triager presses `1`, then sets the cycle with `Shift C` (community-documented key) or leaves it in the backlog.
4. An engineer delegates the issue to Linear Agent or a third-party agent. The agent appears as `delegate`, and its activity stream shows on the issue. If the agent stalls, the user sends a stop request.
5. The pull request links through the GitHub integration, and the review happens in Diffs or on GitHub. Merging closes the issue. If the cycle ends first, the open issue rolls into the next cycle automatically.

**Where it can fail:**

- People who file by email get no confirmation.
- Agent spend comes out of a shared balance that admins cannot ration per person (§1.1).
- A 12 Nov 2026 changelog fix shows that pull request branches named like `amy_ENG-123_fix` had stopped linking to issues ([changelog index](https://linear.app/changelog)).

**GitHub Projects:**

1. Since 10 Dec 2026, the Slack thread becomes an issue with the thread attached as an artifact.
2. The issue starts as **Backlog**.
3. If the project has an auto-add workflow (one per project on Free), it appears in the project.
4. Assigning Copilot moves the issue to In progress. Linking a pull request that is ready for review moves it to In review.
5. Closing as completed sets Done.
6. Iteration rollover is a manual "Move items to…".

Project status sync is opt-in and off by default since 10 Dec 2026, so a project's Status column and the issue status can drift unless someone turns sync on ([changelog, 10 Dec 2026](https://github.blog/changelog/2026-12-10-issue-statuses-and-repository-boards-public-preview-improvements-public-preview/)).

**Asana:**

1. A form or rule creates a task in an intake project. Round robin assigns it.
2. The task can be multi-homed into a sprint project and a team project.
3. With Command, a coding agent such as Cursor or Copilot can be assigned the ticket. Asana says the agent "asks when stuck, opens a PR, and updates as code ships" ([docs, Command](https://asana.com/product/command)).

If the request came through the Client Management portal, it lands outside any project, so rules cannot catch it (§6.2).

### J2. Friday status update

**Linear:**

1. The project lead receives a reminder in the Inbox.
2. The lead opens the project, chooses **Write with Agent**, edits the draft, sets the health and posts.
3. The update goes to the Inbox, Pulse and the project's Slack channel. Edits sync to Slack, and Slack comments sync back.

If the lead skips it and the last update was On Track, the project shows **Update Missing** three days after the reminder cycle.

**GitHub:**

1. Open the project's side panel → **Add update**.
2. The form opens with last week's status and dates already filled in.
3. Write the Markdown and save.

There is no reminder.

**Asana:** a status update or an AI Teammate-generated report. Each Teammate request consumes AI requests from the account's pool.

### J3. Connection drops mid-edit

**Linear** ([docs, get the app](https://linear.app/docs/get-the-app)):

1. Edits keep applying locally.
2. If the backend cannot be reached, or many changes are waiting, "Syncing" plus a count of pending changes appears next to the workspace name.
3. Pending changes "will be reloaded and retried even if you restart the application".
4. The docs warn that offline mode "is designed as a failsafe and not a full-fledged feature… We do not check the creation date of each change before updating data", so long offline sessions can overwrite teammates' work.
5. "My app is stuck in offline mode" is attributed to "a known Chromium bug". The fix is to toggle Wi-Fi.

Linear co-founder Tuomas Artman added detail in a June 2026 HN thread. His account's About text is stale, but it names Groupon, where Artman previously worked, so the identification is an **inference**. He wrote that operations apply "within a few hundred milliseconds", that the client shows the syncing badge "within 4 seconds" when it cannot reach the servers, and that a change rejected by the server "is rolled back on your client" ([HN, 7 Jun 2026](https://news.ycombinator.com/item?id=48437609)).

**Asana and GitHub:** no offline-editing documentation was found for either. **Unknown.**

### J4. Leaving the tool

- **Linear** ([docs, exporting data](https://linear.app/docs/exporting-data)):
  - A workspace CSV export goes to admins, or owners only on Enterprise. The link expires after 12 hours, and the export is recorded in the audit log.
  - A view export is capped at 250 issues for members and 2,000 for admins. Guests cannot export.
  - CSV exports leave out attachment files.
  - Other routes are Markdown copy for LLMs, PDF print with absolute timestamps, Airbyte, Google Sheets (public teams only) and the API.
  - The open-source SDK and import tooling are MIT-licensed and active ([GitHub, linear/linear](https://github.com/linear/linear)). Linear ships importers from Asana, GitHub, Jira and Shortcut ([docs index](https://linear.app/llms.txt)).
- **GitHub:** issues and Projects remain reachable through the GraphQL and REST APIs.
- **Asana:** export routes were not examined in this pass. **Unknown.**

---

## 14. Recovery and failure

### 14.1 Linear

- **Undo and trash.** `Cmd/Ctrl Z` is the first way back from a deletion. After that, deleted issues, projects, initiatives and documents stay in "Recently deleted" for 30 days and are restored with `#`. After 30 days, "It is not possible to restore deleted issues." The docs read do not say who may restore ([docs, delete/archive](https://linear.app/docs/delete-archive-issues)).
- **Archive is automatic only.** Closed issues archive after a period set per team, usually on the next run within 24 hours. Open parents or children, or recent activity, block archiving. Issues in a cycle wait until the cycle has been closed for the full period. Archived issues "are loaded on demand rather than stored in the client, so… load a little slower". That is the one place the docs admit the local-first design trades speed for size.
- **Text history.** Issue descriptions have a history, reached through `Cmd K`. Documents keep a version history with restore.
- **Incident of 24 March 2026** ([eng, post-mortem, 6 Apr 2026](https://linear.app/now/linear-incident-on-mar-24th-2026)):
  - **Cause.** A "performance optimization" meant to skip some **sync group** resolvers contained a variable-shadowing bug. It dropped user-specific permission filters for about an hour (00:07–01:10 UTC). Members of the same workspace, guests included, could receive data from private teams.
  - **Exposure.** Private data reached people through digest emails, in which one member received the entire workspace. It also reached local client databases during "approximately 7,000 full client bootstraps", although it was not shown in the UI, and mobile sessions and API responses.
  - **Recovery.** Linear reverted the change, reset the server cache, and incremented the database version "forcing client cache reset". It then force-reloaded web and desktop clients, logged out mobile sessions, deleted Pulse posts and restored notifications archived by mistake. Affected admins were notified two days later.
  - **Process.** The change "was written and reviewed by engineers without AI assistance". The gap was untested code for the path where the optimisation was disabled.
  - **Inference:** a local-first client makes a permission bug also a cache-purge problem. Recovery needed a way to invalidate every client's local database remotely, and Linear's schema-version bump provided one.

### 14.2 GitHub and Asana

- **GitHub** caps stored edit history at 100 entries per issue, comment or pull request. The original and the latest 99 edits are kept, and older intermediate edits are deleted ([changelog, 2 Jul 2026](https://github.blog/changelog/2026-07-02-issue-fields-are-now-generally-available)). Projects has manual Archive and Restore.
- **GitHub reliability** was a live complaint in December 2026. In a 10 Dec thread, users reported 500 errors on pull requests and failed merges. One commenter counted "71 so far this year" from the status page, against "20-30 bad incidents a year" before. Another said a roughly 6-hour merge failure on 16 Nov showed as "No downtime" ([HN, 10 Dec 2026](https://news.ycombinator.com/item?id=50840975)). These are anecdotes and the counts were not checked.
- **Asana** shows an Undo toast after completing or deleting a task ([forum reply, 8 Nov 2026](https://forum.asana.com/t/1161029)).

---

## 15. Engineering: sync, storage, rendering, performance

### 15.1 Timeline of claims

| Date | Source | Claim | Status |
|---|---|---|---|
| 31 Mar 2021 | [changelog](https://linear.app/changelog/2021-03-31-startup-performance-improvements) | Move from Parcel to Rollup, modern-browser-only bundles and code splitting. Up to 82% faster on a huge backlog, 70–80% less memory | Historical. Measured on pre-warmed clients |
| 20 May 2021 | [changelog](https://linear.app/changelog/2021-05-20-improving-performance-for-large-workspaces) | "what makes Linear extremely fast for most users can also make it slow for others" | Historical admission |
| 17 Jan 2024 | [eng, Google Cloud blog](https://cloud.google.com/blog/products/databases/product-workflow-tool-linear-uses-google-cloud-databases) | Node and TypeScript. Cloud SQL Postgres at "tens of terabytes". Issues table in 300 partitions. Redis as event bus | Historical stack snapshot |
| 23 May 2024 | [eng](https://linear.app/now/how-we-built-multi-region-support-for-linear) | Multi-region by replicating the whole deployment, routed by a Cloudflare Worker | Probably current. Not reconfirmed |
| 2024 code | [RE, wzhudev](https://github.com/wzhudev/reverse-linear-sync-engine) | IndexedDB per workspace, MobX models, transaction queue, last-writer-wins (§15.2) | Reverse-engineered from 2024 code |
| 5 Mar 2026 | [eng, Asana](https://asana.com/resources/scaling-lunadb) | Asana's server-side reactive data loading (§15.5) | Current, comparison |
| 24 Mar 2026 | [eng, post-mortem](https://linear.app/now/linear-incident-on-mar-24th-2026) | "Sync group" resolvers enforce permissions for web, mobile and API. About 7,000 full bootstraps in one hour | **Current** |
| 3 May 2026 | [RE, performance.dev](https://performance.dev/how-is-linear-so-fast-a-technical-breakdown) | Client stack and boot sequence (§15.3) | Third party. The author says he has "never worked at Linear" |
| 7 Jun 2026 | [HN](https://news.ycombinator.com/item?id=48437609) | Artman: operations apply in a few hundred ms, with a sync badge after 4 s | Firsthand, informal |
| 2026 | [Vite 8 announcement](https://vite.dev/blog/announcing-vite8) | Linear's production build fell from 46 s to 6 s | Build time, not runtime |
| 18 Aug 2026 | [eng, Travers](https://linear.app/now/rebuilding-delta-sync-read-path) | Delta-sync reads rebuilt on turbopuffer (§15.4) | **Current** |
| 3 Dec 2026 | [eng](https://linear.app/now/documents) | Documents open "in under a second" | Vendor claim |

### 15.2 Client model (reverse-engineered from 2024 code)

All of this comes from [wzhudev/reverse-linear-sync-engine](https://github.com/wzhudev/reverse-linear-sync-engine), which is CC BY 4.0 prose, unaffiliated with Linear, and was last pushed in June 2025. Artman called it "probably the best documentation that exists".

- **Models.** Decorators register about 76–80 model types, and their properties are MobX-observable.
- **Load strategies.** Models load as `instant` at bootstrap, `lazy`, `partial`, or `explicitlyRequested`.
- **Storage.** There is one IndexedDB database per user and workspace. A `_meta` store holds `lastSyncId` and the sync groups. A `__transactions` store holds unsent writes, which is why queued changes survive a restart. Linear's docs confirm that behaviour (§13, J3).
- **Writes** apply to memory at once and are batched per event-loop tick. The local database is updated after the server confirms. Conflicting updates resolve as last-writer-wins, and the server puts all changes in one total order.

### 15.3 Boot and rendering (third-party, May 2026)

[performance.dev](https://performance.dev/how-is-linear-so-fast-a-technical-breakdown) is by Dennis Brotzky, who has no Linear affiliation and worked from observing the shipped app. It reports:

- **Stack.** React, MobX, TypeScript and Rolldown-Vite. ProseMirror with y-prosemirror, meaning a Yjs CRDT, for collaborative rich text. `idb` as the IndexedDB wrapper. Electron on desktop. Separate native apps in Swift and Kotlin. **Inference:** if accurate, Linear uses a CRDT only for document text, and records sync last-writer-wins through the server.
- **Bundle.** About 21 MB of minified JavaScript, split into hundreds of route chunks, with one vendor chunk per npm package. `modulepreload` fetches the critical path in parallel, and a service worker precaches about 1,200 assets after first load.
- **Boot.** An inline script reads `localStorage` (`ApplicationStore`, `splashScreenConfig`) to theme and size the shell before any bundle runs. If local data exists, the app renders and lets the next network call fail with a 401 if the session has expired: "render first, authenticate second".
- **Data hydration.** Issue and Comment, the two heaviest tables, "lazy-hydrate on demand". The author's claim that a 10,000-issue workspace boots about as fast as a 100-issue one is untested here.
- **Corroboration.** Linear's docs separately confirm that the desktop app probes localhost ports `44450`, `18450` and `33234` to detect itself, and that there is no Linux desktop app ([docs, get the app](https://linear.app/docs/get-the-app)).

### 15.4 Server read path (August 2026)

From [Peter Travers, 18 Aug 2026](https://linear.app/now/rebuilding-delta-sync-read-path):

- **Catch-up.** On reconnect, a client sends its last applied sync action and receives the delta.
- **Change log.** Sync actions form an append-only log per workspace, separate from the Postgres WAL. The largest workspaces produce about a million a day, and the total exceeds 20 TB.
- **The read.** Each catch-up is "a large, permission-aware set intersection".
- **New design.** There is one turbopuffer namespace per workspace, with posting lists per sync group. Reads run in two stages, a filtered ID scan and then "late enrichment" from Postgres. A change-data-capture feed keeps the index about 1 s behind at p50. If turbopuffer cannot serve a read, it falls back to Postgres. The new path ran in shadow mode first.
- **Results.** Tail latency stays "largely flat". No absolute numbers are given.

### 15.5 Asana for contrast: LunaDb

Asana's March 2026 post describes a different design ([eng, Asana, 5 Mar 2026](https://asana.com/resources/scaling-lunadb)):

- **What it is.** LunaDb is "a GraphQL-like system for declaratively fetching data… the latest version of data and all future updates". It is not a client database.
- **The old sync server** was a Scala monolith that held a stateful session per websocket. When a connection dropped, the client re-subscribed to everything, so deploys caused reconnect storms, and servers needed "a non-trivial amount of process warming".
- **The redesign** split it into a *session broker*, which manages connections, and a stateless *syncable loader*, which loads data. Invalidations are ordered by progress in the invalidation stream, used as a global version. Deltas are computed by sending 128-bit murmur-hash fingerprints of what the client already holds.
- **Large responses.** The team found "thousands of loads per day regularly exceeding 100MiBs". The worst cause was base64 thumbnail blobs in grid views.

**Inference:** Asana keeps the authoritative query results on the server and pushes invalidations to clients. Linear keeps a copy of the workspace in the browser and replays a log of changes. The April 2026 forum report of slow image-heavy boards (§8) fits the thumbnail cost Asana describes, but this is not confirmed.

### 15.6 GitHub

No 2026 GitHub source describes the client or sync design of Projects. **Unknown.**

---

## 16. Mechanics compared

| Mechanic | Linear | Asana | GitHub Projects |
|---|---|---|---|
| Ownership | Issue belongs to one team and at most one project | Task can be multi-homed in many projects | Issue belongs to one repository and can sit in many projects |
| Workflow states | Per team, with categories | Sections or custom fields. No team workflow found | Issue statuses in preview since 23 Nov 2026, with automatic transitions. Project Status sync is opt-in |
| Intake | Triage queue with `1`/`2`/`3`/`H`. Rules, rotation and AI on Business | Forms, rules and round robin. Portal tasks land outside projects | Backlog status and auto-add workflows (1 to 20 per project by plan) |
| Iterations | Cycles roll over automatically and cannot be stopped. Snapshot graph | No native object found. Command mentions cycles | Iteration field. Manual move |
| Keyboard | Single keys, `G`/`O` sequences, `Cmd K` everywhere | `Tab` chords, `Cmd /` list, no off switch | Cell-grid keys in projects. Palette in preview, off by default |
| Inbox | Priority tab. No archive. 2,000-item cap. No browser push | Activity, Bookmarks and Archive. Follow-up tasks | Done, Save, 15 custom filters |
| Status reporting | Health, reminders, Update Missing, agent drafts, Pulse | Status updates and AI Teammate reports | Status, dates and Markdown. No reminders |
| Agents | `delegate` field, typed sessions, `stop` signal, AI credits | AI Teammates with identity and per-request billing | Assigning an agent sets In progress. Issue artifacts |
| Offline | Documented failsafe, no conflict check | Not documented | Not documented |
| Seat billing | Per unsuspended user, any role | Seat blocks of 1, 5, 10, 25 or 50 | Per user |

---

## 17. Reception, March to December 2026

### Linear

**Dissent:**

- **"Issue tracking is dead"** (24 Mar). The HN thread had 45 points and 24 comments. It called the move "awkwardly premature", said "you will enshittify your product", and said the price "does not match their output" ([HN](https://news.ycombinator.com/item?id=47507253)). Trade press called the move "sideways" and raised prompt-injection exposure. Those pages refused automated fetches, so this rests on search snippets ([DevClass, 27 Mar 2026](https://www.devclass.com/development/2026/03/27/linear-moves-sideways-to-agentic-ai-as-ceo-declares-issue-tracking-dead/5211661)).
- **"How's Linear so fast?"** (7 Jun). The HN thread had 497 points and 236 comments. Comments included:
  - "spin at 100% CPU if I left a tab with it open" and "I can't have more than a few Linear tabs open" in Firefox.
  - "repeated writes sometimes overwrite themselves… Linear reverts data", from a user who now writes only a single sentence in Linear and adds details in GitHub.
  - "The app is fast because it is not correct… silent data loss".
  - "I really struggle with the UX… numbers updating on the page with no visual indicator", and "I had to get a colleague to show me how to add a due date".

  Jira users in the thread defended Jira's flexibility for non-engineering teams ([HN](https://news.ycombinator.com/item?id=48437609)).
- **"Bloat".** On X in December 2026, long-time users said added features had made the product "a bloated mess" (anecdote, [X, 12 Dec 2026](https://x.com/pushonfridays/status/2131721997470093569)). Linear's own March refresh post frames the risk the same way: software "contorts out of shape one useful feature at a time" ([eng, Aufmann & Heckel, 12 Mar 2026](https://linear.app/now/behind-the-latest-design-refresh)).
- **Small teams.** A review written from documentation argues that triage and cycles add overhead for teams handling under 20 issues a month ([3p, Karkoh](https://www.faisalkarkoh.com/blog/linear-review-2026-small-product-teams)).

**Praise:**

- In the same June thread, users said Linear was "way more performant than Jira + Microsoft Planner" and a "real refreshment after JIRA torture", and noted that "the benchmark is similar software like JIRA". One developer rebuilt the sync-engine pattern in Vue and said every new model was now "straightforward" ([HN](https://news.ycombinator.com/item?id=48437609)).
- On X, a multi-year user praised filters that "feel like SQL selects" and asked the founders to leave the core alone (anecdote, [X, 11 Dec 2026](https://x.com/alex_n_kahn/status/2131493365208514978)). A Linear engineer claimed in-app navigation became up to about 30% faster after a styling change (vendor staff, [X, 11 Aug 2026](https://x.com/kenneth_skovhus/status/2087197868335489270)). That figure was not verified.
- **Vendor figures:** coding agents installed in more than 75% of enterprise workspaces, and agent-completed work up 5× in three months ([Saarinen, 24 Mar](https://linear.app/next)). About 700 agent pull requests merged in a month ([11 Jun](https://linear.app/now/coding-sessions-for-linear-agent)).

### Asana

- **Navigation redesign.** The beta thread has 159 posts and 604 likes, with mixed views. One beta user wrote "never had a single person come to me confused". Another objected: "STOP ROLLING OUT CRITICAL CHANGES" ([forum, from 27 Oct 2025](https://forum.asana.com/t/1104749)). After the 2026 rollout:
  - "The new navigation, slows me down" — templates now sit under "Agents" and the Edit button has become "Smart Setup" ([forum, 24 Aug 2026](https://forum.asana.com/t/1153154)).
  - An agency managing "100+ client projects" asked for the Team hierarchy back in the sidebar ([forum, 30 Jul 2026](https://forum.asana.com/t/1150353)).
  - Users asked for a Starred mode ([forum, 23 Jul 2026](https://forum.asana.com/t/1107817)).
- **AI Teammates in daily use.** One forum author has written a series on a year of daily use. Another said their team was "hooked" after losing access for a few days ([forum, 21 Sep 2026](https://forum.asana.com/t/1156114); [forum, 25 Nov 2026](https://forum.asana.com/t/1162592)).

### GitHub Projects and Issues

- The 2026 changes (issue fields, statuses, repository boards, artifacts) came with high adoption numbers from GitHub (40,000 organisations for issue fields). Comments in the December thread focused on platform reliability, not on planning features ([HN, 10 Dec 2026](https://news.ycombinator.com/item?id=50840975)). No dated practitioner thread about issue statuses was found. The feature is three weeks old.

---

## 18. Evidence gaps and confidence

### Confidence

- **High:** plan tables, inbox, triage, cycles, projects, export and the offline mechanics for Linear (current docs). GitHub statuses, fields and artifacts (dated changelog). Asana pricing and Command's status.
- **Medium:** Linear's client internals. They come from 2024 reverse engineering and a May 2026 third-party teardown, partly confirmed by Linear's docs and post-mortem. Asana shortcuts, which come from forum posts because the help centre could not be fetched.
- **Low or anecdotal:** individual HN, X and forum comments. Vendor productivity figures, which state no method.

### Unknowns

- What Triage Intelligence currently runs on.
- How Command by Asana handles cycles, and what it costs.
- Offline behaviour in Asana and GitHub.
- How GitHub Projects' client works.
- Linear's monthly list prices.
- Who may restore deleted items in Linear.
