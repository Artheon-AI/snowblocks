import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Locator, Page } from "playwright";

import { edit, remove } from "./block-edits.mts";
import { add, added, crm, visit, type Block, type Visitor } from "./blocks.mts";
import type { Layout } from "./layout.mts";
import { network } from "./pending.mts";
import { capture } from "./station.mts";
import { webOrigin } from "./support.mts";
import { expect, fits, seedTeam, signIn, touchable } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const wide = { width: 1200, height: 768 };
const looks = [
  ["blue", "contacts"],
  ["green", "tasks"],
  ["amber", "document"],
  ["violet", "mail"],
  ["red", null],
  ["teal", "chart"],
] as const;

/**
 * The rail as a person reads it: "CRM [Sales: Mail Docs] Wiki", or "[Sales+2]" for a
 * folder that is closed. Runs in the page.
 */
function readRail() {
  const name = (at: Element, end: RegExp) => at.getAttribute("aria-label")!.replace(end, "");
  const rail: string[] = [];
  let open = false;
  for (const tile of Array.from(document.querySelectorAll("nav [data-drag]"))) {
    // A phone has another rail behind its drawer.
    if (!tile.checkVisibility()) continue;
    if (open && !tile.closest("[data-folder]")) {
      rail.push(rail.pop()! + "]");
      open = false;
    }
    if (tile.getAttribute("aria-expanded") === "true") {
      if (open) rail.push(rail.pop()! + "]");
      open = true;
      rail.push(`[${name(tile, /, close folder$/)}:`);
    } else if (tile.getAttribute("aria-expanded") === "false")
      rail.push(`[${name(tile, / blocks?$/).replace(", folder of ", "+")}]`);
    else rail.push(name(tile, /, opens .*$/));
  }
  if (open) rail.push(rail.pop()! + "]");
  return rail.join(" ");
}

/** Everything the rail showed from now on: after each change to it and in each frame. */
async function watch(page: Page) {
  await page.evaluate(`{
    ${readRail.toString()}
    const rails = [readRail()];
    const note = () => {
      const now = readRail();
      if (now !== rails.at(-1)) rails.push(now);
    };
    new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true });
    const painted = () => (note(), requestAnimationFrame(painted));
    painted();
    window.rails = rails;
  }`);
  return () => page.evaluate(() => (window as unknown as { rails: string[] }).rails);
}
const names = (rail: string) =>
  rail
    .replaceAll(/\[[^:\]]+:/g, "")
    .replaceAll("]", "")
    .split(/\s+/)
    .filter(Boolean)
    .toSorted()
    .join(" ");

