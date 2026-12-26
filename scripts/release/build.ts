import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, homedir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { makeApp, signApp } from "./app.ts";
import { filesIn, pack } from "./archive.ts";
import { caddyLicenses } from "./licenses-of-caddy.ts";
import { download, sha256 } from "./download.ts";
import { type Entry, finish, made as madeFolder, type Made, output } from "./finish.ts";
import { buildImage, images } from "./image.ts";
import { broken, makeNewer, newer } from "./next.ts";
import { rustLicenses, styleLicenses } from "./licenses-of-ours.ts";
import { CADDY, ownSystem, POSTGRES, type SystemName, systemNames, systems } from "./pins.ts";
import { takePostgres } from "./postgres-package.ts";
import { testKey } from "./sign.ts";
import { versionIn } from "./version.ts";

// Builds what a release would publish, for the systems named or for all that this computer can
// build, and puts it into target/release-files/out. Nothing is sent anywhere.
//
// With --newer it builds the version after it as well, which the suite updates to. That is this one
// with another number and one more change of the database, see next.ts.

/** The oldest systems our programs start on. PostgreSQL decides both for the server. */
const glibc = "2.36";
const macos = { cli: "11.0", server: "15.0", app: "15.0" };

const root = path.resolve(import.meta.dirname, "../..");
process.chdir(root);
const place = path.join(root, "target/release-files");
const mac = process.platform === "darwin";

function chosen(): SystemName[] {
  const words = process.argv.slice(2).filter((word) => word !== "--newer");
  // Linux for another processor needs Docker to imitate it, which only that of a Mac does fast.
  const native = systemNames.filter(
    (name) => name === ownSystem() || (mac && name === "linux-arm64"),
  );
  if (!words.length) return mac ? systemNames : native;
  if (words.length === 1 && words[0] === "--native") return native;
  const unknown = words.filter((word) => !(systemNames as string[]).includes(word));
  if (unknown.length)
    throw new Error(
      `There is no system ${unknown.join(", ")}. Choose from ${systemNames.join(", ")}, or use --native.`,
    );
  if (words.includes("macos-arm64") && !mac)
    throw new Error("The package for a Mac can only be built on one.");
  return systemNames.filter((name) => words.includes(name));
}

const read = (command: string, args: string[], env?: NodeJS.ProcessEnv) =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: 1e9, env: env ?? process.env }).trim();

/** What runs now. When one thing fails or somebody stops this, the rest has no use. */
const running = new Set<ChildProcess>();
const stopAll = () => {
  for (const child of running) child.kill();
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    stopAll();
    process.exit(1);
  });

/** Run something long. What it says is only shown when it fails. */
function run(command: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(command, args, {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...env },
    });
    running.add(child);
    let said = "";
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (data: Buffer) => (said = (said + data.toString()).slice(-20_000)));
    child.once("error", reject);
    child.once("close", (code) => {
      running.delete(child);
      if (code === 0) resolve();
      else reject(new Error(`${said}\n${command} ${args.slice(0, 3).join(" ")} … failed.`));
    });
  });
}

/** At most three compilers at once, each with its share of the computer. */
const waiting: (() => void)[] = [];
let free = 3;
const share = String(Math.max(2, Math.floor(availableParallelism() / 3)));
async function compile(what: string, work: () => Promise<void>) {
  if (free) free--;
  else await new Promise<void>((resolve) => waiting.push(resolve));
  const started = performance.now();
  try {
    await work();
    console.log(`  ${what}: ${String(Math.round((performance.now() - started) / 1000))}s`);
  } finally {
    const next = waiting.shift();
    if (next) next();
    else free++;
  }
}

// Both connect to where the releases are. They have to run on every Linux, so OpenSSL is inside.
const programs = {
  server: {
    crate: "snowblocks-server",
    manifest: "apps/server/Cargo.toml",
    bin: "snowblocks-server",
    features: ["snowblocks-release/vendored"],
  },
  cli: {
    crate: "snowblocks-cli",
    manifest: "apps/cli/Cargo.toml",
    bin: "snowblocks",
    features: ["native-tls/vendored"],
  },
  // Only for a Mac.
  app: {
    crate: "snowblocks-desktop",
    manifest: "apps/desktop/Cargo.toml",
    bin: "snowblocks-desktop",
    features: [] as string[],
  },
};
type Program = keyof typeof programs;

