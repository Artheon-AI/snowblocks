import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { sha256 } from "./download.ts";

// Stands in for `gh` and `docker` while publishing is tested, and answers like them. What was made
// public is only a line in a file. It refuses every command that it does not know.

export type World = {
  /** What was changed, in this order. */
  done: string[];
  release?: { tag: string; isDraft: boolean; assets: { name: string; digest: string }[] };
  /** The version that is out before. */
  latest?: string;
  images: Record<string, string>;
  /** The change at which the connection is lost, counted from here. */
  failAt?: number;
};

const file = process.env["STAND_IN"]!;
const world = JSON.parse(readFileSync(file, "utf8")) as World;
const stop = (message: string) => {
  console.error(message);
  process.exit(1);
};
function change(what: string, work: () => void) {
  if (world.failAt !== undefined && world.failAt-- === 0) {
    writeFileSync(file, JSON.stringify(world));
    stop("connection reset by peer");
  }
  work();
  world.done.push(what);
  writeFileSync(file, JSON.stringify(world));
}

const [program = "", ...words] = process.argv.slice(2);
const command = `${program} ${words.join(" ")}`;
const { release } = world;
if (/^gh release view /.test(command)) {
  if (release?.tag === words[2]) console.log(JSON.stringify(release));
  else stop("release not found");
} else if (/^gh release list /.test(command)) {
  const open = release && !release.isDraft ? release.tag : world.latest;
  console.log(JSON.stringify(open ? [{ tagName: open, isLatest: true }] : []));
} else if (/^gh release create /.test(command)) {
  if (!words.includes("--draft") || !words.includes("--verify-tag")) stop("not a draft of a tag");
  const at = words.indexOf("--notes-file");
  const assets = words
    .slice(at + 2, -2)
    .map((name) => ({ name: path.basename(name), digest: `sha256:${sha256(readFileSync(name))}` }));
  change(`draft ${words[2]!}: ${readFileSync(words[at + 1]!, "utf8").trim()}`, () => {
    world.release = { tag: words[2]!, isDraft: true, assets };
  });
} else if (/^gh release delete /.test(command)) {
  if (!release?.isDraft) stop("this one is public");
  change("remove the draft", () => delete world.release);
} else if (/^gh release edit \S+ --draft=false --latest /.test(command)) {
  change(`open ${words[2]!}`, () => (release!.isDraft = false));
} else if (/^docker load --input /.test(command)) {
  console.log(`Loaded image ID: sha256:${sha256(readFileSync(words[2]!))}`);
} else if (/^docker tag /.test(command)) {
  change(`name ${words[2]!}`, () => {});
} else if (/^docker push --quiet /.test(command)) {
  change(`push ${words[2]!}`, () => (world.images[words[2]!] = sha256(Buffer.from(words[2]!))));
} else if (/^docker buildx imagetools create --tag /.test(command)) {
  const [name = "", ...from] = words.slice(4);
  for (const one of from) if (!world.images[one]) stop(`${one}: not found`);
  change(`push ${name}`, () => (world.images[name] = sha256(Buffer.from(from.join()))));
} else if (/^docker buildx imagetools inspect /.test(command)) {
  if (!world.images[words[3]!]) stop(`${words[3]!}: not found`);
  console.log(`sha256:${world.images[words[3]!]!}`);
} else stop(`The stand-in does not know: ${command}`);