/** One person's own rail: on their devices, by pointer, keyboard and finger, and for nobody else. */
export async function browserArrange(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "arrange-browser");
  const origin = await webOrigin("127.0.0.1", running.url);
  const owner = await signIn(running.url, instance_id, "alex");

  /** A workspace of its own for each case, with Alex, Cam and Bea in it. */
  async function world(name: string, ...blocks: string[]) {
    database.sql(`WITH w AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
        SELECT '${name}', id, gen_random_uuid()::text, false FROM accounts WHERE username='alex' RETURNING id)
      INSERT INTO memberships (workspace_id, account_id, role)
      SELECT w.id, a.id, r.role FROM w, accounts a JOIN (VALUES ('alex','owner'), ('cam','editor'), ('bea','viewer'))
        AS r(person, role) ON r.person = a.username`);
    const alex = await owner.enter(name);
    const here: Record<string, Block> = {};
    const create = async (block: string) => {
      const [paint, glyph] = looks[Object.keys(here).length % looks.length]!;
      const { block: made } = await added(await add(alex, { ...crm, name: block, paint, glyph }));
      return (here[block] = made);
    };
    for (const block of blocks) await create(block);
    const address = `${origin}/instances/${instance_id}/workspaces/${alex.context.workspace_id}`;
    return {
      ...{ name, alex, here, create, address },
      rename: (block: string, to: string) => edit(alex, here[block]!, { name: to }).then(added),
      remove: async (block: string) => expect(await remove(alex, here[block]!), 200),
    };
  }
  type World = Awaited<ReturnType<typeof world>>;

  let arriving: Promise<unknown> = Promise.resolve();
  async function start(
    { address, name }: World,
    { username = "cam", viewport = wide, dark = false, at = "", motion = false } = {},
  ) {
    // One at a time, because the instance limits how many it checks at once.
    const link = address + (at && `?page=block-${at}`);
    const arrival = arriving.then(() => visit(browser, link, name, username, viewport, dark));
    arriving = arrival.catch(() => {});
    const visitor = await arrival;
    const { page } = visitor;
    if (motion) await page.emulateMedia({ reducedMotion: "no-preference" });
    const folder = (called: string) =>
      page.getByRole("button", { name: new RegExp(`^${called}, (close folder|folder of)`) });
    const item = (called: string) =>
      page.getByRole("menuitem", { name: called, exact: true }).last();
    return {
      ...visitor,
      folder,
      item,
      net: await network(page),
      notice: page.getByRole("region", { name: "Changes to your rail" }),
      rail: () => page.evaluate(readRail),
      async shows(rail: string, why = "") {
        let last = "";
        for (let waited = 0; waited < 5000; waited += 25) {
          last = await page.evaluate(readRail);
          if (last === rail) return;
          await delay(25);
        }
        assert.equal(last, rail, why);
      },
      /** Open the menu of a tile from the keyboard and choose what it says. */
      async choose(tile: Locator, ...items: string[]) {
        await tile.focus();
        await tile.press("Shift+F10");
        for (const one of items) {
          await delay(100);
          await item(one).press("Enter");
        }
      },
      focused: (what: Locator) => what.and(page.locator(":focus")).waitFor(),
    };
  }
  type Device = Awaited<ReturnType<typeof start>>;
  const middle = async (tile: Locator, share = 0.5) => {
    const { x, y, width, height } = (await tile.boundingBox())!;
    return [x + width / 2, y + height * share] as const;
  };
  /** Press a tile and carry it to a part of another one, 0 at its top and 1 at its foot. */
  async function carry({ page }: Device, tile: Locator, to: Locator, share: number) {
    await page.mouse.move(...(await middle(tile)));
    await page.mouse.down();
    const target = await middle(to, share);
    await page.mouse.move(...target, { steps: 6 });
  }
  async function drag(device: Device, tile: Locator, to: Locator, share: number) {
    await carry(device, tile, to, share);
    await device.page.mouse.up();
    await device.page.locator(".rail-ghost").waitFor({ state: "detached" });
  }

  const cases: Record<string, () => Promise<Visitor>> = {
    // Cam groups two blocks on one device. While that is on its way, Alex adds, renames
    // and removes. Nobody loses anything, and only Cam's devices learn of the folder.
    "a delayed change among a teammate's": async () => {
      const w = await world("Race", "CRM", "Tasks", "Docs", "Mail");
      const cam = await start(w, { motion: true });
      const phone = await start(w, { viewport: { width: 430, height: 800 }, dark: true });
      const alex = await start(w, { username: "alex" });
      const heard: Promise<string>[] = [];
      alex.page.on("response", (r) => {
        const body = async () => JSON.stringify(await r.allHeaders()) + (await r.text());
        heard.push(body().catch(() => ""));
      });
      await phone.menu();
      for (const one of [cam, phone, alex]) await one.shows("CRM Tasks Docs Mail");
      const [frames, others, small] = [
        await watch(cam.page),
        await watch(alex.page),
        await watch(phone.page),
      ];
      cam.net.hold("layout");
      await drag(cam, cam.tile("Mail"), cam.tile("CRM"), 0.5);
      await cam.shows("[New folder: CRM Mail] Tasks Docs");
      const sent = await cam.net.edit(false, "layout");
      await w.create("Wiki");
      await cam.shows("[New folder: CRM Mail] Tasks Docs Wiki");
      await w.rename("Docs", "Handbook");
      await cam.shows("[New folder: CRM Mail] Tasks Handbook Wiki");
      await w.remove("Tasks");
      await cam.shows("[New folder: CRM Mail] Handbook Wiki");
      await phone.shows("CRM Handbook Mail Wiki");
      assert.equal(await sent.answer(), 200);
      await phone.shows("[New folder+2] Handbook Wiki");
      await cam.net.open("layout");
      await cam.choose(cam.folder("New folder"), "Folder settings");
      await cam.page.getByLabel("Folder name").fill("Quiet");
      await cam.page.getByRole("radio", { name: "Teal" }).check({ force: true });
      await cam.page.getByLabel("Folder name").press("Enter");
      await phone.shows("[Quiet+2] Handbook Wiki");
      // Which folders are open is each device's own.
      await phone.folder("Quiet").tap();
      await phone.shows("[Quiet: CRM Mail] Handbook Wiki");
      await capture(phone.page, "race-phone");
      await w.create("Last");
      await alex.shows("CRM Handbook Mail Wiki Last");
      // Every frame had each block once, in one of the lists that were saved.
      const states = [
        "CRM Docs Mail Tasks",
        "CRM Docs Mail Tasks Wiki",
        "CRM Handbook Mail Tasks Wiki",
        "CRM Handbook Mail Wiki",
        "CRM Handbook Last Mail Wiki",
      ];
      for (const [who, seen] of [
        ["Cam", await frames()],
        ["Alex", await others()],
        ["the phone", (await small()).filter((rail) => !rail.includes("+"))],
      ] as const)
        for (const rail of seen) assert(states.includes(names(rail)), `${who} saw ${rail}`);
      const order = ["CRM", "Tasks", "Docs", "Handbook", "Mail", "Wiki", "Last"];
      for (const rail of await others())
        assert.deepEqual(
          rail.split(" "),
          order.filter((one) => rail.split(" ").includes(one)),
          "Alex's own order changed",
        );
      // Cam's folder went up once it was made, and never came undone.
      const grouped = (await frames()).findIndex((rail) => rail.startsWith("["));
      assert((await frames()).slice(grouped).every((rail) => rail.startsWith("[")));
      const traffic = (await Promise.all(heard)).join("\n");
      assert(traffic.includes("Handbook"), "Nothing was recorded");
      const saved = (await (await fetchList(w, "cam")).json()) as { layout: Layout };
      const [folder] = saved.layout.entries;
      assert(folder && "folder" in folder);
      for (const secret of ["Quiet", "New folder", folder.folder.folder_id, sent.operation_id])
        assert(!traffic.includes(secret), "Alex was told of Cam's folder");
      await phone.context.close();
      await alex.context.close();
      return cam;
    },
    "two devices at about the same time": async () => {
      const w = await world("Two", "A", "B", "C", "D");
      const [one, two] = [await start(w), await start(w)];
      const alex = await start(w, { username: "alex" });
      // Different blocks: both changes are made, whichever comes first.
      for (const device of [one, two]) device.net.hold("layout");
      await one.choose(one.tile("D"), "Move to", "Move to the top");
      await two.choose(two.tile("A"), "Move to", "Move to the bottom");
      await one.shows("D A B C");
      await two.shows("B C D A");
      const [first, second] = [
        await one.net.edit(false, "layout"),
        await two.net.edit(false, "layout"),
      ];
      assert.equal(await first.answer(), 200);
      assert.equal(await second.answer(), 409);
      const again = await two.net.edit(true, "layout");
      await again.answer();
      assert.equal(again.operation_id, second.operation_id);
      for (const device of [one, two]) await device.shows("D B C A");
      // The same block: the change that is saved last stays, and a late one gives way.
      await one.page.keyboard.press("Escape");
      await one.choose(one.tile("C"), "Move to", "Move to the top");
      await one.shows("C D B A");
      const late = await one.net.edit(false, "layout");
      await two.net.open("layout");
      await two.choose(two.tile("C"), "Move to", "Move to the bottom");
      await two.shows("D B A C");
      // One hears of it before its own request arrives, and that changes nothing any more.
      // It says which of the two was kept, and why.
      await one.shows("D B A C");
      assert.equal(await late.answer(), 409);
      await delay(200);
      for (const device of [one, two]) await device.shows("D B A C");
      await one.notice.getByText("You changed the same thing on another device").waitFor();
      assert.equal(await two.notice.count(), 0, "The change that was kept was refused as well");
      await alex.shows("A B C D");
      await two.context.close();
      await alex.context.close();
      return one;
    },
    // One arranges while the other does something to the same folder, or to all of it.
    "the same folder on two devices": async () => {
      const w = await world("Same", "A", "B", "C", "D");
      const [one, two] = [await start(w), await start(w)];
      await one.choose(one.tile("D"), "Move to", "Create a folder");
      await one.shows("A B C [New folder: D]");
      await two.shows("A B C [New folder+1]");
      await two.folder("New folder").press("Enter");
      await two.shows("A B C [New folder: D]");
      // What it is called and where it is are two things, and both are kept.
      const hold = () => [one, two].forEach((device) => device.net.hold("layout"));
      hold();
      await one.choose(one.folder("New folder"), "Folder settings");
      await one.page.getByLabel("Folder name").fill("Sales");
      await one.page.getByLabel("Folder name").press("Enter");
      await one.shows("A B C [Sales: D]");
      await two.choose(two.folder("New folder"), "Move to", "Move to the top");
      await two.shows("[New folder: D] A B C");
      const [named, put] = [
        await one.net.edit(false, "layout"),
        await two.net.edit(false, "layout"),
      ];
      assert.equal(await named.answer(), 200);
      assert.equal(await put.answer(), 409);
      await two.net.open("layout");
      for (const device of [one, two]) await device.shows("[Sales: D] A B C");
      await one.net.open("layout");
      // The folder that a block goes into is gone.
      one.net.hold("layout");
      await one.choose(one.tile("A"), "Move to", "Sales");
      await one.shows("[Sales: D A] B C");
      const into = await one.net.edit(false, "layout");
      await two.choose(two.folder("Sales"), "Remove the folder");
      for (const device of [one, two]) await device.shows("D A B C");
      await into.answer();
      await one.notice.getByText("Something it needs was removed meanwhile.").waitFor();
      await capture(one.page, "layout-target-gone");
      await one.notice.getByRole("button", { name: "Dismiss" }).press("Enter");
      await one.notice.waitFor({ state: "detached" });
      // Dev confirmed that everything goes back. One move meanwhile does not undo that.
      await one.net.open("layout");
      one.net.hold("layout");
      await delay(100);
      await one.choose(one.tile("B"), "Reset your rail…");
      const question = one.page.getByRole("alertdialog", { name: "Reset your rail?" });
      await question.getByRole("button", { name: "Reset" }).press("Enter");
      await one.shows("A B C D");
      const reset = await one.net.edit(false, "layout");
      // It is about no tile in particular, so the page itself says that it is not saved yet.
      const saving = one.page.locator("[data-notices]").getByText("Saving your rail…");
      await saving.waitFor();
      for (const [width, colorScheme] of [
        [430, "light"],
        [320, "dark"],
        [1200, "dark"],
        [1200, "light"],
      ] as const) {
        await one.page.setViewportSize({ width, height: 768 });
        await one.page.emulateMedia({ colorScheme });
        await fits(one.page);
        await capture(one.page, `layout-resetting-${String(width)}-${colorScheme}`);
      }
      await two.choose(two.tile("C"), "Move to", "Move to the top");
      await two.shows("C D A B");
      await delay(300);
      assert.equal(await reset.answer(), 409);
      await one.net.open("layout");
      for (const device of [one, two]) await device.shows("A B C D");
      await saving.waitFor({ state: "detached" });
      assert.equal(await one.notice.count(), 0);
      await two.context.close();
      return one;
    },
    // Names of folders that differ only where a narrow menu would cut them off.
    "folders with long names": async () => {
      const w = await world("Names", "A", "B", "C");
      const place = await (await signIn(running.url, instance_id, "cam")).enter(w.name);
      const called = ["North", "South"].map(
        (end) => "Accounts of the region ".repeat(4).slice(0, 75) + end,
      );
      const entries = called.map((name, i) => ({
        folder: {
          ...{ folder_id: crypto.randomUUID(), name, paint: null },
          blocks: [w.here["AB"[i]!]!.block_id],
        },
      }));
      const body = { workspace: place.context, operation_id: crypto.randomUUID(), version: 0 };
      await expect(await place.send("layout", { ...body, layout: { entries, changed: {} } }), 200);
      let last: Device | undefined;
      for (const [width, dark] of [
        [320, true],
        [430, false],
      ] as const) {
        await last?.context.close();
        const cam = (last = await start(w, {
          viewport: { width, height: 700 },
          dark,
          at: w.here["C"]!.block_id,
        }));
        const { page, item } = cam;
        await cam.button("Move").tap();
        for (const name of called) {
          const one = page.getByRole("menuitem", { name, exact: true });
          await one.waitFor();
          await delay(200);
          const cut = await one.evaluate((at) =>
            [at, ...Array.from(at.querySelectorAll("*"))].some(
              (e) => e instanceof HTMLElement && e.scrollWidth > e.clientWidth && e.clientWidth > 0,
            ),
          );
          assert(!cut, `The name is cut off at ${String(width)}`);
          assert((await one.boundingBox())!.height >= 44, "Too small to tap");
        }
        await fits(page);
        await capture(page, `menu-long-names-${String(width)}`);
        if (width === 430) await item(called[1]!).tap();
      }
      await last!.menu();
      const folders = last!.page
        .locator("nav [data-drag][aria-expanded]")
        .filter({ visible: true });
      await last!.page.waitForFunction(() => document.querySelectorAll("nav [data-folder]").length);
      assert.match((await folders.last().getAttribute("aria-label"))!, /South/);
      return last!;
    },
    "a drag": async () => {
      const w = await world("Drag", "A", "B", "C", "D", "E");
      const cam = await start(w, { motion: true });
      const { page } = cam;
      await cam.shows("A B C D E");
      let sent = 0;
      page.on("request", (r) => (sent += r.url().endsWith("/layout") ? 1 : 0));
      const places = () =>
        page
          .locator("nav [data-drag]")
          .evaluateAll((all) => all.map((at) => Math.round(at.getBoundingClientRect().top)));
      const still = await places();
      const line = page.locator(".rail-line");
      const ghost = page.locator(".rail-ghost");

      // In the gap above B. The rail holds still and the tile dims until the release.
      await carry(cam, cam.tile("D"), cam.tile("B"), 0.1);
      await line.and(page.locator("[data-on]")).waitFor();
      await delay(200);
      const gap = await line.boundingBox();
      const b = await cam.tile("B").boundingBox();
      assert(Math.abs(gap!.y + 1.5 - (b!.y - 4)) < 1, "The line is not in the gap");
      assert.equal(await cam.tile("D").evaluate((at) => getComputedStyle(at).opacity), "0.4");
      assert.deepEqual(await places(), still, "The rail moved");
      await capture(page, "drag-line");
      assert.equal(sent, 0);
      await page.mouse.up();
      await ghost.waitFor({ state: "detached" });
      await cam.shows("A D B C E");
      // A drag is not a click.
      await cam.heading("Welcome back, cam");

      // Over the middle of a tile it takes the ring, and the two make a folder.
      await carry(cam, cam.tile("E"), cam.tile("B"), 0.5);
      const ring = page.locator("[data-drop-into]");
      assert.match((await ring.getAttribute("aria-label"))!, /^B,/);
      assert.equal(await page.locator(".rail-line[data-on]").count(), 0);
      await delay(200);
      await capture(page, "drag-ring");
      await page.emulateMedia({ colorScheme: "dark" });
      await capture(page, "drag-ring-dark");
      await page.emulateMedia({ colorScheme: "light" });
      await page.mouse.up();
      await cam.shows("A D [New folder: B E] C");
      await ghost.waitFor({ state: "detached" });
      // Into the open folder, between two blocks, and out of it again.
      await carry(cam, cam.tile("A"), cam.tile("E"), 0.2);
      await page.locator("[data-receiving]").waitFor();
      await delay(200);
      await capture(page, "drag-tray");
      await page.mouse.up();
      await cam.shows("D [New folder: B A E] C");
      await ghost.waitFor({ state: "detached" });
      await drag(cam, cam.tile("B"), cam.tile("C"), 0.9);
      await cam.shows("D [New folder: A E] C B");
      // The folder itself, among the others and never into one.
      await drag(cam, cam.folder("New folder"), cam.tile("B"), 0.5);
      await cam.shows("D C B [New folder: A E]");
      await delay(200);
      assert.equal(sent, 5, "Not one change for each release");
      // Closed, it takes a block and opens.
      await cam.folder("New folder").press("Enter");
      await cam.shows("D C B [New folder+2]");
      await drag(cam, cam.tile("D"), cam.folder("New folder"), 0.5);
      await cam.shows("C B [New folder: A E D]");
      // The folder closes under what is being dragged, so nobody sees any more what moves.
      await delay(200);
      sent = 0;
      await carry(cam, cam.tile("E"), cam.tile("C"), 0.1);
      await cam.folder("New folder").press("Enter");
      await cam.shows("C B [New folder+3]");
      await ghost.waitFor({ state: "detached" });
      assert.equal(await page.locator(".rail-line, .rail-dragging").count(), 0);
      await page.mouse.up();
      await delay(200);
      await cam.shows("C B [New folder+3]");
      assert.equal(sent, 0, "Something was moved that nobody saw");
      return cam;
    },
    "a drag that comes to nothing": async () => {
      const w = await world("Cancel", "A", "B", "C", "D");
      const cam = await start(w, { motion: true });
      const { page } = cam;
      await cam.shows("A B C D");
      let sent = 0;
      page.on("request", (r) => (sent += r.url().endsWith("/layout") ? 1 : 0));
      const gone = async (why: string, rail = "A B C D") => {
        await page.locator(".rail-ghost").waitFor({ state: "detached" });
        assert.equal(
          await page.locator(".rail-line, [data-lifted], .rail-dragging").count(),
          0,
          why,
        );
        await page.mouse.up();
        await cam.shows(rail, why);
        // What it was let go over is not pressed.
        await delay(100);
        assert.equal(new URL(page.url()).searchParams.get("page"), null, why);
        await cam.heading("Welcome back, cam");
      };
      const lift = () => carry(cam, cam.tile("D"), cam.tile("A"), 0.1);
      await lift();
      await page.keyboard.press("Escape");
      await gone("Escape");
      await lift();
      await page.evaluate(() => window.dispatchEvent(new Event("blur")));
      await gone("The window lost the pointer");
      await lift();
      await page.evaluate(() =>
        window.dispatchEvent(new PointerEvent("pointercancel", { pointerId: 1 })),
      );
      await gone("The pointer was cancelled");
      // Let go away from the rail.
      await lift();
      await page.mouse.move(700, 400, { steps: 3 });
      await page.mouse.up();
      await gone("Away from the rail");
      // On itself.
      await carry(cam, cam.tile("B"), cam.tile("B"), 0.9);
      await page.mouse.up();
      await gone("Where it was");
      await carry(cam, cam.tile("B"), cam.tile("B"), 0.9);
      await page.keyboard.press("Escape");
      await delay(200);
      await gone("Escape, and then let go where it was");
      // Alex removes the very block, and then the one it is held over.
      await lift();
      await w.remove("D");
      await gone("Removed while dragged", "A B C");
      await carry(cam, cam.tile("C"), cam.tile("A"), 0.5);
      await page.locator("[data-drop-into]").waitFor();
      await w.remove("A");
      await cam.shows("B C");
      await page.keyboard.press("Escape");
      await gone("What it was held over is gone", "B C");
      assert.equal(sent, 0, "Something was saved");
      // Without motion it is over at once.
      await page.emulateMedia({ reducedMotion: "reduce" });
      await carry(cam, cam.tile("C"), cam.tile("B"), 0.1);
      await page.mouse.up();
      await cam.shows("C B");
      assert.equal(await page.locator(".rail-ghost").count(), 0);
      const moving = await page.evaluate(
        () => document.getAnimations().filter((a) => a.id === "rail-slide").length,
      );
      assert.equal(moving, 0);
      return cam;
    },
    "a long rail": async () => {
      const all = Array.from({ length: 24 }, (_, i) => `Block${String(i + 1)}`);
      const w = await world("Long", ...all);
      await w.rename(
        "Block2",
        "A-name-that-takes-far-more-room-than-any-rail-has-".repeat(2).slice(0, 99),
      );
      const cam = await start(w, { motion: true });
      const { page } = cam;
      await cam.tile("Block24").waitFor();
      await carry(cam, cam.tile("Block1"), cam.tile("Block5"), 0.9);
      // Held at the foot, the rail scrolls until its end.
      const box = (await page
        .getByRole("navigation", { name: "Workspace navigation" })
        .boundingBox())!;
      const foot = (await cam.button("Settings").boundingBox())!;
      await page.mouse.move(box.x + 36, foot.y - 14, { steps: 4 });
      const add = page.locator("nav [data-drag]").last();
      await page.waitForFunction(() => {
        const list = document.querySelector("nav .overflow-y-auto")!;
        return list.scrollTop + list.clientHeight >= list.scrollHeight - 1;
      });
      await capture(page, "drag-scrolled");
      await page.mouse.move(...(await middle(add, 0.9)), { steps: 4 });
      await page.mouse.up();
      await page.locator(".rail-ghost").waitFor({ state: "detached" });
      assert.equal((await cam.rail()).split(" ").at(-1), "Block1");
      await fits(page);
      return cam;
    },
    // A Viewer, who may change nothing for others, does all of it without a pointer.
    "by keyboard": async () => {
      const w = await world("Keys", "A", "B", "C", "D");
      const bea = await start(w, { username: "bea" });
      const { page, item } = bea;
      await bea.shows("A B C D");
      /** What a screen reader is told, also while a menu hides the rest of the page from it. */
      const says = async (words: string) => {
        const said = page.locator('[aria-live="polite"]').filter({ hasText: words });
        await said.waitFor({ state: "attached" });
        assert.equal(await said.locator("xpath=ancestor-or-self::*[@aria-hidden]").count(), 0);
      };
      await bea.tile("C").focus();
      await bea.tile("C").press("Shift+F10");
      await item("Move to").waitFor();
      await delay(100);
      await capture(page, "menu-block");
      await item("Move to").press("Enter");
      await item("Move up").waitFor();
      await delay(100);
      await capture(page, "menu-move");
      // The menu stays for another step, and says where the block is.
      await item("Move up").press("Enter");
      await page.getByRole("menu").getByText("2 of 4 in your rail").waitFor();
      await says("C is 2 of 4 in your rail");
      await item("Move up").press("Enter");
      await bea.shows("C A B D");
      await page.getByRole("menu").getByText("1 of 4 in your rail").waitFor();
      for (let i = 0; i < 2; i++) {
        await delay(100);
        if (await page.getByRole("menu").count()) await page.keyboard.press("Escape");
      }
      await bea.focused(bea.tile("C"));
      await bea.choose(bea.tile("B"), "Move to", "Create a folder");
      await bea.shows("C A [New folder: B] D");
      await says("B is 1 of 1 in New folder");
      await bea.focused(bea.tile("B"));
      await bea.choose(bea.tile("D"), "Move to", "New folder");
      await bea.shows("C A [New folder: B D]");
      await bea.focused(bea.tile("D"));

      await bea.choose(bea.folder("New folder"), "Folder settings");
      const settings = page.getByRole("dialog", { name: "Folder settings" });
      const name = page.getByLabel("Folder name");
      await name.fill("  ");
      await name.press("Enter");
      await settings.getByRole("alert").waitFor();
      await name.fill("Sales");
      await page.getByRole("radio", { name: "Green" }).check({ force: true });
      await capture(page, "folder-settings");
      await name.press("Enter");
      await settings.waitFor({ state: "hidden" });
      await bea.focused(bea.folder("Sales"));
      await bea.choose(bea.folder("Sales"), "Move to", "Move to the top");
      await bea.shows("[Sales: B D] C A");
      await capture(page, "folder-open");
      await page.emulateMedia({ colorScheme: "dark" });
      await capture(page, "folder-open-dark");
      await page.emulateMedia({ colorScheme: "light" });
      // The place that is open now is still marked once its folder is closed.
      await bea.tile("B").press("Enter");
      await bea.heading("B");
      await bea.choose(bea.folder("Sales"), "Close all folders");
      await bea.shows("[Sales+2] C A");
      await bea.focused(bea.folder("Sales"));
      assert.equal(await bea.folder("Sales").getAttribute("aria-current"), "true");
      await capture(page, "folder-closed");
      // Search looks in folders too, open or not.
      await page.keyboard.press("Control+k");
      await page.getByRole("combobox").fill("D");
      await page.getByRole("option", { name: /^D/ }).first().waitFor();
      await page.getByRole("combobox").press("Enter");
      await page.getByRole("combobox").waitFor({ state: "hidden" });
      await bea.heading("D");
      // The same moves from the page of a block, for whoever finds no menu in the rail.
      await bea.button("Move").press("Enter");
      await item("No folder").waitFor();
      await delay(100);
      await capture(page, "menu-page");
      await item("No folder").press("Enter");
      await bea.shows("[Sales+1] D C A");
      await says("D is 2 of 4 in your rail");
      await bea.focused(bea.button("Move"));
      await bea.choose(bea.folder("Sales"), "Remove the folder");
      await bea.shows("B D C A");
      // Someone quick is already on another control when the closed menu hands back the keyboard.
      await bea.tile("D").focus();
      await bea.tile("D").press("Shift+F10");
      await item("Move to").waitFor();
      await delay(100);
      const kept = await page.evaluate(async () => {
        const account = document.querySelector<HTMLElement>('[aria-label$=", account menu"]')!;
        const menu = document.querySelector('[role="menu"]')!;
        const escape = { key: "Escape", bubbles: true, cancelable: true };
        document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", escape));
        account.focus();
        while (menu.isConnected) await new Promise(requestAnimationFrame);
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        return document.activeElement === account;
      });
      assert(kept, "Closing the menu took the keyboard away from the next control");
      // Nobody loses their order by accident.
      const question = page.getByRole("alertdialog", { name: "Reset your rail?" });
      await bea.choose(bea.tile("D"), "Reset your rail…");
      await question.waitFor();
      await capture(page, "reset");
      await question.getByRole("button", { name: "Cancel" }).press("Enter");
      await question.waitFor({ state: "hidden" });
      await bea.shows("B D C A");
      await bea.focused(bea.tile("D"));
      await bea.button("bea, account menu").press("Enter");
      await delay(100);
      await item("Reset your rail…").press("Enter");
      await delay(100);
      const saved = page.waitForResponse(/\/layout$/);
      await question.getByRole("button", { name: "Reset" }).press("Enter");
      await bea.shows("A B C D");
      // The page shows it at once. A reload before it is sent would lose it.
      assert.equal((await saved).status(), 200);
      await page.reload();
      await bea.shows("A B C D");
      return bea;
    },
    "by finger": async () => {
      const w = await world("Touch", "CRM", "Tasks", "Docs", "Mail", "Chat", "Wiki");
      let last: Device | undefined;
      for (const [width, height, dark] of [
        [320, 568, true],
        [430, 800, false],
      ] as const) {
        await last?.context.close();
        const cam = (last = await start(w, { viewport: { width, height }, dark }));
        const { page, item } = cam;
        const at = (what: string) => capture(page, `${what}-${String(width)}`);
        const press = async (tile: Locator, ms: number) => {
          const [x, y] = await middle(tile);
          const cdp = await cam.context.newCDPSession(page);
          await cdp.send("Input.dispatchTouchEvent", {
            type: "touchStart",
            touchPoints: [{ x, y }],
          });
          await delay(ms);
          await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        };
        await cam.menu();
        await cam.shows("CRM Tasks Docs Mail Chat Wiki");
        // A long press opens the menu, and does not open the block as well.
        await press(cam.tile("Mail"), 700);
        await item("Move to").waitFor();
        await delay(200);
        // Chromium sends no click when the finger lets go. Other browsers may.
        await page
          .locator(`[data-drag="${w.here["Mail"]!.block_id}"]`)
          .filter({ visible: true })
          .dispatchEvent("click");
        await delay(100);
        assert.equal(new URL(page.url()).searchParams.get("page"), null);
        await at("touch-menu");
        await item("Move to").tap();
        await item("Create a folder").waitFor();
        await delay(200);
        await fits(page);
        await at("touch-move");
        for (const one of await page.getByRole("menuitem").filter({ visible: true }).all())
          assert((await one.boundingBox())!.height >= 44, "Too small to tap");
        await item("Create a folder").tap();
        await cam.shows("CRM Tasks Docs [New folder: Mail] Chat Wiki");
        await cam.focused(cam.tile("Mail"));
        await at("touch-folder");
        // Or from the page of a block, which nobody has to discover.
        await cam.tile("Docs").tap();
        await cam.heading("Docs");
        await at("touch-page");
        await cam.button("Move").tap();
        await item("New folder").waitFor();
        await delay(200);
        await at("touch-page-menu");
        await item("New folder").tap();
        await delay(100);
        await cam.button("Move").tap();
        await item("Folder New folder").tap();
        await item("Folder settings").tap();
        const settings = page.getByRole("dialog", { name: "Folder settings" });
        await settings.waitFor();
        await page.getByLabel("Folder name").fill("A folder with a rather long name");
        await page.getByRole("radio", { name: "Pink" }).check({ force: true });
        await touchable(page, "dialog");
        await fits(page);
        await at("touch-settings");
        await settings.getByRole("button", { name: "Save" }).tap();
        await settings.waitFor({ state: "hidden" });
        await cam.menu();
        await cam.shows("CRM Tasks [A folder with a rather long name: Mail Docs] Chat Wiki");
        await at("touch-open");
        await cam.folder("A folder with a rather long name").tap();
        await cam.shows("CRM Tasks [A folder with a rather long name+2] Chat Wiki");
        await at("touch-closed");
        await cam.button("cam, account menu").tap();
        await item("Reset your rail…").tap();
        await page.getByRole("alertdialog").waitFor();
        await touchable(page, "alertdialog");
        await at("touch-reset");
        await page.getByRole("alertdialog").getByRole("button", { name: "Reset" }).tap();
        await delay(100);
        await cam.menu();
        await cam.shows("CRM Tasks Docs Mail Chat Wiki");
      }
      return last!;
    },
    "answers that are slow, lost or no": async () => {
      const w = await world("Lost", "A", "B", "C");
      const cam = await start(w);
      const { page, net } = cam;
      net.hold("layout");
      await cam.choose(cam.tile("C"), "Move to", "Move to the top");
      await cam.shows("C A B");
      await cam.tile("C").and(page.locator('[title$="Saving…"]')).waitFor();
      await capture(page, "layout-saving");
      // It is saved, but nobody says so. The page does not listen either.
      await net.silence();
      const lost = await net.edit(true, "layout");
      await lost.lose();
      await cam.notice.getByText("Could not confirm your changes to your rail").waitFor();
      await capture(page, "layout-unconfirmed");
      // One more act waits behind it, and trying again saves both, once each.
      await cam.notice.getByRole("button", { name: "Try again" }).press("Enter");
      const again = await net.edit(true, "layout");
      assert.equal(again.operation_id, lost.operation_id);
      await cam.choose(cam.tile("B"), "Move to", "Move to the top");
      await cam.shows("B C A");
      await again.answer();
      const next = await net.edit(true, "layout");
      await next.answer();
      await cam.notice.waitFor({ state: "detached" });
      await cam.shows("B C A");
      const saved = (await (await fetchList(w, "cam")).json()) as { layout: Layout };
      assert.deepEqual(
        saved.layout.entries,
        ["B", "C", "A"].map((name) => ({ block: w.here[name]!.block_id })),
      );
      // One the instance does not accept leaves the rail as it is saved.
      await cam.choose(cam.tile("A"), "Move to", "Move to the top");
      await cam.shows("A B C");
      const refused = await net.request("layout");
      await refused!.fulfill({ status: 400, json: { error: "invalid_request" } });
      await cam.notice.getByText("was not saved").waitFor();
      await cam.shows("B C A");
      await capture(page, "layout-refused");
      await cam.notice.getByRole("button", { name: "Dismiss" }).press("Enter");
      await cam.notice.waitFor({ state: "detached" });
      return cam;
    },
    // Whoever comes back to a workspace starts over, on a page that never closed too.
    "a membership that ends": async () => {
      const w = await world("Leave", "A", "B", "C");
      const cam = await start(w);
      const { page, net } = cam;
      await cam.choose(cam.tile("C"), "Move to", "Create a folder");
      await cam.choose(cam.folder("New folder"), "Folder settings");
      await page.getByLabel("Folder name").fill("Before");
      await page.getByLabel("Folder name").press("Enter");
      await cam.shows("A B [Before: C]");
      await delay(200);
      net.hold("layout");
      await cam.choose(cam.tile("B"), "Move to", "Move to the top");
      await cam.shows("B A [Before: C]");
      const sent = await net.edit(false, "layout");
      const member = `workspace_id='${w.alex.context.workspace_id}' AND account_id=
        (SELECT id FROM accounts WHERE username='cam')`;
      database.sql(`DELETE FROM memberships WHERE ${member}`);
      await cam.heading("Your access to this workspace ended");
      assert(!(await page.content()).includes("Before"));
      assert.equal(await sent.answer(), 403);
      database.sql(`INSERT INTO memberships (workspace_id, account_id, role)
        SELECT '${w.alex.context.workspace_id}', id, 'viewer' FROM accounts WHERE username='cam'`);
      await cam.recheck();
      await cam.button(/^Open Leave/).press("Enter");
      await cam.shows("A B C");
      await delay(200);
      assert.equal(await cam.notice.count(), 0);
      await cam.shows("A B C");
      return cam;
    },
  };
  async function fetchList(w: World, username: string) {
    const place = await (await signIn(running.url, instance_id, username)).enter(w.name);
    return place.send("blocks", { workspace: place.context });
  }

  const started = performance.now();
  const waiting = Object.entries(cases).filter(([name]) =>
    name.includes(process.env.SNOWBLOCKS_CASE ?? ""),
  );
  const lanes = Array.from({ length: 4 }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const [name, one] = next;
      try {
        const { context, page } = await one();
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await context.close();
      } catch (error) {
        throw new Error(`Case "${name}" failed`, { cause: error });
      }
    }
  });
  const failures = (await Promise.allSettled(lanes)).flatMap((o) =>
    o.status === "rejected" ? [o.reason as Error] : [],
  );
  if (failures.length) throw new AggregateError(failures);
  const seconds = Math.round((performance.now() - started) / 1000);
  console.log(JSON.stringify({ check: "arrange-browser", seconds }));
  await running.stop();
}
