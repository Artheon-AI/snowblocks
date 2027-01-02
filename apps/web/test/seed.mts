// Fills a real instance with just snowblocks, as just fresh does, and looks at it as the people in it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

import type { Snapshot } from "./blocks.mts";
import { claim, debugDir, freePort, issueCode, launch, post, sessionCookie } from "./support.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Answer = {
  error?: string;
  message?: string;
  state?: string;
  next?: string;
  changed?: boolean;
  web?: string | null;
};
type Entry = { block: string } | { folder: { name: string; paint: string; blocks: string[] } };
type Directory = { workspaces: { name: string; role: string }[] };

/** From the specification, not from the seed. */
const people = {
  adam: { Tidewell: "owner" },
  nora: { Tidewell: "admin", "Oatfield Bakery": "viewer" },
  felix: { Tidewell: "editor" },
  mia: { Tidewell: "viewer" },
  oscar: { "Oatfield Bakery": "owner" },
};
const names = Object.keys(people);
/** Felix only helps with accounts, so he sees no more workspaces than before. */
const administrators = ["adam", "felix"];

/** A folder that our program takes for a checkout, with this database. */
export function checkout(database: Postgres) {
  const folder = path.join(database.socket, "checkout");
  mkdirSync(path.join(folder, ".git"), { recursive: true });
  mkdirSync(path.join(folder, ".data"));
  symlinkSync(path.join(database.socket, "data"), path.join(folder, ".data/postgres"));
  return folder;
}

