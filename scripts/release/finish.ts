import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { filesIn } from "./archive.ts";
import { type SystemName, systemNames } from "./pins.ts";
import { signForTests, testKey } from "./sign.ts";

// The last step of a build: the list of versions, its signature, the script that installs and the
// file for Docker Compose. Each system leaves target/release-files/made/SYSTEM.json, so they may
// come from different computers. Put those files and the packages into one folder and run this there.
//
//   bun scripts/release/finish.ts FOLDER

export const output = path.resolve(import.meta.dirname, "../../target/release-files/out");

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
export type List = { format: 1; versions: Omit<Made, "key">[] };

/** Add what is missing beside the packages. What was made of them is in another folder, or here. */
export function finish(folder: string, notes = folder) {
  const parts = filesIn(notes).filter((name) =>
    systemNames.some((system) => name === `${system}.json`),
  );
  const made = parts.map(
    (name) => JSON.parse(readFileSync(path.join(notes, name), "utf8")) as Made,
  );
  const [first] = made;
  if (!first) throw new Error(`No system was built in ${folder}.`);
  const { version, commit, date, key } = first;
  for (const other of made)
    if (other.version !== version || other.commit !== commit || other.key !== key)
      throw new Error("The packages were not all built from the same commit and for the same key.");
  const files = made.flatMap((one) => one.files);

  const list: List = { format: 1, versions: [{ version, commit, date, files }] };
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
  if (!folder) throw new Error("Name the folder with the packages.");
  finish(path.resolve(folder));
}
