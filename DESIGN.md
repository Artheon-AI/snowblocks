---
name: Snowblocks
description: Station, a plain and dense workspace interface with the look of a polar research station.
colors:
  frame: "oklch(93% 0.003 250)"
  panel: "oklch(97.6% 0.002 250)"
  card: "oklch(99.4% 0.001 250)"
  popover: "oklch(99.6% 0.001 250)"
  well: "oklch(86% 0.004 250)"
  foreground: "oklch(23% 0.006 250)"
  text-2: "oklch(43.5% 0.008 250)"
  text-3: "oklch(49% 0.008 250)"
  icon: "oklch(54% 0.008 250)"
  ink: "oklch(18% 0.01 250)"
  frame-dark: "oklch(18.6% 0.004 250)"
  panel-dark: "oklch(22.2% 0.005 250)"
  card-dark: "oklch(24.6% 0.005 250)"
  popover-dark: "oklch(27.6% 0.006 250)"
  well-dark: "oklch(36% 0.007 250)"
  foreground-dark: "oklch(95% 0.003 250)"
  text-2-dark: "oklch(75.5% 0.007 250)"
  text-3-dark: "oklch(68% 0.007 250)"
  icon-dark: "oklch(62% 0.008 250)"
  ink-dark: "oklch(97% 0.005 250)"
  paint-red: "oklch(57% 0.15 27)"
  paint-orange: "oklch(64.5% 0.155 50)"
  paint-amber: "oklch(65% 0.115 84)"
  paint-green: "oklch(57% 0.105 152)"
  paint-teal: "oklch(58% 0.085 200)"
  paint-blue: "oklch(55% 0.115 250)"
  paint-violet: "oklch(55% 0.12 292)"
  paint-pink: "oklch(59% 0.13 345)"
  paint-slate: "oklch(48% 0.02 250)"
  signal-fill: "oklch(55% 0.155 50)"
  on-signal: "#ffffff"
typography:
  display:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "2.375rem"
    fontWeight: 450
    lineHeight: 1.1
    letterSpacing: "-0.03em"
  title:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.012em"
  record-title:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.625rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.012em"
  subtitle:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.012em"
  subhead:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.45
    letterSpacing: "-0.012em"
  heading:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 600
    lineHeight: 1.42
    letterSpacing: "-0.002em"
  body:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.42
    letterSpacing: "-0.002em"
  label:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.42
    letterSpacing: "-0.002em"
  small:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "-0.002em"
  micro:
    fontFamily: "IBM Plex Sans Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0em"
  mono:
    fontFamily: "IBM Plex Mono, ui-monospace, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  sm: "3px"
  md: "4px"
  lg: "5px"
  panel: "6px"
  tile: "6px"
  xl: "7px"
  2xl: "8px"
spacing:
  unit: "4px"
  inset: "8px"
  page: "16px"
  page-narrow: "12px"
  row: "28px"
  cell-y: "5px"
  title-bar: "40px"
  page-header: "48px"
  rail: "72px"
components:
  sheet:
    backgroundColor: "{colors.panel}"
    rounded: "{rounded.panel}"
  button-primary:
    backgroundColor: "{colors.foreground}"
    textColor: "{colors.panel}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 12px"
  button-outline:
    backgroundColor: "{colors.card}"
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 12px"
  button-ghost:
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "0 12px"
  field:
    textColor: "{colors.foreground}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    height: "32px"
    padding: "4px 10px"
  list-row:
    textColor: "{colors.text-2}"
    typography: "{typography.body}"
    rounded: "{rounded.lg}"
    height: "{spacing.row}"
    padding: "0 8px"
  list-row-selected:
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
  tab-open:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.foreground}"
    typography: "{typography.label}"
    rounded: "{rounded.lg}"
    height: "{spacing.row}"
  block-tile:
    backgroundColor: "{colors.paint-blue}"
    textColor: "#ffffff"
    rounded: "{rounded.tile}"
    size: "40px"
  app-tile:
    backgroundColor: "#ffffff"
    rounded: "{rounded.tile}"
    size: "40px"
  count:
    backgroundColor: "{colors.signal-fill}"
    textColor: "{colors.on-signal}"
    height: "16px"
    padding: "0 4px"
  menu:
    backgroundColor: "{colors.popover}"
    rounded: "{rounded.xl}"
    padding: "4px"
---

# Design System: Snowblocks

