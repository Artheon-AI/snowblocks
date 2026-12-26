import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";

import { identify, isAlive, processes, type Owner } from "./postgres.ts";
import { servers } from "./suites.ts";

// One queue for all checkouts of one user, so that together they stay below the number of
// PostgreSQL servers that macOS allows. Suites take a place each. Running local instances count
// too, without a place. SQLite lets one process at a time decide, and frees its lock when that
// process is killed.

/** macOS allows 32 at once (kern.sysv.shmmni). The rest is for whatever else runs here. */
const most = 29;
const allowed = 32;

type Place = Owner & {
  id: number;
  name: string;
  servers: number;
  checkout: string;
  /** Places with the same run were taken by one process. */
  run: string;
  running: 0 | 1;
};

/** Open it for one step only. A step that writes holds the lock from its start. */
function step<T>(work: (queue: DatabaseSync) => T) {
  const file = `/tmp/snowblocks-queue-${String(process.getuid?.())}`;
  const queue = new DatabaseSync(file, { timeout: 10_000 });
  try {
    queue.exec(`BEGIN IMMEDIATE;
      CREATE TABLE IF NOT EXISTS places (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
        servers INTEGER NOT NULL, checkout TEXT NOT NULL, run TEXT NOT NULL, pid INTEGER NOT NULL,
        started TEXT NOT NULL, running INTEGER NOT NULL DEFAULT 0)`);
    const result = work(queue);
    queue.exec("COMMIT");
    return result;
  } finally {
    queue.close();
  }
}
const list = (queue: DatabaseSync) =>
  queue.prepare("SELECT * FROM places ORDER BY id").all() as unknown as Place[];

/** The checkouts whose local instance runs, whoever started it and however old its code is. */
const instances = (running: ReturnType<typeof processes>) =>
  running.flatMap(({ command }) => {
    const data = /^\S*postgres -D (.+)\/\.data\/postgres -k /.exec(command)?.[1];
    // The launcher check has one in a temporary folder, which its own place covers.
    return data && !/^(\/private)?\/tmp\/snowblocks-/.test(data) ? [data] : [];
  });

/** Stand in line. The place is gone when this process ends, unless it was handed over. */
export function enter(name: string, needs: number) {
  const self = identify(processes());
  if (!self) throw new Error("ps does not list this process.");
  return step((queue) =>
    Number(
      queue
        .prepare(
          "INSERT INTO places (name, servers, checkout, run, pid, started) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .run(name, needs, process.cwd(), `${self.pid} ${self.started}`, self.pid, self.started)
        .lastInsertRowid,
    ),
  );
}

/** The process that uses the place from now on, such as a suite that may outlive its run. */
export function handOver(place: number, pid: number) {
  const owner = identify(processes(), pid);
  // One that has ended already leaves the place to its run, which is about to give it up.
  if (owner)
    step((queue) =>
      queue
        .prepare("UPDATE places SET pid = ?, started = ? WHERE id = ?")
        .run(owner.pid, owner.started, place),
    );
}

export function leave(place: number) {
  step((queue) => queue.prepare("DELETE FROM places WHERE id = ?").run(place));
}

let told = -Infinity;
/** Say it at once and then every minute, since others come and go meanwhile. */
function tell(text: string) {
  if (performance.now() - told < 60_000) return;
  told = performance.now();
  console.log(text);
}
function holders(places: Place[], local: string[]) {
  const held = new Map<string, number>();
  for (const { running, servers, checkout } of places)
    if (running) held.set(checkout, (held.get(checkout) ?? 0) + servers);
  return [
    ...[...held].map(([checkout, servers]) => `${String(servers)} for checks in ${checkout}`),
    ...local.map((checkout) => `1 for the instance in ${checkout}`),
  ].join(", ");
}

/** Read the records first. A process that starts in between is then missing there, not in ps. */
function look() {
  const seen = step(list);
  const running = processes();
  const ended = seen.filter((place) => !isAlive(place, running));
  return { ended, local: instances(running) };
}
function clear(queue: DatabaseSync, ended: Place[]) {
  for (const { id, pid } of ended)
    queue.prepare("DELETE FROM places WHERE id = ? AND pid = ?").run(id, pid);
  return list(queue);
}

/**
 * Choose which of these waiting places of this process may start now. One may pass others of its
 * own run, which come to an end, but never what waits in another run. So a large suite gets its
 * turn however many small ones arrive.
 */
export function begin(mine: number[]) {
  if (!mine.length) return [];
  const { ended, local } = look();
  return step((queue) => {
    const places = clear(queue, ended);
    let held = local.length;
    for (const place of places) if (place.running) held += place.servers;
    const refused: Place[] = [];
    let ahead: Place | undefined;
    const started = mine.filter((id) => {
      const place = places.find((other) => other.id === id);
      if (!place) throw new Error("The queue lost this place. Start again.");
      ahead = places.find((other) => other.id < id && !other.running && other.run !== place.run);
      if (ahead || held + place.servers > most) return void refused.push(place);
      held += place.servers;
      place.running = 1;
      queue.prepare("UPDATE places SET running = 1 WHERE id = ?").run(id);
      return true;
    });
    // Nobody has to know that a run waits for itself.
    const others = places.some((place) => place.running && place.run !== refused[0]?.run);
    if (refused.length && (ahead || others)) {
      const names = refused.map(({ name, servers }) => `${name} (${String(servers)})`).join(", ");
      const behind = ahead ? `, behind ${ahead.name} in ${ahead.checkout}` : "";
      tell(
        `Waiting for PostgreSQL servers: ${names}${behind}. ${String(held)} of ${String(most)} are taken: ${holders(places, local)}`,
      );
    }
    return started;
  });
}

/** Wait until this process may use the servers of its suite, unless who started it did so. */
export async function takeTurn(name: string, needs = servers[name]) {
  if (process.env.SNOWBLOCKS_PLACE) return;
  if (!needs) throw new Error(`Say in scripts/suites.ts how many servers ${name} holds.`);
  const place = enter(name, needs);
  while (!begin([place]).length) await delay(1000);
  process.env.SNOWBLOCKS_PLACE = String(place);
}

/** A local instance passes the line and uses what suites leave free. It waits only for a server. */
export async function waitForInstance(signal: AbortSignal) {
  if (process.env.SNOWBLOCKS_PLACE) return;
  for (;;) {
    const { ended, local } = look();
    const places = step((queue) => clear(queue, ended));
    const held = places.reduce((sum, place) => sum + place.running * place.servers, local.length);
    if (held < allowed) return;
    tell(
      `Waiting for a PostgreSQL server. All ${String(allowed)} are taken: ${holders(places, local)}`,
    );
    await delay(1000, undefined, { signal });
  }
}
