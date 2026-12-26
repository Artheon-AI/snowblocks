import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";

import { pack } from "./archive.ts";
import { sha256 } from "./download.ts";
import type { Entry, List } from "./finish.ts";
import { systemNames } from "./pins.ts";
import { serve } from "./serve.ts";
import { signForTests } from "./sign.ts";
import { versionIn } from "./version.ts";

// Updates the command line that was built here, from small releases that are only here, as
// somebody has it from the script or from Homebrew. It also finds out who hears of a new version.
// Everything is in a folder of its own. `just test-release` does the same with real packages.

const built = path.resolve(process.env.SNOWBLOCKS_PROGRAMS ?? "target/debug", "snowblocks");
const temp = realpathSync(mkdtempSync("/tmp/snowblocks-updates-"));
const old = versionIn();
const next = "98.0.0";

/** A release of this version with a stand-in for the command line, which says what `says` does. */
function release(name: string, version: string, says = `echo "snowblocks ${version}"`) {
  const folder = path.join(temp, "releases", name);
  const files = path.join(temp, "files", name);
  mkdirSync(folder, { recursive: true });
  mkdirSync(path.join(files, "licenses"), { recursive: true });
  writeFileSync(path.join(files, "snowblocks"), `#!/bin/sh\n${says}\n`, { mode: 0o755 });
  writeFileSync(path.join(files, "licenses/README.txt"), "None\n");
  const entries = systemNames.map((system): Entry => {
    const file = `snowblocks-${version}-${system}.tar.gz`;
    const unpacked = pack(files, path.join(folder, file), 0);
    const content = readFileSync(path.join(folder, file));
    const about = { name: file, size: content.length, sha256: sha256(content), unpacked };
    return { part: "cli", system, ...about, needs: {} };
  });
  const commit = "0".repeat(40);
  const one = { version, commit, date: "2030-01-31", notes: [], files: entries };
  const list = JSON.stringify({ format: 1, versions: [one] } satisfies List);
  writeFileSync(path.join(folder, "versions.json"), list);
  writeFileSync(
    path.join(folder, "versions.json.minisig"),
    signForTests(Buffer.from(list), version),
  );
  return serve(path.join(temp, "places", name), "127.0.0.1", folder);
}

/** Counts who asks for the list, and stops in the middle of each package. */
async function cutOff(port: number) {
  let asked = 0;
  const pass = async (request: IncomingMessage, response: ServerResponse) => {
    if (request.url!.endsWith("versions.json")) asked += 1;
    const answer = await fetch(`http://127.0.0.1:${String(port)}/good${request.url!}`);
    const content = Buffer.from(await answer.arrayBuffer());
    if (!request.url!.endsWith(".tar.gz")) return void response.end(content);
    response.writeHead(200, { "content-length": content.length });
    response.write(content.subarray(0, content.length >> 1), () => response.destroy());
  };
  const server = createServer((request, response) => void pass(request, response));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    address: `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`,
    asked: () => asked,
    close: () => server.close(),
  };
}

let homes = 0;
/** A home folder with the program where the script or Homebrew puts it. */
function home(from: "script" | "homebrew" | "nobody" = "script") {
  homes += 1;
  const folder = path.join(temp, `home-${String(homes)}`);
  const link = path.join(folder, ".local/bin/snowblocks");
  const versions = path.join(folder, ".local/share/snowblocks/versions");
  const program = {
    script: path.join(versions, old, "snowblocks"),
    homebrew: path.join(folder, `homebrew/Cellar/snowblocks/${old}/bin/snowblocks`),
    nobody: path.join(folder, "Downloads/snowblocks"),
  }[from];
  mkdirSync(path.dirname(program), { recursive: true });
  mkdirSync(path.dirname(link), { recursive: true });
  copyFileSync(built, program);
  symlinkSync(program, link);
  return { folder, link, versions, program };
}
type Home = ReturnType<typeof home>;

