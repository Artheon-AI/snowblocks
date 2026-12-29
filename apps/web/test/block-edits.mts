import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page } from "playwright";

import {
  add,
  added,
  sales,
  cutOff,
  follow,
  hold,
  overlap,
  reader,
  site,
  fillOwn,
  addOwn,
  visit,
  startOver,
  type Block,
  type Change,
  type Place,
  type Removed,
  type Visitor,
} from "./blocks.mts";
import { launch, nextRequest, post, setVisible, webOrigin } from "./support.mts";
import { expect, inTheMiddle, seedTeam, seenIn, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const changed = { error: "block_changed" };
const unavailable = { error: "block_unavailable" };
const forbidden = { error: "forbidden" };
const reused = { error: "operation_reused" };

/** Change some fields of the block a person is looking at. */
export function edit(
  place: Place,
  { block_id, version }: Pick<Block, "block_id" | "version">,
  set: object,
  operation_id: string = crypto.randomUUID(),
  seen?: object[],
) {
  return place.send("blocks/edit", {
    ...{ workspace: place.context, operation_id, block_id, version, set },
    ...(seen && { seen }),
  });
}
export function remove(
  place: Place,
  { block_id, version }: Pick<Block, "block_id" | "version">,
  operation_id: string = crypto.randomUUID(),
  seen?: object[],
) {
  return place.send("blocks/remove", {
    ...{ workspace: place.context, operation_id, block_id, version },
    ...(seen && { seen }),
  });
}
/** Give everyone a block of one's own. */
export function share(
  place: Place,
  { block_id, version }: Pick<Block, "block_id" | "version">,
  operation_id: string = crypto.randomUUID(),
  seen?: object[],
) {
  return place.send("blocks/share", {
    ...{ workspace: place.context, operation_id, block_id, version },
    ...(seen && { seen }),
  });
}
export async function removed(response: Response) {
  return JSON.parse(await expect(response, 200)) as Removed;
}

export async function checkBlockEdits(database: Postgres) {
  const read = reader(database);
  const { running, instance_id } = await seedTeam(database, "block-edits");
  const { url } = running;
  const person = (username: string) => signIn(url, instance_id, username);
  const alex = await person("alex");
  const operator = await person("operator");
  const north = await alex.enter("North");
  const south = await alex.enter("South");
  const devNorth = await (await person("dev")).enter("North");
  const camNorth = await (await person("cam")).enter("North");
  const beaSouth = await (await person("bea")).enter("South");

  const history: Change[] = [];
  const keep = <T extends Change>(change: T) => {
    history.push(change);
    return change;
  };
  const addition = crypto.randomUUID();
  const first = keep(await added(await add(north, sales, addition)));
  const { block_id } = first.block;
  const wiki = keep(await added(await add(north, { ...sales, name: "Wiki" })));
  const theirs = await added(await add(south, { ...sales, destination: "https://south.example/" }));
  const inSouth = await read(south);

  // Alex and Dev looked at the same version. Different fields are both kept,
  // and the block keeps its identity and its place in the list.
  const icon = keep(await added(await edit(north, first.block, { glyph: "contacts" })));
  assert.deepEqual(icon.block, { ...first.block, version: 3, glyph: "contacts" });
  const name = keep(await added(await edit(devNorth, first.block, { name: " Deals " })));
  assert.deepEqual(name.block, { ...first.block, version: 4, glyph: "contacts", name: "Deals" });
  assert.deepEqual(await read(camNorth), { position: 4, blocks: [name.block, wiki.block] });

  // They compete for the name. The first save stands until someone reads it and decides.
  const mine = keep(await added(await edit(north, name.block, { name: "Pipeline" })));
  await expect(await edit(devNorth, name.block, { name: "Deals" }), 409, changed);
  // Nothing is saved in part.
  await expect(await edit(devNorth, name.block, { name: "Deals", paint: "red" }), 409, changed);
  assert.deepEqual((await read(north)).blocks[0], mine.block);
  // Asking for what is already saved is no conflict, and another field still merges.
  const agreed = keep(
    await added(await edit(devNorth, name.block, { name: "Pipeline", paint: "teal" })),
  );
  assert.deepEqual(agreed.block, { ...mine.block, version: 6, paint: "teal" });
  const again = crypto.randomUUID();
  const reapplied = keep(await added(await edit(devNorth, agreed.block, { name: "Deals" }, again)));
  assert.equal(reapplied.block.name, "Deals");
  // An icon can be cleared, which is different from leaving it alone.
  const cleared = keep(
    await added(
      await edit(north, reapplied.block, { glyph: null, destination: "HTTPS://Sales.Example/x" }),
    ),
  );
  assert.deepEqual(cleared.block, {
    ...reapplied.block,
    version: 8,
    glyph: null,
    destination: "https://sales.example/x",
  });
  // The icon changed and went back to none. Nobody's choice is lost by setting one.
  const back = keep(await added(await edit(devNorth, first.block, { glyph: "building" })));
  assert.equal(back.block.glyph, "building");

  // The reply to a rename was lost and someone renamed the block since. The
  // retry finds its own outcome and leaves the newer name alone.
  const renaming = crypto.randomUUID();
  await (await edit(north, back.block, { name: "Older" }, renaming)).body?.cancel();
  const older = keep(await added(await edit(north, back.block, { name: "Older" }, renaming)));
  const newer = keep(await added(await edit(devNorth, older.block, { name: "Newer" })));
  assert.deepEqual(await added(await edit(north, back.block, { name: "Older" }, renaming)), older);
  assert.deepEqual((await read(camNorth)).blocks, [newer.block, wiki.block]);

  // One operation means one thing, whichever kind of change it was.
  await expect(await edit(north, back.block, { name: "Other" }, renaming), 409, reused);
  await expect(await edit(north, older.block, { name: "Older" }, renaming), 409, reused);
  await expect(await edit(devNorth, back.block, { name: "Older" }, renaming), 409, reused);
  await expect(await remove(north, newer.block, renaming), 409, reused);
  await expect(await edit(north, newer.block, { name: "Sales" }, addition), 409, reused);

  // Editors, Viewers and people outside change nothing and learn nothing.
  for (const place of [camNorth, beaSouth]) {
    const target = place === camNorth ? newer.block : theirs.block;
    await expect(await edit(place, target, { name: "Mine" }), 403, forbidden);
    await expect(await edit(place, target, { name: "" }), 403, forbidden);
    await expect(await remove(place, target), 403, forbidden);
  }
  const outsider = { ...north.context, actor: operator.actor };
  for (const [operation, extra] of [
    ["edit", { set: { name: "Mine" } }],
    ["remove", {}],
  ] as const) {
    const body = { operation_id: again, block_id, ...extra };
    const send = (route: string, workspace: object, cookie: string) =>
      post(
        url,
        `workspaces/${route}/blocks/${operation}`,
        { workspace, seen: seenIn(route), version: seenIn(route)[0]!.position, ...body },
        cookie,
      );
    const { workspace_id } = north.context;
    await expect(await send(workspace_id, outsider, operator.cookie), 403, forbidden);
    // A request for North never lands in South, and South cannot name North's block.
    await expect(await send(south.context.workspace_id, north.context, alex.cookie), 400);
    await expect(
      await send(south.context.workspace_id, south.context, alex.cookie),
      404,
      unavailable,
    );
  }
  await expect(
    await edit(north, { block_id: crypto.randomUUID(), version: 1 }, { name: "Mine" }),
    404,
    unavailable,
  );
  // An ID no block can have names a missing block, for people who may ask.
  for (const wrong of ["none", "", "\0", block_id + "\0"]) {
    const target = { block_id: wrong, version: 1 };
    await expect(await edit(north, target, { name: "Mine" }), 404, unavailable);
    await expect(await remove(north, target), 404, unavailable);
    await expect(await edit(camNorth, target, { name: "Mine" }), 403, forbidden);
    await expect(await remove(camNorth, target), 403, forbidden);
  }
  // A version this block never had proves nothing about what the person saw,
  // even when they ask for what is already saved.
  for (const version of [wiki.block.version, 0, -1])
    for (const name of ["Mine", newer.block.name])
      await expect(await edit(north, { block_id, version }, { name }), 409, changed);

  // Nor does one from after everything this client says it has seen.
  await expect(await edit(north, { block_id, version: 99 }, { name: "Mine" }), 409, {
    error: "restored",
  });

  await expect(await edit(north, newer.block, { name: " " }), 422, { error: "invalid_name" });
  await expect(await edit(north, newer.block, { destination: "javascript:alert(1)" }), 422, {
    error: "invalid_destination",
  });
  for (const set of [
    {},
    { paint: "none" },
    { glyph: "none" },
    { version: 1 },
    { block_id },
    // Only an icon can be cleared. Null is refused beside a field that would be saved.
    { name: null, paint: "red" },
    { destination: null, paint: "red" },
    { paint: null, name: "Mine" },
  ])
    await expect(await edit(north, newer.block, set), 400);
  await expect(await edit(north, newer.block, { name: "Mine" }, "not an operation"), 400);
  await expect(await remove(north, newer.block, "not an operation"), 400);
  assert.deepEqual(await read(north), follow({ position: 0, blocks: [] }, history));

  // Alex confirmed the removal of what they saw. A rename since then needs another look.
  await expect(await remove(north, older.block), 409, changed);
  const before = await read(north);

  // A held rename commits first. The removal waiting behind it is out of date.
  const renamed = await overlap(
    database,
    camNorth,
    hold("NEW.block->>'name' = 'Held'"),
    () => edit(devNorth, newer.block, { name: "Held" }),
    () => remove(north, newer.block),
  );
  assert.deepEqual(
    renamed.responses.map((r) => r.status),
    [200, 409],
  );
  const held = keep(renamed.changes[0]!);
  assert("block" in held);

  // A held removal commits first. The edit waiting behind it finds no block.
  const removing = crypto.randomUUID();
  const gone = await overlap(
    database,
    camNorth,
    hold("NEW.removed IS NOT NULL"),
    () => remove(north, held.block, removing),
    () => edit(devNorth, held.block, { paint: "pink" }),
  );
  database.sql("DROP TRIGGER hold ON changes");
  assert.deepEqual(
    gone.responses.map((r) => r.status),
    [200, 404],
  );
  assert.deepEqual(gone.changes, [
    {
      ...{ position: before.position + 2, mark: gone.changes[0]!.mark },
      ...{ operation_id: removing, removed: block_id },
    },
  ]);
  keep(gone.changes[0]!);
  const after = { position: before.position + 2, blocks: [wiki.block] };
  assert.deepEqual(gone.clean, after);

  // No retry brings it back: not of the addition, an edit or the removal itself.
  assert.deepEqual(await added(await add(north, sales, addition)), first);
  assert.deepEqual(await added(await edit(north, back.block, { name: "Older" }, renaming)), older);
  assert.deepEqual(await removed(await remove(north, held.block, removing)), gone.changes[0]);
  await expect(await edit(devNorth, held.block, { name: "Back" }), 404, unavailable);
  await expect(await remove(devNorth, held.block), 404, unavailable);
  assert.deepEqual(await read(north), after);
  // A client that missed everything since any earlier list still ends in the same place.
  for (let position = 0; position <= history.length; position++) {
    const start = follow({ position: 0, blocks: [] }, history.slice(0, position));
    assert.deepEqual(follow(start, history), after);
  }

  // A retry needs the authority it had.
  const role = (to: string) =>
    database.sql(`UPDATE memberships m SET role='${to}' FROM accounts a
      WHERE a.id=m.account_id AND a.username='dev'`);
  role("viewer");
  await expect(await edit(devNorth, agreed.block, { name: "Deals" }, again), 403, forbidden);
  role("admin");
  assert.deepEqual(
    await added(await edit(devNorth, agreed.block, { name: "Deals" }, again)),
    reapplied,
  );

  // A block keeps its app and its logo with another name and address. The logo can go and come
  // back. Nothing gives a block another app, and one without an app has no logo.
  const notion = { ...sales, name: "Notion", app: "notion", glyph: "logo" };
  let app = (await added(await add(north, notion))).block;
  for (const set of [
    { name: "Client wiki", destination: "https://wiki.example/" },
    { glyph: null },
    { glyph: "book", paint: "red" },
    { glyph: "logo" },
  ]) {
    const { block } = await added(await edit(north, app, set));
    assert.deepEqual(block, { ...app, ...set, version: block.version });
    app = block;
  }
  assert.equal(app.app, "notion");
  await expect(await edit(north, app, { app: "slack" }), 400);
  await expect(await edit(north, wiki.block, { glyph: "logo" }), 422, { error: "no_logo" });
  // An app that left the list takes nothing from its blocks.
  database.sql(`UPDATE blocks SET app = 'left-the-list' WHERE id = '${app.block_id}'`);
  for (const set of [{ name: "Still here" }, { glyph: null }, { glyph: "logo" }])
    app = (await added(await edit(north, app, set))).block;
  assert.deepEqual([app.app, app.name, app.glyph], ["left-the-list", "Still here", "logo"]);
  await removed(await remove(north, app));

  // What the person saw is what is saved, so no history is needed to know it.
  database.sql(`CREATE TABLE aside AS SELECT * FROM changes;
    DELETE FROM changes WHERE position = ${String(wiki.position)}`);
  const alone = keep(await added(await edit(north, wiki.block, { paint: "amber" })));
  assert.deepEqual(alone.block, { ...wiki.block, version: alone.position, paint: "amber" });
  database.sql(`INSERT INTO changes SELECT * FROM aside
    WHERE position = ${String(wiki.position)}
      AND workspace_id = '${north.context.workspace_id}'; DROP TABLE aside`);
  const last = { position: alone.position, blocks: [alone.block] };

  // All of it survives a restart, for someone who signs in afterwards.
  await running.stop();
  const restarted = await launch(database);
  const camAgain = await (await signIn(restarted.url, instance_id, "cam")).enter("North");
  assert.deepEqual(await read(camAgain), last);
  const alexAgain = await signIn(restarted.url, instance_id, "alex");
  const northAgain = await alexAgain.enter("North");
  assert.deepEqual(await added(await add(northAgain, sales, addition)), first);
  assert.deepEqual(await removed(await remove(northAgain, held.block, removing)), gone.changes[0]);
  assert.deepEqual(await read(camAgain), last);
  // South had a Sales of its own all along.
  assert.deepEqual(await read(await alexAgain.enter("South")), inSouth);
  await restarted.stop();

  const logs =
    running.logs() +
    restarted.logs() +
    readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of ["sales.example", "Pipeline", "Newer", block_id, renaming, removing])
    assert(!logs.includes(value), "Private block data in diagnostics");
}

