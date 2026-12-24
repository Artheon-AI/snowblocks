// Runs the built snowctl against a real instance, as an agent would from a shell.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createServer, type RequestListener } from "node:http";
import path from "node:path";

import type { Block, Saved, Snapshot } from "./blocks.mts";
import { debugDir, freePort, launch, workspacePassword } from "./support.mts";
import { seedTeam } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Problem = {
  outcome: "refused" | "not_run" | "unknown";
  error: string;
  message?: string;
  status?: number;
  command: string | null;
  as: string | null;
  next: string;
};

const account = ({ instance_id, account_id }: { instance_id: string; account_id: string }) => [
  ...["--instance-id", instance_id, "--account-id", account_id],
];

/** Stands where an instance is expected and does with each request what the check needs. */
async function stand(answer: (...request: Parameters<RequestListener>) => unknown) {
  const server = createServer((request, response) => void answer(request, response)).listen(
    0,
    "127.0.0.1",
  );
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    url: `http://127.0.0.1:${address.port}`,
    async close() {
      server.close();
      server.closeAllConnections();
      await once(server, "close");
    },
  };
}

export async function checkSnowctl(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "snowctl-code");
  const folder = path.join(database.socket, "snowctl");
  const secrets = [workspacePassword];

  /** Its exit code, what it answered and what it told people. No secret is ever in either. */
  async function snowctl(args: string[], url = running.url, input?: string) {
    const child = spawn(path.join(debugDir, "snowctl"), args, {
      env: { ...process.env, SNOWCTL_DIR: folder, SNOWBLOCKS_API_URL: url },
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 40_000,
    });
    child.stdin.end(input);
    let [output, notes] = ["", ""];
    child.stdout.setEncoding("utf8").on("data", (text: string) => (output += text));
    child.stderr.setEncoding("utf8").on("data", (text: string) => (notes += text));
    const [code] = (await once(child, "close")) as [number | null];
    for (const secret of secrets) assert(!(output + notes).includes(secret), "It shows a secret");
    return { code, output, notes };
  }
  async function done<Answer>(args: string[], url?: string, input?: string) {
    const { code, output } = await snowctl(args, url, input);
    assert.equal(code, 0, output);
    return JSON.parse(output) as Answer;
  }
  /** A failure that says which one it is and what to do next. */
  async function fails(code: 1 | 2, expected: Partial<Problem>, args: string[], url?: string) {
    const result = await snowctl(args, url);
    assert.equal(result.code, code, result.output);
    const problem = JSON.parse(result.output) as Problem;
    for (const [field, value] of Object.entries(expected))
      assert.deepEqual(problem[field as keyof Problem], value, result.output);
    assert(problem.next.length > 10, "It does not say what to do next");
    return problem;
  }
  const signIn = (username: string, url?: string) =>
    done(
      ["signIn", "--instance-id", instance_id, "--username", username, "--password", "-"],
      url,
      workspacePassword + "\n",
    );

  // Without input, and with simple fields.
  assert.deepEqual(await done(["getHealth"]), { status: "ok" });
  for (const username of ["alex", "bea", "cam"]) assert.equal(await signIn(username), null);
  const kept = readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((name) => path.join(folder, name))
    .filter((file) => statSync(file).isFile());
  assert.equal(kept.length, 3);
  for (const file of kept) {
    assert.equal(statSync(file).mode & 0o777, 0o600);
    secrets.push(readFileSync(file, "utf8").split("=")[1]!);
  }

  // With nested values, and inside a workspace.
  async function person(username: string) {
    const readiness = await done<{ account_id: string; username: string }>([
      ...["getReadiness", "--as", username],
    ]);
    assert.equal(readiness.username, username);
    const actor = { instance_id, account_id: readiness.account_id };
    const { workspaces } = await done<{
      workspaces: { name: string; workspace_id: string; membership_id: string }[];
    }>(["listWorkspaces", "--as", username, ...account(actor)]);
    return (name: string, open = false) => {
      const { workspace_id, membership_id } = workspaces.find((w) => w.name === name)!;
      // An operation that takes nothing else has the parts of the context as its fields.
      const context = open
        ? ["--actor", JSON.stringify(actor), "--membership-id", membership_id]
        : ["--workspace", JSON.stringify({ actor, workspace_id, membership_id })];
      return ["--as", username, "--workspace-id", workspace_id, ...context];
    };
  }
  const [alex, bea, cam] = await Promise.all(["alex", "bea", "cam"].map(person));
  const north = alex!("North");
  const added = await done<Saved>([
    ...["addBlock", ...north, "--operation-id", "add-1", "--seen", "[]"],
    ...["--name", "CRM", "--destination", "https://crm.example/", "--paint", "blue"],
  ]);
  const seen = JSON.stringify([{ position: added.position, mark: added.mark }]);
  await done([
    ...["editBlock", ...north, "--operation-id", "edit-1", "--seen", seen],
    ...["--block-id", added.block.block_id, "--version", String(added.block.version)],
    ...["--set", '{"name":"Sales CRM"}'],
  ]);
  const names = ({ blocks }: { blocks: Block[] }) => blocks.map(({ name }) => name);
  const list = ["listBlocks", "--seen", "[]"];
  assert.deepEqual(names(await done<Snapshot>([...list, ...cam!("North")])), ["Sales CRM"]);
  assert.deepEqual(names(await done<Snapshot>([...list, ...cam!("South")])), []);

  // The app refuses, and says why.
  const intruder = [...north];
  intruder[1] = "bea";
  await fails(1, { outcome: "refused", error: "unauthorized", status: 401, as: "bea" }, [
    ...[...list, ...intruder],
  ]);
  await fails(
    1,
    { outcome: "refused", error: "forbidden", status: 403, command: "listMembers", as: "bea" },
    ["listMembers", ...bea!("South", true)],
  );
  const wrong = ["signIn", "--instance-id", instance_id, "--username", "alex", "--password", "no"];
  await fails(1, { outcome: "refused", error: "invalid_credentials", as: null }, wrong);

  // Nothing is run.
  const notRun = { outcome: "not_run" } as const;
  for (const args of [
    [],
    ["unknownCommand"],
    ["signIn", "--username", "alex"],
    ["signIn", "--instance-id", instance_id, "--username", "alex", "--password", "my", "secret"],
    [...list, "--workspace-id", "x", "--workspace", "{broken"],
    ["getHealth", "--url", "http://snowblocks.example.com"],
  ])
    await fails(2, notRun, args);
  await fails(2, { ...notRun, error: "not_signed_in", as: "dev" }, ["getReadiness", "--as", "dev"]);
  const nobody = `http://127.0.0.1:${await freePort()}`;
  await fails(2, { ...notRun, error: "no_instance" }, ["getHealth"], nobody);

  // The change is made and its answer is lost. The same command then finds it done, once.
  let lose = false;
  const lossy = await stand(async (request, response) => {
    const body = Buffer.concat(await request.toArray());
    const headers = { "content-type": "application/json", cookie: request.headers.cookie ?? "" };
    const answer = await fetch(running.url + request.url, { method: "POST", headers, body });
    if (lose) return void response.destroy();
    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    response.end(await answer.text());
  });
  await signIn("alex", lossy.url);
  const rename = [
    ...["renameWorkspace", ...north, "--operation-id", "rename-1", "--seen", seen],
    ...["--version", "0", "--name", "North Sea"],
  ];
  lose = true;
  const lost = { outcome: "unknown", error: "no_answer", command: "renameWorkspace" } as const;
  const { next } = await fails(2, lost, rename, lossy.url);
  assert.match(next, /same command again/);
  const position = added.position + 2;
  assert.equal((await done<{ position: number }>(rename)).position, position);
  assert.equal((await done<Snapshot>([...list, ...north])).position, position);
  await lossy.close();

  // Neither is an answer that this app never gives.
  for (const [status, body] of [
    [200, "<!doctype html>"],
    [204, ""],
    [403, "Forbidden by a proxy"],
    [502, '{"error":"forbidden"}'],
    [302, ""],
  ] as const) {
    const other = await stand((_, response) => response.writeHead(status).end(body));
    await fails(2, { outcome: "unknown" }, ["getHealth"], other.url);
    await other.close();
  }

  // A desktop app gets a session of its own, which is never shown.
  const { account_id } = await done<{ account_id: string }>(["getReadiness", "--as", "alex"]);
  const actor = { instance_id, account_id };
  const as = ["--as", "alex", "--actor", JSON.stringify(actor)];
  const verifier = "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff";
  // Its digest, computed outside Snowblocks.
  const challenge = "2a8abfa8cb9906290437854193ca6bca41d4d4e26d1d454bd66a35158095e737";
  const port = ["--port", "49321"];
  const approve = ["approveClient", ...as, "--challenge", challenge, ...port];
  const { code } = await done<{ code: string }>(approve);
  const exchange = ["exchangeClientCode", "--instance-id", instance_id, "--code", code];
  assert.deepEqual(await done([...exchange, "--verifier", verifier, ...port]), {
    instance_id,
    token: "(hidden)",
  });

  // Help is for people, and explains each command.
  const help = await snowctl(["--help"]);
  assert.deepEqual([help.code, help.output], [0, ""]);
  assert.match(help.notes, /renameWorkspace +Renames a workspace for everyone in it\./);
  assert.match((await snowctl(["renameWorkspace", "--help"])).notes, /--version <NUMBER>/);

  // The session outlives the instance, and is gone after signing out.
  await running.stop();
  const again = await launch(database, running.port);
  const mine = ["listSessions", "--as", "alex", ...account(actor)];
  const sessions = await done<{ id: string; current: boolean }[]>(mine);
  const { id } = sessions.find(({ current }) => current)!;
  assert.equal(await done(["revokeSession", ...as, "--session-id", id]), null);
  await fails(2, { ...notRun, error: "not_signed_in" }, mine);
  await again.stop();
}
