# Snowblocks shell prototype

Run `just prototype` and open [the prototype](http://127.0.0.1:5173/prototype). It draws one shell over a synthetic workspace. The shell is decided: this is the finished prototype, with no design options left to switch. The visual language is not decided. Colours, type, corner radii and the block icons are plain shadcn defaults and wait for the visual system.

The shell borrows its layout from Discord. Blocks stand in a rail where Discord puts servers, and a block's pages fill the list where Discord puts channels. Home and Inbox are tiles at the top of that rail and scroll with it. Get started joins them above Home until the workspace is ready. They are pages of their own, with no page list. The title bar holds Back, Forward and tabs, with search beside Help. Discord's web app has no tabs, so those follow a browser.

## Decided

- The rail is one list of solid tiles. A block's name shows on hover. Drag a block onto another to make a folder.
- A block lists its pages one under another. A block may file some under a plain heading, as Leads does with Sources. The list holds pages only. Nothing in it links to the Inbox.
- The page list is always there. Drag its edge to resize it between a minimum and a maximum.
- Your account sits at the foot of the rail in every view: a settings cog above your avatar. The avatar opens the account menu, which has no settings entry because the cog opens them. Nothing sits under a block's page list. The workspace switcher is Home's header.
- Home is one view in the middle of the page: "Welcome back" and your first name, a search box, and six small cards for what you opened last. The greeting is the same on every visit. Home has no blocks, numbers or activity of its own. The rail beside it lists the blocks.
- Search is one window with a preview beside the results. It opens in the same place from `⌘K`, the title bar and Home's box. It finds places and records, and it holds the commands that create a record. It does not hand a question to your agent.
- Get started is its own tile at the top of the rail, above Home, until the workspace is ready.
- Settings open in a window. A switch at the top moves between You, Workspace and Snowblocks instance, and each page is a stack of cards. The server is the backend as a whole. An instance is one deployment of it on some machine.
- A click on an external block selects it. A preference under Settings opens it straight away instead.
- Inbox is a list with a reading pane, with no tray in the title bar. Its filters are All, Unread and one Source menu. On a phone the list fills the screen, and an open item gets one header with Back and a stepper.
- On a phone, the page fills the screen and one drawer holds the navigation. In a block the drawer is the rail, with your account at its foot, and the block's pages. On Home and Inbox it is the rail alone, and the page stays in view beside it, blurred.

## Look at other states

Press `\` to open States. It changes what there is to look at and nothing about the design.

- Workspace: [six months in](http://127.0.0.1:5173/prototype?at=home), [native blocks only](http://127.0.0.1:5173/prototype?scenario=native), [external tools only](http://127.0.0.1:5173/prototype?scenario=external), [one block](http://127.0.0.1:5173/prototype?scenario=one), [first visit](http://127.0.0.1:5173/prototype?scenario=first).
- [A lost connection](http://127.0.0.1:5173/prototype?conn=lost).
- Device and theme sit in the bar at the bottom: [phone](http://127.0.0.1:5173/prototype?at=home&device=phone), [tablet](http://127.0.0.1:5173/prototype?at=home&device=tablet), [dark](http://127.0.0.1:5173/prototype?at=home&theme=dark).
- Six journeys start from the same panel.

## Explore

- Drag a block in the rail to reorder it. Drop it onto another block to make a folder. Right-click a block for Move to, or a folder to name and colour it. In a short window, a pill at the edge of the rail counts the blocks that need you out of view.
- Hold `⌘` and click a block or a page to open it in a new tab. Press `⌘[` and `⌘]` to go back and forward.
- Click Home's search box or press `⌘K`. Type `hal` to see the preview, or `new deal` to reach the commands.
- Press `⌘K` for search, `G H` for Home, `G I` for Inbox and `⌘,` for Settings. Press `⌥↑` and `⌥↓` to step through a block's pages, and `⌘⌥↑` and `⌘⌥↓` to step through blocks.
- Open a CRM record. Change how this record opens from its peek, or set a default for the current view from the view controls.
- Choose [First visit](http://127.0.0.1:5173/prototype?scenario=first), name the workspace and press Enter. You land on Get started. Add a block, skip the rest, then reopen Get started from workspace settings or the Help menu.
- Choose [Phone](http://127.0.0.1:5173/prototype?at=home&device=phone) and open the drawer from the top left. On Home it is the rail alone. Tap a block and its pages join it. Open the [Inbox on a phone](http://127.0.0.1:5173/prototype?at=inbox&device=phone), filter by source and open an item.
- Copy the URL to share a layout and location. Add `bare=1` to hide the prototype bar. Rail order, folders, preferences and checklist progress reset on reload.

External launches, invitations, imports and agent connections are simulated. The prototype uses no real account data. Keep it on `prototype/shell`.

## Check a change

With Vite running, run these commands from the repository root. Set `SNOWBLOCKS_WEB_PORT` if the server uses another port.

```sh
bun apps/web/prototype-smoke.ts
bun apps/web/prototype-shot.ts "at=inbox&device=phone" /tmp/shell.png --size 1280x660
```

The browser renders the app in its own frame so device sizes affect dialogs and menus. The desktop host blocks frames and draws the app inline. Use `inline=1` to exercise that path on the web. In inline mode, dialogs use the full window.

## Change the shell

The shell lives in `shells/`: `rail.tsx` lays out the frame and the phone's drawer, `rail-tiles.tsx` draws the rail, `rail-list.tsx` the page list, `rail-chrome.tsx` the title bar and the account, and `rail-model.ts` holds rail order, folders and page headings. Home lives in `pages/home-views.tsx`, the Inbox in `pages/inbox.tsx` and search in `shared/palette.tsx`. The shell renders `Content` from `shared/content.tsx` once. Use the actions in `nav.ts` for navigation. Keep sample data synthetic and use the local shadcn components and semantic theme tokens.

`tweaks.ts` now holds only the states above. It still mirrors each one to the URL, so a later round can register a new option there, give it a `hint` that says where it comes from, and read it with `useTweak`. When an option is decided, delete the others and the option with them.
