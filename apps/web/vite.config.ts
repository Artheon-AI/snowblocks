import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveApiBaseUrl, resolveWebPort, type ApiTargetEnv } from "@snowblocks/api-client";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouterGenerator } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, "../..");

function readTargetEnv(mode: string): { resolvedApiUrl: string; webPort: number } {
  const fileEnv = loadEnv(mode, repoRoot, "");
  const get = (key: string): string | undefined => process.env[key] ?? fileEnv[key];

  const targetEnv: ApiTargetEnv = {
    apiUrl: get("SNOWBLOCKS_API_URL"),
    host: get("SNOWBLOCKS_HOST"),
    port: get("SNOWBLOCKS_PORT"),
  };

  // Validate target and web port upfront so misconfiguration fails immediately,
  // and embed only the normalized target URL (never raw env vars or secrets).
  const resolvedApiUrl = resolveApiBaseUrl(targetEnv);
  const webPort = resolveWebPort(get("SNOWBLOCKS_WEB_PORT"));

  return { resolvedApiUrl, webPort };
}

// Build against the checked-in tree. Generate alongside it so relative imports match.
function routes(build: boolean) {
  const tree = path.resolve(currentDir, "src/routeTree.gen.ts");
  const fresh = `${tree}.${String(process.pid)}.ts`;
  return [
    tanstackRouterGenerator({ generatedRouteTree: build ? fresh : tree }, undefined, () => ({
      writeRouteFiles: !build,
    })),
    build && {
      name: "check-route-tree",
      buildStart() {
        try {
          if (readFileSync(fresh, "utf8") !== readFileSync(tree, "utf8")) {
            throw new Error("Stale routeTree.gen.ts. Run just dev to regenerate it.");
          }
        } finally {
          rmSync(fresh, { force: true });
        }
      },
    },
  ];
}

export default defineConfig(({ mode, command }) => {
  const { resolvedApiUrl, webPort } = readTargetEnv(mode);

  return {
    plugins: [routes(command === "build"), react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(currentDir, "src"),
      },
    },
    define: {
      __SNOWBLOCKS_TARGET_ENV__: JSON.stringify({ apiUrl: resolvedApiUrl }),
    },
    server: {
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
    },
    preview: {
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
    },
    clearScreen: false,
  };
});
