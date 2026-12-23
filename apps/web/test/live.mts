import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Locator, Request } from "playwright";

import { edit, remove, watchRail } from "./block-edits.mts";
import {
  add,
  added,
  crm,
  cutOff,
  follow,
  hold,
  reader,
  startOver,
  visit,
  type Block,
  type Change,
  type Place,
  type Snapshot,
  type Visitor,
} from "./blocks.mts";
import { capture } from "./station.mts";
import { launch, post, setVisible, webOrigin } from "./support.mts";
import { expect, fits, seedTeam, seenIn, signIn, type Point } from "./team.mts";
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

/** Every byte one waiting reader receives, headers and all. */
export function tap(url: string, person: Person, place: Place, after: number) {
  const { host, port } = new URL(url);
  const seen = seenIn(place.context.workspace_id);
  const body = JSON.stringify({ workspace: place.context, after, seen, wait: true });
  const socket = connect(Number(port), "127.0.0.1");
  let bytes = "";
  socket.setEncoding("latin1").on("data", (chunk: string) => (bytes += chunk));
  const { workspace_id } = place.context;
  socket.write(
    [
      `POST /api/workspaces/${workspace_id}/blocks/changes HTTP/1.1`,
      ...[`Host: ${host}`, `Origin: ${url}`, `Cookie: ${person.cookie}`, "Connection: close"],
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
  const { block } = await added(await add(north, crm));
  lists.push(await read(north));
  const wiki = await added(await add(north, { ...crm, name: "Wiki" }));
  lists.push(await read(north));
  await added(await edit(north, block, { name: "Sales" }));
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
  const elsewhere = batch(ask(beaSouth, (await read(beaSouth)).position));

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
  await added(await add(south, { ...crm, name: "Orchard ledger" }));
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
      for (const secret of ["Confidential", "crm.example", block.block_id, '"position"'])
        assert(!bytes.includes(secret), `${name}: the reader still got ${secret}`);
    database.sql(`DELETE FROM memberships WHERE ${inNorth}; ${join}`);
  }
  // Another role reads the same blocks. Cam hears of it at once, wherever they wait,
  // and no Editor or Viewer does. Managers do, see `checkLivePeople`.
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
  const quiet = others.bytes();
  database.sql(`UPDATE memberships SET role='viewer' WHERE ${inNorth}`);
  await promptly(demoted, "Another role");
  assert.deepEqual(await demoted, { after: since, position: since, role: "viewer", changes: [] });
  await stillWaiting(others.ended, 300);
  assert.equal(others.bytes(), quiet, "A teammate was told that something happened to Cam");
  // It can change between two questions, so each says which role the page shows.
  const late = batch(ask(viewer, since, true, "editor"));
  await promptly(late, "A role that changed before the question");
  assert.equal((await late).role, "viewer");
  // Once the page knows it, the next question waits as before.
  const seenBy = batch(ask(viewer, since, true, "viewer"));
  await stillWaiting(seenBy, 200);
  const seen = await rename("Seen by a Viewer");
  assert.deepEqual((await seenBy).changes, [seen]);
  await others.ended;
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
  const stopping = await promptly(running.stop(), "Stopping with readers waiting", 1500);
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
  for (const value of ["crm.example", "Confidential", "Orchard", block.block_id])
    assert(!logs.includes(value), "Private block data in diagnostics");
  delays.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      check: "live",
      // From the writer's own reply to the waiting reader's.
      heard_ms: { median: delays[delays.length >> 1], worst: delays.at(-1) },
      quiet_ms: Math.round(ms),
      stopped_ms: stopping,
    }),
  );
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
    (await added(await add(place, { ...crm, name }))).block;
  const rename = async (id: string, name: string) => {
    const saved = (await read(north)).blocks.find((b) => b.block_id === id)!;
    return (await added(await edit(north, saved, { name }))).block;
  };
  const delays: Record<string, number[]> = {};
  const crmSouth = await create("Orchard", south);

  const visitors: Visitor[] = [];
  /** A page always has a request waiting, also one that a test answers. */
  const leave = async ({ context, page }: Visitor) => {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await context.close();
  };
  let arriving: Promise<unknown> = Promise.resolve();
  /** Cam's page, on a block if one is given, with the requests it made. */
  async function start(block?: Block, viewport = wide, dark = false, username = "cam") {
    const link = block ? `${address(north)}?page=block-${block.block_id}` : address(north);
    // One at a time, because the instance limits how many it checks at once.
    const arrival = arriving.then(() => visit(browser, link, "North", username, viewport, dark));
    arriving = arrival.catch(() => {});
    const visitor = await arrival;
    const { page } = visitor;
    visitors.push(visitor);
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
  /** Rename a block and time how long until `page` shows it, from the writer's reply. */
  async function timed(kind: string, block: Block, name: string, shown: () => Promise<unknown>) {
    await rename(block.block_id, name);
    (delays[kind] ??= []).push(await promptly(shown(), `${kind}: a rename`));
  }

  const cases: Record<string, () => Promise<unknown>> = {
    // The list is read, the change commits, and only then does the list arrive.
    "the first change": async () => {
      const block = await create("Early");
      const cam = await start(block);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      let taken = () => {};
      const answered = new Promise<void>((resolve) => (taken = resolve));
      await cam.page.route("**/blocks", async (route) => {
        const response = await route.fetch();
        taken();
        await held;
        await route.fulfill({ response });
      });
      const reload = cam.page.reload();
      await answered;
      await reload;
      cam.requests.list = 0;
      await rename(block.block_id, "Early bird");
      release();
      await promptly(cam.heading("Early bird"), "The first change");
      await cam.tile("Early bird").waitFor();
      assert.equal(cam.requests.list, 0, "The list was read again to find the change");
      return cam;
    },

    // Every place that names the block follows, and the person is left where they were.
    "everywhere at once": async () => {
      const block = await create("Pipeline");
      const cam = await start(block);
      const { page } = cam;
      const name = (what: string) => page.getByRole("heading", { name: what, exact: true });
      await cam.button("New tab").press("Enter");
      await cam.heading("Welcome back, cam");
      cam.requests.list = 0;
      for (let i = 0; i < 10; i++) {
        const next = `Pipeline ${String(i)}`;
        await timed("browser", block, next, () =>
          Promise.all([
            cam.tile(next).waitFor(),
            page.getByRole("tab", { name: next }).waitFor(),
            page.getByRole("region", { name: "Recently visited" }).getByText(next).waitFor(),
          ]),
        );
      }
      // The keyboard stays on the button whose name changes under it.
      await cam.tile("Pipeline 9").focus();
      await timed("browser", block, "Pipeline A", () => cam.focused(cam.tile("Pipeline A")));
      await cam.tile("Pipeline A").press("Enter");
      await name("Pipeline A").waitFor();
      const link = page.getByRole("link", { name: /^Open / });
      await link.focus();
      await timed("browser", block, "Pipeline B", () => name("Pipeline B").waitFor());
      await cam.focused(link);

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

    // A position can belong to something this person may not see. That is no gap.
    "a private change": async () => {
      const block = await create("Shared");
      const cam = await start(block);
      const { page } = cam;
      let hidden = 0;
      await page.route("**/blocks/changes", async (route) => {
        const asked = route.request().postDataJSON() as { after: number; seen: Point[] };
        const seen = asked.seen.map((p) => ({ ...p, position: p.position - hidden }));
        const response = await route.fetch({
          postData: { ...asked, after: asked.after - hidden, seen },
        });
        const reply = (await response.json()) as Batch;
        const before = hidden;
        if (!hidden) hidden = 1;
        await route.fulfill({
          json: {
            ...{ role: reply.role, after: reply.after + before },
            ...{ position: reply.position + hidden, mark: reply.mark },
            changes: reply.changes.map((c) => ({ ...c, position: c.position + hidden })),
          },
        });
      });
      cam.requests.list = 0;
      for (const name of ["Shared one", "Shared two", "Shared three"]) {
        await rename(block.block_id, name);
        await promptly(cam.heading(name), "A change after a private one");
      }
      assert.equal(hidden, 1);
      assert.equal(cam.requests.list, 0, "A private change was taken for a gap");
      return cam;
    },

    // A list read before a change arrives after it, and brings nothing back.
    "an old list": async () => {
      const block = await create("Older");
      const cam = await start(block);
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      let taken = () => {};
      const answered = new Promise<void>((resolve) => (taken = resolve));
      await cam.page.route(
        "**/blocks",
        async (route) => {
          const response = await route.fetch();
          taken();
          await held;
          await route.fulfill({ response });
        },
        { times: 1 },
      );
      // The page reads it because another device seems to have arranged this rail.
      await cam.page.route(
        "**/layout",
        (route) => route.fulfill({ status: 409, json: { error: "layout_changed" } }),
        { times: 1 },
      );
      await cam.tile("Older").press("Shift+F10");
      for (const item of ["Move to", "Create a folder"]) {
        await delay(100);
        await cam.page.getByRole("menuitem", { name: item, exact: true }).last().press("Enter");
      }
      await answered;
      await rename(block.block_id, "Newest");
      await promptly(cam.heading("Newest"), "A change during a read");
      const shown = await watchRail(cam.page);
      const arrived = cam.page.waitForEvent("requestfinished", isList);
      release();
      await arrived;
      await cam.page.waitForTimeout(150);
      assert(!(await shown()).includes("Older"), "An older list replaced a newer change");
      return cam;
    },

    // The instance cannot keep up. The page says that it may be out of date, tries less
    // and less often, and finds what it missed on its own.
    interrupted: async () => {
      const block = await create("Away");
      const cam = await start(block);
      const { page } = cam;
      const stale = page.getByText(/What you see may be out of date/);
      await rename(block.block_id, "Away once");
      await cam.heading("Away once");
      const tries: number[] = [];
      await page.route(/\/blocks(\/changes)?$/, (route) => {
        tries.push(performance.now());
        return route.fulfill({ status: 503, json: { error: "unavailable" } });
      });
      await cam.look();
      while (!tries.length) await page.waitForTimeout(10);
      assert.equal(await stale.count(), 0);
      await stale.waitFor();
      await rename(block.block_id, "Back");
      await capture(page, "live-interrupted");
      await page.waitForTimeout(9000);
      const pauses = tries.slice(1).map((at, i) => at - tries[i]!);
      assert(tries.length >= 3 && tries.length <= 9, `Tried ${String(tries.length)} times`);
      assert(Math.max(...pauses.slice(-2)) > 2 * pauses[0]!, `No growing pause: ${String(pauses)}`);
      // Nobody has to wait for the next attempt.
      const before = tries.length;
      await page.getByRole("tabpanel").getByRole("button", { name: "Retry" }).press("Enter");
      await page.waitForTimeout(200);
      assert(tries.length > before, "Retry did not try again");
      await cam.heading("Away once");
      await page.unroute(/\/blocks(\/changes)?$/);
      await page.evaluate(() => window.dispatchEvent(new Event("online")));
      await promptly(cam.heading("Back"), "Recovery");
      await stale.waitFor({ state: "detached" });
      await timed("recovered", block, "Back again", () => cam.heading("Back again"));
      return cam;
    },

    // Nothing answers for longer than any check takes to fail. The workspace stays, and
    // is current again soon after the connection returns, without anyone doing anything.
    "a lost connection": async () => {
      const block = await create("Offline");
      const cam = await start(block, { width: 320, height: 568 });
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
      await fits(page);
      await capture(page, "live-offline-320");
      const before = tries.length;
      await page.getByRole("tabpanel").getByRole("button", { name: "Retry" }).tap();
      await page.waitForTimeout(100);
      assert(tries.length > before, "Retry did not try again");
      await rename(block.block_id, "Online");
      await page.waitForTimeout(3000);
      const tried = tries.length;
      await page.waitForTimeout(3000);
      assert(tries.length - tried <= 12, `Tried ${String(tries.length - tried)} times in 3 s`);
      await page.unroute("**/api/**");
      await promptly(cam.heading("Online"), "Coming back", 2500);
      await stale.waitFor({ state: "detached", timeout: 1000 });
      return cam;
    },

    // The page needs a list, which cannot be read for a while. That says nothing about the changes, so
    // one failure after it is not taken for the last of many.
    "one more failure": async () => {
      const block = await create("Patient");
      const cam = await start(block);
      const { page } = cam;
      await page.clock.install();
      await page.reload();
      await cam.heading("Patient");
      let lists = 0;
      let feeds = 0;
      let broken = false;
      const busy = { status: 503, json: { error: "unavailable" } };
      await page.route("**/blocks", (route) =>
        ++lists <= 6 ? route.fulfill(busy) : route.continue(),
      );
      await page.route("**/blocks/changes", (route) =>
        lists === 0
          ? route.fulfill(startOver)
          : ++feeds === 1 || broken
            ? route.fulfill(busy)
            : route.continue(),
      );
      await setVisible(page, false);
      await setVisible(page, true);
      const until = async (enough: () => boolean, step: number) => {
        for (let i = 0; !enough(); i++) {
          assert(i < 200, `It gave up after ${String(lists)} lists and ${String(feeds)} questions`);
          await page.clock.fastForward(step);
          await page.waitForTimeout(30);
        }
      };
      await until(() => lists >= 6, 40000);
      await until(() => feeds >= 1, 1000);
      await rename(block.block_id, "Patient no more");
      await promptly(cam.heading("Patient no more"), "The next question", 4000);
      // A silence, however long, is no reason to read all of it again.
      const read = lists;
      broken = true;
      feeds = 0;
      await rename(block.block_id, "Patient again");
      for (let second = 0; second < 40; second++) {
        await page.clock.fastForward(1000);
        await page.waitForTimeout(30);
      }
      assert(feeds > 3 && feeds < 10, `Asked ${String(feeds)} times in 40 seconds`);
      await page.getByText(/What you see may be out of date/).waitFor();
      broken = false;
      await page.clock.fastForward(15000);
      await cam.heading("Patient again");
      await page.getByText(/What you see may be out of date/).waitFor({ state: "detached" });
      assert.equal(lists, read, "The page read a list after a silence");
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
      await timed("after sleep", block, "Awake", () => cam.heading("Awake"));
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
      const saved = (await read(south)).blocks.find((b) => b.block_id === crmSouth.block_id)!;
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
      const dev = await start(block, wide, false, "dev");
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
      await timed("eight windows", block, "Crowded again", () => all("Crowded again"));
      const page = pages.at(-1)!;
      await page.getByRole("button", { name: "Edit", exact: true }).press("Enter");
      const field = page.getByLabel("Name", { exact: true });
      await field.fill("Saved by Dev");
      await field.press("Enter");
      await promptly(all("Saved by Dev"), "A save from one of eight windows", 3000);
      return dev;
    },

    // On phones, in both themes, while it lasts and once access ends.
    phones: async () => {
      const long = "Quarterly".repeat(6) + " customer relationship review";
      const block = await create("Phone");
      const [cam, dark] = await Promise.all([
        start(block, { width: 430, height: 800 }),
        start(block, { width: 320, height: 568 }, true),
      ]);
      await timed("phone", block, long, () => Promise.all([cam.heading(long), dark.heading(long)]));
      for (const [phone, size] of [
        [cam, "430"],
        [dark, "320"],
      ] as const) {
        await fits(phone.page);
        await phone.menu();
        await phone.tile(long).waitFor();
        await capture(phone.page, `live-drawer-${size}`);
      }
      const short = await rename(block.block_id, "Phone");
      for (const phone of [cam, dark]) {
        await phone.tile("Phone").waitFor();
        await phone.page.keyboard.press("Escape");
        await phone.heading("Phone");
      }
      const [restore] = await Promise.all([cutOff(cam.page), cutOff(dark.page)]);
      await rename(short.block_id, "Phone once");
      for (const [phone, size] of [
        [cam, "430"],
        [dark, "320"],
      ] as const) {
        await phone.says(/What you see may be out of date/);
        await fits(phone.page);
        await capture(phone.page, `live-interrupted-${size}`);
      }
      await restore(() => cam.page.getByRole("button", { name: "Retry" }).tap({ force: true }));
      await cam.page.getByText(/What you see may be out of date/).waitFor({ state: "detached" });
      await timed("phone", block, "Phone twice", () => cam.heading("Phone twice"));
      await leave(dark);
      return cam;
    },
  };
  /** These end Cam's access or change the history everyone reads, so each runs alone. */
  const alone: typeof cases = {
    // Nobody else changes anything meanwhile, or the forged answer would be theirs.
    // Whatever the page cannot account for leads to one new list, never to a guess.
    "a gap": async () => {
      const block = await create("Ledger");
      const cam = await start(block);
      const { page } = cam;
      const forge = async (change: (reply: Batch) => object, status = 200) => {
        await cam.waiting(() => rename(block.block_id, "Ledger"));
        await page.route(
          "**/blocks/changes",
          async (route) => {
            const response = await route.fetch();
            await route.fulfill({ status, json: change((await response.json()) as Batch) });
          },
          { times: 1 },
        );
        // The request already waiting was sent before the forgery was in place.
        await cam.waiting(() => rename(block.block_id, "Ledger"));
        cam.requests.list = 0;
      };
      const settled = async (name: string, shown: () => Promise<string[]>) => {
        await promptly(cam.heading(name), "Recovery");
        await page.waitForTimeout(150);
        assert.equal(cam.requests.list, 1, `${name} took ${String(cam.requests.list)} lists`);
        assert(!(await shown()).includes("Guessed"), "The page showed a change it could not place");
      };
      const guess = (reply: Batch, by: number) => ({
        role: reply.role,
        after: reply.after + by,
        position: reply.position + by,
        changes: reply.changes.map((c) => ({
          ...c,
          position: c.position + by,
          block: { ...("block" in c ? c.block : block), name: "Guessed", version: 1e6 },
        })),
      });
      await forge((reply) => guess(reply, 5));
      let shown = await watchRail(page);
      await rename(block.block_id, "Ledger two");
      await settled("Ledger two", shown);
      await forge((reply) => ({
        ...guess(reply, 0),
        changes: guess(reply, 0).changes.concat(guess(reply, 0).changes),
      }));
      shown = await watchRail(page);
      await rename(block.block_id, "Ledger three");
      await settled("Ledger three", shown);
      await forge(() => ({ error: "history_unavailable" }), 409);
      shown = await watchRail(page);
      await rename(block.block_id, "Ledger four");
      await settled("Ledger four", shown);
      return cam;
    },

    // The instance is restored from a backup that is older than what this page did. What
    // it was told since is no longer so, for the block it renamed and the one it removed.
    "an earlier backup": async () => {
      const kept = await create("Kept");
      const back = await create("Removed later");
      const dev = await start(kept, wide, false, "dev");
      const { page } = dev;
      const tables = ["blocks", "changes", "workspaces"];
      database.sql(tables.map((t) => `CREATE TABLE old_${t} AS SELECT * FROM ${t};`).join(""));
      await dev.button("Edit").press("Enter");
      await page.getByLabel("Name", { exact: true }).fill("After the backup");
      await page.keyboard.press("Enter");
      await dev.heading("After the backup");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      await dev.tile("Removed later").press("Enter");
      await dev.heading("Removed later");
      await dev.button("Remove").press("Enter");
      await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).press("Enter");
      await dev.tile("Removed later").waitFor({ state: "detached" });
      await page.waitForTimeout(300);
      database.sql(`SET session_replication_role=replica; BEGIN;
        DELETE FROM blocks; DELETE FROM changes;
        INSERT INTO blocks SELECT * FROM old_blocks;
        INSERT INTO changes SELECT * FROM old_changes;
        UPDATE workspaces w SET sync_position=o.sync_position FROM old_workspaces o WHERE o.id=w.id;
        COMMIT; ${tables.map((t) => `DROP TABLE old_${t};`).join("")}`);
      await setVisible(page, false);
      await setVisible(page, true);
      await promptly(dev.tile("Removed later").waitFor(), "The block that is there again");
      await promptly(dev.tile("Kept").waitFor(), "The name that is saved");
      assert.equal(await dev.tile("After the backup").count(), 0);
      // What the page does next starts from there.
      await dev.tile("Kept").press("Enter");
      await dev.button("Edit").press("Enter");
      await page.getByLabel("Name", { exact: true }).fill("Started again");
      await page.keyboard.press("Enter");
      await dev.heading("Started again");
      await page.getByRole("dialog").waitFor({ state: "hidden" });
      const saved = (await read(north)).blocks.find((b) => b.block_id === kept.block_id)!;
      assert.equal(saved.name, "Started again");
      assert(await dev.tile(back.name).isVisible());
      return dev;
    },
    "access ends": async () => {
      const block = await create("Private");
      const cam = await start(block);
      database.sql(`DELETE FROM memberships m USING accounts a, workspaces w WHERE a.id=m.account_id
        AND w.id=m.workspace_id AND w.name='North' AND a.username='cam'`);
      const ms = await promptly(
        cam.heading("Your access to this workspace ended"),
        "The end of access",
      );
      (delays["access ended"] ??= []).push(ms);
      await rename(block.block_id, "Confidential");
      await cam.page.waitForTimeout(300);
      const content = await cam.page.content();
      for (const value of ["Private", "Confidential", "North"])
        assert(!content.includes(value), `${value} is still on the page`);
      await capture(cam.page, "live-access-ended");
      return cam;
    },
    "signed out elsewhere": async () => {
      const block = await create("Session");
      const dev = await start(block, wide, false, "dev");
      await dev.page.waitForTimeout(200);
      database.sql(
        "DELETE FROM sessions WHERE account_id=(SELECT id FROM accounts WHERE username='dev')",
      );
      await promptly(dev.says("Your session ended. Sign in again."), "The end of a session");
      assert(!(await dev.page.content()).includes('Session"'));
      return dev;
    },
    // The server restarts. Nothing needs a reload.
    "a restart": async () => {
      const block = await create("Restart");
      const dev = await start(block, wide, false, "dev");
      await running.stop();
      const again = await launch(database, running.port);
      const place = await (await signIn(again.url, instance_id, "alex")).enter("North");
      const saved = (await read(place)).blocks.find((b) => b.block_id === block.block_id)!;
      await added(await edit(place, saved, { name: "Restarted" }));
      await promptly(dev.heading("Restarted"), "A change after a restart", 6000);
      await leave(dev);
      await again.stop();
      return undefined;
    },
  };
  const run = async ([name, one]: [string, () => Promise<unknown>]) => {
    try {
      const visitor = (await one()) as Visitor | undefined;
      if (visitor) await leave(visitor);
    } catch (error) {
      throw new Error(`Case "${name}" failed`, { cause: error });
    }
  };
  const chosen = (all: typeof cases) =>
    Object.entries(all).filter(([name]) => name.includes(process.env.SNOWBLOCKS_CASE ?? ""));
  const waiting = chosen(cases);
  const lanes = Array.from({ length: 4 }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) await run(next);
  });
  const failures = (await Promise.allSettled(lanes)).flatMap((o) =>
    o.status === "rejected" ? [o.reason as Error] : [],
  );
  if (failures.length) {
    await Promise.allSettled(visitors.map(leave));
    throw new AggregateError(failures);
  }
  for (const one of chosen(alone)) await run(one);
  console.log(JSON.stringify({ check: "live-browser", shown_ms: delays }));
}