The system is called Station. Its tokens live in `apps/web/src/prototype/theme.css`, and the `/design` page of the web client draws every token and part from that file. This document gives the rules. Where the two disagree, the stylesheet is right and this document needs fixing.

## Overview

**Creative North Star: "The Research Station"**

Snowblocks looks like the inside of a polar research station. The walls are matte steel: bead-blasted aluminium in the light theme and matte charcoal in the dark one. The equipment is painted in a small set of even, slightly greyed colours, and one of them, orange, is the signal colour. The name suggests snow, but the look is the station and not the weather. It has no snowflakes, no ice texture and nothing festive.

It is a working interface. People keep it open all day to run a small business across many blocks, so it is dense and quiet, and it answers at once. It is a window with one sheet set into it, and it must read as its own product. The rail of painted block tiles and the tabs that rise out of the sheet are what make it recognisable.

It comes in light and dark, and in a Default and a Compact look. All four are the same design, and everything is built and checked in each.

**Key Characteristics:**

- One sheet on the window. The rail and the title bar sit on the window, and everything a tab holds sits on one sheet.
- Hover, selected and pressed are one ink at three strengths.
- Neutral steel does the work. Colour names a block or a status.
- Orange is kept for what needs the person.
- Short rows, tight corners, ruled tables.
- Hover changes at once. Things arrive in 150 to 200 milliseconds and leave faster.
- No pattern, texture, gradient wash or illustration behind content.

## Colors

Steel neutrals with a faint blue cast (hue 250, chroma under 0.01), and one palette of nine painted colours.

### Neutral

- **Window** (`--frame`, light `oklch(93% 0.003 250)`, dark `oklch(18.6% 0.004 250)`): behind the rail, the title bar and the sheet. It is the darkest surface in both themes.
- **Sheet** (`--panel`, light `oklch(97.6% 0.002 250)`, dark `oklch(22.2% 0.005 250)`): the page list and the page.
- **Card** (`--card`, light `oklch(99.4% 0.001 250)`, dark `oklch(24.6% 0.005 250)`): raised on the sheet. A recent item, a settings group, an outline button.
- **Popover** (`--popover`, light `oklch(99.6% 0.001 250)`, dark `oklch(27.6% 0.006 250)`): anything that floats. Menus, the search window, dialogs.
- **Well** (`--well`): a sunken area, such as the page behind a phone drawer.
- **Text** (`--foreground`): names, values and the main button's fill.
- **Second text** (`--text-2`): descriptions and labels at rest.
- **Faint text** (`--text-3`): counts, times and placeholders. It still meets 4.5:1 on every surface.
- **Icon** (`--icon`): icons at rest. An icon takes the text colour when its row is selected or under the pointer.
- **Ink** (`--ov`): never used directly. Every wash and hairline is this colour at a low alpha.

### Palette

Nine paints: red, orange, amber, green, teal, blue, violet, pink and slate (`--p-red` to `--p-slate`). They sit between 55% and 65% lightness with moderate chroma, so any of them can stand beside any other and none shouts. Slate is the paint for something with no colour of its own.

Each paint has up to three strengths of the same hue:

- **Paint** (`--p-*`): fills a block tile or an avatar square under a white glyph.
- **Mark** (`--mk-*`, `--acc`): a status dot, a meter or a line. No lighter than 59% lightness in the light theme and no darker than 64% in the dark one.
- **Ink** (`--red`, `--green`, `--yellow`, `--blue`, `--orange`, `--purple`, `--acc-ink`): small coloured text. No lighter than 49% in light and no darker than 74% in dark, which keeps it at 4.5:1.

Statuses use four of them: green for done or healthy, amber for waiting, red for failed or destructive, blue for new or for information.

### Attention

Orange is the attention colour (`--acc`, from `--p-orange`). It marks an unread item, a count and anything waiting for the person. A count is a white number on the orange deepened to 55% lightness (`--acc-fill` with `--on-acc`), the same in both themes. Checked boxes and switches use the same fill. A soft orange fill (`--acc-soft`) carries a "needs you" badge and the text selection.

### Named Rules

**The One Ink Rule.** A state is never a hand-picked grey. Hover is the ink at 4%, selected at 6% and pressed at 9% in light, and a little more in dark. Hairlines are the same ink at 9%, 13% and 22%. Use `--wash-hover`, `--wash-on`, `--wash-press`, `--line`, `--line-2` and `--line-3`.

