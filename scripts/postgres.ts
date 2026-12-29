import { execFileSync, spawnSync } from "node:child_process";
import {
  accessSync,
  constants,
  cpSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

export function findServerTools(candidates: string[], versions?: string, major?: string) {
  const dirs = [...candidates];
  if (versions && existsSync(versions)) {
    for (const name of readdirSync(versions)
      .filter((v) => /^\d+$/.test(v))
      .sort((a, b) => Number(b) - Number(a))) {
      dirs.push(path.join(versions, name, "bin"));
    }
  }
  for (const dir of dirs) {
    if (!dir) continue;
    try {
      for (const tool of ["postgres", "initdb", "pg_ctl", "psql", "createdb"]) {
        accessSync(path.join(dir, tool), constants.X_OK);
      }
      const version = execFileSync(path.join(dir, "postgres"), ["--version"], {
        encoding: "utf8",
        stdio: "pipe",
      }).match(/PostgreSQL\) (\d+)/)?.[1];
      if (version && (!major || version === major)) return dir;
    } catch {
      // A client-only installation may have its own pg_config.
    }
  }
  throw new Error(
    `Install complete PostgreSQL${major ? " " + major : ""} server tools or set SNOWBLOCKS_PG_BIN to their bin directory.`,
  );
}

function postgresBin(data: string) {
  const version = path.join(data, "PG_VERSION");
  const major = existsSync(version) ? readFileSync(version, "utf8").trim() : undefined;
  const override = process.env.SNOWBLOCKS_PG_BIN;
  if (override) return findServerTools([path.resolve(override)], undefined, major);
  const candidates = ["/opt/homebrew/opt/postgresql@17/bin", "/usr/local/opt/postgresql@17/bin"];
  try {
    candidates.push(
      execFileSync("pg_config", ["--bindir"], { encoding: "utf8", stdio: "pipe" }).trim(),
    );
  } catch {
    // Server tools may be installed without pg_config.
  }
  candidates.push(...(process.env.PATH ?? "").split(path.delimiter).filter(path.isAbsolute));
  return findServerTools(candidates, "/usr/lib/postgresql", major);
}

// Never inherit a developer's usual cluster, connection service or credentials.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("PG")),
);
// On a Mac PostgreSQL does not start without a locale, and a background service has none.
if (!env.LC_ALL && !env.LC_CTYPE && !env.LANG) env.LC_ALL = "C";

/** Names the process a disposable cluster belongs to. A folder without it is never removed. */
const ownerFile = "disposable-owner";
export type Owner = { pid: number; started: string };

export function processes() {
  const options = {
    // Ctrl-C reaches the whole group, and whoever asks here still has to clean up then.
    detached: true,
    encoding: "utf8" as const,
    env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
    maxBuffer: 64 * 1024 * 1024,
  };
  const listed = spawnSync("ps", ["-Awwo", "pid=,lstart=,command="], options);
  if (listed.status !== 0) throw new Error("ps could not list the processes.");
  return listed.stdout.split("\n").flatMap((line) => {
    // The start time has five words, as in Mon Dec 21 19:55:03 2026.
    const [, pid, started, command] = /^\s*(\d+)\s+((?:\S+\s+){4}\d{4})\s+(.*)$/.exec(line) ?? [];
    return pid && started && command !== undefined ? [{ pid: Number(pid), started, command }] : [];
  });
}

function readOwner(folder: string): Owner | undefined {
  try {
    const { pid, started } = JSON.parse(
      readFileSync(path.join(folder, ownerFile), "utf8"),
    ) as Partial<Owner>;
    return Number.isInteger(pid) && Date.parse(started ?? "")
      ? { pid: pid!, started: started! }
      : undefined;
  } catch {
    return undefined;
  }
}

function recordedFolders() {
  return readdirSync("/tmp")
    .filter((name) => /^snowblocks-\w{6}$/.test(name))
    .flatMap((name) => {
      const folder = path.join("/tmp", name);
      const owner = readOwner(folder);
      const mine = lstatSync(folder, { throwIfNoEntry: false })?.uid === process.getuid?.();
      return owner && mine ? [{ folder, owner }] : [];
    });
}

/**
 * Remove a cluster whose run ended without cleaning up, as after kill -9.
 * Several runs may do this at once, so what another one already removed is fine.
 */
function remove(folder: string, server?: number) {
  // Without the whole path, which tests read as a database of this run.
  const name = path.basename(folder);
  try {
    // PostgreSQL ends all its processes at once and frees its shared memory.
    if (server && isRunning(server)) process.kill(server, "SIGQUIT");
    for (let i = 0; server && isRunning(server); i++) {
      if (i === 100) throw new Error("PostgreSQL did not stop.");
      sleep(50);
    }
    // The record goes last, so that a removal that is cut off can be finished.
    for (const entry of readdirSync(folder))
      if (entry !== ownerFile) rmSync(path.join(folder, entry), { recursive: true, force: true });
    rmSync(folder, { recursive: true, force: true });
    console.log(`Removed the database of an ended run (${name})`);
  } catch (error) {
    if (existsSync(folder))
      console.warn(`Could not remove the database of an ended run (${name}):`, error);
  }
}

function isRunning(pid: number) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** This process, or another one that runs, so that its ID is not mistaken for a later one. */
export function identify(running: ReturnType<typeof processes>, id = process.pid) {
  const found = running.find(({ pid }) => pid === id);
  return found && { pid: found.pid, started: found.started };
}

