import { execFileSync, spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  createSnowblocksClient,
  getHealth,
  resolveApiBaseUrl,
  resolveServerAddress,
  resolveWebPort,
} from "../packages/api-client/src/index";

import { Postgres } from "./postgres";

const serverOnly = process.argv.includes("--server-only");
const cancellation = new AbortController();
const { signal } = cancellation;
const children = new Set<Child>();

async function checkPort(host: string, port: number, key: string) {
  await new Promise<void>((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => {
      const reason = error.code === "EADDRINUSE" ? "already in use" : "unavailable";
      reject(
        new Error(
          `${host} port ${String(port)} is ${reason}. Set ${key} to another port (1–65535).`,
        ),
      );
    });
    probe.listen({ host, port, exclusive: true }, () => probe.close(() => resolve()));
  });
}

type Child = ReturnType<typeof launch>;

function launch(command: string, args: string[], cwd = ".", env = process.env) {
  signal.throwIfAborted();
  const child = spawn(command, args, {
    cwd,
    env,
    detached: true,
    stdio: ["ignore", "inherit", "inherit"],
  });
  const exited = new Promise<number>((resolve) => {
    child.once("error", () => {
      console.error(`[dev] Could not start ${command}. Run just setup and retry.`);
      resolve(1);
    });
    child.once("exit", (code) => resolve(code ?? 1));
  });
  const job = { pid: child.pid, exited };
  children.add(job);
  void exited.then(() => children.delete(job));
  return job;
}

async function stop(job: Child) {
  const send = (name: NodeJS.Signals) => {
    if (!job.pid || !children.has(job)) return;
    try {
      process.kill(-job.pid, name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  };
  send("SIGTERM");
  const timer = setTimeout(() => send("SIGKILL"), 4000);
  await job.exited;
  clearTimeout(timer);
}

async function ready(job: Child, url: string, probe: () => Promise<boolean>) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    if (!children.has(job)) throw new Error(`${url} exited during startup.`);
    if (await probe().catch(() => false)) return;
    await delay(120, undefined, { signal });
  }
  throw new Error(`Timed out waiting for ${url}.`);
}

let database: Postgres | undefined;

async function dev() {
  const env = {
    host: process.env.SNOWBLOCKS_HOST,
    port: process.env.SNOWBLOCKS_PORT,
    apiUrl: process.env.SNOWBLOCKS_API_URL,
  };
  const { host, port, url } = resolveServerAddress(env);
  const webPort = resolveWebPort(process.env.SNOWBLOCKS_WEB_PORT);
  const webUrl = `http://127.0.0.1:${String(webPort)}`;
  if (!serverOnly && resolveApiBaseUrl(env) !== url) {
    throw new Error(
      "SNOWBLOCKS_API_URL must match the server started by just dev. Unset it or change SNOWBLOCKS_HOST and SNOWBLOCKS_PORT.",
    );
  }
  if (!serverOnly && host === "127.0.0.1" && port === webPort) {
    throw new Error("SNOWBLOCKS_PORT and SNOWBLOCKS_WEB_PORT must differ on the same host.");
  }
  await checkPort(host, port, "SNOWBLOCKS_PORT");
  if (!serverOnly) await checkPort("127.0.0.1", webPort, "SNOWBLOCKS_WEB_PORT");

  const build = launch("cargo", ["build", "--locked", "--bin", "snowblocks-server"]);
  if (await build.exited) throw new Error("Rust build failed.");
  signal.throwIfAborted();
  const metadata = JSON.parse(
    execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], { encoding: "utf8" }),
  ) as { target_directory: string };
  database = process.env.SNOWBLOCKS_DATABASE_SOCKET === undefined ? Postgres.local() : undefined;
  try {
    database?.start();
  } catch (error) {
    database?.stop();
    console.error(error instanceof Error ? error.message : "Database startup failed.");
  }
  const server = launch(
    path.join(metadata.target_directory, "debug", "snowblocks-server"),
    [],
    ".",
    {
      ...process.env,
      SNOWBLOCKS_DATABASE_SOCKET: database?.socket ?? process.env.SNOWBLOCKS_DATABASE_SOCKET,
    },
  );
  void server.exited.then(() => database?.close());
  if (serverOnly) {
    const code = await server.exited;
    if (!signal.aborted) process.exitCode = code;
    return;
  }
  const client = createSnowblocksClient(url);
  await ready(
    server,
    url,
    async () => (await getHealth({ client, signal, timeoutMs: 1000 })).status === "ok",
  );

  // Give Vite the exact target we probed, including when a mode-specific .env exists.
  process.env.SNOWBLOCKS_API_URL = url;
  process.env.SNOWBLOCKS_WEB_PORT = String(webPort);
  const web = launch("node", ["node_modules/.bin/vite"], "apps/web");
  await ready(
    web,
    webUrl,
    async () =>
      (
        await fetch(webUrl, {
          redirect: "error",
          signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]),
        })
      ).ok,
  );
  if (!children.has(server)) throw new Error("Rust server exited during startup.");

  const restart = `SNOWBLOCKS_HOST=${host} SNOWBLOCKS_PORT=${String(port)} SNOWBLOCKS_WEB_PORT=${String(webPort)} just server`;
  console.log(`
Snowblocks dev is ready
  Web client  : ${webUrl} (pid ${String(web.pid)})
  Rust server : ${url} (pid ${String(server.pid)})
  Stop both   : Press Ctrl-C
  Server-only : kill ${String(server.pid)}  (restart: ${restart})`);

  void server.exited.then(() => {
    if (!signal.aborted)
      console.log(`[dev] Rust stopped. Retry in the browser, then restart with: ${restart}`);
  });
  await web.exited;
  if (!signal.aborted) throw new Error("Web dev server exited unexpectedly.");
}

for (const name of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(name, () => cancellation.abort());
}
signal.addEventListener("abort", () => {
  for (const job of children) void stop(job);
});
try {
  await dev();
} catch (error) {
  if (!signal.aborted) {
    console.error("[dev]", error instanceof Error ? error.message : "Startup failed.");
    process.exitCode = 1;
  }
} finally {
  cancellation.abort();
  await Promise.all([...children].map((job) => job.exited));
  database?.close();
}
