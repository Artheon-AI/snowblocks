import {
  type ChildProcess,
  type ExecFileSyncOptions,
  execFileSync,
  spawn,
} from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { availableParallelism, cpus, homedir, loadavg, tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";

import { asOurselves, isRootless } from "./docker.ts";
import { portProblem } from "./ports.ts";
import { entryRequests, following } from "./speed/entries.ts";
import { ask, measure, at, type Context, pick, round, save, server } from "./speed/asking.ts";
import { activity, fillEntries } from "./speed/activity.ts";
import { dealRequests, loseDeals, lostOf, type Request } from "./speed/deals.ts";
import { jobs } from "./speed/jobs.ts";
import { fillOwn } from "./speed/own-data.ts";
import { ownFields } from "./speed/own.ts";
import { mentions } from "./speed/mentions.ts";
import { longHistory } from "./speed/history.ts";

// Measures the limits of docs/adr/0019-lists-of-any-size.md over HTTP: a release build of the
// server and its PostgreSQL share two processors and 4 GB in one container, with 100,000 contacts,
// 20,000 companies and 25,000 deals, while eight people work and an import runs into another
// workspace. The same workspace has 400,000 tasks, 50,000 notes, 20,000 files and a long history.
// With --activity it fills the workspace and runs just the activity of one big company (ADR 25).
//
// What asks runs outside of the container. It takes none of the two processors on a Mac, whose
// Docker has a machine of its own, and says so elsewhere. Everything here is made and removed by
// this run, and nothing else is touched.
//
// With --jobs it measures large changes alone.
// With --fields it measures just the fields of a team on a fresh instance (ADR 30).
// With --mentions it measures just the list before erasing.
// With --browser it makes the same load twice, the second time while a person works in the table in
// a browser on this computer, and says what they see. It leaves out what is about the server alone.

const limits = {
  rows: 100,
  ids: 250,
  search: 150,
  hits: 150,
  open: 50,
  edit: 50,
  board: 100,
  ordered: 100,
  sought: 150,
  move: 50,
  deals: 100,
  company: 100,
  companies: 100,
  mine: 100,
  everyone: 100,
  steps: 100,
  without: 100,
  finish: 50,
  write: 50,
  again: 50,
  notes: 100,
  searchNotes: 150,
  activity: 100,
  import: Infinity,
};
type Group = keyof typeof limits;
/** Requests a second. An import sends 500 contacts with each. */
const rates: Record<Group, number> = {
  rows: 6,
  ids: 3,
  search: 1,
  hits: 4,
  open: 10,
  edit: 5,
  board: 1,
  ordered: 1,
  sought: 0.5,
  move: 1.5,
  deals: 1,
  company: 0.5,
  companies: 0.5,
  mine: 0.5,
  everyone: 0.5,
  steps: 0.5,
  without: 0.5,
  finish: 1,
  write: 1,
  again: 0.5,
  notes: 0.5,
  searchNotes: 0.5,
  activity: 0.5,
  import: 5,
};
const titles: Record<Group, string> = {
  rows: "First rows and count",
  ids: "10,000 IDs",
  search: "Only what a search finds",
  hits: "Where a search stands",
  open: "Open a record",
  edit: "Save an edit",
  board: "The board",
  ordered: "In another order, filtered",
  sought: "The board with a search",
  move: "Move a card",
  deals: "First deals and their sums",
  company: "The page of a company",
  companies: "Companies and open deals",
  mine: "Tasks for one person",
  everyone: "Tasks for everyone",
  steps: "Deals by next step",
  without: "Open without a step",
  finish: "Finish a task",
  write: "Save a note",
  again: "Save again together",
  notes: "Notes",
  searchNotes: "Search in notes",
  activity: "Company activity",
  import: "Import of 500",
};
const seconds = Number(process.env["SNOWBLOCKS_SPEED_SECONDS"] ?? 60);

/** How often each thing is asked that is measured by itself. */
const often = Math.max(3, Math.min(20, seconds));
const hasBrowser = process.argv.includes("--browser");
/** How often the browser does each thing. */
const times = Math.max(3, Math.round(seconds / 2));
const password = "snowblocks-local-dev";

process.chdir(path.resolve(import.meta.dirname, ".."));
const name = `snowblocks-speed-${String(process.pid)}`;
const postgres = "postgres:17-bookworm";
const image = "snowblocks-release:speed";
const target = path.resolve("target/speed");
const cargoHome = process.env["CARGO_HOME"] ?? path.join(homedir(), ".cargo");

function run(command: string, args: string[], options: ExecFileSyncOptions = {}) {
  const output = execFileSync(command, args, {
    maxBuffer: 1e9,
    ...options,
    encoding: "utf8",
  });
  return output.trim();
}
const inside = (args: string[], options: ExecFileSyncOptions = {}) =>
  run("docker", ["exec", "-i", ...args], options);
const sql = (text: string) =>
  inside([name, "psql", "-qAtX", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "snowblocks"], {
    input: text,
  });

let made = false;
let sessions: string | undefined;
/** Goes around the network of Docker, see `bridge.ts`. */
let bridge: { folder: string; near: ChildProcess } | undefined;
function cleanUp() {
  if (bridge) {
    bridge.near.kill();
    run("docker", ["rm", "--force", `${name}-bridge`], { stdio: "pipe" });
    rmSync(bridge.folder, { recursive: true, force: true });
  }
  bridge = undefined;
  if (made) run("docker", ["rm", "--force", "--volumes", name], { stdio: "pipe" });
  made = false;
  if (sessions) rmSync(sessions, { recursive: true, force: true });
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    cleanUp();
    process.exit(1);
  });

