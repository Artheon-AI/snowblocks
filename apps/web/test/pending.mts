import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import type { Browser, Page, Route } from "playwright";

import { edit, remove } from "./block-edits.mts";
import {
  add,
  added,
  crm,
  reader,
  site,
  startOver,
  visit,
  type Change,
  type Place,
  type Visitor,
} from "./blocks.mts";
import { capture } from "./station.mts";
import { setVisible, webOrigin, workspacePassword } from "./support.mts";
import { expect, fits, seedTeam, signIn, touchable } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const wide = { width: 1200, height: 768 };
type Kind = "feed" | "list" | "edit" | "layout";
const paths: Record<Kind, RegExp> = {
  feed: /\/blocks\/changes$/,
  list: /\/blocks$/,
  edit: /\/blocks\/edit$/,
  layout: /\/layout$/,
};

/** The network between one page and the instance. A test decides what arrives, and when. */
export async function network(page: Page) {
  const held: Partial<Record<Kind, Route[]>> = {};
  for (const kind of Object.keys(paths) as Kind[])
    await page.route(paths[kind], (route) =>
      held[kind] ? void held[kind].push(route) : route.continue().catch(() => {}),
    );
  /** The oldest request of this kind that waits for an answer. */
  async function request(kind: Kind, within = 3000) {
    for (let waited = 0; ; waited += 10) {
      const route = held[kind]?.shift();
      // Requests that the page gave up meanwhile are of no use.
      if (route && !route.request().failure()) return route;
      if (waited >= within) return undefined;
      await delay(10);
    }
  }
  return {
    hold: (...kinds: Kind[]) => kinds.forEach((kind) => (held[kind] ??= [])),
    request,
    /** Take one edit from the page, and let the instance act on it or not. */
    async edit(act = true, kind: "edit" | "layout" = "edit") {
      const route = await request(kind);
      assert(route, `The page sent no ${kind}`);
      const body = route.request().postDataJSON() as { operation_id: string; version: number };
      const reply = act ? await route.fetch() : undefined;
      return {
        ...body,
        change: reply?.ok() ? ((await reply.json()) as Change) : undefined,
        answer: async () => {
          const late = reply ?? (await route.fetch());
          await route.fulfill({ response: late }).catch(() => {});
          return late.status();
        },
        lose: () => route.abort(),
      };
    },
    /** Answer the page's question for changes, whatever it asked for. */
    async deliver(change: Change) {
      const route = await request("feed", 150);
      const { position } = change;
      const { role } = (route?.request().postDataJSON() ?? {}) as { role?: string };
      const { mark } = change;
      await route?.fulfill({
        json: { after: position - 1, position, mark, role, changes: [change] },
      });
      return !!route;
    },
    /** From now on nothing is held, and what waited goes to the instance. */
    async open(...kinds: Kind[]) {
      for (const kind of kinds) {
        const waiting = held[kind] ?? [];
        delete held[kind];
        for (const route of waiting) await route.continue().catch(() => {});
      }
    },
    /** Hear of no change from now on. The request already waiting would still bring one. */
    async silence() {
      held.feed ??= [];
      await setVisible(page, false);
      await setVisible(page, true);
      const route = await request("feed");
      assert(route);
      held.feed.unshift(route);
    },
  };
}

/** One look at a block in one view. */
type Look = { name: string; icon: boolean; host: string | undefined };
type Frame = Record<string, Look>;
/**
 * Everything the page showed of a block from now on: after each change to the
 * document and in each painted frame. `names` are all it may have, by which the
 * rail finds it. The other views are for a page with no other block.
 */
async function watch(page: Page, names = ".") {
  await page.evaluate((names) => {
    const frames: Frame[] = [];
    const text = (at: Element | null | undefined) => at?.textContent ?? "";
    const icon = (at: Element | null | undefined) => !!at?.querySelector("span[data-c] svg");
    const note = () => {
      const frame: Frame = {};
      const tiles = document.querySelectorAll('nav button[aria-label$="outside Snowblocks"]');
      const tile = Array.from(tiles).find((at) =>
        new RegExp(`^(${names}).*, opens`).test(at.getAttribute("aria-label")!),
      );
      if (tile) {
        const [, name, host] = /^(.*), opens (.*) outside/.exec(tile.getAttribute("aria-label")!)!;
        frame.rail = { name: name!, host, icon: icon(tile) };
      }
      const address = document.querySelector("#sheet p.font-mono");
      if (address)
        frame.page = {
          name: text(address.previousElementSibling),
          host: new URL(text(address)).host,
          icon: icon(address.closest(".items-center")),
        };
      const tab = document.querySelector('[role="tab"][aria-selected="true"]');
      if (tab?.querySelector("[data-c]"))
        frame.tab = { name: tab.getAttribute("title")!, host: undefined, icon: icon(tab) };
      const card = document.querySelector('[aria-labelledby="recent"] li button');
      if (card) {
        const [name, where] = Array.from(card.querySelectorAll(":scope > span:last-child > span"));
        const host = text(where);
        frame.home = {
          name: text(name),
          host: host === "Saving…" ? undefined : host,
          icon: icon(card),
        };
      }
      const option = document.querySelector('[role="option"][id^="result-block-"]');
      if (option) {
        const [, name, host] = Array.from(option.querySelectorAll(":scope > span"));
        frame.search = { name: text(name), host: text(host), icon: icon(option) };
      }
      const last = frames.at(-1);
      if (JSON.stringify(frame) !== JSON.stringify(last)) frames.push(frame);
    };
    note();
    new MutationObserver(note).observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    const painted = () => (note(), requestAnimationFrame(painted));
    painted();
    Object.assign(window, { frames });
  }, names);
  return () => page.evaluate(() => (window as unknown as { frames: Frame[] }).frames);
}
const orders = <T,>(all: T[]): T[][] =>
  all.length
    ? all.flatMap((one) => orders(all.filter((x) => x !== one)).map((rest) => [one, ...rest]))
    : [[]];

/**
 * What a person sees of their own edits before they are known to be saved, while
 * a teammate edits the same blocks and answers come late, twice, in another
 * order or not at all.
 */
