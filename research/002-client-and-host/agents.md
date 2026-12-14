# Who can use a connected account?

[Study overview](README.md) · 13 December 2026

A founder connects a mailbox and asks their coding agent to prepare a reply. Tomorrow they want a routine to prepare replies while the laptop is asleep. A teammate wants to review those drafts from a phone. Each change introduces a separate decision about access or availability.

## Three directions a connection can face

| Request | Who calls whom | What the connection establishes |
| --- | --- | --- |
| “Show me the last conversation with this person.” | A personal agent calls the workspace. | Which records and actions that particular client can use on the founder's behalf. |
| “Save the reply in my mailbox.” | The workspace calls a mail provider through its API or MCP server. | Which mailbox accepts the draft and what the provider lets the workspace do. |
| “Prepare these every morning.” | A scheduled run calls workspace actions or external tools. | Which actions the owner has allowed for unattended use, where they can run and who sees the results. |

These are separate product choices even if the user configures them in one place. The [MCP tools specification](https://modelcontextprotocol.io/specification/2026-07-28/server/tools) lets the server vary the advertised tools by authorization. The [authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) and [guidance on token passthrough](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices) distinguish a token issued for a workspace from credentials the workspace uses downstream. Reusing an account connection can spare repeated sign-ins. Each caller still needs an explicit grant for the work it can do.

An existing product demonstrates both directions. An n8n workflow can [call an MCP tool as a regular step](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-langchain.mcpclient/). Separately, a workflow author can [expose selected tools to an MCP client](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-langchain.mcptrigger/). This leaves room for both predictable steps and steps that require judgment, independently of who builds the workflow editor.

## What an external agent can reach

[Claude Code](https://code.claude.com/docs/en/mcp), [Codex](https://developers.openai.com/codex/mcp/) and [Antigravity](https://antigravity.google/docs/mcp/) all document local subprocesses and remote Streamable HTTP. That gives a plausible common path for a service on a laptop or VPS. A remote agent needs a route to that service. A tool available only as a process on a sleeping laptop is unavailable to a job on the VPS.

Discovery and invocation are the shared baseline. A tool may also supply an [MCP App](https://modelcontextprotocol.io/extensions/apps/overview) for compatible hosts. Ordinary tool discovery alone supplies neither a complete human interface nor a live mirror of records. A call to list leads also needs an explicit scope. The agent cannot infer the selected rows of a separate desktop app from the MCP connection alone. Compare [selection and account switching](../001-market-landscape/systems/connections.md#52-selected-record-context).

## From a list of leads to an existing CRM

Take the same prospect through three progressively deeper integrations.

1. **Open the CRM.** A link can take the founder to the service. In a browser the service can [control which sites embed its pages](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-ancestors). Some vendors offer specific interfaces for embedding, such as [Google Picker](https://developers.google.com/workspace/drive/picker/guides/overview) for selecting a Drive file. Opening an app conveys no authority for a scheduled job.
2. **Ask a personal agent to make the transfer.** [Attio's hosted MCP server](https://docs.attio.com/mcp/overview) lets a signed-in user search, create and manage records from a compatible agent. Give the same agent access to the source list and it can coordinate the two. The agent would have to report the resulting record back to the source for that link to appear there.
3. **Make the transfer a repeatable workspace action.** A CRM integration can use Attio's [person](https://docs.attio.com/rest-api/endpoint-reference/people/upsert-a-person-record) and [company](https://docs.attio.com/rest-api/endpoint-reference/companies/upsert-a-company-record) operations to find or create records. The integration still needs rules for matching, preserving existing fields, handling conflicting matches and returning the destination link. Showing subsequent changes is a further commitment, potentially using [webhooks](https://docs.attio.com/rest-api/guides/webhooks).

[WorkOS Pipes](https://workos.com/docs/pipes) manages authorization and token refresh for [supported providers](https://workos.com/docs/pipes/providers). Its [sample MCP server](https://github.com/workos/pipes-mcp) demonstrates granting an agent time-limited access to provider APIs. The product still decides what a transfer means. For instance, should sending a prospect create a deal or only a contact?

### Extension examples

[Learn Harness](https://github.com/amosblomqvist/learnharness/blob/main/docs/plugin-authoring.md) lets a single plugin contribute views, actions and tools. [Obsidian](https://obsidian.md/help/community-plugins) separates browsing, installing and enabling community plugins. Both assume trust in installed code. [Obsidian explains the access this can entail](https://obsidian.md/help/plugin-security). For a shared workspace, test what a plugin can reach independently of which buttons a member can see.

## Where a personal subscription enters the picture

When the founder runs their own agent, the agent can bring its own model access. The workspace only needs to authorize the actions that agent requests. Running a model inside the product introduces a separate provider relationship.

- OpenAI documents [optional ChatGPT plan usage for eligible requests](https://developers.openai.com/siwc/token-sharing-open-source) and a [self-hosted VM path](https://developers.openai.com/siwc/token-sharing-open-source/self-hosted-vms) tied to a selected account. OpenAI directs paid or remotely hosted app providers to a separate interest form.
- [Anthropic distinguishes sign-in through its own Claude Code binary from third-party apps taking custody of Claude credentials](https://code.claude.com/docs/en/legal-and-compliance). Hosting Claude Code carries additional conditions.
- [Google's Antigravity terms](https://antigravity.google/terms/) distinguish supported calls to the unmodified harness from using plan credentials outside it or treating the harness as a model proxy.

These documents offer no common entitlement to power a team's unattended jobs with a founder's personal subscription. Recheck the intended deployment and provider before promising an in-app option. See [the provider comparison](../001-market-landscape/systems/personal-agents.md#62-matrix) for the differences between a CLI, an SDK and direct inference.

## What to try before committing

1. Give an external agent access to one workspace. Select the same company by name in a second workspace. Check which record a draft changes and how the reviewer can tell.
2. Allow the routine to read and draft. Keep sending in the founder's hands. Revoke the connection between drafting and review, then try the old approval from the phone.
3. Put the routine on a VPS with one dependency on the laptop. Close the lid. Check whether a person can identify the unavailable step and resume without producing duplicate replies.
4. Replace the mailbox provider. Check which conversation links still open, which actions disappear, and whether the routine explains what needs reconnecting.

These are proposed tests. This review used documentation and did not run the clients.
