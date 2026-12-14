# From a laptop to an always-on workspace

[All studies](../README.md) · 13 December 2026

**Update · 14 December 2026** — After trying both prototypes, we chose React for the shared web interface, Tauri for desktop and Rust for the backend. The chapters below record the research that informed that decision.

A founder edits the last line of a campaign brief, immediately asks an agent to prepare drafts and closes the laptop. Later, they open a draft on their phone. Did the agent see that last line? Did the work keep running? Which account will send the message?

## Follow the brief

1. **Edit it.** [What makes Linear feel fast?](linear.md) separates immediate feedback from the moment another client sees a change. It follows Linear’s offline behavior, rendering work and recovery from stale data.
2. **Hand it to an agent.** [Who can use a connected account?](agents.md) follows permissions across a personal agent, a connected tool and an unattended run. It also examines where model subscriptions enter the picture.
3. **Close the laptop.** [What has to keep running?](host.md) compares a local installation with a VPS, including the move between them. It checks Rust, Go and TypeScript against the same packaging, storage, authentication and recovery needs.
4. **Review on a phone.** [Can a keyboard-driven desktop workspace also work on a phone?](frontend.md) compares webviews, React, Solid, shadcn/ui, Rust UI options and routes to installed mobile apps.
5. **Add another block.** [Which controls can we reuse?](controls.md) checks the libraries behind a lead grid, campaign charts, editing and scheduling, including a version mismatch in the GPUI ecosystem.

## One experiment that connects the chapters

Use the same synthetic customer list and brief throughout. Keep the last line distinctive. Check what the founder saw, which version reached the agent and which version the reviewer opened. Repeat with a delayed save, an unavailable laptop and a revoked mailbox connection. Measure how quickly the interface responds separately from how long it takes the change to reach the next person.

This study drew on documentation, source material and published measurements. The end-to-end experiment above remains a proposal. [Study 001](../001-market-landscape/README.md) covers the business workflows behind these examples.
