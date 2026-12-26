import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

// What is new in a release, in one sentence for each pull request. A pull request adds a file to
// releases/next, so that two of them never change the same one. Preparing a release joins them into
// releases/VERSION.md. The list of versions, the page of the release and the app show them.
//
//   bun scripts/release/notes.ts check [BASE]     read them, and with a base ask for that of the change
//   bun scripts/release/notes.ts prepare VERSION  the next version: its number and its notes

const next = "releases/next";
const ofVersion = (version: string) => `releases/${version}.md`;
/** The start of a note for a change that nobody notices who uses Snowblocks. It says why. */
const nothing = "Nothing for users: ";

const names = () =>
  existsSync(next)
    ? readdirSync(next)
        .filter((name) => name.endsWith(".md") && name !== "README.md")
        .toSorted()
    : [];
const waiting = () =>
  names()
    .map((name) => readFileSync(path.join(next, name), "utf8").trim())
    .filter((text) => !text.startsWith(nothing));

/** Whether a version has notes of its own, without which nobody may publish it. */
export const hasNotes = (version: string) => existsSync(ofVersion(version));
/** The sentences for a version, or those that wait if it is not prepared yet. */
export const notesFor = (version: string) =>
  hasNotes(version)
    ? readFileSync(ofVersion(version), "utf8")
        .split("\n")
        .flatMap((line) => (line.startsWith("- ") ? [line.slice(2)] : []))
    : waiting();

/** Why this is not one sentence for users. */
function wrong(text: string) {
  if (text.includes("\n")) return "has more than one line";
  if (text.length > 200) return "is longer than 200 letters";
  if (!/^\p{Lu}.*[.]$/u.test(text)) return "is not a sentence from a capital letter to a full stop";
  if (/[.!?] \p{Lu}/u.test(text)) return "has more than one sentence";
  return undefined;
}

/** What people get with a release. A change elsewhere needs no note. */
const released = [
  "apps/{cli,desktop,server}/**",
  "apps/web/{src,public}/**",
  "{blocks,catalog,crates,packages}/**",
  "{Cargo,bun}.lock",
  "scripts/release/{pins.ts,install.sh,compose.yaml,image.Dockerfile}",
].map((pattern) => new Bun.Glob(pattern));

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })
    .split("\0")
    .filter(Boolean);

function check(base?: string) {
  const problems = names().flatMap((name) => {
    const text = readFileSync(path.join(next, name), "utf8").trim();
    const why = wrong(text);
    return why ? [`${next}/${name} ${why}.`] : [];
  });
  if (base) {
    const changed = git("diff", "--name-only", "--no-renames", "-z", base);
    const written = git("diff", "--name-only", "--no-renames", "--diff-filter=AM", "-z", base);
    const about = changed.filter((file) => released.some((glob) => glob.match(file)));
    const said = written.some((file) => /^releases\/(next\/.+|\d+\.\d+\.\d+)\.md$/.test(file));
    if (about.length && !said)
      problems.push(
        `This changes what people get, such as ${about[0]!}, and has no note. Add ${next}/NAME.md with one sentence that says what is new for them. If they notice nothing, write "${nothing}" and why.`,
      );
  }
  return problems;
}

/** The numbers of a version, to compare. Undefined if it is none that we release. */
const numbers = (version: string) =>
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)
    ? version.split(".").map(Number)
    : undefined;
export function isNewer(version: string, than: string) {
  const [a, b] = [numbers(version)!, numbers(than)!];
  const at = a.findIndex((number, index) => number !== b[index]);
  return at >= 0 && a[at]! > b[at]!;
}

/** The version of the source in this folder. */
function currentIn(folder: string) {
  const manifest = readFileSync(path.join(folder, "Cargo.toml"), "utf8");
  return /^\[workspace\.package\][^[]*?^version = "(.+?)"/ms.exec(manifest)![1]!;
}

/** Give the source in this folder another number, wherever it says it. */
export function renumber(folder: string, version: string) {
  const current = currentIn(folder);
  const replace = (name: string, from: RegExp, to: string) => {
    const file = path.join(folder, name);
    const text = readFileSync(file, "utf8");
    if (!from.test(text)) throw new Error(`${name} does not say the version ${current}.`);
    writeFileSync(file, text.replace(from, to));
  };
  const old = current.replaceAll(".", "\\.");
  // Our own crates name each other with it.
  replace(
    "Cargo.toml",
    new RegExp(`^(version = |snowblocks-.*version = )"${old}"`, "gm"),
    `$1"${version}"`,
  );
  replace(
    "Cargo.lock",
    new RegExp(`^(name = "snowblocks-[\\w-]+"\\nversion = )"${old}"`, "gm"),
    `$1"${version}"`,
  );
  replace("apps/server/src/router.rs", new RegExp(`version = "${old}"`), `version = "${version}"`);
  replace(
    "packages/api-client/openapi.json",
    new RegExp(`"version": "${old}"`),
    `"version": "${version}"`,
  );
}

/** Give the source the number of the next version, and make its notes from those that wait. */
function prepare(version: string) {
  if (!numbers(version)) throw new Error(`${version} is no version like 0.2.0.`);
  const current = currentIn(".");
  if (hasNotes(version) || (version !== current && !isNewer(version, current)))
    throw new Error(`The next version has to be higher than ${current}.`);
  const problems = check();
  if (problems.length) throw new Error(problems.join("\n"));
  const sentences = waiting();
  if (!sentences.length) throw new Error(`There is no note in ${next}, so nothing is new.`);
  renumber(".", version);

  mkdirSync("releases", { recursive: true });
  writeFileSync(ofVersion(version), `${sentences.map((one) => `- ${one}`).join("\n")}\n`);
  for (const name of names()) rmSync(path.join(next, name));
  return sentences;
}

if (import.meta.main) {
  const [command, word] = process.argv.slice(2);
  try {
    if (command === "check") {
      const problems = check(word);
      if (problems.length) throw new Error(problems.join("\n"));
    } else if (command === "prepare" && word) {
      const sentences = prepare(word);
      console.log(
        `Version ${word} has ${String(sentences.length)} notes, in ${ofVersion(word)}. Read them, change what a reader would not understand, and commit all of it.`,
      );
    } else throw new Error("Use check [BASE] or prepare VERSION.");
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}
