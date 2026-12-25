import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

import { appName, signApp } from "./app.ts";
import { pack } from "./archive.ts";
import { sha256 } from "./download.ts";
import { type List, output } from "./finish.ts";
import { systemNames } from "./pins.ts";
import { serve } from "./serve.ts";
import { say } from "./machine.ts";
import { writeTap } from "./tap.ts";

// Installs, updates and removes the command line and the desktop app with the real Homebrew of this
// Mac, from a tap that is only here and with the files that were built. It leaves the Homebrew as it
// was: it updates nothing else, and what it downloads and trusts is in a folder of its own.

const tap = "snowblocks-rehearsal/local";
const [formula, cask] = [`${tap}/snowblocks`, `${tap}/snowblocks-app`];
const old = "0.0.1";

const temp = realpathSync(mkdtempSync("/tmp/snowblocks-homebrew-"));
const apps = path.join(temp, "Applications");
const env: NodeJS.ProcessEnv = {
  ...process.env,
  HOMEBREW_NO_AUTO_UPDATE: "1",
  HOMEBREW_NO_INSTALL_CLEANUP: "1",
  HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK: "1",
  HOMEBREW_NO_AUTOREMOVE: "1",
  HOMEBREW_NO_ANALYTICS: "1",
  HOMEBREW_NO_ENV_HINTS: "1",
  HOMEBREW_CACHE: path.join(temp, "cache"),
  HOMEBREW_LOGS: path.join(temp, "logs"),
  // Which taps somebody trusts is in there. This adds ours to a copy of it.
  XDG_CONFIG_HOME: path.join(temp, "config"),
};
/** Not one that blocks, because this process serves the files. */
async function brew(...args: string[]) {
  const { status, output: said } = await say("brew", args, env, 5);
  // It answers 1 when it finds something outdated.
  assert.equal(status, args[0] === "outdated" ? 1 : 0, `brew ${args.join(" ")}\n${said}`);
  return said.trim();
}
const quiet = (command: string, ...args: string[]) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env,
  }).trim();
const git = (folder: string, ...args: string[]) =>
  quiet("git", "-C", folder, "-c", "user.name=Test", "-c", "user.email=test@example.test", ...args);

/** What somebody has from Homebrew. */
const everything = () =>
  [["list", "--formula", "--versions"], ["list", "--cask", "--versions"], ["tap"]]
    .map((args) => quiet("brew", ...args))
    .join("\n--\n");

const list = JSON.parse(readFileSync(path.join(output, "versions.json"), "utf8")) as List;
const { version, files } = list.versions[0]!;
// Only a release has all systems. A Mac never gets the files of the others.
for (const system of systemNames)
  if (!files.some((file) => file.part === "cli" && file.system === system))
    files.push({ ...files.find((file) => file.part === "cli")!, system });

/** An earlier release, so that there is something to update: a stand-in, and the app with its number. */
function older() {
  const folder = path.join(temp, "older");
  const work = path.join(temp, "work");
  mkdirSync(folder);
  const again = files.map((file) => {
    if (file.part === "server") return file;
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work);
    if (file.part === "cli") {
      writeFileSync(path.join(work, "snowblocks"), `#!/bin/sh\necho "snowblocks ${old}"\n`, {
        mode: 0o755,
      });
      mkdirSync(path.join(work, "licenses"));
      writeFileSync(path.join(work, "licenses/README.txt"), "None\n");
    } else {
      quiet("tar", "-xzf", path.join(output, file.name), "-C", work);
      const plist = path.join(work, appName, "Contents/Info.plist");
      for (const key of ["CFBundleShortVersionString", "CFBundleVersion"])
        quiet("plutil", "-replace", key, "-string", old, plist);
      signApp(work);
    }
    const name = file.name.replace(version, old);
    pack(work, path.join(folder, name), 0);
    return { ...file, name, sha256: sha256(readFileSync(path.join(folder, name))) };
  });
  const before = { ...list, versions: [{ ...list.versions[0]!, version: old, files: again }] };
  writeFileSync(path.join(folder, "versions.json"), JSON.stringify(before));
  return { folder, list: before };
}

const program = () => path.join(quiet("brew", "--prefix"), "bin/snowblocks");
/** Both are there in this version, and whole. */
function has(expected: string) {
  assert.equal(quiet(program(), "--version"), `snowblocks ${expected}`);
  const app = path.join(apps, appName);
  const plist = path.join(app, "Contents/Info.plist");
  assert.equal(quiet("plutil", "-extract", "CFBundleShortVersionString", "raw", plist), expected);
  quiet("codesign", "--verify", "--strict", "--deep", app);
  // This is why macOS asks once. Without it, what the caveats say would be wrong.
  assert.match(quiet("xattr", "-p", "com.apple.quarantine", app), /;/);
}

