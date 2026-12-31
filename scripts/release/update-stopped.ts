import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { LEVEL } from "../../packages/api-client/src/index.ts";
import { done, line, type Place } from "./on-machine.ts";
import { command, server } from "./server.ts";
import { createsTheAccount, works } from "./setup.ts";
import {
  type Used,
  versions,
  uses,
  block,
  adds,
  blocks,
  everything,
  read,
  asking,
  update,
  isWhole,
  pids,
  lets,
  starts,
  ends,
  isIdle,
  isOver,
} from "./updating.ts";
import { comeBy, until, wayTo } from "./visit.ts";

// An update that is stopped in the middle: at each step on purpose, and at any moment.

/** The database is on a small disk of its own for a while. */
async function needsSpace(used: Used) {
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
    /needs \d+ MB of space, and \/var\/lib\/snowblocks has \d+ MB left/,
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
  /** The power goes, and then the database takes a while. The server of the version that leads
   * waits for it and must not start in between, or it changes the data that was just put back. */
  slow?: true;
  /** It could not go back at first. This looks at what it left and puts right what was wrong. */
  meanwhile?: string;
};
const slow = "/etc/systemd/system/snowblocks-database.service.d";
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
    ...{ what: "the new one changed something", stage: "starting", ends: "returned", slow: true },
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
  {
    // The new version would change the data of the old one, if it led while that is put back.
    ...{ what: "the old one cannot lead", stage: "returning", ends: "returned" },
    then: `${stopped}; ${copied}; ${changed}; rm $p/current; mkdir -p $p/current/something`,
    meanwhile: `[ -e $d/postgres/only-new ]; [ -e $c/PG_VERSION ]; rm -r $p/current; ${led}`,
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
    const cut = half.slow ?? at % 2 === 0;
    const started = await pids(used);
    const names = `set -e; p=/opt/snowblocks; d=/var/lib/snowblocks; new=${versions.new}
      n=$p/versions/$new; c=$d/${copy}`;
    await used.rule(`${names}; echo '${JSON.stringify(journal)}' >/etc/snowblocks/update.json
      ${late ? "ln -sfn versions/" + versions.old + " $p/updater" : "cp -a /root/new/opt/versions/$new $n"}
      ${half.then}; sync`);
    // The time is in whole seconds, and the start from before the cut must not be in the same one.
    if (half.slow)
      await used.rule(`sleep 1; date +%s >/root/cut; mkdir ${slow}; printf '[Service]\\nExecStartPre=/bin/sleep 1\\n' >${slow}/slow.conf
        systemctl daemon-reload`);
    const what = `${half.stage}: ${half.what}${cut ? ", and the power went" : ""}`;
    try {
      if (cut) await machine.cutPower();
      else await used.rule(starts(used));
      if (half.meanwhile) {
        await used.rule(until(`grep -q '"stage": "stuck"' /etc/snowblocks/update.json`));
        await used.rule(until(isIdle(used)));
        await used.rule(`${names}; ${half.meanwhile}; ${starts(used)}`);
      }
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
      if (half.slow) {
        const starts = "journalctl --unit snowblocks --since @$(cat /root/cut) --output cat";
        assert.equal(await used.rule(`${starts} | grep -c '^Started '`), "1", "Another one ran");
        await used.rule(`rm -r ${slow}; systemctl daemon-reload`);
      }
    } catch (error) {
      throw new Error(`Stopped while ${what}`, { cause: error });
    }
  }
}
/** Of a database that is large enough to end it in the middle of the copy. */
async function isEndedWhileItCopies(used: Used) {
  const { rule, data } = used;
  const large = `${data}/postgres/large`;
  await rule(`head -c 600000000 /dev/zero >${large}; chown snowblocks-database ${large}`);
  const before = await everything(used);
  for (const seconds of [0.05, 0.15, 0.25]) {
    const { began } = await read(used);
    await rule(`touch ${used.settings}/requests/x
      until grep -q copying ${used.settings}/update.json; do :; done
      sleep ${String(seconds)}; ${ends(used)}
      ${until(`{ ${isOver(used)} && ! grep -q '"began": ${String(began)}' ${used.settings}/update.json; }`)}`);
    const { stage, problem } = await read(used);
    assert.deepEqual([stage, problem?.error], ["returned", "interrupted"]);
    await isWhole(used, versions.old, 0);
    assert.equal(await rule(`stat -c %s ${large}`), "600000000", "A part of the copy came back");
    assert.deepEqual(await everything(used), before);
  }
  await rule(`rm ${large}`);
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
    [ "$said" != 200 ] || echo "w$n" >>/root/taken; [ "$said" = 200 ] || echo "$said" >>/run/refused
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
  const end = performance.now() + 50_000;
  // By chance each of them can come too late to stop anything, so it goes on until one did.
  const wasStopped = () => !!(results["returned"] ?? results["failed"]);
  const goesOn = (time: number) =>
    time < 6 || performance.now() < end || (!wasStopped() && time < 24);
  for (let time = 0; goesOn(time); time++) {
    const cut = time % 3 === 2;
    await rule("rm -f /root/taken /run/refused; touch /run/writes /root/taken /run/refused");
    const writes = machine.root(writer(used));
    const started = performance.now();
    await rule("touch /etc/snowblocks/requests/x");
    // The first one shows how long it takes.
    const moments = time ? [seconds(takes), ...(time % 3 ? [] : [seconds(3)])] : [];
    if (time % 3 === 1) {
      // Between the moment in which it is well and the one in which that is noted as done.
      moments.splice(0, 1, `it was well and ${seconds(0.1)}`);
      await rule(`until grep -q '"stage": "\\(opening\\|tidying\\|updated\\|failed\\)"' \
        /etc/snowblocks/update.json 2>/dev/null; do :; done
        sleep ${moments[0]!.split(" ").at(-1)!}; ${ends(used, time % 2 === 0)}`);
    } else
      for (const moment of moments) {
        await delay(Number(moment) * 1000);
        if (!cut) await rule(ends(used, time % 2 === 0));
      }
    if (cut) await machine.cutPower();
    await rule(until(isOver(used)));
    if (!time) takes = (performance.now() - started) / 1000;
    await rule(answersAgain);
    await delay(300);
    if (!cut) {
      await rule("rm /run/writes");
      await writes;
    }
    const taken = await rule("cat /root/taken");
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
  console.log(`    It went on after each: ${JSON.stringify(results)}`);
  assert(wasStopped(), "It was never stopped");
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
  assert.equal(await rule(left), `files\npostgres\nweb\n${copied}`);
  const units =
    "systemctl list-unit-files --no-legend 'snowblocks*'; ls -d /opt/snowblocks /etc/snowblocks 2>/dev/null; :";
  assert.equal(await rule(units), "");
}

/** The service is ended at one moment after the other, until an update comes through. */
export async function isEndedAgainAndAgain(used: Used) {
  const { rule } = used;
  const before = await everything(used);
  await update(used, "update-broken", 1);
  const known = ends(used);
  let { began } = await read(used);
  // The same as a request of the server, without an answer to wait for.
  void used.place.machine.run(asking(used, "update"));
  for (let time = 0; time < 12; time++) {
    await delay(700 + time * 400);
    await rule(known);
    await rule(
      until(
        `{ ${isOver(used)} && ! grep -q '"began": ${String(began)}' ${used.settings}/update.json; }`,
      ),
    );
    const over = await read(used);
    ({ began } = over);
    const updated = over.stage === "updated";
    await isWhole(used, updated ? versions.new : versions.old, updated ? 1 : 0);
    assert.deepEqual(await everything(used), before);
    if (updated) return;
    await rule(`touch ${used.settings}/requests/x`);
  }
  assert.fail("It never came through");
}

const alone = async (place: Place) => {
  const { machine, from } = place;
  await done(machine, line(from, "good"), "script");
  const { link, address: origin } = await works(place, "--connect local --yes");
  comeBy(machine, { origin: origin!, through: "", run: machine.root, work: "/run" });
  return uses(place, await createsTheAccount(machine, link!));
};
/** Whatever an update met, it goes on or back. */
export async function finishesAnUpdate(place: Place) {
  const used = await alone(place);
  await needsSpace(used);
  await isEndedWhileItCopies(used);
  await finishesHalves(used);
  await bringBack(used, "old");
  await used.rule(`${starting}; ${answersAgain}`);
  await isRemovedHalfway(used);
}
export const isEndedAtAnyMoment = async (place: Place) => survivesInterruptions(await alone(place));
