import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { pack } from "./archive.ts";
import { sha256 } from "./download.ts";
import type { Entry, List, Made } from "./finish.ts";
import { whatIsNewer } from "./newer.ts";
import { open, wholeMac } from "./machine.ts";
import { renumber } from "./notes.ts";
import { wrongWith } from "./plan.ts";
import { type SystemName, systemNames, systems } from "./pins.ts";
import { keyFrom, signForTests, testKey } from "./sign.ts";
import { changed, sums } from "./sums.ts";
import type { World } from "./stand-in.ts";

// Publishes a small release to stand-ins: what may not go out, in which order the rest does, and
// what a second run does after the first one was interrupted. It also makes notes and the next
// version. Everything is in a folder of its own, where `gh` and `docker` are not the real ones.

const temp = realpathSync(mkdtempSync("/tmp/snowblocks-publish-"));
const out = path.join(temp, "target/release-files/out");
const images = path.join(temp, "target/release-files/images");
const bin = path.join(temp, "bin");
const tap = path.join(temp, "tap.git");
const world = path.join(temp, "world.json");
const version = "0.3.0";
/** Not the real one and gone after this. */
const own = keyFrom(randomBytes(32));

const at = (folder: string, command: string, args: string[], env: NodeJS.ProcessEnv = {}) => {
  const { status, stdout, stderr } = spawnSync(command, args, {
    cwd: folder,
    encoding: "utf8",
    env: { HOME: temp, PATH: `${bin}:${process.env["PATH"]!}`, STAND_IN: world, ...env },
  });
  return { status, said: stdout + stderr };
};
const git = (...args: string[]) =>
  execFileSync(
    "git",
    [
      ...["-c", "user.name=Test", "-c", "user.email=test@example.test"],
      ...["-c", "commit.gpgsign=false", ...args],
    ],
    { cwd: temp, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(temp, file)), { recursive: true });
  writeFileSync(path.join(temp, file), text);
};

/** Our scripts in a checkout of their own, with programs that publish nothing. */
function prepare() {
  cpSync(import.meta.dirname, path.join(temp, "scripts/release"), { recursive: true });
  for (const file of [
    ...["apps/desktop/tauri.conf.json", "Cargo.toml", "Cargo.lock", "apps/server/src/router.rs"],
    "packages/api-client/openapi.json",
  ])
    cpSync(file, path.join(temp, file));
  // Whatever ours is by now.
  renumber(temp, "0.1.0");
  const [bun, standIn] = [process.execPath, path.join(import.meta.dirname, "stand-in.ts")];
  mkdirSync(bin);
  for (const name of ["gh", "docker"])
    writeFileSync(path.join(bin, name), `#!/bin/sh\nexec "${bun}" "${standIn}" ${name} "$@"\n`, {
      mode: 0o755,
    });
  writeFileSync(path.join(temp, ".gitignore"), "target/\nbin/\ntap.git/\nworld.json\nsaid\n");
  git("init", "--quiet", "--initial-branch=main");
}

/** The files of a small release that trusts this key and is signed with it. */
function make({ key, sign }: ReturnType<typeof keyFrom>, commit = "a".repeat(40)) {
  for (const folder of [out, images]) {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
  }
  const work = path.join(temp, "target/work");
  const entry = (part: Entry["part"], system: SystemName): Entry => {
    rmSync(work, { recursive: true, force: true });
    mkdirSync(work);
    writeFileSync(path.join(work, "release.json"), `{ "key": "${key}" }`);
    const name = `snowblocks${part === "cli" ? "" : `-${part}`}-${version}-${system}.tar.gz`;
    const unpacked = pack(work, path.join(out, name), 0);
    const content = readFileSync(path.join(out, name));
    return {
      part,
      system,
      name,
      size: content.length,
      sha256: sha256(content),
      unpacked,
      needs: {},
    };
  };
  for (const system of systemNames) {
    const linux = "platform" in systems[system];
    const files = [entry("cli", system), entry("server", system)];
    if (!linux) files.push(entry("app", system));
    else writeFileSync(path.join(images, `snowblocks-image-${version}-${system}.tar`), system);
    const made: Made = { version, commit, date: "2026-01-01", key, files };
    writeFileSync(path.join(out, `${system}.json`), JSON.stringify(made));
  }
  const { status, said } = at(temp, "bun", ["scripts/release/finish.ts", out]);
  assert.equal(status, 0, said);
  for (const system of systemNames) rmSync(path.join(out, `${system}.json`));
  const list = path.join(out, "versions.json");
  writeFileSync(`${list}.minisig`, sign(readFileSync(list), "for this test"));
}

