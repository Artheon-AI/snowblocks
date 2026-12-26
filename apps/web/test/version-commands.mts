// The command line at an instance that is updated: who may ask for it, and what every other command
// does meanwhile.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { released, shell, type Problem } from "./shell.mts";
import { currentActor, post, sessionCookie, stand, workspacePassword } from "./support.mts";
import { expect, seedTeam } from "./team.mts";
import { startReleases, updates, versions } from "./updates.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Version = { running: string; daily: boolean; newest: { version: string } | null };

export async function checkVersionCommands(database: Postgres) {
  const releases = await startReleases(versions.new, ["Accounts have <b>names</b> and photos."]);
  const service = updates(database, releases.url, versions.new);
  const team = await seedTeam(database, "version-code", undefined, service.hosting);
  let running = team.running;
  const { url } = running;
  /** What answers in front of a server while nothing runs behind it. */
  let isDeaf = false;
  /** Whether what answers takes only newer programs than this one. */
  let isAhead = false;
  /** How many of the next answers break off, as when a server stops while it is asked. */
  let broken = 0;
  const proxy = await stand(async (request, response) => {
    if (broken > 0) {
      broken--;
      return void request.socket.destroy();
    }
    if (isDeaf && request.url === "/api/version") return void response.writeHead(500).end();
    if (isAhead && request.url === "/api/health") {
      const health = { status: "ok", api_level: 99, oldest_client_level: 99 };
      return void response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify(health));
    }
    const real = await fetch(url + request.url!, {
      method: request.method!,
      headers: {
        "content-type": "application/json",
        ...(request.headers.authorization && { authorization: request.headers.authorization }),
      },
      ...(request.method !== "GET" && { body: Buffer.concat(await request.toArray()) }),
    }).catch(() => undefined);
    response.writeHead(real?.status ?? 502, { "content-type": "application/json" });
    response.end(await real?.text());
  });
  const { run, inTerminal, elsewhere } = shell(database, url);
  const as = (who: string) => ({
    program: released,
    env: { SNOWBLOCKS_CONFIG_DIR: `${elsewhere}/${who}` },
  });
  async function done<Answer>(args: string[], who = "alex") {
    const { code, output, notes } = await run(args, as(who));
    assert.equal(code, 0, output);
    return { answer: JSON.parse(output) as Answer, notes };
  }
  async function fails(expected: number, args: string[], who = "alex") {
    const { code, output } = await run(args, as(who));
    assert.equal(code, expected, output);
    return JSON.parse(output) as Problem & { reason?: string; version?: string };
  }
  /** Alex works through the proxy too, from a terminal of its own. */
  const people = [
    ["alex", "alex", url],
    ["dev", "dev", url],
    ["alex", "behind", proxy.url],
  ] as const;
  for (const [who, terminal, address] of people) {
    const login = { instance_id: team.instance_id, username: who, password: workspacePassword };
    const cookie = sessionCookie(await post(url, "sign-in", login));
    const { answer: link } = await done<{ link: string; next_command: string }>(
      ["login", address],
      terminal,
    );
    const request = link.link.slice(-32);
    const answer = { actor: await currentActor(url, cookie), request, allow: true };
    await expect(await post(url, "terminal-sign-in/answer", answer, cookie), 204);
    await done(link.next_command.split(" ").slice(1), terminal);
  }

  // Dev administers a workspace, not the instance.
  for (const args of ["show", "check", "daily off", "update --yes"]) {
    const refused = await fails(1, ["version", ...args.split(" ")], "dev");
    assert.partialDeepStrictEqual(refused, { outcome: "refused", error: "forbidden" });
  }
  assert.equal(service.asked(), false);
  assert.equal(releases.asked(), 0);

  // Nobody asked GitHub yet, and an administrator can.
  assert.equal((await done<Version>(["version", "show"])).answer.newest, null);
  assert.equal((await done<Version>(["version", "check"])).answer.newest?.version, versions.new);
  const { text } = await inTerminal(["version", "show"], as("alex"));
  assert.match(
    text,
    new RegExp(
      `${versions.new} is available\\.[^]*<b>names</b>[^]*/tag/v${versions.new}[^]*version update`,
    ),
  );
  await done(["version", "daily", "off"]);
  assert.equal((await done<Version>(["version", "show"])).answer.daily, false);

  const unconfirmed = await fails(2, ["version", "update"]);
  assert.equal(unconfirmed.error, "not_confirmed");
  assert.match(unconfirmed.next, new RegExp(`from ${versions.old} to ${versions.new}`));
  assert.equal(service.asked(), false);

  // Somebody watches, and somebody else goes on working while it is away.
  await done(["block", "add", "Before", "https://before.example", "-w", "North"], "dev");
  const watching = Promise.withResolvers<void>();
  const watch = ["block", "watch", "-w", "North", "--changes", "1", "--seconds", "35"];
  const watched = run(watch, {
    ...as("dev"),
    onNote: (notes) => notes.includes("Watching") && watching.resolve(),
  });
  await watching.promise;
  const updated = run(["version", "update", "--yes"], as("alex"));
  await service.noticed();
  /** Starts it, and goes on once it says that it waits. */
  async function waits(args: string[], instead?: string) {
    const said = Promise.withResolvers<void>();
    const how = { ...as("dev"), onNote: () => said.resolve() };
    const ended = run(args, instead ? { ...how, url: instead } : how);
    await Promise.race([said.promise, ended]);
    return { ended };
  }
  let [entered, added]: Awaited<ReturnType<typeof waits>>[] = [];
  const meanwhile = async () => (entered = await waits(["login", proxy.url], proxy.url));
  const behind = async () => {
    added = await waits(["block", "add", "Meanwhile", "https://while.example", "-w", "North"]);
    // Who asks how it is wants an answer, and does not wait.
    const status = await fails(2, ["status"], "dev");
    assert.partialDeepStrictEqual(status, { outcome: "not_run", error: "updating" });
    assert.match(status.message, /is being updated/);
  };
  running = await service.update(running, { meanwhile, behind });
  const end = await updated;
  assert.equal(end.code, 0, end.output);
  for (const [waited, why] of [
    [added!, /Snowblocks is being updated\. Going on once it is back/],
    [entered!, /does not answer\. It may be starting or being updated\. Going on/],
  ] as const) {
    const { code, output, notes } = await waited.ended;
    assert.equal(code, 0, output);
    assert.match(notes, why);
  }
  const { output, notes } = await watched;
  assert.match(output, /"Meanwhile"/, output + notes);
  const { answer } = await done<{ blocks: { name: string }[] }>(
    ["block", "list", "-w", "North"],
    "dev",
  );
  assert.deepEqual(
    answer.blocks.map((block) => block.name),
    ["Before", "Meanwhile"],
  );

  // One that does not work says so, and why. The server is gone before the command asks again, so
  // it never hears that this is the update that it started itself.
  const second = run(["version", "update", "--yes"], as("alex"));
  await service.noticed();
  const problem = { error: "no_space", message: "The disk is full.", next: "Make room on it." };
  running = await service.update(running, { problem, meanwhile: () => delay(1500) });
  const failed = await second;
  assert.equal(failed.code, 1, failed.output);
  const why = JSON.parse(failed.output) as Problem & { reason: string; version: string };
  assert.partialDeepStrictEqual(why, {
    error: "returned",
    reason: "no_space",
    version: versions.old,
  });
  assert.match(
    why.message,
    new RegExp(`${versions.old} runs again\\. Nothing was lost\\. The disk is full\\.`),
  );

  // Through a proxy, which answers for the server while it is away. That says nothing about the
  // update, which goes on.
  const third = run(["version", "update", "--yes"], { ...as("behind"), url: proxy.url });
  await service.noticed();
  broken = 2;
  running = await service.update(running, { meanwhile: () => delay(1500) });
  const behindAProxy = await third;
  assert.equal(behindAProxy.code, 0, behindAProxy.output);
  assert.partialDeepStrictEqual(JSON.parse(behindAProxy.output), { updated: true });
  assert.equal(broken, 0);

  // The new version takes only newer programs. Then waiting does not help, and an update of this one
  // does.
  const fourth = run(["version", "update", "--yes"], { ...as("behind"), url: proxy.url });
  await service.noticed();
  isAhead = true;
  running = await service.update(running, { meanwhile: () => delay(1500) });
  const { code: old, output: outgrown } = await fourth;
  isAhead = false;
  assert.equal(old, 2, outgrown);
  const update = JSON.parse(outgrown) as Problem;
  assert.partialDeepStrictEqual(update, { outcome: "unknown", error: "client_too_old" });
  assert.match(update.message, /^The update has begun/);
  assert.doesNotMatch(update.message, /nothing/);
  assert.match(update.next, /^Update the snowblocks program on this machine/);

  // Nobody hears how the last one goes. It has begun all the same, so nobody reads that nothing was
  // changed, or starts it a second time.
  const last = run(["version", "update", "--yes"], { ...as("behind"), url: proxy.url });
  await service.noticed();
  isDeaf = true;
  const { code: unknown, output: unheard } = await last;
  assert.equal(unknown, 2, unheard);
  const goesOn = JSON.parse(unheard) as Problem;
  assert.partialDeepStrictEqual(goesOn, { outcome: "unknown", error: "still_updating" });
  assert.match(goesOn.message, /^The update has begun/);
  assert.match(goesOn.next, /^It goes on by itself\./);
  assert.match(goesOn.next_command!, /^snowblocks version show/);
  await running.stop();
  await proxy.close();
  await releases.close();
}
