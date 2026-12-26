import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { filesIn } from "./archive.ts";
import { versionAfter } from "./version.ts";

// The version that comes after this checkout, which the suite updates a server to. It is made from
// a copy of the source. Nobody ever gets it.

const place = path.resolve(import.meta.dirname, "../../target/release-files/newer");
export const newer = {
  source: path.join(place, "source"),
  output: path.join(place, "out"),
  notes: path.join(place, "made"),
};
/** The same version with a server that does not start. */
export const broken = {
  output: path.join(place, "broken/out"),
  notes: path.join(place, "broken/made"),
};

/** Whether it was built. A release is only tried by itself, because nobody signs this one with its key. */
export const hasNext = () => existsSync(path.join(newer.output, "versions.json"));

/** Every change of the database so far has a number far below this one. */
const migration = "apps/server/migrations/999_for_tests.sql";
/**
 * The version from before does not start with a database that has this change. The suite decides
 * whether it works and how long it takes, with settings of the database.
 */
const change = `CREATE TABLE only_for_tests (number integer);
INSERT INTO only_for_tests VALUES (4711);
SELECT pg_sleep(coalesce(nullif(current_setting('snowblocks.test_seconds', true), ''), '0')::float);
DO $$ BEGIN
  IF current_setting('snowblocks.test_fails', true) = 'yes' THEN
    RAISE EXCEPTION 'this change of the database does not work';
  END IF;
END $$;
`;

/** Copy the source, change it and return its version. What is the same as before keeps its time. */
export function makeNewer(version: string) {
  const next = versionAfter(version);
  const listed = execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { encoding: "utf8", maxBuffer: 1e8 },
  );
  const files = new Map<string, Buffer>();
  for (const name of listed.split("\0")) {
    // One that was deleted is still listed.
    const found = name && existsSync(name) && lstatSync(name).isFile();
    if (found && /^(apps|crates|catalog|packages|\.sqlx|\.cargo)\/|^[^/]+$/.test(name))
      files.set(name, readFileSync(name));
  }
  const changed = (name: string, ours: RegExp) => {
    const text = files.get(name)!.toString();
    const after = text.replaceAll(ours, `$1${next}"`);
    if (after === text) throw new Error(`${name} does not say the version.`);
    files.set(name, Buffer.from(after));
  };
  changed("Cargo.toml", /(\nversion = "|\nsnowblocks-[^\n]*version = ")[^"]+"/g);
  changed("Cargo.lock", /(name = "snowblocks[\w-]*"\nversion = ")[^"]+"/g);
  // Its server and its clients know something that those of this checkout do not.
  for (const name of ["crates/local/src/levels.rs", "packages/api-client/src/index.ts"]) {
    const before = files.get(name)!.toString();
    const after = before.replace(
      /(API_LEVEL(?:: u32)? = )(\d+);/,
      (_, start: string, level: string) => `${start}${String(Number(level) + 1)};`,
    );
    if (after === before) throw new Error(`${name} does not say the level.`);
    files.set(name, Buffer.from(after));
  }
  files.set(migration, Buffer.from(change));
  mkdirSync(newer.source, { recursive: true });
  for (const name of filesIn(newer.source))
    if (!files.has(name)) rmSync(path.join(newer.source, name));
  for (const [name, content] of files) {
    const file = path.join(newer.source, name);
    if (existsSync(file) && readFileSync(file).equals(content)) continue;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return next;
}
