# Agents

A person lets a program such as Claude Code or Codex work as them, and it does almost everything that they can do.

## Sub-features

- **Connecting:** the program registers itself, opens a page in the browser, and gets an access for an hour that it renews.
- **The page** names the instance, the account and where the access goes. It says that the program gave its name itself and that nobody checked it. **Allow** and **Don’t allow**. After **Allow** it says only that, because the program gets its access a moment later and Settings knows.
- **Tools** at `/mcp`, made from the actions in `crates/actions`. Those that ask for a password, set a photo or workspace picture or belong to one machine are no tools, nor are handing over and deleting a workspace and erasing a record. Each says why there. Each page here has the tool beside the command.
- **Files** through [file_add and file_get](files.md) take text directly and give a terminal command for everything else.
- **Answers** in few words, with a link into the app. A refusal says what the person is here and what to do next.
- **What it takes away:** its own access, a sign-in, the domain or a member.
- **What it should ask first:** leaving a workspace, removing a member, sharing a personal block, inviting, a new link for an invitation, and a role. These are marked. That only helps in a program that respects the mark.
- **What it leaves to the person:** handing over and deleting a workspace, and erasing a record. Asked for one, it says where the person does it, in the app and in a terminal. A program that still calls `workspace_delete` hears the same, with `only_the_person`.
- **Seeing and disconnecting:** each person has a list of their own agents, in Settings and as `agent list` and `agent disconnect`. Nobody has one of someone else.
- **Connect your agent** in **Get started**, done once an agent of that person is connected.
- **Agents in the cloud:** the page says when they cannot reach the instance, under **Other**.
- **What ends it:** disconnecting it, a new password, 90 days without use, a code or a renewal that is used twice. The program can connect again without registering again. One that was never allowed is forgotten after a day, and one that nobody used for a year too.
- **What it can never do:** change a password, sign anyone in, hand over or delete a workspace, erase a record, or use its access anywhere but at `/mcp`.

## How to get to it

- **Settings**, then **You**, then **Agents**. People without a workspace find the list under **Account**.
- **Get started**, then **Connect your agent**.
- Only the program opens the page, `/agent/REQUEST`. Nobody finds it in the app.
- The address for the program is that of the instance with `/mcp` at the end. The page in Settings shows it in the command.

## Commands and tools

| Command | Tool |
| --- | --- |
| `agent list` | `agent_list` |
| `agent disconnect` | `agent_disconnect` |

## Driving it

### The list

Nora comes with an agent called **Claude Code (snowblocks)**, as the real one calls itself. It changed a few contacts and companies in Tidewell once. Its access was thrown away, so it never does anything again. Adam has none, and **Get started** offers it to him.

```sh
just snowblocks agent list --as nora
just snowblocks agent list --as adam
just snowblocks agent disconnect "Claude Code (snowblocks)" --as adam
just snowblocks agent disconnect "Claude Code (snowblocks)" --as nora
```

The first shows one agent and the second none. The third is `unknown_name`, although Adam administers the instance. The last disconnects it, and an open **Agents** page of Nora says **No agent is connected.** without a reload. Only `just fresh` brings it back.

`just journey your-agents-browser` does it in Settings and Get started with real agents that hold a fresh access, on this machine and behind a name of Tailscale. `just journey agent-commands` does it in a terminal.

### Connect one from Settings

