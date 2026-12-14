# How much do independent blocks need to know about each other?

[All studies](../README.md) · 13 December 2026

The founder selects 20 prospects. A teammate adds ten more prospects to the list before the founder pastes a link into an agent. Which prospects should the agent send to the CRM?

The answer depends on what the founder shared. A link to a changing list, a selection of 20 records and a copy of yesterday's values all represent different requests. This distinction matters even when both applications come from the same vendor.

## Follow the work

- [Moving a selection](handoffs.md) covers what a person can do with a clipboard or file, and what the receiving app needs to explain.
- [Writing to a CRM](crm.md) looks at the extra responsibilities that come with handling a transfer on the user's behalf.
- [Stopping outreach](outreach.md) follows changes that happen after the original transfer.

## Four designs to compare

| What the founder wants | Smallest useful feature | What remains unresolved |
| --- | --- | --- |
| “Open our CRM.” | A workspace entry with a link to the right account or list. | The workspace cannot verify who signed into the destination. |
| “Move these 20 leads once.” | Copy rows, export a file or share the selection with an agent. | The destination decides how to handle existing contacts. The source may never learn what happened. |
| “Do that again tomorrow.” | A saved import mapping for a person, or an authorized action for an unattended job. | The job needs a reachable destination, a policy for ambiguous matches and a way to resume after partial success. |
| “Stop outreach if they reply somewhere else.” | A reliable way to learn about that particular change and enforce the stop before sending. | Neither a previous transfer nor a link tells the sender that the prospect replied. |

### Can the destination do the work?

[Alfred](https://www.alfredapp.com/help/workflows/triggers/universal-action/) lets an action declare which kinds of input it accepts. [Android](https://developer.android.com/training/sharing/receive) lets receiving apps advertise their supported content. [Linear](https://linear.app/docs/creating-issues) can prepare an issue from a link and leave completion to the person in the destination. These patterns suggest a small experiment.

Start with copy and paste into a CRM import preview. Then add one shortcut that opens that same preview with the selected rows already filled in. The CRM owns field mapping, matching and confirmation in both cases. Remove the CRM and verify the source still works. Compare time, corrections and comprehension with a file export. If the shortcut saves little, keep the simpler path.

This only works for a destination willing to accept the input. File and clipboard fallbacks depend on the target's actual import support. A free-form table also cannot express every business relationship. An agency with two contacts at one company may need a richer importer than a simple list of addresses.

### What should an agent learn?

[Linear's multi-issue Markdown export](https://linear.app/docs/exporting-data) is useful when handing a small amount of text to an agent. For a large batch, a reference the agent can look up through [MCP](https://modelcontextprotocol.io/specification/latest/server/resources) can avoid pasting personal data into the prompt. A reference should identify the workspace and selection, with access checked when read. Fixing the membership of a batch does not freeze its values. A later change such as a contact opting out may still matter.

An agent can also ask where the team keeps particular information. For example, “Commercial contacts live in Attio. Proposals live in Drive.” The [Codex MCP guide](https://developers.openai.com/codex/mcp/) describes server instructions for giving clients guidance. The [MCP architecture](https://modelcontextprotocol.io/specification/latest/architecture) leaves coordination across servers to the host. A workspace can report its own access and the owner's instructions. It cannot infer from a bookmark which other tools the agent can use.

### When does Snowblocks need a credential?

A personal agent can use [Attio's own MCP connection](https://docs.attio.com/mcp/overview). If a self-hosted application needs independent access, [Attio documents both single-workspace keys and OAuth](https://docs.attio.com/rest-api/guides/authentication). Other providers have different requirements. For example, Google documents separate [desktop](https://developers.google.com/identity/protocols/oauth2/native-app) and [web server](https://developers.google.com/identity/protocols/oauth2/web-server) sign-in paths. The actual provider and deployment determine the setup a founder faces.

These are design alternatives inferred from documentation. No transfer or performance benchmark was run.