**The Signal Rule.** Orange means "this needs you". It is never decoration, never a brand flourish and never the main button.

**The Paint Rule.** Every colour on screen comes from the palette, at the strength its job needs. A new block picks one of the nine paints. Nobody adds a tenth colour for one screen.

## Typography

**Interface font:** IBM Plex Sans Variable, with `ui-sans-serif, system-ui, sans-serif` behind it.
**Mono font:** IBM Plex Mono, with `ui-monospace, monospace` behind it.

Plex is an engineer's typeface: plain, slightly squared and very legible small. It suits instrument labels, which is what most of this interface is. Both faces load from the package, so nothing is fetched from a font service.

### Hierarchy

- **Display** (weight 450, 38px, line height 1.1, tracking -0.03em): the greeting on Home. At most one per screen, and most screens have none.
- **Record title** (weight 600, 26px, tracking -0.012em): a record opened as a full page.
- **Title** (weight 600, 20px, line height 1.3, tracking -0.012em): a page's own name, such as a settings page. It is 18px in a side sheet and on an Inbox item.
- **Subhead** (weight 600, 15px, tracking -0.012em): a dialog's title, a block's name over its pages and the workspace's name.
- **Heading** (weight 600, 13px): the page header and a card's heading.
- **Body** (weight 400, 13px, line height 1.42): nearly everything. Keep running text under 70 characters a line.
- **Label** (weight 500, 13px): names in rows, buttons and the selected item.
- **Small** (weight 400, 12px, line height 1.4): counts, times, table headers and hints.
- **Micro** (weight 600, 10 to 11px): a count, a key cap and the letter inside a mark. The letter in a smaller mark scales down with it.
- **Mono** (IBM Plex Mono, 12px): keys, code and identifiers.

### Named Rules

**The Weight First Rule.** Set one line above another with weight and colour before size. Most screens use 13px and 12px only.

**The Sentence Case Rule.** Everything is in sentence case. No capitals for labels, no letter-spaced eyebrows, no label above a heading.

**The Tabular Rule.** Figures are tabular wherever they are compared: tables, times, money and counts.

## Layout

The window has four fixed parts. The title bar holds Back, Forward and search, then the tabs, with the address and help at the right. The rail holds Home and Inbox at its top, the account at its foot, and one tile per block that scrolls between them. The sheet fills the rest, set in a little from the window's right and bottom edges. Inside the sheet, a block's page list sits on the left and can be resized, and the page takes the remainder, each under its header.

Home in the rail, the block's name over its pages and the page header stand on one line. The tabs line up with nothing under them. Every tab is 176px wide, and they share the width when there are too many. The bar is the same in the browser and in the desktop app, where the window's own buttons come first in it.

Pages respond to their own width through container queries, not to the window. On a phone, under 640px, the page fills the screen and one drawer holds the rail and the page list, with the page blurred behind it. What a finger has to hit there is 44px high, and 36px where it stands inside a line or a card (`--ctl-xs`).

### Default and Compact

A person picks one of two looks in Settings, for the device and for every workspace. Compact is the same design with less blank space, and not a smaller copy of it. A look is one list of measures in section 6b of `theme.css`. These are the ones a new screen needs. `/design` draws every part in both and lists the rest.

| Use it for | Token | Default | Compact |
| --- | --- | --- | --- |
| Title bar, and what stands in it | `--bar-h`, `--bar-item` | 40px, 28px | 32px, 24px |
| Rail, and its tiles | `--rail-w`, `--rail-tile` | 72px, 40px | 52px, 32px |
| A logo or tile in a line, a list and a card | `--mark-sm`, `--mark-md`, `--mark-lg` | 24px, 32px, 44px | 20px, 26px, 36px |
| Page list, until it is resized | `--list-w` | 240px | 216px |
| Side view of a record, until it is resized | `--beside-w` | 512px | 464px |
| Header of a page, a list or a window | `--head-h` | 48px | 36px |
| Row in a list | `--row-h` | 28px | 24px |
| Table head, and a cell above and below | `--th-h`, `--cell-y` | 32px, 5px | 28px, 3px |
| Line of facts, and a table row | `--line-h` | 40px | 32px |
| List item with a mark or two lines | `--item-h` | 48px | 40px |
| Button and field: large, normal, small | `--ctl-lg`, `--ctl`, `--ctl-sm` | 36px, 32px, 28px | 32px, 28px, 24px |
| Control inside a line or a card | `--ctl-xs` | 24px | 24px |
| Sheet from the window's edge | `--inset` | 8px | 6px |
| Between controls | `--space-2` | 8px | 6px |
| Page padding, card padding, between fields | `--space-4` | 16px | 12px |
| Between groups | `--space-6` | 24px | 16px |

