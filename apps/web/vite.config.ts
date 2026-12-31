import { readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveApiBaseUrl, resolveWebPort, type ApiTargetEnv } from "@snowblocks/api-client";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouterGenerator } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

import { pdfTables } from "./pdf-tables.ts";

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

  // Proxy only to a validated loopback server.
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

  // An agent that gets the address of this client finds the server there as well.
  const proxy = Object.fromEntries(
    ["/api", "/mcp", "/oauth", "/.well-known"].map((at) => [
      at,
      { target: resolvedApiUrl, changeOrigin: false },
    ]),
  );

  return {
    plugins: [
      routes(command === "build"),
      react(),
      tailwindcss(),
      pdfTables(),
      {
        name: "uploads",
        // The API stops idle uploads. Node's total request deadline would cut off a slow line.
        configureServer({ httpServer }) {
          if (httpServer && "requestTimeout" in httpServer) httpServer.requestTimeout = 0;
        },
        configurePreviewServer({ httpServer }) {
          if ("requestTimeout" in httpServer) httpServer.requestTimeout = 0;
        },
      },
    ],
    resolve: {
      alias: {
        "@": path.resolve(currentDir, "src"),
        "@catalog": path.resolve(repoRoot, "catalog"),
      },
    },
    server: {
      proxy,
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
    },
    preview: {
      proxy,
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
    },
    // The desktop app shows only pictures that are files of their own.
    build: {
      assetsInlineLimit: 0,
      // Whoever gets the page gets the licenses of what is in it.
      license: { fileName: "licenses.md" },
    },
    clearScreen: false,
  };
});
