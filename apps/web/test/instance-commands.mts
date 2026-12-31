// Works at two instances side by side, as a consultant with several clients does. Both have the
// same people and the workspaces North and South, so a mistake would not show by a name. Each of
// them is behind a stand-in, which hears what is sent and can become another instance.
import assert from "node:assert/strict";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { ours, released, shell, type Problem } from "./shell.mts";
import { currentActor, post, sessionCookie, stand, workspacePassword } from "./support.mts";
import { expect, seedTeam } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Chosen = { because: string; address?: string; name?: string; file?: string };
type Where = { instance: Chosen; workspace?: Chosen };
type Answer = { where: Where | null; now?: Chosen; needs_on?: boolean };
type Status = Answer & {
  address?: string;
  workspace?: { name: string } | null;
  no_workspace?: Problem;
  instances: { address: string; username: string; default: boolean }[];
};
type Env = Record<string, string | undefined>;
type At = { cwd?: string; env?: Env };

/** Stands in front of an instance. */
async function front(first: string) {
  let instance = first;
  const seen: { path: string; proof: boolean }[] = [];
  const place = await stand(async (request, response) => {
    const { authorization } = request.headers;
    seen.push({ path: request.url!, proof: !!authorization });
    const body = Buffer.concat(await request.toArray());
    const real = await fetch(instance + request.url!, {
      method: request.method!,
      headers: { "content-type": "application/json", ...(authorization && { authorization }) },
      ...(request.method !== "GET" && { body }),
    });
    const text = await real.text();
    if (response.destroyed) return;
    response.writeHead(real.status, { "content-type": "application/json" }).end(text);
  });
  return {
    ...place,
    seen,
    /** Another instance has this address from now on. */
    become(next: string) {
      instance = next;
      seen.length = 0;
    },
  };
}