const image = (system: SystemName) => `snowblocks-release:${system}`;
// A workflow without a key gives an empty one, which a program would take as it is.
if (!process.env["SNOWBLOCKS_RELEASE_KEY"]) delete process.env["SNOWBLOCKS_RELEASE_KEY"];
const key = process.env["SNOWBLOCKS_RELEASE_KEY"];

/** What is built: this checkout, or the version after it. */
type Source = {
  version: string;
  /** Where its source is, here and in a container. */
  root: string;
  inside: string;
  /** Where its packages go. */
  output: string;
  notes: string;
};

const targetOf = (system: SystemName, program: Program) =>
  systems[system][program === "server" ? "server" : "cli"];

/** Compile one of our programs and return where it is. The app has the web app inside. */
async function compiled(system: SystemName, program: Program, source: Source, page?: string) {
  const { crate, manifest, bin, features } = programs[program];
  const target = targetOf(system, program);
  const { platform } = systems[system] as { platform?: string };
  // Of their own, because two that share a folder wait for each other.
  const folder = path.join(place, "build", `${system}-${program}`);
  mkdirSync(folder, { recursive: true });
  const cargo = ["build", "--locked", "--release", "--target", target, "-p", crate, "--bin", bin];
  await compile(`Compiled ${bin} for ${system}`, () =>
    platform
      ? run("docker", [
          ...["run", "--rm", "--init", "--platform", platform, "--cpus", share],
          ...["--user", `${String(process.getuid!())}:${String(process.getgid!())}`],
          ...["-e", "HOME=/tmp", "-e", "RUSTUP_TOOLCHAIN", "-e", "CARGO_TARGET_DIR=/target"],
          ...["-e", "CARGO_NET_OFFLINE=true", "-e", "SNOWBLOCKS_RELEASE_KEY"],
          // The helpers for these are missing where a program is linked for musl.
          ...["-e", "CFLAGS_aarch64_unknown_linux_musl=-mno-outline-atomics"],
          ...["-v", `${source.root}:${source.inside}:ro`, "-v", `${folder}:/target`],
          ...["-w", source.inside],
          ...["-v", `${cargoHome}/registry:/usr/local/cargo/registry:ro`],
          image(system),
          ...["cargo", ...cargo, ...(features.length ? ["--features", features.join()] : [])],
        ])
      : run("cargo", [...cargo, "--jobs", share, "--manifest-path", `${source.root}/Cargo.toml`], {
          CARGO_TARGET_DIR: folder,
          MACOSX_DEPLOYMENT_TARGET: program === "app" ? macos.app : macos.cli,
          ...(page && {
            // Seen from there, because the program keeps this too.
            TAURI_CONFIG: JSON.stringify({
              build: {
                frontendDist: path.relative(path.join(source.root, path.dirname(manifest)), page),
              },
            }),
          }),
          // A program names the files it was made from. Nobody has to know whose folders they are in.
          // The same for both versions, so that they share what others wrote.
          RUSTFLAGS: [`${cargoHome}=/cargo`, `${root}=/src`, `${newer.source}=/newer`]
            .map((pair) => `--remap-path-prefix=${pair}`)
            .join(" "),
        }),
  );
  // The other version is compiled to the same place.
  const made = path.join(folder, source.version, bin);
  cpSync(path.join(folder, target, "release", bin), made);
  return made;
}

/**
 * Where theseus-rs built the PostgreSQL for a Mac, which its programs name. That is a computer of
 * GitHub, and ours has the same home folder when it builds a release.
 */
const postgresBuiltIn = "/Users/runner/work/postgresql-binaries/";

