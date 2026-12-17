# Shell prototype (throwaway)

**Question:** what should the Snowblocks shell be? What does a person see around their blocks, and how do workspaces, blocks, the Inbox, settings and external apps fit together?

Seven shells over the same synthetic working day, switchable live, with a panel of tweaks. This code lives only on the `prototype/shell` branch. It is never merged. No tests, no persistence, no real data.

## Run it

```sh
just prototype            # Vite only, then open http://127.0.0.1:5173/prototype
```

- `[` and `]` switch shell. `\` opens the tweaks panel. `⌘K` opens the command palette. `G H` and `G I` go to Home and Inbox. `⌃1` to `⌃4` switch workspace.
- Every shell, tweak and place is in the URL, so a link reproduces exactly what you see.
- `?bare=1` draws the app alone, without the prototype bar.

Screenshot from the command line (the dev server must be running):

```sh
SNOWBLOCKS_WEB_PORT=5199 bun apps/web/prototype-shot.ts "shell=rail&at=b/crm/companies&device=phone" /tmp/out.png
```

Check that every shell still draws in every tweak, and that six clicked journeys work in each shell (the dev server must be running):

```sh
SNOWBLOCKS_WEB_PORT=5199 bun apps/web/prototype-smoke.ts
```

In the desktop app, `just desktop` opens the start screen; "Open the shell prototype" in its corner leads here. The desktop host's content security policy forbids frames, so there the app is drawn in place inside the prototype chrome (`?inline=1` does the same in a browser). Phone and tablet sizes are then only a narrow box: dialogs and sheets still use the whole window.

## How it is put together

```
routes/prototype.tsx      the throwaway route
prototype/
  app.tsx                 Stage (prototype chrome) and Surface (the app, drawn in an iframe)
  controls.tsx            bottom bar, tweaks panel, device frame, journey buttons
  state.ts                one store, mirrored to the URL
  tweaks.ts               every tweak and the list of shells
  data.ts                 synthetic instances, workspaces, blocks, records, inbox, activity
  nav.ts                  places, moves (go, openBlock, openRecord, switchWorkspace ...) and hooks
  shared/                 identity marks, workspace menu, account menu, palette, <Content />
  shells/                 one file per shell: sidebar, rail, tabbed, topbar, launcher, queue, dock
  pages/                  what the shell owns: home, inbox, record, settings, setup, overlays
  blocks/                 one static main screen per block
  ui/                     plain shadcn/ui components (base-nova style on Base UI)
```

The app is drawn in an iframe (`/prototype?embed=1`) that shares the outer page's store. That gives the app a real viewport, so the phone size is honest: media queries, `dvh`, fixed elements and portals all behave. `useDevice()` returns `"desktop" | "tablet" | "phone"`.

## Contracts

### A shell (`shells/<id>.tsx`)

Default-export a component that fills its parent (`h-full`). It draws navigation only and renders `<Content />` from `shared/content` exactly once for everything else.

```tsx
<Content
  sections="shell"   // "shell" if you list the block's sections yourself, "page" (default) if pages should show them as tabs
  tabs={false}        // only if you draw the workspace-wide tab strip in your own chrome
  leading={...}       // drawn at the start of every page header (sidebar toggle, back, menu button)
  trailing={...}      // drawn at the end of every page header (search, account)
/>
```

Every shell must give the person:

- the workspace they are in, always visible, and a way to switch (`WorkspaceMenu` / `WorkspaceButton`, or your own using `switchWorkspace`). Two workspaces both have a block called CRM and a client called Halden, so identity matters.
- Home (`go("home")`), Inbox with its counts (`useInbox()`), search (`openOverlay("palette")`).
- every block from `useBlocks()`, opened with `openBlock(block)`. External blocks carry the `OpensOutside` mark; `openBlock` already hands them to the browser.
- the sections of a block, placed according to your shell's own tweak.
- pins (`usePinned()`) where they make sense.
- Add a block (`openOverlay("catalogue")`), Settings (`openSettings()`), the account (`UserMenu`).
- a sensible first visit: `useBlocks()` is empty when the Scenario tweak is "First visit".
- a phone form when `useDevice() === "phone"`. Decide it on purpose; do not just shrink the desktop layout.

A shell does not draw: the connection banner, the workspace rail or strip from the "Workspace switcher" tweak, record peeks, the activity dock, settings, setup, dialogs. The app frame and `<Content />` do.

Read your shell's tweaks with `useTweak("<id>")`. They are declared in `tweaks.ts`; you may add options or tweaks for your own shell there.

`shells/sidebar.tsx` is the reference. Match its density and restraint: 13px navigation rows, 32px row height, `bg-sidebar` for navigation surfaces, `bg-background` for content.

### Pages

- `pages/home.tsx` default `HomePage()`. Tweak `home`: `brief` | `widgets` | `timeline`.
- `pages/inbox.tsx` default `InboxPage()`, named `InboxDetail({ itemId })`. Tweak `inbox`: `split` | `drawer` | `focus`.
- `pages/record.tsx` default `RecordView({ recordRef, mode })`, mode `peek` | `page` | `modal`.
- `pages/activity-dock.tsx` default `ActivityDock()`.
- `pages/settings.tsx` default `Settings({ layout })`, layout `mode` | `page` | `dialog`. Open page is `useProto((s) => s.settings)`, as `"scope/page"`.
- `pages/setup.tsx` default `Setup()`. Tweak `setup`: `wizard` | `checklist` | `onepage` | `agent` | `templates`.
- `pages/overlays.tsx` default `Overlays()`: dialogs for `overlay` = `catalogue`, `invite`, `new-workspace`, `sign-in:<instance>`.
- `pages/external-frame.tsx` default `ExternalFrame({ block })`: the simulated in-app view of an external app.
- `blocks/index.tsx` default `BlockScreen({ block, section })`: one static main screen per block.

Pages start with `<PageHeader title=... />` from `shared/content` so the shell's `leading` and `trailing` slots appear on every page. `BlockScreen`, `RecordView` in `page` mode and `ExternalFrame` are already under a header.

## Rules for this prototype

- Plain shadcn/ui from `./ui`. It is the Base UI flavour: custom triggers use `render={<Button />}`, not `asChild`. Semantic tokens only (`bg-background`, `text-muted-foreground`, `bg-sidebar`, `border`, plus `success`, `warning`, `info`). No raw colours, no gradients, no shadows beyond the components' own. The visual language is a later issue.
- Icons from `lucide-react`. No emoji.
- Words follow `GLOSSARY.md`: instance, workspace, block, native block, external block, custom block, community block, group, plugin, automation, Snowblocks MCP. Sentence case. Plain verbs. No em dashes.
- Synthetic data only. Add what you need in your own files; `data.ts` is shared.
- Never write to the store directly from a shell or page when a function in `nav.ts` exists.
- Strict TypeScript (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
- The person's own agent is external (Claude Code, Codex and the like, through Snowblocks MCP). There is no chat or agent panel inside Snowblocks in V1. Its changes show on records and in activity, never as notifications.
