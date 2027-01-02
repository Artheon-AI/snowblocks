import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import type { AddressInfo } from "node:net";

import { addsFile, readsFile } from "./files.ts";
import type { Machine } from "./machine.ts";
import { hasNext } from "./next.ts";
import { done, line, type Place, ruled } from "./on-machine.ts";
import {
  command,
  givesAnotherLink,
  hasATeam,
  hasNoServer,
  refuses as cannot,
  replacesFolder,
  server,
} from "./server.ts";
import { answers, createsTheAccount, instanceStatus, refuses, works } from "./setup.ts";
import {
  followsTailscale,
  leavesTailscale,
  marksWhatFits,
  namesWhatTailscaleLacks,
  servesThroughTailscale,
  standsIn,
} from "./tailscale.ts";
import { type Account, comeBy, shown, signIn, until } from "./visit.ts";

// A server on this Mac that belongs to whoever runs this suite. It is in a folder of its own, with
// ports and names of its own, and nothing here needs an administrator. A server for the whole
// machine differs in its folders, in the accounts and in when launchd starts it.

const top = '"$HOME/Library/Application Support/$SNOWBLOCKS_OWN_SERVER"';
const agents = '"$HOME/Library/LaunchAgents"';

/** A port that nobody uses. */
export async function listens() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const { port } = listener.address() as AddressInfo;
  return { port, close: () => new Promise((closed) => void listener.close(closed)) };
}

/** Which services run, with the number of each program. */
const pids = (machine: Machine) =>
  done(machine, `launchctl list | grep "$SNOWBLOCKS_OWN_SERVER" | sort -k 3; :`);
/** Files, services and programs of ours. */
const everything = `find "$HOME" | sort; launchctl list | grep "$SNOWBLOCKS_OWN_SERVER"
  ps -Awwo command= | grep "$HOME/Library" | grep -v grep; :`;
const well = async (place: Place) => {
  const answer = await server(place, "status");
  const states = answer.services?.map(({ name, state }) => `${name} ${state}`);
  assert.deepEqual(states, ["database runs", "snowblocks runs"], answer.said);
  return answer;
};

async function repairs(place: Place, again: () => Promise<unknown>) {
  const { machine } = place;
  const running = await pids(machine);
  // For more than a second, because some clocks of the system know only whole ones.
  for (let times = 0; times < 10; times++) {
    await again();
    assert.equal(await pids(machine), running, "It restarted what was right");
  }
  // A setup that was stopped wrote this, and did not come to the start.
  await done(machine, `touch ${top}/settings/postgres-access.conf`);
  await again();
  const now = await pids(machine);
  assert.notEqual(now, running, "What runs does not know its settings");
  await again();
  assert.equal(await pids(machine), now);
  const database = `stat -f %i ${top}/data/postgres`;
  const before = await done(machine, database);
  const wrong = async (state: string, error: string, next: string) => {
    const answer = await server(place, "status", { code: 1 });
    assert(
      answer.services!.some((one) => one.state === state),
      answer.said,
    );
    assert.deepEqual([answer.error, answer.next_command], [error, next], answer.said);
  };
  const label = '"$SNOWBLOCKS_OWN_SERVER';
  const stop = (name: string) =>
    done(machine, `launchctl bootout "gui/$(id -u)/$SNOWBLOCKS_OWN_SERVER.${name}"; sleep 1`);
  for (const name of ["snowblocks", "database"]) {
    await stop(name);
    await wrong("stopped", "stopped", "snowblocks server start");
    await server(place, "start");
    await well(place);
  }
  // The database was still ending, and nobody ended it by force.
  const log = await done(machine, `cat ${top}/logs/database.log`);
  assert.doesNotMatch(log, /not properly shut down|was interrupted/);
  for (const [name, harm, why] of [
    ["database", `rm ${top}/settings/postgres-access.conf`, /postgres-access\.conf/],
    [
      "snowblocks",
      `sed -i '' 's/PORT<.key><string>[0-9]*/PORT<\\/key><string>none/' ${agents}/${label}.snowblocks.plist"`,
      /SNOWBLOCKS_PORT/,
    ],
  ] as const) {
    await done(machine, harm);
    const logs = `snowblocks server logs${name === "snowblocks" ? "" : ` ${name}`}`;
    const restarted = await server(place, "restart", { code: 1 });
    assert.deepEqual([restarted.error, restarted.next_command], ["service_fails", logs]);
    await wrong("failing", "service_fails", logs);
    const log = await server(place, logs.replace("snowblocks server ", ""));
    assert.match(log.lines!.join("\n"), why, log.said);
    await again();
    await well(place);
  }
  await stop("snowblocks");
  await done(
    machine,
    `rm ${agents}/${label}.snowblocks.plist"; rm -r ${top}/programs/current/web ${top}/run`,
  );
  await wrong("missing", "programs_missing", "snowblocks setup");
  await again();
  await well(place);
  assert.equal(await done(machine, database), before, "It made another database");
}