**The Token Rule.** A part reads a token and never asks which look it is in. There is no `compact` prop and no second component.

**What gets tighter.** Heights of bars, rows and controls, the space between things, and the logos and tiles that set a height. Give it a token from the table. `--space-*` carries the number of the Tailwind step it equals in Default.

**What does not.** Type, icons, corners, colour and motion. Marks such as badges, avatars, counts, checkboxes and switches. The space inside a row or a button, where a plain step such as `gap-2` is right. A place that is meant to be calm, such as Home, and a width that text or content needs.

**The floor.** Text to read is at least 12px, and a count or a key cap at least 10px. Only the letter inside a small mark is smaller. No button, row or tab under 24px. A phone, and a window too narrow for the rail, always get Default, because a finger needs the room.

A new token is only for a height that no line above covers. Give it both values and look at the screen in both.

## Elevation & Depth

Depth is tonal first. The sheet is one step lighter than the window, a card is one step lighter than the sheet, and a popover one step lighter again. Every raised surface has a 1px hairline and a lit top edge (`inset 0 1px 0 var(--hl)`), like the fold of a metal panel. Shadows are for what floats.

**Shadow Vocabulary**

- **Sheet** (`surface-panel`): hairline and lit edge. No shadow.
- **Card** (`surface-card`, `--sh-card`: `0 1px 2px oklch(0% 0 0 / 0.05)`): a contact shadow only.
- **Raised** (`--sh-raise`: `0 1px 2px oklch(0% 0 0 / 0.05), 0 10px 28px -14px oklch(0% 0 0 / 0.14)`): the one raised thing on a page, which is Home's search box.
- **Floating** (`surface-pop`, `--sh-pop`: `0 12px 32px oklch(0% 0 0 / 0.12), 0 3px 8px oklch(0% 0 0 / 0.06), 0 1px 1px oklch(0% 0 0 / 0.04)`): menus, the search window and dialogs. The dark theme uses the same shape at about three times the strength.

**The Flat Sheet Rule.** Nothing on the sheet casts a soft shadow except what floats above it. A card inside a card is a mistake. Use a hairline or a heading instead.

## Shapes

Corners are tight and get one step rounder as a thing gets bigger: 3px for badges and checkboxes, 4px for small buttons, 5px for rows, buttons, fields and tabs, 6px for the sheet and block tiles, 7px for menus and 8px for windows. Only avatars of people, status dots, counts and switches are round.

Borders are 1px hairlines of the ink. Dashed borders appear only around a drop target or an empty slot.

The sheet is a plain rounded card. Nothing is attached to it: the tabs above it are separate chips, and the open one is made of the sheet's surface so the two read as a pair.

## Components

### Tabs

A tab has a 5px corner and holds an icon, a name and a close button. Tabs sit 2px apart in the title bar.

- **Open:** a chip of the sheet's surface (`--panel`) with a hairline, a lit top edge and medium weight. Its close button always shows.
- **At rest:** an icon and a name in second text, with no fill. A hairline stands in the gap between two tabs at rest.
- **Hover:** the selected wash. It does not animate. The close button appears.

### Block tiles

A square with a 6px corner, filled with one paint under a white glyph. It has a faint lit top edge and a shaded foot, like matte paint, and no gloss. The open block has a 2px ring of the window's colour and then a ring of ink. Under the pointer it brightens by 7%. A count sits on the lower right corner. A dot at the rail's edge marks a block with something unread, and a taller bar marks the open one.

An external app keeps its own logo, unaltered and in full colour, on a white plate in both themes (`--plate`). A hairline over the logo closes the plate on light surfaces (`--plate-line`). The logo is sized by its weight and not by its box, so a full square stands smaller than a thin mark and all of them look equal. An app without a logo here gets a painted tile with a glyph or its first letter.

The upper right corner of an external block is cut out for a small mark. An arrow says that it opens outside Snowblocks. A person says that it is a personal block, which only this member sees. The two never stand together, and native blocks carry neither.

