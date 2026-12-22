import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page, Route } from "playwright";

import {
  add,
  added,
  crm,
  follow,
  hold,
  overlap,
  reader,
  site,
  visit,
  type Block,
  type Change,
  type Place,
  type Removed,
} from "./blocks.mts";
import { capture } from "./station.mts";
import { launch, post, webOrigin } from "./support.mts";
import { expect, fits, seedTeam, signIn, touchable } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const changed = { error: "block_changed" };
const unavailable = { error: "block_unavailable" };
const forbidden = { error: "forbidden" };
const reused = { error: "operation_reused" };

/** Change some fields of the block a person is looking at. */
function edit(
  place: Place,
  { block_id, version }: Pick<Block, "block_id" | "version">,
  set: object,
  operation_id: string = crypto.randomUUID(),
) {
  return place.send("blocks/edit", {
    workspace: place.context,
    operation_id,
    block_id,
    version,
    set,
  });
}
function remove(
  place: Place,
  { block_id, version }: Pick<Block, "block_id" | "version">,
  operation_id: string = crypto.randomUUID(),
) {
  return place.send("blocks/remove", {
    workspace: place.context,
    operation_id,
    block_id,
    version,
  });
}
async function removed(response: Response) {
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
  const first = keep(await added(await add(north, crm, addition)));
  const { block_id } = first.block;
  const wiki = keep(await added(await add(north, { ...crm, name: "Wiki" })));
  const theirs = await added(await add(south, { ...crm, destination: "https://south.example/" }));
  const inSouth = await read(south);

  // Alex and Dev looked at the same version. Different fields are both kept,
  // and the block keeps its identity and its place in the list.
  const icon = keep(await added(await edit(north, first.block, { glyph: "contacts" })));
  assert.deepEqual(icon.block, { ...first.block, version: 3, glyph: "contacts" });
  const name = keep(await added(await edit(devNorth, first.block, { name: " Sales " })));
  assert.deepEqual(name.block, { ...first.block, version: 4, glyph: "contacts", name: "Sales" });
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
      await edit(north, reapplied.block, { glyph: null, destination: "HTTPS://Crm.Example/x" }),
    ),
  );
  assert.deepEqual(cleared.block, {
    ...reapplied.block,
    version: 8,
    glyph: null,
    destination: "https://crm.example/x",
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
  await expect(await edit(north, newer.block, { name: "CRM" }, addition), 409, reused);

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
    const body = { operation_id: again, block_id, version: newer.block.version, ...extra };
    const send = (route: string, workspace: object, cookie: string) =>
      post(url, `workspaces/${route}/blocks/${operation}`, { workspace, ...body }, cookie);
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
  await expect(await edit(north, { block_id: "none", version: 1 }, { name: "Mine" }), 404);
  // A version this block never had proves nothing about what the person saw.
  for (const version of [wiki.block.version, 99, 0, -1])
    await expect(await edit(north, { block_id, version }, { name: "Mine" }), 409, changed);

  await expect(await edit(north, newer.block, { name: " " }), 422, { error: "invalid_name" });
  await expect(await edit(north, newer.block, { destination: "javascript:alert(1)" }), 422, {
    error: "invalid_destination",
  });
  for (const set of [{}, { paint: "none" }, { glyph: "none" }, { version: 1 }, { block_id }])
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
    { position: before.position + 2, operation_id: removing, removed: block_id },
  ]);
  keep(gone.changes[0]!);
  const after = { position: before.position + 2, blocks: [wiki.block] };
  assert.deepEqual(gone.clean, after);

  // No retry brings it back: not of the addition, an edit or the removal itself.
  assert.deepEqual(await added(await add(north, crm, addition)), first);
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

  // All of it survives a restart, for someone who signs in afterwards.
  await running.stop();
  const restarted = await launch(database);
  const camAgain = await (await signIn(restarted.url, instance_id, "cam")).enter("North");
  assert.deepEqual(await read(camAgain), after);
  const alexAgain = await signIn(restarted.url, instance_id, "alex");
  const northAgain = await alexAgain.enter("North");
  assert.deepEqual(await added(await add(northAgain, crm, addition)), first);
  assert.deepEqual(await removed(await remove(northAgain, held.block, removing)), gone.changes[0]);
  assert.deepEqual(await read(camAgain), after);
  // South had a CRM of its own all along.
  assert.deepEqual(await read(await alexAgain.enter("South")), inSouth);
  await restarted.stop();

  const logs =
    running.logs() +
    restarted.logs() +
    readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of ["crm.example", "Pipeline", "Newer", block_id, renaming, removing])
    assert(!logs.includes(value), "Private block data in diagnostics");
}

