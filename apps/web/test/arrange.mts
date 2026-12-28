import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Locator, Page } from "playwright";

import { edit, remove } from "./block-edits.mts";
import { add, added, sales, visit, type Block, type Visitor } from "./blocks.mts";
import type { Layout } from "./layout.mts";
import { network } from "./pending.mts";
import { inLanes, leave, webOrigin } from "./support.mts";
import { expect, inTheMiddle, seedTeam, signIn } from "./team.mts";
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
 * The rail as a person reads it: "Board [Sales: Mail Docs] Wiki", or "[Sales+2]" for a
 * folder that is closed. Runs in the page.
 */
export function readRail() {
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
export async function watchRails(page: Page) {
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
      const { block: made } = await added(await add(alex, { ...sales, name: block, paint, glyph }));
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
    { username = "cam", viewport = wide, at = "", motion = false } = {},
  ) {
    // One at a time, because the instance limits how many it checks at once.
    const link = address + (at && `?page=block-${at}`);
    const arrival = arriving.then(() => visit(browser, link, name, username, viewport));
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
      const w = await world("Race", "Board", "Tasks", "Docs", "Mail");
      const cam = await start(w, { motion: true });
      const phone = await start(w, { viewport: { width: 430, height: 800 } });
      const alex = await start(w, { username: "alex" });
      const heard: Promise<string>[] = [];
      alex.page.on("response", (r) => {
        const body = async () => JSON.stringify(await r.allHeaders()) + (await r.text());
        heard.push(body().catch(() => ""));
      });
      await phone.menu();
      for (const one of [cam, phone, alex]) await one.shows("Board Tasks Docs Mail");
      const [frames, others, small] = [
        await watchRails(cam.page),
        await watchRails(alex.page),
        await watchRails(phone.page),
      ];
      cam.net.hold("layout");
      await drag(cam, cam.tile("Mail"), cam.tile("Board"), 0.5);
      await cam.shows("[New folder: Board Mail] Tasks Docs");
      const sent = await cam.net.edit(false, "layout");
      await w.create("Wiki");
      await cam.shows("[New folder: Board Mail] Tasks Docs Wiki");
      await w.rename("Docs", "Handbook");
      await cam.shows("[New folder: Board Mail] Tasks Handbook Wiki");
      await w.remove("Tasks");
      await cam.shows("[New folder: Board Mail] Handbook Wiki");
      await phone.shows("Board Handbook Mail Wiki");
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
      await phone.shows("[Quiet: Board Mail] Handbook Wiki");
      await w.create("Last");
      await alex.shows("Board Handbook Mail Wiki Last");
      // Every frame had each block once, in one of the lists that were saved.
      const states = [
        "Board Docs Mail Tasks",
        "Board Docs Mail Tasks Wiki",
        "Board Handbook Mail Tasks Wiki",
        "Board Handbook Mail Wiki",
        "Board Handbook Last Mail Wiki",
      ];
      for (const [who, seen] of [
        ["Cam", await frames()],
        ["Alex", await others()],
        ["the phone", (await small()).filter((rail) => !rail.includes("+"))],
      ] as const)
        for (const rail of seen) assert(states.includes(names(rail)), `${who} saw ${rail}`);
      const order = ["Board", "Tasks", "Docs", "Handbook", "Mail", "Wiki", "Last"];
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
    "a drag": async () => {
      const w = await world("Drag", "A", "B", "C", "D", "E");
      const cam = await start(w, { motion: true });
      const { page } = cam;
      await cam.shows("A B C D E");
      let sent = 0;
      page.on("request", (r) => (sent += r.url().endsWith("/layout") ? 1 : 0));
      const ghost = page.locator(".rail-ghost");

      // In the gap above B. Nothing is saved before the release.
      await carry(cam, cam.tile("D"), cam.tile("B"), 0.1);
      await page.locator(".rail-line[data-on]").waitFor();
      assert.equal(sent, 0);
      await page.mouse.up();
      await ghost.waitFor({ state: "detached" });
      await cam.shows("A D B C E");
      // A drag is not a click.
      await cam.heading("Welcome back, cam");

      // Over the middle of a tile it takes the ring, and the two make a folder.
      await drag(cam, cam.tile("E"), cam.tile("B"), 0.5);
      await cam.shows("A D [New folder: B E] C");
      // Into the open folder, between two blocks, and out of it again.
      await drag(cam, cam.tile("A"), cam.tile("E"), 0.2);
      await cam.shows("D [New folder: B A E] C");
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
        await page.mouse.up();
        await cam.shows(rail, why);
        // What it was let go over is not pressed.
        await delay(100);
        assert.equal(new URL(page.url()).searchParams.get("page"), null, why);
      };
      const lift = () => carry(cam, cam.tile("D"), cam.tile("A"), 0.1);
      await lift();
      await page.keyboard.press("Escape");
      await gone("Escape");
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
      await item("Move to").press("Enter");
      await item("Move up").waitFor();
      await delay(100);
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
      await inTheMiddle(page);
      await name.fill("  ");
      await name.press("Enter");
      await settings.getByRole("alert").waitFor();
      await name.fill("Sales");
      await page.getByRole("radio", { name: "Green" }).check({ force: true });
      await name.press("Enter");
      await settings.waitFor({ state: "hidden" });
      await bea.focused(bea.folder("Sales"));
      await bea.choose(bea.folder("Sales"), "Move to", "Move to the top");
      await bea.shows("[Sales: B D] C A");
      // The place that is open now is still marked once its folder is closed.
      await bea.tile("B").press("Enter");
      await bea.heading("B");
      await bea.choose(bea.folder("Sales"), "Close all folders");
      await bea.shows("[Sales+2] C A");
      await bea.focused(bea.folder("Sales"));
      assert.equal(await bea.folder("Sales").getAttribute("aria-current"), "true");
      // Search looks in folders too, open or not.
      await page.keyboard.press("Control+k");
      await page.getByRole("combobox").fill("D");
      await page.getByRole("option", { name: /^D/ }).first().waitFor();
      await page.getByRole("combobox").press("Enter");
      await page.getByRole("combobox").waitFor({ state: "hidden" });
      await bea.heading("D");
      // Its folder is closed, so it opens first.
      await bea.folder("Sales").press("Enter");
      await bea.shows("[Sales: B D] C A");
      await bea.choose(bea.tile("D"), "Move to", "No folder");
      await bea.shows("[Sales: B] D C A");
      await says("D is 2 of 4 in your rail");
      await bea.choose(bea.folder("Sales"), "Remove the folder");
      await bea.shows("B D C A");
      // Nobody loses their order by accident.
      const question = page.getByRole("alertdialog", { name: "Reset your rail?" });
      await bea.choose(bea.tile("D"), "Reset your rail…");
      await question.waitFor();
      await inTheMiddle(page);
      await question.getByRole("button", { name: "Cancel" }).press("Enter");
      await question.waitFor({ state: "hidden" });
      await bea.shows("B D C A");
      await bea.focused(bea.tile("D"));
      await bea.choose(bea.tile("D"), "Reset your rail…");
      const saved = page.waitForResponse(/\/layout$/);
      await question.getByRole("button", { name: "Reset" }).press("Enter");
      await bea.shows("A B C D");
      // The page shows it at once. A reload before it is sent would lose it.
      assert.equal((await saved).status(), 200);
      await page.reload();
      await bea.shows("A B C D");
      return bea;
    },
    // Bea is a Viewer. What she does not use leaves her rail on both her devices, and nobody
    // else notices.
    "off the rail": async () => {
      const w = await world("Off", "A", "B", "C", "D");
      const bea = await start(w, { username: "bea" });
      const phone = await start(w, {
        username: "bea",
        viewport: { width: 430, height: 800 },
      });
      const alex = await start(w, { username: "alex" });
      const { page, item } = bea;
      const heard: Promise<string>[] = [];
      alex.page.on("response", (r) => heard.push(r.text().catch(() => "")));
      const alexSaw = await watchRails(alex.page);
      await phone.menu();
      const put = page.getByRole("button", { name: "Put back on my rail" });
      const undo = (device: Device) => device.page.getByRole("button", { name: "Undo" });
      const says = (words: string) =>
        page.locator('[aria-live="polite"]').filter({ hasText: words }).waitFor({
          state: "attached",
        });

      // Only the first of the two removals is there for her.
      await bea.tile("C").focus();
      await bea.tile("C").press("Shift+F10");
      await item("Remove from my rail").waitFor();
      assert.equal(await page.getByRole("menuitem", { name: /workspace/ }).count(), 0);
      await delay(100);
      await item("Remove from my rail").press("Enter");
      await bea.shows("A B D");
      await says("C is off your rail");
      // The keyboard goes on beside it.
      await bea.focused(bea.tile("D"));
      await phone.shows("A B D");
      w.here["C"] = (await w.rename("C", "Chat")).block;
      await alex.shows("A B Chat D");
      await page.getByText("Chat is off your rail").first().waitFor();
      for (const device of [bea, phone]) await device.shows("A B D");
      // Undo puts it where it was, and gives the keyboard to it.
      await undo(bea).press("Enter");
      for (const device of [bea, phone]) await device.shows("A B Chat D");
      await bea.focused(bea.tile("Chat"));
      await undo(bea).waitFor({ state: "detached" });

      // Search still finds it, and its page puts it back at the end.
      await bea.choose(bea.tile("Chat"), "Remove from my rail");
      await phone.shows("A B D");
      // The keyboard goes back to the rail a moment after the menu closes.
      await delay(100);
      await page.keyboard.press("Control+k");
      await page.getByRole("combobox").fill("Chat");
      await page.getByRole("combobox").press("Enter");
      await put.press("Enter");
      for (const device of [bea, phone]) await device.shows("A B D Chat");
      await says("Chat is 4 of 4 in your rail");
      await put.waitFor({ state: "detached" });
      // So does its link.
      await bea.choose(bea.tile("Chat"), "Remove from my rail");
      await phone.shows("A B D");
      await page.goto(`${w.address}?page=block-${w.here["C"]!.block_id}`);
      await bea.heading("Chat");
      await put.waitFor();
      await bea.shows("A B D");

      // The last one in a folder takes the folder with it, and Undo brings both back.
      await bea.choose(bea.tile("B"), "Move to", "Create a folder");
      await bea.shows("A [New folder: B] D");
      await bea.choose(bea.tile("B"), "Remove from my rail");
      await bea.shows("A D");
      await phone.shows("A D");
      await undo(bea).press("Enter");
      await bea.shows("A [New folder: B] D");
      await phone.shows("A [New folder+1] D");
      await bea.choose(bea.tile("B"), "Remove from my rail");
      await phone.shows("A D");

      // On a phone it is said in front of the menu that it was done in.
      await phone.choose(phone.tile("D"), "Remove from my rail");
      await phone.shows("A");
      await undo(phone).tap();
      for (const device of [bea, phone]) await device.shows("A D");

      // Added again it is another block, and new for everyone.
      await w.remove("C");
      await w.create("Chat");
      await bea.shows("A D Chat");
      // A reset brings the others back.
      await bea.choose(bea.tile("A"), "Reset your rail…");
      const question = page.getByRole("alertdialog", { name: "Reset your rail?" });
      await question.getByRole("button", { name: "Reset" }).press("Enter");
      for (const device of [bea, phone]) await device.shows("A B D Chat");

      // Alex's rail never lacked a block, and all he was told is his own.
      const own = ["A B C D", "A B Chat D", "A B D", "A B D Chat"];
      for (const rail of await alexSaw()) assert(own.includes(rail), `Alex saw ${rail}`);
      const traffic = (await Promise.all(heard)).join("\n");
      assert(traffic.includes("Chat"), "Nothing was recorded");
      assert.doesNotMatch(traffic, /"off":\["/);
      assert(!traffic.includes("New folder"));

      // The Owner has both, and the one for everyone asks first.
      await alex.tile("D").focus();
      await alex.tile("D").press("Shift+F10");
      await alex.item("Remove from my rail").waitFor();
      await delay(100);
      await alex.item("Remove from workspace…").press("Enter");
      const sure = alex.page.getByRole("alertdialog", { name: "Remove D from Off?" });
      await sure.getByText("It disappears for everyone in Off.").waitFor();
      await alex.page.keyboard.press("Escape");
      await sure.waitFor({ state: "hidden" });
      await alex.focused(alex.tile("D"));
      await bea.shows("A B D Chat");
      await alex.context.close();
      await phone.context.close();
      return bea;
    },
    "off the rail on one device while the other moves it": async () => {
      const w = await world("Both", "A", "B", "C", "D");
      const [one, two] = [await start(w), await start(w)];
      const hold = () => [one, two].forEach((device) => device.net.hold("layout"));
      // Out of a folder, while the other puts something beside it. Both are kept.
      await one.choose(one.tile("B"), "Move to", "Create a folder");
      await one.choose(one.tile("C"), "Move to", "New folder");
      await one.shows("A [New folder: B C] D");
      await two.folder("New folder").press("Enter");
      await two.shows("A [New folder: B C] D");
      hold();
      await one.choose(one.tile("B"), "Remove from my rail");
      await two.choose(two.tile("D"), "Move to", "New folder");
      const [off, into] = [
        await one.net.edit(false, "layout"),
        await two.net.edit(false, "layout"),
      ];
      assert.equal(await off.answer(), 200);
      assert.equal(await into.answer(), 409);
      for (const device of [one, two]) await device.net.open("layout");
      for (const device of [one, two]) await device.shows("A [New folder: C D]");
      // The same block: what is saved first stays, and the other device says so.
      hold();
      await one.choose(one.tile("A"), "Remove from my rail");
      await one.shows("[New folder: C D]");
      await two.choose(two.tile("A"), "Move to", "Move to the bottom");
      await two.shows("[New folder: C D] A");
      const [late, first] = [
        await one.net.edit(false, "layout"),
        await two.net.edit(false, "layout"),
      ];
      assert.equal(await first.answer(), 200);
      assert.equal(await late.answer(), 409);
      for (const device of [one, two]) await device.net.open("layout");
      for (const device of [one, two]) await device.shows("[New folder: C D] A");
      await one.notice.getByText("You changed the same thing on another device").waitFor();
      await two.context.close();
      return one;
    },
    "by finger": async () => {
      const w = await world("Touch", "Board", "Tasks", "Docs", "Mail", "Chat", "Wiki");
      const cam = await start(w, { viewport: { width: 320, height: 568 } });
      const { page, item } = cam;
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
      await cam.shows("Board Tasks Docs Mail Chat Wiki");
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
      await item("Move to").tap();
      await item("Create a folder").waitFor();
      await delay(200);
      await item("Create a folder").tap();
      await cam.shows("Board Tasks Docs [New folder: Mail] Chat Wiki");
      await cam.focused(cam.tile("Mail"));
      await press(cam.tile("Docs"), 700);
      await item("Move to").tap();
      await item("New folder").tap();
      await cam.shows("Board Tasks [New folder: Mail Docs] Chat Wiki");
      await press(cam.folder("New folder"), 700);
      await item("Folder settings").tap();
      const settings = page.getByRole("dialog", { name: "Folder settings" });
      await settings.waitFor();
      await page.getByLabel("Folder name").fill("A folder with a rather long name");
      await page.getByRole("radio", { name: "Pink" }).check({ force: true });
      await settings.getByRole("button", { name: "Save" }).tap();
      await settings.waitFor({ state: "hidden" });
      if (!(await cam.tile("Board").isVisible())) await cam.menu();
      await cam.shows("Board Tasks [A folder with a rather long name: Mail Docs] Chat Wiki");
      await cam.folder("A folder with a rather long name").tap();
      await cam.shows("Board Tasks [A folder with a rather long name+2] Chat Wiki");
      await press(cam.tile("Board"), 700);
      await item("Reset your rail…").tap();
      await page.getByRole("alertdialog").waitFor();
      await page.getByRole("alertdialog").getByRole("button", { name: "Reset" }).tap();
      await delay(100);
      await cam.menu();
      await cam.shows("Board Tasks Docs Mail Chat Wiki");
      return cam;
    },
    "answers that are slow, lost or no": async () => {
      const w = await world("Lost", "A", "B", "C");
      const cam = await start(w);
      const { page, net } = cam;
      net.hold("layout");
      await cam.choose(cam.tile("C"), "Move to", "Move to the top");
      await cam.shows("C A B");
      await cam.tile("C").and(page.locator('[title$="Saving…"]')).waitFor();
      // It is saved, but nobody says so. The page does not listen either.
      await net.silence();
      const lost = await net.edit(true, "layout");
      await lost.lose();
      await cam.notice.getByText("Could not confirm your changes to your rail").waitFor();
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

  await inLanes(cases, async (one) => leave(await one()));
  await running.stop();
}
