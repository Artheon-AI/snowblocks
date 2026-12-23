import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page, Request, Route } from "playwright";

import { capture } from "./station.mts";
import { launch, post, setVisible, webOrigin, workspacePassword } from "./support.mts";
import { expect, fits, seedTeam, signIn, touchable, waitForLock } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

export type Block = {
  block_id: string;
  version: number;
  name: string;
  destination: string;
  paint: string;
  glyph: string | null;
};
export type Snapshot = { position: number; blocks: Block[] };
type Numbered = { position: number; mark: string; operation_id: string };
export type Saved = Numbered & { block: Block };
export type Removed = Numbered & { removed: string };
/** The workspace has another name. Its blocks stay as they are. */
export type Renamed = Numbered & { workspace: { name: string; version: number } };
export type Change = Saved | Removed | Renamed;
export type Place = Awaited<ReturnType<Awaited<ReturnType<typeof signIn>>["enter"]>>;

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
export const crm = { name: "CRM", destination: "https://crm.example/", paint: "blue", glyph: null };

/** The layout of someone who never arranged anything. */
export const unarranged = { version: 0, entries: [], changed: {} };

/** Read a list, and prove that it holds exactly the changes its position says. */
export function reader(database: Postgres) {
  return async (place: Place) => {
    // How the reader arranged them is theirs alone. `layout.mts` is about that.
    // Which history it is in is what `recovery.mts` is about.
    const { position, blocks } = JSON.parse(
      await expect(await place.send("blocks", { workspace: place.context }), 200),
    ) as Snapshot;
    const snapshot = { position, blocks };
    const recorded = JSON.parse(
      database.sql(`SELECT coalesce(json_agg(json_strip_nulls(json_build_object('position', position,
          'operation_id', operation_id, 'removed', removed, 'workspace', named))::jsonb
          || CASE WHEN block IS NULL THEN '{}' ELSE jsonb_build_object('block', block) END), '[]')
        FROM changes WHERE workspace_id='${place.context.workspace_id}'
          AND position <= ${String(snapshot.position)}`),
    ) as Change[];
    const nothing = { position: 0, blocks: [] };
    assert.deepEqual(snapshot, follow(nothing, recorded), "The list is from another moment");
    return snapshot;
  };
}
export function add(place: Place, input: object, operation_id: string = crypto.randomUUID()) {
  return place.send("blocks/add", { workspace: place.context, operation_id, ...input });
}
export async function added(response: Response) {
  return JSON.parse(await expect(response, 200)) as Saved;
}
/** What a client holding `snapshot` shows after following the changes it does not cover. */
export function follow(snapshot: Snapshot, changes: Change[]): Snapshot {
  let { position, blocks } = snapshot;
  for (const change of changes.toSorted((a, b) => a.position - b.position)) {
    if (change.position <= position) continue;
    assert.equal(change.position, position + 1, "A change is missing between two positions");
    position = change.position;
    if ("workspace" in change) continue;
    if ("removed" in change) blocks = blocks.filter((b) => b.block_id !== change.removed);
    else if (blocks.some((b) => b.block_id === change.block.block_id))
      blocks = blocks.map((b) => (b.block_id === change.block.block_id ? change.block : b));
    else blocks = [...blocks, change.block];
  }
  return { position, blocks };
}

/**
 * Commit two overlapping writes, `first` starting before `second`, while someone
 * keeps reading. Every list anyone saw must lead to the same result.
 */
export async function overlap(
  database: Postgres,
  watcher: Place,
  stage: string,
  first: () => Promise<Response>,
  second: () => Promise<Response>,
) {
  const read = reader(database);
  const seen = [await read(watcher)];
  database.sql(stage);
  const earlier = first();
  await sleeping(database);
  const later = second();
  let done = false;
  const replies = Promise.all([earlier, later]).finally(() => (done = true));
  while (!done) {
    seen.push(await read(watcher));
    await delay(40);
  }
  const responses = await replies;
  const clean = await read(watcher);
  const changes: Change[] = [];
  for (const response of responses)
    if (response.status === 200) changes.push(JSON.parse(await expect(response, 200)) as Change);
  assert(seen.length > 3, "Nobody read during the overlap");
  for (const snapshot of seen)
    assert.deepEqual(follow(snapshot, changes), clean, "A list and its position disagree");
  return { before: seen[0]!, seen, clean, responses, changes };
}
async function sleeping(database: Postgres) {
  for (
    let i = 0;
    !database.sql(
      "SELECT 1 FROM pg_stat_activity WHERE application_name='snowblocks-server' AND wait_event='PgSleep'",
    );
    i++
  ) {
    assert(i < 100, "The first write never reached the database");
    await delay(20);
  }
}

