import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { takeTurn } from "../queue.ts";
import { type Entry, type List, output } from "./finish.ts";
import {
  type Machine,
  machines,
  open,
  reachable,
  say,
  tooOld,
  wholeMac,
  withDocker,
} from "./machine.ts";
import { runsWithCompose } from "./compose.ts";
import { runsForTheWholeMac, runsOnThisMac, servesFromThisMac } from "./mac.ts";
import { done, installed, line, type Place } from "./on-machine.ts";
import { hasNext } from "./next.ts";
import { hasNotes } from "./notes.ts";
import { type SystemName, systemNames } from "./pins.ts";
import { problems } from "./publishable.ts";
import { serve } from "./serve.ts";
import {
  finishesHalves,
  refusesOldSystem,
  setsUp,
  survivesInterruptions,
  takesAProxy,
} from "./setup.ts";
import { testKey } from "./sign.ts";
import { reachesThroughTailscale } from "./tailscale.ts";
import { updatesAServer, updatesOnThisMac } from "./update.ts";
import { updatesInTheApp } from "./update-in-app.ts";
import { finishesAnUpdate, isEndedAtAnyMoment } from "./update-stopped.ts";

// The released package on a clean machine: what people do with a release, with its real files and
// its real script. It serves the files itself. Run it for some machines with their names, and for
// another processor with the name of its system.

const words = process.argv.slice(2);
const systems = words.filter((word): word is SystemName =>
  (systemNames as string[]).includes(word),
);
const names = words.filter((word) => !(systems as string[]).includes(word));
const unknown = names.filter((name) => ![...machines, wholeMac].includes(name));
if (unknown.length || systems.length > 1) {
  console.error(`Choose from ${machines.join(", ")}, and one of ${systemNames.join(", ")}.`);
  process.exit(1);
}

// Empty for a rehearsal in the workflow, which a program would take as it is.
if (!process.env["SNOWBLOCKS_RELEASE_KEY"]) delete process.env["SNOWBLOCKS_RELEASE_KEY"];

const list = JSON.parse(readFileSync(path.join(output, "versions.json"), "utf8")) as List;
const [release] = list.versions;
assert(release, "Run just release-files first");
const { version } = release;
const fileFor = (system: SystemName, part: Entry["part"]) => {
  const file = release.files.find((one) => one.system === system && one.part === part);
  assert(file, `There is no package for ${system}. Run just release-files ${system}`);
  return file;
};

/** Every file and link in the home folder, with what is in it. */
const home = `cd "$HOME" && find . \\( -type f -o -type l \\) | sort | while read -r file; do
  echo "$file $(readlink "$file") $(cksum <"$file" 2>/dev/null)"; done; find . -type d | sort`;
/** It says no, says why, and leaves everything as it was. */
async function refused({ machine }: Place, script: string, why: RegExp) {
  const before = await done(machine, home);
  const { status, output: said } = await machine.run(script);
  assert.equal(status, 1, `${machine.name} did not refuse: ${said}`);
  assert.match(said, why, machine.name);
  assert.equal(await done(machine, home), before, `${machine.name}: something changed`);
}

async function nothingForThisSystem(place: Place) {
  const { machine, from } = place;
  const fake = (kernel: string, processor: string) =>
    `mkdir -p ${machine.work}/fake && cat >${machine.work}/fake/uname <<'END'
#!/bin/sh
case "$1" in -s) echo ${kernel} ;; -m) echo ${processor} ;; esac
END
printf '#!/bin/sh\\nexit 1\\n' >${machine.work}/fake/sysctl
chmod +x ${machine.work}/fake/*; PATH=${machine.work}/fake:$PATH; ${line(from, "good")}`;
  await refused(place, fake("Linux", "riscv64"), /no Snowblocks for this system \(linux-riscv64\)/);
  await refused(
    place,
    fake("FreeBSD", "amd64"),
    /no Snowblocks for this system \(FreeBSD-x86_64\)/,
  );
  await refused(place, fake("Darwin", "x86_64"), /no Snowblocks for this system \(macos-x86_64\)/);
}

