# Snowblocks shell prototype

Run `just prototype` and open [the prototype](http://127.0.0.1:5173/prototype). It draws one shell over a synthetic workspace. The numbers stay fixed between rounds of feedback.

The shell borrows its layout from Discord. Blocks stand in a rail where Discord puts servers, and a block's pages fill the list where Discord puts channels. Home and Inbox are tiles at the top of that rail and scroll with it. They are pages of their own, with no page list. The title bar holds Back, Forward and tabs, with search beside Help. Discord's web app has no tabs, so those follow a browser.

## Decided

- The rail is one list of solid tiles. A block's name shows on hover. Drag a block onto another to make a folder.
- A block lists its pages one under another. A block may file some under a plain heading, as Leads does with Sources.
- The page list is always there. Drag its edge to resize it between a minimum and a maximum.
- Your account sits in a card under the pages. On Home and Inbox, which have no page list, it is an avatar at the foot of the rail. The workspace switcher is Home's header.
- Home is one view: a greeting, what you opened last and your blocks as small icons. It has no sentence about what needs you. The Inbox tile and the block icons carry those counts.
- A click on an external block selects it. A preference under Settings opens it straight away instead.
- Settings open in a window. Inbox is a list with a reading pane, with no tray in the title bar.
- On a phone, one drawer holds the rail, the pages and the account card. Pages have no tabs.

## Still open

Press `\` to open Tweaks. Each option says where it comes from. The Home group starts with whole pages to begin from.

| Question | Start here |
| --- | --- |
| What does Home open on? | [A greeting](http://127.0.0.1:5173/prototype?at=home), [the workspace](http://127.0.0.1:5173/prototype?at=home&home-hello=mark), [nothing](http://127.0.0.1:5173/prototype?at=home&home-hello=none) |
| What sits under the greeting? | [Nothing](http://127.0.0.1:5173/prototype?at=home), [the date](http://127.0.0.1:5173/prototype?at=home&home-line=date), [your agent](http://127.0.0.1:5173/prototype?at=home&home-line=agent), [a shortcut hint](http://127.0.0.1:5173/prototype?at=home&home-line=keys) |
| Does Home get a search field? | [No](http://127.0.0.1:5173/prototype?at=home), [with the recents](http://127.0.0.1:5173/prototype?at=home&home-search=on), [in place of them, as on Google's page](http://127.0.0.1:5173/prototype?at=home&home-hello=mark&home-search=on&home-recents=off&home-place=middle) |
| How are recents listed? | [Cards](http://127.0.0.1:5173/prototype?at=home), [rows](http://127.0.0.1:5173/prototype?at=home&home-recents=rows), [not at all](http://127.0.0.1:5173/prototype?at=home&home-recents=off&home-place=middle) |
| How do the blocks show on Home? | [Icons with names](http://127.0.0.1:5173/prototype?at=home), [icons only](http://127.0.0.1:5173/prototype?at=home&home-blocks=icons), [chips](http://127.0.0.1:5173/prototype?at=home&home-blocks=chips), [not at all](http://127.0.0.1:5173/prototype?at=home&home-blocks=off) |
| Where does the page sit? | [Near the top](http://127.0.0.1:5173/prototype?at=home), [in the middle](http://127.0.0.1:5173/prototype?at=home&home-place=middle) |
| Do numbers and activity belong on Home at all? | [Not on Home](http://127.0.0.1:5173/prototype?at=home), [behind tabs](http://127.0.0.1:5173/prototype?at=home&home-tabs=on) |
| Does Home get a list once an agent lives there? | [No list](http://127.0.0.1:5173/prototype?at=home&home-search=on), [agent sessions](http://127.0.0.1:5173/prototype?at=home&home-search=on&home-list=sessions) |
| Where does Get started live? | [Its own tile](http://127.0.0.1:5173/prototype?scenario=first), [on Home](http://127.0.0.1:5173/prototype?scenario=first&onboarding=home), [card above your account](http://127.0.0.1:5173/prototype?scenario=first&onboarding=widget), [guided steps first](http://127.0.0.1:5173/prototype?scenario=first&onboarding=steps) |
| What is ⌘K? | [One list](http://127.0.0.1:5173/prototype?at=b/crm/companies&o=palette), [quick switcher](http://127.0.0.1:5173/prototype?at=b/crm/companies&o=palette&palette=switcher), [tabs by kind](http://127.0.0.1:5173/prototype?at=b/crm/companies&o=palette&palette=tabs), [search with a preview](http://127.0.0.1:5173/prototype?at=b/crm/companies&o=palette&palette=preview), [commands for what is open](http://127.0.0.1:5173/prototype?at=b/crm/companies&peek=company:halden&o=palette&palette=context) |
| Can search hand a question to your agent? | [Not from here](http://127.0.0.1:5173/prototype?at=home&o=palette), [Tab hands it over](http://127.0.0.1:5173/prototype?at=home&o=palette&palette-ask=row) |
| Where does creating a record start? | [A command in ⌘K](http://127.0.0.1:5173/prototype?at=home&o=palette), [a button beside search](http://127.0.0.1:5173/prototype?at=home&quick-create=button) |

## Explore

- Drag a block in the rail to reorder it. Drop it onto another block to make a folder. Right-click a block for Move to, or a folder to name and colour it. In a short window, a pill at the edge of the rail counts the blocks that need you out of view.
- Hold `⌘` and click a block or a page to open it in a new tab. Press `⌘[` and `⌘]` to go back and forward.
- In the quick switcher, start with `*`, `#`, `@` or `!` to narrow to blocks, pages, records or workspaces. With commands for what is open, open a record, press `⌘K` and choose Change stage, then press `/` for search.
- On Home with a search field, type in the field. It opens `⌘K` with what you typed.
- Press `⌘K` for search, `G H` for Home, `G I` for Inbox and `⌘,` for Settings. Press `⌥↑` and `⌥↓` to step through a block's pages, and `⌘⌥↑` and `⌘⌥↓` to step through blocks.
- Open a CRM record. Change how this record opens from its peek, or set a default for the current view from the view controls.
- Choose [First visit](http://127.0.0.1:5173/prototype?scenario=first), name the workspace and press Enter. Add a block, skip onboarding, then reopen Get started from workspace settings or the Help menu.
- Choose [Phone](http://127.0.0.1:5173/prototype?at=b/crm/companies&device=phone) and open the drawer from the top left.
- Copy the URL to share a layout and location. Add `bare=1` to hide the prototype bar. Rail order, folders, preferences and checklist progress reset on reload.

External launches, invitations, imports and agent connections are simulated. The prototype uses no real account data. Keep it on `prototype/shell`.

## Check a change

With Vite running, run these commands from the repository root. Set `SNOWBLOCKS_WEB_PORT` if the server uses another port.

```sh
bun apps/web/prototype-smoke.ts
bun apps/web/prototype-shot.ts "at=home&home-search=on" /tmp/shell.png --size 1280x660
```

The browser renders the app in its own frame so device sizes affect dialogs and menus. The desktop host blocks frames and draws the app inline. Use `inline=1` to exercise that path on the web. In inline mode, dialogs use the full window.

## Change the shell

Register options in `tweaks.ts` and give each option a `hint` that says where it comes from. The shell lives in `shells/`: `rail.tsx` lays out the frame, `rail-tiles.tsx` draws the rail, `rail-list.tsx` the page list, `rail-chrome.tsx` the title bar and the account row, and `rail-model.ts` holds rail order, folders and page headings. Home's one view and its parts live in `pages/home-views.tsx`. The forms of ⌘K live in `shared/palette.tsx`. When a tweak is decided, delete the other options and the tweak with them. The shell renders `Content` from `shared/content.tsx` once. Use the actions in `nav.ts` for navigation. Keep sample data synthetic and use the local shadcn components and semantic theme tokens.
