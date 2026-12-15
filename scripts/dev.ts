import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  createSnowblocksClient,
  DEFAULT_API_HOST,
  DEFAULT_API_PORT,
  getHealth,
  parseTcpPort,
  resolveApiBaseUrl,
  resolveWebPort,
} from "../packages/api-client/src/index";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, "..");

type ManagedProcess = {
  name: string;
  child: ChildProcess;
  exited: boolean;
  exitPromise: Promise<{ code: number | null; signal: NodeJS.Signals | null }>;
};

function formatHostForUrl(host: string): string {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

function normalizeBindHost(host: string): string {
  if (host.startsWith("[") && host.endsWith("]")) {
    return host.slice(1, -1);
  }
  return host;
}

function isAddrInUse(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "EADDRINUSE"
  );
}

async function assertPortAvailable(options: {
  label: string;
  host: string;
  port: number;
  envVar: string;
  suggestion: string;
}): Promise<void> {
  const bindHost = normalizeBindHost(options.host);
  await new Promise<void>((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();

    probe.once("error", (error) => {
      if (isAddrInUse(error)) {
        const displayAddr = `${formatHostForUrl(bindHost)}:${String(options.port)}`;
        reject(
          new Error(
            `${options.label} address ${displayAddr} is already in use.\n` +
              `Stop the existing process or set ${options.envVar} to an alternate port, for example:\n` +
              `  ${options.suggestion}`,
          ),
        );
        return;
      }

      const message = error instanceof Error ? error.message : String(error);
      reject(
        new Error(
          `Failed to probe ${options.label} address ${formatHostForUrl(bindHost)}:${String(options.port)}: ${message}`,
        ),
      );
    });

    probe.listen({ host: bindHost, port: options.port, exclusive: true }, () => {
      probe.close((closeErr) => {
        if (closeErr) {
          reject(closeErr);
          return;
        }
        resolve();
      });
    });
  });
}

function resolveTargetDir(): string {
  const metadataRaw = execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const metadata = JSON.parse(metadataRaw) as { target_directory: string };
  return metadata.target_directory;
}

