import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, BrowserContext, Page, Route } from "playwright";

import { edit, remove } from "./block-edits.mts";
import { add, added, sales, visit, type Block, type Place } from "./blocks.mts";
import { deviceOf, record, type Device, type List } from "./device.mts";
import { railOf, workspaces } from "./recovery.mts";
import { inLanes, launch, leave, setVisible, webOrigin, workspacePassword } from "./support.mts";
import { expect, seedTeam, signIn, tell, type Point } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** Some cases have closed the first page themselves. */
const leaveAny = (one: Visiting) => (one.page.isClosed() ? one.context.close() : leave(one));
const wide = { width: 1200, height: 768 };
/** The most changes that a client is told one by one. */
const WINDOW = 200;

/** What a client that knows nothing would get. */
const read = async (place: Place) =>
  JSON.parse(
    await expect(await place.send("blocks", { workspace: place.context }), 200),
  ) as List & { restored: boolean };

/** Which of the workspace's operations a page asked for, in order. */
function asks(page: Page) {
  const asked: string[] = [];
  /** What each request for changes said about the page. */
  const named: { after: number; wait: boolean; seen: { position: number }[] }[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) asked.push(pathname.split("/").slice(2).at(-1)!);
    if (pathname.endsWith("/changes")) named.push(request.postDataJSON() as (typeof named)[0]);
  });
  return {
    ...{ asked, named },
    count: (operation: string) => asked.filter((name) => name === operation).length,
  };
}
/** Errors that a person using the page would never hear of. */
function errors(page: Page) {
  const heard: string[] = [];
  page.on("pageerror", (error) => heard.push(error.message));
  page.on("console", (message) => {
    // The browser itself reports every refused or failed request.
    if (message.type() === "error" && !message.text().startsWith("Failed to load resource"))
      heard.push(message.text());
  });
  return heard;
}

/** Hold some operations of a page back until `release`. */
async function holdBack(page: Page, matching: RegExp) {
  const held: Route[] = [];
  let open = false;
  await page.route(matching, (route) =>
    open ? route.continue().catch(() => {}) : void held.push(route),
  );
  return {
    held,
    async waitFor(count: number) {
      for (let i = 0; held.length < count; i++) {
        assert(i < 300, `Only ${String(held.length)} requests came`);
        await delay(10);
      }
    },
    async release() {
      open = true;
      for (const route of held.splice(0)) await route.continue().catch(() => {});
    },
  };
}
const authorization = /\/api\/(readiness|workspaces.*)$/;
const lacks = (seen: string, names: string[], when: string) => {
  for (const name of names) assert(!seen.includes(name), `${name} is there ${when}`);
};

type World = Awaited<ReturnType<Awaited<ReturnType<typeof workspaces>>["world"]>>;
type Visiting = Awaited<ReturnType<Awaited<ReturnType<typeof workspaces>>["start"]>>;
const idOf = (w: World) => w.alex.context.workspace_id;
const originOf = (w: World) => new URL(w.link).origin;
const member = (username: string, workspace: string) => `account_id=(SELECT id FROM accounts
  WHERE username='${username}') AND workspace_id=(SELECT id FROM workspaces WHERE name='${workspace}')`;

/** Close the page once this device kept what is there now. The browser stays. */
async function closeKept(visiting: Visiting, w: World) {
  const device = await deviceOf(visiting.context, originOf(w));
  const { position } = await read(w.alex);
  await setVisible(visiting.page, false);
  const kept = await device.kept(idOf(w), position);
  await visiting.page.unrouteAll({ behavior: "ignoreErrors" });
  await visiting.page.close();
  return { device, kept };
}
/**
 * After this long without an answer from the device or the instance, the page reads the whole
 * list itself (`within` in `sync/reopen.ts`). A page that gave up on the device keeps nothing there
 * either. A busy computer can take longer. Here the page waits for the answer, so that a list that
 * is read again, or is not kept, has another reason. Runs there.
 */
function waitForAnswers() {
  const start = globalThis.setTimeout;
  const starting = (work: () => void, ms = 0, ...rest: unknown[]) =>
    rest.length && (ms === 200 || ms === 1000) ? 0 : start(work, ms, ...rest);
  Object.assign(globalThis, { setTimeout: starting });
}
/**
 * Open an address in a new page of the same browser, and note all that it shows. Only a page
 * whose answers are held back gives up waiting for them.
 */
