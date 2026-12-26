import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import {
  createSnowblocksClient,
  getHealth,
  HealthCheckError,
  resolveApiBaseUrl,
  resolveWebPort,
} from "../src/index";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, "../../..");
const checkHealthScriptPath = path.resolve(currentDir, "../src/check-health.ts");

let serverBinaryPath = "";

type StartedServer = {
  baseUrl: string;
  stop: () => Promise<number | null>;
};

function resolveTargetDir(): string {
  const metadataRaw = execFileSync("cargo", ["metadata", "--no-deps", "--format-version", "1"], {
    cwd: repoRoot,
    encoding: "utf8",
  });
  const metadata = JSON.parse(metadataRaw) as { target_directory: string };
  return metadata.target_directory;
}

async function startServer(): Promise<StartedServer> {
  const child: ChildProcess = spawn(serverBinaryPath, ["--ephemeral"], {
    cwd: repoRoot,
    env: {
      ...process.env,
      RUST_LOG: "info",
      SNOWBLOCKS_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const baseUrl = await new Promise<string>((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`Timed out waiting for server startup. Output:\n${output}`));
    }, 10_000);

    const onChunk = (chunk: Buffer) => {
      output += chunk.toString("utf8");
      const match = /base_url=(http:\/\/[^\s]+)/.exec(output);
      if (match?.[1]) {
        clearTimeout(timeout);
        resolve(match[1]);
      }
    };

    child.stdout?.on("data", onChunk);
    child.stderr?.on("data", onChunk);
    child.once("exit", (code, signal) => {
      clearTimeout(timeout);
      reject(
        new Error(
          `Server exited before listening (code=${String(code)}, signal=${String(signal)}). Output:\n${output}`,
        ),
      );
    });
  });

  const stop = (): Promise<number | null> =>
    new Promise((resolve, reject) => {
      if (child.exitCode !== null) {
        resolve(child.exitCode);
        return;
      }

      const timeout = setTimeout(() => {
        child.kill("SIGKILL");
        reject(new Error("Timed out waiting for server shutdown"));
      }, 5_000);

      child.once("exit", (code) => {
        clearTimeout(timeout);
        resolve(code);
      });

      child.kill("SIGTERM");
    });

  return { baseUrl, stop };
}

