import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { LEVEL } from "@snowblocks/api-client";
import type { Browser, Locator, Request } from "playwright";

import { edit, remove, watchRail } from "./block-edits.mts";
import {
  add,
  added,
  sales,
  follow,
  hold,
  reader,
  visit,
  type Block,
  type Change,
  type Place,
  type Snapshot,
  type Visitor,
} from "./blocks.mts";
import { inLanes, launch, leave, post, setVisible, webOrigin } from "./support.mts";
import { expect, seedTeam, seenIn, signIn, type Point } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export type Batch = Point & { after: number; role: string; changes: Change[] };
/** What it says, apart from the mark of its position. `recovery.mts` is about those. */
export const unmarked = (text: string) => {
  const { after, position, role, changes } = JSON.parse(text) as Batch;
  return { after, position, role, changes };
};
type Person = Awaited<ReturnType<typeof signIn>>;

/** Long enough for a slow computer, and well under the time a quiet request waits. */
const prompt = 2000;

export const ask = (place: Place, after: number, wait = true, role?: string) =>
  place.send("blocks/changes", { workspace: place.context, after, wait, role });
export const batch = async (response: Response | Promise<Response>) =>
  unmarked(await expect(await response, 200));

/** Asks again after each quiet wait or while PostgreSQL is away, as a client does. */
async function hears(place: Place, after: number, limit = 60_000) {
  const started = performance.now();
  for (;;) {
    const asked = performance.now();
    const response = await ask(place, after);
    if (response.status === 503 && asked - started < limit) {
      await delay(200);
      continue;
    }
    const answer = await batch(response);
    if (answer.changes.length || performance.now() - started > limit) return answer;
    // An empty answer before the end of the wait, which is 8 seconds, was caused by something else.
    assert(performance.now() - asked > 7000, "The reader was answered with nothing to say");
  }
}

/** Fails unless `work` finishes in time. Returns how long it took. */
export async function promptly(work: Promise<unknown>, what: string, limit = prompt) {
  const started = performance.now();
  const late = delay(limit, undefined, { ref: false }).then(() =>
    assert.fail(what + " took too long"),
  );
  await Promise.race([work, late]);
  return Math.round(performance.now() - started);
}
export async function stillWaiting(work: Promise<unknown>, ms: number) {
  const answered = await Promise.race([work.then(() => true), delay(ms, false)]);
  assert.equal(answered, false, "The reader was answered with nothing to say");
}

/**
 * Every byte one waiting reader receives, headers and all. `people` is what it was told before, as the
 * page says it. Without it, a reader who arrives after the change waits for the next one.
 */
export function tap(url: string, person: Person, place: Place, after: number, people?: string) {
  const { host, port } = new URL(url);
  const seen = seenIn(place.context.workspace_id);
  const body = JSON.stringify({ workspace: place.context, after, seen, wait: true, people });
  const socket = connect(Number(port), "127.0.0.1");
  let bytes = "";
  socket.setEncoding("latin1").on("data", (chunk: string) => (bytes += chunk));
  const { workspace_id } = place.context;
  socket.write(
    [
      `POST /api/workspaces/${workspace_id}/blocks/changes HTTP/1.1`,
      ...[`Host: ${host}`, `Origin: ${url}`, `Cookie: ${person.cookie}`, "Connection: close"],
      ...Object.entries(LEVEL).map(([name, level]) => `${name}: ${level}`),
      ...["Content-Type: application/json", `Content-Length: ${String(body.length)}`, "", body],
    ].join("\r\n"),
  );
  return { bytes: () => bytes, ended: once(socket, "close") };
}