/** Hold a matching change after it took its position and before it commits. */
export const hold = (matching: string, then = "") => `CREATE OR REPLACE FUNCTION hold()
  RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF ${matching} THEN PERFORM pg_sleep(1); ${then} END IF;
    RETURN NEW;
  END $$;
  CREATE OR REPLACE TRIGGER hold BEFORE INSERT ON changes FOR EACH ROW EXECUTE FUNCTION hold()`;

export async function checkBlocks(database: Postgres) {
  const read = reader(database);
  const { running, instance_id } = await seedTeam(database, "blocks");
  const { url } = running;
  const person = (username: string) => signIn(url, instance_id, username);
  const alex = await person("alex");
  const dev = await person("dev");
  const cam = await person("cam");
  const bea = await person("bea");
  const operator = await person("operator");
  const north = await alex.enter("North");
  const south = await alex.enter("South");
  const devNorth = await dev.enter("North");
  const camNorth = await cam.enter("North");
  const beaSouth = await bea.enter("South");
  assert.deepEqual(await read(north), { position: 0, blocks: [] });

  // The reply is lost after the commit. The same operation finds its own result.
  const operation = crypto.randomUUID();
  await (await add(north, crm, operation)).body?.cancel();
  const saved = await added(await add(north, crm, operation));
  assert.match(saved.block.block_id, uuid);
  const { block_id, version } = saved.block;
  assert.match(saved.mark, uuid);
  assert.deepEqual(saved, {
    ...{ position: 1, mark: saved.mark },
    operation_id: operation,
    block: { block_id, version, ...crm },
  });
  const one = { position: 1, blocks: [saved.block] };
  assert.deepEqual(await read(north), one);
  // Editors and Viewers see the same list. Nobody else learns anything.
  assert.deepEqual(await read(camNorth), one);
  assert.deepEqual(await read(beaSouth), { position: 0, blocks: [] });
  const outsider = { ...north.context, actor: operator.actor };
  for (const [name, body] of [
    ["blocks", { workspace: outsider, seen: [] }],
    ["blocks/add", { workspace: outsider, operation_id: operation, seen: [], ...crm }],
  ] as const)
    await expect(
      await post(url, `workspaces/${north.context.workspace_id}/${name}`, body, operator.cookie),
      403,
      { error: "forbidden" },
    );

  // One operation means one thing. Another input or author cannot borrow it.
  const reused = { error: "operation_reused" };
  for (const input of [
    { ...crm, name: "Sales" },
    { ...crm, destination: "https://crm.example/two" },
    { ...crm, paint: "red" },
    { ...crm, glyph: "contacts" },
  ])
    await expect(await add(north, input, operation), 409, reused);
  await expect(await add(devNorth, crm, operation), 409, reused);
  // Another workspace is another scope, and the same details make a distinct block.
  const elsewhere = await added(await add(south, crm, operation));
  assert.equal(elsewhere.position, 1);
  assert.notEqual(elsewhere.block.block_id, block_id);
  assert.deepEqual(await read(north), one);

  // Only the Owner and Admins add blocks, whatever a client offers.
  for (const place of [camNorth, beaSouth])
    await expect(await add(place, crm), 403, { error: "forbidden" });
  await expect(await add(camNorth, { ...crm, name: "" }), 403, { error: "forbidden" });

  // A destination is an ordinary web address, stored the way a browser reads it.
  const refused = { error: "invalid_destination" };
  for (const destination of [
    "",
    "crm.example",
    "/settings",
    "//crm.example",
    "https://",
    "file:///etc/passwd",
    "javascript:alert(1)",
    " java\nscript:alert(1)",
    "data:text/html,hello",
    "tauri://localhost/",
    "ftp://crm.example/",
    "https://user@crm.example/",
    "https://user:private-word@crm.example/",
    "https://:private-word@crm.example/",
    "https://crm.example/" + "a".repeat(2048),
  ])
    await expect(await add(north, { ...crm, destination }), 422, refused);
  for (const name of ["", "   ", "a".repeat(101), "two\nlines"])
    await expect(await add(north, { ...crm, name }), 422, { error: "invalid_name" });
  for (const wrong of [
    { paint: "url(https://crm.example)" },
    { glyph: "unknown" },
    { extra: true },
  ])
    await expect(await add(north, { ...crm, ...wrong }), 400);
  await expect(await add(north, crm, "not an operation"), 400);
  await expect(
    await south.send("blocks/add", {
      workspace: north.context,
      operation_id: crypto.randomUUID(),
      ...crm,
    }),
    400,
  );
  assert.deepEqual(await read(north), one, "A refused request changed the list");
  const wiki = await added(
    await add(devNorth, {
      name: "  Wiki ",
      destination: " HTTP://Wiki.Example:80/a b?q=1#top ",
      paint: "green",
      glyph: "book",
    }),
  );
  assert.deepEqual(wiki.block, {
    block_id: wiki.block.block_id,
    version: wiki.block.version,
    name: "Wiki",
    destination: "http://wiki.example/a%20b?q=1#top",
    paint: "green",
    glyph: "book",
  });

  // The same operation arrives several times at once and has one effect.
  const together = crypto.randomUUID();
  const replies = await Promise.all(
    [0, 1, 2, 3].map(async () => added(await add(north, { ...crm, name: "Once" }, together))),
  );
  for (const reply of replies) assert.deepEqual(reply, replies[0]);
  const settled = await read(north);
  assert.deepEqual(settled.blocks, [saved.block, wiki.block, replies[0]!.block]);
  assert.equal(settled.position, 3);

  // Whichever person's write is held first, nobody can see the second position
  // without the first.
  const named = "NEW.block->>'name' = 'Held'";
  const held = { ...crm, name: "Held" };
  const quick = { ...crm, name: "Quick" };
  for (const [a, b] of [
    [north, devNorth],
    [devNorth, north],
  ] as const) {
    const { before, changes, responses } = await overlap(
      database,
      camNorth,
      hold(named),
      () => add(a, held),
      () => add(b, quick),
    );
    assert.deepEqual(
      responses.map((r) => r.status),
      [200, 200],
    );
    assert.deepEqual(
      changes.map((c) => c.position - before.position),
      [1, 2],
    );
  }

  // The held write fails instead. Its position goes to the next one, with no gap.
  const abandoned = crypto.randomUUID();
  const aborted = await overlap(
    database,
    camNorth,
    hold(named, "RAISE EXCEPTION 'synthetic failure';"),
    () => add(north, held, abandoned),
    () => add(devNorth, quick),
  );
  assert.deepEqual(
    aborted.responses.map((r) => r.status),
    [503, 200],
  );
  assert.equal(aborted.clean.position, aborted.before.position + 1);
  assert.equal(aborted.clean.blocks.length, aborted.before.blocks.length + 1);
  database.sql("DROP TRIGGER hold ON changes");
  // Nothing was recorded, so the same operation can still succeed.
  const recovered = await added(await add(north, held, abandoned));
  assert.equal(recovered.position, aborted.clean.position + 1);

  // Someone's authority ends while their write waits for another one to commit.
  database.sql(hold(named));
  const theirs = `WHERE account_id = (SELECT id FROM accounts WHERE username='operator')`;
  const join = `DELETE FROM memberships ${theirs};
    INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, 'admin' FROM workspaces w, accounts a
    WHERE w.name='North' AND a.username='operator'`;
  for (const [ending, status, error] of [
    [`UPDATE memberships SET role='editor' ${theirs}`, 403, "forbidden"],
    [join, 403, "forbidden"],
    [`DELETE FROM sessions ${theirs}`, 401, "unauthorized"],
  ] as const) {
    database.sql(join);
    const place = await (await person("operator")).enter("North");
    const { position } = await read(north);
    const first = add(north, held);
    await sleeping(database);
    const waiting = add(place, quick);
    await waitForLock(database, 1);
    database.sql(ending);
    assert.equal((await added(await first)).position, position + 1);
    await expect(await waiting, status, { error });
    assert.equal((await read(north)).position, position + 1, "A refused write took a position");
  }
  database.sql("DROP TRIGGER hold ON changes");

  // Dev's write starts first and commits last. It is ordered by its commit.
  const original = database.sql("SELECT pg_get_functiondef('active_membership'::regproc)");
  const slow = original.replace(
    "FUNCTION public.active_membership",
    "FUNCTION public.active_membership_now",
  ).concat(`;
      CREATE OR REPLACE FUNCTION active_membership(token bytea, intended_instance text,
        intended_account text, intended_workspace text, intended_membership text)
      RETURNS TABLE (session_id uuid, workspace_id uuid, membership_id uuid, role text)
      LANGUAGE plpgsql AS $$ BEGIN
        IF intended_account = '${dev.actor.account_id}' THEN PERFORM pg_sleep(1); END IF;
        RETURN QUERY SELECT * FROM active_membership_now(
          token, intended_instance, intended_account, intended_workspace, intended_membership);
      END $$`);
  const overtaken = await overlap(
    database,
    camNorth,
    slow,
    () => add(devNorth, { ...crm, name: "Started first" }),
    () => add(north, { ...crm, name: "Committed first" }),
  );
  assert.deepEqual(
    overtaken.clean.blocks.slice(-2).map((b) => b.name),
    ["Committed first", "Started first"],
  );
  assert(
    overtaken.seen.some((s) => s.position === overtaken.before.position + 1),
    "Nobody saw the first commit while the earlier write was still open",
  );
  database.sql(original);

  // A retry needs the authority it had, even though its block is already saved.
  const final = await read(north);
  const devOperation = crypto.randomUUID();
  const byDev = await added(await add(devNorth, { ...crm, name: "By Dev" }, devOperation));
  const role = (to: string) =>
    database.sql(`UPDATE memberships m SET role='${to}' FROM accounts a
      WHERE a.id=m.account_id AND a.username='dev'`);
  role("editor");
  await expect(await add(devNorth, { ...crm, name: "By Dev" }, devOperation), 403);
  role("admin");
  assert.deepEqual(
    await added(await add(devNorth, { ...crm, name: "By Dev" }, devOperation)),
    byDev,
  );
  const sessions = (await (await post(url, "sessions", dev.actor, dev.cookie)).json()) as {
    id: string;
    current: boolean;
  }[];
  await post(
    url,
    "sessions/revoke",
    { actor: dev.actor, session_id: sessions.find((s) => s.current)!.id },
    dev.cookie,
  );
  await expect(await add(devNorth, { ...crm, name: "By Dev" }, devOperation), 401);
  await expect(await devNorth.send("blocks", { workspace: devNorth.context }), 401);
  // Leaving ends it too. A retry prepared before rejoining stays refused.
  const devAgain = await person("dev");
  const stale = await devAgain.enter("North");
  database.sql(
    "DELETE FROM memberships m USING accounts a WHERE a.id=m.account_id AND a.username='dev'",
  );
  database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
    SELECT w.id, a.id, 'admin' FROM workspaces w, accounts a
    WHERE w.name='North' AND a.username='dev'`);
  await expect(await stale.send("blocks", { workspace: stale.context }), 403);
  await expect(await add(stale, { ...crm, name: "By Dev" }, devOperation), 403);

  // After a restart another session reads the same list, and the first
  // operation still answers with its original outcome.
  await running.stop();
  const again = await launch(database);
  const camAgain = await (await signIn(again.url, instance_id, "cam")).enter("North");
  assert.deepEqual(await read(camAgain), follow(final, [byDev]));
  const alexAgain = await (await signIn(again.url, instance_id, "alex")).enter("North");
  assert.deepEqual(await added(await add(alexAgain, crm, operation)), saved);
  assert.deepEqual(await read(camAgain), follow(final, [byDev]));
  await again.stop();

  const logs =
    running.logs() +
    again.logs() +
    readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [
    "crm.example",
    "private-word",
    "Quick",
    block_id,
    operation,
    workspacePassword,
  ])
    assert(!logs.includes(value), "Private block data in diagnostics");
}

/** A site of our own, standing in for the app a block leads to. */
export async function site() {
  const visits: { url: string; referer: string | undefined }[] = [];
  const server = createServer((request, response) => {
    if (request.url !== "/favicon.ico")
      visits.push({ url: request.url ?? "", referer: request.headers.referer });
    response.setHeader("content-type", "text/html");
    response.end("<!doctype html><title>Pipeline</title><h1>Pipeline</h1>");
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return { url: `http://127.0.0.1:${address.port}/`, visits, close: () => server.close() };
}

