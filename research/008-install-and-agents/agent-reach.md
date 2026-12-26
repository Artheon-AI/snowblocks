# Which agents reach which Snowblocks

25 December 2026. Follows [the MCP study](mcp.md), which puts MCP over HTTP at `<address>/mcp` with our own OAuth. Section "Tried" says what was run. Marks: **[documented]** vendor docs or a public report, **[source]** read in code, **[inferred]** my reasoning.

## Recommendation

1. Serve `/mcp` over HTTP with OAuth. It covers every coding agent on a person's machine.
2. Add `snowblocks mcp` (stdio) as a thin forwarder to `/mcp`, and ship it inside the desktop app for Claude Desktop.
3. In cloud sandboxes without a connector, use the [CLI](../../docs/adr/0006-command-line.md) and its link and code.
4. No pasted access token in the first release.
5. Promise cloud chat apps only for a server **with a domain**.

**The strongest case against (4).** Nobody can sign in to an unattended run. [`claude -p` cannot run OAuth](https://code.claude.com/docs/en/mcp), [GitHub Copilot's cloud agent has no OAuth for remote servers](https://docs.github.com/en/copilot/concepts/agents/coding-agent/mcp-and-coding-agent) **[documented]**, and our [login waits 10 minutes](../../apps/server/src/accounts/terminals.rs) for a person **[source]**. A token in a header would open GitHub Actions, scheduled jobs and Managed Agents at once, and [n8n](https://docs.n8n.io/connect/connect-to-n8n-mcp-server/) and [Linear](https://linear.app/docs/mcp) offer one **[documented]**. It may be worth more than (2). If unattended agents matter on day one, build the token first.

**Against (2).** Others leave Claude Desktop to the third-party [`mcp-remote` bridge](https://github.com/coddingtonbear/obsidian-local-rest-api) and write no code **[documented]**.

## Should cloud chat apps need a public server?

Right about laptops and Tailscale, with four corrections.

| Point | Evidence |
| --- | --- |
| Chat apps call from the vendor's cloud, [on port 443 only for Claude](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) | **[documented]** |
| A public IP may not be enough. ChatGPT [refused `https://<ip>/mcp` without sending one request](https://github.com/getcahut/cahut/pull/125), and the same server worked at its domain | **[documented]**, one third-party report |
| ChatGPT offers custom servers to [Business, Enterprise and Edu](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt), on the web | **[documented]** |
| Do not enforce it in code. An owner who turns on Funnel or a vendor tunnel has made their own choice, and it then works | **[inferred]** |

## Matrix

**yes**: add the address and approve once. **step**: one more thing, named. **?**: unverified. Laptop means the agent is on that laptop, or cannot reach it.

| Agent | Domain | Bare public IP | Tailscale only | Laptop (loopback) |
| --- | --- | --- | --- | --- |
| Claude Code, also the [Desktop app's Code tab](https://code.claude.com/docs/en/desktop) | yes | yes **[inferred]** | yes, on the tailnet | yes, [`http` on loopback](https://code.claude.com/docs/en/mcp) |
| Codex CLI, IDE, [ChatGPT desktop app's shared config](https://learn.chatgpt.com/docs/extend/mcp) | yes | yes **[inferred]** | yes | yes **[inferred]** |
| [opencode](https://opencode.ai/docs/mcp-servers/) | yes | yes **[inferred]** | yes | ? plain `http` |
| [Cursor](https://docs.grok.com/build/agents-window/mcp) | yes | ? | yes **[inferred]** | yes **[inferred]** |
| [Antigravity](https://antigravity.google/docs/mcp) | yes | ? | ? | ? not documented |
| Claude Desktop chat | yes, [connector](https://claude.com/docs/connectors/custom/add-unlisted) | ? connector, or step: `snowblocks mcp` | step: `snowblocks mcp` | step: `snowblocks mcp` |
| claude.ai web and mobile | yes | ? | no, or step: Funnel | no |
| ChatGPT web | yes, business plans | no (the report) | no, or step: Funnel or tunnel | no |
| Claude Code on the web | yes, connector | ? | no, or step: Funnel | no |
| Codex cloud | step: CLI | ? | step: [Tailscale VPN](https://learn.chatgpt.com/docs/environments/cloud-environments) and CLI | no |
| Cursor cloud agents | yes | ? | no over HTTP **[inferred]** | no |
| Claude Managed Agents | step: bring OAuth tokens | ? | no | no |
| GitHub Actions | no for MCP without a token | same | same | no |
| Another VPS, over SSH | step: paste the redirect URL | same **[inferred]** | step: same, VPS on the tailnet | no |
| On the server itself, over SSH | step: same, with the **shared** address | same | same | not applicable |

- Give an agent on the server the shared address, not `127.0.0.1`: the consent page must open in the person's browser **[inferred]**. Each [address has its own sessions](../../docs/adr/0007-addresses.md) **[source]**.
- Headless sign-in is documented for [Claude Code](https://code.claude.com/docs/en/mcp) (`claude mcp login --no-browser`, needs `ssh -t`), [Codex](https://learn.chatgpt.com/docs/extend/mcp) and [opencode](https://opencode.ai/docs/mcp-servers/): open the URL anywhere and paste the redirect back **[documented]**.
- IP certificates are [ordinary, six-day certificates](https://letsencrypt.org/2026/01/15/6day-and-ip-general-availability) **[documented]**. Which clients accept an IP host is otherwise untested.

## Cloud sandboxes

| Where | Gets MCP by | Network | Sign-in and secrets |
| --- | --- | --- | --- |
| [Claude Code on the web](https://code.claude.com/docs/en/cloud-environments) | claude.ai connector, or a committed `.mcp.json` (one repository) | Connectors skip the allowlist. Everything else needs our host allowed under **Limited** (or named on a network secret), or **Full** | Connector: OAuth at claude.ai. [Network secrets](https://code.claude.com/docs/en/cloud-environments) add a header outside the VM; plain variables are visible **[documented]** |
| [Codex cloud](https://learn.chatgpt.com/docs/environments/cloud-environments) | MCP setup for tasks is not described. Use the CLI | Restricted to listed domains; the [older setup](https://learn.chatgpt.com/docs/cloud/internet-access) is offline by default and can block `POST` | Network secrets on port 443; a Tailscale VPN option **[documented]** |
| [Cursor cloud agents](https://docs.grok.com/build/agents-window/cloud-agent/capabilities) | Web dropdown or team dashboard. HTTP is proxied by Cursor, stdio runs in the VM | [Allowlist modes](https://docs.grok.com/build/agents-window/cloud-agent/security-network) for the VM | OAuth per user, or stored headers **[documented]** |
| [Managed Agents](https://platform.claude.com/docs/en/managed-agents/mcp-connector) | `mcp_servers` on the agent | `limited` needs our host or [`allow_mcp_servers`](https://platform.claude.com/docs/en/managed-agents/environments) | [Vault](https://platform.claude.com/docs/en/managed-agents/vaults): OAuth tokens you obtain (Anthropic refreshes them) or a static bearer **[documented]** |
| GitHub Actions | [`--mcp-config`](https://github.com/anthropics/claude-code-action/blob/main/docs/configuration.md), or Codex [`config.toml`](https://learn.chatgpt.com/docs/extend/mcp) | Open on hosted runners **[inferred]** | Repository secrets; needs a static token **[inferred]** |

**CLI in a sandbox** **[inferred]**: install it, allow our host, run `snowblocks login <address>`, give the link and code to the person, run the `next_command`. It [works without a browser there](../../apps/cli/src/login.rs) **[source]** and needs no new sign-in code. Costs: once per fresh sandbox, full access, a release to download, and no token variable in the CLI today **[source]**.

## Laptops and Claude Desktop

- Claude Desktop's config [starts programs](https://modelcontextprotocol.io/docs/develop/connect-local-servers); its docs show no local HTTP entry. [Desktop extensions (`.mcpb`) are stdio only](https://claude.com/docs/connectors/building/mcpb) **[documented]**. HTTP servers from managed settings exist for [organizations' third-party deployments](https://code.claude.com/docs/en/desktop), not for a person.
- [`mcp-remote`](https://github.com/geelen/mcp-remote) would bridge it with no code of ours. It needs Node, keeps tokens in `~/.mcp-auth`, and had a [critical command injection, fixed in 0.1.16](https://github.com/advisories/GHSA-6xpm-ggf7-wc3p) **[documented]**. Fine as a stopgap, not as our setup.

**Proposed path for someone with only the desktop app** **[inferred]**:

1. The app ships the `snowblocks` program and has a **Connect Claude Desktop** button.
2. The button runs `snowblocks login` for the local address and opens the approval page. The person allows it in the browser.
3. It adds `command: <path>/snowblocks, args: [mcp, --on, <address>]` to Claude Desktop's config and asks them to restart it.

A `.mcpb` file holding the same program is the other way ([binary servers are allowed](https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md)), but the [directory takes none](https://claude.com/docs/connectors/building/mcpb) and third-party deployments [turn extensions off](https://claude.com/docs/third-party/claude-desktop/configuration-changelog) **[documented]**. Today the desktop app [is not bundled](../../apps/desktop/tauri.conf.json) **[source]**, and a terminal session [ends after 30 days](../../apps/server/src/accounts/terminals.rs), so they would approve monthly.

## Forwarder or shared table

`snowblocks mcp` needs nothing extracted. The CLI crate already has the [sign-in file](../../apps/cli/src/store.rs), [keychain](../../apps/cli/src/keychain.rs), [instance check](../../apps/cli/src/session.rs) and [version check](../../apps/cli/src/app.rs). It needs a new module and one raw `POST` beside today's [operation-shaped send](../../apps/cli/src/instance.rs) **[source]**.

| | Forwarder to `/mcp` | Actions run inside the CLI |
| --- | --- | --- |
| Tools | One implementation; never older than the server | Two transports, and tools as old as the CLI |
| Server | `/mcp` must accept a terminal's token, which can already do more at `/api` | Nothing new |
| Read only, audit | The server can enforce them | A flag only trims the list |
| `address_use` | Lost; the CLI command remains | Works |
| Size | Small: stdin line, `POST`, answer | Move run functions out of `clap` code |

[`rmcp`](https://github.com/modelcontextprotocol/rust-sdk/blob/main/crates/rmcp/Cargo.toml) has a stdio transport and a reqwest HTTP client with an [`auth_header`](https://github.com/modelcontextprotocol/rust-sdk/blob/main/crates/rmcp/src/transport/streamable_http_client.rs) **[source]**. I found no ready proxy. The forwarder must add the [`MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` headers](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) **[documented]** and handle older clients. Choose the forwarder **[inferred]**. The server's tools may still share name lookup with the CLI, which is a separate question.

## The options

| Option | Adds | Cost | Verdict **[inferred]** |
| --- | --- | --- | --- |
| 1. HTTP only | Coding agents everywhere, chat apps for domains | OAuth server | Required, leaves Claude Desktop out of private servers |
| 2. + `snowblocks mcp` | Claude Desktop on laptop and tailnet | Small; packaging is most of it | Do |
| 3. + token in a header | CI, unattended runs, easier vaults. [Not ChatGPT](https://developers.openai.com/apps-sdk/build/auth) | A password copied into files; create, revoke, expire | Later, or first if unattended matters |
| 4. CLI in the sandbox | Any sandbox with a shell and a route | Approval per sandbox | Document it now |

## Sign-in in plain words

Every way ends the same: **a signed-in browser says yes, and the program gets its own session** that shows under Settings and can be ended.

| Way | Today | How the program collects it |
| --- | --- | --- |
| Terminal ([`terminals.rs`](../../apps/server/src/accounts/terminals.rs)) | Link and code, any device | Asks until approved, with its own secret |
| Desktop app ([`clients.rs`](../../apps/server/src/accounts/clients.rs)) | Browser on the same machine | One-minute code to `127.0.0.1`, plus a verifier it hashed beforehand |
| Agent (OAuth, new) | Consent page | Code to the client's redirect, plus PKCE |

- OAuth is closest to the **desktop** flow: its code plus verifier is PKCE in all but name **[source]**. Reuse its one-use code, the replay that ends the session, browser-only approval, rate limits, name cleaning and the session list.
- New for OAuth: client registration, redirect matching, `resource`, rotating refresh tokens, the metadata documents, and a session kind that cannot approve others ([why](mcp.md#6-dangerous-operations-and-access)).
- Link and code stays for the CLI. It is the device grant, and Claude's [supported sign-in types](https://claude.com/docs/connectors/building/authentication) do not include it **[documented]**.

## Tunnels

| | Status and who | Note |
| --- | --- | --- |
| [Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel) | Beta, all plans; ports 443, 8443, 10000; `ts.net` names; capped bandwidth; a policy attribute | Same name as Serve, so no change in Snowblocks **[inferred]**. Claude needs 443. The whole sign-in page becomes public. The [free plan is non-commercial](https://tailscale.com/pricing) |
| [Anthropic MCP tunnels](https://platform.claude.com/docs/en/agents-and-tools/mcp-tunnels/overview) | [claude.ai: Enterprise, on request](https://platform.claude.com/docs/en/agents-and-tools/mcp-tunnels/claude-enterprise/overview); API: research preview | No price stated. Not for our typical owner |
| [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) | `tunnel-client` beside the server, with tunnel permissions | No price stated. The authorization server is not tunneled by itself |

## How others tell people

| Product | What it says **[documented]** |
| --- | --- |
| [Home Assistant](https://www.home-assistant.io/integrations/mcp_server/) | Claude connects from the cloud, also from Desktop, so the instance must be on the internet. Coding agents are listed apart |
| [n8n](https://docs.n8n.io/connect/connect-to-n8n-mcp-server/) | Cloud clients need a publicly accessible instance |
| [Obsidian Local REST API](https://github.com/coddingtonbear/obsidian-local-rest-api) | Claude Code connects directly; Claude Desktop through `mcp-remote` |
| [Figma desktop](https://developers.figma.com/docs/figma-mcp-server/local-server-installation) | `http://127.0.0.1:3845/mcp` for coding tools; Claude Desktop is not mentioned |

Copy Home Assistant: two lists, "apps in the cloud need a domain" and "agents on your machine work anywhere it opens".

## Tried on 25 December

A throwaway server with `rmcp` 3.17.0 and a minimal sign-in of its own, at `http://127.0.0.1`:

- **Claude Code 2.1.358** registered itself, signed in with PKCE and `resource`, and listed the tools with protocol 2026-07-28. Its redirect goes to `http://localhost:<port>/callback`.
- **Codex 0.180.0** registered itself and signed in the same way. Its redirect uses `127.0.0.1`. Listing tools was not tried.
- Both took the redirect address by paste, which is the way through SSH.

The same server then ran on a rented machine behind Caddy, at an `https` address that was only an IP:

- **Both signed in and called a tool.** Claude Code used protocol 2026-07-28 for it and Codex 2025-06-18.
- **`rmcp` answers only to `localhost` until told otherwise.** Every signed-in request at the public address got `403 Host header is not allowed`. This never shows on a laptop. A server whose addresses change while it runs has to do that check itself.
- **`claude mcp add` covers one folder** unless it gets `--scope user`, and `claude mcp login <name>` signs in from the terminal.

Consent was automatic. Cloud chat apps were not tried, so whether they accept a bare IP address is still open.

## Contradictions and unverified

- [Claude Desktop's docs](https://modelcontextprotocol.io/docs/develop/connect-local-servers) list Linux; [the MCPB page](https://claude.com/docs/connectors/building/mcpb) says macOS and Windows.
- Third-party guides give ChatGPT custom servers to Plus and Pro; the [help article](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) names only business plans.
- [Claude's docs](https://code.claude.com/docs/en/mcp-quickstart) say a cloud session loads `.mcp.json`; a [report closed as not planned](https://github.com/anthropics/claude-code/issues/54441) says it did not.
- [Home Assistant's page](https://www.home-assistant.io/integrations/mcp_server/) says Claude Code takes HTTPS only; [Claude Code's docs](https://code.claude.com/docs/en/mcp) allow `http` on loopback.
- Cursor's docs now redirect to `docs.grok.com` and mix both names.
- [The MCP study](mcp.md) says the CLI and stdio cover headless use. They do not cover unattended runs.
- Unverified: claude.ai with a bare IP; IP hosts in any sandbox allowlist; OAuth for `.mcp.json` inside Claude Code on the web; MCP in Codex cloud tasks; plain `http` loopback in opencode and Antigravity; whether a bundled program triggers a keychain prompt; OAuth through either vendor tunnel with our server.

**Test before promising** (an hour with a throwaway server, **[inferred]**): claude.ai and ChatGPT at an IP and at a domain; Claude Code, Codex and Cursor at `http://127.0.0.1`; the CLI login inside Claude Code on the web and Codex cloud.
