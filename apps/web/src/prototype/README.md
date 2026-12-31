# Snowblocks shell prototype

Run `just prototype` and open [the prototype](http://127.0.0.1:5173/prototype). It draws one shell over a synthetic workspace: the live app, plus the features we plan next. The shell is decided, and so are the windows in which blocks and apps are chosen. Neither has options left to switch. The design system is called Station, and it is decided too. Open [the design page](http://127.0.0.1:5173/design) to see every token and part, and read [DESIGN.md](../../../../DESIGN.md) for the rules.

Blocks stand in a rail at the left, and the open block's pages fill the list beside it. Home, Inbox and CRM stay at the top of the rail. The other blocks scroll between CRM and your account. Get started sits above Home until the workspace is ready. Home and Inbox have no page list. The title bar holds Back, Forward and search, then the tabs, with the address and Help at the right.

## Block icons

Open [all nine blocks beside external apps](http://127.0.0.1:5173/prototype?scenario=suite) or choose **All nine + apps** in States. The [original comparison](https://github.com/Artheon-AI/snowblocks/commit/2a33bda741f69ddfb2a6b1b9fac34a42d09ed9ca) preserves all 42 sets.

- The [marks](../assets/marks) are filled silhouettes with transparent cutouts. A white sign fills 60% of a solid Station tile with the standard corners and raised edge. Tabs and small rows keep the plate.
- Home, Inbox and Settings use filled signs. CRM stays below Inbox on a plain button and uses its blue plate elsewhere. Leads uses the search glass, Automations the repeat arrows and Outreach the envelope. Content uses the pen, Knowledge the open book and Projects the checklist.
- Booking uses the calendar with a single date cutout. Advertising uses the megaphone. Press **0** to see how they look in the other theme.

## The live app and what comes next

What exists on `main` looks, reads and behaves the same here. When the live app changes, change the prototype too. The live app wins, unless a decision here is newer and the app has not caught up. Vocabulary follows the glossary, and the roles are Owner, Admin, Editor and Viewer.

These parts are only here:

- Native blocks with their pages and records, the Inbox, automations and plugins.
- The window behind the plus, with native blocks, known apps and custom blocks. The live app adds a block by its web address, which is "Add your own app" here.
- Personal blocks, and taking a block off your own rail.
- In Get started, the steps for your blocks, your apps, your agent and your data.
- The tweak "Settings and Get started" is on Next, which shows only what the workspace polish builds: name and photo, workspace picture, connected agents, administrators, the version with its update, and Snowblocks on this machine. "Later too" adds the pages and steps that wait for the native blocks or V2. The rules for joining, Move to a server, a code at sign-in and Google wait too.
- Records, filters and commands that create a record, in search.

These decisions are newer than the live app:

- The first screen asks where Snowblocks should run, and a server is claimed with its setup link.
- Snowblocks on this machine can move to a server.
- An external block is a link and nothing more. Snowblocks does not connect to the app, and the groups that Settings once shared with everyone are gone.
- The desktop app creates accounts, signs in, joins and sets passwords in its own window.

## Design system

Station takes its look from a polar research station: matte steel, off-white and matte black, coloured equipment, one signal colour. It is minimal, with no pattern or texture, and it comes in light and dark. Press `0` to flip the theme and `\` to open the panel.

- **Surfaces.** The rail and the title bar sit on the window. The sheet is one surface set into it, and it holds a block's page list and the page. Hover, selected and pressed are washes of a single ink over whatever is underneath, so they hold on every surface in both themes.
- **Look.** Default and Compact are a person's choice for the device, under Settings, Account. Compact takes back blank space, makes logos and tiles a step smaller, and keeps type, icons and colour. A phone always gets Default. Each look is one list of tokens in section 6b of `theme.css`. DESIGN.md has the rule for a new screen.
- **Type.** IBM Plex Sans, with IBM Plex Mono for figures and keys.
- **Shape.** Crisp corners, compact rows, ruled tables. The main button is ink.
- **Palette.** Nine colours: red, orange, amber, green, teal, blue, violet, pink and slate. Each has three strengths of the same hue. As paint it fills a block tile under a white glyph. As a mark it is a dot, a meter or a line. As ink it is small text. Marks and ink are held to a lightness that reads on every surface.
- **Attention.** The palette's orange marks what needs you: unread dots, counts, what is waiting. A count is a white number on that orange, deepened just enough to carry it, in both themes.
- **Motion.** Fills change at once on hover, a press shrinks a control slightly, and windows and menus open quickly. The system's reduced-motion setting turns the rest off.

- `theme.css` holds every token, in sections: motion, surfaces, palette, derived tokens, type, shape, density, block tiles, tabs. Components use the names it gives Tailwind, such as `surface-panel`, `surface-pop`, `bg-wash`, `border-hair`, `text-faint`, `bg-acc-fill` and `type-display`.
- `fonts.ts` loads the typefaces.
- `design/` is the design page at `/design`. It draws from `theme.css` and the same components, with the loading, empty and failed states. Two switches at its top pick the look and the theme for the whole page, and both are in its address. Add a part there when a second screen needs it.
- A block's colour comes from `paletteProps` in `shared/identity.tsx`, which gives the block the palette colour nearest its hue.

## Decided

- The rail is one list of tiles. A block's name shows on hover. Drag a block below CRM to reorder it: the rail holds still and a line shows where it would land. Drag it onto the middle of another to make a folder.
- A block lists its pages one under another. A block may file some under a plain heading, as Leads does with Sources. The list holds pages only. Nothing in it links to the Inbox.
- The page list is always there. Drag its edge to resize it between a minimum and a maximum.
- Tabs stand in the title bar and line up with nothing under them. The open tab is a chip of the sheet's surface. A tab at rest is an icon and a name, and every tab is the same width until there are too many to fit.
- The title bar is the same in the browser and the desktop app. In the desktop app the window's own buttons come first in it, and the rail starts under the bar in both.
- Your account sits at the foot of the rail in every view: a settings cog above your avatar. The avatar opens the account menu, which has no settings entry because the cog opens them. Nothing sits under a block's page list. The workspace switcher is Home's header, and the account menu holds it too.
- Home is one view in the middle of the page: "Welcome back" and your username, a search box, and six small cards for what you opened last. The greeting is the same on every visit. Home has no blocks, numbers or activity of its own. The rail beside it lists the blocks.
- Search is one window with a preview beside the results. It opens in the same place from `⌘K`, the title bar and Home's box. It finds places and records, and it holds the commands that create a record. It does not hand a question to your agent. Inside the CRM it looks in the CRM first, and Backspace in the empty field looks everywhere. Tab lists what can be done to the marked record.
- The address is a globe beside Help in the title bar, in every view. Its menu copies your own domain and the server's IP address. Administrators also reach the address settings from it. A phone has no title bar, so its account menu holds the address.
- The first screen asks where Snowblocks should run: on a server, which it recommends, on this machine, or somewhere it already runs.
- A server is open to others from the start. It starts at its IP address. Your own domain is set in one place, Settings, and the third step of Get started leads there. The IP address keeps working.
- Snowblocks on this machine opens only there, and nothing offers to change that. Move to a server, under Address in the instance's settings, takes the setup link of the new server and brings the data and accounts along.
- `snowblocks login` prints a link and a code. The link opens a page that shows the same code, says what the terminal will be able to do and asks. Opening it allows nothing.
- You create an account, sign in, join and set a new password inside the desktop app. Only an outside sign-in such as Google opens the browser, and then returns.
- Snowblocks sends no email. An administrator makes a password link or an invitation link and hands it over.
- Settings show a name, a value and a control, as the real app does. A line of explanation stays only for a consequence nobody could guess.
- Get started is its own tile at the top of the rail, above Home, until the workspace is ready.
- Get started asks before it goes away, and Help brings it back. Only the Owner and Admins see it.
- Help is a place with a list of its own pages: Getting around, Keyboard shortcuts and What's new.
- An external block opens outside Snowblocks. Nothing connects to it, shows a status for it or searches in it. Your agent sees which app you use for a job, and works there through that app's own MCP server if it has one.
- The Owner and Admins add, edit and remove workspace blocks. A new one lands at the end of everyone's rail.
- CRM is permanent. Anyone can take any other workspace block off their own rail. It stays off until they add it back with the plus, and search and links still open it. Removing it from the workspace is another action, with a question.
- Everyone can add an external block for themselves. A person in the corner of its tile marks it. The Owner and Admins choose Everyone or Just me, and can later share a personal block of their own. There is no way back.
- The plus in the rail is there for every role, after the last block and scrolling with them. Its window ticks as many things as someone likes, and one button at the foot adds them and closes it. Cancel, Escape and the close button add nothing.
- The Owner and Admins get three tabs in that window: Snowblocks, External and Custom. Each tab is confirmed for itself. Going to another tab with something ticked asks first: adding goes on to that tab, and Cancel stays with the ticks as they were. External and Custom have a search of their own. What someone took off their rail stands above the tabs, and only when there is something. An Editor and a Viewer see that and the apps, for themselves and without tabs.
- A native block exists once in a workspace. The Snowblocks tab always lists all nine, and those that are there have a check and do nothing. The window opens on this tab while one is missing or off the rail, and on External afterwards.
- The list of apps is a set of shortcuts for making a link, so a workspace can have an app more than once. An app that is there has a check and can still be pressed. That opens the form with everything filled in, and asks for a name that differs from the others. The new one is then ticked at the end of the list. An app that someone has for themselves counts as there, so adding it for everyone makes another. Share gives everyone the one they have.
- Custom lists this workspace's own blocks and those of the community, and adds one from the link of its repository. It is a sketch, to be explored later.
- There is one window at a time, in the middle of the app. Whatever needs a form shows it in the place of the list, with a Back arrow that returns to the same tab, search, place and ticks. Escape and the close button close all of it. Only the question about ticks stands over its window. A window opened from Settings takes its place, and closing it leads back.
- A block added from the list has the app's logo, and keeps it under another name or address. The logo is the first choice under Icon. Whoever picks another picture also picks its colour, and can return to the logo.
- Get started has two windows of its own. Choose your blocks includes CRM and starts with all eight optional blocks ticked, and Add the apps you use has nothing ticked. In both, the button counts what it will add. Apps are for everyone or just for whoever adds them, as behind the plus.
- Blocks and apps are browsed as a grid of logos, six in a row, in all three windows. The nine native blocks are a row of six for finding and winning customers, then a row of three for the work inside the company. On a phone, blocks stand three in a row and apps four. A logo has its name under it and nothing more. A search for a job, such as CRM, still finds its apps.
- A personal block for an app and a workspace block for the same app stand side by side. Adding one never takes the other away.
- Reset your rail gives the rail a new member gets. Blocks taken off come back, folders go, and personal blocks stay at the end.
- "Add your own app" is always where apps are listed. A search that finds nothing offers it with the name filled in.
- An app whose address differs per customer asks for the missing part and shows the whole address.
- Settings, Workspace, Blocks lists what the workspace has. Folders are personal.
- A change that was refused, or whose outcome nobody knows, is told in the corner and stays until it is dealt with. When the connection is lost, a line under the page header says that the page may be out of date.
- Settings open in a window. A switch at the top moves between You, Workspace and Snowblocks instance, and each page is a stack of cards. The server is the backend as a whole. An instance is one deployment of it on some machine.
- A native block has settings for the whole workspace. They are one more tab in Settings, which carries the name of a block and lists the others when it is pressed. Settings always open at your account. That tab then holds the block you came from: Leads from Leads, and CRM from Home, Inbox and the CRM. The live app has only the CRM so far, so its tab needs no list until a second native block comes. The Owner and Admins change them. An Editor and a Viewer see them locked. The rows in `pages/settings-blocks.tsx` are samples.
- A click on an external block selects it. A preference under Settings opens it straight away instead.
- Inbox is a list with a reading pane, with no tray in the title bar. Its filters are All, Unread and one Source menu. On a phone the list fills the screen, and an open item gets one header with Back and a stepper.
- On a phone, the page fills the screen and one drawer holds the navigation. In a block the drawer is the rail, with your account at its foot, and the block's pages. On Home and Inbox it is the rail alone. The page stays in view beside it, blurred. Open tabs are behind a button in the header.

## The CRM

The CRM is the one block that works for real in memory. It lives in `blocks/crm/` and keeps one store, so a change shows in the tables, the board, the record, search, Home and the counts at once. Reloading starts over.

- `model.ts` has the types, the store and every action. All of them go through `commit`, which names who did it, can be undone and refuses a Viewer. `schema.ts` lists the fields and the ready-made views, `derive.ts` works out what follows from the data, and `dates.ts` fixes today at 16 December 2026.
- `seed/` holds the invented data. `bridge.ts` hands records and page counts to the shell. These files never import from `data.ts`, which reads them.
- `fields.tsx` shows and edits every type of value, `values.ts` compares, filters and sums it, and `pickers.tsx` chooses it. A new type of field starts there.
- `table.tsx` and `board.tsx` are the only table and board. `records-page.tsx` puts views, filters and ticked rows around them.
- A table draws only the rows in sight, from `use-window.ts`. Rows keep their place while somebody edits, from `hold.ts`, until "Update rows" is pressed. On the name, letters are commands, and on a value they are what is typed. [A table of 5,000 companies](http://127.0.0.1:5173/prototype?at=b/crm/companies&crmData=large) has no option in the panel.
- The saved views are tabs over the table. The open tab has its menu under its name, and every tab has it on a right-click. Drag a tab to move it for everyone, or press Shift and an arrow. A lock marks a view that only you see, and a dot one with changes you have not saved.
- A filter is a chip that reads as a sentence, "Expected close is next month". Its field, its condition and its value are pressed one by one, and each opens one short list. A new filter goes from the field straight to the value. `filters.tsx` draws the chips, `filter-value.tsx` has the list for each kind of field, and `filter-ask.ts` has the words, the conditions and what a typed date means, without anything drawn.
- "Empty" is the last line of the values, and counts beside a value as "or empty". "Or something else", at the end of the conditions, makes a chip of several. An unfinished filter asks for nothing, does not count as a change of the view, and goes when its last open list closes. One that asked something before keeps that question until the new value is chosen. A date that is never ahead, such as "Created", has `behind` in `schema.ts` and offers no "next month".
- A name opens the page of its record, wherever it stands, and Enter does the same. `openRecord` in `nav.ts` is the one way there. The icon on a row or a card, Space and "Open beside" open the side view instead, and so does the app after it added or merged something. The arrows, `J`, `K` and the icon of another row change what the side view shows. A step takes the place of the one before in the history, so Back leads to the list in one press.
- `header.tsx` says "13 of 19 in Pipeline" and steps through that list, which `trail.ts` keeps. The table, the board and `leaveTrail` in `blocks/kit.tsx` leave their order there.
- Escape and Back find a page as it was left. Whatever scrolls names itself with `data-keep`, and what else a page wants back, such as its ticks, it keeps with `useHeldState` from `state.ts`.
- `open-items.tsx` is the start of every menu of a record: Open, Open in new tab and Open beside. `shared/beside-button.tsx` is the icon.
- A list has stages and fields of its own, which `table-head.tsx` puts under "Only in this list". A view only looks at records, a list holds them, and leaving a list deletes nothing.
- `duplicates.ts` says when two records are one, for creating, pasting, importing and merging. `import/read.ts` plans an import before anything changes, and the whole import is one commit.
- `many.ts` is for what a contact has several of: email addresses, phone numbers and companies. The main one stands in the field every table shows, and the full list beside it only when there are more. `record/several.tsx` draws the others under it. Search, import, duplicates and the menu of a recipient look at all of them.
- Only an email address, a profile or a website says that two records are the same. A name or a phone number shows as "Might be the same" and makes a new record, unless somebody chooses otherwise in `import/same.tsx`.
- An amount may have a currency of its own. `price` in `schema.ts` shows it in that, and `ours` turns it into the workspace's, in which everything is added up. The rates are in `connect/currencies.tsx`, and that of a deal is fixed once it is won or lost.
- A won deal with a monthly amount gets the task "Renew: …" a month before it ends, from `settle` in `model.ts`. A renewal is a type of deal, and the view "Renewals" shows them.
- The trash keeps records, lists, notes, tasks and files for 30 days. "Erase now" takes a record out everywhere. A merge goes back from its toast or from the history, until somebody changes the record.
- `actions.ts` has what a page may do, with the toast that follows. A window opens with `openWindow("lost", { refs })` and is listed in `windows/index.tsx`.
- `crmView` and `crmTab` in the address name the open view and tab. The `crm…` tweaks show in the panel while the CRM is open, with buttons that lead to the start of its longer moments, from `connect/moments.ts`.
- A deal changes stage only through `moveDeals`. It asks why for Lost, celebrates Won and can be undone. The order of the cards in a column is `rank`, and any other sort switches it off.
- `StepInput` reads "Send proposal, Friday" wherever a next step is typed. `finish` asks for the next one where the last was ticked, on the card or on the record.
- `record/index.tsx` draws a record as a page, in the side view and on a phone. On a page its details stand at the right. The side view and any narrow place have one column, and the details are a tab. `record/tab-row.tsx` puts the tabs that do not fit behind "4 more".
- `record/timeline.ts` puts mail, meetings, notes, tasks and changes in one order and folds long runs. `record/field-history.tsx` is the menu of one value: who filled it in, what it was, and the way back.
- `rich-editor.tsx` is the one place to write a note or an email. It saves light Markdown, and a mention is a link to its record. `when.ts` finds the day and the record in a typed line.
- Tasks are ticked with `X`, moved together, and gone through one after another with their record in `walk.tsx`.
- `results-data.ts` counts and `results.tsx` draws. Each number opens Deals with the filters that give the same number, so a new figure needs a link to its deals. With wins in fewer than three months it lists them instead of drawing a chart.

- `connect/store.ts` holds one list of connections and the company's Google app. A connection is made once, stays "Only you" until it is shared, and every block and automation chooses from the list with `AccountSelect` in `connect/parts.tsx`. The apps as cards and the accounts of each are in `connect/pages.tsx`, what a block uses is the last page of its settings, in `connect/block-page.tsx`, and an automation chooses in `connect/tools.tsx`. `connect/catalog.ts` has the apps and what each can be asked for. A block that needs more from a connection asks for that part alone, in `MoreWindow`. The first reading of a mailbox really adds contacts, companies, mail and meetings.
- `connect/leads.ts` is where a lead, a reply or a guest meets a contact. They stay two records with a link, and a deal is only made when somebody asks for one. Several ticked leads go in together, as one change.
- Mark what only an Editor may do with `data-changes`, and a value nobody may press with `data-fixed`. `theme.css` hides the first from a Viewer and holds the second still, and `looksOnly` in `nav.ts` is for keys and menus.
- `useLinked` in `nav.ts` says whether the workspace has another block. Ask it before you point to one.
- What an agent does for one request carries the same `run`. `connect/runs.ts` counts it, the table marks its cells, and `undoRun` takes all of it back except what somebody changed afterwards.
- `connect/inbox.ts` puts into the Inbox what the CRM needs from you: a lost permission, a colleague who asks to read a conversation, and today's tasks in one line.

To work on several parts at once, stay in your own files:

| Part | Files |
| --- | --- |
| Deals and Results | `deals.tsx`, `deals-board.tsx`, `board.tsx`, `drag.ts`, `deal-card.tsx`, `card-fields.tsx`, `quick-deal.tsx`, `new-deal.ts`, `step-input.tsx`, `who-field.tsx`, `value-fields.tsx`, `money.ts`, `won.tsx`, `deals-settings.tsx`, `results.tsx`, `results-data.ts`, `windows/{deal,lost,pipeline}.tsx`, `record/stages.tsx`, `seed/deals.ts` |
| Record page, Tasks, Notes | the rest of `record/`, `tasks.tsx`, `task-line.tsx`, `walk.tsx`, `when.ts`, `notes.tsx`, `note-paper.tsx`, `rich-editor.tsx`, `rich-text.ts`, `about-picker.tsx`, `windows/quick.tsx`, `agent.ts`, `seed/stories.ts` |
| Tables, views, lists, import | `companies.tsx`, `contacts.tsx`, `list.tsx`, `list-templates.ts`, `records-page.tsx`, `record-card.tsx`, `open-items.tsx`, `page-more.tsx`, `table.tsx`, `table-head.tsx`, `table-lines.tsx`, `add-line.tsx`, `row-menu.tsx`, `use-window.ts`, `hold.ts`, `grouping.tsx`, `views.tsx`, `view-actions.tsx`, `view-state.ts`, `segments.tsx`, `filters.tsx`, `filter-value.tsx`, `filter-ask.ts`, `field-list.tsx`, `field-form.tsx`, `fields-settings.tsx`, `options-editor.tsx`, `query.ts`, `bulk.tsx`, `duplicates.ts`, `naming.ts`, `lines.ts`, `import/`, `windows/{add-to-list,create,duplicates,lists,merge,paste,trash,view}.tsx`, `form.tsx`, `seed/lists.ts` |
| Connections, settings, search, first run | `connect/`, `empty.tsx`, `header.tsx`, `page-list.tsx`, `keys.ts`, `bridge.ts` |

Shared by all are `model.ts`, `schema.ts`, `derive.ts`, `fields.tsx`, `values.ts`, `pickers.tsx`, `marks.tsx`, `actions.ts`, `windows/index.tsx`, `tweaks.ts` and `data.ts`. Add to them in small edits, and leave what is there as it is.

## Ways in

[Open the app for the first time](http://127.0.0.1:5173/prototype?o=entry/where&host=app&domain=ip), [sign in](http://127.0.0.1:5173/prototype?o=entry/signin&host=app), [join with an invitation](http://127.0.0.1:5173/prototype?o=entry/join&host=app) and [set a new password](http://127.0.0.1:5173/prototype?o=entry/reset&host=app). Every other step and dead end has an address of the same form, such as [a spent invitation](http://127.0.0.1:5173/prototype?o=entry/join-used), [connections](http://127.0.0.1:5173/prototype?o=entry/connections&host=app), [no workspaces yet](http://127.0.0.1:5173/prototype?o=entry/no-workspaces) and [an app that is too old](http://127.0.0.1:5173/prototype?o=entry/app-too-old&host=app). `prototype-smoke.ts` lists them all. Add `login=code` or `login=google` for what an administrator can turn on. `just prototype-desktop` shows the prototype in the real desktop window.

The workspace polish: [allow an agent](http://127.0.0.1:5173/prototype?o=entry/agent), [allow a cloud agent](http://127.0.0.1:5173/prototype?o=entry/agent-web), [connected agents](http://127.0.0.1:5173/prototype?set=you/agents), [an update](http://127.0.0.1:5173/prototype?set=instance/version&version=new), [an update that failed](http://127.0.0.1:5173/prototype?set=instance/version&version=failed), [an update with Docker Compose](http://127.0.0.1:5173/prototype?set=instance/version&version=docker), [accounts and administrators](http://127.0.0.1:5173/prototype?set=instance/overview) and [Snowblocks on this machine](http://127.0.0.1:5173/prototype?set=instance/overview&domain=local&host=app).

See also [the address of Snowblocks on this machine](http://127.0.0.1:5173/prototype?set=instance/overview&domain=local), [move to a server](http://127.0.0.1:5173/prototype?o=move-server&domain=local) and [allow the command line](http://127.0.0.1:5173/prototype?o=entry/command-line).

## Look at other states

Press `\` or choose States in the bar to open the panel. It lists what to look at.

- Workspace: [six months in](http://127.0.0.1:5173/prototype?at=home), [native blocks only](http://127.0.0.1:5173/prototype?scenario=native), [CRM and external tools](http://127.0.0.1:5173/prototype?scenario=external), [one block](http://127.0.0.1:5173/prototype?scenario=one), [first visit](http://127.0.0.1:5173/prototype?scenario=first&domain=ip).
- Blocks: the plus as an Admin with [native blocks](http://127.0.0.1:5173/prototype?at=home&role=admin&rail=off&o=add/native), [apps](http://127.0.0.1:5173/prototype?at=home&role=admin&o=add/external) and [custom blocks](http://127.0.0.1:5173/prototype?at=home&role=admin&o=add/custom), [the plus as an Editor](http://127.0.0.1:5173/prototype?at=home&role=editor&rail=off&o=add), [one taken off the rail](http://127.0.0.1:5173/prototype?at=home&rail=off), [a personal one](http://127.0.0.1:5173/prototype?at=b/my-gmail&rail=own), [sharing it](http://127.0.0.1:5173/prototype?at=home&rail=own&o=share-block:my-gmail), [your own Gmail beside everyone's](http://127.0.0.1:5173/prototype?at=b/my-gmail&rail=twice), [your own app](http://127.0.0.1:5173/prototype?at=home&o=add/own), [an address that differs per customer](http://127.0.0.1:5173/prototype?at=home&o=add/app:n8n), [an app once more](http://127.0.0.1:5173/prototype?at=home&o=add/app:notion), [a block from a repository](http://127.0.0.1:5173/prototype?at=home&o=add/repository), [a search that finds nothing](http://127.0.0.1:5173/prototype?at=home&o=add:Ledgerly) and [the list in Settings](http://127.0.0.1:5173/prototype?set=workspace/blocks).
- Look: [Default](http://127.0.0.1:5173/prototype?at=b/crm/companies) and [Compact](http://127.0.0.1:5173/prototype?at=b/crm/companies&look=compact). It is the same choice as in Settings, and both show what the other set.
- Address: [your own domain](http://127.0.0.1:5173/prototype?at=home), [the IP address](http://127.0.0.1:5173/prototype?at=home&domain=ip), [this machine](http://127.0.0.1:5173/prototype?at=home&domain=local) and [what a Viewer sees](http://127.0.0.1:5173/prototype?at=home&domain=ip&role=viewer).
- Role: [Owner](http://127.0.0.1:5173/prototype?set=workspace/general), [Admin](http://127.0.0.1:5173/prototype?set=workspace/general&role=admin), [Editor](http://127.0.0.1:5173/prototype?set=workspace/general&role=editor), [Viewer](http://127.0.0.1:5173/prototype?set=workspace/general&role=viewer) and [the new Owner after a transfer](http://127.0.0.1:5173/prototype?at=home&role=handed).
- Notices: [a change was refused](http://127.0.0.1:5173/prototype?notice=refused), [nobody knows if it was saved](http://127.0.0.1:5173/prototype?notice=unknown), [the rail was not saved](http://127.0.0.1:5173/prototype?notice=rail), [the server was restored from a backup](http://127.0.0.1:5173/prototype?notice=restored) and [the server is older than the app](http://127.0.0.1:5173/prototype?notice=old).
- [A lost connection](http://127.0.0.1:5173/prototype?conn=lost).
- [The desktop app's window](http://127.0.0.1:5173/prototype?host=app), with the window's buttons at the start of the title bar.
- Device and theme sit in the bar at the bottom: [phone](http://127.0.0.1:5173/prototype?at=home&device=phone), [tablet](http://127.0.0.1:5173/prototype?at=home&device=tablet), [dark](http://127.0.0.1:5173/prototype?at=home&theme=dark).
- Journeys start from the same panel.

## Explore

- Drag a block in the rail to reorder it. Drop it onto another block to make a folder. Press Escape, or let go away from the rail, to put it back. Right-click a block for Move to, or a folder to name and colour it. In a short window, a pill at the edge of the rail counts the blocks that need you out of view.
- Hold `⌘` and click a block or a page to open it in a new tab. A record opens in one the same way, or from its right-click menu. Press `⌘[` and `⌘]` to go back and forward.
- Click Home's search box or press `⌘K`. Type `hal` to see the preview, or `new deal` to reach the commands.
- Press `⌘K` for search, `G H` for Home, `G I` for Inbox and `⌘,` for Settings. Press `⌥↑` and `⌥↓` to step through a block's pages, and `⌘⌥↑` and `⌘⌥↓` to step through blocks.
- Click a company for its page, step to the next with `J` and press Escape to be back in the list. Point at a row or a card and press the icon to read it beside the list instead. Drag the edge of the side view to make it wider, and double-click the edge for its normal width. A phone always opens the page.
- Press `/` in [Deals](http://127.0.0.1:5173/prototype?at=b/crm/deals&crmView=deals-open), choose Expected close and type `45`, `next q` or `before 20 jan`. Press the arrows on a filter to reach its parts, Enter to change one and Backspace to remove it.
- Choose [First visit](http://127.0.0.1:5173/prototype?scenario=first&domain=ip), name the workspace and press Enter. You land on Get started. Choose your blocks, add a few apps, skip the rest, then open Get started again from Help.
- Choose [Phone](http://127.0.0.1:5173/prototype?at=home&device=phone) and open the drawer from the top left. On Home it is the rail alone. Tap a block and its pages join it. Open the [Inbox on a phone](http://127.0.0.1:5173/prototype?at=inbox&device=phone), filter by source and open an item.
- Copy the URL to share a layout and location. Add `bare=1` to hide the prototype bar. Rail order, folders, preferences and checklist progress reset on reload.

External launches, invitations, imports and agent connections are simulated. The prototype uses no real account data. Keep it on `prototype/shell`.

## Check a change

With Vite running, run these commands from the repository root. Set `SNOWBLOCKS_WEB_PORT` if the server uses another port.

```sh
bun apps/web/prototype-smoke.ts --part 1/2 & bun apps/web/prototype-smoke.ts --part 2/2 & wait
bun apps/web/prototype-shot.ts "at=inbox&device=phone" /tmp/shell.png --size 1280x660
bun apps/web/prototype-shot.ts "at=home&theme=dark" /tmp/home.png --app --scale 2
```

The first command walks every state and journey and loads the design page in both themes and both looks. `--app` captures the app without the prototype bar, and `--scale 2` gives a sharp close look.

The browser renders the app in its own frame so device sizes affect dialogs and menus. The desktop host blocks frames and draws the app inline. Use `inline=1` to exercise that path on the web. In inline mode, dialogs use the full window.

## Change the shell

The shell lives in `shells/`: `rail.tsx` lays out the frame and the phone's drawer, `rail-tiles.tsx` draws the rail, `rail-drag.tsx` moves its tiles, `rail-list.tsx` the page list, `rail-chrome.tsx` the title bar and the account, and `rail-model.ts` holds rail order, folders and page headings. Home lives in `pages/home.tsx`, the Inbox in `pages/inbox.tsx`, search in `shared/palette.tsx` and notices in `shared/notices.tsx`. The screens before the shell are `pages/entry*.tsx`, the settings pages `pages/settings*.tsx`, and the forms and questions about one block `pages/block-forms.tsx`. The known apps are in `apps.ts` and their logos in `logos/`, with the source of each. The window behind the plus is `pages/add-window.tsx`, `pages/adding.tsx` holds what it offers and `pages/choose-blocks.tsx` the two windows of Get started. All three are drawn with `pages/shelf.tsx`, which holds the window, the grid, the tiles, their marks and the Back arrow. The line about each kind of block is in `shared/about-apps.tsx` and `shared/about-blocks.ts`. Forms and questions share the windows in `shared/form-window.tsx`. The shell renders `Content` from `shared/content.tsx` once. Use the actions in `nav.ts` for navigation. Keep sample data synthetic and use the local shadcn components and the theme's tokens. Write no colour, radius or shadow by hand in a component, and never ask which look is on: read a token.

`tweaks.ts` holds the states above and mirrors each one to the URL. An open question gets a group of its own, and once it is decided, the other options and the tweak are deleted. Theme and look are choices the product keeps.
