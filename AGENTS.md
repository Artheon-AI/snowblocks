# Snowblocks

See [README.md](README.md) for the product idea. Keep internal planning in Notion.

## Agent skills

### Issue tracker

Track work in Artheon’s Snowblocks project in Notion. See [issue-tracker.md](docs/agents/issue-tracker.md).

### Product research

Before designing an official block, study real user journeys in one to three relevant products. Follow [product-research.md](docs/agents/product-research.md).

### Engineering

- Start with a failing example of what a user or caller can observe. Use synthetic data and expected results independent of the implementation. Keep private records, credentials and agent transcripts out of Git.
- Verify the affected behavior during development. Before handing off a spec, review the integrated change and exercise its main user journey. Report what you ran and what remains unverified.
- When a correction repeats, prevent it through the design, types or an automated check. Show that the check catches the original mistake. Reserve written rules for judgment calls.
- For delegated work, verify the repo, base commit and required skills before starting. Confirm the commits are preserved on the integration branch before removing a worktree.

### Desktop visual testing

- Have a Codex subagent use Computer Use to exercise the main journey in the running app. Inspect screenshots at key steps and repeat the flow after fixes.
- Use one action per call when the next step depends on the result. Batch up to five predictable actions at a time, then read the UI state. If a call stalls or hits the MRTR limit, reconnect and check what took effect before continuing. A failed batch may have partially run.
- If Computer Use is unavailable or keeps failing, replay the flow with scripted input and compare before-and-after screenshots. Use WebKit (`WKWebView`) for React/Tauri or GPUI’s `VisualTestAppContext` on macOS for GPUI. Report which path ran and which native interactions remain unverified.

### Triage labels

Use the five default labels in [triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Use one glossary and one set of decision records. See [domain.md](docs/agents/domain.md).
