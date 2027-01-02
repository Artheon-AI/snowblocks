import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";

import { readPasted } from "../../apps/web/src/lib/invitation.ts";
import { savesContacts } from "./contacts.ts";
import { addsFile, readsFile } from "./files.ts";
import { address } from "./internet.ts";
import type { Answer, Machine, User } from "./machine.ts";
import { installed, type Place, ruled } from "./on-machine.ts";
import { type Account, password, shown, signIn, until, visit } from "./visit.ts";

// Looking after a server that setup made, and removing it. Like setup, what needs an administrator
// runs only in the containers of this suite, never on the computer that runs it.

type Service = { name: string; state: string; starts_with_machine: boolean };
type Answered = {
  outcome?: string;
  error?: string;
  message: string;
  next: string;
  next_command?: string;
  address?: string;
  link?: string;
  lines?: string[];
  left?: string[];
  left_route?: string | null;
  data?: string;
  username?: string;
  choices?: { name: string }[];
  services?: Service[];
  starts_with_machine?: boolean | null;
  has_account?: boolean;
};
export const command = (words: string) => `${installed} server ${words}`;

/** What a script reads. It names the exit code that it expects. */
export async function server(
  { machine }: Place,
  words: string,
  { code = 0, user = "script" as User, input = "", set = "" } = {},
) {
  const line = `${input && `printf '%s\\n' '${input}' | `}${set} ${command(words)}`;
  const { status, output } = await machine.run(line, user);
  const said = `${machine.name}: server ${words}\n${output}`;
  assert.equal(status, code, said);
  const json = output.slice(output.search(/^\{/m));
  assert(json.startsWith("{"), said);
  return { said, ...(JSON.parse(json) as Answered) };
}
/** It says why, and changes nothing. */
export async function refuses(
  place: Place,
  words: string,
  error: string,
  way: string,
  options: { user?: User; input?: string } = {},
) {
  const answer = await server(place, words, { ...options, code: 2 });
  assert.deepEqual([answer.outcome, answer.error], ["not_run", error], answer.said);
  assert(`${answer.next} ${answer.next_command}`.includes(way), answer.said);
  return answer;
}

const all = [
  ...["status", "start", "stop", "restart", "logs", "autostart", "autostart off", "setup-code"],
  ...[
    "update",
    "go-on-without-files",
    "recover ines -",
    "uninstall --yes",
    "uninstall --delete-data",
  ],
];
/** For anybody, because nobody can do anything about it by becoming an administrator. */
export async function hasNoServer(place: Place) {
  for (const words of all) {
    const user = words === "status" ? "person" : "script";
    await refuses(place, words, "not_set_up", "snowblocks setup", { user });
  }
}

/**
 * What runs beside ours, and files with names like ours. Another PostgreSQL and another Caddy are
 * those of the package, so that they have the same names and even the same content.
 */
export async function hasNeighbours({ machine }: Place, server: string) {
  await ruled(
    machine,
    `set -e; mkdir -p /srv/unpacked /srv/files /etc/caddy /opt/snowblocks-tools
    /usr/local/lib/internet/get ${server} | tar -xz -C /srv/unpacked
    mv /srv/unpacked/postgres /usr/local/lib/postgresql
    mv /srv/unpacked/caddy/caddy /usr/local/bin/caddy; rm -r /srv/unpacked
    useradd --system --user-group postgres; useradd --system --user-group caddy
    useradd --system --user-group snowblocks-backup
    install -d -o postgres -g postgres -m 700 /srv/postgresql
    bin=/usr/local/lib/postgresql/bin
    runuser -u postgres -- $bin/initdb -D /srv/postgresql --auth=trust --locale=C -E UTF8 >/dev/null
    echo "CREATE TABLE neighbour AS SELECT 4711 AS number" |
      runuser -u postgres -- $bin/postgres --single -D /srv/postgresql postgres >/dev/null
    echo hello >/srv/files/hello
    printf ':8080 {\\n\\troot * /srv/files\\n\\tfile_server\\n}\\n' >/etc/caddy/Caddyfile
    echo mine >/opt/snowblocks-tools/run; echo mine >/etc/snowblocks.conf
    cat >/etc/systemd/system/postgresql.service <<END
[Service]
User=postgres
RuntimeDirectory=postgresql
ExecStart=$bin/postgres -D /srv/postgresql -c unix_socket_directories=/run/postgresql
[Install]
WantedBy=multi-user.target
END
    cat >/etc/systemd/system/caddy.service <<END
[Service]
User=caddy
Environment=HOME=/tmp
ExecStart=/usr/local/bin/caddy run --config /etc/caddy/Caddyfile
[Install]
WantedBy=multi-user.target
END
    cat >/etc/systemd/system/snowblocks-backup.service <<END
[Service]
User=snowblocks-backup
ExecStart=/bin/sleep infinity
[Install]
WantedBy=multi-user.target
END
    systemctl enable --quiet --now postgresql caddy snowblocks-backup`,
  );
}
/** They answer with what is theirs. */
const neighbours = `set -e
  /usr/local/lib/postgresql/bin/pg_dump -h /run/postgresql -U postgres postgres | grep -x 4711
  /usr/local/lib/internet/get http://127.0.0.1:8080/hello
  systemctl show -P MainPID postgresql caddy snowblocks-backup`;

/** Everything on the machine that setup or its removal could have to do with. */
const everything = `find /etc /opt /var/lib /usr/local /srv -xdev \\
    -path /srv/postgresql -prune -o -path /var/lib/systemd -prune -o -printf '%p %u %g %m %l\\n' |
  grep -v '^/etc/\\(passwd\\|group\\|shadow\\|gshadow\\|subuid\\|subgid\\)- \\|ca-certificates\\|^/etc/ssl/certs\\|^/etc/\\.pwd' | sort
  getent passwd | sort; getent group | sort; getent shadow | cut -d: -f1 | sort
  systemctl list-unit-files --no-legend --no-pager | grep -v '^\\(internet\\|run-\\)' | sort
  ls /run | grep -i 'snow\\|postgres'; :`;
export const look = (machine: Machine) => ruled(machine, everything);

const names = { database: "The database", snowblocks: "Snowblocks itself", web: "The web server" };
const unit = (name: string) => (name === "snowblocks" ? name : `snowblocks-${name}`);
const states = (answer: Answered) =>
  Object.fromEntries((answer.services ?? []).map(({ name, state }) => [name, state]));
const runs = { database: "runs", snowblocks: "runs", web: "runs" };
type Name = keyof typeof names;

async function isWell(place: Place) {
  const answer = await server(place, "status", { user: "person" });
  assert.deepEqual(states(answer), runs, answer.said);
  assert.deepEqual([answer.address, answer.has_account], [`https://${address}`, true]);
}

/** Whoever may not change the system gets the command for somebody who may. */
async function needsAnAdministrator(place: Place) {
  const before = await ruled(place.machine, "systemctl show -P MainPID 'snowblocks*'");
  for (const words of all.filter((one) => one !== "status" && one !== "autostart"))
    // The owner has a password, and nobody can type it here.
    for (const user of ["person", "owner"] as const) {
      const answer = await refuses(place, words, "needs_administrator", "sudo /", {
        user,
        input: password,
      });
      assert.match(answer.next_command!, new RegExp(`/snowblocks server ${words}`), answer.said);
    }
  assert.equal(await ruled(place.machine, "systemctl show -P MainPID 'snowblocks*'"), before);
}

/** The status names what is stopped, broken or gone, and what it advises helps. */
async function namesWhatIsWrong(place: Place, setup: () => Promise<unknown>) {
  const { machine } = place;
  const wrong = async (name: Name, state: string, error: string, next: string) => {
    const answer = await server(place, "status", { user: "person", code: 1 });
    assert.deepEqual(states(answer), { ...runs, [name]: state }, answer.said);
    assert.deepEqual([answer.outcome, answer.error], ["wrong", error], answer.said);
    assert(answer.message.startsWith(names[name]), answer.said);
    assert.equal(answer.next_command, next, answer.said);
  };
  for (const name of ["database", "snowblocks", "web"] as const) {
    await ruled(machine, `systemctl stop ${unit(name)}`);
    await wrong(name, "stopped", "stopped", "snowblocks server start");
    await server(place, "start");
    await isWell(place);
  }
  const broken = {
    database: ["rm /etc/snowblocks/postgres-access.conf", /postgres-access\.conf/],
    snowblocks: [
      "sed -i 's/SNOWBLOCKS_PORT=3001/SNOWBLOCKS_PORT=none/' /etc/systemd/system/snowblocks.service; systemctl daemon-reload",
      /SNOWBLOCKS_PORT/,
    ],
    web: ["sed -i s/reverse_proxy/nonsense/ /etc/snowblocks/Caddyfile", /nonsense/],
  } as const;
  for (const name of ["database", "snowblocks", "web"] as const) {
    const [harm, why] = broken[name];
    await ruled(machine, harm);
    const logs = `snowblocks server logs${name === "snowblocks" ? "" : ` ${name}`}`;
    // It says so too, and does not wait for two minutes.
    const restarted = await server(place, "restart", { code: 1 });
    assert.deepEqual([restarted.error, restarted.next_command], ["service_fails", logs], name);
    await wrong(name, "failing", "service_fails", logs);
    const log = await server(place, logs.replace("snowblocks server ", ""));
    assert.match(log.lines!.join("\n"), why, log.said);
    await setup();
    await isWell(place);
  }
  await ruled(
    machine,
    "rm /etc/systemd/system/snowblocks-web.service; systemctl stop snowblocks-web",
  );
  await wrong("web", "missing", "service_missing", "snowblocks setup");
  await setup();
  await isWell(place);
}

/** No process of ours, whatever the system says about services. */
const ours =
  "stat -c %U /proc/[0-9]* 2>/dev/null | grep -x 'snowblocks\\|snowblocks-web\\|snowblocks-database' | wc -l";
async function stopsAndStarts(place: Place) {
  const { machine } = place;
  const pids = "systemctl show -P MainPID snowblocks snowblocks-web snowblocks-database";
  const running = await ruled(machine, pids);
  await server(place, "start");
  assert.equal(await ruled(machine, pids), running, "It restarted what ran");
  await server(place, "restart");
  const [before, after] = [running, await ruled(machine, pids)].map((text) => text.split(/\n+/));
  assert(!before!.some((pid) => after!.includes(pid)), `${running}\n${String(after)}`);

  await server(place, "stop");
  assert.equal(await ruled(machine, ours), "0");
  const stopped = await server(place, "status", { code: 1 });
  assert.equal(stopped.message, "Snowblocks is stopped.");
  assert.equal(stopped.next_command, "snowblocks server start");
  await refuses(place, "recover ines -", "stopped", "snowblocks server start", { input: password });
  await refuses(place, "setup-code", "stopped", "snowblocks server start");
  await server(place, "stop");
  await server(place, "start");
  await isWell(place);
}

async function showsLogs(place: Place) {
  const { machine } = place;
  assert.equal((await server(place, "logs --lines 3")).lines!.length, 3);
  const { lines } = await server(place, "logs database");
  assert.match(lines!.join("\n"), /ready to accept connections/);
  const followed = await machine.run(
    `timeout 4 ${command("logs --lines 1 --follow")} & sleep 2
    /usr/local/lib/internet/get http://127.0.0.1:3001/api/health >/dev/null; wait`,
    "script",
  );
  const each = followed.output.trim().split("\n");
  assert(each.length >= 2, followed.output);
  assert.match((JSON.parse(each.at(-1)!) as { line: string }).line, /Request completed/);
}

/** Off holds when the machine starts, also after setup ran again, and on brings it back. */
async function startsWithTheMachine(place: Place, setup: () => Promise<unknown>) {
  const { machine } = place;
  assert.equal((await server(place, "autostart", { user: "person" })).starts_with_machine, true);
  assert.equal((await server(place, "autostart off")).starts_with_machine, false);
  await isWell(place);
  // A service that setup makes again is off like the others.
  await ruled(machine, "rm /etc/systemd/system/snowblocks-web.service");
  await setup();
  assert.equal((await server(place, "autostart")).starts_with_machine, false);
  await machine.restart();
  assert.equal(await ruled(machine, ours), "0");
  await ruled(machine, neighbours);
  const off = await server(place, "status", { code: 1 });
  assert.deepEqual([off.error, off.starts_with_machine], ["stopped", false], off.said);
  assert.equal((await server(place, "autostart on")).starts_with_machine, true);
  assert.equal(await ruled(machine, ours), "0");
  await machine.restart();
  await ruled(machine, until(`[ "$(${ours})" -ge 3 ]`));
  await ruled(
    machine,
    until("/usr/local/lib/internet/get http://127.0.0.1:3001/api/readiness | grep -q claimed"),
  );
}

const secret = () => randomBytes(16).toString("hex");
/** Another administrator, and somebody who is none, each with a session. They have contacts. */
export async function hasATeam({ machine }: Place, ines: Account) {
  const session = await signIn(machine, ines);
  const send = async (path: string, body: object, cookie = session.cookie) => {
    const answer = await visit(machine, path, { body, cookie });
    assert(answer.status >= 200 && answer.status < 300, `${path}\n${answer.text}`);
    return answer;
  };
  const me = (await visit(machine, "/api/readiness", { cookie: session.cookie })).json();
  const actor = { instance_id: ines.instance_id, account_id: me["account_id"] };
  const made = await send("/api/workspaces/create", {
    ...{ actor, creation_id: randomUUID(), name: "Fern", first_setup: true },
  });
  const { workspace_id, membership_id } = made.json();
  const join = async (username: string) => {
    const invitation = secret();
    await send(`/api/workspaces/${String(workspace_id)}/invitations/create`, {
      workspace: { actor, workspace_id, membership_id },
      ...{ operation_id: randomUUID(), secret: invitation, role: "viewer" },
    });
    const joined = await send(
      "/api/invitations/join",
      {
        ...{ instance_id: ines.instance_id, secret: invitation, form: secret(), username },
        ...{ email: `${username}@fern.example`, password: `${password} ${username}` },
      },
      "",
    );
    return joined.cookie;
  };
  const cookies = { noor: await join("noor"), tom: await join("tom") };
  const noor = (await visit(machine, "/api/readiness", { cookie: cookies.noor })).json();
  await send("/api/accounts/administrators", { actor, password, account_id: noor["account_id"] });
  const workspace = { actor, workspace_id, membership_id };
  await savesContacts(machine, session.cookie, workspace);
  const file = await addsFile(machine, session.cookie, workspace);
  return { cookies: { ines: session.cookie, ...cookies }, workspace, file };
}
const signedIn = async (machine: Machine, cookie: string) =>
  (await visit(machine, "/api/readiness", { cookie })).json()["status"] !== "session_ended";
/** Without the times at which somebody was last there. */
const accounts = (name: string) => `runuser -u snowblocks-database -- \\
  /opt/snowblocks/current/postgres/bin/pg_dump -h /run/snowblocks -U postgres --data-only --inserts \\
  -t accounts snowblocks | grep INSERT | grep -v "'${name}'" | sort`;

/** Set aside the contents, as when a disk goes missing, without restarting the server. */
export async function replacesFolder(
  place: Place,
  root: string,
  change: (script: string) => Promise<string>,
  team: Awaited<ReturnType<typeof hasATeam>>,
) {
  const { machine } = place;
  const { workspace, cookies, file } = team;
  const command = "go-on-without-files";
  assert.match((await server(place, command)).message, /already belongs/);
  const at = String(workspace.workspace_id);
  await change(`set -e; cd ${root}; mv .snowblocks ../mark; mv ${at} ../away`);
  assert.match((await server(place, "status")).said, /folder of files is empty/);
  const refused = await server(place, command, { code: 2 });
  assert.match(refused.message, /Missing here: 1/);
  await change(`cd ${root} && test ! -e .snowblocks`);
  const answer = await server(place, command + " --confirm go-on");
  assert.match(answer.message, /Missing here: 1/);
  await addsFile(machine, cookies.ines, workspace);
  await change(
    `set -e; cd ${root}; cmp .snowblocks ../mark; rm ../mark; mv ../away/* ${at}/; rmdir ../away`,
  );
  await readsFile(machine, cookies.ines, workspace, file);
}

/** A small disk exercises available space without filling the machine. */
async function hasNoRoom(place: Place, team: Awaited<ReturnType<typeof hasATeam>>) {
  const { machine } = place;
  const { cookies, workspace, file } = team;
  const data = "/var/lib/snowblocks";
  await server(place, "stop");
  await ruled(
    machine,
    `set -e; cd ${data}
    cp -a files copy
    mount -t tmpfs -o size=32m,mode=0700 tmpfs files
    cp -a copy/. files/
    chown snowblocks:snowblocks files`,
  );
  await server(place, "start");
  assert.match((await server(place, "status")).said, /This server has no room for more files/);
  const sent = await visit(
    machine,
    `/api/workspaces/${String(workspace.workspace_id)}/files/upload`,
    {
      cookie: cookies.ines,
      body: { offer: randomUUID() },
      upload: workspace,
    },
  );
  assert.equal(sent.status, 503, sent.text);
  assert.equal(sent.json()["error"], "no_room");
  await readsFile(machine, cookies.ines, workspace, file);
  await server(place, "stop");
  await ruled(machine, `cd ${data} && diff -r copy files && umount files && rm -r copy`);
  await server(place, "start");
}

/** One of several administrators gets in again, and nobody else notices. */
async function recovers(place: Place, ines: Account, how: "typed" | "read") {
  const { machine } = place;
  const team = await hasATeam(place, ines);
  const { cookies, workspace, file } = team;
  await replacesFolder(
    place,
    "/var/lib/snowblocks/files",
    (script) => ruled(machine, script),
    team,
  );
  if (machine.name === "debian-13") await hasNoRoom(place, team);
  const others = await ruled(machine, accounts("ines"));
  for (const name of ["noor", "tom"]) assert(others.includes(`'${name}'`), others);

  const several = await refuses(place, "recover -", "unclear_person", "Say which one", {
    input: password,
  });
  assert.deepEqual(several.choices, [{ name: "ines" }, { name: "noor" }]);
  await refuses(place, "recover tom -", "not_an_administrator", "Choose one", { input: password });
  await refuses(place, "recover ines", "no_input", "server recover ines - < FILE");
  const easy = await refuses(place, "recover ines -", "not_recovered", "", { input: "too short" });
  assert.match(easy.message, /15–256 characters/);
  // It would be in the log of sudo.
  const told = await refuses(place, "recover ines 'my new password'", "no_input", "dash");
  assert(!JSON.stringify([told.message, told.next, told.next_command]).includes("my new"));
  assert.equal(await ruled(machine, "journalctl --no-pager | grep -c 'my new password' || :"), "0");
  assert(await signedIn(machine, cookies.ines));

  const next = "copper meadow ladder 31";
  if (how === "read") {
    const answer = await server(place, "recover INES@fern.example -", { input: next });
    assert.equal(answer.username, "ines");
  } else {
    const { status, output } = await machine.terminal(
      command("recover"),
      [
        ["assword", "owner"],
        ["> ines", ""],
        ["  > ", next],
        ["once more", next],
      ],
      "owner",
    );
    assert.equal(status, 0, output);
    assert.match(shown(output), /✓ ines has a new password\./);
    assert(!output.includes(next), output);
  }
  await signIn(machine, { ...ines, password: next });
  const old = { ...ines, username: "ines" };
  const { status } = await visit(machine, "/api/sign-in", { body: { ...old, password } });
  assert.equal(status, 401);
  assert(!(await signedIn(machine, cookies.ines)), "The old session still works");
  for (const name of ["noor", "tom"] as const) {
    assert(await signedIn(machine, cookies[name]), `${name} was signed out`);
    await signIn(machine, { ...ines, username: name, password: `${password} ${name}` });
  }
  assert.equal(await ruled(machine, accounts("ines")), others);
  return {
    secrets: [next, ...Object.values(cookies)],
    account: { ...ines, password: next },
    workspace,
    file,
  };
}

/** Whatever went through the services, also while one of them could not do its work. */
async function keepsSecrets(place: Place, account: Account, secrets: string[]) {
  const { machine } = place;
  const { cookie } = await signIn(machine, account);
  const body = { ...account };
  for (const stopped of ["snowblocks", "snowblocks-database"]) {
    await ruled(machine, `systemctl stop ${stopped}`);
    // Nobody reads what is sent then, and now and then curl loses such an early answer over HTTP/2.
    const options = "--http1.1";
    const { status } = await visit(machine, "/api/sign-in", { body, cookie, options });
    assert(status >= 500, String(status));
    await server(place, "start");
  }
  const logs = await ruled(
    machine,
    "journalctl --no-pager --all --output json -u snowblocks -u snowblocks-web -u snowblocks-database",
  );
  // It does show those requests, so that what follows means something.
  assert.match(logs, /\/api\/sign-in/);
  assert.match(logs, /Request failed/);
  for (const one of [account.password, password, cookie, ...secrets]) {
    const value = one.split("=").at(-1)!;
    assert(value.length >= 16, "This is no secret");
    assert(!logs.includes(value), `${machine.name}: a log holds ${one}`);
  }
}

const beside = [
  "/etc/snowblocks/mine.conf",
  "/opt/snowblocks/notes",
  "/opt/snowblocks/versions/notes",
];
const own = [
  ...beside,
  "/etc/systemd/system/snowblocks.service.d",
  "/var/lib/snowblocks/mine.dump",
];
/** The programs go and the data stays, until somebody asks for that too. Nothing else changes. */
async function removes(
  place: Place,
  before: string,
  { account, workspace, file }: Awaited<ReturnType<typeof recovers>>,
  setup: () => Promise<unknown>,
  how: "typed" | "read",
) {
  const { machine } = place;
  const inode = "stat -c %i /var/lib/snowblocks/postgres/PG_VERSION";
  const database = await ruled(machine, inode);
  const there = await ruled(machine, neighbours);
  const terminal = (words: string, answers: Answer[]) =>
    machine.terminal(command(words), answers, "owner");

  const unsure = await refuses(place, "uninstall", "not_confirmed", "server uninstall --yes");
  assert.match(unsure.next, /database and files stay in \/var\/lib\/snowblocks/);
  await isWell(place);
  if (how === "read") {
    // The program becomes an administrator on the way, and still knows where this person has them.
    const gone = await server(place, "uninstall --yes", { set: "SNOWBLOCKS_CONFIG_DIR=signed/in" });
    assert.deepEqual([gone.data, gone.left], ["kept", []], gone.said);
    assert.match(
      gone.next!,
      /snowblocks logout ADDRESS\. To remove the command too, run (rm -rf .* \/\S+\/signed\/in\/sign-ins\.json$|brew uninstall )/,
    );
  } else {
    const declined = await terminal("uninstall", [["[Y/n]", "n"]]);
    assert.match(shown(declined.output), /Nothing was changed/);
    await isWell(place);
    const agreed = await terminal("uninstall", [
      ["[Y/n]", "y"],
      ["assword", "owner"],
    ]);
    assert.equal(agreed.status, 0, agreed.output);
    assert.match(shown(agreed.output), /✓ Snowblocks is removed[^]* {2}snowblocks setup\n/);
  }
  const data = /^\/var\/lib\/snowblocks/;
  const without = (text: string) => text.split("\n").filter((one) => !data.test(one));
  assert.deepEqual(without(await look(machine)), before.split("\n"));
  assert.equal(await ruled(machine, neighbours), there, "It touched a neighbour");
  // The numbers of our accounts can be somebody else's by now.
  const kept = "stat -c '%n %U %a' /var/lib/snowblocks/*";
  assert.equal(
    await ruled(machine, kept),
    "/var/lib/snowblocks/files root 700\n/var/lib/snowblocks/postgres root 700\n/var/lib/snowblocks/web root 700",
  );
  const gone = await refuses(place, "status", "not_set_up", "--delete-data", { user: "person" });
  assert.match(gone.next, /still in \/var\/lib\/snowblocks/);

  await setup();
  assert.equal(await ruled(machine, inode), database, "It made another database");
  const { cookie } = await signIn(machine, account);
  await readsFile(machine, cookie, workspace, file);

  // Now with files of somebody else among ours.
  await ruled(
    machine,
    `mkdir /etc/systemd/system/snowblocks.service.d
    printf '[Service]\\nNice=1\\n' >/etc/systemd/system/snowblocks.service.d/override.conf
    for file in ${beside.join(" ")} /var/lib/snowblocks/mine.dump; do echo mine >$file; done
    usermod --append --groups snowblocks-database person`,
  );
  const risk = await refuses(
    place,
    "uninstall --delete-data",
    "not_confirmed",
    `server uninstall --delete-data --confirm ${address}`,
  );
  assert.match(risk.next, /every account, workspace, block and file/);
  await refuses(place, "uninstall --delete-data --confirm snowblocks", "not_confirmed", address);
  await refuses(place, "uninstall --delete-data --yes", "usage", "--help");
  await isWell(place);
  if (how === "read") {
    const all = await server(place, `uninstall --delete-data --confirm ${address}`);
    assert.deepEqual([all.data, all.left], ["none", own.toSorted()], all.said);
  } else {
    const all = await terminal("uninstall --delete-data", [
      ["to go ahead.", address],
      ["assword", "owner"],
    ]);
    assert.equal(all.status, 0, all.output);
    assert.match(shown(all.output), /Snowblocks and its data are removed/);
    for (const file of own) assert(all.output.includes(file), all.output);
  }
  assert.equal(await ruled(machine, `cat ${beside.join(" ")}`), "mine\nmine\nmine");
  await ruled(
    machine,
    `rm -r ${own.join(" ")}; rmdir /etc/snowblocks /opt/snowblocks/versions /opt/snowblocks /var/lib/snowblocks`,
  );
  assert.deepEqual((await look(machine)).split("\n"), before.split("\n"));
  assert.equal(await ruled(machine, neighbours), there, "It touched a neighbour");
  await refuses(place, "uninstall --delete-data", "not_set_up", "snowblocks setup");
}

/** From a server that runs to a machine without one. `before` is how it was before setup. */
export async function looksAfter(
  place: Place,
  account: Account,
  {
    before,
    link,
    setup,
    how,
  }: {
    before: string;
    link: string;
    setup: () => Promise<unknown>;
    how: "typed" | "read";
  },
) {
  await isWell(place);
  const text = await place.machine.terminal(command("status"), [], "person");
  const about = await ruled(place.machine, "cat /opt/snowblocks/current/release.json");
  const { version } = JSON.parse(about) as { version: string };
  assert.equal(
    shown(text.output).trimEnd(),
    `
  ✓ Snowblocks ${version} runs at https://${address}

  database    runs
  snowblocks  runs
  web         runs

  It starts with this machine.`,
  );
  await needsAnAdministrator(place);
  await stopsAndStarts(place);
  await namesWhatIsWrong(place, setup);
  await showsLogs(place);
  await refuses(place, "setup-code", "already_claimed", "snowblocks server recover");
  const recovered = await recovers(place, account, how);
  const used = readPasted(link)!.link!.secret;
  await keepsSecrets(place, recovered.account, [...recovered.secrets, used]);
  await startsWithTheMachine(place, setup);
  await removes(place, before, recovered, setup, how);
}

/** Before there is an account. The link of setup ends with the new one. */
export async function givesAnotherLink(place: Place, before: string) {
  const { link } = await server(place, "setup-code");
  assert.notEqual(link, before);
  assert.equal(readPasted(link!)?.link?.instance, readPasted(before)?.link?.instance);
  await refuses(place, "recover -", "no_account_yet", "server setup-code", { input: password });
  return link!;
}

/** A server that only this machine reaches, or that is behind a proxy, and has no account yet. */
export async function hasNoWebServer(place: Place) {
  const answer = await server(place, "status", { user: "person" });
  assert.deepEqual(states(answer), { database: "runs", snowblocks: "runs" }, answer.said);
  assert.equal(answer.has_account, false);
  assert.equal(answer.next_command, "snowblocks server setup-code");
  await refuses(place, "logs web", "no_such_service", "another way");
}

/** Also accounts without their groups, and a unit that systemd still remembers. */
export async function removesHalves(place: Place) {
  const { machine } = place;
  await ruled(machine, "systemctl stop snowblocks; rm /etc/systemd/system/snowblocks.service");
  // An uninstall before this one was stopped while the database was still ending, which takes it
  // some seconds here. It has to be done with its files before somebody else gets them.
  await ruled(
    machine,
    `writes=$(grep -l '^postgres: checkpointer' /proc/[0-9]*/cmdline | cut -d/ -f3)
    kill -STOP $writes; systemctl stop --no-block snowblocks-database
    systemd-run --quiet --on-active=4 sh -c "kill -CONT $writes"`,
  );
  const gone = await server(place, "uninstall --yes");
  assert.deepEqual([gone.data, gone.left], ["kept", []], gone.said);
  const last = await ruled(
    machine,
    "journalctl --no-pager --unit snowblocks-database -n 12 -o cat",
  );
  assert.match(last, /database system is shut down/);
  assert.doesNotMatch(last, /PANIC|abnormal/);
  const left = `getent passwd | grep '^snow'; getent group | grep snow
    systemctl list-unit-files --no-legend | grep snow; systemctl show -P LoadState snowblocks
    ls -d /opt/snowblocks /etc/snowblocks 2>/dev/null; :`;
  assert.equal(await ruled(machine, left), "not-found");
}
