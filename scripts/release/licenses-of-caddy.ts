import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { download } from "./download.ts";
import { CADDY, systemNames, systems } from "./pins.ts";

// Caddy is one file with some 140 Go modules inside, and its download has only its own license.
// Run this after a change of its version. It gets the license of each module from Go's own mirror
// and writes them to a file that goes into our package.

const file = path.join(import.meta.dirname, "licenses/caddy.txt");

/** Every Go program names what it was built from: the modules, and the version of Go. */
export function modulesIn(program: Buffer) {
  const start = program.indexOf("path\tcaddy\n");
  const end = program.indexOf("\nbuild\t", start);
  if (start < 0 || end < 0) throw new Error("This Caddy does not say what it was built from.");
  const lines = program.toString("utf8", start, end).split("\n");
  const go = /go1\.\d+(\.\d+)?/.exec(program.toString("latin1"))?.[0];
  if (!go) throw new Error("This Caddy does not say its version of Go.");
  // A line that starts with => replaces the module before it.
  const modules = lines.flatMap((line, index) => {
    const [kind, name, version] = line.split("\t");
    const used = kind === "dep" && !lines[index + 1]?.startsWith("=>\t");
    return used || kind === "=>" ? [`${name!} ${version!}`] : [];
  });
  return [`Go ${go.slice(2)}`, ...modules].toSorted((a, b) => (a < b ? -1 : 1));
}

/** The licenses, if they are those of this very program. */
export function caddyLicenses(program: Buffer) {
  const text = readFileSync(file, "utf8");
  const missing = modulesIn(program).filter((module) => !text.includes(`\n- ${module}\n`));
  if (missing.length)
    throw new Error(
      `The licenses of Caddy are of another version. Run bun scripts/release/licenses-of-caddy.ts. Missing: ${missing.join(", ")}`,
    );
  return text;
}

const isLicense = /^(licen[sc]e|copying|copyright|notice|patents)([.-].*)?$/i;

async function licensesOf(module: string, work: string) {
  const [name = "", version = ""] = module.split(" ");
  if (name === "Go") {
    const answer = await fetch(`https://raw.githubusercontent.com/golang/go/go${version}/LICENSE`);
    if (!answer.ok) throw new Error(`No license for Go ${version}`);
    return [await answer.text()];
  }
  // The mirror writes capitals as ! and the small letter.
  const escaped = (text: string) => text.replace(/[A-Z]/g, (letter) => `!${letter.toLowerCase()}`);
  const answer = await fetch(
    `https://proxy.golang.org/${escaped(name)}/@v/${escaped(version)}.zip`,
  );
  if (!answer.ok) throw new Error(`${module} answered ${String(answer.status)}`);
  const zip = path.join(work, `${module.replaceAll(/\W/g, "-")}.zip`);
  writeFileSync(zip, new Uint8Array(await answer.arrayBuffer()));
  const root = `${name}@${version}/`;
  const names = execFileSync("unzip", ["-Z1", zip], { encoding: "utf8", maxBuffer: 1e8 })
    .split("\n")
    .filter((entry) => entry.startsWith(root) && isLicense.test(entry.slice(root.length)));
  if (!names.length) throw new Error(`${module} has no license in its main folder`);
  const texts = names.map((entry) =>
    execFileSync("unzip", ["-p", zip, entry.replaceAll(/[[\]*?\\]/g, String.raw`\$&`)], {
      encoding: "utf8",
    }),
  );
  rmSync(zip);
  return texts;
}

if (import.meta.main) {
  const work = mkdtempSync(path.join(tmpdir(), "snowblocks-caddy-"));
  try {
    const modules = new Set<string>();
    for (const system of systemNames) {
      const archive = await download(
        path.resolve("target/release-files/downloads"),
        systems[system].caddy,
      );
      const program = execFileSync("tar", ["-xzOf", archive, "caddy"], { maxBuffer: 1e9 });
      for (const module of modulesIn(program)) modules.add(module);
    }
    const waiting = [...modules].toSorted();
    const texts = new Map<string, string[]>();
    const worker = async () => {
      for (let module = waiting.shift(); module; module = waiting.shift())
        for (const text of await licensesOf(module, work)) {
          const clean = text.replaceAll("\r\n", "\n").trim();
          texts.set(clean, [...(texts.get(clean) ?? []), module]);
        }
    };
    await Promise.all(Array.from({ length: 8 }, worker));
    const parts = [...texts]
      .map(([text, users]) => ({ text, users: users.toSorted() }))
      .toSorted((a, b) => (a.users[0]! < b.users[0]! ? -1 : 1))
      .map(
        ({ text, users }) =>
          `${"=".repeat(80)}\n\n${users.map((user) => `- ${user}\n`).join("")}\n${text}\n`,
      );
    writeFileSync(
      file,
      `What is inside Caddy ${CADDY}, with the license of each part. Made by scripts/release/licenses-of-caddy.ts.\n\n${parts.join("\n")}`,
    );
    console.log(`Wrote the licenses of ${String(modules.size)} modules.`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