async function stopsAndStarts(place: Place) {
  const { machine } = place;
  const numbers = async () => (await pids(machine)).match(/^\d+/gm) ?? [];
  const running = await numbers();
  assert.equal(running.length, 2);
  await server(place, "start");
  assert.deepEqual(await numbers(), running, "It restarted what ran");
  await server(place, "restart");
  const after = await numbers();
  assert(after.length === 2 && !after.some((pid) => running.includes(pid)), String(after));

  await server(place, "stop");
  const left = await done(machine, 'ps -Awwo command= | grep "$HOME/Library" | grep -v grep; :');
  assert.equal(left, "", "It says that it stopped, and something runs");
  const log = `tail -n 1 ${top}/logs/database.log`;
  assert.match(await done(machine, log), /database system is shut down/);
  await cannot(place, "setup-code", "stopped", "snowblocks server start");
  await server(place, "start");
  await well(place);
}

/**
 * A power cut leaves the files with which PostgreSQL says that it runs. After the next login the
 * number in them can be that of any program of the same person. Only a database that really runs
 * keeps another from starting.
 */
async function survivesAPowerCut(place: Place) {
  const { machine } = place;
  const files = `${top}/data/postgres/postmaster.pid ${top}/run/.s.PGSQL.5432.lock`;
  const kept = `${machine.work}/locks`;
  await done(machine, `mkdir ${kept}; cp ${files} ${kept}/`);
  await server(place, "stop");
  const another = spawn("sleep", ["600"], { stdio: "ignore" });
  try {
    const pid = String(another.pid);
    await done(
      machine,
      `cd ${kept}; sed -i '' "1s/.*/${pid}/" postmaster.pid .s.PGSQL.5432.lock
      cp postmaster.pid ${top}/data/postgres/; cp .s.PGSQL.5432.lock ${top}/run/`,
    );
    await server(place, "start");
    await well(place);
    assert.equal(another.exitCode, null, "It ended a program of somebody else");
  } finally {
    another.kill();
  }

  // Another PostgreSQL has this database, as if somebody had started one by hand.
  await server(place, "stop");
  const run = `-D ${top}/data/postgres -c listen_addresses= -k ${machine.work}`;
  await done(
    machine,
    `cd /; nohup ${top}/programs/current/postgres/bin/postgres ${run} >${machine.work}/second.log 2>&1 &
    ${until(`grep -q "ready to accept" ${machine.work}/second.log`)}`,
  );
  const holder = await done(machine, `head -n 1 ${top}/data/postgres/postmaster.pid`);
  try {
    const refused = await server(place, "start", { code: 1 });
    assert.deepEqual(
      [refused.error, refused.next_command],
      ["service_fails", "snowblocks server logs database"],
      refused.said,
    );
    const pid = `head -n 1 ${top}/data/postgres/postmaster.pid`;
    assert.equal(await done(machine, pid), holder, "Two servers have one database");
  } finally {
    await done(machine, `kill -INT ${holder}; ${until(`! kill -0 ${holder} 2>/dev/null`)}`);
  }
  await server(place, "start");
  await well(place);
}

async function keepsLogs(place: Place) {
  const { machine } = place;
  assert.equal((await server(place, "logs --lines 3")).lines!.length, 3);
  const { lines } = await server(place, "logs database");
  assert.match(lines!.join("\n"), /ready to accept connections/);
  // Launchd does this once in an hour. The program goes on in the same file.
  await done(
    machine,
    `yes "an old line" | head -c 11000000 >>${top}/logs/snowblocks.log
    launchctl kickstart "gui/$(id -u)/$SNOWBLOCKS_OWN_SERVER.logs"
    ${until(`[ "$(stat -f %z ${top}/logs/snowblocks.log)" -lt 1000 ]`)}`,
  );
  await instanceStatus(machine);
  const [last] = (await server(place, "logs --lines 1")).lines!;
  assert.match(last!, /Request completed/);
  await done(machine, `[ "$(stat -f %z ${top}/logs/snowblocks.log.1)" -gt 11000000 ]`);
}

