import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(currentDir, "src"),
    },
  },
  define: {
    __SNOWBLOCKS_TARGET_ENV__: JSON.stringify({}),
  },
  test: {
    environment: "happy-dom",
  },
});
