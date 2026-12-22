import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import { edit, remove, watchRail } from "./block-edits.mts";
import {
  add,
  added,
  crm,
  hold,
  visit,
  type Block,
  type Change,
  type Place,
  type Snapshot,
  type Visitor,
} from "./blocks.mts";
import { invitee, inviter } from "./invitations.mts";
import { promptly } from "./live.mts";
import { network } from "./pending.mts";
import { capture } from "./station.mts";
import { launch, setVisible, webOrigin, workspacePassword } from "./support.mts";
import { expect, fits, seedTeam, signIn, tell, touchable, type Point } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const wide = { width: 1200, height: 768 };
const stale = /What you see may be out of date/;

/** What a client that knows nothing yet would get. */
const read = async (place: Place) =>
  JSON.parse(
    await expect(await place.send("blocks", { workspace: place.context }), 200),
  ) as Snapshot & Point;

type Layout = { version: number; entries: object[]; changed: object };
type Told = Point & { changes: (Change | (Point & { layout: Layout | null }))[] };
const lost = { error: "restored" };
const point = ({ position, mark }: Point): Point => ({ position, mark });
/** The most changes that a client is told one by one. */
const WINDOW = 200;
/** The most points that a client names in one request. */
const MOST_POINTS = 50;

/**
 * Which history a client is in, at the public API. A dump goes into a new cluster, which
 * then takes other changes past every position that clients of the first one know.
 */
