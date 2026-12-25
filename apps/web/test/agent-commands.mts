// The short commands about someone's own agents, against a real instance with agents that really
// connected. The agents ask with the client that their makers publish.
import assert from "node:assert/strict";

import { connected } from "./agent-program.mts";
import { shell, type Problem } from "./shell.mts";
import { workspacePassword } from "./support.mts";
import { seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Agent = { id: string; name: string; goes_to: string | null; current: boolean };

export async function checkAgentCommands(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "agent-commands-code");
  const { url } = running;
  const { run, inTerminal } = shell(database, url);
  const as = (username: string, ...args: string[]) => [...args, "--as", username];
  async function done<Answer>(args: string[]) {
    const { code, output, notes } = await run(args);
    assert.deepEqual([code, notes], [0, ""], output);
    return JSON.parse(output) as Answer;
  }
  async function fails(error: string, args: string[]) {
    const { code, output } = await run(args);
    const problem = JSON.parse(output) as Problem;
    assert.deepEqual([code, problem.error], [2, error], output);
    return problem;
  }
  const list = async (username: string) =>
    (await done<{ agents: Agent[] }>(as(username, "agent", "list"))).agents;
  const names = async (username: string) => (await list(username)).map(({ name }) => name);
  for (const username of ["alex", "bea"]) {
    const args = ["api", "signIn", "--username", username, "--password", "-"];
    const { code, output } = await run(args, { input: workspacePassword + "\n" });
    assert.equal(code, 0, output);
  }

  // Alex administers the instance and owns the workspace. That opens nothing of Bea's.
  const bea = await signIn(url, instance_id, "bea");
  const codex = await connected(url, bea, "Codex");
  const [first, second] = [
    await connected(url, bea, "Claude Code"),
    await connected(url, bea, "Claude Code"),
  ];
  assert.deepEqual(await names("bea"), ["Claude Code", "Claude Code", "Codex"]);
  assert.deepEqual(await list("alex"), []);
  await fails("unknown_name", as("alex", "agent", "disconnect", "Codex"));
  const theirs = (await list("bea"))[2]!;
  assert.partialDeepStrictEqual(theirs, { goes_to: null, current: false });
  await fails("unknown_name", as("alex", "agent", "disconnect", theirs.id));

  // Its access has almost an hour left, and counts for nothing from the next request on.
  const works = await codex.connect();
  const ask = { name: "block_list", arguments: { workspace: "South" } };
  assert(!(await works.callTool(ask)).isError);
  const held = codex.tokens()!;
  assert(held.expires_in! > 3500);
  const gone = await done<{ disconnected: Agent }>(as("bea", "agent", "disconnect", "Codex"));
  assert.partialDeepStrictEqual(gone.disconnected, { id: theirs.id, name: "Codex" });
  await assert.rejects(works.callTool(ask));
  const bare = await fetch(url + "/mcp", {
    method: "POST",
    headers: {
      ...{ authorization: "Bearer " + held.access_token, "content-type": "application/json" },
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  assert.equal(bare.status, 401);
  await fails("unknown_name", as("bea", "agent", "disconnect", "Codex"));

  // Two of the same name are told apart, and only the one that was meant ends.
  const both = await fails("ambiguous_name", as("bea", "agent", "disconnect", "Claude Code"));
  assert.equal(both.choices!.length, 2);
  for (const { about } of both.choices!)
    assert.match(about, /^connected .* UTC, last used .* UTC$/);
  // The newest is first.
  const start = both.choices![0]!.id.slice(0, 8);
  const shown = await inTerminal(as("bea", "agent", "list"));
  assert.match(shown.text, /Your agents {2}2 connected\n/);
  assert.match(shown.text, new RegExp(`Claude Code {2}${start}, connected`));
  const ended = await inTerminal(as("bea", "agent", "disconnect", start));
  assert.equal(ended.code, 0, ended.text);
  assert.match(ended.text, /✓ Disconnected Claude Code\n[^]*until you connect it again/);
  for (const { text } of [shown, ended])
    for (const line of text.split("\n")) assert(line.length <= 80, line);
  await assert.rejects(second.connect());
  await (await first.connect()).close();
  assert.deepEqual(await names("bea"), ["Claude Code"]);

  // An agent sees and ends itself, and what it says about that is an answer like any other.
  const last = await first.connect();
  const own = await last.callTool({ name: "agent_list", arguments: {} });
  assert.partialDeepStrictEqual(own.structuredContent, {
    agents: [{ name: "Claude Code", current: true }],
  });
  const end = { name: "agent_disconnect", arguments: { agent: "Claude Code" } };
  assert(!(await last.callTool(end)).isError);
  await assert.rejects(last.callTool(ask));
  const empty = await inTerminal(as("bea", "agent", "list"));
  assert.match(empty.text, /Your agents {2}none is connected\n[^]*Settings/);

  for (const agent of [codex, first, second]) await agent.close();
  await running.stop();
}