/** Refuse what would not start on the systems that we promise, or that says who built it. */
function check(system: SystemName, folder: string, part: Program) {
  const highest = (versions: string[]) =>
    versions.toSorted((a, b) => a.localeCompare(b, "en", { numeric: true })).at(-1) ?? "0";
  for (const name of filesIn(folder)) {
    const file = path.join(folder, name);
    const content = readFileSync(file);
    const text = content.toString("latin1").replaceAll(postgresBuiltIn, "");
    if (text.includes(homedir())) throw new Error(`${name} names a folder of this computer.`);
    const kind = text.slice(0, 4);
    const newest =
      kind === "\u007fELF"
        ? highest([...text.matchAll(/GLIBC_(2\.\d+)/g)].map(([, v]) => v!))
        : kind === "\u00cf\u00fa\u00ed\u00fe"
          ? (/minos (\S+)/.exec(read("otool", ["-l", file]))?.[1] ?? "0")
          : "0";
    const promised = system === "macos-arm64" ? macos[part] : glibc;
    if (highest([newest, promised]) !== promised)
      throw new Error(`${name} needs version ${newest} of the system, not only ${promised}.`);
  }
}

const version = versionIn();
const cargoHome = process.env["CARGO_HOME"] ?? path.join(homedir(), ".cargo");
const commit =
  read("git", ["rev-parse", "HEAD"]) + (read("git", ["status", "--porcelain"]) && "-changed");
const time = Number(read("git", ["log", "-1", "--format=%ct"]));

function licenses(to: string, about: string, version: string) {
  mkdirSync(path.join(to, "licenses"), { recursive: true });
  cpSync("LICENSE", path.join(to, "LICENSE"));
  const text = `Snowblocks ${version} is free software under the license in the file LICENSE.
Its source is at https://github.com/Artheon-AI/snowblocks, and this version was built from
https://github.com/Artheon-AI/snowblocks/tree/${commit.replace("-changed", "")}

${about}`;
  writeFileSync(path.join(to, "licenses/README.txt"), text);
  return path.join(to, "licenses");
}