export async function checkSeed(a: Postgres, b: Postgres) {
  const source = readFileSync("apps/cli-dev/src/seed/people.rs", "utf8");
  const password = /PASSWORD: &str = "(.+)";/.exec(source)![1]!;
  const own = checkout(a);
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;

  async function snowblocks(args: string[], extra: NodeJS.ProcessEnv = {}, cwd = own, input = "") {
    const { SNOWBLOCKS_PUBLIC_ORIGIN: _, ...env } = process.env;
    const child = spawn(path.join(debugDir, "snowblocks-dev"), args, {
      cwd,
      env: { ...env, SNOWBLOCKS_ON: undefined, SNOWBLOCKS_API_URL: url, ...extra },
      timeout: 60_000,
    });
    child.stdin.end(input);
    let [output, notes] = ["", ""];
    child.stdout.setEncoding("utf8").on("data", (text: string) => (output += text));
    child.stderr.setEncoding("utf8").on("data", (text: string) => (notes += text));
    const [code] = (await once(child, "close")) as [number | null];
    assert(!(output + notes).includes(password), "It shows the password");
    return { code, output, answer: JSON.parse(output) as Answer };
  }
  async function says(
    code: number,
    expected: Answer,
    args: string[],
    ...how: [NodeJS.ProcessEnv?, string?, string?]
  ) {
    const result = await snowblocks(args, ...how);
    assert.equal(result.code, code, result.output);
    for (const [name, value] of Object.entries(expected))
      assert.equal(result.answer[name as keyof Answer], value, result.output);
    return result.answer;
  }
  async function done<T>(args: string[]) {
    const { code, output } = await snowblocks(args);
    assert.equal(code, 0, output);
    return JSON.parse(output) as T;
  }
  const readiness = async (at: string) =>
    (await (await fetch(at + "/api/readiness")).json()) as { status: string; instance_id: string };

  // Nothing runs, and then nothing is in it.
  const nothing = await says(2, { state: "not_running" }, ["dev", "doctor"]);
  assert.match(nothing.next!, /just fresh/);
  await says(2, { error: "not_running" }, ["dev", "seed"]);
  const files = path.join(own, ".data/files");
  mkdirSync(files, { mode: 0o700 });
  const start = () => launch(a, port, undefined, undefined, { SNOWBLOCKS_FILES: files });
  let running = await start();
  await says(1, { state: "not_seeded" }, ["dev", "doctor"]);
  await says(2, { error: "not_signed_in" }, ["api", "listWorkspaces", "--as", "nora"]);

  // Someone signed in before the database was deleted. That session is gone with it, so this
  // instance can be set up all the same. Anyone else's instance would be refused.
  const sessions = path.join(own, ".data/snowblocks/sign-ins.json");
  const gone = { username: "nora", instance_id: crypto.randomUUID(), token: "0".repeat(32) };
  mkdirSync(path.dirname(sessions), { recursive: true });
  writeFileSync(sessions, JSON.stringify({ sign_ins: [{ address: url, ...gone }], waiting: [] }));
  await done(["api", "getReadiness"]);
  await says(2, { error: "not_signed_in" }, ["workspace", "list"]);
  rmSync(sessions);

  // Started without just, it does not see the settings of the checkout. It says so before it
  // reaches the instance at the default address, which is the one of the main checkout.
  const unset = {
    SNOWBLOCKS_API_URL: undefined,
    SNOWBLOCKS_HOST: undefined,
    SNOWBLOCKS_PORT: undefined,
  };
  const settings = path.join(own, ".env");
  for (const setting of ["SNOWBLOCKS_HOST=::1", `SNOWBLOCKS_PORT=${port}`]) {
    writeFileSync(settings, `${setting}\n`);
    for (const args of [
      ["dev", "doctor"],
      ["dev", "seed"],
      ["api", "getHealth"],
    ])
      await says(2, { error: "no_settings" }, args, unset);
  }
  await says(1, { state: "not_seeded" }, ["dev", "doctor", "--on", url], unset);
  await says(1, { state: "not_seeded" }, ["dev", "doctor"], {
    ...unset,
    SNOWBLOCKS_PORT: String(port),
  });
  rmSync(settings);

  // What may be a real instance is refused. `scripts/test-postgres.ts` has the case where only
  // the running server has such a setting.
  const empty = a.dump();
  for (const setting of [
    { SNOWBLOCKS_PUBLIC_ORIGIN: "https://snowblocks.example.com" },
    { SNOWBLOCKS_DATABASE_SOCKET: a.socket },
  ])
    await says(2, { error: "real_instance" }, ["dev", "seed"], setting);

  // So is the instance of another checkout, although both databases run and both are empty.
  b.start();
  const other = await launch(b);
  const untouched = b.dump();
  const elsewhere = { SNOWBLOCKS_API_URL: other.url };
  await says(1, { state: "other_checkout" }, ["dev", "doctor"], elsewhere);
  await says(2, { error: "other_checkout" }, ["dev", "seed"], elsewhere);
  assert.equal(b.dump(), untouched);
  assert.equal(a.dump(), empty);
  assert.equal((await readiness(url)).status, "setup_required");

  /** What people see, by name. IDs differ each time. */
  async function seen() {
    const all: unknown[] = [];
    for (const name of names) {
      const { workspaces } = await done<Directory>(["api", "listWorkspaces", "--as", name]);
      for (const workspace of workspaces) {
        const within = ["--as", name, "--workspace", workspace.name];
        const { blocks, layout } = await done<
          Snapshot & { layout: { entries: Entry[]; off: string[] } }
        >([...["api", "listBlocks", ...within]]);
        const nameOf = (id: string) => blocks.find((block) => block.block_id === id)!.name;
        all.push({
          name,
          workspace: workspace.name,
          role: workspace.role,
          blocks: blocks.map(({ name, destination, paint, glyph }) => [
            ...[name, destination, paint, glyph],
          ]),
          own: blocks.filter(({ personal }) => personal).map(({ name }) => name),
          layout: layout.entries.map((entry) =>
            "block" in entry
              ? nameOf(entry.block)
              : [entry.folder.name, entry.folder.paint, entry.folder.blocks.map(nameOf)],
          ),
          off: layout.off.map(nameOf),
        });
      }
    }
    return all as {
      name: string;
      workspace: string;
      role: string;
      blocks: unknown[];
      own: string[];
      layout: unknown[];
      off: string[];
    }[];
  }

  await says(0, { changed: true }, ["dev", "seed"]);
  // It names the web client only where one answers.
  const web = await freePort();
  const beside = { SNOWBLOCKS_WEB_PORT: String(web) };
  const without = await says(0, { state: "ready", web: null }, ["dev", "doctor"], beside);
  assert.match(without.next!, /just dev/);
  const client = createServer().listen(web, "127.0.0.1");
  await once(client, "listening");
  await says(0, { state: "ready", web: `http://127.0.0.1:${web}` }, ["dev", "doctor"], beside);
  client.close();
  const first = await seen();
  const roles = first.map(({ name, workspace, role }) => [name, workspace, role]);
  const expected = Object.entries(people).flatMap(([name, places]) =>
    Object.entries(places).map(([workspace, role]) => [name, workspace, role]),
  );
  assert.deepEqual(roles, expected);
  for (const { blocks } of first) assert(blocks.length >= 5, "A company has few blocks");
  const folders = first[0]!.layout.filter((entry) => Array.isArray(entry));
  assert(folders.length >= 2, "Adam has no folders");
  assert(
    first.some(({ off }) => off.length),
    "Nobody has a block off their rail",
  );
  assert.deepEqual(
    first.filter(({ own }) => own.length).map(({ name, own }) => [name, own]),
    [
      ["felix", ["My Gmail", "Canva"]],
      ["mia", ["Travel"]],
    ],
    "Two people have blocks of their own, and only they see them",
  );
  const { people: listed } = await done<{
    people: {
      username: string;
      name: string;
      instance_administrator: boolean;
      workspaces: { name: string; role: string }[];
    }[];
  }>(["dev", "people"]);
  assert.deepEqual(
    listed.flatMap(({ username, workspaces }) => workspaces.map((w) => [username, w.name, w.role])),
    expected,
  );

  type Accounts = { accounts: { username: string; instance_admin: boolean }[] };
  const { accounts } = await done<Accounts>(["admin", "list", "--as", "felix"]);
  assert.deepEqual(
    accounts.filter((one) => one.instance_admin).map((one) => one.username),
    administrators,
  );
  assert.deepEqual(
    listed.filter((one) => one.instance_administrator).map(({ username }) => username),
    administrators,
  );

  // Nora works with an agent already. Adam has none, so Get started still offers it to him.
  type Agents = { agents: { name: string; goes_to: string | null }[] };
  const agents = async (person: string) =>
    (await done<Agents>(["agent", "list", "--as", person])).agents.map(({ name }) => name);
  for (const person of names)
    assert.deepEqual(
      await agents(person),
      person === "nora" ? ["Claude Code (snowblocks)"] : [],
      person,
    );

  // Some have a photo and some have none, and so do the workspaces, to show both.
  type Pictured = { username: string; photo: string | null }[];
  const nora = ["--as", "nora"];
  const { members } = await done<{ members: Pictured }>([
    ...["member", "list", "-w", "Tidewell", ...nora],
  ]);
  const pictured = members.filter(({ photo }) => photo).map(({ username }) => username);
  assert.deepEqual(pictured.sort(), ["felix", "mia", "nora"]);
  const { workspaces: places } = await done<{
    workspaces: { name: string; picture: string | null }[];
  }>(["workspace", "list", ...nora]);
  assert.deepEqual(
    places.filter(({ picture }) => picture).map(({ name }) => name),
    ["Tidewell"],
  );

  // Both workspaces know a few people and companies. Two people and the agent of Nora changed them.
  type Known = { id: string; name: string; emails?: string[]; companies?: unknown[] };
  const records = async (kind: string, workspace: string, person: string) =>
    (
      await done<{ records: Known[] }>([
        ...["record", "list", kind, "-w", workspace, "--as", person],
      ])
    ).records;
  assert((await records("contact", "Oatfield Bakery", "nora")).length);
  assert((await records("company", "Oatfield Bakery", "nora")).length);
  const contacts = await records("contact", "Tidewell", "mia");
  assert(
    contacts.some(({ name }) => name === "Jiří Dvořák"),
    "Nobody has accents",
  );
  assert(
    contacts.some(({ emails = [] }) => emails.length > 1),
    "Nobody has several addresses",
  );
  assert(
    contacts.some(({ companies = [] }) => companies.length > 1),
    "Nobody works at several companies",
  );
  const by = new Set<string>();
  const companies = await records("company", "Tidewell", "mia");
  const today = ["Zoë Lindgren", "Jiří Dvořák", "Oscar Field", "Oatfield Bakery"];
  for (const { id } of [...contacts, ...companies].filter(({ name }) => today.includes(name))) {
    const history = await done<{ entries: { person: { username: string }; agent?: string }[] }>([
      ...["record", "history", id, "-w", "Tidewell", "--as", "mia"],
    ]);
    for (const { agent, person } of history.entries) by.add(agent ?? person.username);
  }
  assert.deepEqual([...by].sort(), ["Claude Code (snowblocks)", "felix", "nora"]);
  const trash = await done<{ records: Known[] }>([
    ...["record", "list", "contact", "--trash", "-w", "Tidewell", "--as", "mia"],
  ]);
  assert.deepEqual(
    trash.records.map(({ name }) => name),
    ["Jirka Dvořák"],
  );

  // Deals have a past. One was lost and opened again, and all that says when agrees on the days.
  type Event = {
    id: string;
    at: string;
    person: { username: string };
    fields: { field: string; after: unknown }[];
    agent: string | null;
  };
  const halls = ["Tarn Outdoor, climbing halls", "-w", "Tidewell", "--as", "mia"];
  const { entries } = await done<{ entries: Event[] }>(["record", "history", ...halls]);
  const ago = (at: string) =>
    (Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(at.slice(0, 10))) / 86_400_000;
  assert.deepEqual(
    entries.map(({ at, person }) => [ago(at), person.username]),
    [6, 150, 198, 210].map((days) => [days, "nora"]),
  );
  const { record: shown } = await done<{ record: { created_at: string } }>([
    ...["record", "show", ...halls],
  ]);
  assert.equal(shown.created_at, entries.at(-1)!.at);

  const viewer = ["-w", "Tidewell", "--as", "mia"];
  // Tasks due on the same day stay in the order in which they were written.
  const grouped = await done<{ days: { before: number; today: number }; records: Known[] }>([
    "api",
    "listRecords",
    "--kind",
    "task",
    "--by-day",
    "true",
    "--sort",
    '[{"field":"due"},{"field":"created_at"}]',
    "--where",
    '[{"field":"finished_at","is":"empty"}]',
    ...viewer,
  ]);
  const { before: overdue, today: dueToday } = grouped.days;
  assert.deepEqual(
    grouped.records.slice(overdue, overdue + dueToday).map(({ name }) => name),
    ["Answer Callum on quarterly billing", "Write up what Ruben asked about billing"],
  );

  const finished = ["Send Hanne the renewal papers", ...viewer];
  const { record: task } = await done<{ record: { created_at: string; finished_at: string } }>([
    ...["record", "show", ...finished],
  ]);
  const { entries: worked } = await done<{ entries: Event[] }>(["record", "history", ...finished]);
  assert.deepEqual(
    worked.map(({ at, person }) => [at, person.username]),
    [
      [task.finished_at, "felix"],
      [task.created_at, "felix"],
    ],
  );
  assert.equal(ago(task.finished_at), 16);

  const finish = worked[0]!.fields.find(({ field }) => field === "finished_at");
  assert.equal(finish?.after, task.finished_at);
  const { entries: activity } = await done<{ entries: Event[] }>([
    ...["record", "history", "Frostholmen Cold Storage", "--show", "task", ...viewer],
  ]);
  assert.equal(activity[0]!.at, task.finished_at);

  const roster = ["Importing the warehouse roster", ...viewer];
  const { entries: versions } = await done<{ entries: Event[] }>(["record", "history", ...roster]);
  assert.deepEqual(
    versions.map(({ at, person }) => [ago(at), person.username]),
    [
      [14, "nora"],
      [15, "adam"],
    ],
  );
  type Note = { created_at: string; mentions: { name: string }[] };
  const { record: note } = await done<{ record: Note }>(["record", "show", ...roster]);
  assert.equal(note.created_at, versions[1]!.at);
  assert.deepEqual(note.mentions.map(({ name }) => name).sort(), [
    "Adam",
    "Fenna Bos",
    "Halden Robotics",
    "Halden Robotics, pilot",
  ]);
  const { entries: research } = await done<{ entries: Event[] }>([
    ...["record", "history", "Kestrel before the demo", ...viewer],
  ]);
  assert.equal(research[0]!.agent, (await agents("nora"))[0]);

  const contract = "Northgate contract 2026.pdf";
  await done(["file", "get", contract, "--to", own, ...viewer]);
  assert.deepEqual(
    readFileSync(path.join(own, contract)),
    readFileSync(path.join("apps/cli-dev/src/seed/files", contract)),
  );
  for (const [kind, example] of [
    ["task", "Send prislisten til Bjørn"],
    ["note", "Brød til kafeen"],
    ["file", "Levering.txt"],
  ] as const) {
    const bakery = await records(kind, "Oatfield Bakery", "nora");
    assert(bakery.some(({ name }) => name === example));
    assert(!(await records(kind, "Tidewell", "nora")).some(({ name }) => name === example));
  }

  // A later save must still be able to undo a finish from the past.
  await done(["record", "undo", worked[0]!.id, "-w", "Tidewell", "--as", "felix"]);
  const reopened = await done<{ record: { finished_at?: string } }>([
    "record",
    "show",
    ...finished,
  ]);
  assert(!reopened.record.finished_at);

  // Adam signs in with both of his names, as in a browser.
  const { instance_id } = await readiness(url);
  for (const username of ["adam", "adam@artheon.ai"])
    sessionCookie(await post(url, "sign-in", { instance_id, username, password }));

  // Oscar belongs only to the bakery, and Adam only made it.
  const refused = { error: "forbidden" };
  await says(1, refused, ["api", "listBlocks", "--as", "oscar", "--workspace", "Tidewell"]);
  await says(1, refused, ["api", "listBlocks", "--as", "adam", "--workspace", "Oatfield Bakery"]);

  // Nobody adds a company by a slip of the pen, and the refusal says how to add one.
  const slip = {
    error: "unknown_name",
    message: 'No company is called "Nordlis". Closest: Nordlys.',
    next: 'To add it, write new_company="Nordlis".',
  };
  const ines = ["record", "add", "contact", "name=Ines", "companies=Nordlis", "-w", "Tidewell"];
  await says(2, slip, [...ines, ...nora]);

  // Doing it again changes nothing, and neither does looking.
  const seeded = a.dump();
  await says(0, { changed: false }, ["dev", "seed"]);
  await says(0, { state: "ready" }, ["dev", "doctor"]);
  assert.equal(a.dump(), seeded);

  // A name is enough, also without a session.
  rmSync(path.join(own, ".data/snowblocks/sessions"), { recursive: true });
  assert.deepEqual(await seen(), first);

  // Ending a session shows. Nobody signs the person in again behind their back.
  const felix = ["api", "listSessions", "--as", "felix"];
  const { id } = (await done<{ id: string; current: boolean }[]>(felix)).find((s) => s.current)!;
  await done(["api", "revokeSession", "--as", "felix", "--session-id", id]);
  await says(1, { error: "unauthorized" }, felix);

  // A server that runs older code says so. This one stands in front of the real one.
  const second = checkout(b);
  let told: string | undefined = "0123456789abcdef";
  const old = createServer((request, response) => {
    void (async () => {
      const answer = await fetch(url + request.url!);
      const body = (await answer.json()) as Record<string, unknown>;
      if ("code" in body) body.code = told;
      response.writeHead(answer.status, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    })();
  }).listen(0, "127.0.0.1");
  await once(old, "listening");
  const address = old.address();
  assert(address && typeof address !== "string");
  const before = { SNOWBLOCKS_API_URL: `http://127.0.0.1:${address.port}` };
  await says(1, { state: "old_code" }, ["dev", "doctor"], before);
  // One with a public address does not say it, wherever its database is.
  told = undefined;
  await says(1, { state: "real_instance" }, ["dev", "doctor"], before, second);
  old.close();
  old.closeAllConnections();

  // Other data stays, and the way out is named.
  const { instance_id: foreign } = await readiness(other.url);
  const adam = { instance_id: foreign, username: "adam", password: "synthetic workspace phrase" };
  sessionCookie(await claim(other.url, { ...adam, code: issueCode(b, "code") }));
  const filled = b.dump();
  const full = await says(2, { error: "other_data" }, ["dev", "seed"], elsewhere, second);
  assert.match(full.next!, /just fresh/);
  assert.equal(b.dump(), filled);

  // Someone who signed in there from here still cannot be acted as, because it is the instance of
  // another checkout. From that one they can.
  const login = ["api", "signIn", "--username", "adam", "--password", "-"];
  const asAdam = ["api", "listSessions", "--as", "adam"];
  for (const from of [own, second]) await says(0, {}, login, elsewhere, from, adam.password);
  await says(0, {}, asAdam, elsewhere, second);
  const refusedThere = await says(2, { error: "other_checkout" }, asAdam, elsewhere);
  assert.match(refusedThere.message!, /--as works only in the local instance of this checkout/);

  // Days in the past are written straight into a database, and only into that of this checkout. A
  // large workspace elsewhere is filled all the same, with everything from today.
  type Large = { dated: boolean; workspace_id: string };
  const fill = ["dev", "fill", "--one-in", "101"];
  const there = await says(0, {}, fill, elsewhere);
  const here = await says(0, {}, fill);
  const oldest = (database: Postgres, { workspace_id }: Large) =>
    database.sql(`SELECT max(now()::date - entered_at::date) FROM deal_stays
      WHERE workspace_id = '${workspace_id}'`);
  for (const [database, answer, dated] of [
    [a, here, true],
    [b, there, false],
  ] as const) {
    const large = answer as unknown as Large;
    assert.equal(large.dated, dated);
    assert.equal(Number(oldest(database, large)) > 600, dated);
  }
  await other.stop();

  // Starting over gives the same again, whatever was changed or remembered before.
  await done([
    ...["api", "editBlock", "--as", "adam", "--workspace", "Tidewell", "--block", "Slack"],
    ...["--set", '{"name":"Changed"}'],
  ]);
  // While the database is away nothing says to delete it.
  a.stop();
  const away = await says(2, { state: "starting" }, ["dev", "doctor"]);
  assert.doesNotMatch(away.next!, /fresh/);
  a.start();
  await running.stop();
  a.reset();
  // Like just fresh, start both parts of the new instance over.
  rmSync(files, { recursive: true });
  mkdirSync(files, { mode: 0o700 });
  running = await start();
  await says(1, { state: "not_seeded" }, ["dev", "doctor"]);
  await says(0, { changed: true }, ["dev", "seed"]);
  assert.deepEqual(await seen(), first);
  await running.stop();

  const record = readFileSync(path.join(own, ".data/snowblocks/record.jsonl"), "utf8");
  assert(!record.includes(password), "The record holds the password");
}