Blocks are reordered by dragging. The rail holds still while a block is dragged. A copy of the tile follows the pointer and the tile itself dims to 40% in its place. A line of the attention colour, drawn in the gap between two tiles, marks where the block would land. The line is wider than a tile, so it shows either side of the copy held over it. Over the middle of another block, that block takes a ring of the attention colour and no line is drawn, and a release there makes a folder of the two. An open folder that would take the block shows a thin ring of the same colour around its tray. Where a release would change nothing, nothing is marked. On release the tiles change place once. A release away from the rail, or Escape, sends the copy back.

### Buttons

- **Shape:** 5px corners and four sizes. Normal is for forms and dialogs, small for toolbars and rows, large for a page's one action. Extra small is 24px in both looks.
- **Primary:** ink fill with the sheet's colour as text. One per view, for the main action.
- **Outline:** card surface with a hairline and a contact shadow. The default for everything else.
- **Secondary and ghost:** a selected wash, or nothing at rest. Ghost is for toolbars and rows.
- **Destructive:** red ink on a soft red fill.
- **Hover and press:** the fill changes at once on hover, and the button shrinks to 97% while pressed.
- **Disabled:** 45% opacity.

### Fields

A quiet wash with a hairline (`surface-field`). The hairline darkens on hover and again on focus, where the fill becomes the card surface. A field is as tall as a normal button, or a small one in a toolbar. One with an error takes a red hairline and says what is wrong in red ink underneath.

### Rows and tables

A list row has 5px corners and holds an icon, a name and an optional count on the right. Selected is the selected wash with medium weight and text colour. Tables are ruled with hairlines that run to the sheet's edge. Their headers are small, in second text and not bold. The first column is the name in medium weight, often over a quieter second line.

### Filters

A filter is one chip on the card surface that reads as a sentence: an icon and the field, the condition, then the value in medium weight, and an × behind a hairline. No lines stand between the parts, because they would cut the sentence up. A part shows the hover wash under the pointer and the pressed wash while its list is open. Each part opens one short list in a popover, 288px wide or less, with a tick at what holds now and nothing about the other parts. Esc gives the focus back to the part that was opened. A filter without a value shows "…" and lasts only while one of its lists is open.

Dates stand in two columns, so that "This month" and "Next month" share a row. On a phone every part is at least 44px both ways, and a list of values is as wide as the screen less 8px at each side.

### Side view

A record beside the page it was opened from. It is part of the sheet, with a hairline at its left and its header in line with the page's. The header holds the arrows, the place in the list, one button for the full page and Close, and nothing else. The content is one column with 20px at its edges. A clear gap stands between two sections, and the first one starts well below the tabs.

Its left edge can be dragged, from 384px to 720px, and the page always keeps 352px. The edge shows a quiet line under the pointer. The width is one for all records and stays on this machine. In a body under 736px the side view lies over the page and casts the shadow of a menu.

Tabs that do not fit stand behind "4 more", and the open one is always in the row.

### Status, meters and badges

A status is a 6px dot in a mark colour followed by plain words. A meter is a 4px bar with its number beside it. A badge is a 20px label with 3px corners for a kind, such as "Native", and not for a state.

### Avatars

A person or a workspace is its first letter on a mark: round and grey for a person, a slate square for a workspace. There are never two letters.

### Menus and windows

A menu is a popover with 7px corners and 4px padding. Its rows match list rows. Windows such as search, settings and dialogs have 8px corners and sit over a scrim.

Settings is one window with a header as high as a page's. Under it a row of underlined tabs picks You, Workspace or the instance, and a list on the left picks the page. A page is a stack of headings, each over a card of rows. A row shows a name, its value and a control, and no line that explains it. On a phone the window fills the screen and the list becomes a row that scrolls sideways.

**Windows for choosing.** Blocks and apps are chosen from a grid of tiles, each a logo with its name and nothing more. The window is six tiles wide whatever it shows, and on a phone it is a sheet from below, like every other window there, with four apps or three blocks in a row. Custom blocks need a few words more, so they stand two in a row with the text beside the logo. Its measures are the `--shelf-*` tokens in section 6b of `theme.css`, a set for each look: logos are 40px in Default and 32px in Compact.

