import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { LEVEL } from "../../packages/api-client/src/index.ts";
import { done, type Place, ruled } from "./on-machine.ts";
import { command, hasATeam, server } from "./server.ts";
import { type Account, until, visit, wayTo } from "./visit.ts";

// Updating a server that people use. Whatever happens on the way, it is one version at the end,
// with everything that people have saved. Setup and `server` made the machine before.

type Reason = { error: string; message: string; next: string };
type Update = {
  stage: string;
  closed: boolean;
  from: string;
  to: string | null;
  began: number;
  copy: string | null;
  problem: Reason | null;
};
type Answered = Partial<Reason> & {
  outcome?: string;
  updated: boolean;
  result: string;
  reason?: string;
  from: string;
  to: string | null;
  version: string;
  away_seconds: number | null;
  copy_days: number | null;
  next_command?: string;
};
type Context = Awaited<ReturnType<typeof hasATeam>>["workspace"];

/** A server with people on it, and how to look at it from the machine. */
export type Used = {
  place: Place;
  account: Account;
  cookie: string;
  workspace: Context;
  /** Run it as whoever the server belongs to. */
  rule: (script: string) => Promise<string>;
  /** Its folders, as words for a shell. */
  programs: string;
  data: string;
  settings: string;
  /** Its programs as the account of the database. */
  asDatabase: string;
};

const versions = { old: "", new: "" };

export async function uses(place: Place, account: Account): Promise<Used> {
  const { machine } = place;
  const { cookies, workspace } = await hasATeam(place, account);
  const mac = machine.name === "mac";
  const top = '"$HOME/Library/Application Support/$SNOWBLOCKS_OWN_SERVER"';
  const used: Used = {
    ...{ place, account, cookie: cookies.ines, workspace },
    rule: (script) => (mac ? done(machine, script) : ruled(machine, script)),
    programs: mac ? `${top}/programs` : "/opt/snowblocks",
    data: mac ? `${top}/data` : "/var/lib/snowblocks",
    settings: mac ? `${top}/settings` : "/etc/snowblocks",
    asDatabase: mac ? "" : "runuser -u snowblocks-database --",
  };
  const ids = [];
  for (const name of ["Orchard", "Ledger", "Harbour"]) ids.push(await adds(used, name));
  const { layout } = await blocks(used);
  const arranged = await asks(used, "layout", {
    ...{ workspace, operation_id: randomUUID(), seen: [], version: layout.version },
    layout: {
      entries: [
        { block: ids[2] },
        { folder: { folder_id: randomUUID(), name: "Daily", blocks: [ids[1], ids[0]] } },
      ],
      ...{ off: [], changed: {} },
    },
  });
  assert.equal(arranged.status, 200, arranged.text);
  versions.old = (await now(used)).version;
  const [major, minor] = versions.old.split(".").map(Number);
  versions.new = `${String(major)}.${String(minor! + 1)}.0`;
  return used;
}

const asks = ({ place, cookie, workspace }: Used, what: string, body: object) =>
  visit(place.machine, `/api/workspaces/${String(workspace.workspace_id)}/${what}`, {
    ...{ body, cookie },
  });
const block = ({ workspace }: Used, name: string) => ({
  ...{ workspace, operation_id: randomUUID(), seen: [], name, paint: "teal" },
  destination: `https://${name.toLowerCase()}.fern.example/`,
});
async function adds(used: Used, name: string) {
  const added = await asks(used, "blocks/add", block(used, name));
  assert.equal(added.status, 200, added.text);
  return (added.json() as { block: { block_id: string } }).block.block_id;
}
async function blocks(used: Used) {
  const read = await asks(used, "blocks", { workspace: used.workspace, seen: [] });
  assert.equal(read.status, 200, read.text);
  return read.json() as {
    blocks: { block_id: string; name: string }[];
    layout: { version: number; entries: object[] };
  };
}
/** Accounts, blocks, layouts and all that belongs to them: as people see it, and as it is saved. */
async function everything(used: Used) {
  const tables = "accounts workspaces memberships invitations blocks layouts changes".split(" ");
  const dump = await used.rule(
    `cd /; ${used.asDatabase} ${used.programs}/current/postgres/bin/pg_dump -h ${socket(used)} \\
      -U postgres --data-only --inserts \\
      ${tables.map((table) => `-t ${table}`).join(" ")} snowblocks | grep '^INSERT' | sort`,
  );
  const rows = (table: string) => dump.match(new RegExp(`INTO public\\.${table} `, "g"))?.length;
  assert.deepEqual([rows("accounts"), rows("layouts")], [3, 1], dump);
  assert(rows("blocks")! >= 3, dump);
  return { dump, seen: JSON.stringify(await blocks(used)) };
}
const socket = ({ data, asDatabase }: Used) =>
  asDatabase ? "/run/snowblocks" : data.replace(/data$/, "run");