/** Off holds when its person logs in again, also after setup ran, and on brings it back. */
async function startsByItself(place: Place, again: () => Promise<unknown>) {
  const { machine } = place;
  const starts = async (words: string) =>
    (await server(place, `autostart${words}`)).starts_with_machine;
  assert.equal(await starts(""), true);
  await machine.restart();
  await done(machine, until('[ "$(launchctl list | grep -c "$SNOWBLOCKS_OWN_SERVER")" = 4 ]'));
  await server(place, "start");
  await well(place);
  assert.equal(await starts(" off"), false);
  await well(place);
  await done(machine, `rm ${top}/resting/"$SNOWBLOCKS_OWN_SERVER.snowblocks.plist"`);
  await again();
  assert.equal(await starts(""), false, "Setup turned it on");
  await machine.restart();
  const off = await server(place, "status", { code: 1 });
  assert.deepEqual([off.error, off.starts_with_machine], ["stopped", false], off.said);
  assert.equal(await starts(" on"), true);
  await machine.restart();
  await server(place, "start");
  await well(place);
}

async function recovers(place: Place, ines: Account) {
  const input = "copper meadow ladder 31";
  assert.equal((await server(place, "recover ines -", { input })).username, "ines");
  const account = { ...ines, password: input };
  await signIn(place.machine, account);
  return account;
}

/** The programs go and the data stays, until somebody asks for that too. */
async function removes(
  place: Place,
  account: Account,
  port: number,
  before: string,
  team: Awaited<ReturnType<typeof hasATeam>>,
) {
  const { machine } = place;
  const database = `stat -f %i ${top}/data/postgres/PG_VERSION`;
  const inode = await done(machine, database);
  await cannot(place, "uninstall", "not_confirmed", "server uninstall --yes");
  const gone = await server(place, "uninstall --yes");
  assert.deepEqual([gone.data, gone.left], ["kept", []], gone.said);
  assert.deepEqual((await done(machine, `ls ${top}; ls ${top}/data`)).split("\n"), [
    "data",
    "files",
    "postgres",
    "web",
  ]);
  await works(place, `--connect local --port ${String(port)} --yes`);
  assert.equal(await done(machine, database), inode, "It made another database");
  const { cookie } = await signIn(machine, account);
  await readsFile(machine, cookie, team.workspace, team.file);

  await done(machine, `echo mine >${top}/settings/mine.conf`);
  const all = await server(place, `uninstall --delete-data --confirm 127.0.0.1:${String(port)}`);
  const file = await done(machine, `cd ${top}/settings; echo "$PWD/mine.conf"`);
  assert.deepEqual([all.data, all.left], ["none", [file]], all.said);
  await done(machine, `rm -r ${top}`);
  assert.equal(await done(machine, everything), before);
}

