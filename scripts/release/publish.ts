import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { sha256 } from "./download.ts";
import { type List, output } from "./finish.ts";
import { imageFile, images } from "./image.ts";
import { isNewer } from "./notes.ts";
import { systemNames, systems } from "./pins.ts";
import { problems } from "./publishable.ts";
import { writeTap } from "./tap.ts";

// Makes a release public. Only the job "publish" of .github/workflows/release.yml runs this, in two
// steps with the attestations between them:
//
//   bun scripts/release/publish.ts draft   the images under their version, and a draft with all files
//   bun scripts/release/publish.ts open    the draft for everybody, "latest" for the images, the tap
//
// Each step looks at what is there already, so after a failure the job can run again. A release that
// is public never changes.

const repository = "Artheon-AI/snowblocks";
const image = "ghcr.io/artheon-ai/snowblocks";
/** The repository of the tap. A key that can write only there comes from SNOWBLOCKS_TAP_KEY. */
const tap = process.env["SNOWBLOCKS_TAP"] ?? "git@github.com:Artheon-AI/homebrew-tap.git";
/** From https://api.github.com/meta, so that nobody in between can pass for GitHub. */
const github =
  "github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl";

const run = (command: string, args: string[], env: NodeJS.ProcessEnv = {}) =>
  execFileSync(command, args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 1e9,
    env: { ...process.env, ...env },
  }).trim();
const gh = (...args: string[]) => run("gh", ["release", ...args, "--repo", repository]);
const docker = (...args: string[]) => run("docker", args);

const list = JSON.parse(readFileSync(path.join(output, "versions.json"), "utf8")) as List;
const [release] = list.versions;
const { version, notes } = release!;
const tag = `v${version}`;
const files = readdirSync(output).toSorted();

type There = { isDraft: boolean; assets: { name: string; digest: string }[] };
/** What GitHub has under this tag, or nothing. */
function there(): There | undefined {
  try {
    return JSON.parse(gh("view", tag, "--json", "isDraft,assets")) as There;
  } catch (error) {
    if (/release not found/.test(String((error as { stderr?: string }).stderr))) return undefined;
    throw error;
  }
}
/** Whether it has exactly the files that were checked here. */
function isWhole({ assets }: There) {
  const [has, wanted] = [
    assets.map(({ name, digest }) => `${name} ${digest}`),
    files.map((name) => `${name} sha256:${sha256(readFileSync(path.join(output, name)))}`),
  ].map((all) => all.toSorted().join("\n"));
  return has === wanted;
}
const isOut = (now: There | undefined) => {
  if (!now || now.isDraft) return false;
  if (!isWhole(now))
    throw new Error(
      `${tag} is public with other files. It stays as it is. Release a higher version.`,
    );
  return true;
};

/** Programs refuse a list that ends below what they run, so a release may only go up. */
function refuseOlder() {
  const all = JSON.parse(gh("list", "--json", "tagName,isLatest", "--limit", "100")) as {
    tagName: string;
    isLatest: boolean;
  }[];
  const latest = all.find(({ isLatest }) => isLatest)?.tagName.slice(1);
  if (latest && isNewer(latest, version))
    throw new Error(`${latest} is out, which is higher than ${version}.`);
}

function pushImages() {
  const parts = systemNames
    .filter((system) => "platform" in systems[system])
    .map((system) => {
      const said = docker("load", "--input", path.join(images, imageFile(version, system)));
      const [, id] = /^Loaded image.*?: (\S+)$/m.exec(said) ?? [];
      if (!id) throw new Error(`Docker did not say what it loaded: ${said}`);
      const name = `${image}:${version}-${system}`;
      docker("tag", id, name);
      docker("push", "--quiet", name);
      return name;
    });
  docker("buildx", "imagetools", "create", "--tag", `${image}:${version}`, ...parts);
}
const digestOf = (name: string) =>
  docker("buildx", "imagetools", "inspect", name, "--format", "{{.Manifest.Digest}}");