export async function checkHistories(database: Postgres, copy: Postgres) {
  const { running, instance_id } = await seedTeam(database, "histories");
  const enter = async (url: string, username: string, workspace = "North") =>
    (await signIn(url, instance_id, username)).enter(workspace);
  const north = await enter(running.url, "alex");
  const dev = await enter(running.url, "dev");
  const south = await enter(running.url, "alex", "South");
  const changes = (place: Place, after: number, seen: object[]) =>
    place.send("blocks/changes", { workspace: place.context, after, seen, wait: false });
  const told = async (place: Place, after: number, seen: object[]) => {
    const text = await expect(await changes(place, after, seen), 200);
    return { ...(JSON.parse(text) as Told), text };
  };
  const list = async (place: Place, seen: object[]) =>
    JSON.parse(
      await expect(await place.send("blocks", { workspace: place.context, seen }), 200),
    ) as Snapshot & Point & { restored: boolean; layout: Layout };
  const arrange = (place: Place, block: Block, version: number, more = {}) =>
    place.send("layout", {
      workspace: place.context,
      operation_id: crypto.randomUUID() as string,
      ...{ version, layout: { entries: [{ block: block.block_id }], changed: {} } },
      ...more,
    });
  const unavailable = { error: "history_unavailable" };

  // Before any change there is one history, whoever asks.
  const start = await list(north, []);
  assert.deepEqual(point(start), { position: 0, mark: north.context.workspace_id });
  let block = (await added(await add(north, crm))).block;
  const first = await list(north, [point(start)]);
  assert.equal(first.restored, false);
  await added(await add(south, { ...crm, name: "South" }));

  // Far behind, but not too far. Dev arranged their rail all along and is told where
  // that led, once.
  let version = 0;
  for (let i = 1; i < WINDOW; i++)
    if (i % 4 === 0) {
      const reply = JSON.parse(await expect(await arrange(dev, block, version), 200)) as Point;
      version = reply.position;
    } else {
      const destination = `https://crm.example/${"x".repeat(1900)}${String(i)}`;
      ({ block } = await added(await edit(north, block, { destination })));
    }
  const full = await told(dev, 0, [point(start)]);
  assert.equal(full.changes.length, WINDOW);
  const layouts = full.changes.flatMap((c) => ("layout" in c ? [c] : []));
  assert(layouts.length > 40);
  assert.deepEqual(
    layouts.filter((c) => c.layout).map((c) => c.position),
    [version],
  );
  assert(full.text.length < 1e6, `${String(full.text.length)} bytes for one answer`);
  // The same question has the same answer.
  assert.equal((await told(dev, 0, [point(start)])).text, full.text);
  // Alex learns nothing about it.
  assert(!(await told(north, 0, [point(start)])).text.includes("layout"));
  // One more is too many. A new list is the way on.
  ({ block } = await added(await edit(north, block, { destination: crm.destination })));
  await expect(await changes(dev, 0, [point(start)]), 409, unavailable);
  // For Dev, who made some of them. Alex is told of fewer.
  const shared = await told(north, 0, [point(start)]);
  assert.equal(shared.changes.length, WINDOW + 1 - layouts.length);
  assert.equal(shared.position, WINDOW + 1);
  assert.equal((await told(dev, 1, [point(first)])).changes.length, WINDOW);
  const latest = await list(dev, [point(start)]);
  assert.equal(latest.restored, false);
  assert.deepEqual((await told(dev, latest.position, [point(latest)])).changes, []);

  // What was never here is no point to go on from, for reading or for writing.
  const elsewhere = await list(south, []);
  const { position, mark } = latest;
  const wrong: object[][] = [
    [{ position, mark: crypto.randomUUID() }],
    [{ position, mark: "" }],
    [{ position, mark: "\0" }],
    [{ position: 1, mark: elsewhere.mark }],
    [{ position: 0, mark: south.context.workspace_id }],
    [{ position: position + 1, mark }],
    [{ position: 2 ** 52, mark }],
    [{ position: -1, mark }],
    [point(latest), { position: position - 1, mark }],
  ];
  for (const seen of wrong) {
    await expect(await changes(dev, position, seen), 409, unavailable);
    assert.equal((await list(dev, seen)).restored, true);
    await expect(await add(north, { ...crm, seen }), 409, lost);
    await expect(await edit(north, block, { name: "Never" }, undefined, seen), 409, lost);
    await expect(await arrange(dev, block, version, { seen }), 409, lost);
  }
  // Many answers can overlap in one page, but not without end.
  const most = Array.from({ length: MOST_POINTS }, () => point(latest));
  const tooMany = [...most, point(latest)];
  const invalid = { error: "invalid_request" };
  assert.deepEqual((await told(dev, position, most)).changes, []);
  assert.equal((await list(dev, most)).restored, false);
  await expect(await dev.send("blocks", { workspace: dev.context, seen: tooMany }), 400, invalid);
  await expect(await changes(dev, position, tooMany), 400, invalid);
  await expect(await add(north, { ...crm, seen: tooMany }), 400, invalid);
  await expect(await edit(north, block, { name: "No" }, undefined, tooMany), 400, invalid);
  await expect(await remove(north, block, undefined, tooMany), 400, invalid);
  await expect(await arrange(dev, block, version, { seen: tooMany }), 400, invalid);
  // A version says what the person saw, so a client has to have seen that much.
  await expect(await changes(dev, position, []), 409, unavailable);
  await expect(await changes(dev, position, [point(first)]), 409, unavailable);
  await expect(await edit(north, block, { name: "Never" }, undefined, []), 409, lost);
  assert.deepEqual(await list(dev, []), latest);

  // The dump. Everything after it is lost.
  const kept = crypto.randomUUID();
  const renamed = await added(await edit(north, block, { name: "In the dump" }, kept));
  const { secret, invitation } = await inviter(north).link();
  copy.start();
  copy.loadFrom(database);
  await expect(await inviter(north).revoke(invitation), 204);
  const gone = crypto.randomUUID();
  const goneToo = crypto.randomUUID();
  const goneLayout = crypto.randomUUID();
  const early = await added(await edit(north, renamed.block, { name: "Lost" }, gone));
  const after = await added(await edit(north, early.block, { name: "Lost too" }, goneToo));
  const shape = { entries: [{ block: block.block_id }], changed: {} };
  const arranged = { operation_id: goneLayout, seen: [point(after)], layout: shape };
  await expect(await arrange(dev, block, version, arranged), 200);
  const old = await list(dev, []);
  await running.stop();

  const again = await launch(copy, running.port);
  // Sessions in the dump go on.
  assert.equal((await list(north, [point(renamed)])).restored, false);
  await startOver(north);
  let other = renamed.block;
  const paints = ["red", "green"];
  while (other.version <= old.position)
    other = (await added(await edit(north, other, { paint: paints[other.version % 2] }))).block;
  const fresh = await list(dev, []);
  assert(fresh.position > old.position);

  // Every number is a valid one here, and nothing goes on from there.
  await expect(await changes(dev, old.position, [point(old)]), 409, unavailable);
  assert.deepEqual(await list(dev, [point(old)]), { ...fresh, restored: true });
  const seen = [point(old)];
  await expect(await add(north, { ...crm, seen }), 409, lost);
  await expect(await edit(north, after.block, { name: "Stale" }, undefined, seen), 409, lost);
  await expect(await remove(north, after.block, undefined, seen), 409, lost);
  await expect(await arrange(dev, block, old.layout.version, { seen }), 409, lost);
  // Neither does it help to have seen something that both have.
  const both = [point(renamed), point(old)];
  await expect(await edit(north, after.block, { name: "Stale" }, undefined, both), 409, lost);
  // Repeated, what the dump holds is what it was. What it lost is not saved, and says so.
  assert.deepEqual(
    await added(await edit(north, block, { name: "In the dump" }, kept, seen)),
    renamed,
  );
  await expect(await edit(north, after.block, { name: "Lost too" }, goneToo, seen), 409, lost);
  await expect(await arrange(dev, block, version, arranged), 409, lost);
  await expect(await edit(north, block, { name: "Other" }, kept, seen), 409, {
    error: "operation_reused",
  });
  // Someone who may not change a block learns no more than before.
  const cam = await enter(again.url, "cam");
  await expect(await edit(cam, after.block, { name: "Stale" }, undefined, seen), 403, {
    error: "forbidden",
  });
  // One made from what the dump holds is as good as new, and is saved once.
  const anew = await edit(north, renamed.block, { name: "Lost" }, gone, [point(renamed)]);
  assert.equal((await added(anew)).position, fresh.position + 1);
  // A client that saw no more than the dump holds goes on as if nothing had happened.
  assert((await told(dev, renamed.position, [point(renamed)])).changes.length > 1);
  assert.equal(copy.sql("SELECT count(*) - count(DISTINCT mark) FROM changes"), "0");
  for (const logs of [running.logs(), again.logs()])
    for (const secret of ["Lost", "In the dump", "Stale", mark, old.mark, "crm.example"])
      assert(!logs.includes(secret), `The log mentions ${secret}`);
  // What an operator does by hand, as `docs/restore.md` says. A copy revives sessions,
  // and a link that was revoked since.
  const { preview } = invitee(again.url, instance_id);
  await expect(await preview(secret), 200);
  const guide = readFileSync("docs/restore.md", "utf8");
  copy.sql(/```sql\n([^`]+)```/.exec(guide)![1]!);
  await expect(await preview(secret), 410, { error: "invitation_revoked" });
  await expect(await changes(dev, renamed.position, [point(renamed)]), 401);
  await again.stop();
}

/** What a client that starts over after a restore knows: only what is there now. */
async function startOver(place: Place) {
  tell(place.context.workspace_id, await read(place), true);
  return place;
}

/**
 * The instance goes back to a real copy of its data directory and then takes other
 * changes past the position that open pages are at. They have been open all along.
 */
export async function browserRestore(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "restore-browser");
  let server = running;
  const origin = await webOrigin("127.0.0.1", running.url);
  const enter = async () => (await signIn(server.url, instance_id, "alex")).enter("North");
  let north = await enter();
  const create = async (name: string, more = {}) =>
    (await added(await add(north, { ...crm, name, ...more }))).block;
  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const here: Record<string, Block> = {};
  for (const name of ["Kept", "Typed", "Sent", "Gone", "Back"]) here[name] = await create(name);

  async function start(at?: Block) {
    const link = at ? `${address}?page=block-${at.block_id}` : address;
    const dev = await visit(browser, link, "North", "dev", wide);
    const form = dev.page.getByRole("dialog", { name: "Edit block" });
    return {
      ...dev,
      form,
      name: dev.page.getByLabel("Name", { exact: true }),
      net: await network(dev.page),
      item: (name: string) => dev.page.getByRole("menuitem", { name, exact: true }).last(),
      rename: async (name: string) => {
        await dev.button("Edit").press("Enter");
        await form.waitFor();
        await dev.page.getByLabel("Name", { exact: true }).fill(name);
      },
    };
  }
  const one = await start(here["Typed"]);
  const two = await start(here["Sent"]);
  const three = await start(here["Kept"]);
  await one.heading("Typed");
  await two.heading("Sent");

  await running.stop();
  database.backUp();
  server = await launch(database, running.port);
  north = await enter();
  for (const { page } of [one, two])
    await page.getByText(stale).waitFor({ state: "detached", timeout: 10000 });

  // All of this is lost later: a block that was opened, a folder, a rename, a removal.
  const lost = await create("Lost");
  await one.tile("Lost").press("Enter");
  await one.heading("Lost");
  await one.tile("Kept").press("Shift+F10");
  await one.item("Move to").press("Enter");
  await one.item("Create a folder").press("Enter");
  await two.page.getByRole("button", { name: /^New folder, / }).waitFor();
  await two.rename("Sent and lost");
  await two.form.getByRole("button", { name: "Save" }).press("Enter");
  await two.form.waitFor({ state: "hidden" });
  await one.tile("Sent and lost").waitFor();
  await expect(await remove(north, here["Gone"]!), 200);
  for (const { tile } of [one, two]) await tile("Gone").waitFor({ state: "detached" });
  // One has a form open. Two saved an edit whose answer never comes.
  await one.tile("Typed").press("Enter");
  await one.rename("Typed by Dev");
  await two.net.silence();
  two.net.hold("edit", "layout");
  await two.tile("Typed").press("Shift+F10");
  await two.item("Move to").press("Enter");
  await two.item("Move to the top").press("Enter");
  await two.page.getByRole("menu").first().waitFor({ state: "detached" });
  const moved = await two.net.edit(true, "layout");
  assert(moved.change, "The layout did not commit");
  await delay(100);
  await two.rename("Committed and lost");
  await two.form.getByRole("button", { name: "Save" }).press("Enter");
  const sent = await two.net.edit();
  assert(sent.change, "The edit did not commit");
  // Three asked for changes, and the answer is on its way for longer than all of this.
  await three.net.silence();
  // The first question is whether it missed anything, and the next one waits.
  await (await three.net.request("feed"))!.continue();
  const slow = (await three.net.request("feed"))!;
  for (let i = 0; i < 3; i++) await create("Told too late");
  const { after: asked } = slow.request().postDataJSON() as { after: number };
  const late = await slow.fetch();
  assert((await late.text()).includes("Told too late"));
  // Three renames one, which commits, but the answer is slow. Then it removes another one.
  three.net.hold("edit");
  await three.rename("Answered and lost");
  await three.form.getByRole("button", { name: "Save" }).press("Enter");
  const answered = await three.net.edit();
  assert(answered.change, "The edit did not commit");
  await three.page.keyboard.press("Escape");
  await three.form.waitFor({ state: "hidden" });
  await delay(100);
  await three.tile("Back").press("Enter");
  await three.heading("Back");
  await three.button("Remove").press("Enter");
  const question = three.page.getByRole("alertdialog");
  await question.getByRole("button", { name: "Remove" }).press("Enter");
  await three.tile("Back").waitFor({ state: "detached" });
  const before = (await read(north)).position;

  await server.stop();
  database.restore();
  server = await launch(database, running.port);
  // Before either page is back: other changes, past where they are.
  north = await startOver(await enter());
  const now = async (name: string) => (await read(north)).blocks.find((b) => b.name === name)!;
  await added(await edit(north, await now("Kept"), { name: "Kept again" }));
  const other = await create("Other");
  const passTo = async (position: number) => {
    for (let last = await read(north); last.position < position; last = await read(north))
      await added(
        await edit(north, await now("Other"), { paint: last.position % 2 ? "red" : "green" }),
      );
  };
  // The late answer starts before where the other history is, and ends after it.
  await passTo(asked + 1);
  // The answer from before says that it is saved.
  await answered.answer();
  // Three hears of it from the answer to something else.
  await three.tile("Typed").press("Shift+F10");
  for (const item of ["Move to", "Move to the bottom"]) {
    await delay(100);
    await three.item(item).press("Enter");
  }
  await promptly(three.tile("Other").waitFor(), "The other history", 15000);
  const shown = await watchRail(three.page);
  await slow.fulfill({ response: late });
  await delay(300);
  await three.net.open("feed", "edit");
  await passTo(before + 3);
  await sent.lose();
  await moved.lose();
  await two.net.open("edit", "layout", "feed");

  assert(!(await shown()).includes("Told too late"), "The page mixed two histories");

  const names = ["Kept again", "Typed", "Sent", "Gone", "Back", "Other"];
  for (const { page } of [one, two, three]) {
    // One has a form open in front of it.
    const tile = page.locator('nav [aria-label^="Other, opens"]');
    await promptly(tile.waitFor(), "The other history", 15000);
    await page.getByText(stale).waitFor({ state: "detached", timeout: 10000 });
    await delay(500);
    const rail = await page
      .locator("nav [data-drag]")
      .evaluateAll((all) =>
        all.map((at) => at.getAttribute("aria-label")!.replace(/, opens .*$/, "")),
      );
    assert.deepEqual(rail, names, "The rail is not what a fresh read says");
    const seen = await page.content();
    for (const ghost of [lost.name + '"', "Sent and lost", "New folder"])
      assert(!seen.includes(ghost), `${ghost} is still on the page`);
  }
  assert.deepEqual(
    (await read(north)).blocks.map((b) => b.name),
    names,
  );
  // Three was told that both were saved. They are not any more, and the page says so.
  await three.page.getByText("Back, which you removed, is back.").waitFor();
  await three.page
    .getByRole("region", { name: "Changes to Kept again" })
    .getByText("North was restored. What you typed is still here.")
    .waitFor();
  await capture(three.page, "recovery-undone");
  // What Dev sent is not saved, and the page says so with the text intact.
  const why = "restored to an earlier state";
  await two.form.getByText(why).waitFor();
  assert.equal(await two.name.inputValue(), "Committed and lost");
  await capture(two.page, "recovery-refused");
  await two.page.keyboard.press("Escape");
  const rail = two.page.getByRole("region", { name: "Changes to your rail" });
  await rail.getByText("North was restored. You can").waitFor();
  for (const [width, colorScheme] of [
    [1200, "light"],
    [430, "light"],
    [320, "dark"],
  ] as const) {
    await two.page.setViewportSize({ width, height: 700 });
    await two.page.emulateMedia({ colorScheme });
    await fits(two.page);
    await capture(two.page, `recovery-notices-${String(width)}`);
  }
  await touchable(two.page, "region");
  await two.page
    .getByRole("region", { name: "Restored workspace" })
    .getByRole("button", { name: "Dismiss" })
    .tap();
  await two.page.getByText("North was restored", { exact: true }).waitFor({ state: "detached" });
  await two.page.setViewportSize(wide);
  // The open form still has what was typed, and saves it now.
  assert.equal(await one.name.inputValue(), "Typed by Dev");
  await one.form.getByRole("button", { name: "Save" }).press("Enter");
  await one.form.waitFor({ state: "hidden" });
  await two.tile("Typed by Dev").waitFor();
  assert.equal((await read(north)).blocks[1]!.name, "Typed by Dev");
  await capture(one.page, "recovery-restored");
  // Nothing that is gone is left where the page keeps what was opened.
  await one.button("Home").press("Enter");
  await one.page.getByRole("region", { name: "Recently visited" }).waitFor();
  assert(!(await one.page.content()).includes("Lost"));
  await one.page.keyboard.press("Control+k");
  await one.page.getByRole("combobox").fill("Lost");
  await delay(300);
  assert.equal(await one.page.getByRole("option", { name: /Lost/ }).count(), 0);
  assert(!(await one.page.evaluate(() => JSON.stringify(localStorage))).includes(lost.block_id));
  assert.equal(other.name, "Other");
  for (const { context, page } of [one, two, three] as Visitor[]) {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await context.close();
  }
  await server.stop();
}

/** Alex owns it. Dev, Bea and Cam are Admins, so that each case has a person to itself. */
export async function workspaces(database: Postgres, browser: Browser, code: string) {
  const { running, instance_id } = await seedTeam(database, code);
  const origin = await webOrigin("127.0.0.1", running.url);
  const owner = await signIn(running.url, instance_id, "alex");
  async function world(name: string, ...blocks: string[]) {
    database.sql(`WITH w AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
        SELECT '${name}', id, gen_random_uuid()::text, false FROM accounts WHERE username='alex' RETURNING id)
      INSERT INTO memberships (workspace_id, account_id, role)
      SELECT w.id, a.id, CASE username WHEN 'alex' THEN 'owner' ELSE 'admin' END
      FROM w, accounts a WHERE username IN ('alex', 'dev', 'bea', 'cam')`);
    const alex = await owner.enter(name);
    const here: Record<string, Block> = {};
    for (const block of blocks)
      here[block] = (await added(await add(alex, { ...crm, name: block }))).block;
    const link = `${origin}/instances/${instance_id}/workspaces/${alex.context.workspace_id}`;
    return { name, alex, here, link };
  }
  let arriving: Promise<unknown> = Promise.resolve();
  async function start(
    { name, here, link }: Awaited<ReturnType<typeof world>>,
    at: string,
    username = "dev",
    viewport = wide,
    dark = false,
  ) {
    // One at a time, because the instance limits how many it checks at once.
    const address = `${link}?page=block-${here[at]!.block_id}`;
    const arrival = arriving.then(() => visit(browser, address, name, username, viewport, dark));
    arriving = arrival.catch(() => {});
    const visitor = await arrival;
    const { page, button, tile } = visitor;
    await visitor.heading(at);
    const form = page.getByRole("dialog", { name: "Edit block" });
    const field = page.getByLabel("Name", { exact: true });
    const type = async (to: string) => {
      await button("Edit").press("Enter");
      await form.waitFor();
      await delay(100);
      await field.fill(to);
    };
    return {
      ...visitor,
      ...{ form, field, type, net: await network(page), stale: page.getByText(stale) },
      edits: page.getByRole("region", { name: /^Changes to (?!your rail)/ }),
      moves: page.getByRole("region", { name: "Changes to your rail" }),
      rail: () => railOf(page),
      /** Save and leave the form without waiting for an answer. */
      sendOff: async (to: string) => {
        await type(to);
        await form.getByRole("button", { name: "Save" }).press("Enter");
        await form.getByRole("button", { name: "Saving…" }).waitFor();
        await page.keyboard.press("Escape");
        await form.waitFor({ state: "hidden" });
        await delay(100);
      },
      toTheTop: async (name: string) => {
        await tile(name).focus();
        await tile(name).press("Shift+F10");
        for (const item of ["Move to", "Move to the top"]) {
          await delay(100);
          await page.getByRole("menuitem", { name: item, exact: true }).last().press("Enter");
        }
        await page.getByRole("menu").first().waitFor({ state: "detached" });
      },
    };
  }
  return { running, world, start };
}
export const railOf = (page: Page) =>
  page
    .locator("nav [data-drag]")
    .evaluateAll((all) =>
      all.map((at) => at.getAttribute("aria-label")!.replace(/, opens .*$/, "")),
    );
export async function leave({
  page,
  context,
}: Pick<Visitor, "page"> & { context: { close(): Promise<void> } }) {
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await context.close();
}
/** How often an operation is in the history. */
const recorded = (database: Postgres, id: string) =>
  Number(database.sql(`SELECT count(*) FROM changes WHERE operation_id='${id}'`));

/** The server stops, and then the database, while a person is in the middle of something. */
export async function browserRestarts(database: Postgres, browser: Browser) {
  const { running, world, start } = await workspaces(database, browser, "restarts-browser");
  const w = await world("Works", "Sent", "Typed", "Third");
  const dev = await start(w, "Sent");
  const { page, net } = dev;

  // An edit and a layout are on their way, and a form is open.
  net.hold("edit", "layout");
  await dev.toTheTop("Third");
  await dev.sendOff("Sent before");
  await dev.tile("Typed").press("Enter");
  await dev.heading("Typed");
  await dev.type("Typed before");
  await running.stop();
  await net.open("edit", "layout");
  await dev.stale.waitFor();
  assert.equal(await dev.field.inputValue(), "Typed before");
  await page.keyboard.press("Escape");
  await dev.form.waitFor({ state: "hidden" });
  await delay(100);
  await dev.edits.getByText("Could not confirm your changes to Sent before").waitFor();
  await dev.moves.getByText("Could not confirm your changes to your rail").waitFor();
  assert.deepEqual(await dev.rail(), ["Third", "Sent before", "Typed"]);
  await capture(page, "recovery-server-stopped");
  await dev.type("Typed before");
  let server = await launch(database, running.port);
  // The page is back by itself. What a person did waits for them.
  await dev.stale.waitFor({ state: "detached", timeout: 10000 });
  assert.equal(await dev.field.inputValue(), "Typed before");
  await dev.form.getByRole("button", { name: "Save" }).press("Enter");
  await dev.form.waitFor({ state: "hidden" });
  for (const notice of [dev.edits, dev.moves]) {
    await notice.getByRole("button", { name: "Try again" }).press("Enter");
    await notice.waitFor({ state: "detached" });
  }
  assert.deepEqual(await dev.rail(), ["Third", "Sent before", "Typed before"]);
  const names = async () => (await read(w.alex)).blocks.map((b) => b.name);
  assert.deepEqual(await names(), ["Sent before", "Typed before", "Third"]);

  // The database ends in the middle of a commit, and while the page waits for changes.
  database.sql(hold("NEW.block->>'name' = 'Interrupted'"));
  await dev.tile("Third").press("Enter");
  await dev.heading("Third");
  net.hold("edit");
  await dev.sendOff("Interrupted");
  const request = (await net.request("edit"))!;
  const { operation_id } = request.request().postDataJSON() as { operation_id: string };
  const reply = page.waitForResponse((r) => r.url().endsWith("/blocks/edit"));
  await net.open("edit");
  await request.continue();
  await delay(300);
  database.stop("immediate");
  assert((await reply).status() >= 500);
  await dev.edits.getByText("Could not confirm your changes to Interrupted").waitFor();
  // The question that waits for changes is answered within 8 seconds.
  await dev.stale.waitFor({ timeout: 12000 });
  // Retry says so again instead of pretending.
  await page.getByRole("tabpanel").getByRole("button", { name: "Retry" }).press("Enter");
  await dev.stale.waitFor();
  database.start();
  assert.equal(recorded(database, operation_id), 0);
  await dev.stale.waitFor({ state: "detached", timeout: 35000 });
  assert.deepEqual(await names(), ["Sent before", "Typed before", "Third"]);
  await dev.edits.getByRole("button", { name: "Try again" }).press("Enter");
  await dev.edits.waitFor({ state: "detached" });
  assert.equal(recorded(database, operation_id), 1);
  assert.deepEqual(await names(), ["Sent before", "Typed before", "Interrupted"]);
  await leave(dev);
  await server.stop();
}

/** A connection that ends and comes back, with everything that can happen meanwhile. */
export async function browserReconnect(database: Postgres, browser: Browser) {
  const { running, world, start } = await workspaces(database, browser, "reconnect-browser");
  type Device = Awaited<ReturnType<typeof start>>;
  /** Count what a page asks for from now on. */
  function count(page: Page) {
    const asked = { list: 0, refused: 0 };
    page.on("request", (r) => {
      if (/\/blocks$/.test(r.url())) asked.list++;
    });
    page.on("response", (r) => {
      if (/\/changes$/.test(r.url()) && r.status() === 409) asked.refused++;
    });
    return asked;
  }
  /** The page waits for changes, and that connection ends. The next one is held. */
  async function cut({ net }: Device) {
    await net.silence();
    await (await net.request("feed"))!.abort();
  }
  /** Nothing reaches the instance any more. */
  async function offline(page: Page) {
    await page.route("**/api/**", (route) => route.abort());
    await page.evaluate(() => window.dispatchEvent(new Event("visibilitychange")));
    await page.getByText(stale).waitFor();
    return () => page.unroute("**/api/**");
  }
  const cases: Record<string, () => Promise<Device>> = {
    "a short cut": async () => {
      const w = await world("Short", "A", "B");
      const dev = await start(w, "A");
      await cut(dev);
      const asked = count(dev.page);
      let { A } = w.here;
      for (let i = 1; i <= 5; i++)
        A = (await added(await edit(w.alex, A!, { name: `A${String(i)}` }))).block;
      await added(await add(w.alex, { ...crm, name: "C" }));
      await dev.net.open("feed");
      await dev.heading("A5");
      assert.deepEqual(await dev.rail(), ["A5", "B", "C"]);
      // It went on from the last change it had, so it never was out of date for long.
      assert.deepEqual(asked, { list: 0, refused: 0 });
      // Nothing gets through for so long that the page says so. That it heard nothing does
      // not mean that it missed too much.
      let online = await offline(dev.page);
      A = (await added(await edit(w.alex, A!, { name: "A6" }))).block;
      await expect(await remove(w.alex, w.here["B"]!), 200);
      await delay(2500);
      await online();
      await dev.stale.waitFor({ state: "detached", timeout: 3000 });
      await dev.heading("A6");
      assert.deepEqual(await dev.rail(), ["A6", "C"]);
      // The same while nobody looks at the page.
      online = await offline(dev.page);
      await setVisible(dev.page, false);
      A = (await added(await edit(w.alex, A!, { name: "A7" }))).block;
      await online();
      await setVisible(dev.page, true);
      await dev.stale.waitFor({ state: "detached", timeout: 3000 });
      await dev.heading("A7");
      // Neither does looking at it again.
      for (let i = 0; i < 3; i++) {
        await dev.recheck();
        await delay(100);
      }
      await added(await edit(w.alex, A!, { name: "A8" }));
      await dev.heading("A8");
      assert.deepEqual(asked, { list: 0, refused: 0 });
      return dev;
    },
    "a long cut": async () => {
      const w = await world("Long", "A", "B");
      const dev = await start(w, "A");
      await cut(dev);
      const asked = count(dev.page);
      let { A } = w.here;
      for (let i = 0; i <= WINDOW; i++)
        A = (await added(await edit(w.alex, A!, { name: `A${String(i)}` }))).block;
      await expect(await remove(w.alex, w.here["B"]!), 200);
      await dev.net.open("feed");
      await dev.heading(`A${String(WINDOW)}`);
      assert.deepEqual(await dev.rail(), [`A${String(WINDOW)}`]);
      assert.deepEqual(asked, { list: 1, refused: 1 });
      return dev;
    },
    // Both were saved and nobody said so. The feed does, once it is back.
    "lost replies": async () => {
      const w = await world("Replies", "A", "B", "C");
      const dev = await start(w, "A");
      const { net } = dev;
      net.hold("edit", "layout");
      await net.silence();
      await dev.toTheTop("C");
      const layout = await net.edit(true, "layout");
      await dev.sendOff("A saved");
      const name = await net.edit();
      await layout.lose();
      await name.lose();
      for (const notice of [dev.edits, dev.moves])
        await notice.getByText("Could not confirm").waitFor();
      await capture(dev.page, "recovery-unconfirmed");
      await net.open("feed", "edit", "layout");
      for (const notice of [dev.edits, dev.moves]) await notice.waitFor({ state: "detached" });
      assert.deepEqual(await dev.rail(), ["C", "A saved", "B"]);
      for (const id of [name.operation_id, layout.operation_id])
        assert.equal(recorded(database, id), 1);
      return dev;
    },
    "a session that ends": async () => {
      const w = await world("Session", "Before");
      const bea = await start(w, "Before", "bea");
      const online = await offline(bea.page);
      await bea.heading("Before");
      await added(await edit(w.alex, w.here["Before"]!, { name: "Unseen" }));
      database.sql(
        "DELETE FROM sessions WHERE account_id=(SELECT id FROM accounts WHERE username='bea')",
      );
      await online();
      await bea.says("Your session ended. Sign in again.");
      const seen = await bea.page.content();
      for (const name of ["Before", "Unseen"]) assert(!seen.includes(name), `${name} is shown`);
      return bea;
    },
    // Another window of the same browser signs in as someone else.
    "another account": async () => {
      const w = await world("Account", "Before");
      const mine = await world("Private", "Of Dev");
      database.sql(`DELETE FROM memberships m USING accounts a, workspaces w WHERE a.id=m.account_id
        AND w.id=m.workspace_id AND w.name='Account' AND a.username='dev'`);
      const cam = await start(w, "Before", "cam");
      const online = await offline(cam.page);
      const window = await cam.context.newPage();
      await window.goto(mine.link);
      await window.getByRole("heading", { name: "Private", exact: true }).waitFor();
      await window.keyboard.press("Control+,");
      await window.getByRole("button", { name: "Sign out this device" }).press("Enter");
      const enter = window.getByRole("button", { name: "Sign in", exact: true });
      await enter.click();
      await window.getByLabel("Username").fill("dev");
      await window.getByLabel("Password", { exact: true }).fill(workspacePassword);
      await enter.click();
      await window.getByRole("heading", { name: "Private", exact: true }).waitFor();
      const shows = async () => {
        const seen = await cam.page.content();
        for (const name of ["Before", "Of Dev"]) assert(!seen.includes(name), `${name} is shown`);
      };
      // The other window said that Cam left. This one could not ask who is there now.
      await cam.says("Could not reach the server.");
      await shows();
      await capture(cam.page, "recovery-failed");
      await online();
      await cam.button("Retry").first().press("Enter");
      await cam.heading("Workspace unavailable");
      await shows();
      return cam;
    },
    "another role": async () => {
      const w = await world("Role", "Before", "Other");
      const dev = await start(w, "Before");
      dev.net.hold("edit");
      await dev.sendOff("Not allowed any more");
      const sent = await dev.net.edit(false);
      const online = await offline(dev.page);
      await sent.lose();
      database.sql(`UPDATE memberships m SET role='viewer' FROM accounts a, workspaces w
        WHERE a.id=m.account_id AND w.id=m.workspace_id AND w.name='Role' AND a.username='dev'`);
      await online();
      await dev.net.open("edit");
      await dev.stale.waitFor({ state: "detached", timeout: 10000 });
      await dev.button("Edit").waitFor({ state: "detached" });
      await dev.edits.getByText("Only the Owner and Admins can edit blocks.").waitFor();
      await capture(dev.page, "recovery-role");
      assert.equal((await read(w.alex)).blocks[0]!.name, "Before");
      return dev;
    },
    "a membership that ends": async () => {
      const w = await world("Member", "Before");
      const dev = await start(w, "Before");
      const online = await offline(dev.page);
      database.sql(`DELETE FROM memberships m USING accounts a, workspaces w WHERE a.id=m.account_id
        AND w.id=m.workspace_id AND w.name='Member' AND a.username='dev'`);
      await online();
      await dev.says("Your access to this workspace ended");
      assert(!(await dev.page.content()).includes("Before"));
      return dev;
    },
  };
  await inLanes(cases, async (one) => leave(await one()));
  await running.stop();
}

/** Run independent cases side by side. `SNOWBLOCKS_CASE` picks some by name. */
export async function inLanes<Case>(
  cases: Record<string, Case>,
  run: (one: Case) => Promise<void>,
) {
  const waiting = Object.entries(cases).filter(([name]) =>
    name.includes(process.env.SNOWBLOCKS_CASE ?? ""),
  );
  const lanes = Array.from({ length: 4 }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [name, one] = next;
      try {
        await run(one);
      } catch (cause) {
        throw new Error(`Case "${name}" failed`, { cause });
      }
    }
  });
  const failures = (await Promise.allSettled(lanes)).flatMap((o) =>
    o.status === "rejected" ? [o.reason as Error] : [],
  );
  if (failures.length) throw new AggregateError(failures);
}