As Adam, choose **Codex** or **Claude Code**, copy the command, and run it as under [a real program](#with-a-real-program). The agent appears in the list and the step in Get started is done, both without a reload.

### With the official client

`just journey agents-browser` connects one on an instance of its own, allows it in a browser, adds a block that a second member sees, and refuses.

`just journey agent-tools` does the same for the work itself, without a browser: one agent sets up a workspace, invites someone and arranges blocks, the agent of another person joins, and both see who did what.

### By hand, without a program

Register, and open the address that this prints in a browser where someone is signed in:

```sh
WEB=$(just snowblocks api getClientAuthorization | jq -r .authorize_url | sed 's|/authorize$||')
BACK=http://127.0.0.1:45999/callback
CLIENT=$(curl -s $WEB/oauth/register -H 'content-type: application/json' \
  -d "{\"client_name\":\"A trial\",\"redirect_uris\":[\"$BACK\"]}" | jq -r .client_id)
VERIFIER=$(openssl rand -hex 32)
CHALLENGE=$(printf %s $VERIFIER | openssl dgst -sha256 -binary | openssl base64 | tr '+/' '-_' | tr -d '=')
echo "$WEB/oauth/authorize?response_type=code&client_id=$CLIENT&redirect_uri=$BACK&code_challenge=$CHALLENGE&code_challenge_method=S256&state=1"
```

**Allow** leads to `$BACK` with a `code`. Nothing listens there, so the browser shows an error page, and the code is in its address. Within a minute:

```sh
CODE=
ACCESS=$(curl -s $WEB/oauth/token -d grant_type=authorization_code -d client_id=$CLIENT \
  -d redirect_uri=$BACK -d code=$CODE -d code_verifier=$VERIFIER | jq -r .access_token)
curl -s $WEB/mcp -H "authorization: Bearer $ACCESS" -H 'content-type: application/json' \
  -H 'accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"block_list","arguments":{"workspace":"Tidewell"}}}'
curl -s $WEB/api/readiness -H "authorization: Bearer $ACCESS"
```

The first answer holds the blocks and a link into the app. The second says `session_ended`, because the access counts only at `/mcp`. After that person changes their password, `/mcp` answers 401.

### Call a tool

With the access from [the previous step](#by-hand-without-a-program), give the tool a name and its arguments. Keep the access and any transfer command out of logs.

```sh
snowblocks_tool() {
  curl -fsS "$WEB/mcp" -H "authorization: Bearer $ACCESS" -H 'content-type: application/json' \
    -H 'accept: application/json, text/event-stream' \
    -d "$(jq -cn --arg name "$1" --argjson args "$2" \
      '{jsonrpc:"2.0",id:1,method:"tools/call",params:{name:$name,arguments:({workspace:"Tidewell"}+$args)}}')" |
    jq '.result.structuredContent // .result.content // .error'
}
snowblocks_tool record_fields '{"kind":"task"}'
snowblocks_tool record_add '{"kind":"task","records":[{"title":"Early flight","due":"tomorrow"}]}'
snowblocks_tool record_list '{"kind":"task","search":"Early flight"}'
snowblocks_tool record_show '{"record":"Early flight"}'
```

Use a fresh name. The last two answers give the same day. For the other [record tools](contacts.md#commands-and-tools) use the ID from the answer in place of `ID`:

| Tool | Arguments |
| --- | --- |
| `record_edit` | `{"records":[{"id":"ID","version":1,"set":{"title":"Afternoon flight"}}]}` |
| `record_undo` | `{"id":"CHANGE"}` with the `change` of that edit. Check the original title is back |
| `record_remove`, then `record_restore` | `{"records":["ID"]}` |
| `record_history` | `{"record":"ID"}` |

Try [finishing and reopening tasks](tasks.md), [appending to notes](notes.md#through-an-agent) and [both ways to transfer files](files.md#agent-transfers). With `record_show`, the link for a task leads to **Tasks**, a note opens in **Notes** and a file leads to the workspace. Open the record it is about and choose **Files**.

### With a real program

Give it a folder of its own, so that nothing of yours changes. Delete the folder afterwards:

```sh
export CLAUDE_CONFIG_DIR=$(mktemp -d)
claude mcp add --scope user --transport http snowblocks $WEB/mcp
claude mcp login snowblocks
```

Codex takes `CODEX_HOME` and `codex mcp add snowblocks --url $WEB/mcp`. `login --no-browser` of both prints the link instead of opening it.

To let its model work, a program needs the sign-in of its owner, which is not in that folder. Ask first. Then use one entry with a name of its own, and end with `mcp logout` and `mcp remove`. Codex needs no entry at all with `-c 'mcp_servers.trial.url="…/mcp"'`.

## Gotchas

- Behind `just dev` the browser client passes `/mcp`, `/oauth` and `/.well-known` on to the server. Use its address, as `$WEB` does, because the server refuses others.
- `claude mcp login` needs a real terminal. In a pipe it stops before it opens anything.
- On macOS, Claude Code keeps an entry `Claude Code-credentials-…` in the keychain for each folder, also after `mcp logout`. The end of its name is the start of the SHA-256 of the path. Delete the one of your trial.
- Behind HTTPS with a certificate that is its own authority, Codex says only that the server may need a login. Give the trial an authority and a certificate made by it.
- A wrong request leads to `/agent/invalid`, which never says what was wrong. The log of the server does not either.
- A sentence in an answer for an agent never holds a name that someone typed. If one does, that is a bug.