const start = (more: Partial<World> = {}) =>
  writeFileSync(world, JSON.stringify({ done: [], images: {}, ...more } satisfies World));
const now = () => JSON.parse(readFileSync(world, "utf8")) as World;
const publish = (step: string, env: NodeJS.ProcessEnv = {}) =>
  at(temp, "bun", ["scripts/release/publish.ts", step], {
    GITHUB_ACTIONS: "true",
    GITHUB_REF: `refs/tags/v${version}`,
    GITHUB_OUTPUT: path.join(temp, "said"),
    SNOWBLOCKS_RELEASE_KEY: own.key,
    SNOWBLOCKS_TAP: tap,
    ...env,
  });
/** It says no, says why, and nothing left this computer. */
function refuses(what: string, why: RegExp, env?: NodeJS.ProcessEnv) {
  for (const step of ["draft", "open"]) {
    const { status, said } = publish(step, env);
    assert.equal(status, 1, `${what} was published`);
    assert.match(said, why, what);
  }
  assert.deepEqual(now().done, [], what);
  assert.equal(inTap("rev-list", "--count", "--all"), "1", what);
}
const inTap = (...args: string[]) => git("--git-dir", tap, ...args).trim();
function emptyTap() {
  rmSync(tap, { recursive: true, force: true });
  git("init", "--quiet", "--bare", "--initial-branch=main", tap);
  const first = path.join(temp, "target/first");
  rmSync(first, { recursive: true, force: true });
  git("clone", "--quiet", tap, first);
  writeFileSync(path.join(first, "README.md"), "Our tap\n");
  git("-C", first, "add", ".");
  git("-C", first, "commit", "--quiet", "--message=Start");
  git("-C", first, "push", "--quiet", "origin", "HEAD:main");
}

function whatMayNotGoOut() {
  start();
  emptyTap();
  make(own);
  refuses("What nobody tagged", /Only the workflow for the tag v0\.3\.0/, {
    GITHUB_REF: "refs/heads/main",
  });
  refuses("Another tag", /Only the workflow/, { GITHUB_REF: "refs/tags/v0.4.0" });
  refuses("From a computer of ours", /Only the workflow/, { GITHUB_ACTIONS: "" });
  refuses("Without a key", /does not name the public release key/, { SNOWBLOCKS_RELEASE_KEY: "" });

  const file = path.join(out, `snowblocks-${version}-linux-x86_64.tar.gz`);
  const whole = readFileSync(file);
  appendFileSync(file, "more");
  refuses("A changed file", /linux-x86_64\.tar\.gz is not the file in versions\.json/);
  writeFileSync(file, whole);
  const image = path.join(images, `snowblocks-image-${version}-linux-arm64.tar`);
  rmSync(image);
  refuses("A missing image", /There is no image for linux-arm64/);
  writeFileSync(image, "linux-arm64");
  const signature = path.join(out, "versions.json.minisig");
  rmSync(signature);
  refuses("An unsigned list", /versions\.json is not signed/);
  writeFileSync(signature, signForTests(readFileSync(path.join(out, "versions.json")), "other"));
  refuses("Another signature", /not signed with the release key/);

  start({ latest: "v0.10.0" });
  make(own);
  refuses("A lower version", /0\.10\.0 is out, which is higher than 0\.3\.0/);

  // As a rehearsal builds them, also when somebody calls that key the release key.
  start();
  make({ key: testKey, sign: signForTests });
  for (const key of [own.key, testKey])
    refuses("The key for tests", /trusts the key for tests/, { SNOWBLOCKS_RELEASE_KEY: key });
}

const image = "ghcr.io/artheon-ai/snowblocks";
const inOrder = [
  ...["linux-x86_64", "linux-arm64"].flatMap((system) => [
    `name ${image}:${version}-${system}`,
    `push ${image}:${version}-${system}`,
  ]),
  `push ${image}:${version}`,
  `draft v${version}: - People have a name.\n- A workspace has a picture.`,
  `open v${version}`,
  `push ${image}:latest`,
];

