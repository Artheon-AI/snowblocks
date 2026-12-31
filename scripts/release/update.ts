import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { addsFile, readsFile } from "./files.ts";
import { connect } from "./internet.ts";
import { listens } from "./mac.ts";
import type { Said } from "./machine.ts";
import { done, line, type Place, ruled } from "./on-machine.ts";
import { command, look, server } from "./server.ts";
import { createsTheAccount, works } from "./setup.ts";
import {
  type Answered,
  type Used,
  versions,
  uses,
  asks,
  block,
  everything,
  read,
  asking,
  update,
  isWhole,
  pids,
  lets,
  label,
  starts,
  isIdle,
  isOver,
} from "./updating.ts";
import {
  meetsAnOlderServer,
  meetsANewerServer,
  staysSignedInOnThisMac,
} from "./update-programs.ts";
import { comeBy, shown, until, visit } from "./visit.ts";
import { isEndedAgainAndAgain } from "./update-stopped.ts";

// Updating a server that people use. Whatever happens on the way, it is one version at the end,
// with everything that people have saved. `update-stopped.ts` ends it in the middle.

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
  // Long enough for everything that is tried meanwhile, also on a slow machine.
  const held = 15;
  await lets(used, { seconds: held });
  const before = await everything(used);
  // One of them is a person who looks at it.
  const looks = used.asDatabase
    ? [machine.terminal(asking(used, "update"), [["assword", "owner"]], "owner")]
    : [machine.terminal(asking(used, "update"))];
  const asked = Promise.all([update(used, "update", 0), update(used, "update", 0), ...looks]);
  // Whatever fails first is what matters.
  asked.catch(() => {});
  await rule(until(`grep -q '"stage": "starting"' ${used.settings}/update.json`));
  await delay(1500);
  const { status: ready, text } = await visit(machine, "/api/readiness");
  assert.equal(ready, 503, text);
  assert.match(text, /"status":"updating"/);
  const refused = await asks(used, "blocks/add", block(used, "Lost"));
  assert.equal(refused.status, 503, refused.text);
  assert.equal(refused.json()["error"], "updating");
  assert.match((await visit(machine, "/")).text, /<div id="root">/);
  const status = await server(place, "status", { code: 1 });
  assert.equal(status.error, "updating", status.said);
  for (const words of ["start", "stop", "restart", "autostart off", "setup-code"]) {
    const no = await machine.run(command(words), "script");
    assert.notEqual(no.status, 0, no.output);
    assert.match(no.output, /"error": "(updating|setup_runs)"/, words);
  }

  const [first, second, person] = (await asked) as unknown as [Answered, Answered, Said];
  const { updated, from, to, version, away_seconds, copy_days } = first;
  assert.deepEqual([updated, from, to], [true, versions.old, versions.new]);
  assert.deepEqual([version, copy_days], [versions.new, 14]);
  assert(away_seconds! >= held && away_seconds! < 60, String(away_seconds));
  assert.deepEqual({ ...first, said: "" }, { ...second, said: "" });
  assert.equal(person.status, 0, person.output);
  assert.equal(
    shown(person.output).slice(shown(person.output).indexOf("  ✓")).trimEnd(),
    `  ✓ Downloaded and checked
  Nobody can use Snowblocks until this is done.
  ✓ Database copied

  ✓ Snowblocks ${versions.new} runs, with all data.

  Nobody could use it for ${String(away_seconds)} seconds.

  A copy of the database from ${versions.old} stays here for 14 days. It is only for
  undoing this update.`,
    person.output,
  );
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

