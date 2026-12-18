# Snowblocks shell prototype

Run `just prototype` and open [the prototype](http://127.0.0.1:5173/prototype). The four shells share a synthetic workspace, so you can switch layouts while looking at the same record. The numbers stay fixed between rounds of feedback.

| Shell | What to try |
| --- | --- |
| [2 · Rail and panel](http://127.0.0.1:5173/prototype?shell=rail&at=b/crm/companies&rail-groups=sections&rail-labels=labels) | Compare a single rail with two, three or four columns. Multi-column layouts keep workspace actions in full-width rows. Try sections, labels and a pinned or floating page panel. |
| [4 · Block grid](http://127.0.0.1:5173/prototype?shell=grid&at=b/crm/companies&tile-pages=panel) | Compare grouping, folders and favourites. Try pages in a second column, under a tile or above the content. |
| [5 · Shelf](http://127.0.0.1:5173/prototype?shell=shelf&at=b/crm/companies&shelf-cols=3) | Every block gives half the available sidebar to blocks and half to pages and shortcuts. Scroll each independently, flip their order or compare with a shorter shelf. |
| [6 · Live tiles](http://127.0.0.1:5173/prototype?shell=tiles&at=b/crm/companies&live-shape=bento) | Compare uniform tiles with wider alerts and change how much each tile says. The page layouts match the block grid. |

## Explore

- Press `[` or `]` to switch shells and `\` to open tweaks. Under Navigation, toggle block page icons, tabs and history controls.
- Press `⌘K` for search, `G H` for Home, `G I` for Inbox and `⌘,` for Settings. Try the five versions of Home and compare how Settings separates personal, workspace and instance preferences.
- Open a CRM record. Change how this record opens from its peek, or set a default for the current view from the view controls.
- Choose [First visit](http://127.0.0.1:5173/prototype?scenario=first), name the workspace and press Enter. Add a block, skip onboarding, then reopen Get started from workspace settings to see saved progress.
- Copy the URL to share a layout and location. Add `bare=1` to hide the prototype bar. In-session actions such as checklist progress reset on reload.

External launches, invitations, imports and agent connections are simulated. The prototype uses no real account data. Keep it on `prototype/shell`.

## Check a change

With Vite running, run these commands from the repository root. Set `SNOWBLOCKS_WEB_PORT` if the server uses another port.

```sh
bun apps/web/prototype-smoke.ts
bun apps/web/prototype-shot.ts "shell=shelf&at=b/crm/companies&shelf-cols=3" /tmp/shelf.png --size 1280x660
```

The browser renders the app in its own frame so device sizes affect dialogs and menus. The desktop host blocks frames and draws the app inline. Use `inline=1` to exercise that path on the web. In inline mode, dialogs use the full window.

## Change a shell

Register options in `tweaks.ts`. Shells own navigation and render `Content` from `shared/content.tsx` once. Set `sections="shell"` when the shell provides block pages. Otherwise the content header shows them as tabs. Use the actions in `nav.ts` for navigation and the shared components for page icons, workspace switching and onboarding. Keep sample data synthetic and use the local shadcn components and semantic theme tokens.