/** Sign in to a workspace address and wait for the workspace called `workspace`. */
export async function visit(
  browser: Browser,
  address: string,
  workspace: string,
  username: string,
  viewport: { width: number; height: number },
  dark = false,
) {
  const phone = viewport.width < 640;
  const context = await browser.newContext({
    viewport,
    isMobile: phone,
    hasTouch: true,
    reducedMotion: "reduce",
    colorScheme: dark ? "dark" : "light",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(address);
  const signInButton = page.getByRole("button", { name: "Sign in", exact: true });
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
  await signInButton.tap();
  // On a phone only Home names the workspace. Any other page has its own title there.
  const elsewhere = phone && new URL(address).searchParams.has("page");
  await (
    elsewhere
      ? page.locator("#sheet h1")
      : page.getByRole("heading", { name: workspace, exact: true })
  ).waitFor();
  const button = (name: string | RegExp) =>
    page.getByRole("button", { name, exact: typeof name === "string" });
  const menu = async () => {
    if (phone) await button("Open navigation").tap();
  };
  const tile = (name: string) =>
    page.getByRole("button", { name: new RegExp(`^${name}, opens .+ outside Snowblocks$`) });
  const heading = (name: string | RegExp) =>
    page.getByRole("heading", { name, exact: true }).waitFor();
  const says = (text: string | RegExp) => page.getByText(text).waitFor();
  const checking = new Set<Request>();
  page.on("request", (request) => {
    if (/\/api\/workspaces(\/[^/]+\/open)?$/.test(request.url())) checking.add(request);
  });
  for (const end of ["requestfinished", "requestfailed"] as const)
    page.on(end as "requestfinished", (request) => checking.delete(request));
  /**
   * No check of their access is on its way, unless a test holds it back. One asks for the
   * workspaces and then for this one, with a moment between them.
   */
  const checked = async () => {
    for (let waited = 0, idle = 0; idle < 3 && waited < 3000; waited += 10) {
      await page.waitForTimeout(10);
      idle = checking.size ? 0 : idle + 1;
    }
  };
  /**
   * The person looks at another window and at this one again. A check already on its way
   * would answer for this one too, so that one ends first.
   */
  const recheck = async () => {
    await checked();
    await page.evaluate(() => {
      for (const event of ["visibilitychange", "focus"]) window.dispatchEvent(new Event(event));
    });
  };
  /**
   * The same, until the instance has answered. A page that was reading its list just then
   * goes on to wait for news, and the instance answers that within 8 seconds.
   */
  const recheckAnswered = async () => {
    const answered = page.waitForResponse((r) => r.url().endsWith("/blocks/changes"), {
      timeout: 12000,
    });
    await recheck();
    await answered;
  };
  const look = { button, menu, tile, heading, says };
  return { page, context, phone, ...look, checked, recheck, recheckAnswered };
}
export type Visitor = Awaited<ReturnType<typeof visit>>;

const reads = /\/blocks(\/changes)?$/;
/** What the instance says when a page cannot go on from where it is. It then reads a list. */
export const startOver = { status: 409, json: { error: "history_unavailable" } };
/**
 * From now on this page hears of no change. With `list` it has to read its list, and that
 * goes as `list` says. The page keeps trying by itself. So the reads that `restore` lets through
 * wait until `act` is done, such as choosing Retry while it is still there.
 */
export async function cutOff(page: Page, list?: (route: Route) => Promise<void>) {
  let back: Promise<void> | undefined;
  const answer = async (route: Route) => {
    if (back) return back.then(() => route.continue()).catch(() => {});
    if (!list) return route.abort();
    return route.request().url().endsWith("/changes") ? route.fulfill(startOver) : list(route);
  };
  await page.route(reads, answer);
  // Ends the request that was already waiting.
  await setVisible(page, false);
  await setVisible(page, true);
  return async function restore(act?: () => Promise<void>) {
    let allow = () => {};
    back = new Promise((resolve) => (allow = resolve));
    await act?.();
    allow();
    await page.unroute(reads, answer);
  };
}

export async function browserBlocks(database: Postgres, browser: Browser) {
  const read = reader(database);
  const { running, instance_id } = await seedTeam(database, "blocks-browser");
  const origin = await webOrigin("127.0.0.1", running.url);
  const outside = await site();
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const devNorth = await (await signIn(running.url, instance_id, "dev")).enter("North");
  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;

  const open = (username: string, viewport: { width: number; height: number }, dark = false) =>
    visit(browser, address, "North", username, viewport, dark);
  /** Follow the link a person chooses, and nothing before it. */
  async function launchFrom({ page, context, phone }: Visitor, name: string) {
    const before = outside.visits.length;
    const link = page.getByRole("link", { name: "Open " + name });
    const [opened] = await Promise.all([
      context.waitForEvent("page"),
      phone ? link.tap() : link.press("Enter"),
    ]);
    await opened.getByRole("heading", { name: "Pipeline" }).waitFor();
    assert.equal(outside.visits.length, before + 1);
    assert.equal(outside.visits.at(-1)!.referer, undefined, "The app learned where it was opened");
    assert.equal(await opened.evaluate(() => window.opener === null), true);
    await opened.close();
  }

  const alex = await open("alex", { width: 1200, height: 768 });
  const cam = await open("cam", { width: 430, height: 800 });
  const { page } = alex;
  const addButton = alex.button("Add a block");
  const dialog = page.getByRole("dialog", { name: "Add a block" });
  const name = page.getByLabel("Name", { exact: true });
  const web = page.getByLabel("Web address");
  const submit = dialog.getByRole("button", { name: /^(Add block|Try again)$/ });

  // Loading keeps the shape of the rail. A failure can be retried.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const reachable = await cutOff(page, async (route) => {
    await held;
    await route.abort();
  });
  await page.reload();
  await page.getByText("Loading blocks…").waitFor({ state: "attached" });
  await capture(page, "blocks-loading");
  release();
  await alex.button("Could not check blocks. Retry").waitFor();
  await capture(page, "blocks-failed");
  await reachable(() => alex.button("Could not check blocks. Retry").press("Enter"));
  await addButton.waitFor();
  await capture(page, "blocks-empty");
  // An Editor sees no way to add one.
  await cam.menu();
  await cam.button("Help").waitFor();
  assert.equal(await cam.button("Add a block").count(), 0);
  await cam.page.keyboard.press("Escape");

  // Wrong details are explained beside their field and keep everything typed.
  await addButton.press("Enter");
  await dialog.waitFor();
  await name.and(page.locator(":focus")).waitFor();
  await capture(page, "block-add");
  await web.fill(outside.url);
  await web.press("Enter");
  await alex.says("Use 1 to 100 characters.");
  await name.and(page.locator(":focus")).waitFor();
  await name.fill("CRM");
  for (const wrong of [
    "file:///etc/hosts",
    "javascript:alert(1)",
    "javascript:0",
    "file:1",
    "https://me:secret@crm.example",
  ]) {
    await web.fill(wrong);
    await web.press("Enter");
    await alex.says(/starts with http:\/\/ or https:\/\//);
    await web.and(page.locator(":focus")).waitFor();
    assert.equal(await web.inputValue(), wrong);
  }
  await capture(page, "block-invalid");
  await page.getByRole("radio", { name: "First letter" }).focus();
  await page.keyboard.press("ArrowRight");
  assert(await page.getByRole("radio", { name: "Contacts" }).isChecked());
  await page.getByRole("radio", { name: "Teal" }).check({ force: true });
  await web.fill(outside.url);

  // The reply is lost after the commit. Trying again finds the same block.
  const operations: string[] = [];
  const lose = (reply: "drop" | "gateway") =>
    page.route(
      "**/blocks/add",
      async (route) => {
        assert.equal((await route.fetch()).status(), 200);
        operations.push((route.request().postDataJSON() as Saved).operation_id);
        await (reply === "drop" ? route.abort() : route.fulfill({ status: 502, body: "" }));
      },
      { times: 1 },
    );
  await lose("drop");
  await submit.click();
  await alex.says(/Could not confirm that CRM was added/);
  assert.equal(await name.getAttribute("readonly"), "", "Different details would be a new block");
  await capture(page, "block-unconfirmed");
  await lose("gateway");
  await submit.click();
  await submit.and(page.locator(":enabled")).waitFor();
  await alex.says(/Could not confirm that CRM was added/);
  const retried = page.waitForRequest("**/blocks/add");
  await submit.click();
  operations.push(((await retried).postDataJSON() as Saved).operation_id);
  await alex.heading("CRM");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(new Set(operations).size, 1, "Trying again started another operation");
  const [saved] = (await read(north)).blocks;
  assert(saved && (await read(north)).blocks.length === 1);
  assert.deepEqual(
    [saved.glyph, saved.paint, saved.destination],
    ["contacts", "teal", outside.url],
  );
  assert.equal(await alex.tile("CRM").count(), 1);
  assert(page.url().endsWith("?page=block-" + saved.block_id));
  await alex.says(outside.url);
  await capture(page, "block");

  // Adding, selecting, reloading, tabs and history never launch it. Only Open does.
  await alex.button("Home").press("Enter");
  await alex.heading("Welcome back, alex");
  await alex.tile("CRM").press("Enter");
  await alex.heading("CRM");
  assert.equal(await alex.tile("CRM").getAttribute("aria-current"), "page");
  await alex.button("Back").press("Enter");
  await alex.heading("Welcome back, alex");
  await alex.button("Forward").press("Enter");
  await alex.heading("CRM");
  await alex.tile("CRM").click({ modifiers: ["ControlOrMeta"] });
  await page.waitForFunction(() => document.querySelectorAll('[role="tab"]').length === 2);
  await page.reload();
  await alex.heading("CRM");
  assert.equal(alex.context.pages().length, 1);
  assert.deepEqual(outside.visits, []);
  await launchFrom(alex, "CRM");
  // Coming back finds the same place.
  await alex.heading("CRM");
  assert.equal(await page.getByRole("tab").count(), 2);

  // Another person's open page gets the block without a reload, and can open it.
  await cam.recheck();
  await cam.menu();
  await cam.tile("CRM").waitFor();
  await capture(cam.page, "blocks-drawer-430");
  await cam.tile("CRM").tap();
  await cam.heading("CRM");
  await fits(cam.page);
  const openBox = await cam.page.getByRole("link", { name: "Open CRM" }).boundingBox();
  assert(openBox && openBox.height >= 44, "Open is too small to tap");
  await capture(cam.page, "block-430");
  await launchFrom(cam, "CRM");

  // Dev adds from a small dark phone, with a name and address that barely fit.
  const dev = await open("dev", { width: 320, height: 480 }, true);
  const long = "Quarterly".repeat(6) + " customer relationship review";
  await dev.menu();
  await dev.button("Add a block").tap();
  await dev.page.getByRole("dialog", { name: "Add a block" }).waitFor();
  await touchable(dev.page, "dialog");
  await dev.page.getByLabel("Name", { exact: true }).fill(long);
  await dev.page.getByLabel("Web address").fill(outside.url.slice(7) + "deep/".repeat(40));
  await capture(dev.page, "block-add-320");
  const last = dev.button("Add block");
  await last.scrollIntoViewIfNeeded();
  await capture(dev.page, "block-add-320-end");
  await fits(dev.page);
  // An address typed without a scheme is assumed to be HTTPS.
  await last.tap();
  await dev.heading(long);
  assert((await read(devNorth)).blocks[1]!.destination.startsWith("https://127.0.0.1:"));
  await fits(dev.page);
  await capture(dev.page, "block-320");

  // Dev's block lands between Alex's change and its reply. The list ends complete, in order.
  await page.route(
    "**/blocks/add",
    async (route) => {
      const reply = await route.fetch();
      await added(
        await add(devNorth, { ...crm, name: "Mail", glyph: "mail", destination: outside.url }),
      );
      await route.fulfill({ response: reply });
    },
    { times: 1 },
  );
  await addButton.press("Enter");
  await name.fill("Docs");
  await web.fill(outside.url + "docs");
  await web.press("Enter");
  await alex.heading("Docs");
  await alex.tile("Mail").waitFor();
  const labels = await page.getByRole("button", { name: /outside Snowblocks$/ }).allInnerTexts();
  assert.equal(labels.length, 4);
  assert.deepEqual(
    (await read(north)).blocks.map((b) => b.name),
    ["CRM", long, "Docs", "Mail"],
  );
  await capture(page, "blocks-several");
  await page.emulateMedia({ colorScheme: "dark" });
  await capture(page, "blocks-several-dark");
  await addButton.press("Enter");
  await dialog.waitFor();
  await capture(page, "block-add-dark");
  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "light" });

  // A list that cannot be checked keeps what it had and says so.
  const restore = await cutOff(page);
  await alex.says(/What you see may be out of date/);
  await capture(page, "block-stale");
  await restore(() =>
    page.getByRole("tabpanel").getByRole("button", { name: "Retry" }).press("Enter"),
  );
  await page.getByText(/What you see may be out of date/).waitFor({ state: "detached" });

  // A block from nowhere is named as missing. Nothing else takes its place.
  await page.goto(address + "?page=block-" + crypto.randomUUID());
  await alex.heading("Block unavailable");
  await capture(page, "block-unavailable");
  await alex.button("Go Home").press("Enter");
  await alex.heading("Welcome back, alex");

  // Dev loses the right to add while the form is open, and learns of it by adding.
  await dev.page.route("**/blocks/changes", () => {});
  await dev.page.reload();
  await dev.menu();
  await dev.button("Add a block").tap();
  await dev.page.getByLabel("Name", { exact: true }).fill("Late");
  await dev.page.getByLabel("Web address").fill(outside.url);
  const list = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    typeof north.change
  >[0][];
  await expect(
    await north.change(
      list.find((m) => m.username === "dev")!,
      "viewer",
    ),
    204,
  );
  await dev.button("Add block").tap();
  await dev.says("Only the Owner and Admins can add blocks to North.");
  // What Dev typed stays, to copy elsewhere.
  await dev.says("This block was not added. You can still copy it.");
  assert.equal(await dev.page.getByLabel("Name", { exact: true }).inputValue(), "Late");
  assert.equal(await dev.page.getByLabel("Web address").getAttribute("readonly"), "");
  assert.equal(await dev.button("Add block").count(), 0);
  await capture(dev.page, "block-refused-320");
  await dev.button("Close").tap();
  // The button was in the drawer, which opens from here.
  await dev.button("Open navigation").and(dev.page.locator(":focus")).waitFor();
  await dev.menu();
  await dev.tile("CRM").waitFor();
  assert.equal(await dev.button("Add a block").count(), 0);
  assert.equal((await read(north)).blocks.length, 4);

  // The reply arrives after Alex has moved to another workspace. It changes nothing there.
  let answer = () => {};
  const waiting = new Promise<void>((resolve) => (answer = resolve));
  await page.route(
    "**/blocks/add",
    async (route) => {
      const reply = await route.fetch();
      await waiting;
      await route.fulfill({ response: reply }).catch(() => {});
    },
    { times: 1 },
  );
  await addButton.press("Enter");
  await name.fill("Chat");
  await web.fill(outside.url);
  const sent = page.waitForRequest("**/blocks/add");
  await web.press("Enter");
  await sent;
  // A window with a request on its way does not close.
  await page.keyboard.press("Escape");
  assert(await dialog.isVisible());
  const south = address.replace(
    north.context.workspace_id,
    (await (await signIn(running.url, instance_id, "alex")).enter("South")).context.workspace_id,
  );
  await page.evaluate((url) => {
    history.pushState(null, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, south);
  await alex.heading("South");
  const settled = page.waitForEvent("requestfinished", (r) => r.url().endsWith("/blocks/add"));
  answer();
  await settled;
  await alex.recheckAnswered();
  await addButton.waitFor();
  assert.equal(await page.getByRole("button", { name: /outside Snowblocks$/ }).count(), 0);
  assert(!page.url().includes("page=block-"));
  assert.equal(outside.visits.length, 2, "Something opened without being asked");

  outside.close();
  await Promise.all([alex, cam, dev].map((visitor) => visitor.context.close()));
  await running.stop();
}
