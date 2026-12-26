import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";

import { hasNotes } from "./notes.ts";
import { testKey } from "./sign.ts";

// The first step of .github/workflows/release.yml. A tag makes a release, and everything else only
// rehearses one with the key for tests. It stops a tag that cannot become a release before anything
// is built, and gives the other jobs the public key.

/** The public half of the release key, as Minisign saves it. It is in Git, so that a change of it is reviewed. */
export const keyFile = "releases/minisign.pub";

export const versionOf = (manifest: string) =>
  /^\[workspace\.package\][^[]*?^version = "(.+?)"/ms.exec(manifest)?.[1] ?? "";

type Tag = { tag: string; version: string; key: string; onMain: boolean; notes: boolean };
/** Why this tag cannot become a release. */
export function wrongWith({ tag, version, key, onMain, notes }: Tag) {
  const found: string[] = [];
  if (tag !== `v${version}`)
    found.push(`The tag is ${tag}, and Cargo.toml says ${version}, so it has to be v${version}.`);
  if (!onMain) found.push("The tag is not on main, so nobody has reviewed what it names.");
  if (!notes)
    found.push(`There is no releases/${version}.md. Run just prepare-release ${version}.`);
  if (!key) found.push(`There is no release key in ${keyFile}. See docs/release.md.`);
  else if (key === testKey)
    found.push(`${keyFile} has the key for tests, which everybody can use.`);
  else if (!/^RW[\w+/]{54}$/.test(key)) found.push(`${keyFile} has no public key of Minisign.`);
  return found;
}

function isOnMain() {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", "HEAD", "origin/main"], {
      stdio: "ignore",
    });
    return true;
  } catch {
    return false;
  }
}

if (import.meta.main) {
  const version = versionOf(readFileSync("Cargo.toml", "utf8"));
  const [, tag] = /^refs\/tags\/(.+)$/.exec(process.env["GITHUB_REF"] ?? "") ?? [];
  if (!tag) {
    console.log(`A rehearsal of ${version} with the key for tests. It publishes nothing.`);
  } else {
    const [, key = ""] = existsSync(keyFile) ? readFileSync(keyFile, "utf8").split("\n") : [];
    const found = wrongWith({
      tag,
      version,
      key: key.trim(),
      onMain: isOnMain(),
      notes: hasNotes(version),
    });
    if (found.length) {
      console.error(
        `${tag} cannot become a release:\n${found.map((one) => `- ${one}`).join("\n")}`,
      );
      process.exit(1);
    }
    appendFileSync(process.env["GITHUB_OUTPUT"]!, `key=${key.trim()}\n`);
    console.log(`Release ${version}.`);
  }
}
