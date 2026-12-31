import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { build } from "vite";

const web = path.resolve("apps/web");

/**
 * The client as it is built for everybody, with a page of the test beside it, for what no screen
 * shows yet: `test/<name>/index.html`. Says where it is, and whoever asked removes it.
 */
export async function builtWith(name: string) {
  const outDir = mkdtempSync(path.join(tmpdir(), `snowblocks-${name}-`));
  await build({
    root: web,
    configFile: path.join(web, "vite.config.ts"),
    logLevel: "warn",
    build: {
      outDir,
      emptyOutDir: true,
      rolldownOptions: {
        input: ["index.html", `test/${name}/index.html`].map((at) => `${web}/${at}`),
      },
    },
  });
  return outDir;
}
