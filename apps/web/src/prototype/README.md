# Snowblocks shell prototype

Run `just prototype` and open [the prototype](http://127.0.0.1:5173/prototype). It draws one shell over a synthetic workspace. The numbers stay fixed between rounds of feedback.

The shell borrows its layout from Discord. Blocks stand in a rail where Discord puts servers, and a block's pages fill the list where Discord puts channels. Home and Inbox are tiles at the top of that rail and scroll with it. Get started joins them above Home until the workspace is ready. They are pages of their own, with no page list. The title bar holds Back, Forward and tabs, with search beside Help. Discord's web app has no tabs, so those follow a browser.

## Decided

- The rail is one list of solid tiles. A block's name shows on hover. Drag a block onto another to make a folder.
- A block lists its pages one under another. A block may file some under a plain heading, as Leads does with Sources.
- The page list is always there. Drag its edge to resize it between a minimum and a maximum.
- Your account is a flat bar at the foot of the page list. It is part of the sidebar and has no card around it. On Home and Inbox, which have no page list, a settings cog and your avatar sit at the foot of the rail. The workspace switcher is Home's header.
- Home is one view in the middle of the page: a greeting, a search box, six small cards for what you opened last, then your blocks as icons with names, apart under a hairline. It has nothing under the greeting, no numbers and no activity, and no list of its own. The box's height and corners wait for the visual system.
- Search is one window with a preview beside the results. It opens in the same place from `⌘K`, the title bar and Home's box. It finds places and records, and it holds the commands that create a record. It does not hand a question to your agent.
- Get started is its own tile at the top of the rail, above Home, until the workspace is ready.
- Settings open in a window. A switch at the top moves between You, Workspace and Server, and each page is a stack of cards.
- A click on an external block selects it. A preference under Settings opens it straight away instead.
- Inbox is a list with a reading pane, with no tray in the title bar.
- On a phone, the page fills the screen and one drawer holds the navigation. In a block the drawer is the rail, the block's pages and your account. On Home and Inbox it is the rail alone, and the page stays in view beside it, blurred.

## Still open

Press `\` to open Tweaks. Each option says where it comes from.

| Question | Start here |
| --- | --- |
| What does the greeting say? | [A new line each visit](http://127.0.0.1:5173/prototype?at=home), [by time of day](http://127.0.0.1:5173/prototype?at=home&home-greeting=time), [always the same](http://127.0.0.1:5173/prototype?at=home&home-greeting=same) |
| How is the greeting set? | [Large](http://127.0.0.1:5173/prototype?at=home), [serif](http://127.0.0.1:5173/prototype?at=home&home-type=serif), [plain](http://127.0.0.1:5173/prototype?at=home&home-type=plain) |
| What does Home do with many blocks? | [Two rows, then More](http://127.0.0.1:5173/prototype?at=home&scenario=many), [one row, then More](http://127.0.0.1:5173/prototype?at=home&scenario=many&home-blocks-many=one), [every block](http://127.0.0.1:5173/prototype?at=home&scenario=many&home-blocks-many=all) |

The More tile says how many blocks are left and opens them in place. It carries the count of what the hidden blocks need from you. On a phone a row holds four blocks, so More shows in the everyday workspace too.

## Explore

- Drag a block in the rail to reorder it. Drop it onto another block to make a folder. Right-click a block for Move to, or a folder to name and colour it. In a short window, a pill at the edge of the rail counts the blocks that need you out of view.
- Hold `⌘` and click a block or a page to open it in a new tab. Press `⌘[` and `⌘]` to go back and forward.
- Click Home's search box or press `⌘K`. Type `hal` to see the preview, or `new deal` to reach the commands.
- Click the greeting to see the next line. Change Time of day in Tweaks to see the other pools.
- Press `⌘K` for search, `G H` for Home, `G I` for Inbox and `⌘,` for Settings. Press `⌥↑` and `⌥↓` to step through a block's pages, and `⌘⌥↑` and `⌘⌥↓` to step through blocks.
- Open a CRM record. Change how this record opens from its peek, or set a default for the current view from the view controls.
- Choose [First visit](http://127.0.0.1:5173/prototype?scenario=first), name the workspace and press Enter. You land on Get started. Add a block, skip the rest, then reopen Get started from workspace settings or the Help menu.
- Choose [Phone](http://127.0.0.1:5173/prototype?at=home&device=phone) and open the drawer from the top left. On Home it is the rail alone. Tap a block and its pages join it.
- Copy the URL to share a layout and location. Add `bare=1` to hide the prototype bar. Rail order, folders, preferences and checklist progress reset on reload.

External launches, invitations, imports and agent connections are simulated. The prototype uses no real account data. Keep it on `prototype/shell`.

## Check a change

With Vite running, run these commands from the repository root. Set `SNOWBLOCKS_WEB_PORT` if the server uses another port.

```sh
bun apps/web/prototype-smoke.ts
bun apps/web/prototype-shot.ts "at=home&scenario=many" /tmp/shell.png --size 1280x660
```

The browser renders the app in its own frame so device sizes affect dialogs and menus. The desktop host blocks frames and draws the app inline. Use `inline=1` to exercise that path on the web. In inline mode, dialogs use the full window.

## Change the shell

Register options in `tweaks.ts` and give each option a `hint` that says where it comes from. The shell lives in `shells/`: `rail.tsx` lays out the frame and the phone's drawer, `rail-tiles.tsx` draws the rail, `rail-list.tsx` the page list, `rail-chrome.tsx` the title bar and the account row, and `rail-model.ts` holds rail order, folders and page headings. Home's one view and its parts live in `pages/home-views.tsx`. Search lives in `shared/palette.tsx`. When a tweak is decided, delete the other options and the tweak with them. The shell renders `Content` from `shared/content.tsx` once. Use the actions in `nav.ts` for navigation. Keep sample data synthetic and use the local shadcn components and semantic theme tokens.
