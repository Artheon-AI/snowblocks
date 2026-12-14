# Which controls can we reuse across blocks?

[Study overview](README.md) · [Client comparison](frontend.md) · 13 December 2026

Imagine a founder noticing a spike in campaign replies. They select two days on the chart, inspect the matching leads, fix an address and edit a follow-up. Later they open the same draft on a phone. A chart gallery answers only the first few seconds of this question.

## What ships today

**React.** [shadcn/ui](https://ui.shadcn.com/docs) supplies editable component source. Its [default is Base UI](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default), a [React library from creators of Radix, Material UI and Floating UI](https://base-ui.com/react/overview/about). The shadcn team also publishes [`@shadcn/react`](https://github.com/shadcn-ui/ui/blob/main/packages/react/package.json). The 0.3.1 [package manifest](https://registry.npmjs.org/@shadcn%2freact/0.3.1) exports only `message-scroller` and `questionnaire`. A project can use those when useful. Start with design tokens and a few controls, then extract patterns that recur in real screens. [shadcn/lint](https://github.com/shadcn-ui/lint) is worth evaluating once there are concrete Tailwind rules to enforce.

**Rust.** [Longbridge’s GPUI Kit](https://github.com/longbridge/gpui-kit) explicitly draws on shadcn. It offers reusable interaction behavior in `gpui-base` and styled controls in `gpui-component`. Longbridge reports desktop use in its trading product and provides a WebAssembly target. Its documentation is evidence of available APIs. Test the actual combinations on each target before relying on them.

## Start with the hardest interactions

| Job | React starting point | GPUI starting point | What could force custom work? |
| --- | --- | --- | --- |
| Edit a busy leads grid | [TanStack Table](https://ui.shadcn.com/docs/components/base/data-table) and [Virtual](https://tanstack.com/virtual/latest/docs/introduction), or [AG Grid Community](https://www.ag-grid.com/react-data-grid/community-vs-enterprise/) | [GPUI Kit data table](https://github.com/longbridge/gpui-kit/blob/main/crates/component/src/table/data_table.rs) | Paste multiple cells, pin a column, undo a change and preserve the selected record during live sorting. Identify paid features. |
| Investigate ad spend | [shadcn charts and Recharts](https://ui.shadcn.com/docs/components/base/chart), [Chart.js](https://www.chartjs.org/) | [GPUI Kit charts](https://gpui-kit.com/component/chart) include lines, bars and Sankey diagrams | Select a date range on one plot to filter the others and the grid. Check units, missing data, dense points, touch, keyboard and an accessible data alternative. |
| Edit an outreach draft | [Tiptap React](https://tiptap.dev/docs/editor/getting-started/install/react) or [Lexical](https://lexical.dev/) | [Markdown editor](https://taulit.github.io/gpui-markdown-editor/), [GPUI Rich](https://docs.rs/gpui-rich/latest/gpui_rich/). Kit’s [TextView](https://gpui-kit.com/component/text-view) renders formatted content. | Paste formatted copy, change a link, insert a personalization field, undo, save and reopen. Check input composition and round-trip fidelity on a phone. |
| Schedule a meeting | [DayPicker](https://ui.shadcn.com/docs/components/base/calendar) for dates, [FullCalendar](https://fullcalendar.io/docs/react) for moving events | [Calendar](https://gpui-kit.com/component/calendar) documents date and range selection | Reschedule across time zones with overlapping events. Can a user do it without dragging? A date picker alone leaves the schedule view to the app. |
| Recover a rejected edit | [React Hook Form](https://ui.shadcn.com/docs/forms/react-hook-form) and [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview) | [GPUI Kit input](https://gpui-kit.com/component/input) and application state | An agent edits a field during a save. Preserve unsaved input, explain the conflict and retry without duplicating an action. |
| Explore a possible workflow canvas | [React Flow](https://reactflow.dev/) | [gpui-flow](https://github.com/pacifio/gpui-flow) | Edit and reconnect nodes at different zoom levels. This is an optional test of extensibility. It makes no commitment to a visual workflow builder. |

### A specific dependency risk

At the commits inspected, [GPUI Kit](https://github.com/longbridge/gpui-kit/blob/eb183b773db46013535c014f7204b028b5730694/Cargo.toml) used standalone `gpui = 0.3.0` by default and its component crate was 0.13.0. [gpui-markdown-editor](https://github.com/taulit/gpui-markdown-editor/blob/da63375c66ae02635108ab214c6ab7d2de2ed418/Cargo.toml) pinned `gpui-pre = 0.3.12` and `gpui-component = 0.10.0`. [gpui-flow](https://github.com/pacifio/gpui-flow/blob/cfa578758ee251657f15f281d893a08b85aedbff/Cargo.toml) referenced GPUI in the Zed Git repository.

These are different dependency sources. Check for updated releases, supported features or alternatives first. Compile the selected controls into one window, pass focus between them and repeat in WebAssembly. Count any fork, patch or custom browser bridge as ongoing maintenance. We inspected manifests and source. We did not attempt a build or establish incompatibility.

## How we chose the React comparisons

The [State of React survey](https://2025.stateofreact.com/en-US/libraries/component-libraries/) reports strong adoption of shadcn/ui, React Hook Form and Chart.js. We sampled npm downloads for the last complete Monday–Sunday week before this study, 30 November–6 December 2026. Totals include automation and transitive installs. They give a sense of distribution, not the number of people using a library or a ranking of quality.

| Use | Selected weekly npm downloads, rounded |
| --- | --- |
| Controls | [Radix Dialog](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/@radix-ui/react-dialog) 104.8M, [Base UI](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/@base-ui/react) 33.7M |
| Data and forms | [TanStack Query](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/@tanstack/react-query) 97.3M, [React Hook Form](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/react-hook-form) 69.8M, [TanStack Table](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/@tanstack/react-table) 40.0M |
| Visualization and editing | [Recharts](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/recharts) 72.7M, [Tiptap React](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/@tiptap/react) 34.2M, [React Flow](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/@xyflow/react) 24.4M |
| Scheduling | [DayPicker](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/react-day-picker) 55.9M, [FullCalendar React](https://api.npmjs.org/downloads/point/2026-11-30:2026-12-06/@fullcalendar/react) 3.0M |

## What would change the recommendation?

Compare supported integrations, locally owned UI code and required workarounds on both sides. Test the same design change across two screens after the initial build. A native advantage matters when people can feel it during real work or measure it on modest hardware. It must survive the browser and maintenance checks. React’s ecosystem advantage matters only if the integrations work in the packaged macOS and Linux webviews too.