async function reopen(context: BrowserContext, link: string, hold?: RegExp) {
  const page = await context.newPage();
  // It waits for a busy computer, so whoever waits for it gives it more time.
  page.setDefaultTimeout(15_000);
  const frames = await record(page);
  const held = hold && (await holdBack(page, hold));
  if (!hold) await page.addInitScript(waitForAnswers);
  const network = asks(page);
  const failures = errors(page);
  await page.goto(link);
  return { page, frames, held, failures, ...network };
}
const ready = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}, opens `) }).waitFor();

/** What a person sees and hears in every view of a workspace, one after another. */
async function views(page: Page, link: string, blocks: string[]) {
  const seen: Record<string, string> = {};
  const look = async (name: string) => {
    await delay(100);
    // Other cases add workspaces meanwhile, and the search lists them.
    seen[name] = (await page.locator("body").ariaSnapshot()).replace(
      /\n.* option ".* Workspace".*/g,
      "",
    );
  };
  const go = async (at: string) => {
    await page.goto(link + at);
    await page.getByRole("button", { name: "Add a block" }).waitFor();
  };
  await go("");
  await page.getByRole("heading", { name: /^Welcome back/ }).waitFor();
  await look("home");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("");
  await look("search");
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  for (const id of blocks) {
    await go(`?page=block-${id}`);
    await look(id);
  }
  await page.setViewportSize({ width: 430, height: 800 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await look("drawer");
  await page.keyboard.press("Escape");
  await page.setViewportSize(wide);
  return seen;
}

/** A closed workspace is opened again, after everything that can happen meanwhile. */
export async function browserReopen(database: Postgres, browser: Browser) {
  const { running, world, start } = await workspaces(
    database,
    browser,
    "reopen-browser",
    waitForAnswers,
  );
  /** The same person on another device. */
  const elsewhere = async (username: string, w: World) =>
    (await signIn(running.url, w.alex.context.actor.instance_id, username)).enter(w.name);
  const folder = (name: string, ...blocks: Block[]) => ({
    folder: {
      ...{ folder_id: crypto.randomUUID() as string, name, paint: null },
      blocks: blocks.map((b) => b.block_id),
    },
  });
  async function arrange(place: Place, entries: object[]) {
    const { layout } = await read(place);
    const body = {
      ...{ workspace: place.context, operation_id: crypto.randomUUID(), version: layout.version },
      layout: { entries, off: [], changed: {} },
    };
    await expect(await place.send("layout", body), 200);
  }
  /** Shared and private changes while Dev is away. */
  async function meanwhile(w: World, edits: number) {
    let { A } = w.here;
    for (let i = 1; i <= edits; i++)
      A = (await added(await edit(w.alex, A!, { name: `A${String(i)}` }))).block;
    const { block: D } = await added(await add(w.alex, { ...sales, name: "D" }));
    await expect(await remove(w.alex, w.here["B"]!), 200);
    await arrange(await elsewhere("dev", w), [
      folder("Mine", D, A!),
      { block: w.here["C"]!.block_id },
    ]);
    return [A!.block_id, w.here["B"]!.block_id, D.block_id];
  }

  /** Reopening with a copy shows the same as without one. */
  const equalsFresh = (name: string, edits: number, lists: number) => async () => {
    const w = await world(name, "A", "B", "C");
    const dev = await start(w, "A");
    // Two tabs and some recent places, one of which is gone later.
    for (const block of ["B", "C"]) {
      await dev.tile(block).click({ modifiers: ["ControlOrMeta"] });
      await dev.heading(block);
    }
    const { device } = await closeKept(dev, w);
    // Another window was cut off, and showed a block that was gone from this copy already.
    const ghost = crypto.randomUUID();
    await device.page.evaluate((ghost) => {
      const key = Object.keys(localStorage).find((key) => key.startsWith("snowblocks:layout:"))!;
      const saved = JSON.parse(localStorage.getItem(key)!) as { recent: string[] };
      const recent = [`block-${ghost}`, ...saved.recent];
      localStorage.setItem(key, JSON.stringify({ ...saved, recent }));
    }, ghost);
    const ids = await meanwhile(w, edits);
    const before = await dev.context.storageState();
    const warm = await reopen(dev.context, w.link);
    await warm.page.getByRole("button", { name: /^Mine/ }).waitFor();
    assert.equal(warm.count("blocks"), lists, "The list was read again");
    // What is gone takes no place among the recent ones, however the page got its list.
    const recent = await warm.page.evaluate(() => JSON.stringify(localStorage));
    lacks(recent, [w.here["B"]!.block_id, ghost], "among the recent places");
    // Whatever it asks names what it shows, so that a restored instance would refuse.
    for (let i = 0; !warm.named.some(({ wait }) => wait); i++) {
      assert(i < 100, "The page does not follow the changes");
      await delay(20);
    }
    for (const { after, seen } of warm.named)
      assert(
        seen.some(({ position }) => position === after),
        "The page does not name its history",
      );
    const first = await views(warm.page, w.link, ids);
    const latest = await read(await elsewhere("dev", w));
    await setVisible(warm.page, false);
    const { list } = await device.kept(idOf(w), latest.position);
    assert.deepEqual(
      [list.mark, list.blocks, list.layout],
      [latest.mark, latest.blocks, latest.layout],
    );
    assert.deepEqual(warm.failures, []);
    await warm.page.close();
    // The same tabs and recent places, and nothing kept.
    const fresh = await browser.newContext({ viewport: wide, storageState: before });
    const cold = await reopen(fresh, w.link);
    await cold.page.getByRole("button", { name: /^Mine/ }).waitFor();
    assert.equal(cold.count("blocks"), 1);
    assert.deepEqual(first, await views(cold.page, w.link, ids));
    await fresh.close();
    return dev;
  };

  /**
   * Dev's access changes while the client is closed. Then the instance takes its time to
   * say so. Nothing that was kept may be there before, and only what `after` says later.
   */
  const changed =
    (
      name: string,
      change: (w: World, dev: Visiting) => Promise<unknown> | void,
      after: (page: Page, w: World) => Promise<unknown>,
      { gone = true, purged = true } = {},
    ) =>
    async () => {
      const w = await world(name, "Ledger", "Payroll");
      await arrange(await elsewhere("dev", w), [folder("Private folder", w.here["Payroll"]!)]);
      const dev = await start(w, "Ledger");
      const { device, kept: own } = await closeKept(dev, w);
      const secrets = [name, "Ledger", "Payroll", "Private folder", "sales.example"];
      // Another instance can use the same IDs. What ends here says nothing about it.
      const another = [crypto.randomUUID(), ...own.key.slice(1)];
      await device.put(another, { ...own.raw, text: "{}" });
      const kept = await device.everything();
      for (const secret of secrets.slice(1)) assert(kept.includes(secret), `${secret} is not kept`);
      await change(w, dev);
      const back = await reopen(dev.context, w.link, authorization);
      const held = back.held!.held;
      await back.held!.waitFor(1);
      // One answer after another. The list of memberships comes last, and what follows from it.
      for (let list = false; held.length && !list;) {
        await delay(300);
        const seen = await back.page.locator("body").ariaSnapshot();
        lacks(seen + (await back.frames()).join("\n"), secrets.slice(1), "before every answer");
        const at = held.findIndex((route) => !route.request().url().endsWith("/workspaces"));
        const [route] = held.splice(Math.max(at, 0), 1);
        list = route!.request().url().endsWith("/blocks");
        await route!.continue();
        await delay(300);
      }
      await back.held!.release();
      await after(back.page, w);
      await delay(300);
      if (gone) lacks((await back.frames()).join("\n"), secrets, "in some frame");
      assert.deepEqual(back.failures, []);
      await leave({ page: back.page, context: { close: () => back.page.close() } });
      if (purged) lacks(await device.everything(), secrets, "on the device");
      const left = (await device.found()).map(({ key }) => key[0]);
      assert(left.includes(another[0]!), "What another instance has here is gone too");
      return dev;
    };
  const says = (text: string | RegExp) => (page: Page) => page.getByText(text).waitFor();

  const signOut = async (page: Page) => {
    await page.keyboard.press("Control+,");
    await page.getByRole("button", { name: "Log out this device" }).press("Enter");
    await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  };

  const cases: Record<string, () => Promise<Visiting>> = {
    "a few changes": equalsFresh("Few", 5, 0),
    "too many changes": equalsFresh("Many", WINDOW, 1),
    "removed meanwhile": changed(
      "Removed",
      () => void database.sql(`DELETE FROM memberships WHERE ${member("dev", "Removed")}`),
      says("Workspace unavailable"),
    ),
    "session ended meanwhile": changed(
      "Ended",
      async (_, { context }) => {
        const token = (await context.cookies())[0]!.value;
        database.sql(`DELETE FROM sessions WHERE token_hash=sha256('${token}')`);
      },
      says("You were logged out on this device, or your password changed."),
    ),
    // The instance decides what each role sees, so a copy made for another one is no use.
    "another role meanwhile": changed(
      "Lowered",
      () =>
        void database.sql(`UPDATE memberships SET role='viewer' WHERE ${member("dev", "Lowered")}`),
      async (page) => {
        await ready(page, "Ledger");
        await page.getByRole("button", { name: /^Ledger, opens / }).press("Shift+F10");
        await page.getByRole("menuitem", { name: "Remove from my rail" }).waitFor();
        assert.equal(await page.getByRole("menuitem", { name: /workspace/ }).count(), 0);
        await page.keyboard.press("Escape");
        const { blocks } = await page.evaluate(() => ({
          blocks: performance.getEntriesByType("resource").filter((r) => /\/blocks$/.test(r.name)),
        }));
        // An answer that takes long is asked for once more, so there can be two.
        assert(blocks.length, "The list of another role was used");
      },
      { gone: false, purged: false },
    ),
    // Leaving and joining again is another membership, with a rail of its own.
    "joined again meanwhile": changed(
      "Joined",
      (w) => {
        database.sql(`DELETE FROM memberships WHERE ${member("dev", "Joined")};
          INSERT INTO memberships (workspace_id, account_id, role)
          SELECT '${idOf(w)}', id, 'admin' FROM accounts WHERE username='dev'`);
      },
      async (page) => {
        await ready(page, "Ledger");
        assert.deepEqual(await railOf(page), ["Ledger", "Payroll"]);
        lacks(await page.content(), ["Private folder"], "after joining again");
      },
      { gone: false, purged: false },
    ),

    // Somebody else has the session now, in the same workspace. Dev never signed out here.
    "another account meanwhile": changed(
      "Switched",
      async (w, { context }) => {
        const [cookie] = await context.cookies();
        const bea = await signIn(running.url, w.alex.context.actor.instance_id, "bea");
        await context.addCookies([{ ...cookie!, value: bea.cookie.split("=")[1]! }]);
      },
      async (page, w) => {
        await page.getByRole("button", { name: "bea, account menu" }).waitFor();
        await ready(page, "Ledger");
        assert.deepEqual(await railOf(page), ["Ledger", "Payroll"]);
        lacks(await page.content(), ["Private folder"], "for Bea");
        await delay(1500);
        const device = await deviceOf(page.context(), new URL(page.url()).origin);
        lacks(await device.everything(), ["Private folder"], "on the device");
        const { instance_id } = w.alex.context.actor;
        assert.equal((await device.found()).filter(({ key }) => key[0] === instance_id).length, 1);
      },
      { gone: false, purged: false },
    ),
    // The list on the page was read as an Admin, so it is no use for the next opening.
    "another role while open": async () => {
      const w = await world("Demoted", "Ledger");
      const dev = await start(w, "Ledger");
      await dev.button("Settings").press("Enter");
      await dev.button("Workspace").press("Enter");
      const invite = dev.button(/^Invite (a teammate|someone else)$/);
      await invite.waitFor();
      database.sql(`UPDATE memberships SET role='viewer' WHERE ${member("dev", "Demoted")}`);
      await dev.recheck();
      await invite.waitFor({ state: "detached" });
      await dev.page.keyboard.press("Escape");
      await closeKept(dev, w);
      const back = await reopen(dev.context, w.link);
      await ready(back.page, "Ledger");
      assert.equal(back.count("blocks"), 1);
      return dev;
    },

    "one answer at a time": async () => {
      const w = await world("Steps", "Ledger", "Payroll");
      const dev = await start(w, "Ledger");
      await closeKept(dev, w);
      const secrets = ["Ledger", "Payroll", "sales.example"];
      // Access is certain, but not yet that this is still the same history.
      const back = await reopen(dev.context, w.link, /\/blocks(\/changes)?$/);
      await back.page.getByRole("heading", { name: "Steps", exact: true }).waitFor();
      await delay(300);
      lacks((await back.frames()).join("\n"), secrets, "before its history was confirmed");
      // The first answer was too late. The page read a new list, and that is what counts.
      await back.held!.release();
      await ready(back.page, "Payroll");
      assert.equal(back.count("blocks"), 1);
      await leave({ page: back.page, context: dev.context });
      return dev;
    },

    "no other business and nothing private": async () => {
      const w = await world("Copied", "Ledger", "Payroll");
      const other = await world("Untouched", "Forecast");
      const dev = await start(w, "Ledger");
      dev.net.hold("edit");
      await dev.sendOff("Not saved yet");
      const { position } = await read(w.alex);
      const device = await deviceOf(dev.context, originOf(w));
      await setVisible(dev.page, false);
      await device.kept(idOf(w), position);
      await setVisible(dev.page, true);
      // Manage the team, so that the page has read who else is here.
      await dev.page.keyboard.press("Control+,");
      await dev.button("Workspace").press("Enter");
      await dev.page.getByText("bea", { exact: true }).waitFor();
      await added(await edit(w.alex, w.here["Payroll"]!, { name: "Payslips" }));
      // Behind the open window. Whatever a page has not shown yet it leaves for the next time.
      await dev.page.locator('[aria-label^="Payslips, opens "]').waitFor({ state: "attached" });
      await delay(100);
      await setVisible(dev.page, false);
      await device.kept(idOf(w), position + 1);
      const all = await device.everything();
      assert.deepEqual(
        (await device.found()).map(({ key }) => key[2]),
        [idOf(w)],
      );
      const cookies = (await dev.context.cookies()).map((c) => c.value);
      const people = ["alex", "bea", "cam", "dev", '"username"', '"invit'];
      const pending = ["Not saved yet", '"operation_id"', "Untouched", "Forecast", idOf(other)];
      lacks(all, [...cookies, workspacePassword, ...pending], "on the device");
      // An ID is random and can hold a short name like "bea".
      lacks(all.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, ""), people, "on the device");
      return dev;
    },

    "two accounts and two businesses of one name": async () => {
      const mine = await world("Twin", "Of Cam");
      database.sql(`DELETE FROM memberships WHERE ${member("dev", "Twin")};
        UPDATE workspaces SET name='Twins' WHERE name='Twin'`);
      const theirs = await world("Twin", "Of Dev");
      database.sql(`DELETE FROM memberships WHERE ${member("cam", "Twin")};
        UPDATE workspaces SET name='Twin' WHERE name='Twins'`);
      const cam = await start(mine, "Of Cam", "cam");
      const { device } = await closeKept(cam, mine);
      const one = await reopen(cam.context, mine.link);
      await ready(one.page, "Of Cam");
      await signOut(one.page);
      lacks(await device.everything(), ["Of Cam"], "after Cam signed out");
      const two = await reopen(cam.context, theirs.link);
      await signInAs(two.page, "dev");
      await ready(two.page, "Of Dev");
      await setVisible(two.page, false);
      await device.kept(idOf(theirs), (await read(theirs.alex)).position);
      assert.equal((await device.found()).length, 1);
      lacks(await device.everything(), ["Of Cam"], "while Dev is here");
      lacks((await two.frames()).join("\n"), ["Of Cam"], "for Dev");
      // The other workspace of that name has nothing for Dev, whoever was there before.
      const three = await reopen(cam.context, mine.link);
      await three.page.getByText("Workspace unavailable").waitFor();
      lacks((await three.frames()).join("\n"), ["Of Cam"], "at the other address");
      return { ...cam, page: two.page };
    },

    // The later window is first at the store. What it keeps is newer than the start of the other.
    "two windows opened at once": async () => {
      const w = await world("First", "Ledger");
      const next = await world("Second", "Payroll");
      const dev = await start(w, "Ledger");
      const device = await deviceOf(dev.context, originOf(w));
      const slow = await dev.context.newPage();
      await slow.addInitScript(() => {
        const go = new Promise<void>((resolve) => Object.assign(globalThis, { go: resolve }));
        const open = indexedDB.open.bind(indexedDB);
        indexedDB.open = (...about) => {
          const request = open(...about);
          Object.defineProperty(request, "onsuccess", {
            set(then: () => void) {
              request.addEventListener("success", () => void go.then(() => then()));
            },
          });
          return request;
        };
      });
      await slow.goto(next.link);
      await ready(slow, "Payroll");
      const { position } = await added(
        await edit(w.alex, w.here["Ledger"]!, { name: "Ledger today" }),
      );
      await ready(dev.page, "Ledger today");
      await setVisible(dev.page, false);
      const { raw } = await device.kept(idOf(w), position);
      await slow.evaluate(() => (globalThis as unknown as { go: () => void }).go());
      for (let i = 0; !(await device.found()).some(({ key }) => key[2] === idOf(next)); i++) {
        assert(i < 100, "The slow window never got to the store");
        await delay(20);
      }
      const left = (await device.found()).find(({ key }) => key[2] === idOf(w));
      assert.deepEqual(left?.raw, raw, "One window deleted what the other had just kept");
      await slow.close();
      return dev;
    },

    "signed out while another window saves": async () => {
      const w = await world("Windows", "Ledger", "Payroll");
      const dev = await start(w, "Ledger");
      const device = await deviceOf(dev.context, originOf(w));
      let { Ledger } = w.here;
      // Whichever comes first to a store that is slow.
      for (const order of ["save", "sign out"]) {
        const other = await reopen(dev.context, w.link);
        // It hears of nothing, neither from the other window nor from the instance.
        await other.page.evaluate(() => {
          Object.defineProperty(BroadcastChannel.prototype, "onmessage", { value: null });
        });
        await ready(other.page, "Payroll");
        const name = `Saved by ${order}`;
        const { block, position } = await added(await edit(w.alex, Ledger!, { name }));
        Ledger = block;
        await ready(other.page, name);
        const release = await device.busy();
        const save = () => setVisible(other.page, false);
        if (order === "save") await save();
        // The page does not wait for the store to say that the person left.
        const leaving = performance.now();
        await signOut(dev.page);
        assert(performance.now() - leaving < 3000, "Signing out waited for the store");
        if (order !== "save") await save();
        await other.page.close();
        await release();
        await delay(500);
        assert.deepEqual(await device.found(), [], `Something is left after ${order}`);
        assert(position > 0);
        await signInAs(dev.page, "dev");
        await ready(dev.page, name);
        await setVisible(dev.page, false);
        await device.kept(idOf(w), position);
        await setVisible(dev.page, true);
      }
      return dev;
    },

    "lost while another window saves": async () => {
      const w = await world("Losing", "Ledger");
      const dev = await start(w, "Ledger");
      const device = await deviceOf(dev.context, originOf(w));
      const { position } = await read(w.alex);
      const other = await reopen(dev.context, w.link);
      await ready(other.page, "Ledger");
      await device.kept(idOf(w), position);
      // The other window cannot reach the instance any more, and learns nothing.
      await other.page.route("**/api/**", (route) => route.abort());
      const { block } = await added(await edit(w.alex, w.here["Ledger"]!, { paint: "red" }));
      database.sql(`DELETE FROM memberships WHERE ${member("dev", "Losing")}`);
      await dev.recheck();
      await dev.says("Your access to this workspace ended");
      await setVisible(other.page, false);
      await other.page.close();
      await delay(300);
      assert.deepEqual(await device.found(), []);
      assert.equal(block.name, "Ledger");
      return dev;
    },

    "an instance that cannot be reached": async () => {
      const w = await world("Reach", "Ledger");
      const dev = await start(w, "Ledger");
      const { device, kept } = await closeKept(dev, w);
      await dev.context.route("**/api/**", (route) => route.abort());
      const back = await reopen(dev.context, w.link);
      await back.page.getByText("Could not reach the server.").waitFor();
      await delay(300);
      lacks((await back.frames()).join("\n"), ["Reach", "Ledger", "sales.example"], "offline");
      // Nothing was confirmed either way, so it is still there.
      assert.deepEqual((await device.found())[0]?.list, kept.list);
      await dev.context.unroute("**/api/**");
      await back.page.getByRole("button", { name: "Retry" }).press("Enter");
      await ready(back.page, "Ledger");
      assert.equal(back.count("blocks"), 0);
      return dev;
    },
  };
  await inLanes(cases, async (one) => leaveAny(await one()));
  await running.stop();
}

/** Stores that a browser blocks, fills or damages, and what an older version wrote. */
export async function browserStores(database: Postgres, browser: Browser) {
  const { running, world, start } = await workspaces(database, browser, "stores-browser");
  type Trial = {
    /** Before the app runs in the page. */
    script?: () => void;
    /** Before the page opens. */
    device?: (device: Device, w: World) => Promise<unknown>;
    /** Whether the list is kept again afterwards. */
    recovers: boolean;
    /** What was kept is still good. */
    warm?: boolean;
  };
  const change = (more: (raw: Record<string, unknown>) => unknown) => async (device: Device) => {
    const [one] = await device.found();
    await device.put(one!.key, more({ ...one!.raw }));
  };
  const full = () => {
    const put = Reflect.get(IDBObjectStore.prototype, "put") as (
      this: IDBObjectStore,
      ...args: unknown[]
    ) => IDBRequest<IDBValidKey>;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      this.transaction.abort();
      return request;
    };
  };
  const trials: Record<string, Trial> = {
    "a blocked store": {
      script: () => {
        IDBFactory.prototype.open = () => {
          throw new DOMException("Blocked", "SecurityError");
        };
      },
      recovers: false,
    },
    "a store that never answers": {
      script: () => {
        IDBFactory.prototype.open = () => ({}) as IDBOpenDBRequest;
      },
      recovers: false,
    },
    "a full store": { script: full, recovers: false, warm: true },
    "a damaged list": {
      device: change((raw) => ({ ...raw, text: String(raw["text"]).replace("Ledger", "Lodger") })),
      recovers: true,
    },
    "an older format": { device: change((raw) => ({ ...raw, format: 0 })), recovers: true },
    "an old copy": {
      device: change((raw) => ({ ...raw, used_at: Date.now() - 31 * 24 * 3600 * 1000 })),
      recovers: true,
    },
  };
  await inLanes(
    Object.fromEntries(
      Object.entries(trials).map(([name, trial], i) => [name, { trial, name, i }]),
    ),
    async ({ trial, i }) => {
      const w = await world(`Store ${String(i)}`, "Ledger", "Payroll");
      const dev = await start(w, "Ledger", ["dev", "bea", "cam"][i % 3]);
      const { device } = await closeKept(dev, w);
      await trial.device?.(device, w);
      const page = await dev.context.newPage();
      page.setDefaultTimeout(5000);
      if (trial.script) await page.addInitScript(trial.script);
      const failures = errors(page);
      const { count } = asks(page);
      const started = performance.now();
      await page.goto(w.link);
      await ready(page, "Payroll");
      const took = performance.now() - started;
      assert(took < 2500, `The page waited ${String(Math.round(took))} ms`);
      assert.deepEqual(await railOf(page), ["Ledger", "Payroll"]);
      assert.equal(count("blocks"), trial.warm ? 0 : 1);
      assert(!(await page.content()).includes("Lodger"));
      const { block } = await added(await edit(w.alex, w.here["Ledger"]!, { name: "Later" }));
      await ready(page, "Later");
      await setVisible(page, false);
      if (trial.recovers) await device.kept(idOf(w), block.version);
      else await delay(200);
      assert.deepEqual(failures, []);
      await page.close();
      await dev.context.close();
    },
  );

  await running.stop();
}

/** The instance goes back to an older database while the client is closed. */
export async function browserReopenRestored(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "reopen-restored");
  let server = running;
  const origin = await webOrigin("127.0.0.1", running.url);
  const enter = async () => (await signIn(server.url, instance_id, "alex")).enter("North");
  let north = await enter();
  const create = async (name: string) => (await added(await add(north, { ...sales, name }))).block;
  const kept = await create("Kept");
  const link = `${origin}/instances/${instance_id}/workspaces/${north.context.workspace_id}`;
  const dev = await visit(browser, link, "North", "dev", wide);
  const cam = await visit(browser, link, "North", "cam", wide);
  for (const { page } of [dev, cam]) await ready(page, "Kept");
  await server.stop();
  database.backUp();
  server = await launch(database, running.port);
  north = await enter();
  // Each of them has another window. It will have something to keep, and be offline.
  const others: Page[] = [];
  for (const { context } of [dev, cam]) {
    const other = await context.newPage();
    // It keeps nothing more until it is hidden: this is the time between two writes.
    await other.addInitScript(() => {
      const start = globalThis.setTimeout;
      const starting = (work: () => void, ms = 0) => (ms === 10000 ? 0 : start(work, ms));
      Object.assign(globalThis, { setTimeout: starting });
    });
    await other.goto(link);
    await ready(other, "Kept");
    others.push(other);
  }
  await delay(1500);
  // All of this is lost later, and all of it is on their devices.
  await added(await edit(north, kept, { name: "Renamed and lost" }));
  const lost = await create("Lost");
  await ready(dev.page, "Lost");
  await dev.tile("Lost").press("Enter");
  await dev.heading("Lost");
  const device = await deviceOf(dev.context, origin);
  await setVisible(dev.page, false);
  await device.kept(north.context.workspace_id, lost.version);
  await dev.page.close();
  // Cam's page hears of the restore while it is open.
  await ready(cam.page, "Lost");
  const cams = await deviceOf(cam.context, origin);
  await setVisible(cam.page, false);
  await cams.kept(north.context.workspace_id, lost.version);
  await setVisible(cam.page, true);
  for (const other of others) {
    await ready(other, "Lost");
    await other.route("**/api/**", (route) => route.abort());
  }

  await server.stop();
  database.restore();
  server = await launch(database, running.port);
  north = await enter();
  tell(north.context.workspace_id, (await read(north)) as Point, true);
  let block = (await read(north)).blocks[0]!;
  while (block.version <= lost.version + 2)
    block = (await added(await edit(north, block, { name: `Now ${String(block.version)}` }))).block;
  const ghosts = ["Lost", "Renamed and lost"];
  const back = await reopen(dev.context, link, /\/blocks\/changes$/);
  await back.held!.waitFor(1);
  await delay(300);
  lacks((await back.frames()).join("\n"), ghosts, "before the history was confirmed");
  await back.held!.release();
  await ready(back.page, block.name);
  assert.deepEqual(await railOf(back.page), [block.name]);
  await delay(300);
  lacks((await back.frames()).join("\n"), ghosts, "after the restore");
  // Whoever opens the workspace now never saw the other history.
  assert.equal(await back.page.getByText("was restored").count(), 0);
  assert.equal(back.count("blocks"), 1);
  await device.kept(north.context.workspace_id, block.version);
  lacks(await device.everything(), [...ghosts, lost.block_id], "on the device");
  // The other window cannot put back what it still shows.
  await setVisible(others[0]!, false);
  await delay(300);
  await device.kept(north.context.workspace_id, block.version);
  const now = cam.page.getByRole("button", { name: new RegExp(`^${block.name}, opens `) });
  await now.waitFor({ timeout: 15000 });
  await delay(300);
  await setVisible(cam.page, false);
  await cams.kept(north.context.workspace_id, block.version);
  await setVisible(others[1]!, false);
  await delay(300);
  await cams.kept(north.context.workspace_id, block.version);
  lacks(await cams.everything(), [...ghosts, lost.block_id], "on Cam’s device");
  await cam.context.close();
  // An address that serves another installation has nothing of this one.
  database.sql(`UPDATE installation SET id = gen_random_uuid()`);
  for (const page of [back.page, others[0]!])
    await leave({ page, context: { close: () => page.close() } });
  await server.stop();
  server = await launch(database, running.port);
  assert.equal((await device.found()).length, 1);
  const moved = await dev.context.newPage();
  await moved.goto(origin);
  await moved.getByText("This address now serves a different instance").waitFor();
  await delay(300);
  assert.deepEqual(await device.found(), []);
  await dev.context.close();
  await server.stop();
}

async function signInAs(page: Page, username: string) {
  const enter = page.getByRole("button", { name: "Sign in", exact: true });
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
  await enter.click();
}