function buildServerBinary(): string {
  console.log("[dev] Building snowblocks-server...");
  execFileSync("cargo", ["build", "--package", "snowblocks-server", "--bin", "snowblocks-server"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
  const binaryName = process.platform === "win32" ? "snowblocks-server.exe" : "snowblocks-server";
  return path.join(resolveTargetDir(), "debug", binaryName);
}

function pipeWithPrefix(
  stream: NodeJS.ReadableStream | null,
  prefix: string,
  target: NodeJS.WriteStream,
): void {
  if (!stream) {
    return;
  }

  let remainder = "";
  stream.on("data", (chunk: Buffer) => {
    remainder += chunk.toString("utf8");
    const lines = remainder.split(/\r?\n/);
    remainder = lines.pop() ?? "";
    for (const line of lines) {
      target.write(`${prefix} ${line}\n`);
    }
  });
  stream.on("end", () => {
    if (remainder.length > 0) {
      target.write(`${prefix} ${remainder}\n`);
      remainder = "";
    }
  });
}

function spawnManaged(options: {
  name: string;
  command: string;
  args: string[];
  cwd: string;
  env: NodeJS.ProcessEnv;
}): ManagedProcess {
  const child = spawn(options.command, options.args, {
    cwd: options.cwd,
    env: options.env,
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });

  pipeWithPrefix(child.stdout, `[${options.name}]`, process.stdout);
  pipeWithPrefix(child.stderr, `[${options.name}]`, process.stderr);

  const managed: ManagedProcess = {
    name: options.name,
    child,
    exited: false,
    exitPromise: new Promise((resolve) => {
      child.once("exit", (code, signal) => {
        managed.exited = true;
        resolve({ code, signal });
      });
    }),
  };

  return managed;
}

function signalProcessGroup(managed: ManagedProcess, signal: NodeJS.Signals): void {
  if (managed.exited || managed.child.pid === undefined) {
    return;
  }

  try {
    if (process.platform !== "win32") {
      process.kill(-managed.child.pid, signal);
    } else {
      managed.child.kill(signal);
    }
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? (error as { code?: unknown }).code
        : undefined;
    if (code !== "ESRCH") {
      throw error;
    }
  }
}

async function stopManaged(managed: ManagedProcess | null): Promise<void> {
  if (!managed || managed.exited) {
    return;
  }

  signalProcessGroup(managed, "SIGTERM");

  const exitedInTime = await Promise.race([
    managed.exitPromise.then(() => true),
    new Promise<boolean>((resolve) => {
      setTimeout(() => resolve(false), 4_000);
    }),
  ]);

  if (!exitedInTime && !managed.exited) {
    signalProcessGroup(managed, "SIGKILL");
    await managed.exitPromise;
  }
}

async function waitForReady(options: {
  label: string;
  proc: ManagedProcess;
  timeoutMs: number;
  probe: () => Promise<boolean>;
}): Promise<void> {
  const deadline = Date.now() + options.timeoutMs;
  while (Date.now() < deadline) {
    if (options.proc.exited) {
      const result = await options.proc.exitPromise;
      throw new Error(
        `${options.label} exited during startup (code=${String(result.code)}, signal=${String(result.signal)}).`,
      );
    }

    try {
      if (await options.probe()) {
        return;
      }
    } catch {
      // Retry until ready or timeout.
    }

    await new Promise((resolve) => setTimeout(resolve, 120));
  }

  throw new Error(`Timed out waiting for ${options.label} to become ready.`);
}

async function main(): Promise<void> {
  let serverProc: ManagedProcess | null = null;
  let webProc: ManagedProcess | null = null;
  const lifecycle: { shuttingDown: boolean; shutdownPromise: Promise<void> | null } = {
    shuttingDown: false,
    shutdownPromise: null,
  };

  const shutdown = (exitCode: number): Promise<void> => {
    if (lifecycle.shutdownPromise) {
      return lifecycle.shutdownPromise;
    }
    lifecycle.shuttingDown = true;
    lifecycle.shutdownPromise = (async () => {
      if (webProc || serverProc) {
        console.log("\n[dev] Stopping Snowblocks dev processes...");
        await Promise.all([stopManaged(webProc), stopManaged(serverProc)]);
      }
      process.exitCode = exitCode;
    })();
    return lifecycle.shutdownPromise;
  };

  const onSignal = (signal: NodeJS.Signals) => {
    console.log(`\n[dev] Received ${signal}.`);
    void shutdown(0);
  };

  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  try {
    const host = process.env.SNOWBLOCKS_HOST?.trim() || DEFAULT_API_HOST;
    const serverPort = parseTcpPort(
      "SNOWBLOCKS_PORT",
      process.env.SNOWBLOCKS_PORT,
      DEFAULT_API_PORT,
    );
    const webPort = resolveWebPort(process.env.SNOWBLOCKS_WEB_PORT);
    const apiBaseUrl = resolveApiBaseUrl({
      apiUrl: process.env.SNOWBLOCKS_API_URL,
      host,
      port: serverPort,
    });

    const serverUrl = `http://${formatHostForUrl(normalizeBindHost(host))}:${String(serverPort)}`;
    const webUrl = `http://127.0.0.1:${String(webPort)}`;

    if (normalizeBindHost(host) === "127.0.0.1" && serverPort === webPort) {
      throw new Error(
        `SNOWBLOCKS_PORT (${String(serverPort)}) and SNOWBLOCKS_WEB_PORT (${String(webPort)}) must be different ports.`,
      );
    }

    const alternateServerPort = serverPort === 3001 ? 3101 : serverPort + 100;
    const alternateWebPort = webPort === 5173 ? 5183 : webPort + 10;

    await assertPortAvailable({
      label: "Rust server",
      host,
      port: serverPort,
      envVar: "SNOWBLOCKS_PORT",
      suggestion: `SNOWBLOCKS_PORT=${String(alternateServerPort)} SNOWBLOCKS_WEB_PORT=${String(webPort)} just dev`,
    });

    await assertPortAvailable({
      label: "Web dev server",
      host: "127.0.0.1",
      port: webPort,
      envVar: "SNOWBLOCKS_WEB_PORT",
      suggestion: `SNOWBLOCKS_PORT=${String(serverPort)} SNOWBLOCKS_WEB_PORT=${String(alternateWebPort)} just dev`,
    });

    const serverBinaryPath = buildServerBinary();

    const sharedEnv: NodeJS.ProcessEnv = {
      ...process.env,
      SNOWBLOCKS_HOST: host,
      SNOWBLOCKS_PORT: String(serverPort),
      SNOWBLOCKS_WEB_PORT: String(webPort),
    };

    serverProc = spawnManaged({
      name: "server",
      command: serverBinaryPath,
      args: [],
      cwd: repoRoot,
      env: sharedEnv,
    });

    const serverClient = createSnowblocksClient(serverUrl);
    await waitForReady({
      label: `Rust server (${serverUrl})`,
      proc: serverProc,
      timeoutMs: 15_000,
      probe: async () => {
        const health = await getHealth({ client: serverClient, timeoutMs: 1_000 });
        return health.status === "ok";
      },
    });

    webProc = spawnManaged({
      name: "web",
      command: "bun",
      args: ["run", "--cwd", "apps/web", "dev"],
      cwd: repoRoot,
      env: sharedEnv,
    });

    await waitForReady({
      label: `Web dev server (${webUrl})`,
      proc: webProc,
      timeoutMs: 20_000,
      probe: async () => {
        const response = await fetch(webUrl, {
          cache: "no-store",
          signal: AbortSignal.timeout(1_000),
        });
        return response.ok;
      },
    });

    const restartCmd =
      host === DEFAULT_API_HOST && serverPort === DEFAULT_API_PORT && webPort === 5173
        ? "just server"
        : `SNOWBLOCKS_HOST=${host} SNOWBLOCKS_PORT=${String(serverPort)} SNOWBLOCKS_WEB_PORT=${String(webPort)} just server`;

    console.log("");
    console.log("Snowblocks dev is ready");
    console.log(`  Web client  : ${webUrl} (pid ${String(webProc.child.pid)})`);
    console.log(`  Rust server : ${serverUrl} (pid ${String(serverProc.child.pid)})`);
    if (apiBaseUrl !== serverUrl) {
      console.log(`  API target  : ${apiBaseUrl}`);
    }
    console.log("  Stop both   : Press Ctrl-C (or send SIGTERM)");
    console.log(`  Server-only : kill ${String(serverProc.child.pid)}  (restart: ${restartCmd})`);
    console.log("");

    // After startup succeeds, keep Vite running if only the Rust server is stopped
    // so developers can verify server-only outage and recovery in the open browser.
    void serverProc.exitPromise.then(({ code, signal }) => {
      if (lifecycle.shuttingDown) {
        return;
      }
      const reason = signal ? `signal ${signal}` : `exit code ${String(code)}`;
      console.log("");
      console.log(
        `[dev] Rust server stopped (${reason}). Web client is still running at ${webUrl}.`,
      );
      console.log(`[dev] Click Retry in the browser to verify unavailable, then restart with:`);
      console.log(`[dev]   ${restartCmd}`);
      console.log("[dev] Press Ctrl-C (or send SIGTERM) here to stop the web client.");
      console.log("");
    });

    const webExit = await webProc.exitPromise;
    if (!lifecycle.shuttingDown) {
      const reason = webExit.signal
        ? `signal ${webExit.signal}`
        : `exit code ${String(webExit.code)}`;
      console.error(`[dev] Web dev server exited unexpectedly (${reason}). Stopping Rust server.`);
      await shutdown(webExit.code && webExit.code !== 0 ? webExit.code : 1);
    } else if (lifecycle.shutdownPromise) {
      await lifecycle.shutdownPromise;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[dev] ${message}`);
    await shutdown(1);
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
}

await main();