function goesOut() {
  start({ latest: "v0.2.9" });
  emptyTap();
  make(own);
  const first = publish("draft");
  assert.equal(first.status, 0, first.said);
  assert.deepEqual(now().done, inOrder.slice(0, 6));
  assert.match(
    readFileSync(path.join(temp, "said"), "utf8"),
    /^image=ghcr\.io\/artheon-ai\/snowblocks\ndigest=sha256:[0-9a-f]{64}\n$/,
  );
  assert(!now().images[`${image}:latest`], "People already get the image");
  // Somebody changes a file of the draft before it opens.
  const draft = now();
  const [one, ...others] = draft.release!.assets;
  start({
    ...draft,
    release: {
      ...draft.release!,
      assets: [{ ...one!, digest: `sha256:${"0".repeat(64)}` }, ...others],
    },
  });
  const changed = publish("open");
  assert.equal(changed.status, 1, changed.said);
  assert.match(changed.said, /The draft has other files than those that were checked/);
  assert(now().release!.isDraft, "The changed draft was opened");
  writeFileSync(world, JSON.stringify(draft));
  const second = publish("open");
  assert.equal(second.status, 0, second.said);
  assert.deepEqual(now().done, inOrder);
  assert.deepEqual(
    now().release!.assets.map(({ name }) => name),
    readdirSync(out).toSorted(),
  );

  const formula = inTap("show", "main:Formula/snowblocks.rb");
  const cask = inTap("show", "main:Casks/snowblocks-app.rb");
  const list = JSON.parse(readFileSync(path.join(out, "versions.json"), "utf8")) as List;
  for (const { part, sha256: sum } of list.versions[0]!.files)
    if (part !== "server") assert((part === "app" ? cask : formula).includes(`sha256 "${sum}"`));
  assert.match(formula, /version "0\.3\.0"/);
  assert.match(
    cask,
    /\/releases\/download\/v#\{version\}\/snowblocks-app-#\{version\}-macos-arm64/,
  );
  assert.match(inTap("show", "main:README.md"), /Our tap/);

  // Doing all of it again changes nothing.
  for (const step of ["draft", "open"]) assert.equal(publish(step).status, 0);
  assert.deepEqual(now().done, [...inOrder, `push ${image}:latest`]);
  assert.equal(inTap("rev-list", "--count", "main"), "2");

  // What is public stays as it is, also when somebody moves the tag and builds again.
  make(own, "b".repeat(40));
  for (const step of ["draft", "open"]) {
    const { status, said } = publish(step);
    assert.equal(status, 1, said);
    assert.match(said, /is public with other files\. It stays as it is/);
  }
}

/** Wherever it was interrupted, the job runs again and ends with the same. */
function goesOnAfterAnInterruption() {
  make(own);
  for (let failAt = 0; failAt < inOrder.length; failAt++) {
    start({ failAt });
    emptyTap();
    const both = () => {
      const first = publish("draft");
      return first.status === 0 ? publish("open") : first;
    };
    const broken = both();
    assert.equal(broken.status, 1, `Change ${String(failAt)} did not fail`);
    assert.match(broken.said, /connection reset by peer/);
    const again = both();
    assert.equal(again.status, 0, again.said);
    const { release, images: pushed } = now();
    assert.equal(release!.isDraft, false);
    assert.deepEqual(
      release!.assets.map(({ name }) => name),
      readdirSync(out).toSorted(),
    );
    assert(pushed[`${image}:latest`] && pushed[`${image}:${version}`]);
    assert.match(inTap("show", "main:Formula/snowblocks.rb"), /version "0\.3\.0"/);
  }
  // Only the tap is behind.
  start();
  emptyTap();
  assert.equal(publish("draft").status, 0);
  const away = publish("open", { SNOWBLOCKS_TAP: path.join(temp, "nowhere.git") });
  assert.equal(away.status, 1, away.said);
  assert.equal(now().release!.isDraft, false);
  assert.equal(publish("draft").status, 0);
  assert.equal(publish("open").status, 0);
  assert.match(inTap("show", "main:Casks/snowblocks-app.rb"), /version "0\.3\.0"/);
}

