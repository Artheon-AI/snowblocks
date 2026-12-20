# Snowblocks shell prototype

Run `just prototype` and open [the prototype](http://127.0.0.1:5173/prototype). It draws one shell over a synthetic workspace. The numbers stay fixed between rounds of feedback.

The shell borrows its layout from Discord. Blocks stand in a rail where Discord puts servers. A block's pages fill the list where Discord puts channels. Home reuses the same frame the way Discord's direct messages do, and your account sits in a card at the bottom left. The title bar adds Back, Forward, search and tabs. Discord's web app has no tabs, so those follow a browser.

Press `\` to open Tweaks. Each option says where it comes from.

| Question | Start here |
| --- | --- |
| What sits in the top-left corner, and where does the workspace switcher open from? | [Workspace mark and Home's header](http://127.0.0.1:5173/prototype?at=home), [corner switcher](http://127.0.0.1:5173/prototype?at=home&ws-menu=corner&rail-top=home), [no Home tile](http://127.0.0.1:5173/prototype?at=b/crm/companies&rail-top=none) |
| How does the bottom-left panel sit against the two lists? | [Floating card](http://127.0.0.1:5173/prototype?at=b/crm/companies&rail-labels=on), [glass](http://127.0.0.1:5173/prototype?at=b/crm/companies&panel=glass&rail-labels=on), [fixed bar](http://127.0.0.1:5173/prototype?at=b/crm/companies&panel=docked), [under the page list](http://127.0.0.1:5173/prototype?at=b/crm/companies&panel=list), [avatar in the rail](http://127.0.0.1:5173/prototype?at=b/crm/companies&panel=rail), [title bar only](http://127.0.0.1:5173/prototype?at=b/crm/companies&panel=none) |
| How are blocks arranged in the rail? | [One list](http://127.0.0.1:5173/prototype?at=b/crm/companies), [dividers](http://127.0.0.1:5173/prototype?at=b/crm/companies&rail-groups=dividers), [folders](http://127.0.0.1:5173/prototype?at=b/crm/companies&rail-groups=folders), [names under the tiles](http://127.0.0.1:5173/prototype?at=b/crm/companies&rail-labels=on&tile-fill=solid) |
| Where do search and the Inbox live? | [Title bar tray and Home](http://127.0.0.1:5173/prototype?at=home), [Inbox as a rail tile, no tray](http://127.0.0.1:5173/prototype?at=home&inbox-at=rail&inbox-tray=off), [Home's header as search](http://127.0.0.1:5173/prototype?at=home&ws-menu=corner), [search in the page list](http://127.0.0.1:5173/prototype?at=b/crm/companies&search-at=list) |
| How are a block's pages listed? | [Flat with saved views](http://127.0.0.1:5173/prototype?at=b/crm/companies), [categories](http://127.0.0.1:5173/prototype?at=b/crm/companies&page-groups=categories), [inset frame](http://127.0.0.1:5173/prototype?at=b/crm/companies&frame=inset) |
| Does Settings open as a window, a layer or a page? | [Window](http://127.0.0.1:5173/prototype?set=workspace/general), [full-screen layer](http://127.0.0.1:5173/prototype?set=workspace/general&settings-open=layer), [page](http://127.0.0.1:5173/prototype?set=workspace/general&settings-open=page) |

## Explore

- Drag a block in the rail to reorder it. Drop it onto another block to make a folder. Right-click a block for Move to, or a folder to name and colour it. In a short window, a pill at the edge of the rail counts the blocks that need you out of view.
- Hold `⌘` and click a block or a page to open it in a new tab. Press `⌘[` and `⌘]` to go back and forward.
- Press `⌘B` to hide the page list when a table needs the width. Drag the edge of the list to resize it.
- Press `⌘K` for search, `G H` for Home, `G I` for Inbox and `⌘,` for Settings. Press `⌥↑` and `⌥↓` to step through a block's pages, and `⌘⌥↑` and `⌘⌥↓` to step through blocks.
- Open a CRM record. Change how this record opens from its peek, or set a default for the current view from the view controls.
- Choose [First visit](http://127.0.0.1:5173/prototype?scenario=first), name the workspace and press Enter. Add a block, skip onboarding, then reopen Get started from workspace settings or the Help menu.
- Copy the URL to share a layout and location. Add `bare=1` to hide the prototype bar. Rail order, folders and checklist progress reset on reload.

External launches, invitations, imports and agent connections are simulated. The prototype uses no real account data. Keep it on `prototype/shell`.

## Check a change

With Vite running, run these commands from the repository root. Set `SNOWBLOCKS_WEB_PORT` if the server uses another port.

```sh
bun apps/web/prototype-smoke.ts
bun apps/web/prototype-shot.ts "at=b/crm/companies&panel=glass" /tmp/shell.png --size 1280x660
```

The browser renders the app in its own frame so device sizes affect dialogs and menus. The desktop host blocks frames and draws the app inline. Use `inline=1` to exercise that path on the web. In inline mode, dialogs use the full window.

## Change the shell

Register options in `tweaks.ts` and give each option a `hint` that says where it comes from. The shell lives in `shells/`: `rail.tsx` lays out the frame, `rail-tiles.tsx` draws the rail, `rail-list.tsx` the page list, `rail-chrome.tsx` the title bar and the account panel, and `rail-model.ts` holds rail order, folders, page categories and saved views. The shell renders `Content` from `shared/content.tsx` once. Use the actions in `nav.ts` for navigation. Keep sample data synthetic and use the local shadcn components and semantic theme tokens.