/** Readers that wait for changes: what they get, when, and when they get nothing. */
export async function checkLive(database: Postgres) {
  const read = reader(database);
  const { running, instance_id } = await seedTeam(database, "live");
  const { url } = running;
  const person = (username: string) => signIn(url, instance_id, username);
  const alex = await person("alex");
  const cam = await person("cam");
  const north = await alex.enter("North");
  const south = await alex.enter("South");
  const camNorth = await cam.enter("North");
  const connections = () =>
    Number(
      database.sql(
        "SELECT count(*) FROM pg_stat_activity WHERE application_name='snowblocks-server'",
      ),
    );
  const now = async () => (await read(north)).position;

  // A list and the changes after it make the current list, wherever one starts.
  const lists: Snapshot[] = [await read(north)];
  const { block } = await added(await add(north, sales));
  lists.push(await read(north));
  const wiki = await added(await add(north, { ...sales, name: "Wiki" }));
  lists.push(await read(north));
  await added(await edit(north, block, { name: "Deals" }));
  lists.push(await read(north));
  await expect(await remove(north, wiki.block), 200);
  const current = await read(camNorth);
  for (const list of lists) {
    const missed = await batch(ask(camNorth, list.position));
    assert.equal(missed.after, list.position);
    assert.equal(missed.position, current.position);
    assert.deepEqual(follow(list, missed.changes), current);
  }
  const nothing = {
    ...{ after: current.position, position: current.position },
    ...{ role: "editor", changes: [] },
  };
  assert.deepEqual(await batch(ask(camNorth, current.position, false)), nothing);

  // A position this workspace never had, or whose history has a hole, gets no guess.
  const refused = { error: "history_unavailable" };
  for (const after of [-1, current.position + 1])
    await expect(await ask(camNorth, after), 409, refused);
  database.sql(
    "CREATE TABLE aside AS SELECT * FROM changes WHERE position = 3; DELETE FROM changes WHERE position = 3",
  );
  await expect(await ask(camNorth, 1), 409, refused);
  assert.equal((await batch(ask(camNorth, 3))).changes.length, 1);
  database.sql("INSERT INTO changes SELECT * FROM aside; DROP TABLE aside");
  await expect(
    await camNorth.send("blocks/changes", { workspace: south.context, after: 0, wait: true }),
    400,
  );
  await expect(await ask({ ...camNorth, context: { ...south.context, actor: cam.actor } }, 0), 400);

  // Bea waits in South while everything below happens in North.
  const beaSouth = await (await person("bea")).enter("South");
  const elsewhere = hears(beaSouth, (await read(beaSouth)).position);

  // Whoever waits hears of each commit, and only of that.
  const delays: number[] = [];
  for (let i = 0; i < 20; i++) {
    const saved = await read(north);
    const after = saved.position;
    const waiting = batch(ask(camNorth, after));
    // From before the reader looks to well after it began to wait.
    await delay(5 * i);
    const change = await added(await edit(north, saved.blocks[0]!, { name: `Name ${String(i)}` }));
    delays.push(await promptly(waiting, "A commit"));
    assert.deepEqual(await waiting, {
      after,
      position: after + 1,
      role: "editor",
      changes: [change],
    });
  }
  const latest = async () => (await read(north)).blocks[0]!;
  const rename = async (name: string) => added(await edit(north, await latest(), { name }));

  // The change commits after the reader looked and before it started to wait.
  const original = database.sql("SELECT pg_get_functiondef('active_membership'::regproc)");
  const slow = original.replace(
    "FUNCTION public.active_membership",
    "FUNCTION public.active_membership_now",
  ).concat(`;
      CREATE OR REPLACE FUNCTION active_membership(token bytea, intended_instance text,
        intended_account text, intended_workspace text, intended_membership text)
      RETURNS TABLE (session_id uuid, workspace_id uuid, membership_id uuid, role text)
      LANGUAGE plpgsql AS $$ BEGIN
        IF intended_account = '${cam.actor.account_id}' THEN PERFORM pg_sleep(0.5); END IF;
        RETURN QUERY SELECT * FROM active_membership_now(
          token, intended_instance, intended_account, intended_workspace, intended_membership);
      END $$`);
  const before = await now();
  const target = await latest();
  database.sql(slow);
  const looking = batch(ask(camNorth, before));
  await delay(200);
  const between = await added(await edit(north, target, { name: "Between" }));
  await promptly(looking, "A commit between the read and the wait");
  assert.deepEqual((await looking).changes, [between]);
  database.sql(original);

  // Nothing is said about a change before it commits. When the person who asked for it goes
  // before that, nothing is saved, and whoever waits is not disturbed.
  database.sql(hold("NEW.block->>'name' = 'Held'"));
  const started = await now();
  const held = batch(ask(camNorth, started));
  const leaving = new AbortController();
  const body = JSON.stringify({
    ...{ workspace: north.context, operation_id: crypto.randomUUID(), block_id: block.block_id },
    ...{ version: (await latest()).version, set: { name: "Held" } },
    seen: seenIn(north.context.workspace_id),
  });
  const send = (signal?: AbortSignal) =>
    fetch(`${url}/api/workspaces/${north.context.workspace_id}/blocks/edit`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: url, cookie: alex.cookie },
      ...{ body, signal: signal ?? null },
    });
  const abandoned = send(leaving.signal).then(
    () => assert.fail("The change did not wait"),
    () => {},
  );
  await stillWaiting(held, 400);
  leaving.abort();
  await abandoned;
  // Longer than the change was held for.
  await stillWaiting(held, 1500);
  assert.equal(await now(), started, "A change nobody waited for was saved");
  database.sql("DROP TRIGGER hold ON changes");
  // The client sends the same operation again. It is saved once, however often it arrives.
  const repeated = await added(await send());
  assert.deepEqual(await added(await send()), repeated);
  await promptly(held, "The operation that was sent again");
  assert.deepEqual((await held).changes, [repeated]);
  assert.equal(await now(), started + 1);

  // PostgreSQL drops the connection that reports commits. A change made before it
  // is back still arrives.
  const uninformed = batch(ask(camNorth, await now()));
  await delay(100);
  database.sql(
    "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE query LIKE 'LISTEN %'",
  );
  const unheard = await rename("Unheard");
  await promptly(uninformed, "A commit while nothing listened", 3000);
  assert.deepEqual((await uninformed).changes, [unheard]);
  // The same when all of PostgreSQL goes away and comes back while someone waits.
  const through = batch(ask(camNorth, await now()));
  await delay(100);
  database.stop();
  database.start();
  const returned = await rename("After PostgreSQL returned");
  await promptly(through, "A commit after PostgreSQL returned", 4000);
  assert.deepEqual((await through).changes, [returned]);

  // Another business is neither reported nor taken for something missed.
  const northOnly = tap(url, cam, camNorth, await now());
  await delay(100);
  await added(await add(south, { ...sales, name: "Orchard ledger" }));
  await stillWaiting(northOnly.ended, 300);
  const after = await now();
  const next = await rename("After Orchard");
  await promptly(northOnly.ended, "A commit after one elsewhere");
  assert(!northOnly.bytes().includes("Orchard ledger"));
  assert.deepEqual(unmarked(northOnly.bytes().split("\r\n\r\n")[1]!), {
    ...{ after, position: after + 1, role: "editor", changes: [next] },
  });
  // Bea works there and was told.
  assert.equal((await elsewhere).changes.length, 1);

  // Access ends while Cam waits. Cam hears that, and nothing written since.
  const row = "account_id=(SELECT id FROM accounts WHERE username='cam')";
  const inNorth = `${row} AND workspace_id=(SELECT id FROM workspaces WHERE name='North')`;
  const join = `INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, 'editor' FROM workspaces w, accounts a
    WHERE w.name='North' AND a.username='cam'`;
  const session = async (who: Person) => {
    const all = (await (await post(url, "sessions", who.actor, who.cookie)).json()) as {
      id: string;
      current: boolean;
    }[];
    return all.find((s) => s.current)!.id;
  };
  const quietly = (sql: string) => database.sql(`SET session_replication_role = replica; ${sql}`);
  const endings: Record<string, [number, (who: Person) => Promise<unknown>, boolean]> = {
    removed: [
      403,
      async () => {
        const members = JSON.parse(await expect(await north.list(), 200)) as Parameters<
          typeof north.remove
        >[0][];
        const member = members.find((m) => m.username === "cam")!;
        await expect(await north.remove(member), 204);
      },
      true,
    ],
    rejoined: [
      403,
      async () => database.sql(`DELETE FROM memberships WHERE ${inNorth}; ${join}`),
      true,
    ],
    "signed out": [
      401,
      async (who) =>
        expect(
          await post(
            url,
            "sessions/revoke",
            { actor: who.actor, session_id: await session(who) },
            who.cookie,
          ),
          204,
        ),
      true,
    ],
    // Nothing announces these. What they may read is decided when it is read.
    "removed unannounced": [
      403,
      async () => quietly(`DELETE FROM memberships WHERE ${inNorth}`),
      false,
    ],
    expired: [
      401,
      async () => database.sql(`UPDATE sessions SET expires_at=now() WHERE ${row}`),
      false,
    ],
  };
  for (const [name, [status, end, announced]] of Object.entries(endings)) {
    const who = await person("cam");
    const place = await who.enter("North");
    const position = await now();
    const waiting = tap(url, who, place, position);
    await delay(100);
    await end(who);
    if (announced) await promptly(waiting.ended, `${name}: the end of access`);
    await rename("Confidential");
    await promptly(waiting.ended, `${name}: the refusal`);
    assert.match(waiting.bytes(), new RegExp(`^HTTP/1.1 ${String(status)} `), name);
    // Both when access ended and later, wherever they continue from.
    const later = await ask(place, position);
    assert.equal(later.status, status, name);
    for (const bytes of [waiting.bytes(), await later.text()])
      for (const secret of ["Confidential", "sales.example", block.block_id, '"position"'])
        assert(!bytes.includes(secret), `${name}: the reader still got ${secret}`);
    database.sql(`DELETE FROM memberships WHERE ${inNorth}; ${join}`);
  }
  // Another role reads the same blocks. Cam hears of it at once, wherever they wait. An Editor
  // beside them, who sees the people too, hears only that something changed.
  const devIs = (role: string) =>
    database.sql(`UPDATE memberships m SET role = '${role}' FROM accounts a, workspaces w
      WHERE a.id = m.account_id AND w.id = m.workspace_id
        AND a.username = 'dev' AND w.name = 'North'`);
  devIs("editor");
  const viewer = await (await person("cam")).enter("North");
  const teammate = await (await person("dev")).enter("North");
  const since = await now();
  const demoted = batch(ask(viewer, since));
  const others = tap(url, await person("dev"), teammate, since);
  await delay(100);
  database.sql(`UPDATE memberships SET role='viewer' WHERE ${inNorth}`);
  await promptly(demoted, "Another role");
  assert.deepEqual(await demoted, { after: since, position: since, role: "viewer", changes: [] });
  await promptly(others.ended, "Another role of a teammate");
  assert.deepEqual(unmarked(others.bytes().split("\r\n\r\n")[1]!), {
    ...{ after: since, position: since, role: "editor", changes: [] },
  });
  assert(!others.bytes().includes("viewer"), "The answer says what happened to Cam");
  // It can change between two questions, so each says which role the page shows.
  const late = batch(ask(viewer, since, true, "editor"));
  await promptly(late, "A role that changed before the question");
  assert.equal((await late).role, "viewer");
  // Once the page knows it, the next question waits as before.
  const seenBy = batch(ask(viewer, since, true, "viewer"));
  await stillWaiting(seenBy, 200);
  const seen = await rename("Seen by a Viewer");
  assert.deepEqual((await seenBy).changes, [seen]);
  devIs("admin");

  // Many people wait without keeping anyone else from the database.
  const position = await now();
  const crowd = Array.from({ length: 60 }, () => batch(ask(viewer, position)));
  const hushed = (async () => {
    const started = performance.now();
    const place = await alex.enter("South");
    const { position: at } = await read(place);
    return { reply: await batch(ask(place, at)), at, ms: performance.now() - started };
  })();
  await delay(500);
  assert(connections() <= 9, "Waiting readers hold database connections");
  for (let i = 0; i < 12; i++) assert.equal(await now(), position);
  // Nor from asking for changes, which only a few do at the same moment.
  await promptly(batch(ask(viewer, position, false)), "An answer while others wait");
  // They can all come at once, as after a restart, and nobody is turned away.
  // Each opens a connection. On macOS the system resets those beyond 128 that the server
  // has not accepted yet, so there are fewer. The database has eight for all of them.
  const { workspace, context } = viewer;
  await Promise.all([
    ...Array.from({ length: 35 }, () => viewer.send("blocks", { workspace: context })),
    ...Array.from({ length: 35 }, () => ask(viewer, position, false)),
    ...Array.from({ length: 35 }, () => viewer.open()),
  ]).then((replies) =>
    assert.deepEqual(
      replies.filter((r) => !r.ok).map((r) => r.status),
      [],
      `Not everyone got into ${workspace!.name}`,
    ),
  );
  const forAll = await rename("For everyone");
  const all = await Promise.all(crowd);
  for (const reply of all) assert.deepEqual(reply.changes, [forAll]);

  // With nothing to say, the answer still comes within the time a proxy allows.
  const { reply, at, ms } = await hushed;
  assert.deepEqual(reply, { after: at, position: at, role: "owner", changes: [] });
  assert(ms > 5000 && ms < 10000, `A quiet reader waited ${String(ms)} ms`);

  // Stopping does not wait for them, and the next run continues the same history.
  const last = await now();
  const waiting = Array.from({ length: 60 }, () => ask(viewer, last).catch(() => {}));
  await delay(300);
  await promptly(running.stop(), "Stopping with readers waiting", 1500);
  await Promise.all(waiting);
  const restarted = await launch(database);
  const again = await (await signIn(restarted.url, instance_id, "alex")).enter("North");
  const resumed = batch(ask(again, last));
  await delay(100);
  const resumedBy = await added(
    await edit(again, (await read(again)).blocks[0]!, { name: "Resumed" }),
  );
  await promptly(resumed, "A commit after a restart");
  assert.deepEqual((await resumed).changes, [resumedBy]);
  await restarted.stop();

  const logs =
    running.logs() +
    restarted.logs() +
    readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of ["sales.example", "Confidential", "Orchard", block.block_id])
    assert(!logs.includes(value), "Private block data in diagnostics");
}