type How = { at: string; env?: Record<string, string>; terminal?: boolean; program?: string };
/** Run it in this home, with nothing else of whoever runs this. */
async function run(place: Home, args: string[], { at, env, terminal, program }: How) {
  const command = [program ?? place.link, ...args];
  const inside = ["sh", "-c", `stty cols 80; "$@"; printf '\\036%s' "$?"`, "sh", ...command];
  const quoted = inside.map((word) => `'${word.replaceAll("'", String.raw`'\''`)}'`).join(" ");
  const script =
    process.platform === "darwin" ? ["-q", "/dev/null", ...inside] : ["-qec", quoted, "/dev/null"];
  const [first, ...rest] = terminal ? ["script", ...script] : command;
  const child = spawn(first!, rest, {
    cwd: place.folder,
    env: {
      PATH: process.env["PATH"],
      HOME: place.folder,
      TERM: "xterm-256color",
      NO_COLOR: "1",
      SNOWBLOCKS_KEYCHAIN: "off",
      SNOWBLOCKS_RELEASES: at,
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 30_000,
    killSignal: "SIGKILL",
  });
  let [output, notes] = ["", ""];
  child.stdout.setEncoding("utf8").on("data", (text: string) => (output += text));
  child.stderr.setEncoding("utf8").on("data", (text: string) => (notes += text));
  const code = await new Promise<number | null>((resolve) => child.once("close", resolve));
  if (!terminal) return { code, output, notes };
  const [shown = "", said] = output.split("\u001e");
  const text = shown.replaceAll("\r\n", "\n").replace(/^\^D[\b]+/, "");
  return { code: Number.parseInt(said ?? "", 10), output: text, notes };
}

const says = async (place: Home) => (await run(place, ["--version"], { at: "" })).output.trim();
const installed = (place: Home) =>
  readdirSync(place.versions).filter((name) => !name.startsWith("."));
/** The old one works, and nothing of the new one is there. */
async function isOld(place: Home) {
  assert.equal(await says(place), `snowblocks ${old}`);
  assert.equal(readlinkSync(place.link), place.program);
  assert.deepEqual(
    readdirSync(place.versions).filter((name) => name !== ".turn"),
    [old],
  );
}

type Answer = Record<string, unknown>;
const json = (text: string) => JSON.parse(text) as Answer;

async function replacesItself(good: string) {
  const place = home();
  const { code, output, notes } = await run(place, ["update"], { at: good });
  assert.equal(code, 0, output + notes);
  assert.deepEqual(json(output), { updated: true, from: old, to: next, version: next });
  assert.equal(notes, "", "A program only gets the answer");
  assert.equal(await says(place), `snowblocks ${next}`);
  assert.deepEqual(installed(place), [next]);
  assert(existsSync(path.join(place.versions, next, "licenses/README.txt")));

  const person = home();
  const { code: ended, output: text } = await run(person, ["update"], { at: good, terminal: true });
  assert.equal(ended, 0, text);
  assert.match(text, new RegExp(`✓ snowblocks ${next} is installed`));
  assert.equal(await says(person), `snowblocks ${next}`);
}

async function hasNothingNewer(same: string) {
  const place = home();
  const { code, output } = await run(place, ["update"], { at: same });
  assert.equal(code, 0, output);
  assert.deepEqual(json(output), { updated: false, from: old, to: null, version: old });
  await isOld(place);
}

/** Whatever is wrong with the new one, the old one stays and works. */
async function keepsTheOldOne(at: (place: string) => string, cut: string, brokenOne: string) {
  const cases: [string, string, RegExp][] = [
    [at("changed"), "release_refused", /not the file that was released/],
    [at("changed-list"), "release_refused", /signature/],
    [at("unsigned"), "release_refused", /not signed/],
    [at("signed-by-another"), "release_refused", /signature/],
    [at("signed-for-another"), "release_refused", /signature/],
    [at("older"), "release_refused", /older than/],
    [cut, "no_releases", /./],
    ["http://127.0.0.1:9", "no_releases", /./],
    [brokenOne, "does_not_start", /does not start/],
  ];
  await Promise.all(
    cases.map(async ([address, error, message]) => {
      const place = home();
      const { code, output } = await run(place, ["update"], { at: address });
      const answer = json(output);
      assert.equal(code, 2, `${address}: ${output}`);
      assert.equal(answer["error"], error, `${address}: ${output}`);
      assert.match(String(answer["message"]), message);
      assert.equal(answer["outcome"], "not_run");
      await isOld(place);
    }),
  );
}

/** Homebrew would undo what somebody else changes, and nobody knows where another copy is from. */
async function leavesOthersAlone(good: string) {
  const brewed = home("homebrew");
  const { code, output } = await run(brewed, ["update"], { at: good });
  assert.equal(code, 2, output);
  assert.equal(json(output)["error"], "from_homebrew");
  assert.equal(json(output)["next_command"], "brew upgrade snowblocks");

  const copied = home("nobody");
  const other = await run(copied, ["update"], { at: good });
  assert.equal(other.code, 2, other.output);
  assert.equal(json(other.output)["error"], "unknown_copy");
  assert.match(String(json(other.output)["next_command"]), /install\.sh \| sh$/);

  // The one from the script is there too, but this is another.
  const both = home();
  const beside = path.join(both.folder, "snowblocks");
  copyFileSync(built, beside);
  const second = await run(both, ["update"], { at: good, program: beside });
  assert.equal(json(second.output)["error"], "unknown_copy", second.output);
  for (const place of [brewed, copied, both]) assert.equal(await says(place), `snowblocks ${old}`);

  const locked = home();
  chmodSync(locked.versions, 0o500);
  const refused = await run(locked, ["update"], { at: good });
  chmodSync(locked.versions, 0o700);
  assert.equal(refused.code, 2, refused.output);
  assert.equal(json(refused.output)["error"], "not_writable", refused.output);
  await isOld(locked);
}

const notice = new RegExp(`${next.replaceAll(".", String.raw`\.`)} is out`);
/** An instance where somebody is signed in, as far as `status` looks. */
async function instance() {
  const levels = readFileSync("crates/local/src/levels.rs", "utf8");
  const level = Number(/API_LEVEL: u32 = (\d+)/.exec(levels)![1]);
  const id = "0f1c3a52-6f5e-4c38-9f43-0c6f0b7a1d11";
  const answers: Record<string, unknown> = {
    health: { status: "ok", api_level: level, oldest_client_level: 1 },
    readiness: {
      ...{ status: "signed_in", instance_id: id, account_id: id },
      ...{ username: "nora", name: "Nora" },
    },
    workspaces: { can_create: false, workspaces: [] },
    sessions: [{ id, current: true, device: "CLI on a test", created_at: "2030-01-31T09:30:00Z" }],
  };
  const server = createServer((request, response) => {
    const answer = answers[request.url!.split("/").at(-1)!];
    response.writeHead(answer ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify(answer ?? {}));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return {
    signIn: (place: Home) => {
      const settings = path.join(place.folder, ".config/snowblocks");
      mkdirSync(settings, { recursive: true });
      const one = { address, instance_id: id, username: "nora", token: "synthetic" };
      writeFileSync(path.join(settings, "sign-ins.json"), JSON.stringify({ sign_ins: [one] }));
      return place;
    },
    close: () => server.close(),
  };
}

/** Someone at a terminal hears of it once a day. Nobody and nothing else does, or even asks. */
async function saysItOnceADay(cut: Awaited<ReturnType<typeof cutOff>>) {
  const at = cut.address;
  const { signIn, close } = await instance();
  const place = signIn(home());
  const settings = path.join(place.folder, ".config/snowblocks/updates.json");
  const quiet = async (args: string[], how: Partial<How> = {}) => {
    const { code, output, notes } = await run(place, args, { at, ...how });
    assert.equal(code, 0, output + notes);
    assert.doesNotMatch(output + notes, notice, args.join(" "));
    return output;
  };
  const before = cut.asked();
  await quiet(["status"]);
  await quiet(["status", "--json"], { terminal: true });
  for (const name of ["CLAUDECODE", "CODEX_SANDBOX", "AI_AGENT", "AGENT", "CI"])
    await quiet(["status"], { terminal: true, env: { [name]: "1" } });
  await quiet(["status"], { terminal: true, env: { SNOWBLOCKS_UPDATES: "off" } });
  await quiet(["--help"], { terminal: true });
  await quiet(["--version"], { terminal: true });
  assert.equal(cut.asked(), before, "It asked without anybody to tell");
  assert(!existsSync(settings), "It remembers something without having asked");

  const first = await run(place, ["status"], { at, terminal: true });
  assert.match(first.output, notice);
  assert.match(first.output, /^ +snowblocks update$/m);
  assert.equal(cut.asked(), before + 1);
  await quiet(["status"], { terminal: true });
  assert.equal(cut.asked(), before + 1, "It asked twice on one day");
  const yesterday = Math.floor(Date.now() / 1000) - 25 * 60 * 60;
  writeFileSync(settings, JSON.stringify({ asked: yesterday }));
  assert.match((await run(place, ["status"], { at, terminal: true })).output, notice);

  const brewed = signIn(home("homebrew"));
  const other = await run(brewed, ["status"], { at, terminal: true });
  assert.match(other.output, notice);
  assert.match(other.output, /^ +brew upgrade snowblocks$/m);
  // It could not say how to get it.
  const copied = signIn(home("nobody"));
  const silent = await run(copied, ["status"], { at, terminal: true });
  assert.doesNotMatch(silent.output, notice);

  // A place that never answers holds nobody up for long, and only once a day.
  const never = createServer(() => {});
  await new Promise<void>((resolve) => never.listen(0, "127.0.0.1", resolve));
  const waits = signIn(home());
  const began = Date.now();
  const deaf = `http://127.0.0.1:${String((never.address() as AddressInfo).port)}`;
  assert.equal((await run(waits, ["status"], { at: deaf, terminal: true })).code, 0);
  assert(Date.now() - began < 10_000, "It waited too long");
  never.closeAllConnections();
  never.close();
  close();
}

/** Whoever is too old reads how to update this copy. */
async function saysHowWhenTooOld() {
  const answer = { status: "ok", api_level: 9, oldest_client_level: 9 };
  const server = createServer((_, response) => response.end(JSON.stringify(answer)));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const on = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  for (const [from, command] of [
    ["script", /^snowblocks update$/],
    ["homebrew", /^brew upgrade snowblocks$/],
    ["nobody", /^curl .+install\.sh \| sh$/],
  ] as const) {
    const { code, output } = await run(home(from), ["login", "--on", on], { at: "" });
    assert.equal(code, 2, output);
    assert.equal(json(output)["error"], "client_too_old", output);
    assert.match(String(json(output)["next_command"]), command, output);
  }
  server.close();
}

const places = await Promise.all([
  release("next", next),
  release("same", old),
  release("broken", next, "exit 1"),
]);
const [good, same, brokenOne] = places.map(({ port }) => `http://127.0.0.1:${String(port)}`);
const cut = await cutOff(places[0]!.port);
try {
  await replacesItself(`${good!}/good`);
  await hasNothingNewer(`${same!}/good`);
  await keepsTheOldOne((place) => `${good!}/${place}`, cut.address, `${brokenOne!}/good`);
  await leavesOthersAlone(`${good!}/good`);
  await saysItOnceADay(cut);
  await saysHowWhenTooOld();
  console.log(
    `Update checks passed: snowblocks ${old} replaced itself with ${next}, kept working after every refusal, and told only people of it.`,
  );
} finally {
  cut.close();
  for (const place of places) place.close();
  rmSync(temp, { recursive: true, force: true });
}