async function installs(place: Place) {
  const { machine, from } = place;
  await refused(place, line(from, "changed"), /not the file that was released/);

  const before = await done(machine, home);
  const said = await done(machine, line(from, "good"));
  assert.match(said, new RegExp(`Installed snowblocks ${version}`), machine.name);
  assert.match(said, /export PATH="\$HOME\/\.local\/bin:\$PATH"/, "It has to say how to find it");
  assert.match(said, /\.local\/bin\/snowblocks setup$/, "It has to say what is next");
  assert.equal(await done(machine, `${installed} --version`), `snowblocks ${version}`);
  await done(machine, `${installed} --help`);
  const after = await done(machine, home);
  const others = (text: string) =>
    text.split("\n").filter((entry) => !entry.startsWith("./.local"));
  assert.deepEqual(others(after), others(before), `${machine.name}: it changed other files`);
  const folder = `.local/share/snowblocks/versions/${version}`;
  const licenses = await done(machine, `ls ${folder} ${folder}/licenses`);
  assert.match(licenses, /LICENSE[^]*README\.txt[^]*rust\.txt/);

  // Again, now that the shell finds it.
  const again = await done(machine, `PATH="$HOME/.local/bin:$PATH"; ${line(from, "good")}`);
  assert.doesNotMatch(again, /export PATH/);
  assert.match(again, /\n {4}snowblocks setup$/);
  assert.equal(
    await done(machine, home),
    after,
    `${machine.name}: the second run changed something`,
  );

  // Neither a newer one nor what others put there is replaced.
  await done(
    machine,
    `cd .local/share/snowblocks/versions && cp -R ${version} 99.0.0 && ln -sf "$PWD/99.0.0/snowblocks" ~/.local/bin/`,
  );
  await refused(place, line(from, "good"), /99\.0\.0 is installed, which is newer/);
  await done(machine, "ln -sf /bin/ls ~/.local/bin/snowblocks");
  await refused(place, line(from, "good"), /leads to \/bin\/ls/);
  await done(machine, "rm ~/.local/bin/snowblocks && echo mine >~/.local/bin/snowblocks");
  await refused(place, line(from, "good"), /is not from this script/);
  await done(machine, "rm ~/.local/bin/snowblocks");
  // An older one is, and does not stay behind.
  await done(
    machine,
    `cd .local/share/snowblocks/versions && mv 99.0.0 0.0.1 && ln -s "$PWD/0.0.1/snowblocks" ~/.local/bin/`,
  );
  await done(machine, line(from, "good"));
  assert.equal(await done(machine, "ls .local/share/snowblocks/versions"), version);
}

/** Setup starts by itself for a person, and never for a script. */
async function continuesWithSetup({ machine, from }: Place) {
  await done(machine, "rm -rf ~/.local");
  const quiet = await done(machine, line(from, "with-setup"));
  assert.match(quiet, /set up a server on this machine:\n {4}\S+\/snowblocks setup$/, machine.name);
  const { status, output: said } = await machine.terminal(line(from, "with-setup"), [
    ["Which address? ", "crm.example.test"],
  ]);
  assert.equal(status, 0, `${machine.name}: ${said}`);
  assert.match(said, /Which address\? [^]*It will be at crm\.example\.test/, machine.name);
  assert.equal(await done(machine, "ls -A .local/share/snowblocks/versions"), version);
}

const serverPackage = ({ machine, from }: Place) =>
  `${from("good")}/download/v${version}/${fileFor(machine.system, "server").name}`;
/** Everything in the package of the server runs, with nothing else on the machine. */
async function serverRuns(place: Place) {
  const { machine } = place;
  const { unpacked } = fileFor(machine.system, "server");
  const said = await done(
    machine,
    `set -e; cd ${machine.work}; mkdir server
    if command -v curl >/dev/null; then get="curl -fsSLo"; else get="wget -qO"; fi
    $get server.tar.gz ${serverPackage(place)}
    tar -xzf server.tar.gz -C server; cd server
    ls LICENSE licenses/README.txt licenses/rust.txt licenses/web.md licenses/caddy.txt licenses/postgres/postgresql.txt
    cat release.json; caddy/caddy version
    pg=$PWD/postgres/bin; data=${path.dirname(machine.work)}/data; sockets=${machine.work}/s; mkdir $sockets
    [ ${machine.name} = mac ] || data=${machine.work}/data
    for one in $pg/*; do $one --version; done
    $pg/initdb -D $data -U snowblocks -E UTF8 --locale=C --auth-local=trust --auth-host=reject >/dev/null
    $pg/pg_ctl -D $data -l ${machine.work}/log -o "-k $sockets -h '' -c log_min_error_statement=panic" -w start >/dev/null
    server=
    trap 'kill $server 2>/dev/null; wait; $pg/pg_ctl -D $data -m immediate stop >/dev/null' EXIT
    $pg/createdb -h $sockets -U snowblocks snowblocks
    export SNOWBLOCKS_DATABASE_SOCKET=$sockets SNOWBLOCKS_WEB_DIR=$PWD/web SNOWBLOCKS_PORT=${String(port)}
    bin/snowblocks-server >${machine.work}/server.log 2>&1 & server=$!
    look() { if command -v curl >/dev/null; then curl -fsS "$1"; else wget -qO- "$1"; fi; }
    tries=0
    until look http://127.0.0.1:${String(port)}/api/readiness >/dev/null 2>&1; do
      tries=$((tries + 1)); [ $tries -lt 100 ] || { cat ${machine.work}/log; grep -v /api/readiness ${machine.work}/server.log; exit 1; }; sleep 0.2
    done
    look http://127.0.0.1:${String(port)}/ | grep -o '<div id="root">'
    $pg/pg_dump -h $sockets -U snowblocks -Fc snowblocks >copy
    $pg/createdb -h $sockets -U snowblocks again
    $pg/pg_restore -h $sockets -U snowblocks -d again --exit-on-error copy
    echo "copied and restored"`,
  );
  assert.match(said, /<div id="root">[^]*copied and restored$/, machine.name);
  assert.match(said, new RegExp(`"version": "${version}"`));
  const kilobytes = Number(
    /^\d+/.exec(
      await done(machine, `rm ${machine.work}/server/copy; du -sk ${machine.work}/server`),
    )![0],
  );
  // Folders and the way of a disk to count add a little to what the list says.
  const said2 = `${machine.name}: ${String(kilobytes)} KB, and the list says ${String(unpacked)} bytes`;
  assert(Math.abs(kilobytes * 1024 - unpacked) < unpacked * 0.1, said2);
}

