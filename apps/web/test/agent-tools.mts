// Two agents do a piece of work for two people, only with the tools that they are offered: they set
// up a workspace, let someone in, arrange blocks and find out who did what.
import assert from "node:assert/strict";

import { connected } from "./agent-program.mts";
import { seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Person = { username: string; name: string };
type Block = {
  block_id: string;
  name: string;
  address: string;
  folder?: { name: string };
  personal?: true;
};
type Place = { workspace: { workspace_id: string; name: string; role: string }; link: string };

export async function checkAgentTools(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "agent-tools-code");
  const { url } = running;
  /** Someone whose agent knows nothing but its tools. */
  async function working(username: string) {
    const person = await signIn(url, instance_id, username);
    const program = await connected(url, person, `Agent of ${username}`);
    const client = await program.connect();
    const { tools } = await client.listTools();
    const says = client.getInstructions() ?? "";
    const offered = new Set(tools.map(({ name }) => name));
    async function answer(name: string, given: object) {
      assert(offered.has(name), `There is no tool ${name}`);
      const { isError, structuredContent } = await client.callTool({
        name,
        arguments: { ...given },
      });
      return { failed: !!isError, said: structuredContent as Record<string, unknown> };
    }
    return {
      async use<Answer = unknown>(name: string, given: object = {}) {
        const { failed, said } = await answer(name, given);
        assert(!failed, `${name}: ${JSON.stringify(said)}`);
        return said as Answer;
      },
      async refused(name: string, given: object = {}) {
        const { failed, said } = await answer(name, given);
        assert(failed, `${name} was done: ${JSON.stringify(said)}`);
        return said as { error: string; message: string; next: string };
      },
      /** What it knows of something that it has no tool for: before it tries, and after. */
      async lacks(name: string, given: object = {}) {
        assert(!offered.has(name), `There is a tool ${name}`);
        const { isError, structuredContent } = await client.callTool({
          name,
          arguments: { ...given },
        });
        assert(isError, `${name} was done`);
        return { says, next: (structuredContent as { next: string }).next };
      },
      asks: tools
        .filter(({ _meta }) => _meta?.["anthropic/requiresUserInteraction"])
        .map(({ name }) => name),
      async close() {
        await client.close();
        await program.close();
      },
    };
  }
  const [alex, bea] = [await working("alex"), await working("bea")];

  // Alex administers the instance, so their agent can make a workspace.
  const workspace = "Harbour Office";
  await alex.use("workspace_create", { name: workspace });
  const { workspaces } = await alex.use<{ workspaces: { name: string; link: string }[] }>(
    "workspace_list",
  );
  const link = workspaces.find(({ name }) => name === workspace)!.link;
  assert.match(link, /^http:\/\/127\.0\.0\.1:\d+\/instances\/[^/]+\/workspaces\/[^/]+$/);

  // It looks for apps by what they are for, and then adds two of them and one of their own.
  type Apps = { apps: { name: string }[] };
  const { apps } = await alex.use<Apps>("block_apps", { words: ["atlassian"] });
  assert.deepEqual(
    apps.map(({ name }) => name),
    ["Confluence", "Jira"],
  );
  type None = { apps: []; next: string };
  const none = await alex.use<None>("block_apps", { words: ["jira", "slack"] });
  assert.match(none.next, /try one of them\. Any other app can be added/);
  const both = await alex.refused("block_add", { app: "slack and gmail", workspace });
  assert.match(both.next, /needs a name and its address\. Apps are added one at a time\./);
  const without = await alex.refused("block_add", { app: "Jira", workspace });
  assert.equal(without.error, "part_missing");
  assert.match(without.next, /Give it with part, such as acme/);
  const name = await alex.refused("block_add", { app: "Slack", address: "Gmail", workspace });
  assert.equal(name.error, "no_address_of_app");
  assert.match(name.next, /one app at a time/);
  await alex.use("block_add", { app: "Jira", part: "harbour", workspace });
  await alex.use("block_add", { app: "Notion", workspace });
  const own = { app: "Tide tables", address: "tides.example", colour: "teal", workspace };
  const added = await alex.use<Place & { block: Block }>("block_add", own);
  assert.equal(added.link, `${link}?page=block-${added.block.block_id}`);
  await alex.use("block_arrange", { things: ["Tide tables"], first: true, workspace });
  const things = ["Notion", "Jira"];
  type Rail = Place & { blocks: Block[] };
  const arranged = await alex.use<Rail>("block_arrange", { things, folder: "Office", workspace });
  const rail = ({ blocks }: Rail) => blocks.map(({ name, folder }) => [name, folder?.name]);
  assert.deepEqual(rail(arranged), [
    ["Tide tables", undefined],
    ["Notion", "Office"],
    ["Jira", "Office"],
  ]);

  // It hands on a link, with which the agent of Bea joins.
  type Made = { link: string; next: string };
  const invited = await alex.use<Made>("invite_create", { role: "editor", workspace });
  assert.match(invited.next, /Only the machine that runs this Snowblocks can open the link/);
  const joined = await bea.use<Place>("invite_accept", { link: invited.link });
  assert.partialDeepStrictEqual(joined.workspace, { name: workspace, role: "editor" });
  assert.equal(joined.link, link);

  // Bea has the same blocks in a rail of their own. What they may not do, their agent hears.
  const theirs = await bea.use<Rail>("block_list", { workspace });
  assert.deepEqual(rail(theirs), [
    ["Jira", undefined],
    ["Notion", undefined],
    ["Tide tables", undefined],
  ]);
  const refused = await bea.refused("block_remove", { block: "Jira", workspace });
  assert.deepEqual(
    [refused.error, refused.next],
    [
      "forbidden",
      "You are an Editor in this workspace. Tell the person, who can ask someone who may.",
    ],
  );
  await bea.use("block_add", {
    ...{ app: "Notes of Bea", address: "notes.example" },
    ...{ personal: true, workspace },
  });
  const kept = await alex.use<Rail>("block_list", { workspace });
  assert(!JSON.stringify(kept).includes("Notes of Bea"));

  // Who did what, as far as the app shows it.
  type Invitations = {
    invitations: { state: string; invited_by: Person; accepted_by?: Person }[];
  };
  const { invitations } = await alex.use<Invitations>("invite_list", { workspace });
  assert.equal(invitations.length, 1);
  assert.partialDeepStrictEqual(invitations[0], {
    state: "accepted",
    invited_by: { username: "alex" },
    accepted_by: { username: "bea" },
  });
  type Members = { members: (Person & { role: string; current?: true })[] };
  const { members } = await alex.use<Members>("member_list", { workspace });
  assert.deepEqual(
    members.map(({ username, role, current }) => [username, role, current]),
    [
      ["alex", "owner", true],
      ["bea", "editor", undefined],
    ],
  );

  // A slip of the pen adds no company, and the refusal alone says how to add one that is meant.
  type Added = { records: { id: string }[]; also: { kind: string; name: string }[] };
  const adds = (more: object) => ({ workspace, kind: "contact", records: [more] });
  const fjell = { workspace, kind: "company", records: [{ name: "Fjellpost" }] };
  await alex.use("record_add", fjell);
  const ines = { name: "Ines Moreau" };
  const slip = await bea.refused("record_add", adds({ ...ines, companies: "Fjelpost" }));
  assert.equal(slip.message, 'No company is called "Fjelpost".');
  assert.deepEqual(
    (slip as unknown as { choices: { name: string }[] }).choices.map((one) => one.name),
    ["Fjellpost"],
  );
  const word = / give this name as (\w+) instead\.$/.exec(slip.next)![1]!;
  const { also } = await bea.use<Added>("record_add", adds({ ...ines, [word]: "Fjelpost" }));
  assert.partialDeepStrictEqual(also, [{ kind: "company", name: "Fjelpost" }]);
  type Listed = { count: number };
  const all = await bea.use<Listed>("record_list", { workspace, kind: "company" });
  assert.equal(all.count, 2);

  // Two things only Alex does, and it can tell them where.
  for (const [action, given] of [
    ["transfer", { member: "bea" }],
    ["delete", {}],
  ] as const) {
    const { says, next } = await alex.lacks(`workspace_${action}`, { ...given, workspace });
    assert.match(says, /Only the person can hand over or delete a workspace \(Settings in the app/);
    assert.match(next, new RegExp(`Settings in the app, or with snowblocks workspace ${action} `));
  }
  const { workspaces: still } = await alex.use<{ workspaces: object[] }>("workspace_list");
  assert(still.some((one) => (one as { name: string }).name === workspace));
  // Its program asks before these, if it knows the mark.
  assert.deepEqual(alex.asks, [
    "workspace_leave",
    "block_share",
    "member_role",
    "member_remove",
    "invite_create",
    "invite_renew",
  ]);

  for (const agent of [alex, bea]) await agent.close();
  await running.stop();
}
