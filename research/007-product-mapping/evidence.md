# Which captures let a designer answer questions offline?

[Study](README.md) · 17 December 2026 · [Discovery](discovery.md) · [Capture skills](capture-skills.md) · [Product models](product-models.md)

This comparison draws on public documentation, releases, code and issue reports. No product was opened or third-party code run. The capabilities below describe each tool in its own environment. See [T3 limits](sessions.md) before assuming a format is available.

## At a glance

- **No single artifact answers every question.** A screenshot shows layout and visual hierarchy. An accessibility snapshot gives names, roles, states and structure as text that can be searched and compared. A step log records intent and order. A trace can add diagnostic context in an owned test environment. Video shows timing and motion. Link selected views by step number. *(inferred)*
- **Playwright combines several views in one trace.** Since 1.63 (Sept 2026), a trace can record a DOM snapshot, an aria snapshot and a screenshot on every action, and the viewer shows the screenshot and the tree side by side ([release notes](https://github.com/microsoft/playwright/blob/d4b2d94168e1ccf49a2e1105cef3f2fec7f342a0/docs/src/release-notes-js.md#version-163)). The [1.59 notes](https://github.com/microsoft/playwright/blob/d4b2d94168e1ccf49a2e1105cef3f2fec7f342a0/docs/src/release-notes-js.md#L1050-L1077) already describe command-line trace analysis. *(documented)*
- **Accessibility refs are not durable identifiers.** Playwright MCP refs such as `e5` are "unique within a single snapshot" and "valid until the page changes" ([MCP snapshots](https://playwright.dev/mcp/snapshots)). Chrome DevTools MCP uids carry the same warning ([tool reference](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/88feb9b5e4b9695dc003f5aa93160b9d914ee1db/docs/tool-reference.md#take_snapshot)). An offline map must key elements by role, name and path. *(documented)*
- **Treat traces, HAR files and storage state as sensitive.** A trace holds request headers and bodies, and HAR files carried the session tokens used in the 2023 Okta support breach ([Cloudflare](https://blog.cloudflare.com/introducing-har-sanitizer-secure-har-sharing/)). Exclude them from product walkthroughs. *(documented / reported)*
- **Redaction fails in predictable places.** Examples are password fields that become text fields, attributes, `<select>` values, canvas, full-snapshot code paths and OCR classifiers that rely on surrounding labels. Minimize at capture time and review every derivative. *(documented / reported, details below)*
- **Desktop capture depends on the application.** A screenshot can show what an incomplete accessibility tree missed. Commercial guides can help with cross-window sequences. Continuous recording increases exposure to unrelated activity.

## Capture methods compared

| Method | Representative tools (license) | What it stores | Answers well | Cannot answer or risky |
| --- | --- | --- | --- | --- |
| Step recorder (storyboard) | Windows Steps Recorder (deprecated), Scribe, Tango (commercial) | A screenshot and an auto-written sentence per click | Order of steps, what a new user sees, a quick human review | Hidden state, exact labels, states that were never clicked. Exports and redaction are gated by plan |
| Screenshot | Any. Playwright `screen` snapshots, Peekaboo `see` | Pixels | Layout, density, visual hierarchy, empty and error states | Text search depends on OCR. Leaks anything visible on screen |
| Accessibility snapshot | Playwright aria snapshot (Apache-2.0), Chrome DevTools MCP `take_snapshot` (BSD-3), agent-browser (Apache-2.0), macOS AX and Windows UIA | Roles, names, states, nesting and optional boxes, as YAML or JSON | Inventory of actions, labels and wording, required fields, diffs between states. Cheap to index | Visual design, canvas content, poorly labelled custom widgets. Refs expire |
| DOM snapshot / MHTML | Playwright trace, Mind2Web raw dump | Serialized document and selected resources | Wording and structure at a moment in time | May include private text that was never visible. Do not collect for this study |
| Playwright trace | `trace.zip` (Apache-2.0) | Per-action DOM, aria and screen snapshots, network, console, source | Replaying an exploration action by action. Agents can query it through the `trace` CLI | Secrets in headers and bodies. Not portable outside Playwright |
| Video | Playwright screencast (VP9 WebM or AV1 MP4), Chrome DevTools MCP `screencast_start`, Snipping Tool | Frames over time | Motion, latency, transitions, toasts | Searching. Gemini samples 1 fps by default, which can miss fleeting UI |
| HAR | Browser network archive | HTTP requests and responses | Diagnostics for owners of instrumented systems | Credentials and payloads. Out of scope |
| Session replay | rrweb (MIT), PostHog, Sentry, Datadog | DOM mutation event stream | Real users' paths at scale, rage clicks | Needs instrumentation inside the product, so it rarely fits competitor research. Masking is fragile |
| Desktop history | screenpipe, Microsoft Recall | Indexed history, with different capture triggers and data types | Finding a prior moment | May include unrelated windows or personal content |
| Demonstration recorder | openadapt-capture (MIT), Chrome DevTools Recorder | Input events, screenshots, window metadata, replayable steps | Exact input sequences and replay | Records intent only when the operator narrates it |

## Web capture in detail

**Playwright aria snapshots.** The [aria snapshot docs](https://github.com/microsoft/playwright/blob/d4b2d94168e1ccf49a2e1105cef3f2fec7f342a0/docs/src/aria-snapshots.md) define a YAML tree of roles and accessible names. Recent releases made it better suited to offline maps:
- 1.60 added `boxes` for bounding boxes. 1.63 added `ariaSnapshotJSON`. 1.65 dropped text the browser does not render. The pinned 1.66 notes describe how Playwright marks `[required]` controls and prints links relative to `baseURI` in AI mode ([release notes](https://github.com/microsoft/playwright/blob/d4b2d94168e1ccf49a2e1105cef3f2fec7f342a0/docs/src/release-notes-js.md)).
- MCP's `browser_snapshot` accepts `depth`, `target`, `boxes` and `filename`, and `browser_find` returns only the matching subtrees ([MCP snapshots](https://playwright.dev/mcp/snapshots)).

Snapshot expectations can change between releases (1.65 and 1.66 both changed their output). A map that compares snapshots should therefore record the Playwright version with each capture. *(documented, recording the version is inferred)*

**Playwright traces.** `tracing.start({ snapshots: { dom, aria, screen } })` captures each action before, during and after it ([tracing API](https://github.com/microsoft/playwright/blob/d4b2d94168e1ccf49a2e1105cef3f2fec7f342a0/docs/src/api/class-tracing.md)). The `playwright-trace` skill bundled with playwright-core 1.65 lists `trace actions`, `trace action <id>`, `trace requests`, `trace request <id>` (headers and body) and `trace snapshot <id>` ([SKILL.md on unpkg](https://unpkg.com/playwright-core@1.65.0/lib/tools/skills/playwright-trace/SKILL.md)). That makes a trace an artifact an agent can query offline. It also confirms that the trace contains request bodies and headers. HAR and trace recordings include WebSockets since 1.61. *(documented)*

**Precedent at scale.** [Mind2Web’s archive layout](https://github.com/OSU-NLP-Group/Mind2Web#raw-dump-with-full-traces-and-snapshots) separates session-level network archives and video from task-level traces, before and after documents and extracted content. Its [dataset card](https://huggingface.co/datasets/osunlp/Mind2Web) covers the dataset. The useful idea is to link evidence at the right level. Session archives are outside the scope of these walkthroughs.

**Video.** Playwright 1.64 added an `fps` option and CSS-styled action overlays. 1.66 records AV1 MP4 in Chromium without FFmpeg ([release notes](https://github.com/microsoft/playwright/blob/d4b2d94168e1ccf49a2e1105cef3f2fec7f342a0/docs/src/release-notes-js.md#version-166)). Playwright MCP's `browser_video_chapter` inserts titled chapter cards ([README](https://github.com/microsoft/playwright-mcp/blob/5b6f4fc2ab044b3029b0910bb187e1b2f34241d7/README.md)), so one recording can be segmented by step number. Gemini samples 1 fps by default ([video understanding](https://ai.google.dev/gemini-api/docs/generate-content/video-understanding)). Answers drawn from video should therefore be checked against a step screenshot. *(documented, checking is inferred)*

**Other formats worth knowing.**
- The [Chrome DevTools Recorder](https://developer.chrome.com/docs/devtools/recorder/reference) exports JSON or `@puppeteer/replay` scripts with selectors, which works as a portable replay log.
- [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp/blob/88feb9b5e4b9695dc003f5aa93160b9d914ee1db/docs/tool-reference.md) offers `take_snapshot` (the a11y tree with uids, plus `filePath` and `verbose`) and `screencast_start` (MP4, optionally including browser UI). It also returns condensed performance insights, a better source for latency questions than video.
- [agent-browser](https://github.com/vercel-labs/agent-browser/tree/879d395ebe80cb7f81d4725341d76e478bbc7844) uses the same accessibility-tree-with-refs model from a shell. *(documented)*

## Session replay

[rrweb](https://github.com/rrweb-io/rrweb/blob/ec5822dada059cef9826c0665e2d0bb46d30de59/guide.md) (MIT) records a full DOM snapshot followed by incremental mutation events. PostHog, Sentry and others build on it. By default it masks only `password` inputs (`maskInputOptions: { password: true }`, `maskAllInputs: false`). The defaults differ widely between products:
- [Sentry](https://docs.sentry.io/platforms/javascript/session-replay/privacy/) masks all text and blocks all media on the client by default. It calls its server-side scrubbing "best effort".
- [PostHog](https://posthog.com/docs/session-replay/privacy) masks inputs by default. It warns that "click to show password" buttons turn the field's type to `text`, which reveals the password.

Historical rrweb issue reports identify cases to retest on the exact version in use.
- attributes are not masked by `maskTextSelector: '*'` ([#1361](https://github.com/rrweb-io/rrweb/issues/1361), [#1581](https://github.com/rrweb-io/rrweb/issues/1581))
- `maskInputFn` is ignored in the full snapshot ([#1385](https://github.com/rrweb-io/rrweb/issues/1385))
- `<select>` options are not masked ([#456](https://github.com/rrweb-io/rrweb/issues/456))
- canvas blocking fails across engines ([#2007](https://github.com/rrweb-io/rrweb/issues/2007))

The foundational [Princeton study](https://freedom-to-tinker.com/2017/11/15/no-boundaries-exfiltration-of-personal-data-by-session-replay-scripts/) (2017) found passwords leaking through text-type login fields and concluded that publishers must "diligently check and scrub all pages". *(documented / reported)*

Instrumentation belongs in a controlled first-party test. It falls outside an authorized third-party UI walkthrough. *(inferred)*

## Desktop capture

- **Steps Recorder** (`psr.exe`) produced exactly the storyboard this study wants: screenshots plus generated step text. Microsoft [deprecated it](https://support.microsoft.com/windows/apps/steps-recorder-deprecation) and points users to the Snipping Tool's screen recorder, which has no step log. *(documented)*
- **Scribe and Tango.** [Scribe Pro](https://support.scribehow.com/hc/en-us/articles/9238253975453-More-on-Pro-Plan-features) supports mixed desktop and browser capture, cropping and manual redaction. Its [Markdown export](https://support.scribehow.com/hc/en-us/articles/9254133020189-Exporting-a-Scribe-to-Markdown) is static. Tango offers [desktop step capture](https://help.tango.ai/en/articles/6218179-will-the-desktop-app-work-with-the-programs-i-use) and [Markdown export](https://help.tango.ai/en/articles/5971649-can-i-export-a-workflow-with-markdown). Both vendors list Markdown on Pro and Enterprise. Test exported media with access removed before relying on portability. *(documented, portability check proposed)*
- **screenpipe** ([README @3d24b2f](https://github.com/screenpipe/screenpipe/blob/3d24b2f646626e1dc0bec301eacff1ced3fc8ee1/README.md)) captures on events (app switch, click, typing pause, scroll) rather than continuously. Each capture pairs a screenshot with the accessibility tree at the same timestamp, with OCR as a fallback. The index is SQLite FTS5, and a REST API on localhost and an MCP server expose it. Its [LICENSE.md](https://github.com/screenpipe/screenpipe/blob/3d24b2f646626e1dc0bec301eacff1ced3fc8ee1/LICENSE.md) is now a commercial source-available license with a 7-day organizational evaluation, so the older "MIT" listings are out of date. Event-triggered capture and full-text search are relevant ideas. *(documented)*
- [openadapt-capture](https://github.com/OpenAdaptAI/openadapt-capture/blob/dc0509fc37d4c4b5d4c1a7d52ff8483c895773c2/README.md) (MIT) pairs actions in SQLite with before and after frames from a separate video. It needs FFmpeg and platform permissions. Reading a frame from the local bundle is different from reproducing a click on a changed desktop. *(documented)*
- **[Peekaboo](https://github.com/openclaw/Peekaboo/tree/f967ae8cbd3fc75cb8f0eb9b75f9a6c05c568aec)** (MIT, macOS 15+) and the smaller [peek](https://github.com/alexmx/peek) return an annotated screenshot plus element IDs from the AX tree. The IDs belong to a snapshot, like Playwright refs. *(documented)*
- **Sparse trees.** [Screen2AX](https://arxiv.org/abs/2507.16704) studies incomplete macOS accessibility support. [UFO2](https://arxiv.org/abs/2504.14603) combines Windows UI Automation with vision. Record unavailable labels as gaps. Visual guesses about icon meaning remain inferences. *(reported, recommendation inferred)*

## Indexing and redaction failure modes

1. **Context-dependent classifiers miss data.** Microsoft Recall's sensitive-information filter caught a card form on a real checkout page. It missed the same fields when words like "checkout" were removed, and missed numbers typed into Notepad ([The Register, Aug 2025](https://www.theregister.com/2025/08/01/microsoft_recall_captures_credit_card_info/)). Redaction after capture with OCR or classifiers is a backstop, not a control. *(reported)*
2. **Secrets hide in network archives.** Even with tools such as the [Cloudflare HAR sanitizer](https://github.com/cloudflare/har-sanitizer) (Apache-2.0, client-side), [Okta warns](https://support.okta.com/help/s/article/sanitizing-http-traces) that fields with unusual names can be missed. Treat any token in a shared archive as exposed. *(documented)*
3. **Prompt-level masking is not a security boundary.** Playwright MCP's `secrets` and `redactUrlParams` replace values in tool responses, but the README calls them "a convenience and not a security feature" ([README](https://github.com/microsoft/playwright-mcp/blob/5b6f4fc2ab044b3029b0910bb187e1b2f34241d7/README.md)). Do not assume the same protection for screenshots, traces or videos. *(documented)*
4. **Captured content carries instructions.** Accessibility trees and screenshots both carry text written by the page ([AT injection, 2025](https://arxiv.org/abs/2507.14799), [TRAP, 2025](https://arxiv.org/abs/2512.23128)). A 2026 crawl of 1.2B URLs found 15.3K confirmed injections, mostly hidden from users ([arXiv 2604.27202](https://arxiv.org/abs/2604.27202)). An indexed product map must label captured text as untrusted data. *(reported)*
5. **Ephemeral identifiers and drift.** Refs and uids expire. Snapshot formats change between minor releases. Index by role, name, ancestor path, URL pattern and capture version. *(documented / inferred)*
6. **Video is opaque to search.** Without per-step chapters or a linked screenshot, a later question about one label requires watching the video or re-running the model. *(inferred)*

## Which later questions can be answered safely?

"Safe" here means two things: the answer is grounded in the artifact, and the artifact can live in shareable storage once redacted.

| Later question | Best artifact | Candidate after review? | Notes |
| --- | --- | --- | --- |
| What does screen X contain and what is its primary action? | Screenshot + aria snapshot | Yes, with synthetic data | Aria gives exact labels. The screenshot gives emphasis |
| What is the exact wording of a label, error or empty state? | Aria snapshot (text search) | Yes | Fails on canvas and unlabelled widgets |
| Which fields are required and which states are disabled? | Aria snapshot (1.66 `[required]`, states) | Yes | Record the Playwright version |
| What order of steps gets a new user to the first result? | Step log + storyboard screenshots | Yes | The log carries intent. Recorders do not |
| What carried over after switching screens (selection, filters)? | Before/after aria snapshots + log row | Yes | Diff the trees and check the destination |
| How long did it take, and what animated? | Video with chapters, DevTools performance insight | Usually | Check fleeting UI against a frame |
| Did a handoff complete? | Target-side receipt or record linked to the source | After review | A request or source notification alone cannot prove it |
| What happens with real data volumes or other roles? | None of these | — | Needs a new capture. Mark as untested |
| Where do real users struggle? | Session replay | Only with appropriate authorization and privacy controls | Even replay cannot establish intent |

## What Snowblocks could take

- **Two tiers.** Keep raw captures restricted and short-lived. For later readers prefer a reviewed excerpt with its stable evidence number, synthetic context, transition, screenshot where it adds information, and selected visible labels. Exclude archives, auth state and unreviewed output. *(inferred)*
- **Mask before capture.** Use test accounts and synthetic records, and treat redaction after capture as a backstop only. *(inferred)*
- **Stable keys.** Store role, name, path, URL pattern, product version, date and tool version with every element reference. Never store a raw ref. *(inferred)*
- **Desktop fallback.** Pair a screenshot with the AX or UIA tree when the app exposes one. Record "tree sparse, vision only" as a limit on the evidence rather than filling gaps by inference. *(inferred)*
- **Provenance labels.** Mark each indexed passage observed, documented, inferred or untested, per [product-research.md](../../docs/agents/product-research.md), and mark captured page text as untrusted. *(inferred)*

**What would change this.** Compare a local storyboard export and a numbered log on the same retrieval questions. Prefer the cheaper capture if the reader can still locate the exception, check its wording and explain the destination without reconnecting.
