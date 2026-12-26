import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { contentOf } from "./archive.ts";
import { sha256 } from "./download.ts";
import { type List, output } from "./finish.ts";
import { imageFile, images } from "./image.ts";
import { hasNotes } from "./notes.ts";
import { systemNames, systems } from "./pins.ts";
import { isSignedBy, testKey } from "./sign.ts";

// Says whether the files that were built may be published. Everybody can sign with the key for
// tests, so a program that trusts it would take a changed server from anybody.
//
//   SNOWBLOCKS_RELEASE_KEY=… just check-publishable [--unsigned]
//
// With --unsigned it looks at them before they are signed.

/**
 * Why these files may not be published. Nothing, if they may. Before they are signed, `signed` is
 * false and the rest is looked at.
 */
export function problems(
  folder: string,
  key: string | undefined,
  { built = images, signed = true } = {},
) {
  const found: string[] = [];
  const text = (name: string) =>
    existsSync(path.join(folder, name)) ? readFileSync(path.join(folder, name), "utf8") : "";
  const list = JSON.parse(text("versions.json") || '{"versions":[]}') as List;
  const [release] = list.versions;
  if (!release) return ["Nothing was built. Run just release-files."];

  if (!key) found.push("SNOWBLOCKS_RELEASE_KEY does not name the public release key.");
  if (key === testKey) found.push("The release key is the key for tests.");
  const signature = text("versions.json.minisig");
  if (signed)
    if (!signature) found.push("versions.json is not signed.");
    else if (!key || !isSignedBy(key, Buffer.from(text("versions.json")), signature))
      found.push("versions.json is not signed with the release key.");
  if (!/^[0-9a-f]{40}$/.test(release.commit))
    found.push("The files were built with changes that are in no commit.");

  if (!hasNotes(release.version) || !release.notes.length)
    found.push(`Nobody wrote what is new in ${release.version}. Run just prepare-release.`);

  const script = text("install.sh");
  if (!script.includes(`version="${release.version}"`))
    found.push("install.sh is for another version.");
  if (!text("compose.yaml")) found.push("There is no compose.yaml.");
  for (const system of systemNames)
    if (
      "platform" in systems[system] &&
      !existsSync(path.join(built, imageFile(release.version, system)))
    )
      found.push(`There is no image for ${system}.`);
  for (const system of systemNames)
    for (const part of ["cli", "server", "app"] as const) {
      // The app is only for a Mac.
      if (part === "app" && "platform" in systems[system]) continue;
      const file = release.files.find((one) => one.system === system && one.part === part);
      if (!file || !existsSync(path.join(folder, file.name))) {
        found.push(`There is no ${part} for ${system}.`);
        continue;
      }
      const archive = readFileSync(path.join(folder, file.name));
      if (archive.length !== file.size || sha256(archive) !== file.sha256) {
        // It may be damaged, so what is in it cannot be read.
        found.push(`${file.name} is not the file in versions.json.`);
        continue;
      }
      if (part === "cli" && !script.includes(`${file.sha256} ${system} ${file.name}`))
        found.push(`install.sh has not the checksum of ${file.name}.`);
      const content = contentOf(archive);
      if (content.includes(testKey)) found.push(`${file.name} trusts the key for tests.`);
      if (part === "server" && !(key && content.includes(`"key": "${key}"`)))
        found.push(`${file.name} was not built for the release key.`);
    }
  return found;
}

if (import.meta.main) {
  const signed = !process.argv.includes("--unsigned");
  const found = problems(output, process.env["SNOWBLOCKS_RELEASE_KEY"], { signed });
  if (found.length) {
    console.error(
      `These files may not be published:\n${found.map((one) => `- ${one}`).join("\n")}`,
    );
    process.exit(1);
  }
  console.log(signed ? "These files may be published." : "These files may be signed.");
}
