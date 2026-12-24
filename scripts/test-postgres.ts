import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { Postgres, findServerTools } from "./postgres";
import { takeTurn } from "./queue";

await takeTurn("test-launcher");
const root = process.cwd();
const temp = mkdtempSync("/tmp/snowblocks-supervisor-");
const data = path.join(temp, ".data/postgres");
const pid = path.join(data, "postmaster.pid");
const env = { ...process.env };
delete env.SNOWBLOCKS_DATABASE_SOCKET;
delete env.SNOWBLOCKS_PUBLIC_ORIGIN;
try {
  const versions = path.join(temp, "versions");
  const server = path.join(versions, "16/bin");
  const client = path.join(versions, "17/bin");
  for (const dir of [server, client]) {
    mkdirSync(dir, { recursive: true });
    for (const tool of [
      "psql",
      "createdb",
      ...(dir === server ? ["initdb", "postgres", "pg_ctl"] : []),
    ]) {
      writeFileSync(path.join(dir, tool), "#!/bin/sh\necho 'postgres (PostgreSQL) 16.3'\n", {
        mode: 0o700,
      });
    }
  }
  assert.equal(findServerTools([client], versions), server);
  assert.throws(() => findServerTools([client], versions, "15"), /SNOWBLOCKS_PG_BIN/);
  process.chdir(temp);
  copyFileSync(path.join(root, "justfile"), "justfile");
  symlinkSync(path.join(root, "scripts"), "scripts");
  for (const command of ["setup-code", "recover-admin"]) {
    const result = spawnSync("just", [command], { env, encoding: "utf8", input: "" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Start just dev or set SNOWBLOCKS_DATABASE_SOCKET/);
    assert(!result.stderr.includes("sed:"));
  }
  const cargo = execFileSync("which", ["cargo"], { encoding: "utf8" }).trim();
  writeFileSync("cargo", '#!/bin/sh\ncd "$PROJECT" || exit 1\nexec "$CARGO_PATH" "$@"\n', {
    mode: 0o700,
  });
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  assert(address && typeof address !== "string");
  probe.close();
  await once(probe, "close");
  const supervisor = spawn("bun", [path.join(root, "scripts/dev.ts"), "--server-only"], {
    detached: true,
    stdio: "inherit",
    env: {
      ...env,
      PROJECT: root,
      CARGO_PATH: cargo,
      PATH: temp + ":" + env.PATH,
      SNOWBLOCKS_HOST: "127.0.0.1",
      SNOWBLOCKS_PORT: String(address.port),
    },
  });
  const exited = once(supervisor, "exit");
  try {
    let socket = "";
    for (let i = 0; i < 1500 && !socket; i++) {
      await delay(10);
      assert.equal(supervisor.exitCode, null);
      if (existsSync(pid)) socket = readFileSync(pid, "utf8").split("\n")[4] ?? "";
    }
    assert(socket.startsWith("/tmp/snowblocks-") && supervisor.pid);
    process.kill(-supervisor.pid, "SIGTERM");
    await exited;
    assert(!existsSync(pid), "PostgreSQL outlived its supervisor");
    assert(!existsSync(socket));
  } finally {
    if (supervisor.exitCode === null && supervisor.signalCode === null) supervisor.kill();
    await exited;
  }
  const first = Postgres.local();
  const second = Postgres.local();
  try {
    first.start();
    assert.throws(() => second.start());
    second.close();
    assert.equal(first.sql("SELECT 1"), "1");
    first.stop();
    first.start();
    assert.equal(first.sql("SELECT 1"), "1");

    first.sql("CREATE TABLE kept ()");
    const reset = (answer: string, extra = {}) =>
      spawnSync("just", ["reset-db"], {
        env: { ...env, ...extra },
        encoding: "utf8",
        input: answer,
      });
    assert.match(reset("y\n").stderr, /Stop just dev first/);
    assert.equal(first.sql("SELECT count(*) FROM kept"), "0");
    first.stop();
    for (const name of ["SNOWBLOCKS_DATABASE_SOCKET", "SNOWBLOCKS_PUBLIC_ORIGIN"])
      assert.match(reset("y\n", { [name]: "set" }).stderr, new RegExp(`${name} is set`));
    assert.notEqual(reset("n\n").status, 0);
    assert(existsSync(data), "A refused reset deleted the database");
    // A crash leaves this file behind, here with the ID of a process that has ended.
    writeFileSync(pid, `${String(spawnSync("true").pid)}\n`);
    assert.equal(reset("y\n").status, 0);
    assert(!existsSync(data));
    first.start();
    assert.equal(first.sql("SELECT to_regclass('kept') IS NULL"), "t");
  } finally {
    second.close();
    first.close();
  }
} finally {
  process.chdir(root);
  if (!existsSync(pid)) rmSync(temp, { recursive: true, force: true });
}