/** Another process may have the same ID by now. Linux can be a second off. */
export const isAlive = (owner: Owner, running: ReturnType<typeof processes>) =>
  running.some(
    ({ pid, started }) =>
      pid === owner.pid && Math.abs(Date.parse(started) - Date.parse(owner.started)) < 5000,
  );

let self: Owner | undefined;
/** Record this process as the owner. The first call also cleans up after runs that ended. */
export function claim(folder: string) {
  if (!self) {
    // Read the records first. A run that starts in between is then missing here, not below.
    const recorded = recordedFolders();
    const running = processes();
    self = identify(running);
    if (!self) throw new Error("ps does not list this process.");
    for (const { folder: other, owner } of recorded) {
      if (!isAlive(owner, running))
        remove(other, running.find(({ command }) => command.includes(` -D ${other}/data `))?.pid);
    }
  }
  writeFileSync(path.join(folder, ownerFile), JSON.stringify(self));
}

export class Postgres {
  readonly #temporary: boolean;
  readonly #data: string;
  readonly #socket: string;
  #bin = "";

  private constructor(temporary: boolean) {
    this.#temporary = temporary;
    this.#socket = mkdtempSync("/tmp/snowblocks-");
    this.#data = temporary ? path.join(this.#socket, "data") : path.resolve(".data/postgres");
    if (temporary) claim(this.#socket);
  }

  /** The process takes its turn first, because macOS has few servers for all checkouts. */
  static disposable() {
    if (!process.env.SNOWBLOCKS_PLACE)
      throw new Error("Call takeTurn from scripts/queue.ts before using a disposable database.");
    return new Postgres(true);
  }

  static local() {
    return new Postgres(false);
  }

  get socket() {
    return this.#socket;
  }

  #run(command: string, args: string[], input?: string) {
    // A group signal must reach the supervisor without interrupting pg_ctl
    // between launching the postmaster and reporting its status.
    const options = {
      detached: true,
      env: { ...env, PGHOST: this.#socket, PGUSER: "snowblocks", PGPORT: "5432" },
      encoding: "utf8" as const,
      input,
    };
    const result = spawnSync(path.join(this.#bin, command), args, options);
    if (result.status !== 0)
      throw new Error(
        `PostgreSQL ${command} failed: ${result.stderr?.trim() || String(result.error)}`,
      );
    return result.stdout.trim();
  }

  start() {
    this.#bin = postgresBin(this.#data);
    if (existsSync(path.join(this.#data, "postmaster.pid")))
      throw new Error("Check the existing PostgreSQL server before restarting this checkout.");
    if (!existsSync(path.join(this.#data, "PG_VERSION"))) {
      this.#run("initdb", [
        "-D",
        this.#data,
        "-U",
        "snowblocks",
        "-E",
        "UTF8",
        "--locale=C",
        "--auth-local=trust",
        "--auth-host=reject",
      ]);
    }
    this.#run("pg_ctl", [
      "-D",
      this.#data,
      "-l",
      path.join(this.#data, "server.log"),
      "-o",
      `-k ${this.#socket} -h '' -p 5432 -c log_min_error_statement=panic`,
      "-w",
      "start",
    ]);

    if (!this.sql("SELECT 1 FROM pg_database WHERE datname = 'snowblocks'", "postgres")) {
      this.#run("createdb", ["snowblocks"]);
    }
  }

  sql(sql: string, database = "snowblocks") {
    return this.#run("psql", ["-XAtq", "-v", "ON_ERROR_STOP=1", "-d", database], sql);
  }

  stop(mode: "immediate" | "fast" = "fast") {
    const pid = path.join(this.#data, "postmaster.pid");
    if (!this.#bin || !existsSync(pid)) return;
    const [, directory, , , socket] = readFileSync(pid, "utf8").split("\n");
    if (
      socket !== this.#socket ||
      !directory ||
      realpathSync(directory) !== realpathSync(this.#data)
    )
      return;
    this.#run("pg_ctl", ["-D", this.#data, "-m", mode, "-w", "stop"]);
  }

  reset() {
    if (!this.#temporary) throw new Error("Cannot reset a persistent instance.");
    this.stop();
    rmSync(this.#data, { recursive: true, force: true });
    this.start();
  }

  /** Set the whole data directory aside, as a file-level backup would. */
  backUp() {
    if (!this.#temporary) throw new Error("Cannot copy a persistent instance.");
    this.stop();
    rmSync(this.#data + ".backup", { recursive: true, force: true });
    cpSync(this.#data, this.#data + ".backup", { recursive: true });
    this.start();
  }

  /** Go back to that copy. What was written since is gone. */
  restore() {
    if (!this.#temporary) throw new Error("Cannot replace a persistent instance.");
    this.stop();
    rmSync(this.#data, { recursive: true });
    cpSync(this.#data + ".backup", this.#data, { recursive: true });
    this.start();
  }

  /** The schema and every row. */
  dump(...options: string[]) {
    const dumped = this.#run("pg_dump", ["--no-owner", ...options, "snowblocks"]);
    // Newer versions begin and end it with a word that is new each time.
    return dumped.replace(/^\\(un)?restrict .*$/gm, "");
  }

  /** Start as a new cluster that holds a dump of another one. */
  loadFrom(other: Postgres) {
    if (!this.#temporary) throw new Error("Cannot replace a persistent instance.");
    this.sql(other.#run("pg_dump", ["--no-owner", "snowblocks"]));
  }

  close() {
    this.stop();
    rmSync(this.#socket, { recursive: true, force: true });
  }
}
