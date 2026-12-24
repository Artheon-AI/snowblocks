# Attention across Linear, Slack and Discord

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter follows one person through four interrupted moments in Linear, Slack and Discord. They switch between a home team and a client and open a link from the other side. They leave recurring work on a laptop and pick it up on a phone. They try to decide what needs them now. Then they search for something half-remembered and resume.

Linear earns its place as the work tracker with the most deliberate inbox model and a September 2026 change to it. Slack is the default team and client chat for many companies, and it spent 2026 rebuilding Activity, Later and its AI layer around attention. Discord is where many developer and creator communities run day to day, and it reworked mobile navigation in 2026 while starting a client rewrite.

All evidence here is public. No product was used logged in, so nothing below is observed first-hand. Posts on X are covered in a separate chapter and excluded here. Each claim carries one of these labels where it matters:

- **Documented**: stated in the vendor's current help, changelog or blog.
- **Demonstrated**: shown in a public test, video or reproducible probe by someone outside the vendor.
- **Operator-reported**: a named practitioner's account of their own use.
- **Inference**: this chapter's own reading of the evidence.
- **Unknown**: no public source settled it.
- **Plan-specific**: depends on a paid tier or experiment.

Help-center pages from all three vendors show refresh dates in December 2026 even when the text is older. Where an edit date was available, it is given. Slack blog posts carry no visible dates, so their timing comes from the text itself.

## What changed between June and December 2026

