# Snowblocks

See [README.md](README.md) for the product idea. Keep internal planning in Notion.

## Agent skills

### Issue tracker

Track work in Artheon’s Snowblocks project in Notion. See [issue-tracker.md](docs/agents/issue-tracker.md).

### Product research

Before designing an official block, study real user journeys in one to three relevant products. Follow [product-research.md](docs/agents/product-research.md).

### Engineering

- Start with a failing example of what a user or caller can observe. Use synthetic data and expected results independent of the implementation. Keep private records, credentials and agent transcripts out of Git.
- Verify the affected behavior during development. Before handing off a spec, review the integrated change and report what you ran and what remains unverified.
- When a correction repeats, prevent it through the design, types or an automated check. Show that the check catches the original mistake. Reserve written rules for judgment calls.
- For delegated work, verify the repo, base commit and required skills before starting. Confirm the commits are preserved on the integration branch before removing a worktree.

### UI checks

- When a visual or manual check would help, use your browser tools against the local app. Focus on layout, styling and key interactions. When asked to test a full journey, follow the main happy path.
- Have a Codex subagent use Computer Use only when the user requests it or the spec changes Tauri-specific behavior. Test that behavior in the running desktop app.

### Triage labels

Use the five default labels in [triage-labels.md](docs/agents/triage-labels.md).

### Domain docs

Use one glossary and one set of decision records. See [domain.md](docs/agents/domain.md).