const wide = { width: 1200, height: 768 };
const isList = (request: { url: () => string }) => request.url().endsWith("/blocks");
const isFeed = (request: { url: () => string }) => request.url().endsWith("/blocks/changes");

/** What a second person sees of the first one's changes, without a reload. */
export async function browserLive(database: Postgres, browser: Browser) {
  const read = reader(database);
  const { running, instance_id } = await seedTeam(database, "live-browser");
  const { url } = running;
  const origin = await webOrigin("127.0.0.1", url);
  const alex = await signIn(url, instance_id, "alex");
  const north = await alex.enter("North");
  const south = await alex.enter("South");
  const address = ({ context }: Place) =>
    `${origin}/instances/${instance_id}/workspaces/${context.workspace_id}`;
  const create = async (name: string, place = north) =>
    (await added(await add(place, { ...sales, name }))).block;
  const rename = async (id: string, name: string) => {
    const saved = (await read(north)).blocks.find((b) => b.block_id === id)!;
    return (await added(await edit(north, saved, { name }))).block;
  };
  const salesSouth = await create("Orchard", south);

  let arriving: Promise<unknown> = Promise.resolve();
  /** Cam's page, on a block if one is given, with the requests it made. */
  async function start(block?: Block, username = "cam", viewport = wide) {
    const link = block ? `${address(north)}?page=block-${block.block_id}` : address(north);
    // One at a time, because the instance limits how many it checks at once.
    const arrival = arriving.then(() => visit(browser, link, "North", username, viewport));
    arriving = arrival.catch(() => {});
    const visitor = await arrival;
    const { page } = visitor;
    if (block) await visitor.heading(block.name);
    const requests: { list: number; feed: number[] } = { list: 0, feed: [] };
    page.on("request", (request) => {
      if (isList(request)) requests.list++;
      if (isFeed(request)) requests.feed.push(performance.now());
    });
    let open: Request | undefined;
    page.on("request", (request) => {
      if (isFeed(request)) open = request;
    });
    for (const end of ["requestfinished", "requestfailed"] as const)
      page.on(end as "requestfinished", (request) => {
        if (request === open) open = undefined;
      });
    return {
      ...visitor,
      requests,
      /** Wait until the page asks for changes, so that it has its list. */
      following: () => page.waitForRequest(isFeed),
      /**
       * Change something, until the page has heard of it and its next request waits for
       * more. Right after a new list it asks once without waiting, and then pauses.
       */
      waiting: async (change: () => Promise<unknown>) => {
        const before = open;
        await change();
        for (let quiet = 0, last = before; quiet < 150; quiet += 10) {
          const now = open;
          const waits = now && (now.postDataJSON() as { wait: boolean }).wait;
          if (!waits || now === before || now !== last) quiet = 0;
          last = now;
          await page.waitForTimeout(10);
        }
      },
      /**
       * Look at the page again, which ends a request that waits and asks at once. The other
       * cases change this workspace too, so no change is sure to be the one that ends it.
       */
      look: () => page.evaluate(() => window.dispatchEvent(new Event("focus"))),
      /** Wait until no request for changes is on its way. */
      unconnected: async () => {
        for (let waited = 0; open; waited += 10) {
          assert(waited < 2000, "The page still asks for changes");
          await page.waitForTimeout(10);
        }
      },
      focused: (what: Locator) => what.and(page.locator(":focus")).waitFor(),
    };
  }
  /** Rename a block, and wait until a page shows it. */
  async function shows(block: Block, name: string, shown: () => Promise<unknown>) {
    await rename(block.block_id, name);
    await promptly(shown(), `A rename to ${name}`);
  }

  const cases: Record<string, () => Promise<Visitor>> = {
    // Every place that names the block follows, and the person is left where they were.
    "everywhere at once": async () => {
      const block = await create("Pipeline");
      const cam = await start(block);
      const { page } = cam;
      await cam.button("New tab").press("Enter");
      await cam.heading("Welcome back, cam");
      cam.requests.list = 0;
      await shows(block, "Pipeline A", () =>
        Promise.all([
          cam.tile("Pipeline A").waitFor(),
          page.getByRole("tab", { name: "Pipeline A" }).waitFor(),
          page.getByRole("region", { name: "Recently visited" }).getByText("Pipeline A").waitFor(),
        ]),
      );
      // The keyboard stays on the button whose name changes under it.
      await cam.tile("Pipeline A").focus();
      await shows(block, "Pipeline B", () => cam.focused(cam.tile("Pipeline B")));
      await cam.tile("Pipeline B").press("Enter");
      await cam.heading("Pipeline B");
      // Search keeps what is typed, the keyboard and the highlighted result.
      await page.waitForTimeout(100);
      await page.keyboard.press("Control+k");
      const input = page.getByRole("combobox");
      const selected = page.getByRole("option", { selected: true });
      await input.fill("pipeline");
      const extra = await create("Pipeline review");
      await page.getByRole("option", { name: "Pipeline review" }).waitFor();
      await input.press("ArrowDown");
      await selected.filter({ hasText: "Pipeline review" }).waitFor();
      const third = await create("Pipeline archive");
      await page.getByRole("option", { name: "Pipeline archive" }).waitFor();
      await rename(block.block_id, "Pipeline C");
      await page.getByRole("option", { name: "Pipeline C" }).waitFor();
      await selected.filter({ hasText: "Pipeline review" }).waitFor();
      await cam.focused(input);
      assert.equal(await input.inputValue(), "pipeline");
      await input.press("Escape");
      await page.getByRole("dialog").waitFor({ state: "hidden" });

      // A removal takes the block from everywhere. The keyboard is not lost with it.
      await page.waitForTimeout(100);
      await cam.tile("Pipeline review").focus();
      await expect(await remove(north, extra), 200);
      await promptly(cam.tile("Pipeline review").waitFor({ state: "detached" }), "A removal");
      await cam.focused(page.locator("#sheet"));
      await cam.tile("Pipeline C").waitFor();
      await expect(await remove(north, third), 200);
      await expect(
        await remove(
          north,
          (await read(north)).blocks.find((b) => b.block_id === block.block_id)!,
        ),
        200,
      );
      await promptly(cam.heading("Block unavailable"), "The removal of the open block");
      await page.waitForFunction(
        (id) => !JSON.stringify(localStorage).includes(`"recent":["block-${id}`),
        block.block_id,
      );
      assert.equal(cam.requests.list, 0, "The page read its list again");
      return cam;
    },

    // Nothing answers for longer than any check takes to fail. The workspace stays, and
    // is current again soon after the connection returns, without anyone doing anything.
    "a lost connection": async () => {
      const block = await create("Offline");
      const cam = await start(block, "cam", { width: 320, height: 568 });
      const { page } = cam;
      await page.clock.install();
      await page.reload();
      await cam.heading("Offline");
      const stale = page.getByText(/What you see may be out of date/);
      await rename(block.block_id, "Offline once");
      await cam.heading("Offline once");
      const tries: number[] = [];
      await page.route("**/api/**", (route) => {
        tries.push(performance.now());
        return route.abort();
      });
      await cam.look();
      await stale.waitFor();
      for (let i = 0; i < 3; i++) {
        await page.clock.fastForward(35000);
        await page.waitForTimeout(100);
        await cam.heading("Offline once");
        assert.equal(await page.getByText("Connection lost").count(), 0);
      }
      const before = tries.length;
      await page.getByRole("tabpanel").getByRole("button", { name: "Retry" }).tap();
      await page.waitForTimeout(100);
      assert(tries.length > before, "Retry did not try again");
      await rename(block.block_id, "Online");
      await page.unroute("**/api/**");
      await promptly(cam.heading("Online"), "Coming back", 2500);
      await stale.waitFor({ state: "detached", timeout: 1000 });
      return cam;
    },

    // Nobody looks at a hidden page, so it holds no connection. It catches up when shown.
    hidden: async () => {
      const block = await create("Pocket");
      const cam = await start(block);
      const { page } = cam;
      await cam.waiting(() => rename(block.block_id, "Pocket watch"));
      await setVisible(page, false);
      await cam.unconnected();
      cam.requests.feed.length = 0;
      await rename(block.block_id, "Pocketed");
      await page.waitForTimeout(700);
      await cam.heading("Pocket watch");
      assert.equal(cam.requests.feed.length, 0, "A hidden page kept asking");
      await setVisible(page, true);
      await promptly(cam.heading("Pocketed"), "Catching up");
      await shows(block, "Awake", () => cam.heading("Awake"));
      return cam;
    },

    // The instance was updated, and this page is still from before. It has to load again, and
    // until then it shows nothing that it could misread and keeps what someone types.
    "from an earlier version": async () => {
      const block = await create("Early");
      const cam = await start(block, "dev");
      const { page, button } = cam;
      await button("Edit").press("Enter");
      const field = page.getByLabel("Name", { exact: true });
      await field.fill("Typed before");
      const feeds = (url: URL) => /\/blocks(\/changes)?$/.test(url.pathname);
      // The page is of today until it has heard of the first change. Other changes in the workspace
      // can end the question that waits, so only that answer decides.
      let old = false;
      await page.route(feeds, async (route) => {
        const headers = route.request().headers();
        if (old) return route.continue({ headers: { ...headers, "snowblocks-level": "1" } });
        const response = await route.fetch();
        old = (await response.text()).includes("Early bird");
        await route.fulfill({ response });
      });
      const refused = page.waitForResponse((r) => isFeed(r) && r.status() === 409);
      const asked = cam.following();
      await cam.look();
      await asked;
      await create("Somebody else’s");
      await rename(block.block_id, "Early bird");
      await refused;
      await rename(block.block_id, "Of a newer version");
      await delay(500);
      assert.equal(await field.inputValue(), "Typed before");
      await page.keyboard.press("Escape");
      const notice = page.getByRole("alert").filter({ hasText: "Snowblocks was updated." });
      await notice.waitFor();
      await cam.heading("Early bird");
      await page.unroute(feeds);
      await button("Reload").press("Enter");
      await cam.heading("Of a newer version");
      assert.equal(await notice.count(), 0);
      return cam;
    },

    // An answer for North arrives when Cam is already in South.
    "another workspace": async () => {
      const block = await create("Northern");
      const cam = await start(block);
      const { page } = cam;
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      let taken = () => {};
      const answered = new Promise<void>((resolve) => (taken = resolve));
      await page.route(
        `**/${north.context.workspace_id}/blocks/changes`,
        async (route) => {
          const response = await route.fetch();
          taken();
          await held;
          await route.fulfill({ response }).catch(() => {});
        },
        { times: 1 },
      );
      const following = cam.following();
      await rename(block.block_id, "Northern lights");
      await following;
      await rename(block.block_id, "Northern star");
      await answered;
      await page.evaluate((to) => {
        history.pushState(null, "", to);
        window.dispatchEvent(new PopStateEvent("popstate"));
      }, address(south));
      await cam.tile("Orchard").waitFor();
      const shown = await watchRail(page);
      release();
      const saved = (await read(south)).blocks.find((b) => b.block_id === salesSouth.block_id)!;
      await added(await edit(south, saved, { name: "Orchard ledger" }));
      await promptly(cam.tile("Orchard ledger").waitFor(), "A rename in South");
      assert(!(await shown()).some((name) => name.startsWith("Northern")));
      await added(await edit(south, (await read(south)).blocks[0]!, { name: "Orchard" }));
      return cam;
    },

    // Eight windows share the six connections HTTP/1.1 allows. All stay live, and
    // the last one can still save.
    "many windows": async () => {
      const block = await create("Crowded");
      const dev = await start(block, "dev");
      const pages = [dev.page];
      for (let i = 0; i < 7; i++) {
        const page = await dev.context.newPage();
        page.setDefaultTimeout(7000);
        await page.goto(dev.page.url());
        await page.getByRole("heading", { name: "Crowded", exact: true }).waitFor();
        pages.push(page);
      }
      const all = (name: string) =>
        Promise.all(
          pages.map((page) => page.getByRole("heading", { name, exact: true }).waitFor()),
        );
      await dev.page.waitForTimeout(500);
      await shows(block, "Crowded again", () => all("Crowded again"));
      const page = pages.at(-1)!;
      await page.getByRole("button", { name: "Edit", exact: true }).press("Enter");
      const field = page.getByLabel("Name", { exact: true });
      await field.fill("Saved by Dev");
      await field.press("Enter");
      await promptly(all("Saved by Dev"), "A save from one of eight windows", 3000);
      return dev;
    },
  };
  /** These change someone's access, so each runs alone. */
  const alone: typeof cases = {
    // Whoever may only read is told of a removal all the same.
    "a Viewer looks on": async () => {
      const block = await create("Retired");
      database.sql(`UPDATE memberships m SET role='viewer' FROM accounts a, workspaces w
        WHERE a.id=m.account_id AND w.id=m.workspace_id AND w.name='North' AND a.username='cam'`);
      const cam = await start(block);
      await cam.tile("Retired").waitFor();
      await expect(await remove(north, block), 200);
      await promptly(cam.heading("Block unavailable"), "A removal for a Viewer");
      await cam.tile("Retired").waitFor({ state: "detached" });
      return cam;
    },
    "access ends": async () => {
      const block = await create("Private");
      const cam = await start(block);
      database.sql(`DELETE FROM memberships m USING accounts a, workspaces w WHERE a.id=m.account_id
        AND w.id=m.workspace_id AND w.name='North' AND a.username='cam'`);
      await promptly(cam.heading("Your access to this workspace ended"), "The end of access");
      await rename(block.block_id, "Confidential");
      await cam.page.waitForTimeout(300);
      const content = await cam.page.content();
      for (const value of ["Private", "Confidential", "North"])
        assert(!content.includes(value), `${value} is still on the page`);
      return cam;
    },
    "signed out elsewhere": async () => {
      const block = await create("Session");
      const dev = await start(block, "dev");
      await dev.page.waitForTimeout(200);
      database.sql(
        "DELETE FROM sessions WHERE account_id=(SELECT id FROM accounts WHERE username='dev')",
      );
      await promptly(dev.says("Your session ended. Sign in again."), "The end of a session");
      assert(!(await dev.page.content()).includes('Session"'));
      return dev;
    },
  };
  const run = async (one: () => Promise<Visitor>) => leave(await one());
  await inLanes(cases, run);
  await inLanes(alone, run, 1);
  await running.stop();
}