/** One long command, so that a signal is still heard. */
async function long(command: string, args: string[], env: Record<string, string> = {}) {
  const child = spawn(command, args, {
    stdio: "inherit",
    env: { ...process.env, ...env },
  });
  const code = await new Promise((resolve) => {
    child.once("error", () => resolve(null));
    child.once("exit", resolve);
  });
  if (code !== 0) throw new Error(`${command} ${args.slice(0, 2).join(" ")} … failed.`);
}

async function build() {
  mkdirSync(target, { recursive: true });
  await long("docker", [
    ...["build", "--quiet", "--tag", image, "--file", "scripts/release/linux.Dockerfile"],
    "scripts/release",
  ]);
  await long("docker", [
    ...["run", "--rm", "--init", "--cpus", String(Math.ceil(availableParallelism() / 3))],
    ...asOurselves(),
    ...["-e", "HOME=/tmp", "-e", "CARGO_TARGET_DIR=/target", "-e", "CARGO_NET_OFFLINE=true"],
    ...["-v", `${process.cwd()}:/src:ro`, "-v", `${target}:/target`, "-w", "/src"],
    ...["-v", `${cargoHome}/registry:/usr/local/cargo/registry:ro`, image],
    ...["cargo", "build", "--locked", "--release", "--package", "snowblocks-server"],
    ...["--bin", "snowblocks-server", "--features", "snowblocks-release/vendored"],
  ]);
  await long("cargo", ["build", "--locked", "--quiet", "--package", "snowblocks-cli-dev"]);
  if (hasBrowser) await long("just", ["web-build"]);
}

async function freePort() {
  for (let port = 41_000 + (process.pid % 1000); ; port++)
    if (!(await portProblem("127.0.0.1", port))) return port;
}

/** The processors of PostgreSQL and the server. Docker without root ignores a limit of its own. */
const two = ["-c", "0,1"];
/** Reach the server at this port of ours without the network of Docker. */
function bridgeTo(port: number) {
  const folder = mkdtempSync(path.join(tmpdir(), "snowblocks-speed-"));
  const program = path.join(import.meta.dirname, "speed/bridge.ts");
  const near = [program, String(port), path.join(folder, "socket")];
  bridge = { folder, near: spawn(process.execPath, near, { stdio: "inherit" }) };
  run("docker", [
    ...["run", "--detach", "--rm", "--name", `${name}-bridge`, "--network", `container:${name}`],
    ...["-v", `${process.execPath}:/bun:ro`, "-v", `${program}:/bridge.ts:ro`],
    ...["-v", `${folder}:/shared`, "--entrypoint", "/bun"],
    ...[postgres, "/bridge.ts", "/shared/socket", String(port)],
  ]);
}

