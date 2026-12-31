import assert from "node:assert/strict";

import { readPasted } from "../../apps/web/src/lib/invitation.ts";
import { address, connect } from "./internet.ts";
import { type Answer, type Machine, type User, tooOld } from "./machine.ts";
import { done, installed, line, type Place, ruled } from "./on-machine.ts";
import {
  givesAnotherLink,
  hasNeighbours,
  hasNoServer,
  hasNoWebServer,
  look,
  looksAfter,
  removesHalves,
} from "./server.ts";
import { type Account, origin, password, shown, signIn, until, visit, wayTo } from "./visit.ts";

// Setting up a server, as its owner does it in a terminal and as a script does it. What needs an
// administrator runs only in the containers of this suite, never on the computer that runs it.

export const setup = (from: Place["from"], options: string) =>
  `SNOWBLOCKS_RELEASES=${from("good")} ${installed} setup ${options}`;

type Answered = {
  outcome?: string;
  error?: string;
  message: string;
  next: string;
  next_command?: string;
  address?: string;
  link?: string;
  link_minutes?: number;
  reachable?: boolean;
  tailscale_starts_after_login?: boolean;
};
/** What a script reads. */
export async function answers({ machine, from }: Place, options: string, user: User = "script") {
  const { status, output } = await machine.run(setup(from, options), user);
  // What it says while it works is on the other output, before the answer.
  const json = output.slice(output.search(/^\{/m));
  assert(json.startsWith("{"), `${machine.name}: setup ${options}\n${output}`);
  return { status, said: output, ...(JSON.parse(json) as Answered) };
}
export async function works(place: Place, options: string) {
  const answer = await answers(place, options);
  assert.equal(answer.status, 0, `${place.machine.name}: setup ${options}\n${answer.said}`);
  return answer;
}

/** All that setup could change. The time of a folder tells of what came and went in it. */
const onLinux = `{ find /etc /opt /var/lib /usr/local -xdev -printf '%p %u %m %s %T@\\n'; ls /run; } |
  grep -v '^/var/lib/systemd\\|^/etc/ld.so.cache\\|^/run' | sort | cksum`;
const onAMac = `{ find "$HOME" -exec stat -f '%N %u %p %m %z' {} +; launchctl list | grep -c "$SNOWBLOCKS_OWN_SERVER"; } |
  sort | cksum`;
const system = (machine: Machine) =>
  machine.name === "mac" ? done(machine, onAMac) : ruled(machine, onLinux);
/** It says why, before it changes anything. */
export async function refuses(
  place: Place,
  options: string,
  error: string,
  why: RegExp,
  user?: User,
) {
  const { machine } = place;
  const before = await system(machine);
  const answer = await answers(place, options, user);
  const said = `${machine.name}: setup ${options}\n${answer.said}`;
  assert.deepEqual([answer.status, answer.outcome, answer.error], [2, "not_run", error], said);
  assert.match(`${answer.message} ${answer.next} ${answer.next_command ?? ""}`, why, said);
  assert.equal(await system(machine), before, `${said}\nsomething changed`);
}

/** As long as this is wrong with the machine. */
async function whileThere(machine: Machine, wrong: string, right: string, check: () => unknown) {
  await ruled(machine, wrong);
  try {
    await check();
  } finally {
    await ruled(machine, right);
  }
}

export async function refusesFirst(place: Place) {
  const { machine } = place;
  const local = "--connect local --yes";
  await refuses(place, "", "missing_option", /--connect direct$/);
  await refuses(place, "--connect local", "not_confirmed", /as system services\. .* add --yes/);
  // Somebody who is not the owner, and the owner where nobody can type a password.
  for (const user of ["person", "owner"] as const)
    await refuses(
      place,
      local,
      "needs_administrator",
      /sudo \S+ setup --connect local --port 3001 --yes/,
      user,
    );
  await refuses(place, "--connect direct --ip 10.0.0.5 --yes", "no_public_address", /10\.0\.0\.5/);

  // Nobody here can sign this list for programs that trust the release key.
  if (!process.env["SNOWBLOCKS_RELEASE_KEY"]) {
    const newer = { ...place, from: () => place.from("newer") };
    await refuses(newer, local, "newer_version", /99\.0\.0 is out/);
  }
  const nowhere = { ...place, from: () => "http://127.0.0.1:1" };
  await refuses(nowhere, local, "no_releases", /can open github\.com/);

  const listen = (port: number) => `systemd-run --quiet --unit taken -- openssl s_server \\
      -accept ${String(port)} -cert /usr/local/lib/internet/tls.crt -key /usr/local/lib/internet/tls.key
    until ss -Hltn "sport = :${String(port)}" | grep -q .; do sleep 0.1; done`;
  const direct = `--connect direct --ip ${address} --yes`;
  for (const [port, options, wayOut] of [
    [3001, local, "--port 3080"],
    [443, direct, "--proxy"],
  ] as const)
    await whileThere(machine, listen(port), "systemctl stop taken", () =>
      refuses(place, options, "port_in_use", new RegExp(`Port ${String(port)} .*${wayOut}`)),
    );
  await whileThere(machine, "mount -t tmpfs -o size=60m tmpfs /opt", "umount /opt", () =>
    refuses(place, local, "too_little_space", /needs \d+ MB of space, and \/opt has 6\d MB left/),
  );
  await whileThere(
    machine,
    `sed 's/^MemTotal:.*/MemTotal: 250000 kB/' /proc/meminfo >/run/meminfo
      mount --bind /run/meminfo /proc/meminfo`,
    "umount /proc/meminfo; rm /run/meminfo",
    () => refuses(place, local, "too_little_memory", /this machine has 256 MB/),
  );
  for (const [theirs, away, what] of [
    ["mkdir /opt/snowblocks", "rmdir /opt/snowblocks", /\/opt\/snowblocks/],
    ["useradd snowblocks-web", "userdel snowblocks-web", /the account snowblocks-web/],
    ["useradd --system -g daemon snowblocks", "userdel snowblocks", /the account snowblocks\./],
    [
      "groupadd snowblocks-database",
      "groupdel snowblocks-database",
      /the group snowblocks-database/,
    ],
    ["groupadd --system snowblocks", "groupdel snowblocks", /the group snowblocks\./],
  ] as const)
    await whileThere(machine, theirs, away, () =>
      refuses(place, local, "other_installation", what),
    );
}

/** Anybody can try, so it says why, and nothing stays. */
export async function refusesOldSystem(place: Place) {
  assert.equal(place.machine.name, tooOld);
  await done(place.machine, line(place.from, "good"), "script");
  await refuses(place, "--connect local --yes", "system_too_old", /2\.36 .* 2\.35/);
}

export const instanceStatus = async (machine: Machine) =>
  (await visit(machine, "/api/readiness")).json()["status"];

/** The link leads to the first account, once, and opening it is not using it. */
export async function createsTheAccount(machine: Machine, link: string) {
  const { page, link: secret } = readPasted(link) ?? {};
  assert(page === "/setup" && secret?.address === wayTo(machine).origin, link);
  for (let opened = 0; opened < 2; opened++) {
    // As a preview in a chat does it too. What follows the # stays with whoever opens it.
    assert.match((await visit(machine, "/setup")).text, /<div id="root">/);
    assert.equal(await instanceStatus(machine), "setup_required");
  }
  const account = {
    ...{ instance_id: secret.instance, code: secret.secret, password },
    ...{ username: "ines", email: "ines@fern.example" },
  };
  const claim = (body: object) => visit(machine, "/api/claim", { body });
  assert.equal((await claim({ ...account, code: "0".repeat(32) })).status, 403);
  const created = await claim(account);
  assert.equal(created.status, 204, created.text);
  assert.equal(await instanceStatus(machine), "claimed");
  // Setup is closed for the link.
  const again = await claim({ ...account, username: "noor", email: "noor@fern.example" });
  assert(again.status >= 400 && again.status < 500, again.text);
  return { instance_id: secret.instance, username: "ines", password };
}
/** Another user of the same machine, and somebody on the internet, get only what is for all. */
async function keepsOthersOut(machine: Machine) {
  const bin = "/opt/snowblocks/current/postgres/bin";
  const denied = async (script: string, user?: User) => {
    const { status, output } = await machine.run(script, user);
    assert.notEqual(status, 0, `${machine.name}: ${script}\n${output}`);
    assert.match(output, /denied|no response/i, script);
  };
  await denied(`${bin}/pg_isready -h /run/snowblocks`);
  await denied(`${bin}/pg_dump -h /run/snowblocks -U snowblocks snowblocks`);
  await denied("ls /run/snowblocks");
  const data = await ruled(machine, "find /var/lib/snowblocks -mindepth 1 -maxdepth 1");
  assert.match(data, /postgres/);
  assert.equal(await ruled(machine, "stat -c '%U %a' /var/lib/snowblocks/files"), "snowblocks 700");
  for (const folder of data.split("\n")) await denied(`ls ${folder}`);
  await denied("echo 1 >>/etc/snowblocks/setup.json");
  await denied("touch /opt/snowblocks/current/bin/snowblocks-server");
  // Everybody can read the settings and the environment, so no secret may be in them.
  const settings = await done(
    machine,
    "cat /etc/snowblocks/* /etc/systemd/system/snowblocks*; systemctl show 'snowblocks*'",
  );
  assert.doesNotMatch(settings, /setup#|password=|secret/i);
  // Our own accounts are kept apart too: the one of Snowblocks is no administrator of PostgreSQL.
  const as = (user: string, script: string) => machine.root(`runuser -u ${user} -- ${script} 2>&1`);
  const dump = (user: string) => `${bin}/pg_dump -h /run/snowblocks -U ${user} ${user}`;
  assert.match((await as("snowblocks", dump("postgres"))).output, /Peer authentication failed/);
  assert.match((await as("snowblocks-web", dump("snowblocks"))).output, /Permission denied/);
  assert.equal((await as("snowblocks", dump("snowblocks"))).status, 0);
  // Only on the machine itself, and PostgreSQL not even there.
  const ports = await ruled(machine, "ss -Hltnp | grep -v internet");
  const neighbour = await ruled(machine, "systemctl show -P MainPID postgresql");
  const ours = ports
    .split("\n")
    .filter((one) => /snowblocks-|caddy|postgres/.test(one) && !one.includes(`pid=${neighbour},`));
  assert(
    ours.some((one) => /127\.0\.0\.1:3001/.test(one)),
    ports,
  );
  assert(!ours.some((one) => /postgres/.test(one)), ports);
  assert(!ours.some((one) => /[*0]:3001|]:3001/.test(one)), ports);
}

/** What breaks is mended by the same command, and nothing else changes. */
async function repairs(place: Place, ines: Account) {
  const { machine } = place;
  const inode = "stat -c %i /var/lib/snowblocks/postgres";
  const before = await ruled(machine, inode);
  const pids = "systemctl show -P MainPID snowblocks snowblocks-web snowblocks-database";
  const running = await ruled(machine, pids);
  await works(place, "--yes");
  assert.equal(await ruled(machine, pids), running, "It restarted what was right");

  await ruled(
    machine,
    `systemctl stop snowblocks snowblocks-web; rm /etc/systemd/system/snowblocks.service
    rm -r /opt/snowblocks/current/web /run/snowblocks; echo broken >/etc/snowblocks/Caddyfile
    rm /etc/snowblocks/postgres-access.conf; chown root /var/lib/snowblocks/postgres`,
  );
  await works(place, "--yes");
  assert.equal(await ruled(machine, inode), before, "It made another database");
  await signIn(machine, ines);
  // Each version sets up itself, so a program of another one lets the installed one do it.
  const current = "/opt/snowblocks/current";
  await whileThere(
    machine,
    `cd ${current}; mkdir /root/aside; cp -p release.json bin/snowblocks /root/aside/; rm bin/snowblocks
      sed -i 's/"version": "[^"]*"/"version": "0.0.9"/' release.json
      printf '#!/bin/sh\\necho "0.0.9 was asked: $*"\\n' >bin/snowblocks; chmod 755 bin/snowblocks`,
    `cd ${current}; mv /root/aside/release.json .; mv /root/aside/snowblocks bin/; rmdir /root/aside`,
    async () => {
      const said = await done(machine, setup(place.from, "--yes"), "script");
      assert.equal(said, "0.0.9 was asked: setup --yes");
    },
  );
  // What somebody turned off stays off, and runs until the next start.
  await ruled(machine, "systemctl disable --quiet snowblocks-web");
  await works(place, "--yes");
  assert.equal((await machine.root("systemctl is-enabled snowblocks-web")).output, "disabled\n");
  await ruled(machine, "systemctl enable --quiet snowblocks-web");
}

/** The database can be away for a while. */
async function outlivesItsDatabase(machine: Machine) {
  await ruled(machine, "systemctl stop snowblocks-database");
  assert.equal(await instanceStatus(machine), "starting");
  await ruled(machine, "systemctl start snowblocks-database");
  await ruled(
    machine,
    until(
      `[ "$(/usr/local/lib/internet/get http://127.0.0.1:3001/api/readiness | grep -c claimed)" = 1 ]`,
    ),
  );
}

const dialog = `
  How will people connect to this Snowblocks?

  > Directly to this server
    Through Tailscale
    Only from this machine

  Asking checkip.amazonaws.com for the public address of this server…

  This installs Snowblocks, its database and its web server as system services.
  They start by themselves when this server starts.
  Your password is needed once.

  Continue? [Y/n]
PASSWORD
  ✓ Downloaded and checked
  ✓ Database ready
  ✓ Snowblocks is running
  ✓ Reachable at ${origin}

  Open this link to create the first account:

  LINK

  It works once, for 30 minutes.
`;

/** From the line that people copy to the link, in a terminal, by somebody with a password. */
async function talks({ machine, from }: Place) {
  const ask = (answers: Answer[]) => machine.terminal(line(from, "good"), answers, "owner");
  const before = await ruled(machine, "ls /etc/systemd/system /opt");
  const declined = await ask([
    ["Only from this machine", ""],
    ["Continue? [Y/n]", "n"],
  ]);
  assert.match(shown(declined.output), /Continue\? \[Y\/n\] n\n\n {2}✗ Nothing was changed\./);
  assert.equal(await ruled(machine, "ls /etc/systemd/system /opt"), before);

  const { status, output } = await ask([
    ["Only from this machine", ""],
    ["Continue? [Y/n]", ""],
    ["assword", "owner"],
  ]);
  assert.equal(status, 0, output);
  const said = shown(output);
  const link = /https:\S+\/setup#\S+/.exec(said)?.[0];
  assert(link, said);
  const text = said
    .slice(said.indexOf("\n  How will people"))
    .replace(link, "LINK")
    .replace(/(\[Y\/n\])\n[^✓]*\n(?= {2}✓ Downloaded)/, "$1\nPASSWORD\n");
  assert.equal(text.trimEnd(), dialog.trimEnd(), said);
  // For what follows, a script does it, and somebody without rights looks.
  for (const user of ["script", "person"] as const) await done(machine, line(from, "good"), user);
  return link;
}

/** From a clean server to somebody who signs in again after it was off. */
export async function setsUp(
  place: Place,
  how: "talks" | "asks nobody",
  /** Where the package of the server is. */
  server: string,
) {
  const { machine, from } = place;
  // One knows its address, as at most providers, and the other is behind one, as at Amazon.
  await connect(machine, { knows: how === "asks nobody" });
  await hasNeighbours(place, server);
  const before = await look(machine);
  let link: string | undefined;
  if (how === "talks") link = await talks(place);
  else {
    for (const user of ["script", "person", "owner"] as const)
      await done(machine, line(from, "good"), user);
    await hasNoServer(place);
    await refusesFirst(place);
    const answer = await works(place, "--connect direct --yes");
    assert.deepEqual([answer.address, answer.reachable, answer.link_minutes], [origin, true, 30]);
    ({ link } = answer);
  }
  link = await givesAnotherLink(place, link!);
  const ines = await createsTheAccount(machine, link);
  // Also for whoever is administrator of the machine and asks for another.
  const { link: another, address: at } = await works(place, "--yes");
  assert.deepEqual([another, at], [undefined, origin]);
  await keepsOthersOut(machine);
  await repairs(place, ines);
  await outlivesItsDatabase(machine);
  await machine.restart();
  await ruled(
    machine,
    until("/usr/local/lib/internet/get http://127.0.0.1:3001/api/readiness | grep -q claimed"),
  );
  await signIn(machine, ines);
  await looksAfter(place, ines, {
    ...{ before, link, how: how === "talks" ? "typed" : "read" },
    setup: () => works(place, "--connect direct --yes"),
  });
}

/** Killed at any moment, it goes on from there. There is never a second database. */
export async function survivesInterruptions(place: Place) {
  const { machine, from } = place;
  for (const user of ["script", "person"] as const) await done(machine, line(from, "good"), user);
  const data = "/var/lib/snowblocks/postgres";
  const state = `cat ${data}/PG_VERSION 2>/dev/null; stat -c %i ${data} 2>/dev/null;
    cat /opt/snowblocks/current/release.json 2>/dev/null | grep -c version; :`;
  let database: string | undefined;
  let stopped = 0;
  // From a moment to longer than all of it takes.
  for (let tenths = 1; tenths < 60; tenths += 1) {
    const { status } = await machine.root(
      // As after su, which leaves root with the PATH of an ordinary user.
      `cd /home/script; PATH=/usr/bin:/bin; umask 077; SNOWBLOCKS_RELEASES=${from("good")} timeout -s KILL ${String(tenths / 10)} \\
        /home/script/.local/bin/snowblocks setup --connect local --yes --json`,
    );
    // One that is killed while the disk saves is only gone, and lets go, once that is over.
    await ruled(
      machine,
      "[ ! -e /etc/snowblocks/lock ] || flock --timeout 120 /etc/snowblocks/lock true",
    );
    const [version, inode] = (await ruled(machine, state)).split("\n");
    if (inode) {
      assert.equal(version, "17");
      assert.equal(inode, (database ??= inode), "It made a second database");
    }
    if (status === 0) break;
    stopped++;
  }
  assert(stopped > 3, "It was never stopped");
  const { link = "", address: at } = await works(place, "--yes");
  assert.equal(at, "http://127.0.0.1:3001");
  assert(link.startsWith("http://127.0.0.1:3001/setup#"), link);
  const left = await ruled(machine, "ls -A /var/lib/snowblocks /opt/snowblocks/versions");
  assert.doesNotMatch(left, /new|\.part|tmp/, left);
  const { link: next } = await works(place, "--yes");
  assert.equal(readPasted(next!)?.link?.instance, readPasted(link)?.link?.instance);
  assert.notEqual(next, link);
  // Also what was made just before it was stopped starts with the machine.
  const units = "snowblocks snowblocks-database";
  assert.equal(await ruled(machine, `systemctl is-enabled ${units}`), "enabled\nenabled");
  await hasNoWebServer(place);
}

/** The same server behind a proxy that somebody has already. */
export async function takesAProxy(place: Place) {
  const { machine, from } = place;
  const at = "https://crm.example.test";
  const said = await machine.terminal(setup(from, `--proxy ${at} --yes`), [], "script");
  assert.equal(said.status, 0, said.output);
  assert.match(
    shown(said.output),
    /Your proxy has to lead https:\/\/crm\.example\.test [^]*\n {2}http:\/\/127\.0\.0\.1:3001\n[^]*X-Forwarded-For[^]*\n {2}https:\/\/crm\.example\.test\/setup#/,
  );
  assert.match(await ruled(machine, "cat /etc/snowblocks/setup.json"), /crm\.example\.test/);
}

/**
 * What a power cut leaves: one half of something is there and the other is not. Here it is made on
 * purpose, because `survivesInterruptions` meets such a moment only now and then. The next setup
 * makes the other half, and removing the server copes with it too.
 */
export async function finishesHalves(place: Place) {
  const { machine } = place;
  const accounts = ["snowblocks", "snowblocks-database", "snowblocks-web"];
  const groupless = accounts.map((name) => `sed -i '/^${name}:/d' /etc/group /etc/gshadow`);
  const whole = async () => {
    for (const name of accounts) {
      assert.equal(await ruled(machine, `id -gn ${name}`), name);
      assert.match(await ruled(machine, `id -Gn snowblocks`), /snowblocks-database/);
    }
    const running = "systemctl is-active snowblocks snowblocks-database";
    assert.equal(await ruled(machine, running), "active\nactive");
  };
  // The account came first, and its group did not come any more.
  for (const [at, name] of accounts.entries()) {
    await ruled(machine, `systemctl stop snowblocks snowblocks-database; ${groupless[at]!}`);
    // It has a link only from a server that reaches its database.
    assert((await works(place, "--yes")).link, name);
    await whole();
  }
  // Snowblocks did not get into the group of its database.
  await ruled(
    machine,
    "systemctl stop snowblocks; gpasswd --delete snowblocks snowblocks-database",
  );
  await works(place, "--yes");
  await whole();
  // Only the group, and then a group whose number went to somebody else.
  await ruled(machine, "userdel snowblocks-web; groupadd --system snowblocks-web");
  await works(place, "--yes");
  await whole();
  const number = await ruled(machine, "id -g snowblocks-web");
  await ruled(machine, `${groupless[2]!}; groupadd --gid ${number} neighbour`);
  await works(place, "--yes");
  await whole();
  assert.equal(await ruled(machine, "getent group neighbour"), `neighbour:x:${number}:`);

  // The new unit was written, and the service still runs as the old one says.
  const unit = "/etc/systemd/system/snowblocks.service";
  const old = `cp ${unit} /root/unit; sed -i s/UMask=0077/UMask=0027/ ${unit}
    systemctl daemon-reload; systemctl restart snowblocks; sleep 1; mv /root/unit ${unit}; touch ${unit}`;
  const mask = "grep Umask /proc/$(systemctl show -P MainPID snowblocks)/status | cut -f2";
  for (const then of ["", "systemctl daemon-reload"]) {
    await ruled(machine, `${old}; ${then}`);
    assert.equal(await ruled(machine, mask), "0027");
    await works(place, "--yes");
    assert.equal(await ruled(machine, mask), "0077", "The old service still runs");
    assert.equal(await ruled(machine, "systemctl show -P NeedDaemonReload snowblocks"), "no");
  }

  // A service that systemd cannot start says why, and not only where to look.
  const drop = "/etc/systemd/system/snowblocks.service.d";
  const refused = `mkdir ${drop}; printf '[Service]\\nGroup=nobody-here\\n' >${drop}/group.conf`;
  await whileThere(machine, refused, `rm -r ${drop}; systemctl daemon-reload`, async () => {
    const answer = await answers(place, "--yes");
    assert.deepEqual([answer.status, answer.error], [1, "setup_failed"], answer.said);
    assert.match(answer.message, /Starting snowblocks\.service .*status=216\/GROUP/);
    assert.match(answer.next, /^snowblocks server logs says more/);
  });
  await works(place, "--yes");

  await ruled(machine, `${groupless.join("; ")}; sed -i '/^snowblocks:/d' /etc/shadow`);
  await removesHalves(place);
}
