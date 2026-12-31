import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { contacts } from "./contacts.ts";
import { readsFile } from "./files.ts";
import { done, type Place, ruled } from "./on-machine.ts";
import { command, hasATeam, server } from "./server.ts";
import { versionAfter } from "./version.ts";
import { type Account, visit } from "./visit.ts";

// A server that people use, while it is updated, and how to look at it from the machine.

export type Reason = { error: string; message: string; next: string };
export type Update = {
  stage: string;
  closed: boolean;
  from: string;
  to: string | null;
  began: number;
  copy: string | null;
  problem: Reason | null;
};
export type Answered = Partial<Reason> & {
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
export type Context = Awaited<ReturnType<typeof hasATeam>>["workspace"];

/** A server with people on it, and how to look at it from the machine. */
export type Used = {
  place: Place;
  account: Account;
  cookie: string;
  workspace: Context;
  file: Awaited<ReturnType<typeof hasATeam>>["file"];
  /** Run it as whoever the server belongs to. */
  rule: (script: string) => Promise<string>;
  /** Its folders, as words for a shell. */
  programs: string;
  data: string;
  settings: string;
  /** Its programs as the account of the database. */
  asDatabase: string;
};

export const versions = { old: "", new: "" };

export async function uses(place: Place, account: Account): Promise<Used> {
  const { machine } = place;
  const { cookies, workspace, file } = await hasATeam(place, account);
  const mac = machine.name === "mac";
  const top = '"$HOME/Library/Application Support/$SNOWBLOCKS_OWN_SERVER"';
  const used: Used = {
    ...{ place, account, cookie: cookies.ines, workspace, file },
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
  versions.new = versionAfter(versions.old);
  return used;
}

export const asks = ({ place, cookie, workspace }: Used, what: string, body: object) =>
  visit(place.machine, `/api/workspaces/${String(workspace.workspace_id)}/${what}`, {
    ...{ body, cookie },
  });
export const block = ({ workspace }: Used, name: string) => ({
  ...{ workspace, operation_id: randomUUID(), seen: [], name, paint: "teal" },
  destination: `https://${name.toLowerCase()}.fern.example/`,
});
export async function adds(used: Used, name: string) {
  const added = await asks(used, "blocks/add", block(used, name));
  assert.equal(added.status, 200, added.text);
  return (added.json() as { block: { block_id: string } }).block.block_id;
}
export async function blocks(used: Used) {
  const read = await asks(used, "blocks", { workspace: used.workspace, seen: [] });
  assert.equal(read.status, 200, read.text);
  return read.json() as {
    blocks: { block_id: string; name: string }[];
    layout: { version: number; entries: object[] };
  };
}
/**
 * Accounts, blocks, layouts and all that belongs to them: as people see it, and as it is saved.
 * Contacts only as people see them.
 */
export async function everything(used: Used) {
  const tables = "accounts workspaces memberships invitations blocks layouts changes".split(" ");
  const said = await used.rule(
    `cd /; ${used.asDatabase} ${used.programs}/current/postgres/bin/pg_dump -h ${socket(used)} \\
      -U postgres --data-only --inserts \\
      ${tables.map((table) => `-t ${table}`).join(" ")} snowblocks | sort`,
  );
  // Its warnings come at any place between them.
  const dump = said
    .split("\n")
    .filter((line) => line.startsWith("INSERT"))
    .join("\n");
  const rows = (table: string) => dump.match(new RegExp(`INTO public\\.${table} `, "g"))?.length;
  assert.deepEqual([rows("accounts"), rows("layouts")], [3, 1], said);
  assert(rows("blocks")! >= 3, said);
  await readsFile(used.place.machine, used.cookie, used.workspace, used.file);
  const names = await contacts(used.place.machine, used.cookie, used.workspace);
  return { dump, seen: JSON.stringify([await blocks(used), names]) };
}
export const socket = ({ data, asDatabase }: Used) =>
  asDatabase ? "/run/snowblocks" : data.replace(/data$/, "run");

export const read = async ({ rule, settings }: Used) =>
  JSON.parse(await rule(`cat ${settings}/update.json`)) as Update;
export const now = async (used: Used) => {
  const release = JSON.parse(await used.rule(`cat ${used.programs}/current/release.json`)) as {
    version: string;
  };
  return release;
};

export const asking = ({ place }: Used, from: string) =>
  `SNOWBLOCKS_RELEASES=${place.from(from)} ${command("update")}`;
/** What a script reads. */
export async function update(used: Used, from: string, code: number) {
  const { status, output } = await used.place.machine.run(asking(used, from), "script");
  const said = `${used.place.machine.name}: server update from ${from}\n${output}`;
  assert.equal(status, code, said);
  const json = output.slice(output.search(/^\{/m));
  assert(json.startsWith("{"), said);
  return { said, ...(JSON.parse(json) as Answered) };
}

/** It is one whole version, open to everybody, and nothing half is left. */
export async function isWhole(used: Used, version: string, copies: number) {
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
  assert.deepEqual(others, ["files", "postgres", "requests", "web"], "Something half is left");
  assert.equal(kept.length - others.length, copies, kept.join());
  assert.equal(await rule(`ls -A ${data}/requests ${used.settings}/requests | grep -v : ; :`), "");
  const { closed } = await read(used);
  assert.equal(closed, false);
}

export const pids = (used: Used) =>
  used.rule(
    used.asDatabase
      ? "systemctl show -P MainPID snowblocks snowblocks-database snowblocks-web"
      : `launchctl list | grep "$SNOWBLOCKS_OWN_SERVER" | grep 'snowblocks$\\|database$'`,
  );

/** Decide what the change of the database does. Only the database itself can say it. */
export async function lets(used: Used, settings: { fails?: string; seconds?: number }) {
  const { place, rule, programs, data, asDatabase } = used;
  await server(place, "stop");
  for (const [name, value] of Object.entries(settings))
    await rule(
      `cd /; echo "ALTER DATABASE snowblocks SET snowblocks.test_${name} = '${String(value)}'" |
        ${asDatabase} ${programs}/current/postgres/bin/postgres --single -D ${data}/postgres postgres`,
    );
  await server(place, "start");
}

export const label = '"gui/$(id -u)/$SNOWBLOCKS_OWN_SERVER.update"';
/** Let the service look, as it does every day. */
export const starts = ({ asDatabase }: Used) =>
  asDatabase ? "systemctl start snowblocks-update" : `launchctl kickstart ${label}`;
/** Says something once the service has nothing to do. */
export const isIdle = ({ asDatabase }: Used) =>
  asDatabase
    ? "systemctl show -P ActiveState snowblocks-update | grep inactive"
    : `launchctl print ${label} | grep 'state = not running'`;
/** Without a moment for it to do anything. With `all`, what it started ends with it. */
export const ends = ({ asDatabase }: Used, all = false) =>
  asDatabase
    ? `systemctl kill --signal KILL ${all ? "" : "--kill-who main"} snowblocks-update 2>/dev/null || :`
    : `launchctl kill SIGKILL ${label} 2>/dev/null || :`;

export const isOver = ({ settings }: Used) =>
  `grep -q '"stage": "\\(updated\\|returned\\|failed\\|current\\)"' ${settings}/update.json`;