/** As the Compose file of a release does it, except that both are in one container. */
async function start() {
  const port = await freePort();
  server.address = `http://127.0.0.1:${String(port)}`;
  made = true;
  const isAround = isRootless();
  run("docker", [
    ...["run", "--detach", "--rm", "--name", name, "--memory", "4g", "--entrypoint", "taskset"],
    ...(isAround ? [] : ["--publish", `127.0.0.1:${String(port)}:${String(port)}`]),
    ...["-e", "POSTGRES_HOST_AUTH_METHOD=trust"],
    ...["-e", "POSTGRES_INITDB_ARGS=--encoding=UTF8 --locale=C"],
    ...["-v", `${target}/release/snowblocks-server:/usr/local/bin/snowblocks-server:ro`],
    ...(hasBrowser ? ["-v", `${path.resolve("apps/web/dist")}:/web:ro`] : []),
    ...[postgres, ...two, "docker-entrypoint.sh", "postgres", "-clog_error_verbosity=terse"],
  ]);
  if (isAround) bridgeTo(port);
  // The first one, which only prepares the folder, does not listen there.
  const ready = [name, "pg_isready", "-q", "-h", "127.0.0.1"];
  await until("PostgreSQL", () => Promise.resolve(inside(ready)));
  inside([name, "psql", "-qX", "-U", "postgres"], {
    input: "CREATE ROLE snowblocks LOGIN;\nCREATE DATABASE snowblocks OWNER snowblocks;",
  });
  const settings = {
    RUNS_IN: "compose",
    PORT: port,
    DATABASE_SOCKET: "/var/run/postgresql",
    ...(hasBrowser && { WEB_DIR: "/web" }),
  };
  const env = Object.entries(settings).flatMap(([key, value]) => [
    "-e",
    `SNOWBLOCKS_${key}=${String(value)}`,
  ]);
  async function launch() {
    run("docker", [
      ...["exec", "--detach", "--user", "postgres", ...env, name],
      ...[
        "sh",
        "-c",
        `echo $$ > /tmp/server.pid; exec taskset ${two.join(" ")} snowblocks-server >>/tmp/server.log 2>&1`,
      ],
    ]);
    let instance = "";
    await until("Snowblocks", async () => {
      const answer = (await (await fetch(`${server.address}/api/readiness`)).json()) as {
        instance_id?: string;
      };
      if (!answer.instance_id) throw new Error(JSON.stringify(answer));
      instance = answer.instance_id;
    });
    return instance;
  }
  const instance = await launch();
  const restart = async () => {
    const pid = inside([name, "cat", "/tmp/server.pid"]);
    inside([name, "sh", "-c", 'kill -TERM "$1"', "stop", pid]);
    await until("Server shutdown", () =>
      Promise.resolve(inside([name, "test", "!", "-d", `/proc/${pid}`])),
    );
    await launch();
  };
  const code = `snowblocks-server --issue-setup-code /tmp/code >/dev/null && cat /tmp/code`;
  return {
    instance,
    restart,
    code: inside(["--user", "postgres", ...env, name, "sh", "-c", code]),
  };
}

async function until(what: string, works: () => Promise<unknown>) {
  for (let left = 240; ; left--)
    try {
      await works();
      return;
    } catch (error) {
      if (!left)
        throw new Error(`${what} did not start: ${String(error)}`, {
          cause: error,
        });
      await delay(250);
    }
}

/** `just snowblocks`, which has the session of Adam for this address. */
function developing(args: string[], input?: string) {
  const env = { ...process.env, SNOWBLOCKS_API_URL: server.address };
  const stdio = ["pipe", "pipe", "inherit"] as const;
  return run("target/debug/snowblocks-dev", args, {
    env,
    input,
    stdio: [...stdio],
  });
}

const options = {
  plan: [randomUUID(), randomUUID(), randomUUID()],
  people: [] as string[],
};

/**
 * What the API cannot do yet goes in while the contacts do, so that no row has an older version of
 * itself: the fields of a team, owners, and days of the last two and a half years.
 */
function prepareFill(fields: boolean) {
  const quoted = (all: string[]) => `ARRAY['${all.join("','")}']`;
  sql(`INSERT INTO accounts (username, name, email, password_hash)
    SELECT 'person' || n, (ARRAY['Nora Berg', 'Félix Moreau', 'Mia Holm', 'Jana Malá', 'Zoë Lind',
      'Oscar Field', 'Petr Čáp', 'Ina Brown'])[n], 'person' || n || '@large.example', 'none'
    FROM generate_series(1, 8) n`);
  options.people = sql("SELECT id FROM accounts WHERE username LIKE 'person_'").split("\n");
  sql(`CREATE FUNCTION spread() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE n bigint := hashtextextended(NEW.id::text, 0) & 2147483647;
    BEGIN
      NEW.created_at := now() - (n % 900) * interval '1 day' - (n % 86400) * interval '1 second';
      NEW.owner := (${quoted(options.people)})[1 + n % 9];
      IF ${fields ? "false" : "n % 4 > 0"} THEN
        NEW.own := jsonb_build_object('plan', (${quoted(options.plan)})[1 + n % 3],
          'score', n % 1000, 'since', (date '2020-01-01' + (n % 2000)::int)::text,
          'note', (ARRAY['oak', 'mill', 'harbor', 'field', 'ridge'])[1 + n % 5] || ' ' || n % 977,
          'trainer', (${quoted(options.people)})[1 + n % 8]);
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER spread BEFORE INSERT ON contacts FOR EACH ROW EXECUTE FUNCTION spread();
    -- Deals and their stays are up to four months old, or else each is new and in its stage today.
    -- They belong to the same people.
    CREATE FUNCTION spread_deal() RETURNS trigger LANGUAGE plpgsql AS $$
    DECLARE n bigint := hashtextextended(NEW.id::text, 0) & 2147483647;
    BEGIN
      NEW.created_at := now() - (n % 120) * interval '1 day' - (n % 86400) * interval '1 second';
      NEW.owner := (${quoted(options.people)})[1 + n % 9];
      RETURN NEW;
    END $$;
    CREATE FUNCTION spread_stay() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      SELECT now() - (now() - d.created_at) / NEW.number INTO NEW.entered_at
      FROM deals d WHERE d.workspace_id = NEW.workspace_id AND d.id = NEW.deal_id;
      RETURN NEW;
    END $$;
    CREATE TRIGGER spread BEFORE INSERT ON deals FOR EACH ROW EXECUTE FUNCTION spread_deal();
    CREATE TRIGGER spread BEFORE INSERT ON deal_stays FOR EACH ROW EXECUTE FUNCTION spread_stay();`);
}

