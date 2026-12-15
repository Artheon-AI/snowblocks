import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

import { createSnowblocksClient, getHealth } from "../src/index";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, "../../..");

let serverBinaryPath = "";

type StartedServer = {
  baseUrl: string;
  stop: () => Promise<number | null>;
};

function resolveTargetDir(): string {
  const metadataRaw = execFileSync(
    "cargo",
    ["metadata", "--no-deps", "--format-version", "1"],
    {
      cwd: repoRoot,
      encoding: "utf8",
    },
  );
  const metadata = JSON.parse(metadataRaw) as { target_directory: string };
  return metadata.target_directory;
}

async function startServer(port: number): Promise<StartedServer> {
  const child: ChildProcess = spawn(serverBinaryPath, [], {
    cwd: repoRoot,
    env: {
      ...process.env,
      RUST_LOG: "info",
      SNOWBLOCKS_HOST: "127.0.0.1",
      SNOWBLOCKS_PORT: String(port),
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

describe("generated TypeScript client against standalone Rust server", () => {
  beforeAll(() => {
    execFileSync(
      "cargo",
      ["build", "--quiet", "--package", "snowblocks-server", "--bin", "snowblocks-server"],
      {
        cwd: repoRoot,
        stdio: "inherit",
      },
    );
    const binaryName =
      process.platform === "win32" ? "snowblocks-server.exe" : "snowblocks-server";
    serverBinaryPath = path.join(resolveTargetDir(), "debug", binaryName);
  }, 60_000);

  it("returns ok status while running on loopback and fails after stopping the server", async () => {
    const server = await startServer(0);

    try {
      const client = createSnowblocksClient(server.baseUrl);
      const runningResult = await getHealth({ client });

      expect(runningResult.response.status).toBe(200);
      expect(runningResult.data).toEqual({ status: "ok" });

      const exitCode = await server.stop();
      expect(exitCode).toBe(0);

      await expect(getHealth({ client })).rejects.toThrow();
    } finally {
      await server.stop().catch(() => undefined);
    }
  });
});
