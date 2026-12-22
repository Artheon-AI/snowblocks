import { execFileSync, spawnSync } from "node:child_process";
import {
  accessSync,
  constants,
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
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

export class Postgres {
  readonly #temporary: boolean;
  readonly #data: string;
  readonly #socket: string;
  #bin = "";

  private constructor(temporary: boolean) {
    this.#temporary = temporary;
    this.#socket = mkdtempSync("/tmp/snowblocks-");
    this.#data = temporary ? path.join(this.#socket, "data") : path.resolve(".data/postgres");
  }

  static disposable() {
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
        `PostgreSQL ${command} failed. Check SNOWBLOCKS_PG_BIN and the data directory.`,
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