function finishFill(instance: string, large: string, fields: boolean) {
  sql(`DROP TRIGGER spread ON contacts;
    DROP TRIGGER spread ON deals;
    DROP TRIGGER spread ON deal_stays;
    DROP FUNCTION spread, spread_deal, spread_stay;`);
  if (!fields)
    sql(`INSERT INTO record_fields (workspace_id, kind, key, name, type, place)
    SELECT '${large}', 'contact', 'own.' || key, key, type, 1 FROM (VALUES ('plan', 'choice'),
      ('score', 'number'), ('since', 'date'), ('note', 'text'), ('trainer', 'person')) f (key, type);
    INSERT INTO record_options (workspace_id, id, list, name, colour, place)
    SELECT '${large}', id::uuid, 'contact.own.plan', name, 'blue', place FROM unnest(
      ARRAY['${options.plan.join("','")}'], ARRAY['Gold', 'Silver', 'Bronze'])
      WITH ORDINALITY f (id, name, place);`);
  // The people sign in without a password, because eight at once are more than the limit allows.
  const importing = sql(`WITH made AS (INSERT INTO workspaces (name, created_by, creation_id,
      first_setup) VALUES ('Import', '${options.people[0]!}', 'import', false) RETURNING id)
    INSERT INTO memberships (workspace_id, account_id, role)
    SELECT id, '${options.people[0]!}', 'owner' FROM made RETURNING workspace_id`);
  sql(`INSERT INTO memberships (workspace_id, account_id, role)
    SELECT '${large}', id::uuid, 'editor' FROM unnest(ARRAY['${options.people.join("','")}']) id`);
  const enter = (workspace: string, account: string, kind = "browser"): Context => {
    const token = randomBytes(16).toString("hex");
    const digest = createHash("sha256").update(token).digest("hex");
    sql(`INSERT INTO sessions (account_id, token_hash, expires_at, kind)
      VALUES ('${account}', '\\x${digest}', now() + interval '1 day', '${kind}')`);
    const membership = sql(`SELECT id FROM memberships
      WHERE workspace_id = '${workspace}' AND account_id = '${account}'`);
    return {
      workspace: {
        actor: { instance_id: instance, account_id: account },
        workspace_id: workspace,
        membership_id: membership,
      },
      headers: { authorization: `Bearer ${token}` },
    };
  };
  return {
    people: options.people.map((account) => enter(large, account)),
    importer: enter(importing, options.people[0]!),
    // Whoever may erase somebody, in a terminal, where an agent can work for them.
    owner: enter(large, sql("SELECT id FROM accounts WHERE username = 'adam'"), "terminal"),
  };
}

/** A list, with what the numbers call it. */
type List = { called: string; asks: Record<string, unknown> };
const of = (kind: string) => ({ company: "companies ", deal: "deals " })[kind] ?? "";
const by = (field: string, descending = false, kind = "contact"): List => ({
  called: `${of(kind)}by ${field}${descending ? ", last first" : ""}`,
  asks: { kind, sort: [{ field, descending }] },
});
const only = (field: string, is: string, value: unknown = null, kind = "contact"): List => ({
  called: `${of(kind)}${field} ${is.replaceAll("_", " ")}`,
  asks: { kind, where: [{ field, is, value }] },
});
const search = (text: string): List => ({
  called: `“${text}”`,
  asks: { kind: "contact", search: text },
});
/** What a table shows at the beginning. */
const shown = [
  ...["name", "companies.job_title", "main_company", "status", "main_email", "main_phone"],
  ...["owner", "added_by"],
];
/** By several fields, or in one of several, or with nothing said there. */
const more = (called: string, asks: object): List => ({
  called,
  asks: { kind: "contact", ...asks },
});
const both = (one: List, other: List): List => ({
  called: `${one.called}, ${other.called}`,
  asks: { ...one.asks, ...other.asks },
});

