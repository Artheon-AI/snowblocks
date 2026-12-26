import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { filesIn } from "./archive.ts";
import { notesFor } from "./notes.ts";
import { type SystemName, systemNames } from "./pins.ts";
import { signForTests, testKey } from "./sign.ts";

// The last step of a build: the list of versions, its signature, the script that installs and the
// file for Docker Compose. Each system leaves target/release-files/made/SYSTEM.json, so they may
// come from different computers. Put those files and the packages into one folder and run this there.
//
//   bun scripts/release/finish.ts FOLDER
//
// Without a folder it takes out/ and made/ in target/release-files, as they come from several builds.

export const output = path.resolve(import.meta.dirname, "../../target/release-files/out");

/** Where each system says what was built for it. */
export const made = path.join(path.dirname(output), "made");

/** A file as crates/release/src/list.rs reads it. */
export type Entry = {
  part: "cli" | "server" | "app";
  system: SystemName;
  name: string;
  size: number;
  sha256: string;
  unpacked: number;
  needs: { glibc?: string; macos?: string };
};
export type Made = {
  version: string;
  commit: string;
  date: string;
  /** The public key that its programs trust. */
  key: string;
  files: Entry[];
};
/** What is new comes with the list, so that a program can show it before it gets the version. */
export type List = { format: 1; versions: (Omit<Made, "key"> & { notes: string[] })[] };

/** Add what is missing beside the packages. What was made of them is in another folder, or here. */
export function finish(folder: string, notes = folder) {
  const parts = filesIn(notes).filter((name) =>
    systemNames.some((system) => name === `${system}.json`),
  );
  const built = parts.map(
    (name) => JSON.parse(readFileSync(path.join(notes, name), "utf8")) as Made,
  );
  const [first] = built;
  if (!first) throw new Error(`No system was built in ${folder}.`);
  const { version, commit, date, key } = first;
  for (const other of built)
    if (other.version !== version || other.commit !== commit || other.key !== key)
      throw new Error("The packages were not all built from the same commit and for the same key.");
  const files = built.flatMap((one) => one.files);

  const list: List = {
    format: 1,
    versions: [{ version, commit, date, notes: notesFor(version), files }],
  };
  const text = `${JSON.stringify(list, null, 2)}\n`;
  writeFileSync(path.join(folder, "versions.json"), text);
  if (key === testKey)
    writeFileSync(
      path.join(folder, "versions.json.minisig"),
      signForTests(Buffer.from(text), `Snowblocks ${version}, for tests`),
    );

  const packages = files
    .filter(({ part }) => part === "cli")
    .map(({ sha256, system, name }) => `${sha256} ${system} ${name}`);
  const script = readFileSync(path.join(import.meta.dirname, "install.sh"), "utf8")
    .replace("@VERSION@", version)
    .replace("@PACKAGES@", packages.join("\n"));
  writeFileSync(path.join(folder, "install.sh"), script, { mode: 0o755 });
  copyFileSync(path.join(import.meta.dirname, "compose.yaml"), path.join(folder, "compose.yaml"));
}

if (import.meta.main) {
  const [folder] = process.argv.slice(2);
  if (folder) finish(path.resolve(folder));
  else finish(output, made);
}