/** Answer one request only when told to. The instance has already acted on it. */
async function holdReply(page: Page, operation: string) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let acted = () => {};
  const done = new Promise<void>((resolve) => (acted = resolve));
  await page.route(
    "**/" + operation,
    async (route: Route) => {
      const reply = await route.fetch();
      acted();
      await released;
      await route.fulfill({ response: reply }).catch(() => {});
    },
    { times: 1 },
  );
  return { release, done };
}
/** Everything a page's rail showed from now on, including between two frames. */
async function watchRail(page: Page) {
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
  const { block } = await added(await add(north, { ...crm, destination: outside.url }));
  await added(await add(north, { ...crm, name: "Wiki", paint: "green", glyph: "book" }));
  await added(await add(south, { ...crm, destination: outside.url + "south" }));
  const inSouth = await read(south);
  const saved = async () => (await read(north)).blocks.find((b) => b.block_id === block.block_id)!;
  /** Someone else saves something, wherever the block is now. */
  const elsewhere = async (set: object) => added(await edit(devNorth, await saved(), set));

  const address = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const alex = await visit(browser, address, "North", "alex", { width: 1200, height: 768 });
  const { page, button } = alex;
  const name = page.getByLabel("Name", { exact: true });
  const web = page.getByLabel("Web address");
  const form = page.getByRole("dialog", { name: "Edit block" });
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

  // A rename whose reply is lost. Trying again finds the same change, and the
  // block keeps its address, its tab and its place in the rail.
  await alex.tile("CRM").press("Enter");
  await alex.heading("CRM");
  const link = page.url();
  await capture(page, "edit-page");
  await open();
  await capture(page, "edit-form");
  await name.fill("  ");
  await name.press("Enter");
  await alex.says("Use 1–100 characters for the name.");
  await focused(name);
  await web.fill("ftp://crm.example");
  await name.fill("Sales");
  await name.press("Enter");
  await alex.says(/starts with http:\/\/ or https:\/\//);
  await focused(web);
  await web.fill(outside.url);
  // A stray click beside the form keeps it.
  await page.mouse.click(5, 400);
  assert.equal(await name.inputValue(), "Sales");
  const operations: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/blocks/edit"))
      operations.push((request.postDataJSON() as Change).operation_id);
  });
  await page.route(
    "**/blocks/edit",
    async (route) => {
      assert.equal((await route.fetch()).status(), 200);
      await route.abort();
    },
    { times: 1 },
  );
  await save.click();
  await alex.says(/Could not confirm that your changes were saved/);
  assert.equal(await name.getAttribute("readonly"), "");
  await capture(page, "edit-unconfirmed");
  // Meanwhile someone renames it again. The retry is not a new edit.
  await elsewhere({ name: "Accounts" });
  await alex.recheck();
  await behind("Accounts");
  assert.equal(await page.locator("[data-conflict]").count(), 0);
  await save.click();
  await closed();
  assert.equal(operations.length, 2);
  assert.equal(operations[0], operations[1], "Trying again started another operation");
  await alex.heading("Accounts");
  await focused(button("Edit"));
  assert.equal(page.url(), link);
  await page.getByRole("tab", { name: "Accounts", selected: true }).waitFor();
  assert.deepEqual(
    await page
      .getByRole("button", { name: /outside Snowblocks$/ })
      .evaluateAll((all) => all.map((tile) => tile.getAttribute("aria-label")!.split(",")[0])),
    ["Accounts", "Wiki"],
  );

  // Alex picks an icon while Dev renames. Both are kept, and the form follows the name.
  await open();
  await page.getByRole("radio", { name: "Contacts" }).check({ force: true });
  await elsewhere({ name: "CRM" });
  await save.click();
  await closed();
  assert.deepEqual([(await saved()).name, (await saved()).glyph], ["CRM", "contacts"]);
  await alex.heading("CRM");
  await open();
  await elsewhere({ paint: "teal" });
  await alex.recheck();
  await page.locator('input[name="paint"][aria-label="Teal"]:checked').waitFor({
    state: "attached",
  });

  // They compete for the name. Alex sees both and nothing is saved until they decide.
  await name.fill("Customers");
  await elsewhere({ name: "Pipeline" });
  await save.press("Enter");
  const conflict = page.locator('[data-conflict="name"]');
  await conflict.getByText("Pipeline", { exact: true }).waitFor();
  assert.equal(await name.inputValue(), "Customers");
  assert.equal((await saved()).name, "Pipeline");
  await capture(page, "edit-conflict");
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
  await page.route("**/blocks", (route) => route.abort(), { times: 1 });
  await name.press("Enter");
  await closed();
  await alex.says(/This address may be out of date/);
  await alex.heading("Customers");
  assert.deepEqual(await labels(), ["Customers", "Wiki"]);
  assert.deepEqual([(await saved()).name, (await saved()).paint], ["Customers", "red"]);

  // Icons and colours can compete too, together with an address, on a small dark phone.
  const dev = await visit(browser, link, "North", "dev", { width: 320, height: 568 }, true);
  await dev.heading("Customers");
  await fits(dev.page);
  await capture(dev.page, "edit-page-320");
  await dev.button("Edit").tap();
  const devForm = dev.page.getByRole("dialog", { name: "Edit block" });
  await devForm.waitFor();
  await dev.page.getByLabel("Name", { exact: true }).fill("Dev’s name");
  await dev.page.getByLabel("Web address").fill("crm.example/" + "deep/".repeat(12));
  await dev.page.getByRole("radio", { name: "Building" }).check({ force: true });
  await dev.page.getByRole("radio", { name: "Violet" }).check({ force: true });
  await added(
    await edit(north, await saved(), {
      name: "Clients",
      destination: outside.url + "other/".repeat(12),
      glyph: null,
      paint: "pink",
    }),
  );
  await dev.button("Save").tap();
  await dev.page.locator('[data-conflict="paint"]').getByText("Pink").waitFor();
  await dev.page.locator('[data-conflict="glyph"]').getByText("First letter").waitFor();
  // Both names are in sight, although Save is at the foot of the form.
  for (const part of [
    dev.page.getByLabel("Name", { exact: true }),
    dev.page.locator('[data-conflict="name"]'),
  ]) {
    const box = await part.boundingBox();
    assert(box && box.y >= 0 && box.y + box.height <= 568, "The first conflict is out of sight");
  }
  await capture(dev.page, "edit-conflict-320-name");
  await touchable(dev.page, "dialog");
  await fits(dev.page);
  await dev.page.locator('[data-conflict="destination"]').scrollIntoViewIfNeeded();
  await capture(dev.page, "edit-conflict-320");
  await dev.page.locator('[data-conflict="paint"]').scrollIntoViewIfNeeded();
  await capture(dev.page, "edit-conflict-320-end");
  await dev.button("Use saved name").tap();
  await dev.button("Use saved address").tap();
  await dev.button("Use saved icon").tap();
  await dev.button("Keep my colour").tap();
  await dev.button("Save").tap();
  await devForm.waitFor({ state: "hidden" });
  assert.deepEqual(
    [(await saved()).destination, (await saved()).glyph, (await saved()).paint],
    [outside.url + "other/".repeat(12), null, "violet"],
  );
  await elsewhere({ destination: outside.url });

  // The connection goes while Alex is typing. The form stays, and saving again works.
  await alex.recheck();
  await alex.says(outside.url);
  await open();
  await name.fill("Relationships");
  await page.route("**/api/**", (route) => route.abort());
  const lost = page.waitForEvent("requestfailed", (r) => r.url().endsWith("/api/workspaces"));
  await alex.recheck();
  await lost;
  await save.press("Enter");
  await alex.says(/Could not confirm that your changes were saved/);
  assert.equal(await name.inputValue(), "Relationships");
  await capture(page, "edit-offline");
  await page.unroute("**/api/**");
  await save.press("Enter");
  await closed();
  assert.equal((await saved()).name, "Relationships");
  await alex.heading("Relationships");

  // Alex's reply is slow, and Dev's newer rename is already on screen. The late
  // reply never puts the older name back.
  await open();
  await name.fill("Older");
  const slow = await holdReply(page, "blocks/edit");
  await name.press("Enter");
  await slow.done;
  await elsewhere({ name: "Newer" });
  await alex.recheck();
  await behind("Newer");
  const afterNewer = await watchRail(page);
  slow.release();
  await closed();
  await alex.recheck();
  await alex.heading("Newer");
  assert.deepEqual(await afterNewer(), ["Newer", "Wiki"]);

  // Dev loses the right to edit with changes in the form. They can still be copied.
  await dev.recheck();
  await dev.heading("Newer");
  await dev.button("Edit").tap();
  await dev.page.getByLabel("Name", { exact: true }).fill("Dev’s name");
  const members = JSON.parse(await expect(await north.list(), 200)) as Parameters<
    typeof north.change
  >[0][];
  const devMember = members.find((m) => m.username === "dev")!;
  await expect(await north.change(devMember, "viewer"), 204);
  await dev.button("Save").tap();
  await dev.says("Only the Owner and Admins can edit blocks in North.");
  await dev.says("Your changes were not saved. You can still copy them.");
  assert.equal(await dev.page.getByLabel("Name", { exact: true }).inputValue(), "Dev’s name");
  assert.equal(await dev.button("Save").count(), 0);
  await dev.says(/You can still copy/);
  await fits(dev.page);
  await capture(dev.page, "edit-refused-320");
  await dev.button("Close").tap();
  await dev.page.getByRole("link", { name: "Open Newer" }).waitFor();
  for (const action of ["Edit", "Remove"]) assert.equal(await dev.button(action).count(), 0);
  assert.equal((await saved()).name, "Newer");
  await expect(await north.change({ ...devMember, role: "viewer" }, "admin"), 204);
  await dev.recheck();
  await dev.button("Edit").waitFor();

  // Removing asks first. A change made since then is shown before it goes.
  const confirm = page.getByRole("alertdialog");
  await button("Remove").press("Enter");
  await confirm.getByRole("heading", { name: "Remove Newer from North?" }).waitFor();
  await capture(page, "remove");
  await page.keyboard.press("Escape");
  await confirm.waitFor({ state: "hidden" });
  await focused(button("Remove"));
  await button("Remove").press("Enter");
  await elsewhere({ name: "Payroll" });
  await confirm.getByRole("button", { name: "Remove" }).press("Enter");
  await confirm.getByText(/Someone changed this block since you opened this/).waitFor();
  await confirm.getByRole("heading", { name: "Remove Payroll from North?" }).waitFor();
  assert.equal((await saved()).name, "Payroll");
  await capture(page, "remove-changed");
  await page.keyboard.press("Escape");

  // Dev is typing when Alex removes it. Dev keeps what they typed and a way out.
  await dev.recheck();
  await dev.heading("Payroll");
  await dev.button("Edit").tap();
  await dev.page.getByLabel("Name", { exact: true }).fill("Dev’s name");
  // Leave traces of the block: another tab, and history on both sides.
  await alex.tile("Payroll").click({ modifiers: ["ControlOrMeta"] });
  await button("Home").press("Enter");
  await alex.tile("Payroll").press("Enter");
  await button("Home").press("Enter");
  await button("Back").press("Enter");
  await alex.heading("Payroll");
  assert.equal(await page.getByRole("tab").count(), 2);
  // An older read is still on its way when the removal commits, and so is its reply.
  await button("Remove").press("Enter");
  const oldList = await holdReply(page, "blocks");
  await alex.recheck();
  await oldList.done;
  const removal = await holdReply(page, "blocks/remove");
  await confirm.getByRole("button", { name: "Remove" }).press("Enter");
  await removal.done;
  await page.keyboard.press("Escape");
  await confirm.getByRole("button", { name: "Removing…" }).waitFor();
  removal.release();
  await alex.heading("Welcome back, alex");
  const afterRemoval = await watchRail(page);
  oldList.release();
  await alex.recheck();
  await page.waitForResponse((r) => r.url().endsWith("/blocks"));
  assert.deepEqual(await afterRemoval(), ["Wiki"]);
  // The button that asked is gone, so the keyboard continues from the top of the page.
  await focused(page.locator("#sheet").getByRole("button").first());
  // Its other tab and both sides of the history went with it.
  assert.equal(await page.getByRole("tab").count(), 1);
  assert(await button("Back").isDisabled());
  assert(await button("Forward").isDisabled());
  await capture(page, "removed");
  assert.deepEqual(
    (await read(north)).blocks.map((b) => b.name),
    ["Wiki"],
  );

  await dev.recheck();
  await dev.says("Payroll was removed from North.");
  await dev.says("Your changes were not saved. You can still copy them.");
  assert.equal(await dev.page.getByLabel("Name", { exact: true }).inputValue(), "Dev’s name");
  await fits(dev.page);
  await capture(dev.page, "edit-removed-320");
  await dev.button("Close").tap();
  await dev.heading("Block unavailable");
  await fits(dev.page);
  await capture(dev.page, "removed-320");
  await dev.button("Go Home").tap();
  await dev.heading("Welcome back, dev");

  // The old link explains itself after a reload, and leaves nothing behind.
  await page.goto(link);
  await alex.heading("Block unavailable");
  await button("Go Home").press("Enter");
  await alex.heading("Welcome back, alex");
  await page.waitForFunction(
    () => document.querySelector<HTMLButtonElement>('button[aria-label="Back"]')?.disabled,
  );

  const go = (url: string) =>
    page.evaluate((to) => {
      history.pushState(null, "", to);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, url);

  // Alex goes to another page before a removal is confirmed, and stays there.
  await added(await add(north, { ...crm, name: "Spare" }));
  await alex.recheck();
  await alex.tile("Spare").press("Enter");
  await alex.heading("Spare");
  const unhurried = await holdReply(page, "blocks/remove");
  await button("Remove").press("Enter");
  await confirm.getByRole("button", { name: "Remove" }).press("Enter");
  await unhurried.done;
  const wikiUrl = address + "?page=block-" + (await read(north)).blocks[0]!.block_id;
  await go(wikiUrl);
  await page.getByText("Open Wiki").waitFor();
  unhurried.release();
  await confirm.waitFor({ state: "hidden" });
  await alex.heading("Wiki");
  await alex.tile("Spare").waitFor({ state: "detached" });
  assert.equal(page.url(), wikiUrl);

  // Dev removes a block while Alex is asked about it. The question goes away and
  // the keyboard works as before.
  const both = await added(await add(north, { ...crm, name: "Both" }));
  await alex.recheck();
  await alex.tile("Both").press("Enter");
  await button("Remove").press("Enter");
  await confirm.waitFor();
  await removed(await remove(devNorth, both.block));
  await alex.recheck();
  await confirm.waitFor({ state: "hidden" });
  await alex.heading("Block unavailable");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").press("Escape");
  await button("Go Home").press("Enter");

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
    const late = await holdReply(page, "blocks/" + operation);
    if (operation === "edit") {
      await open();
      await name.fill("Handbook");
      await name.press("Enter");
    } else {
      await button("Remove").press("Enter");
      await confirm.getByRole("button", { name: "Remove" }).press("Enter");
    }
    await late.done;
    await go(inSouthUrl);
    await alex.heading("CRM");
    const rail = await watchRail(page);
    // The page that asked reads its own list once more before it is done.
    const finished = page.waitForResponse((r) =>
      r.url().endsWith(north.context.workspace_id + "/blocks"),
    );
    late.release();
    await (await finished).finished();
    await delay(100);
    await alex.recheck();
    await page.waitForResponse((r) => r.url().endsWith("/blocks"));
    assert.deepEqual(await rail(), ["CRM"]);
    assert.equal(page.url(), inSouthUrl);
    assert.equal(await page.getByRole("heading", { name: "CRM" }).count(), 1);
  }
  assert.deepEqual((await read(north)).blocks, []);
  assert.deepEqual(await read(south), inSouth);
  assert.deepEqual(outside.visits, [], "The app a block leads to was contacted");

  outside.close();
  await Promise.all([alex, dev].map((visitor) => visitor.context.close()));
  await running.stop();
}