/** All that a server does on a Mac, from the line that people copy to a home without it. */
export async function runsOnThisMac(place: Place) {
  const { machine, from } = place;
  await done(machine, line(from, "good"));
  // As on every Mac, with something of somebody else.
  await done(
    machine,
    `mkdir -p ${agents} "$HOME/Library/Application Support"; echo mine >${agents}/notes.txt`,
  );
  const before = await done(machine, everything);
  await hasNoServer(place);

  const taken = await listens();
  const { port } = taken;
  const local = `--connect local --port ${String(port)}`;
  // On a computer that somebody carries around, or that has no Tailscale, nobody else should come.
  await refuses(place, "", "missing_option", /snowblocks setup --connect local$/);
  await refuses(place, `${local} --yes`, "port_in_use", /Port \d+ .*--port/);
  await taken.close();
  await refuses(place, local, "not_confirmed", /add --yes/);
  await done(machine, `mkdir -p ${top}/programs`);
  await refuses(place, `${local} --yes`, "other_installation", /Move it away/);
  await done(machine, `rm -r ${top}`);

  const origin = `http://127.0.0.1:${String(port)}`;
  const { link, address } = await works(place, `${local} --yes`);
  assert.equal(address, origin);
  comeBy(machine, { origin, through: "", run: machine.run, work: machine.work });
  const ines = await createsTheAccount(machine, await givesAnotherLink(place, link!));
  const team = await hasATeam(place, ines);
  await replacesFolder(place, `${top}/data/files`, (script) => done(machine, script), team);
  await well(place);
  const text = await machine.terminal(command("status"));
  assert.match(shown(text.output), new RegExp(`✓ Snowblocks \\S+ runs at ${origin}\\n`));
  // Whoever is elsewhere cannot reach it, and it is of nobody else on the machine.
  const ports = await done(machine, `lsof -nP -iTCP:${String(port)} -sTCP:LISTEN -Fn | grep ^n`);
  assert.equal(ports, `n127.0.0.1:${String(port)}`);
  const modes = `stat -f %Lp ${top}/data/postgres ${top}/data/files ${top}/data/web ${top}/run ${top}/logs/*.log`;
  assert.equal(await done(machine, modes), "700\n700\n700\n750\n600\n600\n600");

  const again = () => works(place, "--yes");
  await repairs(place, again);
  await stopsAndStarts(place);
  await survivesAPowerCut(place);
  await keepsLogs(place);
  await startsByItself(place, again);
  const account = await recovers(place, ines);
  await removes(place, account, port, before, team);
}

/** Accounts, services, folders and programs of a server that belongs to the machine. */
const ofTheMachine = `{ dscl . -list /Users; dscl . -list /Groups; launchctl list
  ls -A /Library/LaunchDaemons "/Library/Application Support"; ps -Axo user=; } | grep -i snowblocks; :`;
/**
 * The same for everybody on the Mac: what only its administrator can do, and what starts before
 * anybody logs in. The rest of what a server does is tried with one that belongs to a person.
 */
export async function runsForTheWholeMac(place: Place) {
  const { machine, from } = place;
  assert.equal(await ruled(machine, ofTheMachine), "", "This Mac has a Snowblocks");
  await done(machine, line(from, "good"));
  await hasNoServer(place);
  const { port, close } = await listens();
  await close();
  const { link, address } = await works(place, `--connect local --port ${String(port)} --yes`);
  comeBy(machine, { origin: address!, through: "", run: machine.run, work: machine.work });
  // Each of these programs is another account, and only its groups let Snowblocks to its database.
  const accounts = async () => {
    const said = await ruled(machine, "ps -Axwwo user= | grep snowblocks | sort -u; :");
    return said.split("\n").map((name) => name.trim());
  };
  assert.deepEqual(await accounts(), ["_snowblocks", "_snowblocks_database"]);
  const account = await createsTheAccount(machine, await givesAnotherLink(place, link!));
  const { cookies, workspace, file } = await hasATeam(place, account);
  await well(place);
  await server(place, "stop");
  assert.deepEqual(await accounts(), [""], "It says that it stopped, and something runs");
  await server(place, "start");
  await well(place);
  if (hasNext()) {
    const set = `SNOWBLOCKS_RELEASES=${from("update")}`;
    const { said } = await server(place, "update", { set });
    assert.match(said, /"updated": true/);
    await well(place);
    await readsFile(machine, cookies.ines, workspace, file);
    await addsFile(machine, cookies.ines, workspace);
  }
  assert.equal(await instanceStatus(machine), "claimed");
  const gone = await server(place, `uninstall --delete-data --confirm 127.0.0.1:${String(port)}`);
  assert.deepEqual([gone.data, gone.left], ["none", []], gone.said);
  assert.equal(await ruled(machine, ofTheMachine), "", "Something of it is left");
  await hasNoServer(place);
}

/** With a stand-in for Tailscale. No device can come this way, so that is tried on Linux. */
export async function servesFromThisMac(place: Place) {
  const { machine, from } = place;
  await done(machine, line(from, "good"));
  const free = await listens();
  await free.close();
  const { port } = free;
  const tailscale = await standsIn(machine);
  await namesWhatTailscaleLacks(place, tailscale, port);
  await marksWhatFits(place, tailscale, port);
  await servesThroughTailscale(place, tailscale, { port, reachable: false });
  await followsTailscale(place, tailscale, port);
  await leavesTailscale(place, tailscale, port);
  assert.equal((await answers(place, "--connect tailscale")).status, 2);
}
