import { readFileSync } from "node:fs";
import path from "node:path";

// Which version a checkout is, and which one the suites update it to. Nothing else says either, so
// that a release never breaks a check that expected the number from before.

/** The version of the source in this folder, or in this checkout. */
export function versionIn(folder = path.resolve(import.meta.dirname, "../..")) {
  const manifest = readFileSync(path.join(folder, "Cargo.toml"), "utf8");
  const [, version] = /^\[workspace\.package\][^[]*?^version = "(.+?)"/ms.exec(manifest) ?? [];
  if (!version) throw new Error("Cargo.toml does not say the version.");
  return version;
}

/** The one that is made up to come after it. */
export function versionAfter(version: string) {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return `${String(major)}.${String(minor + 1)}.0`;
}