type Field = {
  field: string;
  type: string;
  operators: string[];
  options?: { id: string; name: string }[];
  parts?: Field[];
};
/** Every order and one filter of each kind, with values that some of them have. */
async function every(who: Context) {
  const lists: List[] = [];
  const first = async (kind: string) =>
    (await ask<{ records: { id: string }[] }>(who, "records/list", { kind })).records[0]?.id;
  const [company, contact] = [await first("company"), await first("contact")];
  const values: Record<string, string | number> = {
    contains: "an",
    more_than: 100,
    less_than: 100,
    before: "2026-01-01",
    after: "2026-01-01",
    in_last: 30,
    in_next: 30,
    more_than_ago: 30,
    more_than_away: 30,
    during: "this month",
  };
  // An amount is a text, so that none is rounded.
  const saying = (is: string, type: string) =>
    type === "money" && values[is] ? String(values[is]) : (values[is] ?? null);
  for (const kind of ["contact", "company", "deal"]) {
    const { fields } = await ask<{ fields: Field[] }>(who, "records/fields", { kind });
    const all = fields.flatMap((field) => [field, ...(field.parts ?? [])]);
    const whole = {
      field: "name",
      type: "text",
      operators: ["contains", "empty", "filled"],
    };
    if (kind === "contact") all.unshift(whole);
    for (const { field, type, operators, options: chosen } of all) {
      lists.push(by(field, false, kind), by(field, true, kind));
      const linked = field === "contacts" ? contact : company;
      const id = chosen?.[0]?.id ?? (type === "person" ? options.people[0] : linked);
      for (const is of operators)
        lists.push(only(field, is, is.startsWith("is") ? id : saying(is, type), kind));
    }
  }
  return lists;
}

type Mix = { rows: List[]; ids: List[]; search: List[]; hits: List[] };
async function mixes(who: Context) {
  const { fields } = await ask<{ fields: Field[] }>(who, "records/fields", {
    kind: "contact",
  });
  const status = fields.find(({ field }) => field === "status")?.options;
  const customer = only("status", "is", status?.at(2)?.id);
  const others = [
    ...[by("name", true), by("main_company"), by("status"), by("own.note"), by("owner")],
    ...[by("created_at", true), customer],
    by("open_deals", true),
    more("by status, then name, last first", {
      sort: [
        { field: "status", descending: false },
        { field: "name", descending: true },
      ],
    }),
    more("two statuses", {
      where: [{ field: "status", is: "is", value: status?.slice(1, 3).map(({ id }) => id) }],
    }),
    more("no owner", { where: [{ field: "owner", is: "empty", value: null }] }),
    ...[both(customer, by("created_at", true)), only("companies.job_title", "contains", "advis")],
  ];
  const words = ["nora", "capek", "north", "no", "n", "601", "zzzz", "capek north", "stonebakery"];
  const mix = (names: number): Mix => ({
    rows: [...Array<List>(names).fill(by("name")), ...others],
    ids: ["name", "main_company", "status", "own.note", "owner", "emails"]
      .map((field) => by(field))
      .concat(by("name", true)),
    search: words.map(search),
    hits: words.map((word) => more(search(word).called, { search: word, shown })),
  });
  return { half: mix(others.length), quarter: mix(Math.round(others.length / 3)) };
}

type Took = { group: Group; called: string; ms: number };
/** How long the processors of the container worked, in seconds. */
const worked = () => {
  const text = inside([name, "cat", "/sys/fs/cgroup/cpu.stat"]);
  return Number(/usage_usec (\d+)/.exec(text)?.[1]) / 1e6;
};
const host = () => loadavg().map((load) => load.toFixed(1))[0]!;

let imported = 0;
const contacts = () =>
  Array.from({ length: 500 }, () => {
    const at = ++imported;
    const [first, last] = [pick(["Nora", "Jiří", "Zoë", "Omar", "Wei"]), pick(["Lind", "Čapek"])];
    return {
      kind: "contact",
      add: {
        first_name: first,
        last_name: `${last} ${String(at)}`,
        emails: [`i${String(at)}@company${String(at % 2000)}.example`],
        phones: [`+420${String(601_000_000 + (at % 9_000_000))}`],
        location: pick(["Praha", "Oslo", "Porto"]),
      },
    };
  });

