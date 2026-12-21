import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";

function postgresBin() {
  const candidates = [
    process.env.SNOWBLOCKS_PG_BIN,
    "/opt/homebrew/opt/postgresql@17/bin",
    "/usr/local/opt/postgresql@17/bin",
  ];
  try {
    candidates.push(execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim());
  } catch {
    // Server tools may be on PATH without pg_config.
  }
  return candidates.find((dir) => dir && existsSync(path.join(dir, "initdb"))) ?? "";
}

const bin = postgresBin();

// Never inherit a developer's usual cluster, connection service or credentials.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith("PG")),
);

export class Postgres {
  readonly #temporary: boolean;
  readonly #data: string;
  readonly #socket: string;
  #running = false;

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
    try {
      return execFileSync(path.join(bin, command), args, {
        env: { ...env, PGHOST: this.#socket, PGUSER: "snowblocks", PGPORT: "5432" },
        stdio: "pipe",
        encoding: "utf8",
        input,
      }).trim();
    } catch {
      throw new Error(`PostgreSQL ${command} failed. Check the server tools and data directory.`);
    }
  }

  start() {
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
    this.#running = true;
    if (!this.sql("SELECT 1 FROM pg_database WHERE datname = 'snowblocks'", "postgres")) {
      this.#run("createdb", ["snowblocks"]);
    }
  }

  sql(sql: string, database = "snowblocks") {
    return this.#run("psql", ["-XAtq", "-v", "ON_ERROR_STOP=1", "-d", database], sql);
  }

  stop(mode: "immediate" | "fast" = "fast") {
    if (!this.#running && !this.#temporary) return;
    if (!existsSync(path.join(this.#data, "postmaster.pid"))) return;
    this.#run("pg_ctl", ["-D", this.#data, "-m", mode, "-w", "stop"]);
    this.#running = false;
  }

  reset() {
    if (!this.#temporary) throw new Error("Cannot reset a persistent instance.");
    this.stop();
    rmSync(this.#data, { recursive: true, force: true });
    this.start();
  }

  close() {
    this.stop();
    rmSync(this.#socket, { recursive: true, force: true });
  }
}
