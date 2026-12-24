# Switching clients, routing links and returning to unfinished work in browsers, app hubs and launchers

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter follows one operator who keeps several clients, accounts or roles on one computer. It traces how current browsers, multi-app workspaces and command launchers keep those contexts apart, where an incoming link lands, how a person gets back to work they left half done, and what disappears when a tool ends or the person moves to another one. The products are Zen, Dia and the end of Arc, Safari, Chrome, Firefox and Edge profiles, Wavebox, Rambox, Shift, Raycast and the link pickers that sit between them, such as Velja.

The research window was 16 September to 16 December 2026 first, then 16 June onward. Older material appears only where it is still the governing document. Evidence labels used below:

- **Documented**: the vendor's own changelog, help page, pricing or manual says it.
- **Demonstrated**: a public walkthrough, video or hands-on article shows it working.
- **Operator-reported**: a named or pseudonymous user describes their own experience in a public thread.
- **Inference**: my reading across sources, stated as such.
- **Unknown**: not settled by any public source I could open.
- **Plan-specific**: depends on a paid tier.

Nothing here was tested hands-on. Every behavior below comes from public material read on 16 December 2026.

## The quarter in one view

Three events shaped this quarter.

1. **Arc is being switched off.** On 22 October 2026 The Browser Company said Arc for macOS and Windows stops working on 22 December 2026. Accounts are deactivated, and personal data is deleted within 30 days ([arc.net farewell page and FAQ](https://arc.net/), documented). New Arc accounts stopped the same day. Arc Search on iOS and Android lost sign-in, sync and AI features on 23 November ([arc.net](https://arc.net/), [TechCrunch, 22 Oct 2026](https://techcrunch.com/2026/10/22/arc-browser-sunsets-december-22-as-the-browser-company-doubles-down-on-dia/)). The company pointed users to Dia and gave rising security costs as the reason.
2. **The Arc successors raced to absorb its habits.** Zen shipped Arc and Dia import of Spaces and Profiles on 28 October (v1.24b), Little Zen floating windows on 27 November (v1.25b), and lockable Spaces on 8 December (v1.26b) ([Zen release notes](https://zen-browser.app/release-notes), documented). Dia added an undo for automatically created Link Rules on 10 December. It also added Markdown export of tabs, profiles and groups on 19 November, and Splits that gather "docs, threads, and transcripts" for the current task on 15 December ([Dia changelog](https://www.diabrowser.com/changelog), documented).
3. **Link routing and AI scope moved into the same settings.** Wavebox let link rules hand URLs to other browsers and desktop apps (stable 155.3.18, 19 October). It added a Focus Mode with a "Missed" tab (157.3.25, 4 November) and limited each local MCP client to chosen Spaces or Groups (159.3.49, 9 December) ([Wavebox stable changelog](https://wavebox.io/changelog/stable/), [page 2](https://wavebox.io/changelog/stable/1), documented). Raycast 2.14 (27 November) let its AI drive Chrome, Firefox and Safari tabs, with a Blocked Websites list ([Raycast 2.14](https://www.raycast.com/changelog/macos/2-14), documented).

Earlier in the second window, OpenAI retired ChatGPT Atlas on 9 August 2026 and folded browser agent features into ChatGPT and Codex ([OpenAI Help Center](https://help.openai.com/en/articles/20001371-evolving-atlas-into-chatgpt-for-browser-based-agentic-work), [MacRumors, 10 Jul 2026](https://www.macrumors.com/2026/07/10/openais-chatgpt-atlas-browser-shutting-down/)). Microsoft lists Edge Workspaces inline switching as generally available in November 2026 ([M365 roadmap 568786 via archive](https://mc.merill.net/message/RM568786), documented).

## How each tool keeps one client apart from another

The unit of separation decides what follows a person when they switch. It covers cookies, passwords, history, extensions and AI access. The products sit on a spectrum from fully separate browser profiles to shared sign-ins with only separate tabs.

| Product | Unit | What is separate | What is shared or optional | Source and status |
| --- | --- | --- | --- | --- |
| Safari 17+ | Profile | History, cookies, website data, Tab Groups, favourites, extension on/off | AutoFill, passwords, security, website and privacy settings | [Apple](https://support.apple.com/en-gb/105100), documented |
| Firefox | Profile | Bookmarks, logins, history, extensions, themes | Not stated on the announcement page | [Mozilla blog](https://blog.mozilla.org/en/firefox/profile-management/), documented (rollout from 14 Oct 2025) |
| Dia | Profile (Arc Spaces renamed) | Logins, tabs, AI per profile | Data sharing between profiles can be switched on in Settings (Mac 1.43.1, 6 Aug 2026) | [Dia changelog](https://www.diabrowser.com/changelog), [Dia release note](https://diabrowser.com/release-notes/context-switching), documented |
| Zen | Space, optionally bound to a Firefox container and grouped under profiles | Tabs, pinned tabs, Essentials per Space. Cookie isolation comes from an assigned container (inference from Firefox's container model) | Spaces Sync assumes the same containers exist on every device (fixed 17 Nov 2026) | [Zen release notes](https://zen-browser.app/release-notes), documented |
| Crest | Space, with optional Sub-Spaces | Tabs, cookies, website data, history, passwords, site permissions | Sub-Spaces share sign-ins, history, passwords and extensions | [crestbrowser.com](https://crestbrowser.com/), documented |
| Wavebox | Space, Group and App | Each Group or App can stay signed in to a separate account | Basic plan keeps two Groups and two Spaces after the trial | [Wavebox pricing](https://wavebox.io/pricing), documented, plan-specific |
| Rambox | Workspace with multiple app instances | Separate sessions per instance | Workspaces and multi-login are Pro features. Basic allows one active computer, Pro three | [Rambox pricing](https://rambox.app/pricing), documented, plan-specific |
| Shift | Space | Apps, tabs, bookmarks and layout per Space | Free plan has fewer Spaces. Advanced is $199.99 billed annually | [Shift pricing](https://shift.com/pricing/), documented for price, limits not confirmed on the page |
| Edge | Workspace (new experience) | Tabs and favourites per project, synced | Sharing and joining workspaces is not supported in the new experience. Needs Edge 144+ and a Microsoft or Entra sign-in | [Microsoft Edge Workspaces](https://www.microsoft.com/en-gb/edge/features/workspaces), documented |

Concrete consequences that recur across sources:

- **Switching identity costs a sign-in.** Apple warns that a new profile starts without cookies, so "websites ... may ask you to sign in again." Safari only lets you switch an existing window to another profile while it shows a start page or empty page ([Apple](https://support.apple.com/en-gb/105100), documented).
- **Sharing is a deliberate escape hatch.** Dia's profile data sharing and Crest's Sub-Spaces both exist because fully separated contexts break things people want in every context. One Arc user said Dia profiles are worse than Arc Spaces because "there's no way to share favorite tabs across profiles" ([HN comment, 23 Oct 2026](https://news.ycombinator.com/item?id=50197601), operator-reported).
- **A Space is a layout unless something isolates its cookies.** In Zen a Space separates tabs. Cookie isolation comes only from the Firefox container bound to it. Zen's November sync fix shows those containers do not always exist on the receiving device ([Zen v1.24.3b, 17 Nov 2026](https://zen-browser.app/release-notes), documented).

## Where an incoming link lands

The "open elsewhere" step is where separation most often fails. A link clicked in Slack, Mail or an AI desktop app has to reach the right client context without the user dragging it there. Four layers compete for that job.

### Browser-level rules

- **Zen Space Routing** shipped in v1.21b on 11 June 2026. Rules send matching URLs to a Space and support regex and "contains" matching ([Zen release notes](https://zen-browser.app/release-notes), [PiunikaWeb, 11 Jun 2026](https://piunikaweb.com/2026/06/11/zen-indie-browser-500000-users/)). The changelog then records a run of routing fixes, which is a useful map of the exception paths:
  - routing overrode tabs that had an explicit container (16 Jun)
  - background tabs jumped to the front when routed (16 and 26 Jun)
  - external links were not routed properly (23 Jul)
  - cross-space routing could freeze the browser (16 Sep)
  - regex became case-insensitive (15 Oct)
  - links opened at startup were not routed until 20 Oct
  - routing settings moved into the Library (28 Oct)

  A routed link now prefers a window that already has the target Space open. A `--space` command-line option arrived on 15 October.
- **Dia Link Rules** are Arc's Air Traffic Control routes carried over on import. Dia "suggests new rules when you move tabs between Profiles" ([arc.net](https://arc.net/), documented). The 10 December release added an undo for automatically created rules on Mac (1.61.0) and Windows (1.10.0) ([Dia changelog](https://www.diabrowser.com/changelog)). Inference: rules created from a drag gesture were catching people out often enough to need an undo.
- **Safari Open Links With Profiles** lets a website be tied to a profile. It applies only to links from outside Safari, such as Mail, Messages and Finder. The exception path is explicit: the link opens in the chosen profile "unless the website is already open in another profile." By default external links go to the most recently used profile ([Apple](https://support.apple.com/en-gb/105100), documented).
- **Wavebox Link Opening Engine.** Wavebox must be the default browser. Clicking a link in a desktop app such as the Claude app opens a dialog: pick a Space, then the last used window, a new window or a specific Group and App. Tick "Always do this" to save a per-URL rule ([Wavebox Hub, updated 20 May 2026](https://hub.wavebox.io/direct-external-links-into-the-correct-wavebox-space-group-and-app/), documented with a silent video walkthrough). Recent stable releases cover the failure cases:
  - warnings and one-click fixes when app settings stop rules from running (154.3.5, 24 Sep)
  - rules that send links to other browsers and desktop apps (155.3.18, 19 Oct)
  - bookmarks that follow link rules (156.3.20, 21 Oct)
  - links sent to another profile that "can be retried if that profile does not respond" (156.3.22, 28 Oct)
  - rules that match pop-out windows (159.3.49, 9 Dec)

  ([Wavebox stable changelog](https://wavebox.io/changelog/stable/), [page 2](https://wavebox.io/changelog/stable/1)).

### Operating-system link pickers

Velja registers itself as the default browser and dispatches each link by rule. A rule can match the website or the source app, for example "open all links clicked in the Slack app in your Chrome work profile." It can target a browser profile or a private window, or show a prompt when Fn is held. A global JavaScript transform can unwrap redirect links before rules match. Velja needs macOS 26 and costs $10 once. Firefox works only with new-style profiles ([sindresorhus.com/velja](https://sindresorhus.com/velja), documented). App Store reviews quoted on the page and dated November 2026 praise it for keeping work credentials isolated (operator-reported, vendor-selected).

### Launchers

Raycast Quicklinks open a URL, file path or app deeplink such as `slack://channel/...` from the launcher. The macOS **Prefer Existing Tabs** setting switches to an open tab instead of opening a duplicate ([Raycast manual](https://manual.raycast.com/quicklinks), documented). Quicklinks can name an app in **Open With**, but the manual does not describe choosing a browser profile. Two Store extensions exist to fill that gap. Chrome Profile Links states that "Raycast's built-in quicklinks can open a URL in Google Chrome, but they cannot choose which profile to use" ([Chrome Profile Links](https://www.raycast.com/h-tadashi/chrome-profile-links), community extension). Profile Porter remembers which profile each site is used in ([Profile Porter](https://www.raycast.com/Rahmakyan/profile-porter)). Raycast's own `raycast://extensions/...` deeplinks ask the user to confirm before a command runs ([Raycast developer docs](https://developers.raycast.com/information/lifecycle/deeplinks), documented). Raycast for Windows 2.2 (8 Sep) fixed "browser-profile app entries acting on windows that belong to other profiles" ([Raycast Windows 2.2](https://www.raycast.com/changelog/windows/2-2), documented). Raycast 2.12 (13 Nov) made AI browser tools work across several connected browsers "so AI reads and manages tabs in the right one" ([Raycast 2.12](https://www.raycast.com/changelog/macos/2-12), documented).

### Where the handoff breaks

Collected from the sources above:

| Situation | What happens | Source |
| --- | --- | --- |
| Site already open in another Safari profile | Link opens there, ignoring the rule | Apple, documented |
| App setting blocks Wavebox rules | Warning with a one-click fix since Sep 2026 | Wavebox, documented |
| Target Wavebox profile not responding | Retry offered since Oct 2026 | Wavebox, documented |
| Link wrapped in a redirect | Velja transform script, otherwise the rule misses | Velja, documented |
| Browser grabs a handler it should not | One user uninstalled Dia because every `mailto:` link opened a new Dia window | [MPU thread, post 18, 30 Oct 2026](https://talk.macpowerusers.com/t/the-end-of-the-arc-browser/47803/18), operator-reported |
| Rule created by accident when moving a tab | Undo control since 10 Dec 2026 | Dia, documented |
| Link arrives at app startup | Not routed in Zen until the 20 Oct fix | Zen, documented |

## Getting back to unfinished work

Returning to a half-finished task depends on three things. The tab must survive cleanup and restarts, the context must still show which client it belonged to, and something must say what arrived while the person was away.

**Tab lifecycles pull in opposite directions.** Dia archives inactive tabs every two hours, with an optional eight-hour threshold (Mac 1.61.0, 10 Dec) ([Dia changelog](https://www.diabrowser.com/changelog)). One Dia user likes "that non-pinned pages disappear after a day" ([MPU thread](https://talk.macpowerusers.com/t/the-end-of-the-arc-browser/47803), operator-reported). An Arc user on Hacker News disliked Arc's auto-delete setting. Another says Zen's developers "seem to be actively opposed" to auto-closing tabs ([HN thread](https://news.ycombinator.com/item?id=50197601), operator-reported). Crest archives after anything from 12 hours to 30 days ([crestbrowser.com](https://crestbrowser.com/)). Wavebox can close unused tabs after a chosen time and reopen them from Tab Manager. Since November it leaves "pages with unsaved changes open" and keeps sleeping apps' page history ([Wavebox stable 158.3.36 and 158.3.39](https://wavebox.io/changelog/stable/), documented). Inference: the unsaved-changes exception is the only one I found that protects a half-written form or draft.

**Temporary windows keep a lookup out of the client's Space.** Little Zen (v1.25b, 27 Nov) opens from a global shortcut even when Zen is not focused, and can receive links from other apps. It can be closed or moved "to a full window" or into a Space ([Zen release notes](https://zen-browser.app/release-notes), [PiunikaWeb hands-on, 18 Nov 2026](https://piunikaweb.com/2026/11/18/highly-anticipated-little-zen-feature-finally-available-zen-twilight/), demonstrated). The 8 December release fixed tabs moved from Little Zen into a Space being missing from session restore. Dia has Peek for previews (Windows 1.9.0, 3 Dec). Wavebox added floating Mini Windows (158.3.36, 18 Nov). Its installed web apps can open a page in a floating window "and return to their app window afterwards" (159.3.49, 9 Dec).

**Catching up after focus time.** Wavebox's Focus Mode (157.3.25, 4 Nov) can silence whole Spaces or Groups on a schedule. The Mini panel then has a "Missed" tab showing what arrived during focus, with **Mark done** and **Summarize with Brainbox** ([Wavebox stable](https://wavebox.io/changelog/stable/1), documented). This is the clearest documented return path in the set. Rambox markets "come back to where you left off" and "one search bar" across Slack, Jira, Notion, GitHub and Drive ([rambox.app](https://rambox.app/), vendor claim without a dated release note I could open). Edge says Workspaces let you "pick up where you left off" with tabs and favourites kept up to date ([Microsoft](https://www.microsoft.com/en-gb/edge/features/workspaces)).

**Restart and sync remain the fragile layer.** Recent changelogs list ways work-in-progress went missing.

Zen:
- Moving multiple tabs to a new window "irrecoverably loses unloaded tabs" (fixed 9 Oct).
- Cross-device sync lost tabs created quickly (fixed 16 Sep).
- New Spaces disappeared when switching away with a right-side sidebar (fixed 27 Nov).
- Improved recovery from damaged session backups "so spaces, pinned tabs and Essentials are less likely to be lost" (27 Nov).
- The first Spaces Sync "will merge both your local and cloud Spaces" (3 Sep).

Wavebox:
- "Moving a tab to another Space no longer risks losing the page" (4 Nov).
- An edge case where "tabs could be lost during a restart" (28 Oct).
- A sync bug that "could collapse multiple spaces into one", repaired in beta 149.2.44 on 28 May ([Wavebox beta changelog](https://wavebox.io/changelog/beta/)).

All of these are documented fixes. How often they hit users is unknown.

**AI that gathers the context back.** Dia 1.62.0 (15 Dec) says that when you create a Split, "Dia gathers the relevant docs, threads, and transcripts for your work, so Chat knows what you're working on". A Note pane can be read and updated by other panes ([Dia changelog](https://www.diabrowser.com/changelog), documented, not demonstrated). Wavebox Brainbox chats show their starting Space, Group and App with "a shortcut back", and can be reopened from webdock tooltips (156.3.20, 21 Oct). Zen's pre-release Twilight 1.27t adds hover previews of Gmail, Calendar, Notion and Figma on pinned tabs. They use "each tab's own session, so nothing is sent anywhere else" ([Zen release notes, Twilight section](https://zen-browser.app/release-notes), documented for pre-release only).

## What is lost when the tool ends or the person moves

### Arc to Dia

The farewell page and FAQ list what the Dia import brings over:
- passwords, history, tabs, Profiles, Folders, bookmarks and extensions
- Air Traffic Control routes as Link Rules
- Pinned Tabs, with their custom names

Export to another browser produces "a list of links". After 22 December the company "will no longer be able to identify or retrieve Arc user data" ([arc.net](https://arc.net/), documented). Dia 1.57.0 (12 Nov) added unpinned tabs to Arc imports, so imports before then left them behind ([Dia changelog](https://www.diabrowser.com/changelog), documented).

Users named the gaps they still feel. Before the October announcement, an enthusiast site cited Dia's own email claim that "Everything you love about Arc is now in Dia" and listed Little Arc as missing ([PiunikaWeb, 13 Oct 2026](https://piunikaweb.com/2026/10/13/arc-might-soon-be-abandoned-as-atlassian-pushes-users-towards-dia/)). On the announcement day, Hacker News commenters named Peek, Air Traffic Control, nested folders, Boosts and cross-profile favourites ([HN, 22–23 Oct 2026](https://news.ycombinator.com/item?id=50197601), operator-reported). Dia has since shipped nested tab groups up to eight levels, Peek on Windows and Link Rules, so several of those named gaps are now closed (documented). Boosts and cross-profile favourites are still unknown in Dia. One user reported the Arc import into Dia failing and asking to retry. They went to Zen instead (operator-reported, same thread). Another called the 22 December cutoff a "remote kill switch" (same thread).

### Arc to Zen and others

Zen imports Arc and Dia Spaces and Profiles natively since 28 October, and kept Arc's renamed tab titles from 27 November ([Zen release notes](https://zen-browser.app/release-notes)). An open-source converter, [arc-to-zen](https://github.com/Thinkscape/arc-to-zen), maps Arc workspaces to Zen with backups. It warns that `--nuke` clears existing Zen tabs, folders, pins and bookmarks first, and that the macOS build is unsigned (94 stars when read). Two HN users said it imported "everything flawlessly" or "ok so far" (operator-reported). Counterexamples in the same thread:
- one user returned to Chrome because Zen's audio sharing across tabs broke Google Meet calls
- one listed new Zen bugs
- one research user could not move because a needed extension requires Chromium ([MPU thread, post 10](https://talk.macpowerusers.com/t/the-end-of-the-arc-browser/47803))

### Atlas

OpenAI's retirement article lists what did not move:
- bookmarks, open tabs and history do not transfer automatically
- users must sign in to websites again
- Atlas "browser memories" are separate from ChatGPT memory, so deleting chats or uninstalling the app does not delete them
- if users did not export before retirement, "you may not be able to recover it"

([OpenAI Help Center](https://help.openai.com/en/articles/20001371-evolving-atlas-into-chatgpt-for-browser-based-agentic-work), documented). Workspace admins are told to update onboarding documents that still mention Atlas.

### Within a vendor's own upgrades

- **Raycast 2.0** (25 Aug 2026) replaced v1. "Some permissions may need to be authorized again." Dictation and AI Chat moved behind Raycast Pro after a free beta ([Raycast 2.0](https://www.raycast.com/changelog/macos/2-0), documented, plan-specific).
- **Shift** keeps a pricing FAQ entry, "I have Shift v9, how do I get the new version of Shift?" ([Shift pricing](https://shift.com/pricing/)). A v9 end-of-access date of 30 September 2026 appears only on a competitor's guide page, so I treat it as unverified.
- **Edge**'s new Workspaces experience dropped sharing, collaboration and joining ([Microsoft](https://www.microsoft.com/en-gb/edge/features/workspaces), documented).

## Adoption, enthusiasm and prominence

These are kept apart because the sources measure different things.

**Adoption (unit and date).** Zen had an estimated 500,000 users in the week of 11 June 2026. A team member reported this on Reddit and an enthusiast outlet relayed it, so it is vendor-reported with no method given ([PiunikaWeb, 11 Jun 2026](https://piunikaweb.com/2026/06/11/zen-indie-browser-500000-users/)). Rambox's site claims "80K+ users across 5,000 companies" with no date ([rambox.app](https://rambox.app/)). I found no current user figure for Dia, Wavebox, Shift or Raycast's browser features. Shift's November 2026 State of Browsing survey of 1,005 Americans is vendor research about attitudes, not product use ([Shift blog](https://shift.com/blog/)).

**Enthusiasm.** The Arc announcement drew 287 points and 256 comments on Hacker News ([HN, 22 Oct 2026](https://news.ycombinator.com/item?id=50197601)). Builders answered the shutdown with new browsers:
- Crest, open source, Chromium with per-site WebKit: 34 points on HN on 12 Oct ([HN](https://news.ycombinator.com/item?id=50051097))
- Zigzag, built in three weeks by a student who did not want "boring tabs along the top": 123 points on 14 Nov ([Show HN](https://news.ycombinator.com/item?id=50496787))
- [arclikes.com](https://arclikes.com), a catalogue of Arc-like browsers: 41 points on 29 Nov ([HN](https://news.ycombinator.com/item?id=50690694))

A 26-post Mac Power Users thread opened on 27 October with a user who has "at least a dozen spaces, each with a different profile". Replies split across Dia, Brave, Vivaldi, Zen, Crest and Yab. Two members built their own tools with AI help. One is SideRail, an open-source Chromium side-panel extension with "spaces, rules, a command palette and session rewind" ([GitHub](https://github.com/RobinLandy/SideRail)). The other is a personal WebKit wrapper ([MPU thread](https://talk.macpowerusers.com/t/the-end-of-the-arc-browser/47803), operator-reported). Two Dia users there say its daily brief prompts something useful about 25% and 60% of the time (operator-reported estimates).

**Prominence.** Most coverage of Zen and Dia releases comes from one enthusiast outlet, PiunikaWeb, plus vendor changelogs. Mainstream outlets covered the Arc and Atlas shutdowns, not routing or return features. Wavebox, Rambox and Shift changes this quarter drew no independent coverage I could find.

## Emerging AI approaches in this layer

- **AI that operates inside the user's sessions with scope controls.** Raycast Browser Use (27 Nov) takes over a tab "in the background" in Chrome, Firefox or Safari. A Blocked Websites list keeps Raycast AI and MCP-connected apps from reading or controlling chosen sites. Pairing with a one-time code is required before reading history or bookmarks (13 Nov) ([Raycast 2.14](https://www.raycast.com/changelog/macos/2-14), [2.12](https://www.raycast.com/changelog/macos/2-12), documented, Pro-gated AI usage). Wavebox Brainbox chats can be scoped to a tab, app, Group or Space, and "apps from another Space stay hidden". Its experimental local MCP server can be limited per client to selected Spaces or Groups ([Wavebox stable](https://wavebox.io/changelog/stable/), documented).
- **AI that rebuilds the workspace.** Wavebox's AI-guided setup "builds Spaces around your accounts and helps you sign in" (4 Nov). Dia Splits gather related context automatically (15 Dec). Both are documented without a public demo I could find.
- **The standalone AI browser retreating.** Atlas was retired in August into the ChatGPT app's built-in browser. Raycast 2.14 still lists ChatGPT Atlas among recognized browsers in November ([Raycast 2.14](https://www.raycast.com/changelog/macos/2-14)). Inference: launcher compatibility lists lag product retirements.
- **Users asking for an API.** On the Arc thread one developer asked whether Dia or Zen has "an api I can point Claude Code to" for sorting tabs ([HN](https://news.ycombinator.com/item?id=50197601)). Zen's `--space` CLI flag and Raycast's MCP server are the closest documented answers. Neither covers per-client tab state.

## Limits of this evidence

- **Changelog dates are release dates, not rollout dates.** Raycast's 2.14 page says "Released 2026-11-27" while some listings show 25 November. Wavebox ships the same feature under different version numbers in beta and stable, about a week apart. Dia ships Mac and Windows on different days. I used the stable or Mac date where they differ and named the version.
- **Page refreshes and event dates differ.** The Wavebox routing guide was "last updated 20 May 2026" and may describe an older dialog. Edge's automatic profile switching documentation could not be opened (404), so its current behavior is unknown. Chrome added native vertical tabs on 7 April 2026 ([Google](https://blog.google/products-and-platforms/products/chrome/new-chrome-productivity-features/)), but I found no Chrome feature for routing a link to a named profile.
- **One HN commenter on 29 November wrote "now that Arc has shut down"**, three weeks before the cutoff. Operator posts about timing can be wrong.
- **Access gaps.** Trustpilot returned 403 to automated reads. Capterra, G2 and Reddit were seen only through search summaries, so I did not use their individual reviews. No product was installed or signed in to. X was excluded by design and is covered elsewhere in the study.

## What account access would settle

- **Arc to Dia and Zen migration loss, before 22 December 2026.** Build a synthetic Arc setup with several Spaces, each on its own profile. Add Air Traffic Control routes, Boosts, unpinned tabs and Little Arc windows. Import it into Dia (free) and Zen, then list exactly what arrived, what changed name and what vanished. After the cutoff this can no longer be checked.
- **Routing under conflict.** With two signed-in test accounts on the same site, check where a Slack or Mail link lands in each product in four cases:
  - the site is already open in the other context
  - the target profile is closed
  - the link is wrapped in a redirect
  - the click happens during app startup

  Products: Safari, Zen with containers, Dia Link Rules, the Wavebox Link Opening Engine, Velja and Raycast Prefer Existing Tabs.
- **Return paths.** In Wavebox Pro, check whether the Focus Mode "Missed" tab and Brainbox summary point back to the exact item. Check whether Dia's two-hour archive keeps a half-filled form. Check whether Little Zen tabs survive a restart after the 8 December fix.
- **Plan boundaries.** Confirm which separation features need Rambox Pro, Shift Advanced, Wavebox Pro or Raycast Pro, and what happens to sessions when a trial lapses. Also confirm Dia's current paid plan, which one HN user tied to the daily brief and another said had vanished from their account.
- **AI scope.** Test whether Raycast Blocked Websites, Wavebox per-Space MCP limits and Zen's session-local Integrations keep one client's data out of another client's AI request.