/** Neither damaged nor changed on the way, and for the version that it says. */
async function appIsWhole({ machine, from }: Place) {
  const { name } = fileFor(machine.system, "app");
  const said = await done(
    machine,
    `set -e; cd ${machine.work}; mkdir app; curl -fsSL ${from("good")}/download/v${version}/${name} | tar -xzf - -C app
    ls app; cd app/Snowblocks.app/Contents
    codesign --verify --strict --deep ../../Snowblocks.app
    ls Resources/LICENSE Resources/licenses/README.txt Resources/licenses/rust.txt Resources/licenses/web.md
    for key in CFBundleShortVersionString CFBundleIdentifier LSMinimumSystemVersion CFBundleIconFile; do
      plutil -extract $key raw Info.plist
    done; ls Resources/icon.icns`,
  );
  assert.match(said, /^Snowblocks\.app\n/);
  assert.match(
    said,
    new RegExp(`\\n${version}\\nai\\.artheon\\.snowblocks\\n15\\.0\\nicon\\.icns\\n`),
  );
}
/** Unlikely to be taken on the Mac. A container has all its ports for itself. */
const port = 20_000 + (process.pid % 20_000);

/** The programs themselves take only what is in a list that we signed. */
async function programsRefuse(address: string) {
  const build = [
    "build",
    "--locked",
    "--quiet",
    "--package",
    "snowblocks-release",
    "--example",
    "get",
  ];
  execFileSync("cargo", build, { stdio: "inherit" });
  const program = path.resolve("target/debug/examples/get");
  const work = mkdtempSync(path.join(tmpdir(), "snowblocks-get-"));
  const versions = path.join(work, "versions");
  // Not one that blocks, because this process serves the files.
  const get = (place: string, running = version) =>
    say(program, [running, versions], {
      ...process.env,
      SNOWBLOCKS_RELEASES: `${address}/${place}`,
    });
  try {
    const refusals: [string, RegExp, string?][] = [
      ["changed", /not the file that was released/],
      ["changed-list", /signature of the list of versions is not by Snowblocks/],
      ["unsigned", /list of versions is not signed/],
      ["signed-by-another", /signature of the list of versions is not by Snowblocks/],
      ["signed-for-another", /signature of the list of versions is not by Snowblocks/],
      ["good", /older than 99\.0\.0, which runs here/, "99.0.0"],
    ];
    for (const [place, why, running] of refusals) {
      const { status, output: said } = await get(place, running);
      assert.equal(status, 1, `${place} was taken`);
      assert.match(said, why, place);
      const left = existsSync(versions) ? readdirSync(versions) : [];
      assert.deepEqual(left, [], `${place} left something`);
    }
    const { status, output: said } = await get("good");
    assert.equal(status, 0, said);
    assert(readdirSync(said.trim()).includes("release.json"), said);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

const key = process.env["SNOWBLOCKS_RELEASE_KEY"];
/** Nothing that trusts the key for tests may be published. But for that, these files could be. */
function notForPublishing() {
  const trusts = /(is|trusts) the key for tests/;
  const built = new Set(release!.files.map(({ system }) => system));
  const expected = (one: string) =>
    trusts.test(one) ||
    (release!.commit.endsWith("-changed") && /in no commit/.test(one)) ||
    // Which stay in releases/next until somebody prepares the version.
    (!hasNotes(version) && /what is new/.test(one)) ||
    systemNames.some((system) => !built.has(system) && one.endsWith(` for ${system}.`));
  assert.deepEqual(
    problems(output, key || testKey).filter((one) => !expected(one)),
    [],
  );
  // Those that go out trust the real key.
  assert.equal(
    problems(output, key || testKey).some((one) => trusts.test(one)),
    !key,
  );
  const another = Buffer.from(testKey, "base64");
  another[another.length - 1]! ^= 1;
  const said = problems(output, another.toString("base64")).join("\n");
  assert.match(said, /not signed with the release key/);
  assert.match(said, /not built for the release key/);
}

await takeTurn("test-release");
const scratch = mkdtempSync(path.join(tmpdir(), "snowblocks-release-"));
const { bind } = reachable();
const files = await serve(scratch, bind);
const opened: Machine[] = [];
const cleanUp = () => {
  for (const machine of opened.splice(0)) machine.close();
  files.close();
  rmSync(scratch, { recursive: true, force: true });
};
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    cleanUp();
    process.exit(1);
  });