async function check(before: string) {
  const [first, now] = [older(), await serve(path.join(temp, "now"), "127.0.0.1")];
  const past = await serve(path.join(temp, "past"), "127.0.0.1", first.folder);
  try {
    const at = (port: number) => `http://127.0.0.1:${String(port)}/good`;
    const source = path.join(temp, "tap");
    mkdirSync(source);
    git(source, "init", "--quiet", "--initial-branch=main");
    const release = (from: List, port: number) => {
      writeTap(source, from, at(port));
      git(source, "add", "--all");
      git(source, "commit", "--quiet", "--message", from.versions[0]!.version);
    };
    release(first.list, past.port);
    await brew("tap", tap, source);
    // Naming the tap in the command is what makes Homebrew trust it.
    await brew("install", "--formula", formula);
    const said = await brew("install", "--cask", `--appdir=${apps}`, cask);
    assert.match(said, /Privacy & Security, and choose Open Anyway/);
    has(old);
    await brew("test", formula);

    release(list, now.port);
    // What `brew update` does for every tap.
    git(quiet("brew", "--repository", tap), "pull", "--quiet", "--ff-only");
    assert.match(await brew("outdated", "--formula", formula), /snowblocks/);
    await brew("upgrade", "--formula", formula);
    await brew("upgrade", "--cask", cask);
    has(version);
    await brew("test", formula);
    if (process.env["CI"]) {
      // These bring tools of their own into Homebrew, so only on a Mac that is thrown away.
      await brew("style", tap);
      await brew("audit", "--strict", "--formula", formula);
    }

    // An update usually removes the version before. That is off here, because now and then it also
    // tidies up what others installed. So this has to name every version.
    await brew("uninstall", "--formula", "--force", formula);
    await brew("uninstall", "--cask", cask);
    assert(!existsSync(program()) && !existsSync(path.join(apps, appName)), "Something stayed");
    await brew("untap", tap);
    assert.equal(everything(), before, "It changed something else");
  } finally {
    now.close();
    past.close();
  }
}

const lockFolder = path.join(quiet("brew", "--prefix"), "var/homebrew/locks");
const locksOfOurs = () =>
  existsSync(lockFolder)
    ? readdirSync(lockFolder).filter((name) => /^snowblocks(-app)?\./.test(name))
    : [];

/** Whatever is left after a failure, and nothing that was there before. */
function cleanUp() {
  const quietly = (...args: string[]) => spawnSync("brew", args, { env, stdio: "ignore" });
  quietly("uninstall", "--formula", "--force", formula);
  quietly("uninstall", "--cask", "--force", cask);
  quietly("untap", "--force", tap);
  // Homebrew keeps an empty file for each name that it ever locked.
  for (const name of locksOfOurs()) if (!locks.includes(name)) rmSync(path.join(lockFolder, name));
  rmSync(temp, { recursive: true, force: true });
}

if (process.platform !== "darwin") throw new Error("This needs a Mac with Homebrew.");
// The other taps of this Mac stay trusted here, or Homebrew would not even list what is from them.
const settings = process.env["XDG_CONFIG_HOME"]
  ? path.join(process.env["XDG_CONFIG_HOME"], "homebrew")
  : path.join(homedir(), ".homebrew");
mkdirSync(path.join(temp, "config/homebrew"), { recursive: true });
if (existsSync(path.join(settings, "trust.json")))
  copyFileSync(path.join(settings, "trust.json"), path.join(temp, "config/homebrew/trust.json"));
const locks = locksOfOurs();
/** What somebody has already. It stops if this could touch it. */
function look() {
  const there = everything();
  const mine = /^(snowblocks|snowblocks-app) |^snowblocks-rehearsal\//m.exec(there)?.[0];
  if (mine) throw new Error(`Homebrew has ${mine.trim()} already. This would remove it.`);
  // Removing the app would quit it.
  if (quiet("lsappinfo", "find", "bundleid=ai.artheon.snowblocks"))
    throw new Error("Snowblocks is open. Quit it first.");
  return there;
}
let before: string;
try {
  before = look();
} catch (error) {
  rmSync(temp, { recursive: true, force: true });
  console.error((error as Error).message);
  process.exit(1);
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    cleanUp();
    process.exit(1);
  });
try {
  mkdirSync(path.join(temp, "now"));
  mkdirSync(path.join(temp, "past"));
  await check(before);
  console.log(
    `Homebrew checks passed: installed ${old}, updated to ${version} and removed the command line and the desktop app.`,
  );
} finally {
  cleanUp();
}