function draft() {
  refuseOlder();
  const now = there();
  if (isOut(now)) console.log(`${tag} is public already, with these files.`);
  else {
    pushImages();
    console.log(`Pushed ${image}:${version}. Nobody gets it without naming the version.`);
    // One that was interrupted may lack files or have those of another build.
    if (now) gh("delete", tag, "--yes");
    const work = mkdtempSync(path.join(tmpdir(), "snowblocks-notes-"));
    try {
      const text = path.join(work, "notes.md");
      writeFileSync(text, `${notes.map((note) => `- ${note}`).join("\n")}\n`);
      gh(
        ...["create", tag, "--draft", "--verify-tag", "--title", `Snowblocks ${version}`],
        ...["--notes-file", text, ...files.map((name) => path.join(output, name))],
      );
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    const made = there();
    if (!made?.isDraft || !isWhole(made)) throw new Error("GitHub has not all files of the draft.");
    console.log(`The draft of ${tag} has all ${String(files.length)} files.`);
  }
  const digest = digestOf(`${image}:${version}`);
  if (!/^sha256:[0-9a-f]{64}$/.test(digest)) throw new Error(`${digest} is no digest.`);
  appendFileSync(process.env["GITHUB_OUTPUT"]!, `image=${image}\ndigest=${digest}\n`);
}

/** Homebrew reads the default branch of this repository. */
function updateTap() {
  const work = mkdtempSync(path.join(tmpdir(), "snowblocks-tap-"));
  try {
    const key = path.join(work, "key");
    const hosts = path.join(work, "hosts");
    const secret = process.env["SNOWBLOCKS_TAP_KEY"];
    if (secret) writeFileSync(key, `${secret.trimEnd()}\n`, { mode: 0o600 });
    writeFileSync(hosts, `${github}\n`);
    const ssh = `ssh -F /dev/null -i ${key} -o IdentitiesOnly=yes -o UserKnownHostsFile=${hosts} -o StrictHostKeyChecking=yes`;
    const folder = path.join(work, "tap");
    mkdirSync(folder);
    const git = (...args: string[]) =>
      run("git", ["-C", folder, ...args], { GIT_SSH_COMMAND: ssh, GIT_TERMINAL_PROMPT: "0" });
    git("clone", "--quiet", "--depth", "1", tap, ".");
    writeTap(folder, list);
    git("add", "--all");
    if (!git("status", "--porcelain")) return console.log("The tap has this version already.");
    git(
      ...["-c", "user.name=Snowblocks release", "-c", "user.email=noreply@github.com"],
      ...["commit", "--quiet", "--message", `Snowblocks ${version}`],
    );
    git("push", "--quiet", "origin", "HEAD");
    console.log("Updated the tap.");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function open() {
  refuseOlder();
  const now = there();
  if (!now) throw new Error(`There is no draft of ${tag}. Run the step before this one.`);
  if (!isOut(now)) {
    if (!isWhole(now)) throw new Error("The draft has other files than those that were checked.");
    gh("edit", tag, "--draft=false", "--latest");
    console.log(`${tag} is public.`);
  }
  docker(...["buildx", "imagetools", "create", "--tag", `${image}:latest`, `${image}:${version}`]);
  console.log(`${image}:latest is ${version}.`);
  updateTap();
}

try {
  // On a computer of ours the command `gh` could publish with somebody's own rights.
  if (process.env["GITHUB_ACTIONS"] !== "true" || process.env["GITHUB_REF"] !== `refs/tags/${tag}`)
    throw new Error(`Only the workflow for the tag ${tag} publishes these files.`);
  // Once more, because these files came here from other computers.
  const found = problems(output, process.env["SNOWBLOCKS_RELEASE_KEY"]);
  if (found.length)
    throw new Error(
      `These files may not be published:\n${found.map((one) => `- ${one}`).join("\n")}`,
    );
  const step = process.argv[2];
  if (step === "draft") draft();
  else if (step === "open") open();
  else throw new Error("Use draft or open.");
} catch (error) {
  const { message, stderr } = error as Error & { stderr?: string };
  console.error(`${message}${stderr ? `\n${stderr}` : ""}`);
  process.exit(1);
}