/** Everything a page's rail showed from now on, including between two frames. */
export async function watchRail(page: Page) {
  await page.evaluate(() => {
    const seen = new Set<string>();
    const note = () => {
      document
        .querySelectorAll('button[aria-label$="outside Snowblocks"]')
        .forEach((tile) => seen.add(tile.getAttribute("aria-label")!.split(",")[0]!));
    };
    note();
    new MutationObserver(note).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
    });
    Object.assign(window, { seen });
  });
  return () => page.evaluate(() => Array.from((window as unknown as { seen: Set<string> }).seen));
}

export async function browserBlockEdits(database: Postgres, browser: Browser) {
  const read = reader(database);
  const { running, instance_id } = await seedTeam(database, "edits-browser");
  const origin = await webOrigin("127.0.0.1", running.url);
  const outside = await site();
  const owner = await signIn(running.url, instance_id, "alex");
  const north = await owner.enter("North");
  const south = await owner.enter("South");
  const devNorth = await (await signIn(running.url, instance_id, "dev")).enter("North");
  const { block } = await added(await add(north, { ...sales, destination: outside.url }));
  await added(await add(north, { ...sales, name: "Wiki", paint: "green", glyph: "book" }));
  await added(await add(south, { ...sales, destination: outside.url + "south" }));
  const inSouth = await read(south);
  const saved = async () => (await read(north)).blocks.find((b) => b.block_id === block.block_id)!;
  /** Someone else saves something, wherever the block is now. */
  const elsewhere = async (set: object) => added(await edit(devNorth, await saved(), set));
  /** Dev's change commits just before Alex acts on what is still on screen. */
  const unseen = async (set: object, act: () => Promise<void>) => {
    await setVisible(page, false);
    await elsewhere(set);
    await act();
    await setVisible(page, true);
  };

  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const alex = await visit(browser, address, "North", "alex", { width: 1200, height: 768 });
  const { page, button } = alex;
  const name = page.getByLabel("Name", { exact: true });
  const form = page.getByRole("dialog", { name: /^Edit / });
  const save = form.getByRole("button", { name: /^(Save|Try again)$/ });
  const focused = (locator: ReturnType<typeof page.locator>) =>
    locator.and(page.locator(":focus")).waitFor();
  /** The rail behind an open window, which roles no longer reach. */
  const behind = (tile: string) =>
    page.locator(`button[aria-label^="${tile}, opens"]`).first().waitFor();
  const closed = () => form.waitFor({ state: "hidden" });
  const open = async () => {
    await button("Edit").press("Enter");
    await form.waitFor();
    await focused(name);
  };

  await alex.tile("Sales").press("Enter");
  await alex.heading("Sales");
  const link = page.url();

  // Alex picks an icon while Dev renames. Both are kept, and the form follows the name.
  await open();
  await inTheMiddle(page);
  await page.getByRole("radio", { name: "Contacts" }).check({ force: true });
  await unseen({ name: "Clients" }, () => save.click());
  await closed();
  assert.deepEqual([(await saved()).name, (await saved()).glyph], ["Clients", "contacts"]);
  await alex.heading("Clients");
  await open();
  await elsewhere({ paint: "teal" });
  await alex.recheck();
  await page.locator('input[name="paint"][aria-label="Teal"]:checked').waitFor({
    state: "attached",
  });

  // They compete for the name. Alex sees both and nothing is saved until they decide.
  await name.fill("Customers");
  const conflict = page.locator('[data-conflict="name"]');
  await unseen({ name: "Pipeline" }, async () => {
    await save.press("Enter");
    await conflict.getByText("Pipeline", { exact: true }).waitFor();
  });
  assert.equal(await name.inputValue(), "Customers");
  assert.equal((await saved()).name, "Pipeline");
  await name.press("Enter");
  await focused(button("Use saved name"));
  await page.keyboard.press("Enter");
  await focused(name);
  assert.equal(await name.inputValue(), "Pipeline");
  assert.equal(await conflict.count(), 0);
  // This time Alex keeps their own name, over another one saved in between.
  await name.fill("Customers");
  await elsewhere({ name: "Deals", paint: "red" });
  await alex.recheck();
  await conflict.getByText("Deals", { exact: true }).waitFor();
  await button("Keep my name").press("Enter");
  await focused(name);
  assert.equal(await name.inputValue(), "Customers");
  assert.equal((await saved()).name, "Deals", "Deciding is not saving");
  // The list cannot be read again after the save. The reply alone puts the change in its place.
  const labels = () =>
    page
      .getByRole("button", { name: /outside Snowblocks$/ })
      .evaluateAll((all) => all.map((tile) => tile.getAttribute("aria-label")!.split(",")[0]));
  const restore = await cutOff(page);
  await name.press("Enter");
  await closed();
  await alex.says(/What you see may be out of date/);
  await alex.heading("Customers");
  assert.deepEqual(await labels(), ["Customers", "Wiki"]);
  assert.deepEqual([(await saved()).name, (await saved()).paint], ["Customers", "red"]);
  await restore();

  // Alex's reply is slow, and Dev's newer rename is already on screen. The late
  // reply never puts the older name back.
  await open();
  await name.fill("Older");
  const slow = await nextRequest(page, "**/blocks/edit").holdsReply();
  await name.press("Enter");
  await slow.done;
  await elsewhere({ name: "Newer" });
  await alex.recheck();
  await behind("Newer");
  const afterNewer = await watchRail(page);
  await slow.release();
  await closed();
  await alex.recheck();
  await alex.heading("Newer");
  assert.deepEqual(await afterNewer(), ["Newer", "Wiki"]);

  // Removing asks first. A change made since then is shown before it goes.
  const confirm = page.getByRole("alertdialog");
  await button("Remove from workspace").press("Enter");
  await confirm.getByRole("heading", { name: "Remove Newer from North?" }).waitFor();
  await inTheMiddle(page);
  await page.keyboard.press("Escape");
  await confirm.waitFor({ state: "hidden" });
  await focused(button("Remove from workspace"));
  await button("Remove from workspace").press("Enter");
  await unseen({ name: "Payroll" }, async () => {
    await confirm.getByRole("button", { name: "Remove" }).press("Enter");
    await confirm.getByText(/This block changed since you opened this/).waitFor();
  });
  await confirm.getByRole("heading", { name: "Remove Payroll from North?" }).waitFor();
  assert.equal((await saved()).name, "Payroll");
  // The same goes for a change that arrives while the question is open.
  await page.keyboard.press("Escape");
  await confirm.waitFor({ state: "hidden" });
  await focused(button("Remove from workspace"));
  await button("Remove from workspace").press("Enter");
  await confirm.getByRole("heading", { name: "Remove Payroll from North?" }).waitFor();
  assert.equal(await confirm.getByText(/This block changed/).count(), 0);
  await elsewhere({ name: "Wages" });
  await confirm.getByText(/It is now Wages/).waitFor();
  await confirm.getByRole("button", { name: "Remove anyway" }).waitFor();
  await elsewhere({ name: "Payroll" });
  await confirm.getByRole("heading", { name: "Remove Payroll from North?" }).waitFor();
  await page.keyboard.press("Escape");

  // Leave traces of the block: another tab, and history on both sides.
  await alex.tile("Payroll").click({ modifiers: ["ControlOrMeta"] });
  await button("Home").press("Enter");
  await alex.tile("Payroll").press("Enter");
  await button("Home").press("Enter");
  await button("Back").press("Enter");
  await alex.heading("Payroll");
  assert.equal(await page.getByRole("tab").count(), 2);
  // An older read is still on its way when the removal commits, and so is its reply.
  await button("Remove from workspace").press("Enter");
  const oldList = await nextRequest(page, "**/blocks").holdsReply();
  // The page may drop an answer to go on asking, so each question gets this one until it reads.
  const changes = /\/changes$/;
  await page.route(changes, (route) => route.fulfill(startOver).catch(() => {}));
  await alex.recheck();
  await oldList.done;
  await page.unroute(changes);
  const removal = await nextRequest(page, "**/blocks/remove").holdsReply();
  await confirm.getByRole("button", { name: "Remove" }).press("Enter");
  await removal.done;
  await page.keyboard.press("Escape");
  await confirm.getByRole("button", { name: "Removing…" }).waitFor();
  await removal.release();
  await alex.heading("Welcome back, alex");
  const afterRemoval = await watchRail(page);
  await oldList.release();
  await alex.recheckAnswered();
  assert.deepEqual(await afterRemoval(), ["Wiki"]);
  // The button that asked is gone, so the keyboard continues from the top of the page.
  await focused(page.locator("#sheet").getByRole("button").first());
  // Its other tab and both sides of the history went with it.
  assert.equal(await page.getByRole("tab").count(), 1);
  assert(await button("Back").isDisabled());
  assert(await button("Forward").isDisabled());
  assert.deepEqual(
    (await read(north)).blocks.map((b) => b.name),
    ["Wiki"],
  );

  // The old link explains itself after a reload, and leaves nothing behind.
  await page.goto(link);
  await alex.heading("Block unavailable");
  await button("Go Home").press("Enter");
  await alex.heading("Welcome back, alex");

  const go = (url: string) =>
    page.evaluate((to) => {
      history.pushState(null, "", to);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, url);

  // Alex switches to South before a removal and an edit in North are answered.
  // Their replies change nothing there.
  const inSouthUrl =
    address.replace(north.context.workspace_id, south.context.workspace_id) +
    "?page=block-" +
    inSouth.blocks[0]!.block_id;
  for (const operation of ["edit", "remove"] as const) {
    await go(address);
    const wiki = (await read(north)).blocks[0]!.name;
    await alex.tile(wiki).press("Enter");
    await alex.heading(wiki);
    const late = await nextRequest(page, "**/blocks/" + operation).holdsReply();
    if (operation === "edit") {
      await open();
      await name.fill("Handbook");
      await name.press("Enter");
    } else {
      await button("Remove from workspace").press("Enter");
      await confirm.getByRole("button", { name: "Remove" }).press("Enter");
    }
    await late.done;
    await go(inSouthUrl);
    await alex.heading("Sales");
    const rail = await watchRail(page);
    await late.release();
    await alex.recheckAnswered();
    assert.deepEqual(await rail(), ["Sales"]);
    assert.equal(page.url(), inSouthUrl);
    assert.equal(await page.getByRole("heading", { name: "Sales" }).count(), 1);
  }
  assert.deepEqual((await read(north)).blocks, []);
  assert.deepEqual(await read(south), inSouth);
  assert.deepEqual(outside.visits, [], "The app a block leads to was contacted");

  outside.close();
  await alex.context.close();
  await running.stop();
}

/**
 * Changes whose outcome a page could not learn at first, or learned without
 * being able to read the list again. Each case starts with a page of its own.
 */
export async function browserBlockRecovery(database: Postgres, browser: Browser) {
  const read = reader(database);
  const { running, instance_id } = await seedTeam(database, "recovery-browser");
  const origin = await webOrigin("127.0.0.1", running.url);
  const north = await (await signIn(running.url, instance_id, "alex")).enter("North");
  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const create = async (name: string) => (await added(await add(north, { ...sales, name }))).block;
  const saved = async (id: string) => (await read(north)).blocks.find((b) => b.block_id === id);
  const role = (to: string) =>
    database.sql(`UPDATE memberships m SET role='${to}' FROM accounts a
      WHERE a.id=m.account_id AND a.username='dev'`);

  /** Dev's page, on a block if one is given. */
  async function start(block?: Block) {
    const viewport = { width: 1200, height: 768 };
    const link = block ? address + "?page=block-" + block.block_id : address;
    const dev = await visit(browser, link, "North", "dev", viewport);
    const { page, button } = dev;
    await button(/^Add (a block|to your rail)$/).waitFor();
    if (block) await dev.heading(block.name);
    const operations: string[] = [];
    page.on("request", (request) => {
      if (/\/blocks\/(add|edit|remove)$/.test(request.url()))
        operations.push((request.postDataJSON() as Change).operation_id);
    });
    return {
      ...dev,
      operations,
      window: page.getByRole("dialog"),
      confirm: page.getByRole("alertdialog"),
      name: page.getByLabel("Name", { exact: true }),
      focused: (locator: ReturnType<typeof page.locator>) =>
        locator.and(page.locator(":focus")).waitFor(),
      /** The change commits and its reply is lost, or it never arrives. */
      lose: (operation: string, commits: boolean) => {
        const request = nextRequest(page, "**/blocks/" + operation);
        return commits ? request.losesReply() : request.neverArrives();
      },
      rail: () =>
        page
          .locator('button[aria-label$="outside Snowblocks"]')
          .evaluateAll((all) => all.map((tile) => tile.getAttribute("aria-label")!.split(",")[0]!)),
    };
  }
  /** The keyboard continues from the top of the page once the button that asked is gone. */
  const onPage = (page: Page) => page.locator("#sheet").getByRole("button").first();

  const cases: Record<string, () => Promise<Visitor>> = {
    // A refusal for lack of authority says nothing about the attempt before it.
    "add, refused retry": async () => {
      const dev = await start();
      await dev.button("Add a block").press("Enter");
      await fillOwn(dev.page, "Once", "once.example");
      // The feed would tell the page about the role first.
      await cutOff(dev.page);
      await dev.lose("add", true);
      await dev.button("Add 1 app").click();
      await dev.says(/Could not confirm that Once was added/);
      // They still believe that they may. A check on its way would tell them.
      await dev.checked();
      role("viewer");
      await dev.button("Try again").click();
      await dev.says("Only the Owner and Admins can add apps for everyone in North.");
      await dev.says(/Could not confirm that Once was added/);
      assert.equal(await dev.page.getByText(/was not added/).count(), 0);
      assert.equal(await dev.button("Try again").isDisabled(), true);
      role("admin");
      await dev.recheck();
      await dev.button("Try again").click();
      await dev.tile("Once").waitFor();
      assert.equal(dev.operations.length, 3);
      assert.equal(new Set(dev.operations).size, 1, "Trying again started another operation");
      const names = (await read(north)).blocks.map((b) => b.name);
      assert.equal(names.filter((name) => name === "Once").length, 1);
      return dev;
    },
    // The connection goes before a removal is sent, and the block changes meanwhile.
    "removal, interrupted": async () => {
      const block = await create("Asked");
      const dev = await start(block);
      await dev.button("Remove from workspace").press("Enter");
      await dev.page.route("**/api/**", (route) => route.abort());
      await dev.confirm.getByRole("button", { name: "Remove" }).press("Enter");
      await dev.says(/Could not confirm that Asked was removed/);
      const again = dev.confirm.getByRole("button", { name: "Try again" });
      await again.waitFor();
      await added(await edit(north, block, { name: "Changed" }));
      await dev.page.unroute("**/api/**");
      await again.press("Enter");
      await dev.says(/This block changed since you opened this/);
      await dev.confirm.getByRole("heading", { name: "Remove Changed from North?" }).waitFor();
      assert.equal(dev.operations[0], dev.operations[1], "Trying again asked something else");
      assert(await saved(block.block_id), "Removed before the change was shown");
      await dev.confirm.getByRole("button", { name: "Remove anyway" }).press("Enter");
      await dev.heading("Welcome back, dev");
      assert.equal(await saved(block.block_id), undefined);
      return dev;
    },
    // Someone else removed it, and this page could not read that.
    "removal, already gone": async () => {
      const block = await create("Beaten");
      const dev = await start(block);
      await dev.button("Remove from workspace").press("Enter");
      await cutOff(dev.page);
      await removed(await remove(north, block));
      await dev.confirm.getByRole("button", { name: "Remove" }).press("Enter");
      await dev.confirm.waitFor({ state: "hidden" });
      await dev.heading("Block unavailable");
      assert(!(await dev.rail()).includes("Beaten"));
      await dev.focused(onPage(dev.page));
      return dev;
    },

    // Another change was missed, and the list cannot be read again. What this
    // page knows is shown, and what it missed still arrives with the next read.
    "removal, across a gap": async () => {
      const block = await create("Leaving");
      const dev = await start(block);
      await dev.page
        .locator('button[aria-label^="Leaving, opens"]')
        .click({ modifiers: ["ControlOrMeta"] });
      await dev.page.waitForFunction(() => document.querySelectorAll('[role="tab"]').length === 2);
      const old = (await (
        await north.send("blocks", { workspace: north.context })
      ).json()) as object;
      let stale: Promise<void> | undefined;
      const restore = await cutOff(dev.page, async (route) => {
        if (!stale) return route.abort();
        await stale;
        await route.fulfill({ json: old });
      });
      await create("Missed by removal");
      await dev.button("Remove from workspace").press("Enter");
      await dev.confirm.getByRole("button", { name: "Remove" }).press("Enter");
      await dev.heading("Welcome back, dev");
      await dev.button("Could not check blocks. Retry").waitFor();
      const shown = await watchRail(dev.page);
      assert(!(await dev.rail()).includes("Leaving"));
      assert.equal(await dev.page.getByRole("tab").count(), 1);
      // A list from before the removal arrives last. It brings nothing back.
      let arrive = () => {};
      stale = new Promise((resolve) => (arrive = resolve));
      await dev.button("Could not check blocks. Retry").press("Enter");
      arrive();
      await dev.button("Could not check blocks. Retry").waitFor({ state: "detached" });
      assert(!(await dev.rail()).includes("Missed by removal"));
      await restore();
      await dev.recheck();
      await dev.tile("Missed by removal").waitFor();
      assert(!(await shown()).includes("Leaving"));
      return dev;
    },
    "edit and addition, across a gap": async () => {
      const block = await create("Before");
      const dev = await start(block);
      const old = (await (
        await north.send("blocks", { workspace: north.context })
      ).json()) as object;
      const restore = await cutOff(dev.page, (route) => route.fulfill({ json: old }));
      await create("Missed by edit");
      await dev.button("Edit").press("Enter");
      await dev.name.fill("After");
      await dev.name.press("Enter");
      await dev.heading("After");
      await dev.button("Add a block").press("Enter");
      await addOwn(dev.page, "Extra", "extra.example");
      await dev.tile("Extra").waitFor();
      await dev.recheck();
      await dev.page.waitForResponse((r) => r.url().endsWith("/blocks"));
      await delay(100);
      const rail = await dev.rail();
      assert.deepEqual(rail.slice(-2), ["After", "Extra"]);
      await restore();
      await dev.recheck();
      await dev.tile("Missed by edit").waitFor();
      assert.deepEqual((await dev.rail()).slice(-3), ["After", "Missed by edit", "Extra"]);
      return dev;
    },

    // The list is refused, so access has ended, whatever else can be reached.
    "access ended": async () => {
      const block = await create("Private");
      const dev = await start(block);
      await dev.button("Remove from workspace").press("Enter");
      await removed(await remove(north, block));
      await dev.recheck();
      await dev.confirm.waitFor({ state: "hidden" });
      const other = await create("Confidential");
      await dev.recheck();
      await dev.tile("Confidential").press("Enter");
      await dev.heading("Confidential");
      await dev.button("Edit").press("Enter");
      await dev.name.fill("Typed");
      await dev.page.route("**/api/workspaces", (route) => route.abort());
      database.sql(
        "DELETE FROM memberships m USING accounts a WHERE a.id=m.account_id AND a.username='dev'",
      );
      await dev.recheck();
      await dev.heading("Your access to this workspace ended");
      await delay(200);
      await dev.heading("Your access to this workspace ended");
      assert.equal(await dev.window.count(), 0);
      assert.equal(await dev.confirm.count(), 0);
      assert(!(await dev.page.content()).includes("Confidential"));
      assert(await saved(other.block_id));
      return dev;
    },
  };
  for (const [name, run] of Object.entries(cases))
    try {
      await (await run()).context.close();
    } catch (error) {
      throw new Error(`Case "${name}" failed`, { cause: error });
    }
  await running.stop();
}