export async function browserPending(
  database: Postgres,
  browser: Browser,
  part: "cases" | "orders",
) {
  const read = reader(database);
  const { running, instance_id } = await seedTeam(database, `pending-${part}`);
  const origin = await webOrigin("127.0.0.1", running.url);
  const outside = await site();
  const owner = await signIn(running.url, instance_id, "alex");
  const north = await owner.enter("North");
  const south = await owner.enter("South");
  const address = ({ context }: Place) =>
    `${origin}/instances/${instance_id}/workspaces/${context.workspace_id}`;
  const linkTo = (place: Place, id: string) => `${address(place)}?page=block-${id}`;
  const create = async (name: string, place = north, more: object = {}) =>
    (await added(await add(place, { ...crm, name, ...more }))).block;
  const find = async (id: string, place = north) =>
    (await read(place)).blocks.find((b) => b.block_id === id);
  /** A teammate saves something, wherever the block is now. */
  const teammate = async (id: string, set: object, place = north) =>
    added(await edit(place, (await find(id, place))!, set));
  const membership = (username: string, change: string) =>
    database.sql(`${change} memberships m ${change === "DELETE FROM" ? "USING" : "SET role='viewer' FROM"}
      accounts a, workspaces w WHERE a.id=m.account_id AND w.id=m.workspace_id
      AND w.name='North' AND a.username='${username}'`);

  let arriving: Promise<unknown> = Promise.resolve();
  async function start(
    link: string,
    heading: string,
    { workspace = "North", username = "dev", viewport = wide, dark = false } = {},
  ) {
    // One at a time, because the instance limits how many it checks at once.
    const arrival = arriving.then(() => visit(browser, link, workspace, username, viewport, dark));
    arriving = arrival.catch(() => {});
    const visitor = await arrival;
    const { page, button } = visitor;
    await visitor.heading(heading);
    const form = page.getByRole("dialog", { name: "Edit block" });
    const name = page.getByLabel("Name", { exact: true });
    return {
      ...visitor,
      form,
      name,
      net: await network(page),
      icon: (label: string) =>
        page.getByRole("radio", { name: label, exact: true }).check({ force: true }),
      notice: page.getByRole("region", { name: /^Changes to / }),
      /** Also behind an open window, where no screen reader finds them. */
      notices: page.locator("[data-notices] section"),
      progress: page.locator("#sheet").getByText(/^(Saving…|Not confirmed)$/),
      open: async () => {
        await form.waitFor({ state: "hidden" });
        // The keyboard goes back to the page a moment after a window closes.
        await delay(100);
        await button("Edit").press("Enter");
        await form.waitFor();
      },
      /** Save and leave the form without waiting for an answer. */
      sendOff: async () => {
        await form.getByRole("button", { name: "Save" }).press("Enter");
        await form.getByRole("button", { name: "Saving…" }).waitFor();
        await page.keyboard.press("Escape");
        await form.waitFor({ state: "hidden" });
      },
      focused: (what: ReturnType<Page["locator"]>) => what.and(page.locator(":focus")).waitFor(),
    };
  }

  /**
   * Dev picks an icon. A teammate moved the block just before that commits and
   * renames it just after. The two changes, Dev's own and the reply to it reach
   * Dev in every order. Nothing Dev has seen ever goes back.
   */
  async function deliveries(layout: "page" | "home", part: number) {
    // The orders need the positions of a workspace for themselves.
    const workspace = `Orders ${layout} ${String(part)}`;
    database.sql(`WITH w AS (INSERT INTO workspaces (name, created_by, creation_id, first_setup)
        SELECT '${workspace}', id, gen_random_uuid()::text, false FROM accounts WHERE username='dev'
        RETURNING id, created_by)
      INSERT INTO memberships (workspace_id, account_id, role)
      SELECT id, created_by, 'owner' FROM w`);
    const place = await (await signIn(running.url, instance_id, "dev")).enter(workspace);
    const start0 = await create("Start", place);
    const dev = await start(linkTo(place, start0.block_id), "Start", {
      workspace,
    });
    const { page, net } = dev;
    await expect(await remove(place, start0), 200);
    type Message = "remote" | "mine" | "later" | "ack";
    const messages: Message[] = ["remote", "mine", "later", "ack"];
    const runs: Message[][] = [
      ...orders(messages),
      ["remote", "remote", "mine", "mine", "later", "later", "ack"],
      ["ack", "remote", "remote", "mine", "mine", "later"],
      ["remote", "mine", "later", "ack", "mine"],
    ];
    for (const order of runs.filter((_, i) => i % 2 === part)) {
      const block = await create("CRM", place, { destination: "https://old.example/" });
      const { block_id } = block;
      await dev.tile("CRM").press("Enter");
      await dev.heading("CRM");
      await dev.open();
      await dev.icon("Contacts");
      net.hold("edit");
      await net.silence();
      const remote = await teammate(block_id, { destination: "https://new.example/" }, place);
      const frames = await watch(page);
      await dev.sendOff();
      const sent = await net.edit();
      const mine = sent.change;
      assert(mine && "block" in mine);
      const later = await teammate(block_id, { name: "Sales CRM" }, place);
      if (layout === "home") {
        await dev.button("Home").press("Enter");
        await page.getByRole("region", { name: "Recently visited" }).getByText("CRM").waitFor();
      }
      await delay(100);
      await page.keyboard.press("Control+k");
      await page.getByRole("option", { name: /^CRM/ }).waitFor();
      net.hold("list");

      const changes = { remote, mine, later };
      const blocks = [block, remote.block, mine.block, later.block];
      let known = 0;
      let answered = false;
      let seen = false;
      let listening = true;
      for (const message of order) {
        if (message === "ack") {
          await sent.answer();
          answered = true;
        } else {
          const change = changes[message];
          const step = change.position - block.version;
          const heard = await net.deliver(change);
          assert.equal(heard, listening, "The page listened when it should not, or the reverse");
          // After a change it cannot place, the page waits for a list.
          if (heard && step > known + 1) listening = false;
          else if (heard) known = Math.max(known, step);
          seen ||= known >= 2;
        }
        const newest = blocks[Math.max(known, answered ? 2 : 0)]!;
        const saving = !answered && !seen;
        const label = `${layout}, ${order.join(" ")}, at ${message}`;
        await page
          .waitForFunction(
            ([want, host, pending]) =>
              document
                .querySelector('nav button[aria-label$="outside Snowblocks"]')
                ?.getAttribute("aria-label") === `${want}, opens ${host} outside Snowblocks` &&
              !!document.querySelector("nav [data-progress]") === pending,
            [newest.name, new URL(newest.destination).host, saving] as const,
            { polling: "raf", timeout: 2000 },
          )
          .catch(() => assert.fail(`Not what is saved with the pending icon: ${label}`));
      }
      // Whatever was missed comes with one list.
      await net.open("list", "feed", "edit");
      await page.getByRole("option", { name: /^Sales CRM/ }).waitFor();
      const all = await frames();
      const label = `${layout}, ${order.join(" ")}`;
      const views =
        layout === "home" ? ["rail", "home", "search"] : ["rail", "page", "tab", "search"];
      const last = all.at(-1)!;
      assert.deepEqual(Object.keys(last).toSorted(), views.toSorted(), label);
      const chosen = all.findIndex((frame) => frame.rail?.icon);
      assert(chosen >= 0);
      for (const [i, frame] of all.entries()) {
        const looks = Object.entries(frame);
        const { name, icon } = frame.rail!;
        const hosts = new Set(looks.flatMap(([, look]) => look.host ?? []));
        // Every view says the same in every frame.
        for (const [view, look] of looks)
          assert.deepEqual([look.name, look.icon], [name, icon], `${view} differs: ${label}`);
        assert.equal(hosts.size, 1, `The views lead to different places: ${label}`);
        if (i > chosen) assert(icon, `The icon went away: ${label}`);
        const before = all[i - 1]?.rail;
        if (before?.name === "Sales CRM") assert.equal(name, "Sales CRM", `Name undone: ${label}`);
        if (before?.host === "new.example")
          assert.equal(frame.rail!.host, "new.example", `Address undone: ${label}`);
      }
      const now = (await find(block_id, place))!;
      assert.deepEqual([now.name, now.glyph], ["Sales CRM", "contacts"]);
      assert.equal(last.rail!.host, "new.example");
      await page.keyboard.press("Escape");
      await expect(await remove(place, now), 200);
      await dev.tile("Sales CRM").waitFor({ state: "detached" });
    }
    return dev;
  }

  const cases: Record<string, () => Promise<Visitor>> = {
    // Dev renames twice before the first answer. The second waits for the first
    // and does not compete with it.
    "two quick edits": async () => {
      const { block_id } = await create("Quick");
      const dev = await start(linkTo(north, block_id), "Quick");
      const { net, page } = dev;
      net.hold("edit");
      await net.silence();
      await dev.open();
      await dev.name.fill("Quick one");
      await dev.sendOff();
      const first = await net.edit();
      await dev.heading("Quick one");
      await dev.open();
      assert.equal(await dev.name.inputValue(), "Quick one");
      await dev.name.fill("Quick two");
      const frames = await watch(page, "Quick");
      await dev.sendOff();
      await dev.heading("Quick two");
      assert.equal(await net.request("edit", 300), undefined, "The second edit did not wait");
      await first.answer();
      const second = await net.edit();
      assert.equal(second.version, first.change!.position);
      assert(second.change, "The second edit was refused");
      await second.answer();
      await dev.progress.waitFor({ state: "detached" });
      await net.open("feed", "edit");
      await delay(200);
      assert.equal((await find(block_id))!.name, "Quick two");
      const names = [...new Set((await frames()).map((frame) => frame.rail!.name))];
      assert.deepEqual(names, ["Quick one", "Quick two"]);
      assert.equal(await dev.notice.count(), 0);
      return dev;
    },
    // Between them a teammate changes the colour that Dev's second edit is about.
    // Dev never saw that, so it is not overwritten.
    "a change between two edits": async () => {
      const { block_id } = await create("Between");
      const dev = await start(linkTo(north, block_id), "Between");
      const { net, page } = dev;
      net.hold("edit");
      await net.silence();
      await dev.open();
      await dev.name.fill("Between us");
      await dev.sendOff();
      const waiting = await net.edit(false);
      await dev.open();
      await dev.icon("Pink");
      await dev.sendOff();
      await teammate(block_id, { paint: "red" });
      assert.equal(await waiting.answer(), 200);
      await dev.notice.getByText("Your changes to Between us were not saved").waitFor();
      assert.equal(await net.request("edit", 200), undefined, "The page sent what cannot be saved");
      await dev.button("Review").press("Enter");
      await page.locator('[data-conflict="paint"]').getByText("Red").waitFor();
      assert(await page.getByRole("radio", { name: "Pink" }).isChecked());
      await dev.button("Keep my colour").press("Enter");
      await net.open("feed", "edit");
      await dev.form.getByRole("button", { name: "Save" }).press("Enter");
      await dev.form.waitFor({ state: "hidden" });
      const now = (await find(block_id))!;
      assert.deepEqual([now.name, now.paint], ["Between us", "pink"]);
      assert.equal(await dev.notice.count(), 0);
      return dev;
    },
    // The first edit is refused while Dev is in the form of the second one. What the first
    // one would have made of the name was never anybody else's.
    "refused under a second form": async () => {
      const block = await create("Under");
      const dev = await start(linkTo(north, block.block_id), "Under");
      const { net, page } = dev;
      net.hold("edit");
      await dev.open();
      await dev.name.fill("Under one");
      await dev.sendOff();
      const first = await net.request("edit");
      await dev.open();
      await dev.name.fill("Under two");
      await first!.fulfill({ status: 422, json: { error: "invalid_name" } });
      // The rail, which is behind the form.
      await page.locator('nav [aria-label^="Under, opens"]').waitFor();
      await delay(200);
      assert.equal(await dev.form.getByText("while you were editing").count(), 0);
      assert.equal(await dev.name.inputValue(), "Under two");
      await net.open("edit");
      await dev.form.getByRole("button", { name: "Save" }).press("Enter");
      await dev.form.waitFor({ state: "hidden" });
      await dev.heading("Under two");
      return dev;
    },
    // A teammate was faster, and Dev has already closed the form.
    "refused after the form closed": async () => {
      const { block_id } = await create("Contested");
      const dev = await start(linkTo(north, block_id), "Contested");
      const { net, page } = dev;
      net.hold("edit");
      await net.silence();
      await dev.open();
      await dev.name.fill("Dev’s name");
      await dev.sendOff();
      await dev.heading("Dev’s name");
      const sent = await net.edit(false);
      await dev.button("Home").press("Enter");
      await dev.heading("Welcome back, dev");
      await teammate(block_id, { name: "Faster" });
      const frames = await watch(page, "Contested|Dev’s name|Faster");
      assert.equal(await sent.answer(), 409);
      await dev.notice.getByText("Your changes to Faster were not saved").waitFor();
      await dev.tile("Faster").waitFor();
      assert.equal(await page.getByText("Dev’s name").count(), 0, "A refused name is on screen");
      // It never comes back once it is gone.
      const names = (await frames()).map((frame) => frame.rail!.name);
      assert.equal(
        names.lastIndexOf("Dev’s name") + 1,
        names.findIndex((n) => n !== "Dev’s name"),
      );
      await capture(page, "pending-refused");
      await dev.button("Review").press("Enter");
      await page.locator('[data-conflict="name"]').getByText("Faster").waitFor();
      assert.equal(await dev.name.inputValue(), "Dev’s name");
      await capture(page, "pending-conflict");
      await dev.button("Keep my name").press("Enter");
      await net.open("feed", "edit");
      await dev.name.press("Enter");
      await dev.form.waitFor({ state: "hidden" });
      await dev.tile("Dev’s name").waitFor();
      assert.equal((await find(block_id))!.name, "Dev’s name");
      assert.equal(await dev.notice.count(), 0);
      // The button that opened the form is gone. The keyboard is still on the page.
      await dev.focused(page.locator("#sheet *"));

      // Giving up is a choice as well.
      net.hold("edit");
      await net.silence();
      await dev.tile("Dev’s name").press("Enter");
      await dev.open();
      await dev.name.fill("Again");
      await dev.sendOff();
      const again = await net.edit(false);
      await teammate(block_id, { name: "Faster again" });
      await again.answer();
      await dev.button("Discard").press("Enter");
      await dev.notice.waitFor({ state: "detached" });
      await dev.heading("Faster again");
      await dev.focused(page.locator("#sheet"));
      return dev;
    },
    // The reply never comes. What the feed or a list says settles it.
    "a lost reply": async () => {
      const { block_id } = await create("Lost");
      const dev = await start(linkTo(north, block_id), "Lost");
      const { net, page } = dev;
      const unconfirmed = dev.notice.getByText(/^Could not confirm your changes to/);
      const save = async (name: string) => {
        net.hold("edit");
        await net.silence();
        await dev.open();
        await dev.name.fill(name);
        await dev.sendOff();
      };
      await save("Lost once");
      let sent = await net.edit();
      await sent.lose();
      await unconfirmed.waitFor();
      await dev.heading("Lost once");
      await dev.progress.getByText("Not confirmed").waitFor();
      await capture(page, "pending-unconfirmed");
      await net.deliver(sent.change!);
      await dev.notice.waitFor({ state: "detached" });
      await dev.progress.waitFor({ state: "detached" });
      await dev.heading("Lost once");
      await net.open("feed", "edit");

      // The page hears of the change once it can follow again.
      await save("Lost twice");
      sent = await net.edit();
      await sent.lose();
      await unconfirmed.waitFor();
      await net.open("feed", "edit");
      await dev.notice.waitFor({ state: "detached" });
      await dev.heading("Lost twice");

      // It never arrived. Trying again repeats it, once more without an answer.
      await save("Lost thrice");
      const never = await net.edit(false);
      await never.lose();
      await unconfirmed.waitFor();
      assert.equal((await find(block_id))!.name, "Lost twice");
      await dev.button("Try again").press("Enter");
      const second = await net.edit(false);
      await dev.focused(dev.button("Trying again…"));
      await second.lose();
      await dev.focused(dev.button("Try again"));
      await dev.button("Try again").press("Enter");
      const third = await net.edit();
      assert.deepEqual(
        [second.operation_id, third.operation_id, third.version],
        [never.operation_id, never.operation_id, never.version],
      );
      await third.answer();
      await dev.notice.waitFor({ state: "detached" });
      await dev.focused(page.locator("#sheet"));
      assert.equal((await find(block_id))!.name, "Lost thrice");

      // A teammate renames it while nobody knows about Dev's. Theirs is newer and shows.
      await net.open("feed", "edit");
      await save("Lost again");
      sent = await net.edit();
      const newer = await teammate(block_id, { name: "Theirs" });
      await sent.lose();
      await unconfirmed.waitFor();
      await (await net.request("feed"))!.fulfill(startOver);
      await dev.heading("Theirs");
      await unconfirmed.waitFor();
      await dev.button("Try again").press("Enter");
      await (await net.edit()).answer();
      await dev.notice.waitFor({ state: "detached" });
      await dev.heading("Theirs");
      assert.deepEqual(await find(block_id), newer.block);
      return dev;
    },
    // Nobody is sent to an address before it is saved. Nothing on the page moves.
    "an unsaved address": async () => {
      const { block_id } = await create("Moved", north, { destination: outside.url + "old" });
      const dev = await start(linkTo(north, block_id), "Moved");
      const { net, page } = dev;
      const link = page.getByRole("link", { name: "Open Moved" });
      const places = () =>
        Promise.all(
          [page.getByRole("heading", { name: "Moved" }), link, dev.button("Edit")].map((what) =>
            what.boundingBox(),
          ),
        );
      const before = await places();
      net.hold("edit");
      await dev.open();
      await page.getByLabel("Web address").fill(outside.url + "new");
      await dev.sendOff();
      await dev.says(outside.url + "new");
      await dev.says("This address is not saved yet. You can open it as soon as it is.");
      assert.equal(await link.getAttribute("href"), null);
      assert.equal(await link.getAttribute("aria-disabled"), "true");
      await dev.progress.getByText("Saving…").waitFor();
      await page.getByText("Saving your changes to Moved…").waitFor({ state: "attached" });
      assert.deepEqual(await places(), before, "Something moved while saving");
      await capture(page, "pending-address");
      await link.focus();
      await link.press("Enter");
      await link.click({ force: true });
      await delay(200);
      assert.equal(dev.context.pages().length, 1);
      assert.deepEqual(outside.visits, []);
      await (await net.edit()).answer();
      await dev.progress.waitFor({ state: "detached" });
      assert.equal(await link.getAttribute("href"), outside.url + "new");
      await dev.focused(link);
      assert.deepEqual(await places(), before, "Something moved once it was saved");
      return dev;
    },
    // What the instance would never save shows in no view. A removal waits for the
    // edit before it, because until then nobody knows what would be removed.
    "refused input and a removal": async () => {
      const { block_id } = await create("Strict");
      const dev = await start(linkTo(north, block_id), "Strict");
      const { net, page } = dev;
      net.hold("edit");
      await dev.open();
      await dev.name.fill("Not shown");
      await page.getByLabel("Web address").fill("ftp://files.example/");
      const frames = await watch(page, "Strict|Not shown");
      await dev.sendOff();
      const invalid = await net.edit(false);
      await delay(100);
      assert.equal(await invalid.answer(), 422);
      await dev.notice.getByText("What you typed is still here.").waitFor();
      assert((await frames()).every((frame) => frame.rail!.name === "Strict"));
      await dev.button("Review").press("Enter");
      await page.getByLabel("Web address").and(page.locator('[aria-invalid="true"]')).waitFor();
      assert.equal(await dev.name.inputValue(), "Not shown");
      await dev.button("Cancel").press("Enter");
      await dev.form.waitFor({ state: "hidden" });

      await dev.open();
      await dev.name.fill("Stricter");
      await dev.sendOff();
      const sent = await net.edit(false);
      await dev.button("Remove").press("Enter");
      const question = page.getByRole("alertdialog");
      // It names what is saved, not what Dev hopes for.
      await question.getByRole("heading", { name: "Remove Strict from North?" }).waitFor();
      await question.getByText("Your changes to it are still being saved.").waitFor();
      const sure = question.getByRole("button", { name: "Remove" });
      await sure.focus();
      await sure.press("Enter");
      assert.equal(await sure.getAttribute("aria-disabled"), "true");
      await sent.answer();
      await question.getByText("still being saved").waitFor({ state: "detached" });
      await question.getByRole("heading", { name: "Remove Stricter from North?" }).waitFor();
      assert.equal((await find(block_id))!.name, "Stricter");
      await sure.press("Enter");
      await dev.heading("Welcome back, dev");
      assert.equal(await find(block_id), undefined);
      return dev;
    },
    // A teammate removes the block after Dev's edit is saved. The late reply does
    // not bring it back.
    "removed meanwhile": async () => {
      const { block_id } = await create("Doomed");
      const dev = await start(linkTo(north, block_id), "Doomed");
      const { net, page } = dev;
      net.hold("edit");
      await dev.open();
      await dev.name.fill("Doomed too");
      await dev.sendOff();
      const sent = await net.edit(false);
      await expect(await remove(north, (await find(block_id))!), 200);
      await dev.heading("Block unavailable");
      assert.equal(await sent.answer(), 404);
      await dev.notice.getByText("You can still copy your changes.").waitFor();
      await dev.button("Review").press("Enter");
      await dev.says("You can still copy your changes.");
      assert.equal(await dev.name.inputValue(), "Doomed too");
      await dev.button("Close").press("Enter");
      await dev.notice.waitFor({ state: "detached" });

      const second = await create("Doomed");
      await page.goto(linkTo(north, second.block_id));
      await dev.heading("Doomed");
      await dev.open();
      await dev.name.fill("Doomed again");
      await dev.sendOff();
      const saved = await net.edit();
      await expect(await remove(north, (await find(second.block_id))!), 200);
      await dev.heading("Block unavailable");
      const frames = await watch(page, "Doomed");
      await saved.answer();
      await delay(200);
      assert((await frames()).every((frame) => !frame.rail));
      assert.equal(await dev.notice.count(), 0);

      // Nobody knows whether this one was saved, and with the block gone nobody needs
      // to. What Dev typed can still be copied.
      const third = await create("Doomed");
      await page.goto(linkTo(north, third.block_id));
      await dev.heading("Doomed");
      await dev.open();
      await dev.name.fill("Doomed for good");
      await dev.sendOff();
      await (await net.edit(false)).lose();
      await dev.notice.getByText(/^Could not confirm/).waitFor();
      await expect(await remove(north, (await find(third.block_id))!), 200);
      await dev.heading("Block unavailable");
      await dev.notice.getByText("You can still copy your changes.").waitFor();
      assert.equal(await dev.notice.getByText(/Could not confirm/).count(), 0);
      await dev.button("Review").press("Enter");
      assert.equal(await dev.name.inputValue(), "Doomed for good");
      await dev.button("Close").press("Enter");
      await dev.notice.waitFor({ state: "detached" });
      return dev;
    },
    // Dev is in South when an edit in North is refused, and learns it on return.
    "another workspace": async () => {
      const { block_id } = await create("Elsewhere");
      const dev = await start(linkTo(north, block_id), "Elsewhere", { username: "alex" });
      const { net, page } = dev;
      const go = (to: string) =>
        page.evaluate((url) => {
          history.pushState(null, "", url);
          window.dispatchEvent(new PopStateEvent("popstate"));
        }, to);
      net.hold("edit");
      await dev.open();
      await dev.name.fill("Written in North");
      await dev.sendOff();
      const sent = await net.edit(false);
      await teammate(block_id, { name: "Elsewhere too" });
      await go(address(south));
      await dev.heading("South");
      await sent.answer();
      await delay(200);
      assert.equal(await dev.notice.count(), 0, "North's edit shows in South");
      assert(!(await page.content()).includes("Written in North"));
      await go(linkTo(north, block_id));
      await dev.heading("Elsewhere too");
      await dev.notice.getByText("Your changes to Elsewhere too were not saved").waitFor();
      await dev.button("Review").press("Enter");
      assert.equal(await dev.name.inputValue(), "Written in North");
      return dev;
    },
    // A teammate was faster, but what they saved has not arrived. Until it does the form
    // cannot say that the edit was refused, so closing it gives nothing up.
    "closed before the refusal shows": async () => {
      const { block_id } = await create("Hasty");
      const dev = await start(linkTo(north, block_id), "Hasty");
      const { net, page } = dev;
      net.hold("edit");
      await net.silence();
      await dev.open();
      await dev.name.fill("Long considered name");
      await teammate(block_id, { name: "Hastier" });
      net.hold("list");
      await dev.form.getByRole("button", { name: "Save" }).press("Enter");
      assert.equal(await (await net.edit(false)).answer(), 409);
      await delay(200);
      await dev.form.getByRole("button", { name: "Saving…" }).waitFor();
      await page.keyboard.press("Escape");
      await dev.form.waitFor({ state: "hidden" });
      await net.open("list");
      await dev.notice.getByText("Your changes to Hastier were not saved").waitFor();
      await dev.button("Review").press("Enter");
      assert.equal(await dev.name.inputValue(), "Long considered name");
      // Now the form says so. Closing it gives the edit up.
      await page.locator('[data-conflict="name"]').getByText("Hastier").waitFor();
      await page.keyboard.press("Escape");
      await dev.form.waitFor({ state: "hidden" });
      await delay(200);
      assert.equal(await dev.notices.count(), 0);
      return dev;
    },
    // Nobody knows about the first of two edits. The form of the second says so and can
    // ask again. Giving up the first does not hold up the second either.
    "behind an unanswered edit": async () => {
      const { block_id } = await create("Queue");
      const dev = await start(linkTo(north, block_id), "Queue");
      const { net, page } = dev;
      const submit = dev.form.getByRole("button", { name: "Save" });
      const again = dev.form.getByRole("button", { name: "Try again" });
      net.hold("edit");
      await net.silence();
      await dev.open();
      await dev.name.fill("Queue one");
      await dev.sendOff();
      const first = await net.edit(false);
      await dev.open();
      await dev.name.fill("Queue two");
      await submit.press("Enter");
      await dev.form.getByRole("button", { name: "Saving…" }).waitFor();
      await first.lose();
      await dev.form
        .getByRole("alert")
        .getByText(/your earlier changes to this block/)
        .waitFor();
      await capture(page, "pending-behind");
      await page.setViewportSize({ width: 320, height: 568 });
      await page.emulateMedia({ colorScheme: "dark" });
      await fits(page);
      await capture(page, "pending-behind-320");
      await page.setViewportSize({ width: 1200, height: 768 });
      // With the keyboard, from where it was left.
      await dev.focused(again);
      await page.keyboard.press("Enter");
      const repeated = await net.edit();
      assert.equal(repeated.operation_id, first.operation_id);
      await repeated.answer();
      await (await net.edit()).answer();
      await dev.form.waitFor({ state: "hidden" });
      assert.equal((await find(block_id))!.name, "Queue two");
      assert.equal(await dev.notices.count(), 0);

      // The first never arrives, or it was saved after all. Dev stops asking either way.
      for (const saved of [false, true]) {
        await dev.open();
        await dev.name.fill("Given up");
        await dev.sendOff();
        const lost = await net.edit(saved);
        await dev.open();
        const last = saved ? "Queue four" : "Queue three";
        await dev.name.fill(last);
        await dev.sendOff();
        await lost.lose();
        await dev.button("Dismiss").press("Enter");
        let sent = await net.edit();
        if (saved) {
          assert.equal(sent.change, undefined, "Nothing was in the way");
          await sent.answer();
          sent = await net.edit();
        }
        await sent.answer();
        await dev.progress.waitFor({ state: "detached" });
        await dev.heading(last);
        await delay(200);
        assert.equal(await dev.notices.count(), 0, "Someone else is blamed");
        assert.equal((await find(block_id))!.name, last);
      }
      return dev;
    },
    // Dev returns to a refused edit while a second one is unanswered, and then while a
    // second one is refused as well. The form and the notices never tell two stories.
    "two edits in question": async () => {
      const { block_id } = await create("Double");
      const dev = await start(linkTo(north, block_id), "Double");
      const { net, page } = dev;
      net.hold("edit");
      /** A name that a teammate was faster with, and an icon that is on its way. */
      const two = async (theirs: string) => {
        await net.silence();
        await dev.open();
        await dev.name.fill("Dev’s double");
        await dev.sendOff();
        const refused = await net.edit(false);
        await dev.open();
        await dev.icon("Contacts");
        await dev.sendOff();
        await teammate(block_id, { name: theirs, glyph: "globe" });
        await teammate(block_id, { glyph: null });
        assert.equal(await refused.answer(), 409);
        await dev.notice.getByText(/were not saved/).waitFor();
        return net.edit(false);
      };
      let second = await two("Theirs");
      await second.lose();
      await dev.notice.getByText(/^Could not confirm/).waitFor();
      await dev.button("Review").press("Enter");
      await dev.button("Keep my name").press("Enter");
      await dev.name.press("Enter");
      // Saving also asks again about the edit in front.
      const repeated = await net.edit();
      assert.equal(repeated.operation_id, second.operation_id);
      await dev.form.getByRole("button", { name: "Saving…" }).waitFor();
      await repeated.answer();
      await (await net.edit()).answer();
      await dev.form.waitFor({ state: "hidden" });
      assert.equal(await dev.notices.count(), 0);
      const { name, glyph } = (await find(block_id))!;
      assert.deepEqual([name, glyph], ["Dev’s double", "contacts"]);

      await teammate(block_id, { name: "Double", glyph: null });
      await net.open("feed");
      await dev.heading("Double");
      second = await two("Theirs again");
      await dev.button("Review").press("Enter");
      const conflict = (field: string) => page.locator(`[data-conflict="${field}"]`);
      await conflict("name").waitFor();
      await teammate(block_id, { glyph: "mail" });
      assert.equal(await second.answer(), 409);
      await conflict("glyph").getByText("Mail").waitFor();
      await delay(200);
      assert.equal(await dev.notices.count(), 0, "A notice repeats what the form says");
      await dev.button("Use saved name").press("Enter");
      await dev.button("Use saved icon").press("Enter");
      await dev.form.getByRole("button", { name: "Save" }).press("Enter");
      await dev.form.waitFor({ state: "hidden" });
      await delay(200);
      assert.equal(await dev.notices.count(), 0, "What Dev gave up came back");
      assert.equal(await net.request("edit", 200), undefined);
      return dev;
    },
    // Dev removes a block while nobody knows about the last edit to it. The question
    // names what is saved, and that edit is settled first.
    "a removal after an unanswered edit": async () => {
      const { block_id } = await create("Certain");
      const dev = await start(linkTo(north, block_id), "Certain");
      const { net, page } = dev;
      net.hold("edit");
      await net.silence();
      await dev.open();
      await dev.name.fill("Uncertain");
      await page.getByLabel("Web address").fill("uncertain.example");
      await dev.sendOff();
      const lost = await net.edit();
      await lost.lose();
      await dev.notice.waitFor();
      await dev.button("Remove").press("Enter");
      const question = page.getByRole("alertdialog");
      await question.getByRole("heading", { name: "Remove Certain from North?" }).waitFor();
      await question.getByText(/Could not confirm your last changes to it/).waitFor();
      assert(!(await question.innerText()).toLowerCase().includes("uncertain"));
      const sure = question.getByRole("button", { name: "Remove", exact: true });
      assert.equal(await sure.getAttribute("aria-disabled"), "true");
      await capture(page, "remove-unsettled");
      await page.setViewportSize({ width: 320, height: 568 });
      await page.emulateMedia({ colorScheme: "dark" });
      await fits(page);
      await capture(page, "remove-unsettled-320");
      await page.setViewportSize({ width: 1200, height: 768 });
      await question.getByRole("button", { name: "Try changes again" }).press("Enter");
      const repeated = await net.edit();
      assert.equal(repeated.operation_id, lost.operation_id);
      await question.getByText("still being saved").waitFor();
      // The button that had the keyboard is gone. The question still has it.
      await dev.focused(question.or(question.locator("*")));
      await repeated.answer();
      await question.getByRole("heading", { name: "Remove Uncertain from North?" }).waitFor();
      assert.equal(await question.getByText(/changed/).count(), 0, "Someone else is blamed");
      await sure.press("Enter");
      await dev.heading("Welcome back, dev");
      await delay(200);
      assert.equal(await dev.notices.count(), 0);
      assert.equal(await find(block_id), undefined);
      return dev;
    },
    // A notice for one block never lies over a window about something else, and is still
    // there afterwards.
    "windows over a notice": async () => {
      let last: Awaited<ReturnType<typeof start>> | undefined;
      for (const [width, height, dark] of [
        [320, 568, true],
        [430, 800, false],
        [1200, 768, false],
      ] as const) {
        await last?.context.close();
        const one = await create("Noticed");
        await create(`Windowed ${String(width)}`);
        const dev = (last = await start(linkTo(north, one.block_id), "Noticed", {
          viewport: { width, height },
          dark,
        }));
        const { net, page } = dev;
        net.hold("edit");
        await dev.open();
        await dev.name.fill("Noticed too");
        await dev.sendOff();
        await (await net.edit(false)).lose();
        await dev.notice.waitFor();
        await dev.menu();
        await dev.tile(`Windowed ${String(width)}`).press("Enter");
        await dev.heading(`Windowed ${String(width)}`);
        const search = page.getByRole("button", { name: /^Search/ }).filter({ visible: true });
        for (const [what, open] of [
          ["edit", () => dev.button("Edit").press("Enter")],
          ["remove", () => dev.button("Remove").press("Enter")],
          ["settings", () => page.keyboard.press("Control+,")],
          ["search", () => search.first().press("Enter")],
        ] as const) {
          await delay(100);
          await open();
          const window = page.getByRole(what === "remove" ? "alertdialog" : "dialog");
          await window.waitFor();
          if (what === "settings") await page.getByText("This device", { exact: true }).waitFor();
          const buttons = await window.locator("button:visible").all();
          assert(buttons.length || what === "search");
          for (const button of buttons) {
            await button.scrollIntoViewIfNeeded();
            const over = await button.evaluate((el) => {
              const { x, y, width, height } = el.getBoundingClientRect();
              const top = document.elementFromPoint(x + width / 2, y + height / 2);
              return top?.closest("[data-notices]") ? "a notice" : el.contains(top) || !!top;
            });
            assert.notEqual(over, "a notice", `${what} at ${String(width)}`);
          }
          // Nor over the rest of the window.
          const covered = await window.evaluate((el) => {
            const at = el.getBoundingClientRect();
            const notice = document.querySelector("[data-notices] section")!;
            const { x, y, width, height } = notice.getBoundingClientRect();
            const top = document.elementFromPoint(x + width / 2, y + height / 2);
            return [!!top?.closest("[data-notices]"), at.width > 0];
          });
          assert.deepEqual(covered, [false, true], `A notice over ${what} at ${String(width)}`);
          await capture(page, `notice-${what}-${String(width)}`);
          await page.keyboard.press("Escape");
          await window.waitFor({ state: "hidden" });
        }
        await dev.notice.getByText("Could not confirm your changes to Noticed too").waitFor();
        await dev.button("Try again").click({ trial: true });
      }
      return last!;
    },
    // Dev signs out while an answer is on its way, and Alex signs in at the same
    // browser. The answer was for Dev. It ends neither Alex's session nor their form.
    "an answer for someone else": async () => {
      const { block_id } = await create("Handover");
      const dev = await start(linkTo(north, block_id), "Handover");
      const { net, page } = dev;
      net.hold("edit");
      await dev.open();
      await dev.name.fill("Written by Dev");
      await dev.sendOff();
      const sent = await net.request("edit");
      const switchTo = async (username: string) => {
        await page.getByRole("button", { name: "Sign out this device" }).press("Enter");
        await dev.button("Sign in").click();
        await page.getByLabel("Username").fill(username);
        await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
        await dev.button("Sign in").click();
        await dev.heading("Handover");
      };
      const typed = async () => {
        await dev.open();
        await dev.name.fill("Typed by the next person");
      };
      const kept = async () => {
        await delay(300);
        assert.equal(await dev.name.inputValue({ timeout: 100 }), "Typed by the next person");
        await page.keyboard.press("Escape");
        await dev.form.waitFor({ state: "hidden" });
      };
      const late = { status: 401, json: { error: "unauthorized" } };
      await delay(100);
      await page.keyboard.press("Control+,");
      await switchTo("alex");
      await typed();
      await sent!.fulfill(late);
      await kept();

      // The same for a change to the team.
      let change: Route | undefined;
      await page.route("**/members/role", (route) => void (change = route));
      await delay(100);
      await page.keyboard.press("Control+,");
      await dev.button("Workspace").press("Enter");
      await page.getByRole("combobox", { name: "Role of cam" }).press("Enter");
      await page.getByRole("option", { name: "Viewer" }).press("Enter");
      await page.getByRole("combobox", { name: "Role of cam" }).getByText("Saving…").waitFor();
      await dev.button("You").press("Enter");
      await switchTo("dev");
      await typed();
      await change!.fulfill(late);
      await kept();
      return dev;
    },
    phones: async () => {
      const long = "Quarterly".repeat(6) + " customer relationship review";
      for (const [width, height, dark] of [
        [430, 800, false],
        [430, 800, true],
        [320, 568, false],
        [320, 568, true],
        [1200, 768, false],
        [1200, 768, true],
      ] as const) {
        const { block_id } = await create("Phone");
        const dev = await start(linkTo(north, block_id), "Phone", {
          viewport: { width, height },
          dark,
        });
        const { net, page } = dev;
        const shot = (name: string) =>
          capture(page, `pending-${name}-${String(width)}-${dark ? "dark" : "light"}`);
        net.hold("edit");
        await net.silence();
        await dev.button("Edit").tap();
        await dev.name.fill(long);
        await page.getByLabel("Web address").fill("crm.example/" + "deep/".repeat(12));
        await dev.form.getByRole("button", { name: "Save" }).tap();
        const sent = await net.edit(false);
        await dev.form.getByRole("button", { name: "Close" }).tap();
        await dev.progress.waitFor();
        await fits(page);
        await shot("saving");
        await dev.menu();
        await dev.tile(long).waitFor();
        await shot("saving-rail");
        if (dev.phone) await page.keyboard.press("Escape");
        await sent.lose();
        await dev.button("Try again").waitFor();
        await fits(page);
        if (dev.phone) await touchable(page, "region");
        await shot("unconfirmed");
        // The notice may lie over the page, which then scrolls clear of it.
        for (const what of ["Edit", "Remove"]) await dev.button(what).click({ trial: true });
        await teammate(block_id, { name: "Overtaken" });
        await dev.button("Try again").tap();
        await (await net.edit()).answer();
        await dev.button("Review").waitFor();
        await fits(page);
        await shot("refused");
        await dev.button("Review").tap();
        await page.locator('[data-conflict="name"]').waitFor();
        if (dev.phone) await touchable(page, "dialog");
        await fits(page);
        await shot("conflict");
        await dev.context.close();
      }
      return start(address(north), "Welcome back, dev");
    },
  };
  /** These end someone's authority, so each runs alone. */
  const alone: typeof cases = {
    // Dev's role changes before the edit is answered.
    "a lost role": async () => {
      const { block_id } = await create("Role");
      const dev = await start(linkTo(north, block_id), "Role");
      const { net, page } = dev;
      net.hold("edit");
      await dev.open();
      await dev.name.fill("Not allowed");
      await dev.sendOff();
      const sent = await net.edit(false);
      membership("dev", "UPDATE");
      assert.equal(await sent.answer(), 403);
      await dev.notice.getByText("Your changes to Role were not saved").waitFor();
      await dev.notice.getByText("Only the Owner and Admins can edit blocks.").waitFor();
      await dev.heading("Role");
      assert.equal(await page.getByText("Not allowed").count(), 0);
      await dev.button("Review").press("Enter");
      await dev.says("Your changes were not saved. You can still copy them.");
      assert.equal(await dev.name.inputValue(), "Not allowed");
      assert.equal(await dev.button("Save").count(), 0);
      return dev;
    },
    // Dev's membership ends with one edit on its way and one refused.
    "lost access": async () => {
      database.sql(`UPDATE memberships m SET role='admin' FROM accounts a
        WHERE a.id=m.account_id AND a.username='dev'`);
      const one = await create("Private");
      await create("Secret");
      const dev = await start(linkTo(north, one.block_id), "Private");
      const { net, page } = dev;
      net.hold("edit");
      await net.silence();
      await dev.open();
      await dev.name.fill("Refused text");
      await dev.sendOff();
      const refused = await net.edit(false);
      await teammate(one.block_id, { name: "Private too" });
      await refused.answer();
      await dev.notice.waitFor();
      await dev.tile("Secret").press("Enter");
      await dev.heading("Secret");
      await dev.open();
      await dev.name.fill("Pending text");
      await dev.sendOff();
      const sent = await net.edit();
      database.sql(`CREATE TABLE ended AS SELECT m.* FROM memberships m, accounts a, workspaces w
        WHERE a.id=m.account_id AND w.id=m.workspace_id AND w.name='North' AND a.username='dev'`);
      membership("dev", "DELETE FROM");
      await net.open("feed", "list");
      await dev.heading("Your access to this workspace ended");
      await sent.answer();
      await delay(200);
      const content = await page.content();
      for (const text of ["Refused text", "Pending text", "Private", "Secret"])
        assert(!content.includes(text), `${text} is still on the page`);
      // It comes back exactly as it was, and what was typed before does not.
      database.sql(`INSERT INTO memberships (id, workspace_id, account_id, role)
        SELECT id, workspace_id, account_id, role FROM ended`);
      await dev.recheck();
      await dev.tile("Private too").waitFor();
      await delay(200);
      assert.equal(await dev.notice.count(), 0);
      assert(!(await page.content()).includes("Refused text"));
      return dev;
    },
    "a lost session": async () => {
      const { block_id } = await create("Session");
      const dev = await start(linkTo(north, block_id), "Session");
      const { net, page } = dev;
      net.hold("edit");
      await net.silence();
      await dev.open();
      await dev.name.fill("Typed before");
      await dev.sendOff();
      const sent = await net.edit(false);
      database.sql(
        "DELETE FROM sessions WHERE account_id=(SELECT id FROM accounts WHERE username='dev')",
      );
      assert.equal(await sent.answer(), 401);
      await dev.says("Your session ended. Sign in again.");
      assert(!(await page.content()).includes("Typed before"));
      await net.open("feed", "edit");
      await dev.button("Sign in").click();
      await page.getByLabel("Username").fill("dev");
      await page.getByLabel("Password", { exact: true }).fill(workspacePassword);
      await dev.button("Sign in").click();
      await dev.heading("Session");
      await delay(200);
      assert.equal(await dev.notice.count(), 0);
      return dev;
    },
  };

  const started = performance.now();
  const chosen = (all: typeof cases) =>
    Object.entries(all).filter(([name]) => name.includes(process.env.SNOWBLOCKS_CASE ?? ""));
  const run = async ([name, one]: [string, () => Promise<Visitor>]) => {
    try {
      const { context, page } = await one();
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    } catch (error) {
      throw new Error(`Case "${name}" failed`, { cause: error });
    }
  };
  const inOrders: typeof cases = {
    "every order on a page, first half": () => deliveries("page", 0),
    "every order on a page, second half": () => deliveries("page", 1),
    "every order at home, first half": () => deliveries("home", 0),
    "every order at home, second half": () => deliveries("home", 1),
  };
  const waiting = chosen(part === "orders" ? inOrders : cases);
  const lanes = Array.from({ length: 4 }, async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) await run(next);
  });
  const failures = (await Promise.allSettled(lanes)).flatMap((o) =>
    o.status === "rejected" ? [o.reason as Error] : [],
  );
  if (failures.length) throw new AggregateError(failures);
  if (part === "cases") for (const one of chosen(alone)) await run(one);
  console.log(
    JSON.stringify({
      check: `pending-${part}`,
      seconds: Math.round((performance.now() - started) / 1000),
    }),
  );
  outside.close();
  await running.stop();
}
