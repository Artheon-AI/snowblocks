import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { filesIn } from "./archive.ts";

// The download has PostgreSQL with every tool and language. This takes what a server of ours needs.
// What it leaves out needs Python, LLVM or Readline, which would be most of the package.

/** A copy, its restore and the move to another main version need more than the server itself. */
const programs = [
  "createdb",
  "initdb",
  "pg_controldata",
  "pg_ctl",
  "pg_dump",
  "pg_isready",
  "pg_restore",
  "pg_upgrade",
  "postgres",
];
/** Modules that need a library which nothing else here needs. */
const leftOut = /plpython3|llvmjit|uuid-ossp|pgxml|xml2/;
/** What PostgreSQL itself brings for programs that use it. Only the first is needed here. */
const own = /^lib(pq|ecpg|ecpg_compat|pgtypes)\./;
const isLibrary = /\.(so|dylib)(\.|$)/;

type Bundled = { file: string; package: string; package_version: string };

/**
 * Copy it from the unpacked download to its place, and the licenses of all of it to theirs. The
 * notices of Debian name some texts only by their place on a Debian system. Return those names.
 */
export function takePostgres(from: string, to: string, licenses: string) {
  const { bundled } = JSON.parse(
    readFileSync(path.join(from, "runtime-dependencies.json"), "utf8"),
  ) as {
    bundled: Bundled[];
  };
  const packages = new Map(bundled.map((library) => [path.basename(library.file), library]));
  const names = readdirSync(path.join(from, "lib")).filter((name) => isLibrary.test(name));
  const modules = names.filter(
    (name) => !packages.has(name) && !own.test(name) && !leftOut.test(name),
  );

  const kept = new Set([
    ...programs.map((name) => path.join("bin", name)),
    ...modules.map((name) => path.join("lib", name)),
  ]);
  // A program names its libraries. Whatever is named is needed, also by another library.
  for (const file of kept) {
    const content = readFileSync(path.join(from, file));
    for (const name of names)
      if ((packages.has(name) || own.test(name)) && content.includes(`${name}\0`))
        kept.add(path.join("lib", name));
  }
  mkdirSync(to, { recursive: true });
  // Some of them are links to a longer name.
  for (const file of kept) cpSync(realpathSync(path.join(from, file)), path.join(to, file));
  for (const file of filesIn(path.join(from, "share")))
    if (!leftOut.test(file) && !/^(doc|man|postgresql\/doc)\//.test(file))
      cpSync(path.join(from, "share", file), path.join(to, "share", file));

  mkdirSync(licenses, { recursive: true });
  cpSync(path.join(from, "COPYRIGHT"), path.join(licenses, "postgresql.txt"));
  cpSync(path.join(from, "LICENSE"), path.join(licenses, "postgresql-binaries.txt"));
  const named = new Set<string>();
  for (const file of kept) {
    const library = packages.get(path.basename(file));
    if (!library) continue;
    const { package: name, package_version: version } = library;
    const notices = path.join(from, "dependency-notices", name.replaceAll(":", "_"));
    if (!existsSync(notices)) throw new Error(`The library ${name} has no license text.`);
    const texts = readdirSync(notices)
      .toSorted()
      .map((notice) => readFileSync(path.join(notices, notice), "utf8").trim());
    const text = `${name.replace(/:.*/, "")} ${version}\n\n${texts.join(`\n\n${"-".repeat(80)}\n\n`)}\n`;
    writeFileSync(path.join(licenses, `${name.replace(/:.*/, "")}.txt`), text);
    for (const [, common = ""] of text.matchAll(/\/common-licenses\/([\w.-]*\w)/g))
      named.add(common);
  }
  return [...named].toSorted();
}
