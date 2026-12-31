import path from "node:path";
import { fileURLToPath } from "node:url";

import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { playwright } from "@vitest/browser-playwright";
import { defineConfig } from "vitest/config";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@": path.resolve(currentDir, "src"),
      "@catalog": path.resolve(currentDir, "../../catalog"),
    },
  },
  // The app loads these only when somebody writes or opens a file. If Vite finds one of them while
  // the tests run, it reloads their pages, and what they load at that moment never arrives.
  optimizeDeps: {
    include: [
      "pdfjs-dist/legacy/build/pdf.mjs",
      ...["commands", "history", "inputrules", "keymap", "model", "state", "view"].map(
        (part) => `prosemirror-${part}`,
      ),
    ],
  },
  test: {
    include: ["test/**/*.browser.test.{ts,tsx}"],
    // A test that runs out of time goes on typing into the next one, which then fails as well.
    testTimeout: 60_000,
    // As in test/patience.ts.
    expect: { poll: { timeout: 10_000 } },
    browser: {
      enabled: true,
      headless: true,
      provider: playwright(),
      instances: [{ browser: "chromium" }],
    },
  },
});