export async function checkInstanceCommands(a: Postgres, b: Postgres) {
  b.start();
  const [first, second] = [await seedTeam(a, "own-code"), await seedTeam(b, "client-code")];
  const [own, client] = [await front(first.running.url), await front(second.running.url)];
  const { run, inTerminal, elsewhere, own: ourCheckout } = shell(a, own.url);
  const work = path.join(elsewhere, "work");
  mkdirSync(work);
  const settings = (name: string) => ({ SNOWBLOCKS_CONFIG_DIR: path.join(elsewhere, name) });
  const quiet = () => [own, client].forEach(({ seen }) => (seen.length = 0));

  /** The program that people install, and nothing around it names an instance. */
  const type = (args: string[], { cwd = work, env }: At = {}) =>
    run(args, { url: "", program: released, cwd, env: { SNOWBLOCKS_ON: undefined, ...env } });
  async function done<T = Answer>(args: string[], at?: At) {
    const { code, output, notes } = await type(args, at);
    assert.deepEqual([code, notes], [0, ""], output);
    return JSON.parse(output) as T;
  }
  async function fails(error: string, args: string[], at?: At) {
    const { code, output } = await type(args, at);
    const problem = JSON.parse(output) as Problem & Answer;
    assert.deepEqual([code, problem.error], [2, error], output);
    assert(problem.next.length > 10, "It does not say what to do next");
    return problem;
  }
  const names = ({ choices }: Problem) => choices?.map(({ name }) => name).toSorted();
  /** Signs in with a link that this person allows. */
  async function login(place: typeof own, instance: typeof first, username = "alex", at?: At) {
    const { url } = instance.running;
    const { instance_id } = instance;
    const cookie = sessionCookie(
      await post(url, "sign-in", { instance_id, username, password: workspacePassword }),
    );
    const { link, next_command } = await done<{ link: string; next_command: string }>(
      ["login", place.url],
      at,
    );
    const answer = { actor: await currentActor(url, cookie), request: link.slice(-32) };
    await expect(
      await post(url, "terminal-sign-in/answer", { ...answer, allow: true }, cookie),
      204,
    );
    return done(next_command.split(" ").slice(1), at);
  }

  // Without any sign-in it says how to get one, also to a person.
  const { next, ...start } = await done<{ next: string }>([]);
  assert.deepEqual(start, { signed_in: false, next_command: "snowblocks login ADDRESS" });
  assert.match(next, /install one on this machine with snowblocks setup/);
  const hello = await inTerminal([], { url: "", program: released, cwd: work });
  assert.match(
    hello.text,
    /Nobody is signed in here yet[^]*\n {2}snowblocks login ADDRESS\n[^]*\n {2}snowblocks setup\n/,
  );
  await fails("no_address", ["block", "list"]);
  // While a login waits, that is what to go on with, whatever someone typed.
  const early = { env: settings("early") };
  const asked = await done<{ next_command: string }>(["login", own.url], early);
  const waits = await fails("no_address", ["block", "list"], early);
  assert.equal(waits.next_command, asked.next_command);

  // With one instance it is that one, and with several workspaces nobody guesses.
  assert(!("needs_on" in (await login(own, first))));
  const several = await fails("unclear_workspace", ["block", "add", "Lost", "lost.example"]);
  assert.deepEqual(names(several), ["North", "South"]);
  assert.match(several.next, /-w.*workspace use/);
  assert.deepEqual((await done(["block", "list", "-w", "North"])).where, {
    instance: { address: own.url, because: "only" },
    workspace: {
      ...(await done(["block", "list", "-w", "North"])).where!.workspace,
      name: "North",
    },
  });
  // Bea has only South there, and settings of her own.
  const bea = { env: settings("bea") };
  await login(own, first, "bea", bea);
  const only = (await done(["block", "list"], bea)).where!;
  assert.deepEqual([only.instance.because, only.workspace!.because], ["only", "only"]);
  assert.equal(only.workspace!.name, "South");

  // This one came from no release. It says so before it asks whether to go ahead.
  await fails("no_updater", ["version", "update"]);

  // With a second one nothing is sent until someone says which.
  assert.equal((await login(client, second)).needs_on, true);
  quiet();
  for (const args of [
    ["block", "add", "Lost", "lost.example", "-w", "North"],
    ["api", "listWorkspaces"],
    ["workspace", "delete", "-w", "North", "--confirm", "North"],
    ["logout"],
    ["login"],
    ["open"],
    ["account", "end", "CLI"],
    ["admin", "link", "bea", "-"],
  ]) {
    const unclear = await fails("unclear_instance", args);
    assert.deepEqual(names(unclear), [own.url, client.url].toSorted());
    assert.match(unclear.next, /--on.*instance use/);
  }
  const both = await done<Status>(["status"]);
  assert.equal(both.where, null);
  assert.deepEqual(
    both.instances.map((one) => [one.address, one.username, one.default]),
    [own.url, client.url].map((address) => [address, "alex", false]),
  );
  assert.deepEqual([own.seen, client.seen], [[], []]);

  // A person is told the same, and what to type.
  const plain = { url: "", program: released, cwd: work };
  const unsure = await inTerminal([], plain);
  assert.match(
    unsure.text,
    /Signed in at several[^]*\n {2}Next: snowblocks instance use ADDRESS\n/,
  );
  const { near: before } = await done<Status & { near: string[] }>([]);
  assert.deepEqual(before, ["snowblocks instance use ADDRESS"]);

  // Someone chooses, for good.
  await fails("not_signed_in", ["instance", "use", "https://blocks.example.com"]);
  assert.equal((await done(["instance", "use", own.url])).now!.because, "default");
  assert.deepEqual([own.seen, client.seen], [[], []]);
  const again = await inTerminal(["instance", "use", own.url], plain);
  assert.match(again.text, /\n {2}Next: snowblocks status\n/);
  await done(["workspace", "use", "North"]);
  await done(["workspace", "use", "South", "--on", client.url]);

  // Every step of the order, each with those after it still there. A block tells where it went.
  const folder = path.join(work, "client");
  const inside = path.join(folder, "deep/inside");
  mkdirSync(inside, { recursive: true });
  const file = path.join(folder, ".snowblocks.json");
  const folderSays = (setting: object) => writeFileSync(file, JSON.stringify(setting));
  folderSays({ instance: client.url, workspace: "North" });
  const around = { SNOWBLOCKS_ON: own.url, SNOWBLOCKS_WORKSPACE: "South" };
  type Step = { name: string; args?: string[]; at?: At; goes: [string, string, string, string] };
  const folded = { cwd: inside };
  const all = { cwd: inside, env: around };
  const toClient = ["--on", client.url];
  const steps: Step[] = [
    { name: "Default", goes: [own.url, "default", "North", "default"] },
    { name: "Folder", at: folded, goes: [client.url, "folder", "North", "folder"] },
    { name: "Set", at: all, goes: [own.url, "environment", "South", "environment"] },
    {
      name: "Option",
      args: [...toClient, "-w", "South"],
      at: all,
      goes: [client.url, "option", "South", "option"],
    },
    // A workspace counts only for the instance that it was named with.
    { name: "Beside", args: toClient, at: all, goes: [client.url, "option", "North", "folder"] },
    {
      name: "Other",
      args: ["--on", own.url],
      at: folded,
      goes: [own.url, "option", "North", "default"],
    },
    { name: "Client", args: toClient, goes: [client.url, "option", "South", "default"] },
    {
      name: "Mixed",
      at: { env: { SNOWBLOCKS_WORKSPACE: "South" } },
      goes: [own.url, "default", "South", "environment"],
    },
  ];
  const expected: Record<string, string[]> = {};
  for (const { name, args = [], at, goes } of steps) {
    const [address, why, workspace, whyThere] = goes;
    const { where } = await done(["block", "add", name, `${name}.example`, ...args], at);
    assert.partialDeepStrictEqual(where, {
      instance: { address, because: why },
      workspace: { name: workspace, because: whyThere },
    });
    (expected[`${address} ${workspace}`] ??= []).push(name);
  }
  for (const { url } of [own, client])
    for (const workspace of ["North", "South"]) {
      const { blocks } = await done<{ blocks: { name: string }[] }>(
        ["block", "list", "--on", url, "-w", workspace],
        {},
      );
      assert.deepEqual(
        blocks.map(({ name }) => name),
        expected[`${url} ${workspace}`],
        `${url} ${workspace}`,
      );
    }

  // What asks for a name says where it acts, and what it suggests acts there too, also in a shell
  // without these settings. The default is another place, with the same names.
  const set = { SNOWBLOCKS_ON: client.url, SNOWBLOCKS_WORKSPACE: "South" };
  const remove = ["member", "remove", "bea"];
  const { next_command } = await fails("not_confirmed", remove, { env: set });
  const question = await inTerminal(remove, {
    ...{ url: "", program: released, cwd: work, env: set },
    types: [["  > ", "no"]],
  });
  assert.match(
    question.text.replaceAll(/\s+/g, " "),
    new RegExp(`In South [^.]* at ${client.url.slice(7)} [^:]*Type bea to go ahead`),
  );
  const removed = await done(next_command!.split(" ").slice(1));
  assert.partialDeepStrictEqual(removed.where, {
    instance: { address: client.url },
    workspace: { name: "South" },
  });
  const team = async (url: string) =>
    (
      await done<{ members: { username: string }[] }>([
        "member",
        "list",
        "--on",
        url,
        "-w",
        "South",
      ])
    ).members.map(({ username }) => username);
  assert.deepEqual(
    [(await team(own.url)).includes("bea"), (await team(client.url)).includes("bea")],
    [true, false],
  );

  // A person reads it too, and status says it before anything is done.
  const host = (url: string) => url.replace("http://", "");
  const read = await inTerminal(["block", "list"], plain);
  const line = `\n  In North (your default) at ${host(own.url)} (your default).\n\n  Next: `;
  assert(read.text.includes(line), read.text);
  const now = await inTerminal(["status"], { ...plain, cwd: inside });
  assert.match(
    now.text.replaceAll(/\s+/g, " "),
    /Commands use North at [^ ]+ \(both from [^ ]+\.snowblocks\.json\)/,
  );
  assert(now.text.includes(`Also signed in at\n\n  ${own.url}  alex\n`), now.text);
  const near = await done<Status & { near: string[] }>([]);
  assert.equal(near.workspace?.name, "North");
  assert(near.near.includes("snowblocks block list"), near.near.join());
  // An operation by its name keeps the answer of the instance, so a note says it.
  const raw = await type(["api", "listWorkspaces"]);
  assert.deepEqual(Object.keys(JSON.parse(raw.output) as object).toSorted(), [
    ...["can_create", "person", "photo", "workspaces"],
  ]);
  assert.match(raw.notes, new RegExp(`At ${host(own.url)} \\(your default\\)\\.`));

  // Two addresses are never one command, wherever the option stands.
  for (const command of [["login"], ["logout"], ["instance", "use"]])
    for (const args of [
      ["--on", own.url, ...command, client.url],
      [...command, client.url, "--on", own.url],
    ])
      await fails("usage", args);

  // Something nearer than the default is named when someone chooses one.
  const hidden = await done(["instance", "use", own.url], { cwd: inside });
  assert.partialDeepStrictEqual(hidden.now, { address: client.url, because: "folder" });
  const covered = await done(["workspace", "use", "South"], { cwd: inside });
  assert.partialDeepStrictEqual(covered.now, { name: "North", because: "folder" });

  // A cloned folder sends nobody to a stranger, whatever they run there.
  let visits = 0;
  const stranger = await stand((_, response) => {
    visits++;
    response.end("{}");
  });
  folderSays({ instance: stranger.url, workspace: "North" });
  quiet();
  for (const args of [
    ["block", "list"],
    ["api", "getHealth"],
    ["login"],
    ["status"],
    ["open"],
    [],
  ]) {
    const refused = await fails("unknown_instance", args, { cwd: inside });
    assert(refused.message.includes(file) && refused.message.includes(stranger.url));
    assert.deepEqual(names(refused), [own.url, client.url].toSorted());
  }
  writeFileSync(file, JSON.stringify({ instance: own.url, token: "synthetic" }));
  const odd = await fails("folder_setting_unreadable", ["block", "list"], { cwd: inside });
  assert(!JSON.stringify(odd).includes("synthetic"));
  assert.deepEqual([visits, own.seen, client.seen], [0, [], []]);
  // A choice that would not count there is not saved either.
  const [refused, unread] = ["unknown_instance", "folder_setting_unreadable"];
  await fails(unread, ["workspace", "use", "South", "--on", own.url], { cwd: inside });
  await fails(unread, ["instance", "use", client.url], { cwd: inside });
  folderSays({ instance: stranger.url });
  await fails(refused, ["instance", "use", client.url], { cwd: inside });
  const same = await done<Status>(["status"]);
  assert.deepEqual([same.address, same.workspace?.name], [own.url, "North"]);
  await done(["block", "list", "--on", own.url, "-w", "North"], { cwd: inside });
  await stranger.close();

  // A choice follows its workspace to a new name, and never moves to another one.
  await done(["workspace", "rename", "Harbour"]);
  assert.equal((await done(["block", "list"])).where!.workspace!.name, "Harbour");
  await done(["workspace", "delete", "-w", "South", "--on", client.url, "--confirm", "South"]);
  const gone = await fails("chosen_workspace_gone", [
    ...["block", "add", "Lost", "lost.example", "--on", client.url],
  ]);
  assert.match(gone.message, /South/);
  assert.deepEqual(names(gone), ["North"]);
  const told = await done<Status>(["status", "--on", client.url]);
  assert.deepEqual([told.workspace, told.no_workspace?.error], [null, "chosen_workspace_gone"]);
  await done(["workspace", "use", "North", "--on", client.url]);
  const { blocks: untouched } = await done<{ blocks: { name: string }[] }>([
    ...["block", "list", "--on", client.url],
  ]);
  assert(!untouched.some(({ name }) => name === "Lost"));
  const cam = { env: settings("cam") };
  await login(own, first, "cam", cam);
  await done(["workspace", "use", "Harbour"], cam);
  await done(["workspace", "leave", "--confirm", "Harbour"], cam);
  await fails("chosen_workspace_gone", ["block", "list"], cam);

  // Several commands save something at the same time, and all of it is there afterwards.
  for (const [round, [address, there]] of (
    [
      [client.url, "South"],
      [own.url, "Harbour"],
      [client.url, "South"],
    ] as const
  ).entries()) {
    const all = [
      ["instance", "use", address],
      ["workspace", "use", there, "--on", own.url],
      ["workspace", "use", "North", "--on", client.url],
      ["login", own.url],
      ["login", client.url],
    ];
    await Promise.all(all.map((args) => done(args)));
    const kept = await done<Status>(["status", "--on", own.url]);
    assert.deepEqual([kept.workspace?.name, kept.instances.length], [there, 2]);
    assert.equal(kept.instances.find((one) => one.default)?.address, address);
    const { waiting } = JSON.parse(
      readFileSync(path.join(elsewhere, "settings/sign-ins.json"), "utf8"),
    ) as { waiting: { address: string }[] };
    const waits = (url: string) => waiting.filter(({ address }) => address === url).length;
    assert.deepEqual([waits(own.url), waits(client.url)], [round + 1, round + 1]);
  }

  // The browser opens what a command would use. Without one there is the address.
  const browser = path.join(work, "browser");
  writeFileSync(browser, '#!/bin/sh\necho "$1" >> "$0.opened"\n');
  chmodSync(browser, 0o700);
  quiet();
  const opened = await done<{ opened: boolean }>(["open"], { env: { BROWSER: browser } });
  assert.partialDeepStrictEqual(opened, { address: client.url, opened: true });
  // The file is there a moment before its line.
  const link = () =>
    existsSync(browser + ".opened") ? readFileSync(browser + ".opened", "utf8") : "";
  for (let i = 0; !link().endsWith("\n"); i++) {
    assert(i < 100, "Nothing opened");
    await delay(50);
  }
  assert.equal(link(), client.url + "\n");
  const through = { BROWSER: undefined, SSH_TTY: "/dev/ttys001" };
  const far = await done<{ opened: boolean }>(["open", "--on", own.url], { env: through });
  assert.partialDeepStrictEqual(far, { address: own.url, opened: false });
  assert.deepEqual([own.seen, client.seen], [[], []]);

  // Our program stays at the instance of its checkout, whatever the folder says.
  writeFileSync(
    path.join(ourCheckout, ".snowblocks.json"),
    JSON.stringify({ instance: client.url, workspace: "North" }),
  );
  const mine = await run(["open"], { program: ours, env: through });
  assert.partialDeepStrictEqual(JSON.parse(mine.output), {
    where: { instance: { address: own.url, because: "checkout" } },
  });
  const other = await run(["open", "--on", client.url], { program: ours, env: through });
  assert.partialDeepStrictEqual(JSON.parse(other.output), { address: client.url });
  assert.equal((await run(["instance", "use", client.url])).code, 2);

  // Another instance takes over the address of the client, while someone watches and afterwards.
  let taken = false;
  const watching = await run(["block", "watch", "--seconds", "35"], {
    ...{ url: "", program: released, cwd: work, env: { SNOWBLOCKS_ON: undefined } },
    onNote(notes) {
      if (taken || !notes.includes("Watching North")) return;
      taken = true;
      // It waits for a change by then.
      setTimeout(() => {
        client.become(first.running.url);
        client.cut();
      }, 500);
    },
  });
  assert.equal(watching.code, 2, watching.output);
  assert.equal((JSON.parse(watching.output) as Problem).error, "other_instance");
  const moved = await fails("other_instance", ["block", "add", "Lost", "lost.example"]);
  assert(moved.next.includes(`snowblocks login ${client.url}`), moved.next);
  assert(client.seen.length > 2);
  assert(
    client.seen.every(({ path, proof }) => !proof && /^\/api\/(health|readiness)$/.test(path)),
    JSON.stringify(client.seen),
  );
  // Whoever signs in there chooses again, because nothing from before is about this one.
  await login(client, first);
  await fails("unclear_instance", ["block", "list"]);
  await fails("unclear_workspace", ["block", "list", "--on", client.url]);

  // Ending the session of this terminal signs it out of the instance that the command acts on.
  await done(["instance", "use", own.url]);
  const there = ["--on", client.url];
  const { sessions } = await done<{ sessions: { id: string; current: boolean }[] }>([
    ...["account", "sessions", ...there],
  ]);
  const { id } = sessions.find(({ current }) => current)!;
  quiet();
  const ended = await done<Answer & { signed_out: { address: string; session: string } }>([
    ...["account", "end", id, ...there],
  ]);
  assert.deepEqual(ended.where!.instance, { address: client.url, because: "option" });
  assert.partialDeepStrictEqual(ended.signed_out, { address: client.url, session: "ended" });
  assert.deepEqual(own.seen, []);
  await fails("not_signed_in", ["account", "show", ...there]);
  await done(["account", "show"]);
  await login(client, first);

  // Signing out of the default does not turn commands to the instance that is left.
  const out = await done<Answer & { session: string }>(["logout"]);
  assert.equal(out.session, "ended");
  assert.equal(out.where!.instance.because, "default");
  const nobody = await fails("not_signed_in", ["block", "list"]);
  assert(nobody.message.includes(own.url), nobody.message);
  await fails("not_signed_in", ["status"]);

  // Neither does one whose session ended elsewhere, or that does not answer.
  await login(own, first);
  const copy = settings("copy");
  cpSync(path.join(elsewhere, "settings"), copy.SNOWBLOCKS_CONFIG_DIR, { recursive: true });
  await done(["logout", own.url], { env: copy });
  const over = await type(["status", "--on", own.url]);
  const without = JSON.parse(over.output) as Problem;
  assert.deepEqual([over.code, without.error, names(without)], [1, "unauthorized", [client.url]]);
  await own.close();
  const silent = await fails("no_instance", ["status"]);
  assert.deepEqual(names(silent), [client.url]);
  await client.close();
  await first.running.stop();
  await second.running.stop();
}
