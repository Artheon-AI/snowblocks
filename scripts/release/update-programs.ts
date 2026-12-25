import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import path from "node:path";

import type { User } from "./machine.ts";
import { done, installed } from "./on-machine.ts";
import { type Used, versions } from "./updating.ts";
import { visit, wayTo } from "./visit.ts";

// The command line of people at a server, each updated without the other. The next version has a
// higher level, so these are the real programs of two levels.

type Answer = Record<string, unknown>;
type Someone = { user: User; env?: string };

async function run({ place }: Used, { user, env = "" }: Someone, words: string): Promise<Answer> {
  return JSON.parse(
    await done(place.machine, `${env} ${installed} ${words} --json`, user),
  ) as Answer;
}
const version = ({ place }: Used, { user }: Someone) =>
  done(place.machine, `${installed} --version`, user);

/** Signs a terminal in, which its person allows in the app. */
async function signsIn(used: Used, someone: Someone) {
  const { machine } = used.place;
  const { origin } = wayTo(machine);
  const { link } = await run(used, someone, `login ${origin}`);
  const answer = { actor: used.workspace.actor, request: String(link).slice(-32), allow: true };
  const { status, text } = await visit(machine, "/api/terminal-sign-in/answer", {
    ...{ cookie: used.cookie, body: answer },
  });
  assert.equal(status, 204, text);
  await run(used, someone, `login --wait ${origin}`);
}

/** Whoever is signed in reads and changes what others see. */
async function worksWith(used: Used, someone: Someone) {
  const status = await run(used, someone, "status");
  assert.equal(status["username"], "ines", JSON.stringify(status));
  assert.match(JSON.stringify(await run(used, someone, "workspace list")), /"Fern"/);
  await run(used, someone, "block add Meadow meadow.fern.example");
  const names = async () => JSON.stringify(await run(used, someone, "block list"));
  assert.match(await names(), /"Orchard"[^]*"Meadow"|"Meadow"[^]*"Orchard"/);
  await run(used, someone, "block remove Meadow --confirm Meadow");
  assert.doesNotMatch(await names(), /"Meadow"/);
}

/** It takes the next version and is signed in as before. */
async function updatesItself(used: Used, { user, env = "" }: Someone) {
  const someone = {
    user,
    env: `${env} SNOWBLOCKS_RELEASES=${used.place.from("update")}`,
  };
  assert.equal(await version(used, someone), `snowblocks ${versions.old}`);
  const { updated, from, to } = await run(used, someone, "update");
  assert.deepEqual([updated, from, to], [true, versions.old, versions.new]);
  assert.equal(await version(used, someone), `snowblocks ${versions.new}`);
  const { updated: again } = await run(used, someone, "update");
  assert.equal(again, false);
}

const [early, late]: Someone[] = [{ user: "person" }, { user: "owner" }];
/** Somebody updates the program before the server, and somebody else does not. */
export async function meetsAnOlderServer(used: Used) {
  for (const someone of [early!, late!]) await signsIn(used, someone);
  await updatesItself(used, early!);
  await worksWith(used, early!);
  await worksWith(used, late!);
}
/** The same people, once the server is the newer one. */
export async function meetsANewerServer(used: Used) {
  await worksWith(used, early!);
  await worksWith(used, late!);
  await updatesItself(used, late!);
  await worksWith(used, late!);
}

/**
 * On a Mac the session is in the keychain, which would ask before it gives it to another program.
 * Nobody is here to answer, so this passes only if it does not have to. The entry has a name of its
 * own and goes again.
 */
export async function staysSignedInOnThisMac(used: Used) {
  const { machine } = used.place;
  const service = `snowblocks-test-${String(process.pid)}`;
  const entry = (command: string) => {
    const { status, stdout } = spawnSync("security", [command, "-s", service], {
      encoding: "utf8",
    });
    return status === 0 && stdout;
  };
  const someone: Someone = { user: "person", env: `SNOWBLOCKS_KEYCHAIN=${service}` };
  // This home has no keychain, and the system looks for it there.
  const keychains = path.join(homedir(), "Library/Keychains");
  await done(machine, `mkdir -p Library && ln -s '${keychains}' Library/Keychains`);
  try {
    await signsIn(used, someone);
    assert(entry("find-generic-password"), "The session is not in the keychain");
    await worksWith(used, someone);
    await updatesItself(used, someone);
    await worksWith(used, someone);
    await run(used, someone, "logout");
    assert(!entry("find-generic-password"), "A session stays in the keychain");
  } finally {
    while (entry("delete-generic-password"));
    await done(machine, "rm Library/Keychains");
  }
}
