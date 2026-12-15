import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveApiBaseUrl, resolveWebPort, type ApiTargetEnv } from "@snowblocks/api-client";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, "../..");

function readTargetEnv(mode: string): { resolvedApiUrl: string; webPort: number } {
  const fileEnv = loadEnv(mode, repoRoot, "");
  const get = (key: string): string | undefined => process.env[key] ?? fileEnv[key];

  const targetEnv: ApiTargetEnv = {
    apiUrl: get("SNOWBLOCKS_API_URL") ?? get("VITE_SNOWBLOCKS_API_URL"),
    host: get("SNOWBLOCKS_HOST") ?? get("VITE_SNOWBLOCKS_HOST"),
    port: get("SNOWBLOCKS_PORT") ?? get("VITE_SNOWBLOCKS_PORT"),
  };

  // Validate target and web port upfront so misconfiguration fails immediately,
  // and embed only the normalized target URL (never raw env vars or secrets).
  const resolvedApiUrl = resolveApiBaseUrl(targetEnv);
  const webPort = resolveWebPort(get("SNOWBLOCKS_WEB_PORT"));

  return { resolvedApiUrl, webPort };
}

export default defineConfig(({ mode }) => {
  const { resolvedApiUrl, webPort } = readTargetEnv(mode);

  return {
    plugins: [
      tanstackRouter({
        target: "react",
        autoCodeSplitting: false,
        routesDirectory: path.resolve(currentDir, "src/routes"),
        generatedRouteTree: path.resolve(currentDir, "src/routeTree.gen.ts"),
      }),
      react(),
      tailwindcss(),
    ],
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