/** Eight people and an import for so long. Each request has its moment, whatever became of others. */
type Entries = Awaited<ReturnType<typeof entryRequests>>["requests"];
async function load(
  people: Context[],
  importer: Context,
  ids: string[],
  entries: Entries | undefined,
  mix: Mix,
  long: number,
) {
  const took: Took[] = [];
  const opened: { id: string; location?: string }[] = [];
  const open = async () => {
    const asked = { ids: [pick(ids)] };
    const answer = await ask<{ records: typeof opened }>(pick(people), "records/read", asked);
    // Whoever edits it later says what is there now, so each is open only once.
    const at = opened.findIndex(({ id }) => id === answer.records[0]!.id);
    if (at < 0) opened.push(answer.records[0]!);
  };
  const list = (what: string, lists: List[]) => {
    const { called, asks } = pick(lists);
    return { called, work: () => ask(pick(people), `records/${what}`, asks) };
  };
  const requests: Partial<Record<Group, () => Request>> = {
    rows: () => list("list", mix.rows),
    ids: () => list("ids", mix.ids),
    search: () => list("list", mix.search),
    hits: () => list("hits", mix.hits),
    open: () => ({ called: "", work: open }),
    // Whoever changes something has it open, and says what they saw.
    edit: () => {
      const { id, location } = opened.shift() ?? { id: "" };
      const edit = [
        {
          field: "location",
          saw: location ?? null,
          want: `Place ${String(took.length)}`,
        },
      ];
      return {
        called: "",
        work: () => (id ? save(pick(people), [{ kind: "contact", id, edit }]) : open()),
      };
    },
    ...(await dealRequests(people)),
    ...entries,
    import: () => ({ called: "", work: () => save(importer, contacts()) }),
  };
  await Promise.all(Array.from({ length: 5 }, open));
  const before = { cpu: worked(), host: host() };
  const from = performance.now();
  const everything: Promise<void>[] = [];
  const failed: string[] = [];
  const groups = (Object.keys(rates) as Group[]).filter((group) => group in requests);
  await Promise.all(
    groups.map(async (group) => {
      let due = from;
      for (;;) {
        // As people come: at any moment, whatever the others do. An import goes on at its pace.
        const gap = group === "import" ? 1 : -Math.log(1 - Math.random());
        due += (gap * 1000) / rates[group];
        if (due > from + long * 1000) return;
        await delay(Math.max(0, due - performance.now()));
        const { called, work } = requests[group]!();
        const mine = due;
        // From when it was due, so that nothing that waited here is left out.
        const answered = work().then(
          () => void took.push({ group, called, ms: performance.now() - mine }),
          (error: unknown) => void failed.push(`${titles[group]}: ${String(error)}`),
        );
        everything.push(answered);
      }
    }),
  );
  await Promise.all(everything);
  const spent = (performance.now() - from) / 1000;
  const cpu = ((worked() - before.cpu) / spent / 2) * 100;
  return { took, failed, cpu, before: before.host, after: host() };
}

let met = true;
function report(
  what: string,
  { took, failed, cpu, before, after }: Awaited<ReturnType<typeof load>>,
  counts = false,
) {
  console.log(`\n${what}
  Two processors, busy for ${cpu.toFixed(0)}%. Load of this computer ${before} before and ${after} after.
  ${"".padEnd(24)}   95th middle  limit  requests`);
  if (failed.length) {
    if (counts) met = false;
    console.log(`  ${String(failed.length)} FAILED, such as ${failed[0]!}`);
  }
  for (const [group, title] of Object.entries(titles) as [Group, string][]) {
    const all = took.filter((one) => one.group === group);
    const ms = all.map((one) => one.ms);
    if (!all.length) continue;
    const [slow, limit] = [at(ms, 0.95), limits[group]];
    const over = slow > limit;
    if (over && counts) met = false;
    const allowed = Number.isFinite(limit) ? String(limit) : "";
    console.log(
      `  ${title.padEnd(24)} ${round(slow)} ${round(at(ms, 0.5))} ${allowed.padStart(6)} ${String(ms.length).padStart(9)}${over ? "  OVER" : ""}`,
    );
    const kinds = new Map<string, Took[]>();
    for (const one of all) kinds.set(one.called, [...(kinds.get(one.called) ?? []), one]);
    if (kinds.size > 1)
      for (const [called, some] of [...kinds].toSorted(([a], [b]) => a.localeCompare(b)))
        console.log(
          `    ${called.slice(0, 42).padEnd(42)} ${round(
            at(
              some.map((one) => one.ms),
              0.95,
            ),
          )} ${round(
            at(
              some.map((one) => one.ms),
              0.5,
            ),
          )} ${String(some.length).padStart(5)}`,
        );
  }
}

