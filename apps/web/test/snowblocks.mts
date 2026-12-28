// Runs the two built programs against a real instance, as an agent would from a shell. Use the one
// that people install wherever a check does not need --as.
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import type { Block, Saved, Snapshot } from "./blocks.mts";
import { between, ours, released, shell, type Problem } from "./shell.mts";
import { freePort, launch, stand, workspacePassword } from "./support.mts";
import { seedTeam } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const account = ({ instance_id, account_id }: { instance_id: string; account_id: string }) => [
  ...["--instance-id", instance_id, "--account-id", account_id],
];

/** One line of the record. */
type Entry = {
  time: string;
  as: string | null;
  command: string | null;
  given: Record<string, unknown>;
  filled: Record<string, unknown>;
  exit_code: number;
  /** Null when the app only says that it did it. */
  answer: { error?: string; block?: Block } | null;
};

export async function checkSnowblocks(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "snowblocks-code");
  const { run, paste, secrets, own, elsewhere } = shell(database, running.url);
  const folder = path.join(own, ".data/snowblocks");

  async function done<Answer>(args: string[], url = running.url, input = "", program = ours) {
    const { code, output } = await run(["api", ...args], { url, input, program });
    assert.equal(code, 0, output);
    return JSON.parse(output) as Answer;
  }
  /** A failure that says which one it is and what to do next. */
  async function fails(
    code: 1 | 2,
    expected: Partial<Problem>,
    args: string[],
    url = running.url,
    program = ours,
    input = "",
  ) {
    const result = await run(["api", ...args], { url, program, input });
    assert.equal(result.code, code, result.output);
    const problem = JSON.parse(result.output) as Problem;
    for (const [field, value] of Object.entries(expected))
      assert.deepEqual(problem[field as keyof Problem], value, result.output);
    assert(problem.next.length > 10, "It does not say what to do next");
    return problem;
  }
  const signIn = (username: string, url?: string) =>
    done(["signIn", "--username", username, "--password", "-"], url, workspacePassword + "\n");

  // Without input, and with simple fields.
  assert.equal((await done<{ status: string }>(["getHealth"])).status, "ok");
  for (const username of ["alex", "bea", "cam", "dev", "guest"])
    assert.equal(await signIn(username), null);
  const kept = readdirSync(folder, { recursive: true, encoding: "utf8" })
    .map((name) => path.join(folder, name))
    .filter((file) => file.includes("sessions") && statSync(file).isFile());
  assert.equal(kept.length, 5);
  for (const file of kept) {
    assert.equal(statSync(file).mode & 0o777, 0o600);
    secrets.push(readFileSync(file, "utf8").split("=")[1]!);
  }

  // The program that people install answers what needs no account, says why it cannot do the rest,
  // and leaves nothing behind.
  const { instance_id: told_id } = await done<{ instance_id: string }>(
    ["getReadiness"],
    undefined,
    undefined,
    released,
  );
  assert.equal(told_id, instance_id);
  const asNobody = { outcome: "not_run", error: "usage", command: "api listWorkspaces" } as const;
  const alone = await fails(2, asNobody, ["listWorkspaces"], undefined, released);
  assert(!("as" in alone));
  const wrongly = ["signIn", "--username", "alex", "--password", "-"];
  const invalid = { error: "invalid_credentials" };
  const { next } = await fails(1, invalid, wrongly, undefined, released, "no");
  assert.match(next, /snowblocks api signIn --help/);
  const unnamed = await run(["api", "getHealth"], { url: "", program: released });
  assert.deepEqual([unnamed.code, JSON.parse(unnamed.output).error], [2, "no_address"]);
  assert.deepEqual(readdirSync(elsewhere), []);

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
    ...["--name", "Sales", "--destination", "https://sales.example/", "--paint", "blue"],
  ]);
  const seen = JSON.stringify([{ position: added.position, mark: added.mark }]);
  await done([
    ...["editBlock", ...north, "--operation-id", "edit-1", "--seen", seen],
    ...["--block-id", added.block.block_id, "--version", String(added.block.version)],
    ...["--set", '{"name":"Sales team"}'],
  ]);
  const names = ({ blocks }: { blocks: Block[] }) => blocks.map(({ name }) => name);
  const list = ["listBlocks", "--seen", "[]"];
  assert.deepEqual(names(await done<Snapshot>([...list, ...cam!("North")])), ["Sales team"]);
  assert.deepEqual(names(await done<Snapshot>([...list, ...cam!("South")])), []);

  // The app refuses, and says why.
  const intruder = [...north];
  intruder[1] = "bea";
  await fails(1, { outcome: "refused", error: "unauthorized", status: 401, as: "bea" }, [
    ...[...list, ...intruder],
  ]);
  await fails(
    1,
    {
      outcome: "refused",
      error: "forbidden",
      status: 403,
      command: "api listInvitations",
      as: "bea",
    },
    ["listInvitations", ...bea!("South", true)],
  );
  const wrong = ["signIn", "--instance-id", instance_id, "--username", "alex", "--password", "-"];
  const outcome = { outcome: "refused", error: "invalid_credentials", as: null } as const;
  await fails(1, outcome, wrong, undefined, undefined, "no");

  // Nothing is run.
  const notRun = { outcome: "not_run" } as const;
  for (const args of [
    ["unknownCommand"],
    ["signIn", "--username", "alex"],
    ["signIn", "--instance-id", instance_id, "--username", "alex", "--password", "-", "misplaced"],
    [...list, "--workspace-id", "x", "--workspace", "{broken"],
    ["getHealth", "--on", "http://snowblocks.example.com"],
    ["listBlocks", "--workspace", "North"],
  ])
    await fails(2, notRun, args);
  // Everyone on the machine can read a command while it runs, and the shell keeps it.
  const visible = ["signIn", "--username", "alex", "--password", workspacePassword];
  const readable = await fails(2, { ...notRun, error: "usage" }, visible);
  assert.match(readable.message, /--password does not belong in the command/);
  assert.match(readable.next, /--password -/);
  secrets.push("misplaced", workspacePassword);
  await fails(2, { ...notRun, error: "not_signed_in", as: "eve" }, ["getReadiness", "--as", "eve"]);
  const nobody = `http://127.0.0.1:${await freePort()}`;
  await fails(2, { ...notRun, error: "no_instance" }, ["getHealth"], nobody);

  // The change is made and its answer is lost. The same command then finds it done, once.
  let lose = false;
  const lossy = await between(running.url, (url, text) =>
    // What the command looks up first arrives.
    lose && /edit|rename|invitations\/create/.test(url) ? undefined : text,
  );
  await signIn("alex", lossy.url);
  const rename = [
    ...["renameWorkspace", ...north, "--operation-id", "rename-1", "--seen", seen],
    ...["--version", "0", "--name", "North Sea"],
  ];
  lose = true;
  const lost = { outcome: "unknown", error: "no_answer", command: "api renameWorkspace" } as const;
  await fails(2, lost, rename, lossy.url);
  const position = added.position + 2;
  assert.equal((await done<{ position: number }>(rename)).position, position);
  assert.equal((await done<Snapshot>([...list, ...north])).position, position);
  // Also when the names in it were filled in and mean something else by now.
  const named = ["editBlock", "--as", "alex", "--workspace", "North Sea", "--block", "Sales team"];
  const { repeat } = await fails(2, { ...lost, command: "api editBlock" }, [
    ...[...named, "--set", `{"name":"Alex's Sales"}`],
    ...["--on", lossy.url],
  ]);
  assert(repeat);
  // A secret is not in it, so it cannot run by accident with something else in its place.
  const secret = "aabbccddeeff00112233445566778899";
  secrets.push(secret);
  const lostInvitation = await fails(
    2,
    { ...lost, command: "api createInvitation" },
    [
      ...["createInvitation", "--as", "alex", "--workspace", "North Sea", "--role", "viewer"],
      ...["--operation-id=-invite", "--secret", "-", "--on", lossy.url],
    ],
    lossy.url,
    ours,
    secret,
  );
  assert.match(lostInvitation.next, /--secret/);
  lose = false;
  const found = await paste(repeat);
  assert.equal(found.code, 0, found.output);
  assert.equal((JSON.parse(found.output) as Saved).position, position + 1);
  assert.deepEqual(names(await done<Snapshot>([...list, ...north])), ["Alex's Sales"]);
  const withoutSecret = await paste(lostInvitation.repeat!);
  assert.equal(withoutSecret.code, 2, withoutSecret.output);
  assert.match(withoutSecret.output, /"usage"[^]*--secret/);
  const invited = await paste(`echo ${secret} | ${lostInvitation.repeat!} --secret -`);
  assert.equal(invited.code, 0, invited.output);
  await lossy.close();

  // Neither is an answer that this app never gives. Both programs see that.
  for (const [status, body] of [
    [200, "<!doctype html>"],
    [204, ""],
    [403, "Forbidden by a proxy"],
    [502, '{"error":"forbidden"}'],
    [302, ""],
  ] as const) {
    const other = await stand((_, response) => response.writeHead(status).end(body));
    // A proxy says 502 when nothing answers behind it, so nothing came to the instance.
    const said: Partial<Problem> =
      status === 502 ? { outcome: "not_run", error: "away" } : { outcome: "unknown" };
    for (const program of [ours, released]) await fails(2, said, ["getHealth"], other.url, program);
    await other.close();
  }

  // The server says that it was asked by an address that is not its own.
  const misdirected = await stand((_, response) => response.writeHead(421).end("Not here"));
  const wrongAddress = { outcome: "not_run", error: "wrong_address" } as const;
  await fails(2, wrongAddress, ["getHealth"], misdirected.url);
  await fails(2, wrongAddress, ["listWorkspaces", "--as", "alex"], misdirected.url);
  await misdirected.close();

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
  // Several secrets come in the order of the command.
  const exchange = ["exchangeClientCode", "--instance-id", instance_id, "--verifier", "-"];
  const input = `${verifier}\n${code}\n`;
  const lines = { ...notRun, error: "usage" };
  for (const wrong of [verifier, `${input}more`])
    await fails(2, lines, [...exchange, "--code", "-", ...port], undefined, undefined, wrong);
  assert.deepEqual(await done([...exchange, "--code", "-", ...port], undefined, input), {
    instance_id,
    token: "(hidden)",
  });

  // Help explains each command. Someone asked for it, so `| less` gets it.
  const help = await run(["api", "--help"]);
  assert.deepEqual([help.code, help.notes], [0, ""]);
  assert.match(help.output, /renameWorkspace +Renames a workspace for everyone in it\./);
  assert.match((await run(["api", "renameWorkspace", "--help"])).output, /--version <NUMBER>/);

  // Operations take names too.
  const inNorth = (username: string) => ["--as", username, "--workspace", "North Sea"];
  const wiki = ["--name", "Wiki", "--destination", "https://wiki.example/", "--paint", "teal"];
  const { block } = await done<Saved>(["addBlock", ...inNorth("alex"), ...wiki]);
  const edit = (username: string, name: string, which: string, ...more: string[]) => [
    ...["editBlock", ...inNorth(username), "--block", which],
    ...["--set", JSON.stringify({ name }), ...more],
  ];
  const { position: edited } = await done<Saved>(edit("alex", "Handbook", "Wiki"));
  const blocksOf = async (username: string) =>
    names(await done<Snapshot>(["listBlocks", ...inNorth(username)]));
  assert.deepEqual(await blocksOf("cam"), ["Alex's Sales", "Handbook"]);
  // Someone who is not a member is refused by the instance, also when they name everything.
  const refused = { outcome: "refused", error: "forbidden", status: 403, as: "guest" } as const;
  for (const args of [edit("guest", "Taken", "Handbook"), ["listBlocks", ...inNorth("guest")]])
    await fails(1, refused, args);
  assert.deepEqual(await blocksOf("cam"), ["Alex's Sales", "Handbook"]);

  // The same operation is saved once, and an old version is refused.
  const guide = edit("alex", "Guide", block.block_id, "--operation-id", "edit-9", "--version");
  guide.push(String(edited));
  const first = await done<Saved>(guide);
  assert.deepEqual(await done<Saved>(guide), first);
  const old = edit("alex", "Late", "Guide", "--version", String(edited));
  await fails(1, { outcome: "refused", error: "block_changed", status: 409 }, old);
  assert.equal((await done<Snapshot>(["listBlocks", ...inNorth("cam")])).position, first.position);

  // A name that fits nothing or more than one thing stops before anything is sent.
  const { block: twin } = await done<Saved>([
    ...["addBlock", ...inNorth("alex"), "--name", "Guide"],
    ...["--destination", "https://guide.example/", "--paint", "red"],
  ]);
  const remove = ["removeBlock", ...inNorth("alex"), "--block"];
  const both = await fails(2, { ...notRun, error: "ambiguous_name" }, [...remove, "Guide"]);
  assert.deepEqual(
    both.choices?.map(({ id }) => id),
    [block.block_id, twin.block_id],
  );
  await fails(2, { ...notRun, error: "unknown_name" }, [...remove, "Nothing"]);
  await done([...remove, twin.block_id]);

  // People and the blocks of a layout have names too.
  const entries = [
    { folder: { folder_id: crypto.randomUUID(), name: "Docs", blocks: ["Guide"] } },
    { block: "Alex's Sales" },
  ];
  const arrange = ["arrangeBlocks", ...inNorth("cam"), "--layout"];
  await done([...arrange, JSON.stringify({ entries, off: [], changed: {} })]);
  const { layout } = await done<{ layout: { entries: unknown[] } }>([
    ...["listBlocks", ...inNorth("cam")],
  ]);
  assert.deepEqual(layout.entries[1], { block: added.block.block_id });
  const role = (username: string, member: string, to: string) => [
    ...["changeMemberRole", ...inNorth(username), "--member", member, "--to", to],
  ];
  assert.equal(await done(role("alex", "cam", "viewer")), null);
  // Cam is not told who Dev is, and the instance still gets to refuse it.
  await fails(
    1,
    { outcome: "refused", error: "forbidden", as: "cam" },
    role("cam", "dev", "viewer"),
  );

  // What only one person may know, to look for in the record.
  const invitation = "0123456789abcdef0123456789abcdef";
  const link = "fedcba9876543210fedcba9876543210";
  const form = "00112233445566778899aabbccddeeff";
  const password = "another synthetic passphrase";
  secrets.push(code, verifier, invitation, link, form, password);
  const invite = ["createInvitation", ...inNorth("alex"), "--role", "viewer"];
  await done([...invite, "--secret", "-"], undefined, invitation);
  const preview = ["previewInvitation", "--secret", "-"];
  assert.equal((await done<{ status: string }>(preview, undefined, invitation)).status, "open");
  const reset = ["makeResetLink", "--as", "alex", "--person", "Bea", "--password", "-"];
  await done([...reset, "--secret", "-"], undefined, `${workspacePassword}\n${link}`);
  const change = ["changePassword", "--as", "dev", "--current", "-", "--password", "-"];
  const passwords = `${workspacePassword}\n${password}`;
  assert.equal(await done([...change, "--form", form], undefined, passwords), null);

  // Whoever was not there can read what happened.
  const record = readFileSync(path.join(folder, "record.jsonl"), "utf8");
  for (const secret of secrets) assert(!record.includes(secret), "The record holds a secret");
  assert.equal(statSync(path.join(folder, "record.jsonl")).mode & 0o777, 0o600);
  const calls = record
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Entry);
  const renames = calls.filter(
    ({ command, given }) => command === "api editBlock" && given.block_id === "Wiki",
  );
  assert.equal(renames.length, 1);
  const { time, filled, answer, ...rest } = renames[0]!;
  assert(Math.abs(Date.parse(time) - Date.now()) < 120_000, time);
  assert.deepEqual(rest, {
    as: "alex",
    command: "api editBlock",
    instance: new URL(running.url).host,
    given: { workspace: "North Sea", block_id: "Wiki", set: { name: "Handbook" } },
    exit_code: 0,
  });
  assert.equal(filled.block_id, block.block_id);
  assert.equal(filled.version, block.version);
  assert.equal(answer?.block?.name, "Handbook");
  const attempt = calls.find((call) => call.as === "guest" && call.command === "api editBlock")!;
  assert.deepEqual([attempt.exit_code, attempt.answer?.error], [1, "forbidden"]);
  // It says that something was tried, but not what stood where no value belongs.
  assert(calls.some((call) => call.command === "api signIn" && call.answer?.error === "usage"));
  assert(
    calls.some((call) => call.command === "api changePassword" && call.given.form === "(hidden)"),
  );

  await running.stop();
  const again = await launch(database, running.port);
  // The session outlives the instance too. Once it ended, the instance says so.
  const mine = ["listSessions", "--as", "alex"];
  const sessions = await done<{ id: string; current: boolean }[]>(mine);
  const { id } = sessions.find(({ current }) => current)!;
  assert.equal(await done(["revokeSession", "--as", "alex", "--session-id", id]), null);
  await fails(1, { outcome: "refused", error: "unauthorized", as: "alex" }, mine);
  await again.stop();
}
