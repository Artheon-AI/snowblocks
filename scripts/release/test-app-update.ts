import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import path from "node:path";

import { appName } from "./app.ts";
import { appTrial } from "./app-trial.ts";
import { type List, output } from "./finish.ts";
import { newer } from "./next.ts";
import { serve } from "./serve.ts";

// The desktop app as a release builds it gets the next version, which was built too, and uses it
// after the next start, still signed in. It refuses everything else. It needs a Mac and the files of
// `just release-files-newer`.

if (process.platform !== "darwin") throw new Error("This needs a Mac.");
const temp = realpathSync(mkdtempSync("/tmp/snowblocks-app-update-"));
const listed = (folder: string) => {
  const list = JSON.parse(readFileSync(path.join(folder, "versions.json"), "utf8")) as List;
  const [release] = list.versions;
  return { version: release!.version, file: release!.files.find(({ part }) => part === "app")! };
};
const [old, next] = [listed(output), listed(newer.output)];

const app = path.join(temp, "Applications", appName);
/** Put the old version there, as somebody does who downloads it. */
function install() {
  rmSync(app, { recursive: true, force: true });
  mkdirSync(path.dirname(app), { recursive: true });
  execFileSync("tar", ["-xzf", path.join(output, old.file.name), "-C", path.dirname(app)]);
}
/** The version there, whose files are all as they were signed. */
function installed() {
  execFileSync("codesign", ["--verify", "--strict", "--deep", app], { stdio: "pipe" });
  const plist = path.join(app, "Contents/Info.plist");
  const args = ["-extract", "CFBundleShortVersionString", "raw", plist];
  return execFileSync("plutil", args, { encoding: "utf8" }).trim();
}

const files = await serve(path.join(temp, "places"), "127.0.0.1");
const from = (place: string) => `http://127.0.0.1:${String(files.port)}/${place}`;
const trial = await appTrial(temp);
// The app has no window, so nobody would see that it still runs.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    trial.cleanUp();
    process.exit(1);
  });
const waiting = () => readdirSync(trial.updates).filter((name) => !name.startsWith("."));
const ready = new RegExp(`${next.version.replaceAll(".", String.raw`\.`)} is ready for the next`);
try {
  install();
  // It says its version and nothing else, which the version before it relies on.
  const said = execFileSync(path.join(app, "Contents/MacOS/snowblocks-desktop"), ["--version"]);
  assert.equal(said.toString(), `snowblocks ${old.version}\n`);

  // Whatever is wrong with a new version, none of it stays and the old one goes on.
  let run = await trial.start(app, from("update-changed"), true);
  assert.equal(await run.comes(), old.version);
  await run.says(/No update was taken\. .*not the file that was released/);
  await run.quit();
  // Whatever else lies there goes too.
  writeFileSync(path.join(trial.updates, "notes.txt"), "mine");
  for (const [place, why] of [
    ["update-unsigned", /No update was taken\. .*not signed/],
    ["update-signed-by-another", /No update was taken\. .*signature/],
    ["older", /No update was taken\. .*older than/],
    ["good", /There is no newer version/],
  ] as const) {
    run = await trial.start(app, from(place));
    await run.says(why);
    await run.quit();
    assert.deepEqual(waiting(), []);
  }
  assert.equal(installed(), old.version);

  // It gets the next one while somebody works, and changes nothing until they start it again.
  run = await trial.start(app, from("update"));
  await run.says(ready);
  assert.deepEqual(waiting(), [next.version]);
  assert.equal(installed(), old.version);
  // Another window of the app is no new start.
  const second = await trial.start(app, from("update"));
  assert.equal(await second.comes(), old.version);
  await second.quit();
  assert.equal(installed(), old.version);
  await run.quit();

  // One that was damaged since is not used.
  appendFileSync(path.join(trial.updates, next.version, appName, "Contents/Info.plist"), "x");
  run = await trial.start(app, from("update"));
  assert.equal(await run.comes(), old.version);
  await run.says(/was damaged/);
  await run.says(ready);
  await run.quit();
  assert.equal(installed(), old.version);

  // The next start is the new version, in the same place, and still signed in.
  run = await trial.start(app, from("update"));
  assert.equal(await run.comes(), next.version);
  assert.equal(installed(), next.version);
  await run.says(/There is no newer version/);
  assert.deepEqual(trial.known(), trial.connections);
  await run.quit();
  // So is the one after it, which takes nothing over.
  run = await trial.start(app, from("update"));
  assert.equal(await run.comes(), next.version);
  assert.deepEqual(waiting(), [], "The old version is still there");
  await run.quit();

  // Where the app may not replace itself, it stays as it is and works.
  install();
  execFileSync("chmod", ["a-w", path.dirname(app)]);
  // The sessions belong to the newer version by now, and macOS would ask before this one reads them.
  run = await trial.start(app, from("update"), true);
  assert.equal(await run.comes(), old.version);
  await run.says(/by hand/);
  await run.quit();
  assert.equal(installed(), old.version);
  assert(!existsSync(path.join(trial.updates, next.version)));
  console.log(
    `App update checks passed: ${old.version} refused every wrong version, became ${next.version} at the next start and kept its sessions.`,
  );
} finally {
  trial.cleanUp();
  files.close();
  // Or nobody can delete it.
  execFileSync("chmod", ["-R", "u+w", temp]);
  rmSync(temp, { recursive: true, force: true });
}