async function build(system: SystemName, web: Promise<string>, source: Source): Promise<Made> {
  const { version, output } = source;
  const { platform, ...pinned } = systems[system] as (typeof systems)["linux-arm64"];
  if (platform)
    await run("docker", [
      ...["build", "--quiet", "--platform", platform, "--tag", image(system)],
      ...["--file", "scripts/release/linux.Dockerfile", "scripts/release"],
    ]);
  const [server, cli, postgres, caddy, page, app] = await Promise.all([
    compiled(system, "server", source),
    compiled(system, "cli", source),
    download(path.join(place, "downloads"), pinned.postgres),
    download(path.join(place, "downloads"), pinned.caddy),
    web,
    platform ? "" : web.then((page) => compiled(system, "app", source, page)),
  ]);
  const crates = (program: Program) => ({
    ...programs[program],
    target: targetOf(system, program),
  });
  const work = mkdtempSync(path.join(place, `.${system}-`));
  const put = (from: string, to: string) => {
    mkdirSync(path.dirname(to), { recursive: true });
    cpSync(from, to);
    chmodSync(to, 0o755);
  };
  const needs = (part: Program) =>
    platform ? (part === "server" ? { glibc } : {}) : { macos: macos[part] };
  const entry = (part: Program, folder: string): Entry => {
    check(system, folder, part);
    const name = `snowblocks${part === "cli" ? "" : `-${part}`}-${version}-${system}.tar.gz`;
    const file = path.join(output, name);
    const unpacked = pack(folder, file, time);
    const content = readFileSync(file);
    const sum = sha256(content);
    return { part, system, name, size: content.length, sha256: sum, unpacked, needs: needs(part) };
  };
  try {
    const small = path.join(work, "cli");
    put(cli, path.join(small, "snowblocks"));
    writeFileSync(
      path.join(
        licenses(
          small,
          "rust.txt has the licenses of what is compiled into the program.\n",
          version,
        ),
        "rust.txt",
      ),
      rustLicenses([crates("cli")]),
    );

    const whole = path.join(work, "server");
    put(server, path.join(whole, "bin/snowblocks-server"));
    // Also here, so that a server keeps itself up to date with a program that only its
    // administrator can change.
    put(cli, path.join(whole, "bin/snowblocks"));
    cpSync(page, path.join(whole, "web"), { recursive: true });
    const open = (archive: string) => {
      const folder = mkdtempSync(path.join(work, "download-"));
      execFileSync("tar", ["-xzf", archive, "-C", folder]);
      return folder;
    };
    const program = path.join(open(caddy), "caddy");
    put(program, path.join(whole, "caddy/caddy"));
    const notes = licenses(whole, about(Boolean(platform)), version);
    const texts = {
      "rust.txt": rustLicenses([crates("server"), crates("cli")]),
      "web.md": readFileSync(path.join(page, "licenses.md"), "utf8"),
      "caddy.txt": caddyLicenses(readFileSync(program)),
    };
    for (const [name, text] of Object.entries(texts)) writeFileSync(path.join(notes, name), text);
    const unpacked = open(postgres);
    const top = read("ls", [unpacked]);
    const named = takePostgres(
      path.join(unpacked, top),
      path.join(whole, "postgres"),
      path.join(notes, "postgres"),
    );
    if (named.length) {
      if (!platform) throw new Error(`Only Debian has the licenses ${named.join(", ")}.`);
      mkdirSync(path.join(notes, "common"));
      for (const name of named)
        writeFileSync(
          path.join(notes, "common", `${name}.txt`),
          `${read("docker", ["run", "--rm", "--platform", platform, image(system), "cat", `/usr/share/common-licenses/${name}`])}\n`,
        );
    }
    writeFileSync(
      path.join(whole, "release.json"),
      `${JSON.stringify(
        {
          format: 1,
          version,
          commit,
          system,
          postgres: POSTGRES,
          caddy: CADDY,
          needs: needs("server"),
          key: key ?? testKey,
        },
        null,
        2,
      )}\n`,
    );
    const files = [entry("cli", small), entry("server", whole)];
    const made = {
      version,
      commit,
      date: new Date(time * 1000).toISOString().slice(0, 10),
      key: key ?? testKey,
    };
    // Nobody pulls an image of the version that is only for the suite.
    if (platform && source === own) {
      // PostgreSQL and Caddy have images of their own.
      const folder = path.join(work, "image");
      put(server, path.join(folder, "bin/snowblocks-server"));
      cpSync(page, path.join(folder, "web"), { recursive: true });
      const notes = licenses(folder, aboutImage, version);
      writeFileSync(path.join(notes, "rust.txt"), rustLicenses([crates("server")]));
      writeFileSync(path.join(notes, "web.md"), texts["web.md"]);
      check(system, folder, "server");
      await buildImage({ system, platform, folder, version, commit, time }, run);
    }
    if (!platform) {
      const folder = path.join(work, "app");
      const notes = licenses(
        makeApp(folder, { program: app, version, macos: macos.app }),
        aboutApp,
        version,
      );
      writeFileSync(path.join(notes, "rust.txt"), rustLicenses([crates("app")]));
      writeFileSync(path.join(notes, "web.md"), texts["web.md"]);
      signApp(folder);
      files.push(entry("app", folder));
    }
    if (source !== own) breaks(whole, { ...made, files });
    return { ...made, files };
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** The same package with a server that ends as soon as it starts. */
function breaks(whole: string, made: Made) {
  writeFileSync(
    path.join(whole, "bin/snowblocks-server"),
    "#!/bin/sh\necho 'This version is broken' >&2\nexit 1\n",
  );
  const files = made.files.map((file) => {
    const to = path.join(broken.output, file.name);
    if (file.part === "server") pack(whole, to, time);
    else cpSync(path.join(newer.output, file.name), to);
    const content = readFileSync(to);
    return { ...file, size: content.length, sha256: sha256(content) };
  });
  writeFileSync(
    path.join(broken.notes, `${made.files[0]!.system}.json`),
    JSON.stringify({ ...made, files }),
  );
}

const aboutApp = `rust.txt    what is compiled into the app
web.md      what is in the web app

The source of each crate is at https://crates.io, under its name and version.
`;
const aboutImage = `rust.txt    what is compiled into snowblocks-server
web.md      what is in the web app

The rest of the image is from https://github.com/GoogleContainerTools/distroless and Debian, whose
licenses are in /usr/share/doc.
`;
const about = (
  linux: boolean,
) => `rust.txt    what is compiled into snowblocks-server and snowblocks
web.md      what is in the web app
caddy.txt   Caddy ${CADDY}, and what is compiled into it
postgres/   PostgreSQL ${POSTGRES} and the libraries it uses, unchanged from
            https://github.com/theseus-rs/postgresql-binaries
${
  linux
    ? `common/     the texts that those libraries name as /usr/share/common-licenses

The libraries come from Debian. Each file in postgres/ starts with the name and version of its
package, and https://snapshot.debian.org has the source of every one.
`
    : `
The libraries come from Homebrew. Each file in postgres/ starts with the name and version of its
package, and https://github.com/Homebrew/homebrew-core has the address of the source of every one.
`
}`;

/** In a folder of its own, because suites serve the usual one meanwhile. */
async function buildWeb() {
  const folder = path.join(place, "web");
  await run(
    "bun",
    ["run", "--cwd", "apps/web", "vite", "build", "--emptyOutDir", "--outDir", folder],
    {
      NODE_ENV: "production",
    },
  );
  const list = path.join(folder, "licenses.md");
  writeFileSync(list, `${readFileSync(list, "utf8").trimEnd()}\n${styleLicenses()}`);
  return folder;
}

const started = performance.now();
process.on("exit", stopAll);
process.on("uncaughtException", (error) => {
  // What went wrong is in the message. Where this script noticed it helps nobody.
  console.error(error.message);
  process.exit(1);
});
const wanted = chosen();
console.log(`Snowblocks ${version} at ${commit} for ${wanted.join(", ")}`);
const own: Source = {
  ...{ version, root, inside: "/src", output },
  notes: madeFolder,
};
const both = process.argv.includes("--newer");
for (const folder of [
  ...[own.output, own.notes, images],
  ...[newer.output, newer.notes, broken.output, broken.notes],
]) {
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
}
process.env["RUSTUP_TOOLCHAIN"] ??= /channel = "(.+)"/.exec(
  readFileSync("rust-toolchain.toml", "utf8"),
)![1];
const answers = () =>
  run("docker", ["version"]).then(
    () => true,
    () => false,
  );
if (wanted.some((system) => system !== "macos-arm64") && !(await answers())) {
  // In the background, and it stays open. Its window would come up again with every start.
  const opened =
    process.platform === "darwin" && spawnSync("open", ["-gj", "-a", "Docker"]).status === 0;
  if (opened) console.log("Docker was closed. It starts now and stays open.");
  for (let left = opened ? 90 : 0; !(await answers()); left -= 1) {
    if (left <= 0)
      throw new Error(
        "Docker does not answer. The packages for Linux are built in it, so start it.",
      );
    await delay(1000);
  }
}
await run("cargo", ["fetch", "--locked"]);
const web = buildWeb();
async function buildAll(source: Source) {
  for (const made of await Promise.all(wanted.map((system) => build(system, web, source))))
    writeFileSync(path.join(source.notes, `${made.files[0]!.system}.json`), JSON.stringify(made));
  finish(source.output, source.notes);
}
await buildAll(own);
if (both) {
  await buildAll({ ...newer, version: makeNewer(version), root: newer.source, inside: "/newer" });
  finish(broken.output, broken.notes);
}
for (const file of [output, images].flatMap((folder) =>
  filesIn(folder).map((name) => path.join(folder, name)),
))
  console.log(
    `  ${(statSync(file).size / 1e6).toFixed(1).padStart(6)} MB  ${path.relative(place, file)}`,
  );
console.log(
  `Built in ${String(Math.round((performance.now() - started) / 1000))}s: ${path.relative(root, place)}\n` +
    (key
      ? "Sign versions.json with the release key."
      : "Signed with the key for tests, so this is not for publishing."),
);