const read = async ({ rule, settings }: Used) =>
  JSON.parse(await rule(`cat ${settings}/update.json`)) as Update;
const now = async (used: Used) => {
  const release = JSON.parse(await used.rule(`cat ${used.programs}/current/release.json`)) as {
    version: string;
  };
  return release;
};

const line = ({ place }: Used, from: string) =>
  `SNOWBLOCKS_RELEASES=${place.from(from)} ${command("update")}`;
/** What a script reads. */
async function update(used: Used, from: string, code: number) {
  const { status, output } = await used.place.machine.run(line(used, from), "script");
  const said = `${used.place.machine.name}: server update from ${from}\n${output}`;
  assert.equal(status, code, said);
  const json = output.slice(output.search(/^\{/m));
  assert(json.startsWith("{"), said);
  return { said, ...(JSON.parse(json) as Answered) };
}

/** It is one whole version, open to everybody, and nothing half is left. */
async function isWhole(used: Used, version: string, copies: number) {
  const { place, rule, programs, data } = used;
  const { said } = await server(place, "status");
  assert.match(said, new RegExp(`"version": "${version.replaceAll(".", "\\.")}"`));
  const links = await rule(`cd ${programs}; readlink current updater; ls -A versions ${programs}`);
  const at = `versions/${version}`;
  assert.deepEqual(links.split("\n").slice(0, 2), [at, at], links);
  assert.doesNotMatch(links, /^\.|\.(new|old|download)/m);
  if (version === versions.old) assert(!links.includes(versions.new), links);
  const kept = (await rule(`ls -A ${data}`)).split("\n");
  const others = kept.filter((name) => !name.startsWith("postgres.before-"));
  assert.deepEqual(others, ["postgres", "requests", "web"], "Something half is left");
  assert.equal(kept.length - others.length, copies, kept.join());
  assert.equal(await rule(`ls -A ${data}/requests ${used.settings}/requests | grep -v : ; :`), "");
  const { closed } = await read(used);
  assert.equal(closed, false);
}

const pids = (used: Used) =>
  used.rule(
    used.asDatabase
      ? "systemctl show -P MainPID snowblocks snowblocks-database snowblocks-web"
      : `launchctl list | grep "$SNOWBLOCKS_OWN_SERVER" | grep 'snowblocks$\\|database$'`,
  );

/** The new version is not taken, and nobody notices anything. */
export async function refusesWhatIsWrong(used: Used) {
  const before = await everything(used);
  const running = await pids(used);
  const all: [string, string, RegExp][] = [
    ["update-changed", "release_refused", /not the file that was released/],
    ["update-changed-list", "release_refused", /signature of the list of versions is not by/],
    ["update-unsigned", "release_refused", /list of versions is not signed/],
    ["update-signed-by-another", "release_refused", /signature of the list/],
    ["update-signed-for-another", "release_refused", /signature of the list/],
    ["older", "release_refused", /older than \S+, which runs here/],
    ["nothing", "no_releases", /Nothing answered/],
  ];
  for (const [from, reason, why] of all) {
    const answer = await update(used, from, 2);
    const { outcome, error, result, updated, version } = answer;
    assert.deepEqual([outcome, error, result], ["not_run", "not_updated", "failed"], answer.said);
    assert.deepEqual([answer.reason, updated, version], [reason, false, versions.old], answer.said);
    assert.match(answer.message!, why, answer.said);
    assert.equal(answer.away_seconds, null);
    await isWhole(used, versions.old, 0);
  }
  const current = await update(used, "good", 0);
  assert.deepEqual([current.result, current.updated], ["current", false], current.said);
  assert.equal(await pids(used), running, "It restarted what ran");
  assert.deepEqual(await everything(used), before);
}

/** Decide what the change of the database does. Only the database itself can say it. */
async function lets(used: Used, settings: { fails?: string; seconds?: number }) {
  const { place, rule, programs, data, asDatabase } = used;
  await server(place, "stop");
  for (const [name, value] of Object.entries(settings))
    await rule(
      `cd /; echo "ALTER DATABASE snowblocks SET snowblocks.test_${name} = '${String(value)}'" |
        ${asDatabase} ${programs}/current/postgres/bin/postgres --single -D ${data}/postgres postgres`,
    );
  await server(place, "start");
}

/** People were away for a moment, and then everything is as it was. */
async function comesBack(used: Used, from: string, reason: string, why: RegExp) {
  const before = await everything(used);
  const answer = await update(used, from, 1);
  const { outcome, error, result, version } = answer;
  assert.deepEqual([outcome, error, result], ["wrong", "returned", "returned"], answer.said);
  assert.deepEqual([answer.reason, version], [reason, versions.old], answer.said);
  assert.match(answer.message!, why, answer.said);
  assert.match(answer.next!, /runs again, with all data from before/);
  assert(answer.away_seconds! > 0 && answer.away_seconds! < 60, answer.said);
  await isWhole(used, versions.old, 0);
  assert.deepEqual(await everything(used), before);
}
export async function returnsToTheOldVersion(used: Used) {
  await comesBack(used, "update-broken", "no_answer", /does not answer/);
  await lets(used, { fails: "yes" });
  await comesBack(used, "update", "needs_attention", /database/);
  await lets(used, { fails: "no" });
}

/** People who ask at the same moment get the same one. Nobody can use the server meanwhile. */
export async function updates(used: Used) {
  const { place, rule, data } = used;
  const { machine } = place;
  await lets(used, { seconds: 4 });
  const before = await everything(used);
  const asked = Promise.all([update(used, "update", 0), update(used, "update", 0)]);
  // Whatever fails first is what matters.
  asked.catch(() => {});
  await rule(until(`grep -q '"stage": "starting"' ${used.settings}/update.json`));
  await delay(1500);
  const { status: ready, text } = await visit(machine, "/api/readiness");
  assert.equal(ready, 503, text);
  assert.match(text, /"status":"updating"/);
  const refused = await asks(used, "blocks/add", block(used, "Lost"));
  assert.equal(refused.status, 503, refused.text);
  assert.equal(refused.json()["error"], "unavailable");
  assert.match((await visit(machine, "/")).text, /<div id="root">/);
  const status = await server(place, "status", { code: 1 });
  assert.equal(status.error, "updating", status.said);
  for (const words of ["start", "stop", "restart", "autostart off", "setup-code"]) {
    const no = await machine.run(command(words), "script");
    assert.notEqual(no.status, 0, no.output);
    assert.match(no.output, /"error": "(updating|setup_runs)"/, words);
  }

  const answers = await asked;
  for (const { updated, from, to, version, away_seconds, copy_days, said } of answers) {
    assert.deepEqual([updated, from, to], [true, versions.old, versions.new], said);
    assert.deepEqual([version, copy_days], [versions.new, 14], said);
    assert(away_seconds! >= 4 && away_seconds! < 60, said);
  }
  assert.deepEqual({ ...answers[0], said: "" }, { ...answers[1], said: "" });
  await isWhole(used, versions.new, 1);
  assert.deepEqual(await everything(used), before);
  assert.equal(
    await rule(`ls -d ${data}/postgres.before-${versions.old}-* | wc -l | tr -d ' '`),
    "1",
  );

  const again = await update(used, "update", 0);
  assert.deepEqual([again.updated, again.version], [false, versions.new], again.said);
  const older = await update(used, "good", 2);
  assert.match(older.message!, /older than/, older.said);
  await isWhole(used, versions.new, 1);
}

/** Nothing that the server can write says more than that somebody asked. */
export async function ignoresWhatIsAsked(used: Used) {
  const { machine } = used.place;
  const before = await everything(used);
  // From now on the releases are where nothing is newer. A request cannot change that.
  await update(used, "good", 0);
  const running = await pids(used);
  const wish = JSON.stringify({
    ...{ version: "99.0.0", to: "99.0.0", address: used.place.from("update"), stage: "opening" },
    ...{ command: "touch /root/was-here", releases: used.place.from("update") },
  });
  const asks: [string, string][] = [
    [
      "a wish",
      `echo '${wish}' >wish; echo '${wish}' >update.json; echo '$(touch /root/was-here)' >x`,
    ],
    ["names", "touch -- '-rf' '$(touch was-here)' 'two\nlines' ' ' '*' .hidden"],
    [
      "links",
      `ln -s /etc/passwd one; ln -s /var/lib/snowblocks/postgres two; ln -s . three
      ln -s /etc/snowblocks/update.json update; mkdir four; ln -s /etc four/etc; ln -s / four/all`,
    ],
    ["no files", "mkfifo pipe; mkdir closed; touch closed/x; chmod 000 closed"],
    ["depth", "n=0; while [ $n -lt 3000 ]; do mkdir d && cd d || exit 1; n=$((n + 1)); done"],
  ];
  const file = "/etc/snowblocks/update.json";
  for (const [what, script] of asks) {
    const { began } = await read(used);
    await delay(1000);
    // As the server itself, with all that its unit keeps from it.
    await ruled(
      machine,
      `cat >/run/ask <<'END'
${script}
END
      chmod 644 /run/ask; nsenter --mount --target "$(systemctl show -P MainPID snowblocks)" -- \
        runuser -u snowblocks -- sh -c 'cd /var/lib/snowblocks/requests && . /run/ask'
      ${until(`{ ! grep -q '"began": ${String(began)}' ${file} && [ -z "$(ls -A /var/lib/snowblocks/requests)" ]; }`)}`,
    );
    const { stage, to, from } = await read(used);
    assert.deepEqual([stage, from, to], ["current", versions.old, null], what);
  }
  await ruled(machine, "[ ! -e /root/was-here ]; grep -q root /etc/passwd");
  // The server can ask, and change nothing of what is done about it.
  for (const denied of [`echo {} >${file}`, "touch /etc/snowblocks/requests/x", "touch /opt/x"]) {
    const { status } = await machine.root(
      `nsenter --mount --target "$(systemctl show -P MainPID snowblocks)" -- \
        runuser -u snowblocks -- sh -c '${denied}' 2>&1`,
    );
    assert.notEqual(status, 0, denied);
  }
  assert.equal(await pids(used), running, "It restarted what ran");
  await isWhole(used, versions.old, 0);
  assert.deepEqual(await everything(used), before);
}

/** The database is on a small disk of its own for a while. */
export async function needsSpace(used: Used) {
  const { place, rule } = used;
  const small = (size: string) => rule(`mount -o remount,size=${size} /var/lib/snowblocks`);
  await server(place, "stop");
  await rule(`cp -a /var/lib/snowblocks /root/aside
    mount -t tmpfs -o size=2g,mode=755 tmpfs /var/lib/snowblocks
    cp -a /root/aside/. /var/lib/snowblocks/`);
  await server(place, "start");
  const before = await everything(used);
  const running = await pids(used);
  await small("300m");
  const answer = await update(used, "update", 2);
  assert.deepEqual([answer.result, answer.reason], ["failed", "too_little_space"], answer.said);
  assert.match(
    answer.message!,
    /needs \d+ MB of free space, and \/var\/lib\/snowblocks has \d+ MB/,
  );
  assert.equal(await pids(used), running, "It restarted what ran");
  await isWhole(used, versions.old, 0);

  // It was enough when it looked, and somebody else took it since.
  await small("2g");
  const asked = update(used, "update", 1);
  asked.catch(() => {});
  await rule(`${until('grep -q "stopping" /etc/snowblocks/update.json').replace("sleep 0.2", ":").replace("150", "100000")}
    used=$(du -sm /var/lib/snowblocks | cut -f1)
    mount -o remount,size=$((used + 8))m /var/lib/snowblocks`);
  const full = await asked;
  assert.deepEqual([full.result, full.version], ["returned", versions.old], full.said);
  assert.match(full.message!, /No space left on device/, full.said);
  await small("2g");
  await isWhole(used, versions.old, 0);
  assert.deepEqual(await everything(used), before);

  // One that is somewhere else could not be put back.
  await server(place, "stop");
  await rule(`mkdir /srv/elsewhere; mv /var/lib/snowblocks/postgres/pg_wal /srv/elsewhere/
    chown snowblocks-database /srv/elsewhere
    ln -s /srv/elsewhere/pg_wal /var/lib/snowblocks/postgres/pg_wal`);
  const elsewhere = await update(used, "update", 2);
  assert.deepEqual([elsewhere.result, elsewhere.reason], ["failed", "database_elsewhere"]);
  await rule(`rm /var/lib/snowblocks/postgres/pg_wal
    mv /srv/elsewhere/pg_wal /var/lib/snowblocks/postgres/; rmdir /srv/elsewhere
    rm -r /root/aside; cp -a /var/lib/snowblocks /root/aside; umount /var/lib/snowblocks
    rm -r /var/lib/snowblocks; mv /root/aside /var/lib/snowblocks`);
  await server(place, "start");
  await isWhole(used, versions.old, 0);
  assert.deepEqual(await everything(used), before);
}

const day = 24 * 60 * 60;
/** Two copies stay, and none for longer than two weeks. It looks every day. */
export async function forgetsOldCopies(used: Used) {
  const { rule, data } = used;
  const own = (await rule(`ls ${data} | grep before`)).trim();
  const time = Math.floor(Date.now() / 1000);
  const copy = (age: number, version = "0.0.9") =>
    `postgres.before-${version}-${String(time - age)}`;
  const make = (...names: string[]) =>
    rule(`cd ${data}; mkdir ${names.map((name) => `${name} ${name}/base`).join(" ")}`);
  const look = async () => {
    const idle = until(`[ "$(${isIdle(used)})" ]`);
    await rule(`${idle}; ${starts(used)}; ${idle}`);
    return (await rule(`ls ${data} | grep postgres.`)).split("\n").toSorted();
  };
  // Not one with another name, whoever made it.
  await make(copy(day), copy(2 * day), "postgres.before-the-party", "postgres.copying");
  const theirs = "postgres.before-the-party";
  assert.deepEqual(await look(), [own, copy(day), theirs].toSorted());
  await rule(`cd ${data}; mv ${own} aside; rmdir ${copy(day)}/base ${copy(day)}`);
  await make(copy(15 * day), copy(13 * day));
  assert.deepEqual(await look(), [copy(13 * day), theirs].toSorted());
  await rule(`cd ${data}; rm -r ${copy(13 * day)} ${theirs}; mv aside ${own}`);
}
const label = '"gui/$(id -u)/$SNOWBLOCKS_OWN_SERVER.update"';
/** Let the service look, as it does every day. */
const starts = ({ asDatabase }: Used) =>
  asDatabase ? "systemctl start snowblocks-update" : `launchctl kickstart ${label}`;
/** Says something once the service has nothing to do. */
const isIdle = ({ asDatabase }: Used) =>
  asDatabase
    ? "systemctl show -P ActiveState snowblocks-update | grep inactive"
    : `launchctl print ${label} | grep 'state = not running'`;
const ends = ({ asDatabase }: Used) =>
  asDatabase
    ? "systemctl kill --signal KILL snowblocks-update 2>/dev/null || :"
    : `launchctl kill SIGKILL ${label} 2>/dev/null || :`;

const isOver = ({ settings }: Used) =>
  `grep -q '"stage": "\\(updated\\|returned\\|failed\\|current\\)"' ${settings}/update.json`;

/**
 * What a power cut leaves at each step. Here it is made on purpose, because a random moment meets
 * most of these only now and then. `n` is the folder of the new version, `c` the copy.
 */
type Half = {
  what: string;
  stage: string;
  /** What was done by then. */
  then: string;
  ends: "failed" | "returned" | "updated";
};
const stopped = "systemctl stop snowblocks snowblocks-database";
const copied = 'cp -a $d/postgres "$c"';
/** The new version changed the database, and is stopped again. */
const changed = "touch $d/postgres/only-new";
const led = `ln -sfn versions/${"$new"} $p/current`;
const halves: Half[] = [
  { what: "it looks", stage: "looking", then: "rm -r $n", ends: "failed" },
  {
    ...{ what: "it downloads", stage: "downloading", ends: "failed" },
    then: "mv $n $p/versions/.$new.new; echo half >$p/versions/.$new.download",
  },
  { what: "it has downloaded", stage: "downloading", then: ":", ends: "failed" },
  { what: "everything runs", stage: "stopping", then: ":", ends: "returned" },
  { what: "a part runs", stage: "stopping", then: "systemctl stop snowblocks", ends: "returned" },
  { what: "nothing is copied", stage: "copying", then: stopped, ends: "returned" },
  {
    ...{ what: "a part is copied", stage: "copying", ends: "returned" },
    then: `${stopped}; mkdir $d/postgres.copying; cp -a $d/postgres/base $d/postgres.copying/`,
  },
  { what: "all is copied", stage: "copying", then: `${stopped}; ${copied}`, ends: "returned" },
  {
    ...{ what: "the old one leads", stage: "starting", ends: "returned" },
    then: `${stopped}; ${copied}`,
  },
  {
    ...{ what: "the new one changed something", stage: "starting", ends: "returned" },
    then: `${stopped}; ${copied}; ${led}; ${changed}`,
  },
  {
    ...{ what: "the database is away", stage: "returning", ends: "returned" },
    then: `${stopped}; ${copied}; ${led}; ${changed}; mv $d/postgres $d/postgres.failed`,
  },
  {
    ...{ what: "the database is back", stage: "returning", ends: "returned" },
    then: `${stopped}; cp -a $d/postgres $d/postgres.failed; touch $d/postgres.failed/only-new; ${led}`,
  },
  {
    ...{ what: "the old one leads again", stage: "returning", ends: "returned" },
    then: `${stopped}; mkdir $d/postgres.failed`,
  },
  {
    ...{ what: "neither starts", stage: "stuck", ends: "returned" },
    then: `${stopped}; ${copied}; ${led}; ${changed}`,
  },
];
/** The same from a server that has the new version. The old one would not start with its data. */
const lateHalves: Half[] = [
  { what: "it is well", stage: "opening", then: ":", ends: "updated" },
  { what: "it is well and stopped", stage: "opening", then: stopped, ends: "updated" },
  { what: "everybody is in", stage: "tidying", then: ":", ends: "updated" },
  {
    ...{ what: "the new one leads", stage: "tidying", ends: "updated" },
    then: "ln -sfn versions/$new $p/updater; mkdir $p/versions/0.0.9",
  },
];

const starting = "systemctl start snowblocks-database snowblocks";
const answersAgain = until(
  "/usr/local/lib/get http://127.0.0.1:3001/api/readiness | grep -q claimed",
);

/** All of a server, to come back to it. */
const save = (used: Used, name: string) =>
  used.rule(`systemctl stop snowblocks snowblocks-database; mkdir -p /root/${name}
    for one in /opt /etc /var/lib; do cp -a $one/snowblocks /root/${name}/$(basename $one); done
    ${starting}; ${answersAgain}`);
const bringBack = (used: Used, name: string) =>
  used.rule(`systemctl stop snowblocks-update.path snowblocks-update snowblocks snowblocks-database
    for one in /opt /etc /var/lib; do
      rm -rf $one/snowblocks; cp -a /root/${name}/$(basename $one) $one/snowblocks
    done; systemctl start snowblocks-update.path`);
export async function finishesHalves(used: Used) {
  const { machine } = used.place;
  await gets(used);
  await save(used, "old");
  const old = await everything(used);
  await update(used, "update", 0);
  await save(used, "new");
  for (const [at, half] of [...halves, ...lateHalves].entries()) {
    const late = lateHalves.includes(half);
    await bringBack(used, late ? "new" : "old");
    await used.rule(starting);
    await used.rule(answersAgain);
    const copy = late
      ? await used.rule("ls /var/lib/snowblocks | grep before")
      : `postgres.before-${versions.old}-${String(Math.floor(Date.now() / 1000))}`;
    const closed = !["looking", "downloading", "tidying"].includes(half.stage);
    const journal = {
      ...{ format: 1, stage: half.stage, closed, from: versions.old, to: versions.new },
      ...{ began: 1, closed_at: 2, opened_at: null, problem: null, reachable: false },
      copy: half.stage === "looking" || half.stage === "downloading" ? null : copy,
    };
    const cut = at % 2 === 0;
    const started = await pids(used);
    await used.rule(`set -e; p=/opt/snowblocks; d=/var/lib/snowblocks; new=${versions.new}
      n=$p/versions/$new; c=$d/${copy}; echo '${JSON.stringify(journal)}' >/etc/snowblocks/update.json
      ${late ? "ln -sfn versions/" + versions.old + " $p/updater" : "cp -a /root/new/opt/versions/$new $n"}
      ${half.then}; sync`);
    const what = `${half.stage}: ${half.what}${cut ? ", and the power went" : ""}`;
    try {
      if (cut) await machine.cutPower();
      else await used.rule(starts(used));
      await used.rule(until(isOver(used)));
      await used.rule(answersAgain);
      const { stage, problem } = await read(used);
      assert.equal(stage, half.ends);
      if (half.ends !== "updated") assert.equal(problem?.error, "interrupted");
      if (half.ends === "failed" && !cut)
        assert.equal(await pids(used), started, "It restarted what ran");
      await isWhole(used, late ? versions.new : versions.old, late ? 1 : 0);
      assert.equal(
        await used.rule("find /var/lib/snowblocks/postgres -name only-new"),
        "",
        "It is the database of the new version",
      );
      assert.deepEqual(await everything(used), old);
    } catch (error) {
      throw new Error(`Stopped while ${what}`, { cause: error });
    }
  }
}
/** Something that every machine has, to ask the server without the way of people. */
const gets = ({ rule }: Used) =>
  rule(`printf '#!/bin/sh\nif command -v curl >/dev/null; then exec curl -fsS "$1"; fi
exec wget -qO- "$1"\n' >/usr/local/lib/get; chmod 755 /usr/local/lib/get`);

/** Somebody adds a block again and again, and writes down each one that the server took. */
const writer = (used: Used) => {
  const { origin } = wayTo(used.place.machine);
  const name = '"\'"w$n"\'"';
  const id = '"\'"$(cat /proc/sys/kernel/random/uuid)"\'"';
  const body = JSON.stringify({ ...block(used, "NAME"), operation_id: "ID", destination: origin })
    .replace('"NAME"', name)
    .replace('"ID"', id);
  const headers = [
    ...["content-type: application/json", `origin: ${origin}`, `cookie: ${used.cookie}`],
    ...Object.entries(LEVEL).map(([key, value]) => `${key}: ${value}`),
  ];
  return `n=0; while [ -e /run/writes ]; do n=$((n + 1))
    said=$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 ${headers.map((one) => `-H '${one}'`).join(" ")} \\
      --data '${body}' ${origin}/api/workspaces/${String(used.workspace.workspace_id)}/blocks/add)
    [ "$said" != 200 ] || echo "w$n" >>/run/taken; [ "$said" = 200 ] || echo "$said" >>/run/refused
    sleep 0.05; done`;
};

/**
 * Ended at any moment of the whole way, also twice, and with the power gone. Meanwhile somebody
 * works. What the server took is there at the end, whichever version that is.
 */
export async function survivesInterruptions(used: Used) {
  const { place, rule } = used;
  const { machine } = place;
  await gets(used);
  await save(used, "whole");
  const old = await everything(used);
  // From now on the service knows where the new version is.
  await update(used, "update", 0);
  await bringBack(used, "whole");
  await rule(`${starting}; ${answersAgain}`);
  const results: Record<string, number> = {};
  const seconds = (within: number) => (Math.random() * within).toFixed(2);
  let takes = 0;
  const end = performance.now() + 75_000;
  for (let time = 0; time < 6 || performance.now() < end; time++) {
    const cut = time % 3 === 2;
    await rule("rm -f /run/taken /run/refused; touch /run/writes /run/taken /run/refused");
    const writes = machine.root(writer(used));
    const started = performance.now();
    await rule("touch /etc/snowblocks/requests/x");
    // The first one shows how long it takes.
    const moments = time ? [seconds(takes), ...(time % 3 ? [] : [seconds(3)])] : [];
    for (const moment of moments) {
      await delay(Number(moment) * 1000);
      if (!cut) await rule(ends(used));
    }
    let taken = "";
    if (cut) {
      taken = await rule("cat /run/taken");
      await machine.cutPower();
    }
    await rule(until(isOver(used)));
    if (!time) takes = (performance.now() - started) / 1000;
    await rule(answersAgain);
    await delay(300);
    if (!cut) {
      await rule("rm /run/writes");
      await writes;
      taken = await rule("cat /run/taken");
    }
    const { stage, copy } = await read(used);
    const what = `${String(time)}: ${cut ? "power" : "ended"} after ${moments.join(" and ")}s of ${takes.toFixed(1)}s, ${stage}`;
    results[stage] = (results[stage] ?? 0) + 1;
    try {
      const updated = stage === "updated";
      await isWhole(used, updated ? versions.new : versions.old, updated ? 1 : 0);
      const { blocks: there } = await blocks(used);
      const names = new Set(there.map(({ name }) => name));
      const lost = taken.split("\n").filter((name) => name && !names.has(name));
      assert.deepEqual(lost, [], "People lost what they had saved");
      assert(taken.includes("w1"), "Nobody wrote anything");
      if (updated) await rule(`[ -e /var/lib/snowblocks/${copy!}/PG_VERSION ]`);
      await adds(used, "After");
    } catch (error) {
      throw new Error(what, { cause: error });
    }
    await bringBack(used, "whole");
    await rule(`${starting}; ${answersAgain}`);
  }
  assert.deepEqual(await everything(used), old);
  assert(results["updated"]! >= 2 && (results["returned"] ?? 0) >= 1, JSON.stringify(results));
}

/**
 * Removing a server whose update stopped in the middle keeps the data that people saw last. As
 * long as somebody works on it, it has to wait.
 */
export async function isRemovedHalfway(used: Used) {
  const { place, rule } = used;
  await lets(used, { seconds: 30 });
  const inode = await rule("stat -c %i /var/lib/snowblocks/postgres/PG_VERSION");
  await rule("touch /etc/snowblocks/requests/x");
  await rule(until("grep -q starting /etc/snowblocks/update.json"));
  await delay(1000);
  const { copy } = await read(used);
  const copied = await rule(`stat -c %i /var/lib/snowblocks/${copy!}/PG_VERSION`);
  assert.notEqual(copied, inode);
  const busy = await place.machine.run(command("uninstall --yes"), "script");
  assert.match(busy.output, /"error": "setup_runs"/, busy.output);
  await rule("systemctl stop snowblocks-update");
  const gone = await place.machine.run(command("uninstall --yes"), "script");
  assert.equal(gone.status, 0, gone.output);
  const left = "ls /var/lib/snowblocks; stat -c %i /var/lib/snowblocks/postgres/PG_VERSION";
  assert.equal(await rule(left), `postgres\nweb\n${copied}`);
  const units =
    "systemctl list-unit-files --no-legend 'snowblocks*'; ls -d /opt/snowblocks /etc/snowblocks 2>/dev/null; :";
  assert.equal(await rule(units), "");
}