A mark stands on the upper right corner of the logo. A square orange tick is a choice that nothing has happened to yet, and the window's button counts those. A round grey check is a fact: it is here already. A tile with a grey check does nothing, except for an app, whose check turns into a plus under the pointer because it can be added once more. The empty box shows under the pointer only. The arrow keys move between tiles.

Nothing is added before the button at the foot is pressed, and that closes the window. Each tab is confirmed for itself, so leaving one with something ticked asks first. Adding goes on to the other tab, and Cancel stays.

Every window stands in the middle of the app. One that is searched or has tabs keeps one height, so nothing in it jumps. A form is as high as it has to be.

**One window at a time.** A form that a list needs takes the place of the list in the same window. A Back arrow before its title returns to the list as it was left, with the focus on what opened the form. Escape and the close button close the window from either. A window opened from Settings takes its place until it is closed. Menus, popovers and tooltips may float over a window, and so may a question about what is not added yet in it, with the window dimmed behind.

**Pictures of an app.** The app's logo is the first choice under Icon, then the first letter, then the glyphs. Colour belongs to the letter and the glyphs, so it is not offered with the logo.

A form or a question is a small window with its actions at the lower right. A question names what will happen in its title and repeats the verb on its button.

### Notices

A notice stands in the lower right corner and says what happened to a change: refused, or not known. It stays until the person deals with it. What is true of the whole page, such as a lost connection, is one line under the page header instead.

### Loading, empty and failed

- **Loading:** draw the shape of what is coming with skeleton blocks and a slow sweep. The sweep is still when motion is reduced. Do not put a spinner on a whole page.
- **Empty:** a small icon, one line that says what belongs here, and the one action that starts it.
- **Failed:** say what went wrong and what to do in plain words, with a retry. Keep what already loaded on screen.

### How parts move

- Hover fills never animate.
- A press takes 150ms.
- A menu or popover arrives in 150ms: it fades in, 4px down, from 98%.
- A window or side sheet arrives in 200ms.
- Anything leaves in 80ms.
- A change is marked once with a wash that fades over 1200ms.
- A dragged block lifts in 150ms to 104% over a shadow, let through to 90%. The line that marks its place fades in over 100ms and takes 100ms to glide from one gap to the next. On release the tiles that change place, and the copy settling, take 180ms. Nothing else moves during a drag.
- Arriving uses `cubic-bezier(0.23, 1, 0.32, 1)`.
- With reduced motion set, every movement becomes a short fade and the press becomes a change of brightness. A dragged block still follows the pointer, the line jumps from gap to gap, and the tiles change place at once.

### Focus

Every control shows a 2px ring of the ink at 48% alpha from the keyboard, 1px outside its edge. A control inside a row or a tab draws the ring inside its own edge.

## Do's and Don'ts

### Do:

- **Do** put a new screen on the sheet and build it from rows, tables and cards.
- **Do** use `--wash-hover`, `--wash-on` and `--wash-press` for states, on any surface.
- **Do** take a colour from the nine paints, at the strength its job needs: paint, mark or ink.
- **Do** keep orange for what needs the person.
- **Do** use weight and colour before size to set one line above another.
- **Do** give every control a visible keyboard ring in both themes and both looks.
- **Do** keep small coloured text at 4.5:1 and marks at 3:1 on every surface.

### Don't:

- **Don't** add a pattern, a texture, a gradient wash or an illustration behind content.
- **Don't** make it snowy or festive. There are no snowflakes and no ice effects.
- **Don't** animate a hover, or move anything the person did not act on.
- **Don't** use colour for decoration, or fill the main button with it.
- **Don't** pick a grey by hand for a border or a state.
- **Don't** stack cards inside cards, or add a shadow to something that does not float.
- **Don't** write labels in capitals, or put a label above a heading.
- **Don't** copy another product's look onto a screen. Start from this system's own parts.

## Extending the system

- Change a token in `apps/web/src/prototype/theme.css` and look at `/design`, which draws from the same file. Add a new part to `/design` when a second screen needs it.
- A new block takes one of the nine paints. `paletteProps` in `apps/web/src/prototype/shared/identity.tsx` gives a block the paint nearest its hue.
- Use the recipes before composing styles by hand: `surface-panel`, `surface-card`, `surface-pop`, `surface-field`, `press`, `pop-in`, `window-in`, `sheet-in` and `flash`.
- The parts are shadcn components on Base UI in `apps/web/src/prototype/ui`, restyled to these rules. Build production components from them as real features need them.