/** One sentence for each change that people notice, joined into the notes of a version. */
function notes() {
  const run = (...args: string[]) => at(temp, "bun", ["scripts/release/notes.ts", ...args]);
  const check = () => {
    git("add", "--all");
    return run("check", "HEAD");
  };
  git("add", "--all");
  git("commit", "--quiet", "--message=Start");
  put("docs/server.md", "Only words\n");
  assert.equal(check().status, 0, "It asks for a note about a document");

  put("apps/web/src/features/team/people.tsx", "changed\n");
  const { status, said } = check();
  assert.equal(status, 1);
  assert.match(said, /team\/people\.tsx, and has no note\. Add releases\/next\/NAME\.md/);
  for (const [text, why] of [
    ["people have a name.", /capital letter/],
    ["People have a name", /full stop/],
    ["People have a name. They have a photo.", /more than one sentence/],
    ["People have a name.\nAnd more.", /more than one line/],
    [`People ${"really ".repeat(30)}have a name.`, /longer than 200/],
  ] as const) {
    put("releases/next/names.md", `${text}\n`);
    assert.match(check().said, why);
  }
  put("releases/next/names.md", "People have a name.\n");
  assert.equal(check().status, 0, check().said);
  git("commit", "--quiet", "--message=Names");

  // One from before does not count for the next change.
  put("crates/setup/src/lib.rs", "changed\n");
  assert.equal(check().status, 1);
  put("releases/next/tidy.md", "Nothing for users: only names inside the code changed.\n");
  assert.equal(check().status, 0);
  put("releases/next/picture.md", "A workspace has a picture.\n");
  git("add", "--all");
  git("commit", "--quiet", "--message=Pictures");

  for (const wrong of ["0.0.9", "0.1", "v0.3.0", "00.3.0"])
    assert.equal(run("prepare", wrong).status, 1, `It took ${wrong}`);
  const prepared = run("prepare", version);
  assert.equal(prepared.status, 0, prepared.said);
  assert.equal(
    readFileSync(path.join(temp, `releases/${version}.md`), "utf8"),
    "- People have a name.\n- A workspace has a picture.\n",
  );
  assert(!existsSync(path.join(temp, "releases/next/names.md")));
  const metadata = at(temp, "git", ["diff", "--unified=0"]).said;
  assert.match(metadata, /\+version = "0\.3\.0"/);
  assert.doesNotMatch(
    readFileSync(path.join(temp, "Cargo.toml"), "utf8"),
    /snowblocks-.*"0\.1\.0"/,
  );
  // The change that makes a release needs no note of its own.
  assert.equal(check().status, 0);
  assert.equal(run("prepare", version).status, 1, "It prepared a version twice");
}

function tags() {
  const good = { tag: "v0.3.0", version, key: own.key, onMain: true, notes: true };
  assert.deepEqual(wrongWith(good), []);
  for (const [change, why] of [
    [{ tag: "v0.4.0" }, /has to be v0\.3\.0/],
    [{ onMain: false }, /not on main/],
    [{ notes: false }, /prepare-release 0\.3\.0/],
    [{ key: "" }, /no release key/],
    [{ key: testKey }, /key for tests/],
    [{ key: "RWQ" }, /no public key/],
  ] as const) {
    const found = wrongWith({ ...good, ...change });
    assert.equal(found.length, 1, found.join());
    assert.match(found[0]!, why);
  }
}

/** What changes a whole Mac never starts on one that somebody keeps, also not if GitHub may use it. */
async function onlyOnAMacOfGitHub() {
  const before = process.env["RUNNER_ENVIRONMENT"];
  try {
    for (const runner of ["", "self-hosted"]) {
      process.env["RUNNER_ENVIRONMENT"] = runner;
      await assert.rejects(open(wholeMac), /runs only on a Mac of GitHub/);
    }
  } finally {
    if (before === undefined) delete process.env["RUNNER_ENVIRONMENT"];
    else process.env["RUNNER_ENVIRONMENT"] = before;
  }
}

function notices() {
  const known = { postgres: "17.12", caddy: "2.11.9" };
  assert.deepEqual(whatIsNewer(known, known), []);
  const [one, ...more] = whatIsNewer(known, { ...known, postgres: "17.13" });
  assert.match(one!, /PostgreSQL 17\.13 is out, and we have 17\.12/);
  assert.equal(more.length, 0);
  assert.equal(whatIsNewer(known, { postgres: "17.13", caddy: "2.12.0" }).length, 2);
  // A number, not a text.
  assert.equal(whatIsNewer({ ...known, caddy: "2.9.0" }, { ...known, caddy: "2.11.0" }).length, 1);
}

/** What a job gets is what the one before made, and nothing beside it. */
function replacedFiles() {
  make(own);
  const folder = path.dirname(out);
  const before = sums(folder).join("\n");
  // The signature comes later, and somebody checks it by itself.
  assert(!before.includes(".minisig"));
  assert.deepEqual(changed(folder, `\n${before}\n`), []);
  const file = `out/snowblocks-${version}-linux-x86_64.tar.gz`;
  put(`target/release-files/${file}`, "another program");
  put("target/release-files/made/more.json", "{}");
  put("target/release-files/out/more.minisig", "nobody checks this one");
  rmSync(path.join(out, "install.sh"));
  assert.deepEqual(changed(folder, before), [
    "made/more.json",
    "out/install.sh",
    "out/more.minisig",
    file,
  ]);
  rmSync(path.join(folder, "made"), { recursive: true });
}

try {
  prepare();
  tags();
  await onlyOnAMacOfGitHub();
  notices();
  notes();
  whatMayNotGoOut();
  replacedFiles();
  goesOut();
  goesOnAfterAnInterruption();
  console.log(
    "Publishing checks passed: what may not go out, the order of the rest, going on after an interruption, notes, tags and notices.",
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}