/** Wait until PostgreSQL has nothing left to do that it does by itself. */
async function settle() {
  const from = performance.now();
  for (;;) {
    const busy = sql(`SELECT string_agg(s.relname, ', ') FROM pg_stat_user_tables s
      JOIN pg_class c ON c.oid = s.relid
      CROSS JOIN LATERAL (SELECT
        coalesce(max(option_value) FILTER (WHERE option_name = 'autovacuum_vacuum_insert_scale_factor'), '0.2')::float AS inserted,
        coalesce(max(option_value) FILTER (WHERE option_name = 'autovacuum_vacuum_scale_factor'), '0.2')::float AS dead,
        coalesce(max(option_value) FILTER (WHERE option_name = 'autovacuum_analyze_scale_factor'), '0.1')::float AS changed
        FROM pg_options_to_table(c.reloptions)) o
      WHERE s.n_ins_since_vacuum > 1000 + o.inserted * greatest(c.reltuples, 0)
        OR s.n_dead_tup > 50 + o.dead * greatest(c.reltuples, 0)
        OR s.n_mod_since_analyze > 50 + o.changed * greatest(c.reltuples, 0)
        OR EXISTS (SELECT FROM pg_stat_activity a WHERE a.backend_type = 'autovacuum worker'
          AND a.query LIKE '%' || s.relname || '%')`);
    if (!busy) return Math.round((performance.now() - from) / 1000);
    if (performance.now() - from > 900_000)
      throw new Error(`PostgreSQL is still busy with ${busy}.`);
    await delay(2000);
  }
}

/** Each list by itself, one after the other, while nothing else happens. */
async function alone(who: Context, lists: List[], times: number) {
  const before = host();
  const rows: string[] = [];
  let above = 0;
  for (const { called, asks } of lists) {
    const ms: number[] = [];
    for (let left = times; left; left--) {
      const from = performance.now();
      await ask(who, "records/list", asks);
      ms.push(performance.now() - from);
    }
    const slow = at(ms, 0.95);
    if (slow > limits.rows) above++;
    rows.push(
      `  ${called.slice(0, 44).padEnd(44)} ${round(slow)} ${round(at(ms, 0.5))}${slow > limits.rows ? "  ABOVE 100" : ""}`,
    );
  }
  console.log(`\nEvery order and filter by itself, ${String(times)} requests each, nobody else there.
  Load of this computer ${before} before and ${host()} after. ${String(above)} of ${String(lists.length)} are above 100 ms.
  ${"".padEnd(44)}   95th middle\n${rows.join("\n")}`);
}

type Seen = { what: string; ms: (number | null)[]; limit?: number };
/** Somebody works in a browser of their own process, so that the load here does not slow it. */
async function person() {
  const child = spawn("node", ["apps/web/test/speed.mts", server.address, String(times)], {
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, SNOWBLOCKS_SPEED_PASSWORD: password },
  });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  const next = async () => {
    const { value, done } = await lines.next();
    if (done) throw new Error("The browser gave up.");
    return value;
  };
  await next();
  return async () => JSON.parse(await next()) as { seen: Seen[]; asked: number; scrolled: number };
}

/** What somebody saw in the browser. */
function reportSeen(all: Seen[]) {
  console.log(`\nWhat a person sees in the browser meanwhile, in ms
  ${"".padEnd(28)}   95th middle slowest  limit  times over`);
  for (const { what, ms: took, limit = Infinity } of all) {
    // What never came has no number.
    const ms = took.map((one) => one ?? Infinity);
    // Of frames each one counts.
    const worst = Math.max(...ms);
    const value = what.startsWith("A frame") || what.startsWith("In which") ? worst : at(ms, 0.95);
    const isOver = value > limit;
    if (isOver) met = false;
    const over = ms.filter((one) => one > limit).length;
    console.log(
      `  ${what.padEnd(28)} ${round(at(ms, 0.95))} ${round(at(ms, 0.5))}  ${round(worst)} ${(Number.isFinite(limit) ? String(limit) : "").padStart(6)} ${String(ms.length).padStart(6)} ${String(over).padStart(4)}${isOver ? "  OVER" : ""}`,
    );
  }
}

async function filledServer(fields: boolean) {
  const { instance, code, restart } = await start();
  sessions = path.resolve(
    ".data/snowblocks/sessions",
    new URL(server.address).host.replaceAll(/[.:]/g, (sign) => (sign === "." ? "%2E" : "%3A")),
  );
  if (existsSync(sessions)) rmSync(sessions, { recursive: true });
  const adam = ["--username", "adam", "--email", "adam@large.example"];
  const secrets = `${code}\n${password}\n`;
  developing(["api", "claimInstance", ...adam, "--code", "-", "--password", "-"], secrets);
  prepareFill(fields);
  const filled = JSON.parse(developing(["dev", "fill"])) as {
    workspace_id: string;
    seconds: number;
  };
  console.log(`Filled over HTTP in ${String(filled.seconds)}s.`);
  return { ...finishFill(instance, filled.workspace_id, fields), restart };
}