async function withStubHttpServer<T>(
  handler: http.RequestListener,
  run: (baseUrl: string) => Promise<T>,
): Promise<T> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });

  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${String(address.port)}`;

  try {
    return await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    });
  }
}

describe("generated TypeScript client against standalone Rust server", () => {
  beforeAll(() => {
    // just check gives a copy, because Cargo takes a program away for a moment when it builds.
    const programs = process.env.SNOWBLOCKS_PROGRAMS;
    if (programs) {
      serverBinaryPath = path.join(programs, "snowblocks-server");
      return;
    }
    // Without naming the package, which would compile the server again with other features.
    execFileSync("cargo", ["build", "--locked", "--quiet", "--bin", "snowblocks-server"], {
      cwd: repoRoot,
      stdio: "inherit",
    });
    const binaryName = process.platform === "win32" ? "snowblocks-server.exe" : "snowblocks-server";
    serverBinaryPath = path.join(resolveTargetDir(), "debug", binaryName);
  }, 60_000);

  it("returns ok status while running on loopback and fails after stopping the server", async () => {
    const server = await startServer();

    try {
      const client = createSnowblocksClient(server.baseUrl);
      const runningResult = await getHealth({ client });

      expect(runningResult).toEqual({ status: "ok" });

      const exitCode = await server.stop();
      expect(exitCode).toBe(0);

      await expect(getHealth({ client })).rejects.toMatchObject({
        name: "HealthCheckError",
        kind: "network_error",
      });
    } finally {
      await server.stop().catch(() => undefined);
    }
  });
});

describe("shared typed health call validation and resilience", () => {
  it("rejects HTTP 200 with wrong or missing status payload in both client and CLI", async () => {
    await withStubHttpServer(
      (_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ other: true }));
      },
      async (baseUrl) => {
        const client = createSnowblocksClient(baseUrl);
        await expect(getHealth({ client })).rejects.toSatisfy(
          (err: unknown) => err instanceof HealthCheckError && err.kind === "invalid_response",
        );

        const cli = await new Promise<{ status: number | null; stdout: string; stderr: string }>(
          (resolve, reject) => {
            const child = spawn("bun", ["run", checkHealthScriptPath], {
              cwd: repoRoot,
              env: {
                ...process.env,
                SNOWBLOCKS_API_URL: baseUrl,
              },
              stdio: ["ignore", "pipe", "pipe"],
            });
            let stdout = "";
            let stderr = "";
            child.stdout.on("data", (chunk: Buffer) => {
              stdout += chunk.toString("utf8");
            });
            child.stderr.on("data", (chunk: Buffer) => {
              stderr += chunk.toString("utf8");
            });
            child.once("error", reject);
            child.once("close", (status) => {
              resolve({ status, stdout, stderr });
            });
          },
        );

        expect(cli.status).not.toBe(0);
        expect(cli.stderr).toMatch(/invalid|unexpected/i);
      },
    );
  });

  it("rejects wrong status value and non-JSON 200 responses", async () => {
    await withStubHttpServer(
      (_req, res) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "degraded" }));
      },
      async (baseUrl) => {
        const client = createSnowblocksClient(baseUrl);
        await expect(getHealth({ client })).rejects.toMatchObject({
          name: "HealthCheckError",
          kind: "invalid_response",
        });
      },
    );

    await withStubHttpServer(
      (_req, res) => {
        res.writeHead(200, { "content-type": "text/html" });
        res.end("<html><body>other app</body></html>");
      },
      async (baseUrl) => {
        const client = createSnowblocksClient(baseUrl);
        await expect(getHealth({ client })).rejects.toMatchObject({
          name: "HealthCheckError",
          kind: "invalid_response",
        });
      },
    );
  });

  it("does not accept a healthy response via a redirect", async () => {
    await withStubHttpServer(
      (req, res) => {
        if (req.url === "/api/health") {
          res.writeHead(302, { location: "/other" }).end();
        } else {
          res.writeHead(200, { "content-type": "application/json" }).end('{"status":"ok"}');
        }
      },
      async (baseUrl) => {
        await expect(getHealth({ client: createSnowblocksClient(baseUrl) })).rejects.toBeInstanceOf(
          HealthCheckError,
        );
      },
    );
  });

  it("rejects HTTP error responses with status code", async () => {
    await withStubHttpServer(
      (_req, res) => {
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ status: "ok" }));
      },
      async (baseUrl) => {
        const client = createSnowblocksClient(baseUrl);
        await expect(getHealth({ client })).rejects.toMatchObject({
          name: "HealthCheckError",
          kind: "http_error",
          statusCode: 503,
        });
      },
    );
  });

  it("rejects hanging servers when timeout elapses", async () => {
    await withStubHttpServer(
      (_req, _res) => {
        // Deliberately keep the connection open without answering.
      },
      async (baseUrl) => {
        const client = createSnowblocksClient(baseUrl);
        await expect(getHealth({ client, timeoutMs: 120 })).rejects.toMatchObject({
          name: "HealthCheckError",
          kind: "timeout",
        });
      },
    );
  });

  it("requests fresh uncached responses and honors caller abort signals", async () => {
    const seenCaches: Array<RequestCache | undefined> = [];
    const customFetch: typeof fetch = async (input, init) => {
      const request = input instanceof Request ? input : new Request(input, init);
      seenCaches.push(init?.cache ?? request.cache);
      return new Response(JSON.stringify({ status: "ok" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };

    const client = createSnowblocksClient("http://127.0.0.1:3001", { fetch: customFetch });
    const result = await getHealth({ client });
    expect(result).toEqual({ status: "ok" });
    expect(seenCaches).toEqual(["no-store"]);

    const controller = new AbortController();
    controller.abort();
    await expect(getHealth({ client, signal: controller.signal })).rejects.toMatchObject({
      name: "HealthCheckError",
      kind: "aborted",
    });
  });
});

describe("shared API target and port config", () => {
  it("resolves default, IPv6, custom port, and explicit API URL consistently", () => {
    expect(resolveApiBaseUrl({})).toBe("http://127.0.0.1:3001");
    expect(resolveApiBaseUrl({ host: "::1", port: "3101" })).toBe("http://[::1]:3101");
    expect(resolveApiBaseUrl({ apiUrl: "http://127.0.0.1:4100/" })).toBe("http://127.0.0.1:4100");
    expect(resolveWebPort(undefined)).toBe(5173);
    expect(resolveWebPort("5183")).toBe(5183);
  });

  it("rejects invalid ports, hosts, and API URLs instead of falling back silently", () => {
    expect(() => resolveApiBaseUrl({ port: "not-a-port" })).toThrow(/SNOWBLOCKS_PORT/);
    expect(() => resolveApiBaseUrl({ port: "0" })).toThrow(/SNOWBLOCKS_PORT/);
    expect(() => resolveApiBaseUrl({ port: "70000" })).toThrow(/SNOWBLOCKS_PORT/);
    expect(() => resolveApiBaseUrl({ host: "http://127.0.0.1" })).toThrow(/SNOWBLOCKS_HOST/);
    expect(() => resolveApiBaseUrl({ apiUrl: "ftp://127.0.0.1:3001" })).toThrow(
      /SNOWBLOCKS_API_URL/,
    );
    for (const apiUrl of [
      "",
      "http://example.org",
      "http://localhost:0",
      "http://127.1",
      "http://localhost:",
      "http://user:private@localhost",
      "http://localhost?private",
      "http://localhost/#private",
    ]) {
      expect(() => resolveApiBaseUrl({ apiUrl })).toThrow(/SNOWBLOCKS_API_URL/);
    }
    expect(() => resolveApiBaseUrl({ host: "0.0.0.0" })).toThrow(/SNOWBLOCKS_HOST/);
    expect(() => resolveApiBaseUrl({ port: "" })).toThrow(/SNOWBLOCKS_PORT/);
    expect(() => resolveWebPort("0")).toThrow(/SNOWBLOCKS_WEB_PORT/);
    expect(() => resolveWebPort("abc")).toThrow(/SNOWBLOCKS_WEB_PORT/);
  });
});
