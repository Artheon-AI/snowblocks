import { dlopen } from "bun:ffi";
import { execFileSync, spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  lstatSync,
  lutimesSync,
  openSync,
  readdirSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Makes a linked worktree that starts with what this checkout has built. Cargo tells by the times
// of files and folders what to compile again, so whatever is the same here keeps its time there.

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const gitSays = (...args: string[]) => spawnSync("git", args, { stdio: "ignore" }).status === 0;
const paths = (output: string) => output.split("\0").filter(Boolean);

/** What of the target folder is worth having. The rest is logs, releases and leftovers of tests. */
const built = ["debug", "queries", ".rustc_info.json", "CACHEDIR.TAG"];

/** Files that compile a path of their checkout into a test, which Cargo does not notice. */
const holdsPath = String.raw`env!\("(CARGO_(MANIFEST|TARGET|BIN|WORKSPACE)|OUT_DIR)`;

/** Copy the target folder without its data, which both share until one changes it. Says why not. */
async function copyBuilt(to: string) {
  if (!existsSync("target/debug")) return "nothing is built here";
  if (process.platform !== "darwin") return "this system has no copies that take no space";
  const system = dlopen("/usr/lib/libSystem.B.dylib", {
    clonefile: { args: ["buffer", "buffer", "u32"], returns: "i32" },
    flock: { args: ["i32", "i32"], returns: "i32" },
  });
  const text = (value: string) => Buffer.from(`${value}\0`);
  // Cargo holds these while it builds, and half a build would look like a finished one.
  const locks = ["target/debug/.cargo-lock", "target/queries/debug/.cargo-lock"]
    .filter((file) => existsSync(file))
    .map((file) => openSync(file, "r"));
  const [exclusive, atOnce] = [2, 4];
  let told = false;
  for (const lock of locks)
    while (system.symbols.flock(lock, exclusive | atOnce)) {
      if (!told) console.log("Waiting for the build that runs in this checkout.");
      told = true;
      await delay(200);
    }
  const failed = system.symbols.clonefile(text("target"), text(to), 0);
  for (const lock of locks) closeSync(lock);
  if (failed) {
    rmSync(to, { recursive: true, force: true });
    return "this disk has no copies that take no space";
  }
  for (const name of readdirSync(to))
    if (!built.includes(name)) rmSync(path.join(to, name), { recursive: true });
  return undefined;
}

/** After copyBuilt, so that a file somebody changes meanwhile counts as changed. */
function keepTimes(folder: string, commit: string) {
  const other = new Set<string>();
  for (const file of [
    ...paths(git("diff", "--name-only", "--no-renames", "-z", commit)),
    ...paths(git("ls-files", "--others", "--exclude-standard", "-z")),
  ])
    // Its folders too, because a build script may look for files that come and go.
    for (let place = file; place !== "."; place = path.dirname(place)) other.add(place);
  const found = spawnSync("git", ["-C", folder, "grep", "-lzE", holdsPath, "--", "*.rs"], {
    encoding: "utf8",
  });
  for (const file of paths(found.stdout)) other.add(file);

  const same = new Set<string>();
  for (const file of paths(git("-C", folder, "ls-files", "-z")))
    for (let place = file; place !== "."; place = path.dirname(place)) same.add(place);
  for (const place of same) {
    if (other.has(place)) continue;
    const { atimeMs, mtimeMs } = lstatSync(place);
    lutimesSync(path.join(folder, place), atimeMs / 1000, mtimeMs / 1000);
  }
}

async function make(name: string, from: string) {
  if (!gitSays("check-ref-format", "--branch", name))
    throw new Error(`${name} cannot be the name of a branch.`);
  if (gitSays("show-ref", "--verify", "--quiet", `refs/heads/${name}`))
    throw new Error(`There is a branch ${name} already. Nothing was changed.`);
  let commit;
  try {
    commit = git("rev-parse", "--verify", "--end-of-options", `${from}^{commit}`).trim();
  } catch {
    throw new Error(`There is no commit ${from}. Nothing was changed.`);
  }
  const main = path.dirname(git("rev-parse", "--path-format=absolute", "--git-common-dir").trim());
  const folder = `${main}-${name.replaceAll("/", "-")}`;
  if (lstatSync(folder, { throwIfNoEntry: false }))
    throw new Error(`There is a folder ${folder} already. Nothing was changed.`);

  git("worktree", "add", "--quiet", "-b", name, folder, commit);
  const problem = await copyBuilt(path.join(folder, "target"));
  if (!problem) keepTimes(folder, commit);
  const setup = spawnSync("just", ["setup"], { cwd: folder, encoding: "utf8" });
  if (setup.status !== 0)
    throw new Error(
      `${setup.stdout}${setup.stderr}\nThe worktree is in ${folder}, but just setup failed there.`,
    );

  console.log(
    `Made a worktree on the new branch ${name} at ${commit.slice(0, 8)}, ` +
      (problem
        ? `without anything built, because ${problem}. Its first build takes a minute or more.`
        : "with what this checkout has built."),
  );
  if (git("status", "--porcelain")) console.log("Uncommitted changes stayed in this checkout.");
  console.log(`It is set up, with ports of its own. Go on with:\n  cd ${folder} && just fresh`);
}

try {
  const [name = "", from = "HEAD"] = process.argv.slice(2);
  await make(name, from);
} catch (error) {
  // What Git says is enough, without the command that failed.
  const said = (error as { stderr?: string }).stderr?.trim();
  console.error(said || (error instanceof Error ? error.message : "It failed."));
  process.exitCode = 1;
}
