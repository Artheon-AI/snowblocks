import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { pack } from "./archive.ts";
import { sha256 } from "./download.ts";
import { type List, output } from "./finish.ts";
import { broken, newer } from "./next.ts";
import { signForTests } from "./sign.ts";

// Stands in for the place of our releases, with the same paths, and for that place after somebody
// changed something there.

const setup = `#!/bin/sh
case "$*" in
  --version) echo "snowblocks 0.0.0" ;;
  "setup --help") echo "Set up a server" ;;
  setup) printf 'Which address? '; read -r answer; echo "It will be at $answer" ;;
esac
`;

type Change = (name: string, content: Buffer) => Buffer | undefined;
const isPackage = (name: string) => name.endsWith(".tar.gz");

/** What each place does to the files of a release. The first word of the path chooses one. */
function places(folder: string, work: string): Record<string, Change> {
  const standIn = path.join(work, "stand-in");
  mkdirSync(standIn, { recursive: true });
  writeFileSync(path.join(standIn, "snowblocks"), setup, { mode: 0o755 });
  pack(standIn, path.join(work, "stand-in.tar.gz"), 0);
  const small = readFileSync(path.join(work, "stand-in.tar.gz"));
  const list = JSON.parse(readFileSync(path.join(folder, "versions.json"), "utf8")) as List;
  const sums = list.versions[0]!.files.map((file) => file.sha256);
  return {
    good: (_, content) => content,
    // One bit in the middle, which is what a bad disk does too.
    changed(name, content) {
      if (!isPackage(name)) return content;
      const copy = Buffer.from(content);
      copy[copy.length >> 1]! ^= 1;
      return copy;
    },
    // Somebody who changes a package can change the list as well, but not sign it.
    "changed-list": (name, content) =>
      name === "versions.json"
        ? Buffer.from(content.toString().replaceAll(sums[0]!, "0".repeat(64)))
        : content,
    unsigned: (name, content) => (name.endsWith(".minisig") ? undefined : content),
    "signed-by-another": (name, content) =>
      name.endsWith(".minisig")
        ? readFileSync("crates/release/tests/files/by-another-key.minisig")
        : content,
    // Signed for another list, as if it were an old one that was kept.
    "signed-for-another": (name, content) =>
      name.endsWith(".minisig") ? Buffer.from(signForTests(Buffer.from("{}"), "another")) : content,
    // Another version came out since.
    newer(name, content) {
      const [newest] = list.versions;
      const next = { ...list, versions: [...list.versions, { ...newest, version: "99.0.0" }] };
      const text = Buffer.from(JSON.stringify(next));
      if (name === "versions.json") return text;
      return name.endsWith(".minisig") ? Buffer.from(signForTests(text, "newer")) : content;
    },
    // The way back to an old version, with its real signature.
    older(name, content) {
      const [newest] = list.versions;
      const text = Buffer.from(
        JSON.stringify({ ...list, versions: [{ ...newest, version: "0.0.1" }] }),
      );
      if (name === "versions.json") return text;
      return name.endsWith(".minisig") ? Buffer.from(signForTests(text, "older")) : content;
    },
    // A command line that can set up a server.
    "with-setup"(name, content) {
      if (isPackage(name)) return small;
      if (name !== "install.sh") return content;
      return Buffer.from(
        sums.reduce((text, sum) => text.replace(sum, sha256(small)), content.toString()),
      );
    },
  };
}

/**
 * Serve them until it is closed. The port is a free one. `update` has the version after this one,
 * `update-changed` that one after somebody changed it, and so on. `own` has other files as this one.
 */
export async function serve(work: string, bind: string, own = output) {
  type Known = { folder: string; change: Change };
  const known: Record<string, Known> = {};
  const all = [
    ["", own],
    ["update", newer.output],
    ["update-broken", broken.output],
  ] as const;
  // The journey of the desktop app builds only this version, and has no other to update to.
  const built = all.filter(
    ([prefix, folder]) => !prefix || existsSync(path.join(folder, "versions.json")),
  );
  for (const [prefix, folder] of built)
    for (const [name, change] of Object.entries(places(folder, path.join(work, prefix || "own"))))
      known[prefix && name === "good" ? prefix : `${prefix && `${prefix}-`}${name}`] = {
        folder,
        change,
      };
  const server = createServer((request, response) => {
    const [, place = "", name = ""] =
      /^\/([\w-]+)\/(?:latest\/download|download\/v[\w.-]+)\/([\w.-]+)$/.exec(request.url ?? "") ??
      [];
    let content: Buffer | undefined;
    try {
      const { folder, change } = known[place]!;
      content = change(name, readFileSync(path.join(folder, name)));
    } catch {
      // There is no such place or file.
    }
    response.writeHead(content ? 200 : 404).end(content ?? "Not Found");
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, bind, resolve);
  });
  return {
    port: (server.address() as AddressInfo).port,
    close() {
      server.closeAllConnections();
      server.close();
    },
  };
}