| Date | Product | Change relevant to attention |
| --- | --- | --- |
| 25 Jun | Discord | "You Bar" replaces the mobile bottom navigation, with a dedicated Notifications bell ([changelog](https://discord.com/blog/discord-update-june-25-2026-changelog), [design post](https://discord.com/blog/you-bar)) |
| June | Slack | Type-to-filter sidebar with handoff to Search, named group DMs, Slackbot MCP client and partner MCP apps including Linear ([feature drop](https://slack.com/blog/news/slack-feature-drop-june2026)) |
| 7 Jul | Discord | Personal channel pinning extended from Community servers to all servers ([patch notes](https://discord.com/blog/discord-patch-notes-july-7-2026)) |
| 3 Sep | Linear | Priority tab in Inbox, plus document editing on iOS and Android ([changelog](https://linear.app/changelog/2026-09-03-priority-inbox)) |
| 25 Sep | Discord | Mobile visual refresh to match desktop ([update](https://discord.com/blog/discord-update-september-25-2026), [post](https://discord.com/blog/improving-mobile-with-squircles-styles-and-spacing)) |
| October | Slack | Later replaced by To-dos and Saved ([help](https://slack.com/help/articles/55757634348435-Later-is-now-To-dos)). Event-triggered Slackbot tasks. Slackbot replies now mark threads unread and appear in Activity ([post](https://slack.com/blog/news/slackbot-proactive-ai-updates)) |
| 5 Nov | Linear | Code review on mobile, starting from the inbox ([changelog](https://linear.app/changelog.md)) |
| Late 2026 | Slack | Automatic sorting of channels into new sidebar sections, on by default ([U-M IT](https://teamdynamix.umich.edu/TDClient/30/Portal/KB/Article/16001/Slack-Sort-Channels-Into-Sidebar-Sections-Automatically)) |
| 3 Dec | Linear | Linear Documents, Automations (renamed from Loops) with dry runs, and team-scoped MCP access ([changelog](https://linear.app/changelog/2026-12-03-linear-documents)) |
| December | Slack | Slackbot passes 2 million monthly active users, according to Slack ([post](https://slack.com/blog/news/slackbot-ai-for-every-employee)) |
| 10 Dec | Discord | "Phoenix" Rust client in Nitro early access, with account switching on desktop and mobile ([patch notes](https://discord.com/blog/discord-patch-notes-december-14-2026), [help](https://support.discord.com/hc/en-us/articles/45653406599575-How-to-Try-Discord-Phoenix-with-Nitro-Early-Access)) |

Slack's rebuilt Activity view started rolling out in January 2026 and was still described as gradual in December ([help](https://slack.com/help/articles/46751260742035)). It is the largest attention change of the year across the three products, even though it falls just outside the June window.

## Switching between a team and a client, then opening a link

### Linear treats each workspace as a separate login

**Documented.** A Linear workspace "is the container for all issues, teams and other concepts relating to an individual company". People switch between workspace accounts from the dropdown in the top-left corner ([conceptual model](https://linear.app/docs/conceptual-model)). On mobile, workspace switching sits in the Settings tab ([apps](https://linear.app/docs/get-the-app)). Each workspace has its own member list and billing plan, even under one email ([workspaces](https://linear.app/docs/workspaces)). No public doc lists a keyboard shortcut for switching workspaces.

Linear's advice has shifted. The June 2020 release of multiple workspaces said "teams that work with multiple clients can now create separate workspaces for each client" ([changelog](https://linear.app/changelog/2020-06-09)). Current docs say "we recommend organizations stay within a single workspace as this is the conceptual model we use when designing the product" ([workspaces](https://linear.app/docs/workspaces)). The single-workspace alternative for clients is a guest seat. **Plan-specific:** guests need Business or Enterprise, are billed as regular members, and see only the teams they join. Linear warns that workspace integrations can expose data outside those teams ([members and roles](https://linear.app/docs/members-roles)).

**Operator-reported.** The cost of separate workspaces shows up downstream. On Cursor's forum, users report that the native Linear integration connects one workspace at a time and that linking a second disconnects the first. A freelancer called the reconnecting annoying ([Cursor forum](https://forum.cursor.com/t/linear-and-two-workspaces/159986), [request thread](https://forum.cursor.com/t/allow-connecting-multiple-linear-workspaces/150483)). Linear's own MCP gained team scoping on 3 December, which limits an AI tool to chosen teams inside one workspace ([changelog](https://linear.app/changelog/2026-12-03-linear-documents)).

**Links.** **Documented.** Browser Linear can hand links to the desktop app. It detects the app by "sending network requests to your localhost … on different ports", and a `linear://` prefix opens any URL in the app ([apps](https://linear.app/docs/get-the-app)). The handoff can fail when a browser blocks local network access, and Linear's fix is to toggle the preference and allow local network access for linear.app ([preferences](https://linear.app/docs/account-preferences)). In the desktop app, Cmd or Ctrl-click on a page already open in a tab now switches to that tab, and Shift-click opens a new one ([changelog](https://linear.app/changelog.md)). A November fix made document notification links opened from outside the app land on the document instead of its parent. **Unknown:** what happens when a link points at a workspace other than the one currently open. URLs carry the workspace slug, so a switch is likely (**inference**), but no doc describes it.

### Slack offers a switcher, a merged sidebar and shared channels

**Documented.** Each Slack workspace is a separate account behind one app. The switcher sits under the workspace icon, and ⌘ Shift S or Ctrl Shift S pins workspace icons to the sidebar for drag-reordering ([switch workspaces](https://slack.com/help/articles/1500002200741)). Enterprise customers can filter one sidebar by workspace. Keyboard shortcuts cover switching workspaces and moving back and forward in history ([shortcuts](https://slack.com/help/articles/201374536-Slack-keyboard-shortcuts)).

The alternative to switching is Slack Connect. A shared channel can host up to 250 organizations. Each side keeps the channel in its own sidebar, grouped by default under External Connections, with the other company's icon on external avatars. **Plan-specific:** channels need every organization on a paid plan. DMs work on any plan. The owning organization keeps the channel if others leave ([Slack Connect](https://slack.com/help/articles/115004151203-Slack-Connect-guide--work-with-external-organizations)).

**Operator-reported, vendor source.** Spacedeck's October 2026 guide lays out what stays per workspace. Do Not Disturb in one workspace "leaves the others ringing". The shared Dock badge cannot say which workspace it counts. Search "runs inside the workspace that is open", so a remembered message often looks lost until the person recalls who sent it and opens that workspace. A client on the free plan shows only 90 days of history ([Spacedeck](https://spacedeck.app/learn/can-you-have-multiple-slack-workspaces/)). Slack's own docs confirm the per-workspace badge choice ([notifications](https://slack.com/help/articles/201355156-Configure-your-Slack-notifications)) and that a personal notification schedule overrides a workspace default ([Do Not Disturb](https://slack.com/help/articles/214908388-Pause-notifications-with-Do-Not-Disturb)). Spacedeck sells a related product, so its framing deserves caution.

### Discord keeps one identity across servers

**Documented.** A Discord user is one account across every server. Nitro buyers can set a different avatar and profile per server ([per-server profiles](https://support.discord.com/hc/en-us/articles/4409388345495-Per-Server-Profiles)). People with separate accounts use the Account Switcher, capped at five accounts. Some preferences reset on a switch, and "drafted messages will also not be stored when you switch between accounts" ([switcher FAQ](https://support.discord.com/hc/en-us/articles/4412732047127-Discord-Account-Switcher-FAQ), last edited June 2024). That FAQ describes desktop only. The Phoenix early-access page lists "account switching support on both desktop and mobile" as a parity gain, which suggests at least one current client lacks it (**inference**).

The You Bar puts the person's own avatar, name and status at the bottom of the phone screen. Discord's designer says research showed "the vast majority of that time was spent navigating servers and channels", and that the bar will later change to match a per-server profile ([design post](https://discord.com/blog/you-bar)). Swiping across the bar flips between DMs and the current server. The bar cannot be turned off ([You Bar FAQ](https://support.discord.com/hc/en-us/articles/40953848660759-You-Bar-FAQ)). A December fix made that swipe register anywhere along the bar on Android ([patch notes](https://discord.com/blog/discord-patch-notes-december-14-2026)).

**Documented.** Message links have been a steady source of fixes. December's notes fix a blank iOS screen after opening several message links and backing out, plus a gap after returning from a forwarded message's source ([patch notes](https://discord.com/blog/discord-patch-notes-december-14-2026)). August's notes fix iOS opening Discord at the last screen instead of the message when a notification was tapped after a cold start ([patch notes](https://discord.com/blog/discord-patch-notes-august-4-2026)).

### At the moment of switching

| Question at the switch | Linear | Slack | Discord |
| --- | --- | --- | --- |
| Who am I here? | A separate account per workspace, or a paid guest seat | A separate account per workspace, or my own account in a shared channel | One account everywhere, optional per-server profile on Nitro |
| What follows me across? | Nothing documented. Inbox, search and settings are per workspace (**inference** from the data model) | OS-level mute and the app badge. DND, keywords and search stay per workspace | Inbox and notifications span all servers. Drafts do not survive an account switch |
| Does a link reopen the right place? | Desktop handoff documented, cross-workspace behavior unknown | Unknown in current docs | Usually, with recurring mobile fixes |

## Leaving recurring work on a laptop and picking it up on a phone

### Linear turns recurrence into issues and keeps reminders in the inbox

**Documented.** A recurring issue is set from the composer or by converting an existing issue. The next one appears after the due date passes, at 00:01 the following day in the team's timezone. Template edits do not flow into recurring issues already created from them ([creating issues](https://linear.app/docs/creating-issues)). Reminders work on issues, documents, projects and initiatives and arrive in the inbox at the chosen time. Snoozing (H) hides a notification until a set time, then it returns ([inbox](https://linear.app/docs/inbox)). In Triage, a snoozed issue returns at the chosen time or on new activity, whichever comes first, and is hidden from other team members by default ([triage](https://linear.app/docs/triage)).

Pulse delivers daily or weekly summaries of project and initiative updates to the inbox around 6:00 local time, with audio playback in the inbox ([Pulse](https://linear.app/docs/pulse)). My Issues orders assigned work by focus: urgent, SLA-bound, blockers, cycle work, other active work, triage, backlog, completed ([My issues](https://linear.app/docs/my-issues)).

On the phone, the native apps offer Home, Inbox, Create, Search and Settings tabs. The inbox "syncs with Linear on other clients and supports reading, snoozing and deleting" ([apps](https://linear.app/docs/get-the-app)). January 2026 added a customizable bottom toolbar with pinned projects, initiatives and documents ([changelog](https://linear.app/changelog/2026-01-22-customize-your-navigation-in-linear-mobile)). September added document editing and November added code review from the Reviews tab. The mobile marketing page promises a personal notification schedule, "available 24/7. Or just 9-5" ([mobile](https://linear.app/mobile)).

**Exception paths. Documented.** Offline mode "is designed as a failsafe and not a full-fledged feature". Linear does not check change timestamps on reconnect, so heavy offline edits can overwrite a teammate's newer change ([apps](https://linear.app/docs/get-the-app)). Linear does not support new browser push subscriptions, so a person without the desktop or mobile app gets real-time alerts only through Slack or email ([notifications](https://linear.app/docs/notifications)). On 24 March 2026, an incident deleted inbox notifications for users across a number of workspaces before Linear restored them about two and a half hours later ([status](https://linearstatus.com/incidents/01KMFZGRGZ594YKSFJ2R798ZFR)).

### Slack splits saved items from to-dos and hands recurrence to Slackbot

**Documented.** From October 2026, To-dos replaced Later in the sidebar. Later items with a reminder became to-dos. Items without one moved to Saved under Home, as did archived items. Creating a to-do does not set a reminder by default ([help](https://slack.com/help/articles/55757634348435-Later-is-now-To-dos)). Slack's spring announcement of the Today briefing described the redesign as drawing "a clear line between things saved for reference and things you actually need to do" ([Today](https://slack.com/blog/news/today-daily-briefing)).

Recurring reminders use `/remind` and repeat by day, never by hour. Day-only reminders fire at 9 a.m. local time by default. Channel reminders cannot be edited, only deleted and recreated ([reminders](https://slack.com/help/articles/208423427-Set-a-reminder)). Slackbot tasks run on a schedule or on request, and since October also on an event such as a message, reaction, list update or new channel. The person picks "ask me first" or auto-approval ([post](https://slack.com/blog/news/slackbot-proactive-ai-updates)).

**Plan-specific.** Today launched in open beta for Enterprise plans with AI access. It gathers AI-chosen priorities, calendar, "Highlights" and to-dos, with Pro and Business+ promised for summer 2026 ([Today](https://slack.com/blog/news/today-daily-briefing)). Current availability on those plans was not confirmed.

On the phone, Unreads becomes "Catch up", a swipe deck. Swipe right marks a conversation read, swipe left skips it, and Undo restores the last swipe. New unreads need the view reopened. Sorting and filtering stay desktop-only ([unreads](https://slack.com/help/articles/226410907-View-all-your-unread-messages)). Activity saved views can only be created on desktop but appear on mobile ([Activity](https://slack.com/help/articles/46751260742035)).

### Discord has message reminders and no recurring work

**Documented.** Discord offers per-message reminders with presets or a custom time. They live under Inbox › Bookmarks on desktop and under the Notifications bell on mobile ([bookmarks and reminders](https://support.discord.com/hc/en-us/articles/26442819646999-Message-Bookmarks-and-Reminders), edited November 2026). **Plan-specific:** bookmarks are Nitro-only and capped at 200. The article does not say whether reminders also need Nitro (**unknown**). December fixed an overdue-reminders pop-out that could only be dismissed by opening the Inbox ([patch notes](https://discord.com/blog/discord-patch-notes-december-14-2026)). No help article in this review documents recurring tasks or repeating reminders (**unknown** beyond bots).

**Exception paths. Documented.** Phone and desktop notification settings are separate, and the phone stays silent while Discord is open and in focus ([mobile notifications](https://support.discord.com/hc/en-us/articles/218892547--Mobile-Notifications-Settings-101), edited July 2026). October fixed a rare mobile bug that dropped messages received while history was loading ([patch notes](https://discord.com/blog/discord-patch-notes-october-6-2026)).

Discord's 2024 mobile rebuild split Servers and DMs into separate tabs. Users said it made it "hard to mentally switch between mobile and desktop", and Discord merged the tabs back ([post](https://discord.com/blog/refining-discords-mobile-experience-with-your-feedback)). The 2026 You Bar and visual refresh continue the same stated goal of making phone and desktop "feel like one Discord" ([refresh post](https://discord.com/blog/improving-mobile-with-squircles-styles-and-spacing)).

## Deciding what needs attention now

### Linear: one inbox, fed by subscriptions, now split by Priority

**Documented.** Inbox notifications come from subscribed issues. Creating, being assigned or being mentioned subscribes a person automatically. A thread mention subscribes them to that thread only ([notifications](https://linear.app/docs/notifications)). "You cannot choose which notifications go to your Inbox." Every notification lands there, and desktop, mobile, Slack and email alerts link back to it. The inbox holds up to 2,000 open notifications and drops older ones. Triage runs from the keyboard: J/K to move, U for read, H to snooze, Backspace to delete, and Cmd/Ctrl F to filter by title, ID, type, assignee, team, project or priority ([inbox](https://linear.app/docs/inbox)).

Email digests go out with delays set by urgency and only for notifications still unread in the inbox. Notification types come in fixed groups, so a person cannot pick only status changes ([notifications](https://linear.app/docs/notifications)).

The Priority tab, launched 3 September, "separates what needs your attention from what can wait, so something like a review blocking a release never gets buried". Linear picks the default contents, and people can narrow them by source or filter ([changelog](https://linear.app/changelog/2026-09-03-priority-inbox)).

**Demonstrated.** One developer probed Priority on 14 September while building Inbox & Chill, an open-source macOS menu-bar queue that pulls from Linear, GitHub, Slack, Sentry and others. With a personal API key, no `isPriority` field exists on notifications and the Priority configuration cannot be read back. Linear's first-party MCP server does return `isPriority`. Across 50 real notifications, Priority excluded only 11, mostly subscriptions, updates, feed and reactions. Dropping those three categories reproduced Linear's verdict on 48 of 50 ([pull request](https://github.com/brandonlucasgreen/inbox-and-chill/pull/66), [README](https://raw.githubusercontent.com/brandonlucasgreen/inbox-and-chill/main/README.md)). The repo had one star in December, so the result describes one careful operator's sample of 50.

### Slack: Activity rebuilt as an inbox, Unreads kept as a second path

**Documented.** Activity now combines DMs, mentions, thread replies, app notifications, reminders and reactions. It offers dense and detailed layouts, saved views filtered by type, channel or section, and bulk clear. Clearing hides an item but keeps it in a Cleared filter and marks it read ([Activity](https://slack.com/help/articles/46751260742035)). Slack's launch post frames the change as treating notifications "as an inbox" instead of a feed. It distinguishes "recall" from "triage" and names AI prioritization as the next phase ([post](https://slack.com/blog/news/slack-activity-triage-for-notifications)). People still choose whether DMs, all-posts channels and to-do reminders appear in Activity ([notifications](https://slack.com/help/articles/201355156-Configure-your-Slack-notifications)).

Thread follow rules shape what reaches Activity. **Demonstrated:** a test on 5 October 2026 in Slack's web app found that replying to a thread you had unfollowed follows it again at once. Turning on "Follow every thread" for a channel left an already-unfollowed thread unfollowed ([slack.green test](https://slack.green/en/blog/slack-thread-notifications-not-working)). The tester sells a Slack status tool.

**Reactions.** Salesforce's internal comms team describes rolling the new Activity out to 80,000 employees. The heads-up post drew more replies than other changes, "spanning the full range of reactions (‘I love this update!’ to ‘Is it possible to revert back?’)". The team's follow-up focused on returning from time off "to a flooded Activity feed" ([Slack blog](https://slack.com/blog/transformation/change-management-playbook-ui-rollouts)). This is vendor-published but candid about pushback. **Demonstrated:** in February 2026, accessibility specialist Darrell Hilliker showed that in Slack 4.47.69 on Windows the new Activity view reported "Loading" or "Blank" to JAWS with Simplified Layout Mode on. No keyboard path reached the messages ([Blind Access Journal](https://blindaccessjournal.com/2026/02/slack-update-breaks-accessibility-in-simplified-overlay-mode/)). No public follow-up confirming a fix turned up.

### Discord: an Inbox on desktop, a bell on the phone, and per-server mute settings

**Documented.** The desktop and browser Inbox has Mentions and Unreads tabs. Mentions cover @username, @role and @everyone and auto-clear after seven days. @here appears under Unreads. "Jump" moves to the message in context. Mute choices made from the Inbox can only be undone from the server ([Inbox FAQ](https://support.discord.com/hc/en-us/articles/360045027712-Inbox-FAQ), edited September 2025). That FAQ still says the Inbox is desktop and browser only. On phones, notifications live behind the You Bar bell ([You Bar FAQ](https://support.discord.com/hc/en-us/articles/40953848660759-You-Bar-FAQ)).

Notification control is per server and per channel: All, Mentions, Nothing or Mute, with toggles to suppress @everyone, @here, role mentions, Highlights emails and new events. Muting a server still delivers @everyone mentions ([notification settings](https://support.discord.com/hc/en-us/articles/215253258-Notifications-Settings-101)). Reaction notifications are an experiment for some users. **Plan-specific:** Favorites, a cross-server group of channels and DMs at the top of the server list, is a Nitro experiment on desktop and browser and view-only on mobile ([Favorites FAQ](https://support.discord.com/hc/en-us/articles/38810584460439-Favorites-FAQ)).

**Inference.** Discord's model depends on each person tuning many servers one at a time. It offers no saved triage views and no per-item clear beyond Mentions and read state. The X chapter of this study documents complaints that Discord beeps or flashes without saying which server or message caused it. The docs above explain why that happens without settling how often it does.

### Side by side at the triage decision

| Need at triage | Linear | Slack | Discord |
| --- | --- | --- | --- |
| One list of what needs me | Inbox, Priority tab optional | Activity, plus Unreads | Inbox on desktop, Notifications on phone |
| Decide later | Snooze (H), reminders | Reminder from Activity, To-dos | Message reminder |
| Mark handled | Delete, read, unsubscribe | Clear (kept in Cleared), read | Read check, X on a mention |
| Personal views | Inbox filter, Priority filter | Saved views (desktop only to create) | None documented |
| Who decides importance | Linear's default Priority, editable | The person today, AI promised | The person, per server |

## Searching and resuming

**Linear. Documented.** `/` searches issues, projects and documents across the workspace by title, description and comments, returning at most 500 results. Unstarted and in-progress issues rank first. Unquoted searches drop English stop words. O then I opens recent issues, and Cmd/Ctrl F filters the current list, board or inbox ([search](https://linear.app/docs/search)). A "default home view" sets where Linear opens after it was closed ([preferences](https://linear.app/docs/account-preferences)). Search scope is one workspace (**inference** from the data model).

**Slack. Documented.** Search supports `in:`, `from:`, `with:`, `is:thread`, `is:saved`, dates and exclusions, with an AI answer mode on some plans ([search](https://slack.com/help/articles/202528808-Search-in-Slack)). The June sidebar filter hands off to Search when it finds nothing ([feature drop](https://slack.com/blog/news/slack-feature-drop-june2026)). Unreads on desktop sorts by sidebar order, recommended, newest or oldest, with Mark All Read and Undo ([unreads](https://slack.com/help/articles/226410907-View-all-your-unread-messages)). October added the ability to mark a Slackbot reply unread to save it for later ([post](https://slack.com/blog/news/slackbot-proactive-ai-updates)).

**Discord. Documented.** "Search will index within your current server or DM." Cross-DM search exists on mobile and is an experiment on desktop. More Filters and sorting by newest, oldest or relevance are desktop and browser only ([search](https://support.discord.com/hc/en-us/articles/115000468588-How-to-Use-Search-on-Discord), edited December 2025). Monthly patch notes through 2026 fix search filters, result jumps and iOS scrolling that closed results ([August](https://discord.com/blog/discord-patch-notes-august-4-2026), [October](https://discord.com/blog/discord-patch-notes-october-6-2026)).

**Operator-reported, older.** Axiom moved its user community from Slack to Discord in 2023. It cited Slack search returning "invalid results", so people re-asked questions, and less friction joining Discord with an existing account. It later ran support through Discord's forum view ([Axiom](https://axiom.co/blog/slack-to-discord)). This predates 2026 and concerns a user community. A September 2026 commit in Starlake's starflow repo removed Slack CI notifications because "the team moved to Discord" ([pull request](https://github.com/starlake-ai/starflow/pull/1757)). That shows a current migration with no stated reason.

## Upstream and downstream tools

- **Linear into Slack.** Linear sends real-time notifications to Slack ([notifications](https://linear.app/docs/notifications)). In 2026 it fixed Slack notifications that linked comment authors through another workspace's Slack account, and made GitHub links from Slack and email open its review guide ([changelog](https://linear.app/changelog.md)). Linear Agent for Slack reached every plan in January ([changelog](https://linear.app/changelog/2026-01-22-customize-your-navigation-in-linear-mobile)). Automations can start from Slack reactions or private-channel activity and post back ([changelog](https://linear.app/changelog/2026-12-03-linear-documents)).
- **Slack pulling tools in.** Partner MCP apps let Box, Figma, DocuSign and Linear show live data and actions inside a conversation ([feature drop](https://slack.com/blog/news/slack-feature-drop-june2026)). Apps marked as agents now sit next to people in the DM sidebar, with an opt-out ([What's new](https://api.slack.com/whats-new)).
- **Third-party queues.** Inbox & Chill shows the aggregation pattern that people build when no single product owns attention. It stays a triage queue that deep-links back into the owning app and never edits Linear or posts to Slack ([README](https://raw.githubusercontent.com/brandonlucasgreen/inbox-and-chill/main/README.md)).
- **AI clients.** Cursor's one-workspace Linear integration and Linear's team-scoped MCP both show identity boundaries now reaching agents. Linear's MCP exposes the Priority flag that its public API hides ([pull request](https://github.com/brandonlucasgreen/inbox-and-chill/pull/66)).

## Adoption, enthusiasm, prominence and AI

These are kept apart because the public evidence mixes them.

- **Adoption, with units.** Slackbot had more than 2 million monthly active users in December 2026, by Slack's count ([post](https://slack.com/blog/news/slackbot-ai-for-every-employee)). Slack says 60% of enterprise users spend significant time in Activity each day. Pilot data showed 80% of users returning to the new Activity and 60% of engaged users triaging DMs there ([post](https://slack.com/blog/news/slack-activity-triage-for-notifications)). The post is undated and the figures are unaudited. No public usage figures for Linear's inbox or Discord's notification surfaces turned up.
- **Enthusiasm.** Quotes inside Slack and Discord posts are vendor-selected. Salesforce's internal rollout account is the most candid source on mixed reaction. Independent 2026 praise for any of the three attention models was scarce outside X.
- **Prominence.** Slack and Discord both moved attention into a fixed navigation slot in 2026: Slack through Activity and To-dos, Discord through the You Bar bell. Linear kept Inbox first in the sidebar and added a tab inside it.
- **Emerging AI approaches.** Slack is the most explicit, with Today's AI priorities, event-triggered Slackbot tasks with approval, and a stated plan to rank Activity with AI. Linear's Priority uses its own default selection, which the probe above suggests leans on notification category. Linear's Automations, previewed with dry runs, act on workspace events. Discord's 2026 notes show no AI in attention surfaces.

## Limits of this evidence

- Nothing here was tested in a live account, so all claims are as documented, demonstrated by others or operator-reported. Rollouts are staged, and Slack and Discord both say features vary by account and plan.
- Slack blog posts show no publication dates, and their timing comes from wording such as "This December" or "October changes both". Help-center refresh dates were ignored in favor of edit dates where the Discord API exposed them.
- Reddit and Hacker News searches returned no 2026 threads on these specific attention changes. Hacker News reaction to Slack's Activity tab dates from 2023.
- Discord's Inbox FAQ and Account Switcher FAQ were last edited in 2025 and 2024. Their descriptions of desktop-only features may lag the shipping apps.
- Spacedeck, slack.green and Inbox & Chill have products in this space. Their claims are labelled accordingly.
- Discord's help center refuses automated page requests with HTTP 403. Its articles were read through the public Zendesk help-center API, and the links given are the canonical article URLs that API returns.

## What account access would settle

- **Cross-workspace links.** Open a Linear issue link and a Slack message link that belong to a workspace other than the one in front, on desktop and phone, and record whether the app switches, asks or fails.
- **Badge truth.** With two Linear workspaces, two Slack workspaces and three Discord servers, send one mention to each and check what the Dock badge, phone badge and in-app counts show and where a click lands.
- **Priority versus a person's judgment.** Export a week of Linear notifications and compare the Priority tab with the person's own picks, repeating the Inbox & Chill measurement on a larger sample.
- **Phone resume.** Snooze or remind on desktop, kill the phone app, wait for the alert and record where the tap lands in each product, including Discord's Phoenix client.
- **Account switching costs.** Write a draft in Discord, switch accounts and back, and test Phoenix on mobile. Repeat with Slack's workspace switcher to see whether drafts and scroll positions survive.
- **Plan gates.** Confirm whether Slack Today and Activity saved views are live on Pro and Business+, whether Discord reminders need Nitro, and what Linear guests see in Inbox, Pulse and search.
- **Accessibility.** Re-run the February Slack Activity test with JAWS and VoiceOver, and repeat it on Linear's Inbox and Discord's Inbox.