/** Move both parts to copies, leaving no way to serve the original bytes. */
async function movesToACopy(used: Used) {
  const { place, data, rule, cookie, workspace, file } = used;
  const another = await addsFile(place.machine, cookie, workspace);
  await server(place, "stop");
  await rule(`set -e; cd ${data}
    cp -a postgres moved-postgres
    cp -a files moved-files
    mv postgres original-postgres; mv moved-postgres postgres
    mv files original-files; mv moved-files files`);
  await server(place, "start");
  for (const saved of [file, another]) await readsFile(place.machine, cookie, workspace, saved);

  // A way back restores just the database. Wait for startup cleaning to finish,
  // then check even the file that the restored database has never heard of.
  const newer = await addsFile(place.machine, cookie, workspace);
  const files = `${data}/files/${String(workspace.workspace_id)}`;
  await server(place, "stop");
  const unfinished = `${data}/files/.upload-0123456789abcdef0123456789abcdef`;
  await rule(`set -e; touch ${unfinished}
    cd ${data}; mv postgres moved-postgres; mv original-postgres postgres`);
  await server(place, "start");
  await readsFile(place.machine, cookie, workspace, file);
  await rule(until(`[ ! -e ${unfinished} ]`));
  await rule(`grep -Fxq '${newer.content.trim()}' ${files}/*`);
  await rule(`cd ${data} && rm -r moved-postgres original-files`);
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
      ${until(`{ ! grep -q '"began": ${String(began)}' ${file} && [ -z "$(ls -A /var/lib/snowblocks/requests)" ] && ${isOver(used)}; }`)}`,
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
  const looks = async () => {
    const idle = until(`[ "$(${isIdle(used)})" ]`);
    await rule(`${idle}; ${starts(used)}; ${idle}`);
    return (await rule(`ls ${data} | grep postgres.`)).split("\n").toSorted();
  };
  // Not one with another name, whoever made it.
  await make(copy(day), copy(2 * day), "postgres.before-the-party", "postgres.copying");
  const theirs = "postgres.before-the-party";
  assert.deepEqual(await looks(), [own, copy(day), theirs].toSorted());
  await rule(`cd ${data}; mv ${own} aside; rmdir ${copy(day)}/base ${copy(day)}`);
  await make(copy(15 * day), copy(13 * day));
  assert.deepEqual(await looks(), [copy(13 * day), theirs].toSorted());
  await rule(`cd ${data}; rm -r ${copy(13 * day)} ${theirs}; mv aside ${own}`);
}
/** Everything that an update does where people come over the internet, and what is left of it. */
export async function updatesAServer(place: Place) {
  const { machine, from } = place;
  await connect(machine, { knows: true });
  const before = await look(machine);
  for (const user of ["script", "person", "owner"] as const)
    await done(machine, line(from, "good"), user);
  const { link } = await works(place, "--connect direct --yes");
  const used = await uses(place, await createsTheAccount(machine, link!));
  await refusesWhatIsWrong(used);
  await ignoresWhatIsAsked(used);
  await meetsAnOlderServer(used);
  await returnsToTheOldVersion(used);
  await updates(used);
  await meetsANewerServer(used);
  await movesToACopy(used);
  await forgetsOldCopies(used);
  // The copy belongs to the data, so it goes and stays with it.
  await server(place, "uninstall --yes");
  assert.match(
    await ruled(machine, "ls /var/lib/snowblocks"),
    /^files\npostgres\npostgres\.before-\S+\nweb$/,
  );
  await server(place, "uninstall --delete-data --confirm /var/lib/snowblocks");
  assert.deepEqual((await look(machine)).split("\n"), before.split("\n"));
}

/** The same service with launchd, for a server that belongs to whoever runs this suite. */
export async function updatesOnThisMac(place: Place) {
  const { machine, from } = place;
  await done(machine, line(from, "good"));
  const { port, close } = await listens();
  await close();
  const { link, address: origin } = await works(
    place,
    `--connect local --port ${String(port)} --yes`,
  );
  comeBy(machine, { origin: origin!, through: "", run: machine.run, work: machine.work });
  const used = await uses(place, await createsTheAccount(machine, link!));
  const service = await done(machine, `launchctl print ${label}`);
  assert.match(service, /state = not running/);
  await returnsToTheOldVersion(used);
  await isEndedAgainAndAgain(used);
  await staysSignedInOnThisMac(used);
  await movesToACopy(used);
  await forgetsOldCopies(used);
  await server(place, `uninstall --delete-data --confirm 127.0.0.1:${String(port)}`);
  const left = `ls "$HOME/Library/Application Support" "$HOME/Library/LaunchAgents"
    launchctl list | grep "$SNOWBLOCKS_OWN_SERVER"; :`;
  assert.doesNotMatch(await done(machine, left), /snowblocks\.test/);
}
