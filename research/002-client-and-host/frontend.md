# Can a keyboard-driven desktop workspace also work on a phone?

[Study overview](README.md) · 13 December 2026

An operator arrows down a list of contacts, opens the command menu, filters it and assigns the selected contact. An agent is writing a draft in the next pane. A change from another user moves the contact halfway down the list. On a phone, the operator opens a link to that draft and edits it with the keyboard covering half the screen.

The desktop test is whether the next keystroke still acts on the intended contact and feels immediate. The phone test is whether the same job works by touch in a browser. We can test the engine drawing the screen, the code deciding what changes and the controls managing focus separately. [Study 001](../001-market-landscape/systems/local-first.md#3-desktop-shells) follows teams that changed engines after shipping.

## What Tauri would share

[Tauri 2 serves built frontend files](https://v2.tauri.app/start/frontend/), including HTML, JavaScript and WebAssembly. A single-page app can ship inside the desktop package and run from a self-hosted web server. The desktop bundle can call a local host, while the browser can use a network API. A useful test is to open the same record URL from a fresh browser with no desktop software installed. Keep the desktop bridge out of that path. [Tauri restricts remote pages’ access to its API by default](https://v2.tauri.app/security/capabilities/).

The same files encounter [different engines](https://v2.tauri.app/reference/webview-versions/). Tauri uses WKWebView on macOS, WebKitGTK on Linux, WebKit on iOS and the device’s Chromium-based WebView on Android. Tauri documents [Linux rendering failures on some GPU and driver combinations](https://v2.tauri.app/develop/debug/linux-graphics/). [Electron](https://www.electronjs.org/docs/latest/) bundles Chromium and Node on desktop. [Tauri 3’s alternative Chromium runtime](https://github.com/tauri-apps/tauri/releases/tag/tauri-runtime-cef-v3.0.0-alpha.8) is still in alpha.

Why isolate the engine? In [dreamcoder’s streaming test](https://github.com/GoDiao/dreamcoder/issues/174), the same React frontend processed a 60 KB reply in 750 updates. The reported 95th percentile for layout per update was about 265 ms in WKWebView and 2.4 ms in Chrome. This measured one app’s layout work over three runs per engine. It cannot predict Snowblocks’ input latency. It does justify replaying the same data in both engines before rewriting the UI. For live Rust output, [Tauri recommends ordered channels](https://v2.tauri.app/develop/calling-frontend/) for streaming. Measure delivery separately from rendering.

## React, Solid and the controls a block needs

| What changes | React | Solid 2 |
| --- | --- | --- |
| One record updates | [External store subscriptions](https://react.dev/reference/react/useSyncExternalStore) compare immutable snapshots. Subscribe by record and preserve unchanged references. A changing external snapshot can force a transition to restart as blocking work. | [Signals update their readers](https://www.solidjs.com/). Bind a cell to its field and measure which computations rerun. Sorting or filtering the entire collection can still touch every record. |
| The operator types faster than results render | [Deferred rendering](https://react.dev/reference/react/useDeferredValue) lets React interrupt a slow result update. Check that Enter cannot execute a stale result. | [Solid 2 integrates async work into the reactive graph](https://www.solidjs.com/blog/solid-2-0-the-long-hold/). Test the same out-of-order results and selection behavior. |
| Rows scroll out of view | [TanStack React Virtual](https://registry.npmjs.org/@tanstack/react-virtual/3.14.34) declares React 19 support. [React Aria’s Virtualizer](https://react-aria.adobe.com/Virtualizer) combines collection components with its own layouts. | [TanStack Solid Table 9.3.1](https://registry.npmjs.org/@tanstack/solid-table/9.3.1) accepts Solid 2. [Solid Virtual 3.13.61](https://registry.npmjs.org/@tanstack/solid-virtual/3.13.61) specifies Solid 1. [Virtua](https://github.com/inokawa/virtua) has a Solid 2 adapter and a React adapter suitable for a controlled comparison. |

**What changed in shadcn/ui.** The [project distributes editable source](https://ui.shadcn.com/docs). Its [registry accepts any framework](https://ui.shadcn.com/docs/registry). The July change made [Base UI the default for new projects](https://ui.shadcn.com/docs/changelog/2026-07-base-ui-default), with Radix still supported and [React Aria available](https://ui.shadcn.com/docs/changelog/2026-07-react-aria). Those are three choices of underlying React controls. [Base UI has stable releases through 1.9.0](https://base-ui.com/react/overview/releases). A project adopting it still owns the copied code and must reconcile local edits with upstream fixes.

Two concrete controls expose the integration work.

- **Command menu.** The [shadcn example](https://ui.shadcn.com/docs/components/base/command) uses [cmdk](https://github.com/dip/cmdk), which leaves virtualization to the caller. Try returning a short ranked list of matches and keeping the active result mounted. Even with Base UI selected, [cmdk 1.1.1](https://registry.npmjs.org/cmdk/1.1.1) pulls in Radix packages.
- **Editable grid.** The [data table guide](https://ui.shadcn.com/docs/components/base/data-table) teaches how to compose a table with TanStack Table. A spreadsheet-like grid adds directional navigation, selection and a way to enter and leave editing. The [W3C grid pattern](https://www.w3.org/WAI/ARIA/apg/patterns/grid/) puts one stop in the Tab order and leaves internal focus movement to the implementation.

Solid’s [stable 2.0 announcement](https://www.solidjs.com/blog/solid-2-0-the-long-hold/) dates to 16 November, with [2.0.5](https://github.com/solidjs/solid/releases/tag/solid-js@2.0.5) following in December. [Kobalte 2](https://github.com/kobaltedev/kobalte) supplies compatible accessible primitives. [cmdk-solid 1.2.0](https://registry.npmjs.org/cmdk-solid/1.2.0) declares Solid 1 and Kobalte below 1. Budget for assembling a palette from primitives in a Solid 2 trial. Package ranges establish declared compatibility only.

The [Svelte community port](https://www.shadcn-svelte.com/docs) and [Vue port](https://github.com/unovue/shadcn-vue) maintain their own components. Both publish TanStack table recipes ([Svelte](https://www.shadcn-svelte.com/docs/components/data-table), [Vue](https://www.shadcn-vue.com/docs/components/data-table)). [Virtua 0.56.0](https://registry.npmjs.org/virtua/0.56.0) declares support for both, so a trial could reuse the same virtual list library across all four frameworks.

## Where Rust would run

| Approach | What it buys | What to verify |
| --- | --- | --- |
| Rust behind a web UI | Tauri can [stream data from Rust](https://v2.tauri.app/develop/calling-frontend/) while keeping the web component ecosystem. | Compare batched updates with individual messages. A browser still needs a way to reach the data. |
| Rust driving the DOM | [Leptos](https://book.leptos.dev/web_sys.html) compiles to WebAssembly and uses bindings for browser and JavaScript APIs. [Dioxus](https://github.com/DioxusLabs/dioxus) targets browser WebAssembly and desktop/mobile webviews. It labels its WGPU renderer experimental. | Measure first load over a phone connection and the work to integrate a rich text editor, including selection, clipboard and composition. |
| Rust drawing the interface | [GPUI](https://gpui.rs/) handles desktop windows, actions and key bindings. [GPUI Kit](https://github.com/longbridge/gpui-kit) offers virtual tables and editing. [GPUI on the web](https://gpui.rs/docs/platforms/web/) uses WebAssembly with WebGPU or WebGL2. | Test browser text selection and assistive technology independently of [desktop AccessKit support](https://gpui.rs/docs/app/accessibility/). The gallery’s shared-memory workers require cross-origin isolation. Check whether the app needs them. Native phone support remains unverified. |
| A declarative UI with Rust logic | [Slint](https://github.com/slint-ui/slint) lists desktop, Android and iOS targets and publishes WebAssembly demos. | Try the editable grid and screen reader on a phone browser. A running demo establishes little about complex editing. |

## Starting with a desktop application

[Zed describes how it ported GPUI to the web for Delta](https://zed.dev/blog/gpui-own-repository). The same Rust UI code draws a desktop thread and the page that opens when someone follows a shared link. This gives us a concrete example of desktop code reaching a browser through WebAssembly. A founder editing a contact on a phone still needs a separate test.

Compare GPUI on desktop and the web with the same task in a browser and a packaged web app. Paste a list of leads, correct one name with an input method editor, filter the list while an import runs, then open a record link on a phone and add a note. Include a keyboard-only pass and a screen reader pass. Switch to a third-party app and back, checking focus and selection. Record any platform-specific controls needed to finish the task.

Measure time to the first editable record on a cold phone load alongside desktop input latency and memory use. Then use the same controls for a second block. Count what the team had to build again, including accessibility and touch behavior. A component library earns its place through the work it saves across both blocks.

## A phone browser and an installed app

For the browser, try a list leading to a full-screen record with a visible actions menu. Check direct links, Back, text selection, rotation and whether the software keyboard covers Save. Verify [touch target sizes and spacing](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html). Preserve record identity and available actions across layouts.

Later, [Tauri mobile plugins](https://v2.tauri.app/develop/plugins/develop-mobile/) can call Swift or Kotlin. [Capacitor](https://capacitorjs.com/docs) offers a separate mobile container for web apps. Both paths can use the touch layout. [React Native](https://reactnative.dev/docs/intro-react-native-components) renders platform views, so budget for a separate set of controls even if React state and domain logic carry over. [Expo DOM components](https://docs.expo.dev/guides/dom-components/) can embed particular web screens in a webview.

## A comparison that could change the choice

These are proposed experiments. No Snowblocks build was benchmarked.

1. **Hold the UI constant.** Replay a fixed contact list and draft stream in packaged Tauri 2 on macOS and Linux, then in Chromium on the same machines. Start with local fixture data. Add host delivery in a second pass. Record engine, GPU, OS, display refresh rate and release build settings.
2. **Hold the engine constant.** Run the same row template, Virtua list, data and search algorithm in React and Solid 2. Measure median and 95th percentile time from key press to visible selection, missed frames while scrolling, first usable screen and memory after repeated navigation. Separate time in search, framework work, layout and paint. Compare the work to build and maintain the real controls separately.
3. **Try to break selection.** Reorder, delete or scroll away the triggering row while the menu is open. Escape should [restore focus to a logical target](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/). Enter during input composition should never execute a command. Verify with a keyboard and screen reader, then repeat the task by touch in iOS Safari and Android Chrome.
4. **Follow the measured delay.** If the same UI stalls only in one engine, try the packaged Chromium alternative. If search dominates both builds, change the query path. If both meet the interaction goals, compare the cost of shipping a second block with the same keyboard and accessibility behavior.
