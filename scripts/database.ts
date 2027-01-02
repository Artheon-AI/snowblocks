import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";

import { lockCheckout } from "./check-lock";
import { Postgres } from "./postgres";
import { takeTurn } from "./queue";

// What needs a disposable PostgreSQL with the schema of this checkout:
//   prepare   writes what SQLx learned about each query to apps/server/.sqlx
//   check     does the same elsewhere and compares, so that nothing stale or left over stays, and
//             restores a copy of the schema
//   test      runs the database tests of the server

const agents = [
  ...["CLAUDECODE", "CODEX_SANDBOX", "CODEX_THREAD_ID", "CURSOR_AGENT", "GEMINI_CLI", "OPENCODE"],
  ...["AI_AGENT", "AGENT"],
];
const saved = path.resolve("apps/server/.sqlx");
const migrations = "apps/server/migrations";
const [task] = process.argv.slice(2);

const tasks: Record<string, [suite: string, run: () => Promise<void>]> = {
  prepare: ["prepare-queries", prepare],
  check: ["check-queries", check],
  test: ["test-database", test],
};
const [suite, run] = tasks[task ?? ""] ?? [];
if (!suite || !run) {
  console.error(`Choose one of ${Object.keys(tasks).join(", ")}.`);
  process.exit(1);
}
// The runner already holds the checkout when it hands us its place in the queue.
if (!process.env.SNOWBLOCKS_PLACE) await lockCheckout();
await takeTurn(suite);
const database = Postgres.disposable();
let output: string | undefined;
let child: ReturnType<typeof spawn> | undefined;
function cleanUp() {
  database.close();
  if (output) rmSync(output, { recursive: true, force: true });
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    child?.kill(signal);
    cleanUp();
    process.exit(1);
  });

async function cargo(args: string[], env: Record<string, string>) {
  child = spawn("cargo", args, { stdio: "inherit", env: { ...process.env, ...env } });
  const code = await new Promise((resolve) => {
    child?.once("error", () => resolve(null));
    child?.once("exit", resolve);
  });
  if (code !== 0) throw new Error(`cargo ${args[0]} failed.`);
}

/** Compile the server against the database. The macros write one file for each query. */
async function describe() {
  // Not through the server, which does not compile while a query is new.
  // Its queries also read the table that SQLx makes before the first migration.
  database.sql(`CREATE TABLE _sqlx_migrations (version bigint PRIMARY KEY, description text NOT NULL,
    installed_on timestamptz NOT NULL DEFAULT now(), success boolean NOT NULL,
    checksum bytea NOT NULL, execution_time bigint NOT NULL)`);
  for (const name of readdirSync(migrations).toSorted())
    if (name.endsWith(".sql")) database.sql(readFileSync(path.join(migrations, name), "utf8"));
  mkdirSync("target", { recursive: true });
  output = mkdtempSync(path.resolve("target/queries-"));
  // A folder of its own, because the crate has to be compiled again each time, and that would
  // replace the programs that other checks are running.
  const target = ["--target-dir", "target/queries"];
  await cargo(["clean", "--quiet", "--package", "snowblocks-server", ...target], {});
  await cargo(["check", "--locked", "--package", "snowblocks-server", "--all-targets", ...target], {
    SQLX_OFFLINE: "false",
    SQLX_OFFLINE_DIR: output,
    DATABASE_URL: `postgres:///snowblocks?host=${database.socket}&port=5432&user=snowblocks`,
  });
  return read(output);
}

/** The files by name. A folder that does not exist has none. */
function read(folder: string): Map<string, string> {
  const files = new Map<string, string>();
  if (existsSync(folder))
    for (const name of readdirSync(folder).toSorted())
      files.set(name, readFileSync(path.join(folder, name), "utf8"));
  return files;
}

async function prepare() {
  const queries = await describe();
  rmSync(saved, { recursive: true, force: true });
  mkdirSync(saved);
  for (const [name, text] of queries) await Bun.write(path.join(saved, name), text);
  console.log(`Saved ${String(queries.size)} queries. Commit apps/server/.sqlx.`);
}
/** An operator only learns that a copy cannot be restored when they need it. */
function restores() {
  database.sql("CREATE DATABASE restored");
  try {
    database.sql(database.dump("--schema-only"), "restored");
  } catch (error) {
    throw new Error(
      "No copy of the database could be restored. If a column or an index needs a function that " +
        "calls another one of ours, write both with RETURN and not as a text in quotes, so that " +
        `PostgreSQL knows what comes first.\n${error instanceof Error ? error.message : ""}`,
    );
  }
}
async function check() {
  const [now, then] = [await describe(), read(saved)];
  restores();
  const problems = [
    ...[...now].filter(([name]) => !then.has(name)).map(([name]) => `${name} is missing`),
    ...[...then].filter(([name]) => !now.has(name)).map(([name]) => `${name} is left over`),
    ...[...now]
      .filter(([name, text]) => then.has(name) && then.get(name) !== text)
      .map(([name]) => `${name} is stale`),
  ];
  if (problems.length)
    throw new Error(
      `The saved queries do not fit the schema:\n${problems.join("\n")}\nRun just prepare-queries.`,
    );
  console.log(`All ${String(now.size)} saved queries fit the schema.`);
}
async function test() {
  // Each test is a process with up to three servers, and as many run at once as there are
  // processors. Together they need more connections than PostgreSQL allows by itself.
  database.sql("ALTER SYSTEM SET max_connections = 300");
  database.stop();
  database.start();
  // The server has to ask for the level it needs, whatever an operator chose here.
  database.sql("ALTER DATABASE snowblocks SET default_transaction_isolation = 'repeatable read'");
  // The command line names the agent that started it, and the history then shows it. The tests have
  // to say the same for a person, an agent and GitHub. The names are in apps/cli/src/automated.rs.
  for (const name of agents) delete process.env[name];
  // By a filter, because naming the package would compile the server again with other features.
  const only = ["--lib", "--run-ignored", "only", "-E", "package(=snowblocks-server)"];
  await cargo(
    [
      "nextest",
      "run",
      "--locked",
      "--no-pager",
      "--no-fail-fast",
      ...only,
      ...process.argv.slice(3),
    ],
    {
      SNOWBLOCKS_TEST_DATABASE: database.socket,
    },
  );
}

try {
  database.start();
  await run();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  cleanUp();
}
