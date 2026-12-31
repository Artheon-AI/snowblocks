import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import type { Plugin } from "vite";

const from = path.dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
const { version } = JSON.parse(readFileSync(path.join(from, "package.json"), "utf8")) as {
  version: string;
};
/** The library asks for these by their own names, so the version is in the folder. */
const folder = `assets/pdf-${version}`;

/** Character tables, the fonts that every PDF may count on, and what reads scanned pictures. */
const names = ["cmaps", "standard_fonts", "wasm"].flatMap((part) =>
  readdirSync(path.join(from, part))
    .filter((name) => part !== "wasm" || /_nowasm_fallback\.js$|^LICENSE_(PDFJS_)?[JO]/.test(name))
    .map((name) => `${part}/${name}`),
);

/** Puts what a PDF can need beside the client, so that none of it comes from another address. */
export function pdfTables(): Plugin {
  return {
    name: "pdf-tables",
    generateBundle() {
      for (const name of names)
        this.emitFile({
          type: "asset",
          fileName: `${folder}/${name}`,
          source: readFileSync(path.join(from, name)),
        });
    },
    configureServer({ middlewares }) {
      middlewares.use(`/${folder}`, (request, response, next) => {
        const name = names.find((known) => request.url?.split("?")[0] === `/${known}`);
        if (!name) return next();
        if (name.endsWith(".js")) response.setHeader("content-type", "text/javascript");
        response.end(readFileSync(path.join(from, name)));
      });
    },
  };
}