/** What the machine knew, because it is gone once the checks are over. */
const services = `systemctl status --no-pager --full --lines 0 'snowblocks*'
  getent passwd | grep snowblocks; getent group | grep snowblocks
  journalctl --no-pager --output short-precise --lines 80 --unit 'snowblocks*'`;
const servicesOfAMac = `launchctl list | grep snowblocks; dscl . -list /Users UniqueID | grep snowblocks
  cd "/Library/Application Support/Snowblocks" && ls -lR data/web run settings && tail -n 80 logs/*.log`;
type Check = (place: Place) => Promise<void>;
async function on(name: string, what: string, checks: Check[]) {
  const started = performance.now();
  const machine = await open(name, systems[0]);
  opened.push(machine);
  const from = (place: string) => `http://${machine.host}:${String(files.port)}/${place}`;
  try {
    for (const check of checks) await check({ machine, from });
  } catch (error) {
    if (name !== "mac") {
      const { output: said } = await machine.root(name === wholeMac ? servicesOfAMac : services);
      console.error(`${name}, ${what}: its services when it failed\n${said}`);
    }
    throw error;
  }
  opened.splice(opened.indexOf(machine), 1);
  machine.close();
  const seconds = Math.round((performance.now() - started) / 1000);
  console.log(`  ${name}, ${what}: ${String(seconds)}s`);
}
function updating(name: string) {
  if (name === "debian-12")
    return [
      on(name, "an update interrupted", [isEndedAtAnyMoment]),
      on(name, "an update in the app", [updatesInTheApp]),
    ];
  if (name === "debian-13") return [on(name, "an update", [updatesAServer])];
  if (name === "ubuntu-26.04") return [on(name, "an update that stopped", [finishesAnUpdate])];
  return [];
}
/** Each on a clean machine of its own, side by side. */
function onMachine(name: string) {
  if (name === wholeMac) return [on(name, "a server", [runsForTheWholeMac])];
  if (name === withDocker) return [on(name, "Compose", [runsWithCompose])];
  const checks = [nothingForThisSystem, installs, continuesWithSetup, serverRuns];
  if (name === "mac")
    return [
      on(name, "files", [...checks, appIsWhole]),
      on(name, "a server", [runsOnThisMac]),
      on(name, "Tailscale", [servesFromThisMac]),
      ...(hasNext() ? [on(name, "an update", [updatesOnThisMac])] : []),
    ];
  const files = on(name, "files", checks);
  // The two systems that have nothing but wget are also those where somebody types.
  const how = ["debian-13", "ubuntu-26.04"].includes(name) ? "talks" : "asks nobody";
  const all = [
    files,
    on(name, `setup ${how}`, [(place) => setsUp(place, how, serverPackage(place))]),
  ];
  if (name === "debian-12")
    all.push(on(name, "setup interrupted", [survivesInterruptions, takesAProxy, finishesHalves]));
  if (hasNext()) all.push(...updating(name));
  if (name === "ubuntu-24.04") {
    all.push(on(name, "Tailscale", [reachesThroughTailscale]));
    all.push(on(tooOld, "setup", [refusesOldSystem]));
  }
  return all;
}

try {
  console.log(`Snowblocks ${version} at ${release.commit}`);
  notForPublishing();
  await programsRefuse(`http://${bind}:${String(files.port)}`);
  // The checks of a pull request and `just test-release` have one.
  if (!hasNext()) console.log("  No version after this one was built, so no update is tried.");
  const chosen = names.length ? names : machines;
  const results = await Promise.allSettled(chosen.flatMap(onMachine));
  const wrong = results.flatMap((result) =>
    result.status === "rejected" ? [result.reason as Error] : [],
  );
  if (wrong.length)
    throw wrong.length === 1
      ? wrong[0]!
      : new AggregateError(wrong, wrong.map(String).join("\n\n"));
  console.log(
    `Release checks passed on ${chosen.join(", ")}. The script, its refusals, the packages, their licenses, setting up a server and Docker Compose verified.`,
  );
} finally {
  cleanUp();
}