async function otherMeasurements() {
  const { people, importer, owner, restart } = await filledServer(false);
  const { ids } = await ask<{ ids: string[] }>(people[0]!, "records/ids", {
    kind: "contact",
  });
  const { half, quarter } = await mixes(people[0]!);
  if (!hasBrowser && !process.argv.includes("--activity") && !process.argv.includes("--mentions")) {
    report(
      "Right after the contact and deal fill, before PostgreSQL looked after its tables",
      await load(people, importer, ids, undefined, half, seconds / 2),
    );
    console.log(`PostgreSQL was done with its tables by itself after ${String(await settle())}s.`);
  }
  const subjects = await fillEntries(owner, sql);
  const { company } = subjects;
  const { requests: entries, steps } = await entryRequests(people, company, sql);
  if (process.argv.includes("--mentions")) {
    met = await mentions(owner, sql);
  } else if (process.argv.includes("--activity")) {
    met = await activity(owner, sql, restart, company);
  } else if (hasBrowser) {
    await settle();
    const alone = await load(people, importer, ids, entries, half, seconds * 2);
    report("The load without the browser", alone, true);
    await settle();
    const work = await person();
    const from = performance.now();
    const long = 12 * times;
    const [beside, { seen, asked, scrolled, spent }] = await Promise.all([
      load(people, importer, ids, entries, half, long),
      work().then((what) => ({ ...what, spent: (performance.now() - from) / 1000 })),
    ]);
    report("The same load with the browser", beside, true);
    reportSeen(seen);
    console.log(
      `  The browser scrolled to row ${String(scrolled)}, asked for a list ${String(asked)} times and was done after ${spent.toFixed(0)}s of ${String(long)}s.`,
    );
    if (spent > long) met = false;
  } else {
    console.log("On their own with fresh statistics, 20 answers each, in milliseconds.");
    if (!(await activity(owner, sql, restart, company))) met = false;
    if (!(await (await dealRequests(people)).alone())) met = false;
    if (!(await following(people[0]!, steps, subjects))) met = false;
    for (const [group, request] of Object.entries(entries) as [keyof Entries, () => Request][]) {
      if (!(await measure(titles[group], limits[group], () => request().work()))) met = false;
    }
    await settle();
    await alone(people[0]!, await every(people[0]!), often);
    report(
      "THE NUMBERS THAT COUNT: half of the first rows by name",
      await load(people, importer, ids, entries, half, seconds * 2),
      true,
    );
    await settle();
    report(
      "A quarter of the first rows by name",
      await load(people, importer, ids, entries, quarter, seconds),
    );
    await settle();
    if (!(await loseDeals(owner, sql))) met = false;
    if (!(await longHistory(owner, await lostOf(owner), often))) met = false;
    if (!(await mentions(owner, sql))) met = false;
  }
  console.log(
    `\n${String(imported)} contacts were imported meanwhile. ${sql("SELECT pg_size_pretty(pg_database_size('snowblocks'))")} in all.`,
  );
}

try {
  await build();
  const docker = run("docker", ["info", "--format", "{{.NCPU}} processors, {{.OperatingSystem}}"]);
  console.log(`Docker has ${docker}. The container has two of them and 4 GB, and this script, which
asks, runs on the computer itself (${String(availableParallelism())} processors).`);
  if (process.platform === "linux")
    console.log(
      `It may take time from those two here. Start it with taskset -c 2-${String(cpus().length - 1)} to prevent that.`,
    );
  const onlyJobs = process.argv.includes("--jobs");
  const onlyFields = process.argv.includes("--fields");
  if (
    onlyJobs ||
    onlyFields ||
    (!hasBrowser && !process.argv.includes("--activity") && !process.argv.includes("--mentions"))
  ) {
    const { owner, people, importer } = await filledServer(true);
    if (onlyJobs) await fillOwn(owner, options.people, sql);
    else met = await ownFields(owner, people[0]!, importer, options.people, sql);
    if (!onlyFields && !(await jobs(owner, people, sql))) met = false;
    cleanUp();
  }
  if (!onlyFields && !onlyJobs) await otherMeasurements();
  console.log(met ? "\nEvery limit is met." : "\nNOT every limit is met.");
} catch (error) {
  if (made) console.error(inside([name, "tail", "-n", "20", "/tmp/server.log"]));
  throw error;
} finally {
  cleanUp();
}
process.exitCode = met ? 0 : 1;
