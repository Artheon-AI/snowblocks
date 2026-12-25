# From a download to a working agent

[All studies](../README.md) · 25 December 2026

Someone finds Snowblocks, installs it on a server, a Mac mini or a laptop, updates it months later and connects their own agent. This study compares how other self-hosted products handle each step.

1. **Set up a server.** [How setup installs and runs a server](setup.md) compares ways to provide PostgreSQL, reach a machine without a public address and update safely.
2. **Download and update.** [Downloads, releases, updates and versions](releases.md) covers install channels, signing and what happens when an app and a server differ in age.
3. **Connect an agent.** [An MCP server for a person's own agent](mcp.md) covers the protocol, the Rust SDK, sign-in, tool design and context size.
4. **Choose the agent.** [Which agents reach which Snowblocks](agent-reach.md) follows local agents, chat apps and cloud sandboxes to a public server, a private network and a laptop.
5. **Stay safe over time.** [Old versions, security fixes and automatic updates](old-versions.md) asks what an old version can do after a fix, and when a server should update itself.

The study rests on documentation and source code. Small trials, of the bundled PostgreSQL and of agents that sign in to a server on a laptop and on a rented machine, are described in the first and fourth chapters. Its recommendations are proposals and not decisions.
