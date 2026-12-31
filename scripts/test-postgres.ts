import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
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
async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const address = probe.address();
  assert(address && typeof address !== "string");
  probe.close();
  await once(probe, "close");
  return address.port;
}
const root = process.cwd();
const temp = mkdtempSync("/tmp/snowblocks-supervisor-");
const data = path.join(temp, ".data/postgres");
const files = path.join(temp, ".data/files");
const pid = path.join(data, "postmaster.pid");
const env = { ...process.env };
delete env.SNOWBLOCKS_DATABASE_SOCKET;
delete env.SNOWBLOCKS_PUBLIC_ORIGIN;
delete env.SNOWBLOCKS_FILES;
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
  const supervisor = spawn("bun", [path.join(root, "scripts/dev.ts"), "--server-only"], {
    detached: true,
    stdio: "inherit",
    env: {
      ...env,
      PROJECT: root,
      CARGO_PATH: cargo,
      PATH: temp + ":" + env.PATH,
      SNOWBLOCKS_HOST: "127.0.0.1",
      SNOWBLOCKS_PORT: String(await freePort()),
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
    for (const name of [
      "SNOWBLOCKS_DATABASE_SOCKET",
      "SNOWBLOCKS_PUBLIC_ORIGIN",
      "SNOWBLOCKS_FILES",
    ])
      assert.match(reset("y\n", { [name]: "set" }).stderr, new RegExp(`${name} is set`));
    assert.notEqual(reset("n\n").status, 0);
    assert(existsSync(data), "A refused reset deleted the database");
    // A crash leaves this file behind, here with the ID of a process that has ended.
    writeFileSync(pid, `${String(spawnSync("true").pid)}\n`);
    mkdirSync(files, { recursive: true });
    writeFileSync(path.join(files, "kept"), "ours");
    assert.equal(reset("y\n").status, 0);
    assert(!existsSync(files));
    assert(!existsSync(data));
    first.start();
    assert.equal(first.sql("SELECT to_regclass('kept') IS NULL"), "t");
    first.stop();
  } finally {
    second.close();
    first.close();
  }

  // One command starts over, here with the web client and just snowblocks of this checkout.
  mkdirSync(".git");
  symlinkSync(path.join(root, "apps"), "apps");
  // Vite runs once for each folder, and the instance of this checkout may have it there already.
  const node = execFileSync("which", ["node"], { encoding: "utf8" }).trim();
  writeFileSync("node", '#!/bin/sh\nexec "$NODE_BINARY" "$@" --bypass-lock\n', { mode: 0o700 });
  const [port, webPort] = [await freePort(), await freePort()].map(String);
  const local = {
    ...env,
    PROJECT: root,
    CARGO_PATH: cargo,
    NODE_BINARY: node,
    PATH: temp + ":" + env.PATH,
    SNOWBLOCKS_HOST: "127.0.0.1",
    SNOWBLOCKS_PORT: port,
    SNOWBLOCKS_WEB_PORT: webPort,
  };
  delete (local as NodeJS.ProcessEnv).SNOWBLOCKS_API_URL;
  const just = (command: string, extra = {}) =>
    spawnSync("just", command.split(" "), {
      env: { ...local, ...extra },
      encoding: "utf8",
      // One that should be refused and is not would run on.
      timeout: 40_000,
    });
  const { target_directory } = JSON.parse(
    execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], {
      cwd: root,
      encoding: "utf8",
    }),
  ) as { target_directory: string };
  const snowblocks = (...args: string[]) => {
    const { stdout } = spawnSync(path.join(target_directory, "debug/snowblocks-dev"), args, {
      env: local,
      encoding: "utf8",
    });
    return JSON.parse(stdout) as { state?: string; error?: string; web?: string | null };
  };
  /** Run it in the background, as an agent does, until the instance answers. */
  async function begin(command: string, extra = {}) {
    const child = spawn("just", [command], { env: { ...local, ...extra }, stdio: "inherit" });
    const ended = once(child, "exit");
    const ready = snowblocks("dev", "doctor", "--wait", "90");
    assert.equal(ready.state, "ready", JSON.stringify(ready));
    // Not the promise itself, which this function would wait for.
    return { ended };
  }
  const answers = (at = port) =>
    fetch(`http://127.0.0.1:${at!}/`).then(
      () => true,
      () => false,
    );
  const installation = async () => {
    const readiness = await fetch(`http://127.0.0.1:${port!}/api/readiness`);
    return ((await readiness.json()) as { instance_id: string }).instance_id;
  };

  try {
    // Settings of a real instance stop it before it deletes anything.
    const marker = path.join(data, "untouched");
    writeFileSync(marker, "");
    for (const name of [
      "SNOWBLOCKS_DATABASE_SOCKET",
      "SNOWBLOCKS_PUBLIC_ORIGIN",
      "SNOWBLOCKS_FILES",
    ]) {
      const refused = just("fresh", { [name]: "set" });
      assert.notEqual(refused.status, 0);
      assert.match(refused.stderr, new RegExp(`${name} is set.*Nothing was deleted`));
    }
    assert(existsSync(marker));
    // Nor does it follow a link to the database of someone else.
    const theirs = path.join(temp, "theirs");
    renameSync(data, theirs);
    symlinkSync(theirs, data);
    assert.match(just("fresh").stderr, /leads out of this checkout. Nothing was deleted/);
    assert(existsSync(path.join(theirs, "untouched")));
    rmSync(data);
    renameSync(theirs, data);

    const otherFiles = path.join(temp, "other-files");
    mkdirSync(otherFiles);
    writeFileSync(path.join(otherFiles, "kept"), "theirs");
    symlinkSync(otherFiles, files);
    for (const command of ["fresh", "--yes reset-db"]) {
      assert.match(just(command).stderr, /leads out of this checkout. Nothing was deleted/);
      assert(existsSync(marker));
    }
    rmSync(files);
    mkdirSync(files);
    writeFileSync(path.join(files, "old"), "");
    const running = await begin("fresh");
    assert(!existsSync(path.join(files, "old")));
    assert(existsSync(files));
    assert.equal(readFileSync(path.join(otherFiles, "kept"), "utf8"), "theirs");
    assert(!existsSync(marker), "The old database is still there");
    const before = await installation();
    assert(await answers(webPort));
    assert.equal(snowblocks("dev", "doctor").web, `http://127.0.0.1:${webPort!}`);
    // Whoever does it twice loses nothing.
    assert.match(just("fresh").stderr, /just stop.*Nothing was deleted/);
    assert.equal(await installation(), before);
    assert.match(just("stop").stdout, /Stopped/);
    await running.ended;
    assert(!existsSync(pid), "PostgreSQL still runs");
    assert(!(await answers()) && !(await answers(webPort)));
    assert.match(just("stop").stdout, /Nothing runs/);

    // Only the running server is told here that it has a public address.
    const server = spawn("just", ["server"], {
      env: { ...local, SNOWBLOCKS_PUBLIC_ORIGIN: "https://snowblocks.example.com" },
      stdio: "inherit",
    });
    const ended = once(server, "exit");
    for (let i = 0; snowblocks("dev", "doctor").state !== "real_instance"; i++) {
      assert(i < 300 && server.exitCode === null, JSON.stringify(snowblocks("dev", "doctor")));
      await delay(100);
    }
    assert.equal(await installation(), before, "Starting it again lost the data");
    assert.equal(snowblocks("dev", "seed").error, "real_instance");

    // Nothing stays behind when the supervisor had no time to clean up.
    const [record] = readdirSync(".data/running");
    const { supervisor } = JSON.parse(
      readFileSync(path.join(".data/running", record!), "utf8"),
    ) as { supervisor: { pid: number } };
    assert(supervisor.pid > 1);
    process.kill(supervisor.pid, "SIGKILL");
    await ended;
    assert(await answers());
    assert.match(just("stop").stdout, /Stopped/);
    assert(!(await answers()) && !existsSync(pid));

    // Its data is still that of a real instance once it stopped and nothing else says so.
    for (const command of ["fresh", "--yes reset-db"])
      assert.match(just(command).stderr, /real instance.*Nothing was deleted/);
    assert(existsSync(path.join(data, "PG_VERSION")), "The data of a real instance is gone");
  } finally {
    just("stop");
  }
} finally {
  process.chdir(root);
  if (!existsSync(pid)) rmSync(temp, { recursive: true, force: true });
}
