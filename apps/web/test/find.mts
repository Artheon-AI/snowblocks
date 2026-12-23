import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

import type { Browser, Locator } from "playwright";

import { edit, removed, remove } from "./block-edits.mts";
import { add, added, crm, cutOff, site, visit, type Block, type Visitor } from "./blocks.mts";
import { capture } from "./station.mts";
import { post, webOrigin } from "./support.mts";
import { expect, fits, seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

const desktop = { width: 1200, height: 768 };
const long = "Quarterly".repeat(6) + " customer relationship review";

/**
 * Find a saved block from Home, search, a link and restored tabs. Each case
 * starts with a browser of its own. None of this may open the app a block leads
 * to, or say anything about a workspace the person cannot open.
 */
export async function browserFind(database: Postgres, browser: Browser) {
  const { running, instance_id } = await seedTeam(database, "find-browser");
  const origin = await webOrigin("127.0.0.1", running.url);
  const outside = await site();
  const alexApi = await signIn(running.url, instance_id, "alex");
  const beaApi = await signIn(running.url, instance_id, "bea");
  const north = await alexApi.enter("North");
  const south = await alexApi.enter("South");
  const save = async (place: typeof north, name: string, at = name.toLowerCase()) =>
    (await added(await add(place, { ...crm, name, destination: outside.url + at }))).block;
  const blocks: Record<string, Block> = {};
  for (const name of ["CRM", "Wiki", "Mail", "Docs", "Chat", "Billing"])
    blocks[name] = await save(north, name);
  const southCrm = await save(south, "CRM", "south-crm");
  await save(south, "Orchard ledger", "orchard");

  const address = (id: string) => `${origin}/instances/${instance_id}/workspaces/${id}`;
  const northUrl = address(north.context.workspace_id);
  const southUrl = address(south.context.workspace_id);
  const linkTo = (id: string, workspace = northUrl) => `${workspace}?page=block-${id}`;
  const role = (username: string, to: string) =>
    database.sql(`UPDATE memberships m SET role='${to}' FROM accounts a, workspaces w
      WHERE a.id=m.account_id AND w.id=m.workspace_id AND w.name='North' AND a.username='${username}'`);

  const consoles: string[] = [];
  let arriving: Promise<unknown> = Promise.resolve();
  async function start(username: string, viewport = desktop, dark = false, link = northUrl) {
    const workspace = link.startsWith(northUrl) ? "North" : "South";
    // One at a time, because the instance limits how many it checks at once.
    const arrival = arriving.then(() => visit(browser, link, workspace, username, viewport, dark));
    arriving = arrival.catch(() => {});
    const visitor = await arrival;
    const { context, button } = visitor;
    context.on("console", (message) => consoles.push(message.text()));
    context.on("weberror", (error) => consoles.push(String(error.error())));
    const on = (page: Visitor["page"]) => ({
      ...visitor,
      page,
      input: page.getByRole("combobox"),
      options: page.getByRole("option"),
      option: (name: string) => page.getByRole("option", { name }),
      selected: page.getByRole("option", { selected: true }),
      window: page.getByRole("dialog"),
      preview: page.getByRole("complementary", { name: "Preview" }),
      cards: page.getByRole("region", { name: "Recently visited" }).getByRole("button"),
      /** The name on each card, above where it leads. */
      recent: () =>
        page
          .getByRole("region", { name: "Recently visited" })
          .getByRole("button")
          .evaluateAll((all) =>
            all.map((card) => (card as HTMLElement).innerText.split(/\n+/).at(-2)),
          ),
      tabs: () =>
        page.getByRole("tab").evaluateAll((all) => all.map((tab) => tab.getAttribute("title"))),
      focused: (locator: Locator) => locator.and(page.locator(":focus")).waitFor(),
      /** The keyboard is somewhere on the page, not lost with what it was on. */
      keepsFocus: () =>
        page.waitForFunction(() =>
          document.querySelector("#sheet")?.contains(document.activeElement),
        ),
      go: async (url: string) => {
        await page.goto(url);
      },
      searchFor: async (text: string) => {
        // The keyboard goes back to the page a moment after a window closes.
        await page.getByRole("dialog").waitFor({ state: "hidden" });
        await page.waitForTimeout(100);
        await page.keyboard.press("Control+k");
        await page.getByRole("combobox").fill(text);
      },
      signOut: async () => {
        await button("Settings").press("Enter");
        await button("Sign out this device").click();
        await button("Sign in").waitFor();
      },
      signIn: async (name: string) => {
        await button("Sign in").click();
        await page.getByLabel("Username").fill(name);
        await page.getByLabel("Password", { exact: true }).fill("synthetic workspace passphrase");
        await button("Sign in").click();
      },
    });
    return { ...on(visitor.page), on };
  }

  type Cases = Record<string, () => Promise<Visitor>>;
  /** These leave the blocks and each other's access alone. */
  const reading: Cases = {
    "recent places": async () => {
      const alex = await start("alex");
      await alex.says("No recent places yet.");
      await capture(alex.page, "find-home-empty");
      // Seven places, one after another. Home keeps the last six.
      for (const name of ["CRM", "Wiki", "Mail", "Docs", "Chat", "Billing"]) {
        await alex.tile(name).press("Enter");
        await alex.heading(name);
      }
      await alex.button("alex, account menu").press("Enter");
      await alex.page.getByRole("menuitem", { name: "Keyboard shortcuts" }).press("Enter");
      await alex.heading("Keyboard shortcuts");
      await alex.button("Home").press("Enter");
      await alex.heading("Welcome back, alex");
      const seven = ["Keyboard shortcuts", "Billing", "Chat", "Docs", "Mail", "Wiki"];
      assert.deepEqual(await alex.recent(), seven);
      await capture(alex.page, "find-home");
      // The theme on offer is the other one, also when the system changes meanwhile.
      const theme = (name: string) => alex.page.getByRole("menuitem", { name }).waitFor();
      await alex.button("alex, account menu").press("Enter");
      await theme("Dark theme");
      await alex.page.emulateMedia({ colorScheme: "dark" });
      await theme("Light theme");
      await alex.page.keyboard.press("Escape");
      await capture(alex.page, "find-home-dark");
      await alex.page.emulateMedia({ colorScheme: "light" });
      // An address that leads nowhere takes no place away.
      await alex.go(linkTo(crypto.randomUUID()));
      await alex.heading("Block unavailable");
      await alex.button("Go Home").press("Enter");
      await alex.cards.first().waitFor();
      assert.deepEqual(await alex.recent(), seven);
      // Going back to one moves it to the front.
      await alex.cards.filter({ hasText: "Mail" }).press("Enter");
      await alex.heading("Mail");
      await alex.keepsFocus();
      assert.equal(alex.page.url(), linkTo(blocks.Mail!.block_id));
      await alex.button("Home").press("Enter");
      const order = ["Mail", ...seven.filter((name) => name !== "Mail")];
      assert.deepEqual(await alex.recent(), order);
      // They are still there after closing the page and opening another one.
      const page = await alex.context.newPage();
      await alex.page.close();
      const again = alex.on(page);
      await again.go(northUrl);
      await again.cards.first().waitFor();
      assert.deepEqual(await again.recent(), order);
      await again.cards.filter({ hasText: "Docs" }).click({ modifiers: ["ControlOrMeta"] });
      await page.getByRole("tab", { name: "Docs", selected: true }).waitFor();
      assert.equal(await page.getByRole("tab").count(), 2);
      // This device remembers which places, never what they are called or lead to.
      const stored = await page.evaluate(() => JSON.stringify(localStorage));
      assert(stored.includes(blocks.Docs!.block_id));
      for (const value of ["Docs", "Mail", outside.url, "mail"]) assert(!stored.includes(value));
      assert.equal(alex.context.pages().length, 1);
      // Another workspace has its own.
      await again.go(southUrl);
      await page.getByText("No recent places yet.").waitFor();
      return alex;
    },

    "the keys this computer has": async () => {
      const alex = await start("alex");
      // A sign, and what a screen reader says for it.
      for (const [platform, search, tab] of [
        ["Win32", "Ctrl K", "Ctrl ↵Enter"],
        ["MacIntel", "⌘Command K", "⌘Command ↵Enter"],
      ] as const) {
        await alex.context.addInitScript(
          `Object.defineProperty(navigator, "platform", { value: "${platform}", configurable: true })`,
        );
        await alex.page.reload();
        await alex.button("Search North").getByText(search, { exact: true }).waitFor();
        await alex.searchFor("CRM");
        await alex.window.getByText(tab, { exact: true }).waitFor();
        await alex.page.keyboard.press("Escape");
      }
      return alex;
    },

    "each window keeps its own tabs": async () => {
      const alex = await start("alex");
      await alex.tile("CRM").press("Enter");
      await alex.heading("CRM");
      // Another window starts from what was used last, then goes its own way.
      const two = alex.on(await alex.context.newPage());
      const at = (window: typeof two, name: string) =>
        window.page.getByRole("heading", { name, exact: true }).waitFor();
      const open = (window: typeof two, name: string, modifiers: ["ControlOrMeta"] | [] = []) =>
        window.page
          .getByRole("button", { name: new RegExp(`^${name}, opens `) })
          .click({ modifiers });
      await two.go(origin);
      await at(two, "CRM");
      await open(two, "Mail", ["ControlOrMeta"]);
      await at(two, "Mail");
      await two.page.getByRole("button", { name: "alex, account menu" }).click();
      await two.page.getByRole("menuitem", { name: "Dark theme" }).click();
      await open(alex, "Docs");
      await at(alex, "Docs");
      for (const reload of [false, true]) {
        if (reload) await Promise.all([alex.page.reload(), two.page.reload()]);
        await at(alex, "Docs");
        await at(two, "Mail");
        assert.deepEqual(await alex.tabs(), ["Docs"]);
        assert.deepEqual(await two.tabs(), ["CRM", "Mail"]);
        // What belongs to the device is the same in both.
        for (const { page } of [alex, two])
          await page.waitForFunction(() => document.documentElement.dataset.theme === "dark");
      }
      await two.page.getByRole("button", { name: "Home", exact: true }).click();
      await two.cards.first().waitFor();
      assert.deepEqual(new Set(await two.recent()), new Set(["Docs", "Mail", "CRM"]));
      // Closing the window used last and opening the app again brings its tabs back.
      await alex.page.close();
      await two.page.close();
      const again = alex.on(await alex.context.newPage());
      await again.go(origin);
      await at(again, "Welcome back, alex");
      assert.deepEqual(await again.tabs(), ["CRM", "Home"]);
      await again.page.getByRole("button", { name: "Back", exact: true }).click();
      await at(again, "Mail");

      // A layout saved by an earlier version listed only the places.
      await again.page.evaluate(
        (places) => {
          const key = Object.keys(localStorage).find((k) => k.startsWith("snowblocks:layout:"))!;
          const tab = { id: "one", place: places[0], back: places.slice(1), forward: ["help"] };
          const saved = { tabs: [tab], active: "one", recent: places, width: 300, theme: "light" };
          localStorage.setItem(key, JSON.stringify(saved));
          sessionStorage.clear();
        },
        ["Wiki", "Chat"].map((name) => `block-${blocks[name]!.block_id}`),
      );
      await again.go(origin);
      await at(again, "Wiki");
      assert.deepEqual(await again.tabs(), ["Wiki"]);
      await again.page.getByRole("button", { name: "Back", exact: true }).click();
      await at(again, "Chat");
      for (const name of ["Wiki", "Getting around"]) {
        await again.page.getByRole("button", { name: "Forward", exact: true }).click();
        await at(again, name);
      }
      return alex;
    },

    "the browser's own Back and Forward": async () => {
      const alex = await start("alex");
      const { page } = alex;
      for (const name of ["CRM", "Wiki"]) {
        await alex.tile(name).press("Enter");
        await alex.heading(name);
      }
      await alex.tile("Mail").click({ modifiers: ["ControlOrMeta"] });
      const shows = async (name: string, tabs: string[], back: boolean, forward: boolean) => {
        await alex.heading(name);
        assert.deepEqual(await alex.tabs(), tabs);
        const shown = name.startsWith("Welcome") ? "Home" : name;
        await page.getByRole("tab", { name: shown, selected: true }).waitFor();
        assert.equal(await alex.button("Back").isEnabled(), back, `Back at ${name}`);
        assert.equal(await alex.button("Forward").isEnabled(), forward, `Forward at ${name}`);
      };
      await shows("Mail", ["Wiki", "Mail"], false, false);
      // It goes back to the tab that was open then, and leaves the other one alone.
      await page.goBack();
      await shows("Wiki", ["Wiki", "Mail"], true, false);
      await page.goBack();
      await shows("CRM", ["CRM", "Mail"], true, true);
      await page.reload();
      await shows("CRM", ["CRM", "Mail"], true, true);
      await page.goForward();
      await shows("Wiki", ["Wiki", "Mail"], true, false);
      await page.goForward();
      await shows("Mail", ["Wiki", "Mail"], false, false);
      await page.goBack();
      await page.goBack();
      // The app's own buttons go on from there.
      await alex.button("Forward").press("Enter");
      await shows("Wiki", ["Wiki", "Mail"], true, false);
      for (const [name, more] of [
        ["CRM", true],
        ["Welcome back, alex", false],
      ] as const) {
        await alex.button("Back").press("Enter");
        await shows(name, [more ? name : "Home", "Mail"], more, true);
      }
      await page.goBack();
      await shows("CRM", ["CRM", "Mail"], true, true);
      // A tab closed since then opens again.
      await alex.button("Close CRM").press("Enter");
      await shows("Mail", ["Mail"], false, false);
      await page.goBack();
      await shows("CRM", ["Mail", "CRM"], true, false);
      return alex;
    },

    "a link wins over saved tabs": async () => {
      const alex = await start("alex", desktop, false, linkTo(blocks.CRM!.block_id));
      await alex.heading("CRM");
      await alex.tile("Wiki").click({ modifiers: ["ControlOrMeta"] });
      await alex.heading("Wiki");
      await alex.signOut();
      await alex.go(linkTo(blocks.Docs!.block_id));
      await alex.signIn("alex");
      await alex.heading("Docs");
      assert.deepEqual(await alex.tabs(), ["CRM", "Docs"]);
      await alex.button("Home").press("Enter");
      assert.deepEqual(await alex.recent(), ["Docs", "Wiki", "CRM"]);

      // South has a block with the same name. Its address opens nothing here.
      for (const id of [southCrm.block_id, crypto.randomUUID()]) {
        await alex.go(linkTo(id));
        await alex.heading("Block unavailable");
        assert.equal(await alex.page.getByRole("link").count(), 0);
        await alex.page.reload();
        await alex.heading("Block unavailable");
        await alex.button("Go Home").press("Enter");
        await alex.heading("Welcome back, alex");
        await alex.keepsFocus();
        assert.deepEqual(await alex.recent(), ["Docs", "Wiki", "CRM"]);
        const stored = await alex.page.evaluate(() => JSON.stringify(localStorage));
        assert(!stored.includes(id), "A block that is not here was remembered");
      }
      await alex.go(northUrl + "?page=block-nothing");
      await alex.heading("Page unavailable");
      await alex.button("Go Home").press("Enter");
      await alex.heading("Welcome back, alex");

      // The next person on this browser finds nothing of Alex's.
      await alex.signOut();
      await alex.signIn("cam");
      await alex.heading("Welcome back, cam");
      await alex.says("No recent places yet.");
      assert.deepEqual(await alex.tabs(), ["Home"]);
      await alex.signOut();
      await alex.signIn("alex");
      await alex.cards.first().waitFor();
      assert.deepEqual(await alex.recent(), ["Docs", "Wiki", "CRM"]);
      return alex;
    },

    "search by keyboard": async () => {
      const alex = await start("alex");
      const field = alex.button("Search North");
      await field.press("Enter");
      await alex.focused(alex.input);
      await capture(alex.page, "find-search");
      await alex.input.fill("wik");
      await alex.selected.filter({ hasText: "Wiki" }).waitFor();
      await alex.preview.getByText(blocks.Wiki!.destination, { exact: true }).waitFor();
      await capture(alex.page, "find-search-block");
      await alex.input.press("Escape");
      await alex.window.waitFor({ state: "hidden" });
      await alex.focused(field);

      // The arrows go round, and the preview goes with them.
      await alex.searchFor(new URL(outside.url).host);
      assert.equal(await alex.options.count(), 6);
      for (const [key, name] of [
        ["ArrowUp", "Billing"],
        ["ArrowDown", "CRM"],
        ["ArrowDown", "Wiki"],
      ] as const) {
        await alex.input.press(key);
        await alex.selected.filter({ hasText: name }).waitFor();
        await alex.preview.getByRole("heading", { name }).waitFor();
        assert.equal(
          await alex.input.getAttribute("aria-activedescendant"),
          await alex.selected.getAttribute("id"),
        );
      }
      await alex.input.press("Enter");
      await alex.window.waitFor({ state: "hidden" });
      await alex.heading("Wiki");
      await alex.keepsFocus();

      // Enter and Escape belong to an input method until it has finished a word.
      await alex.searchFor("docs");
      await alex.option("Docs").waitFor();
      await alex.input.evaluate((input) => {
        const key = (name: string, init: KeyboardEventInit) =>
          input.dispatchEvent(
            new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...init }),
          );
        input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
        key("Enter", { isComposing: true });
        key("Escape", { isComposing: true });
        input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
        // Safari ends the word first and only marks the key.
        key("Enter", { keyCode: 229 });
      });
      await alex.page.waitForTimeout(100);
      assert(await alex.window.isVisible(), "Choosing a word opened a result");
      await alex.input.press("Control+Enter");
      await alex.page.getByRole("tab", { name: "Docs", selected: true }).waitFor();
      assert.equal(await alex.page.getByRole("tab").count(), 2);

      // Nothing of South is here except its name, whatever is asked.
      for (const text of ["orchard", "south-crm", southCrm.block_id]) {
        await alex.searchFor(text);
        await alex.says("No matches");
        assert.equal(await alex.options.count(), 0);
        await alex.input.press("Escape");
      }
      await alex.searchFor("crm");
      assert.equal(await alex.options.count(), 1);
      await alex.preview.getByText(blocks.CRM!.destination, { exact: true }).waitFor();
      await alex.input.fill("south");
      await alex.selected.filter({ hasText: "South" }).waitFor();
      assert.equal(await alex.options.count(), 1);
      assert.deepEqual((await alex.preview.innerText()).split(/\n+/).filter(Boolean), [
        "South",
        "Switch to this workspace",
      ]);
      await capture(alex.page, "find-search-workspace");
      await alex.input.press("Enter");
      await alex.heading("South");
      await alex.says("No recent places yet.");
      await alex.searchFor("orchard");
      await alex.option("Orchard ledger").waitFor();
      await alex.input.fill("wiki");
      await alex.says("No matches");
      await alex.input.press("Escape");
      assert.equal(alex.context.pages().length, 1);
      return alex;
    },

    "commands by role": async () => {
      const dev = await start("dev");
      const form = dev.page.getByRole("dialog", { name: "Add a block" });
      await dev.button("Search North").press("Enter");
      await dev.input.fill("add");
      await dev.option("Add a block").waitFor();
      await dev.input.press("Enter");
      await form.waitFor();
      await dev.focused(dev.page.getByLabel("Name", { exact: true }));
      await dev.page.keyboard.press("Escape");
      await form.waitFor({ state: "hidden" });
      await dev.focused(dev.button("Search North"));
      // The role ends while the command is on screen.
      await dev.searchFor("add");
      await dev.option("Add a block").waitFor();
      role("dev", "editor");
      await dev.recheck();
      await dev.option("Add a block").waitFor({ state: "detached" });
      await dev.input.fill("team");
      assert.equal(await dev.option("Team settings").count(), 0);
      role("dev", "admin");
      await dev.context.close();
      const cam = await start("cam");
      await cam.searchFor("");
      await cam.option("Wiki").waitFor();
      for (const name of ["Add a block", "Team settings", "New workspace"])
        assert.equal(await cam.option(name).count(), 0, `An Editor was offered ${name}`);
      return cam;
    },

    "a list that cannot be read": async () => {
      const alex = await start("alex", desktop, false, linkTo(blocks.CRM!.block_id));
      const { page } = alex;
      await alex.heading("CRM");
      await alex.button("Home").press("Enter");
      await alex.cards.first().waitFor();
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      const restore = await cutOff(page, async (route) => {
        await held;
        await route.abort();
      });
      await page.reload();
      await page.getByText("Loading recent places…").waitFor({ state: "attached" });
      await capture(page, "find-home-loading");
      await alex.searchFor("crm");
      await alex.window.getByText("Loading blocks…").waitFor();
      await capture(page, "find-search-loading");
      release();
      const missing = "Could not load this workspace’s blocks.";
      await alex.window.getByText(missing).waitFor();
      assert.equal(await page.getByText("No matches").count(), 0, "It was never searched");
      await capture(page, "find-search-failed");
      await alex.input.press("Escape");
      await alex.says("Could not load your recent blocks.");
      assert.equal(await page.getByText("No recent places yet.").count(), 0);
      await capture(page, "find-home-failed");
      await alex.searchFor("crm");
      await restore(() => alex.window.getByRole("button", { name: "Retry" }).press("Enter"));
      await alex.option("CRM").waitFor();
      await alex.focused(alex.input);
      await alex.input.press("Escape");
      assert.deepEqual(await alex.recent(), ["CRM"]);
      return alex;
    },

    "someone else's workspace": async () => {
      const bea = await start("bea", desktop, false, southUrl);
      await bea.tile("Orchard ledger").press("Enter");
      await bea.heading("Orchard ledger");
      const secret = blocks.Billing!;
      const hidden = async () => {
        const content = await bea.page.content();
        for (const value of ["North", "Billing", secret.destination])
          assert(!content.includes(value), "Bea learned about North");
        assert.equal(await bea.page.title(), "Snowblocks");
      };
      await bea.go(linkTo(secret.block_id, southUrl));
      await bea.heading("Block unavailable");
      await hidden();
      await bea.searchFor(secret.block_id);
      await bea.says("No matches");
      await hidden();
      await bea.go(linkTo(secret.block_id));
      await bea.heading("Workspace unavailable");
      await hidden();
      await bea.page.getByRole("link", { name: "Return to this instance" }).press("Enter");
      await bea.heading("South");
      await hidden();
      await bea.page.goBack();
      await bea.heading("Workspace unavailable");
      await hidden();
      for (const membership_id of [
        north.context.membership_id,
        (await beaApi.enter("South")).context.membership_id,
      ])
        await expect(
          await post(
            running.url,
            `workspaces/${north.context.workspace_id}/blocks`,
            { workspace: { ...north.context, actor: beaApi.actor, membership_id }, seen: [] },
            beaApi.cookie,
          ),
          403,
          { error: "forbidden" },
        );
      return bea;
    },
  };
  const changing: Cases = {
    "renamed, then removed": async () => {
      const block = await save(north, "Pipeline");
      const alex = await start("alex", desktop, false, linkTo(block.block_id));
      await alex.heading("Pipeline");
      await alex.button("New tab").press("Enter");
      await alex.heading("Welcome back, alex");
      assert.deepEqual(await alex.recent(), ["Pipeline"]);
      await alex.searchFor("pipeline");
      await alex.option("Pipeline").waitFor();
      const { block: renamed } = await added(await edit(north, block, { name: "Deals" }));
      await alex.says("No matches");
      await alex.input.fill("deals");
      await alex.option("Deals").waitFor();
      await alex.input.press("Escape");
      const everywhere = async () => {
        await alex.tile("Deals").waitFor();
        assert.deepEqual(await alex.recent(), ["Deals"]);
        assert.deepEqual(await alex.tabs(), ["Deals", "Home"]);
        assert(!(await alex.page.content()).includes("Pipeline"));
      };
      await everywhere();
      await alex.page.reload();
      await everywhere();

      // It is removed while it is the result about to be opened.
      await alex.searchFor("al");
      await alex.selected.filter({ hasText: "Deals" }).waitFor();
      assert((await alex.options.count()) > 1);
      await removed(await remove(north, renamed));
      await alex.option("Deals").waitFor({ state: "detached" });
      await alex.input.press("Enter");
      assert(await alex.input.isVisible(), "Something else opened in its place");
      assert.equal(await alex.selected.count(), 0);
      await alex.input.press("ArrowDown");
      await alex.selected.waitFor();
      await alex.input.press("Escape");
      const nowhere = async () => {
        await alex.says("No recent places yet.");
        assert.equal(await alex.tile("Deals").count(), 0);
        assert.deepEqual(await alex.tabs(), ["Home"]);
        const stored = await alex.page.evaluate(() => JSON.stringify(localStorage));
        assert(!stored.includes(block.block_id), "A removed block is still remembered");
      };
      await nowhere();
      await alex.page.reload();
      await nowhere();
      await alex.go(linkTo(block.block_id));
      await alex.heading("Block unavailable");
      await alex.button("Go Home").press("Enter");
      await nowhere();

      // One that was open when the person left is gone when they come back.
      const board = await save(north, "Board");
      await alex.go(linkTo(board.block_id));
      await alex.heading("Board");
      await alex.go("about:blank");
      await removed(await remove(north, board));
      await alex.go(origin);
      await alex.heading("Welcome back, alex");
      assert.deepEqual(await alex.tabs(), ["Home"]);
      assert.equal(alex.page.url(), northUrl);
      await alex.go(linkTo(board.block_id));
      await alex.heading("Block unavailable");
      return alex;
    },

    "on a phone, until access ends": async () => {
      const block = await save(north, long, "deep/".repeat(40));
      for (const [width, dark] of [
        [430, false],
        [320, true],
      ] as const) {
        const cam = await start("cam", { width, height: width === 320 ? 568 : 800 }, dark);
        const { page } = cam;
        const size = String(width);
        const both = async (name: string) => {
          for (const colorScheme of ["light", "dark"] as const) {
            await page.emulateMedia({ colorScheme });
            await capture(page, name + "-" + colorScheme);
          }
        };
        const tapSearch = () =>
          page.locator("header").getByRole("button", { name: "Search" }).tap();
        for (const name of ["CRM", "Wiki", "Mail", long]) {
          await tapSearch();
          await cam.input.fill(name.slice(0, 30));
          await cam.option(name).waitFor();
          const box = await cam.option(name).boundingBox();
          assert(box && box.height >= 44, "A result is too small to tap");
          await cam.option(name).tap();
          await cam.heading(name);
          await fits(page);
        }
        await cam.menu();
        await page.getByRole("dialog").getByRole("button", { name: "Home", exact: true }).tap();
        await cam.heading("Welcome back, cam");
        await cam.cards.first().waitFor();
        assert.deepEqual(await cam.recent(), [long, "Mail", "Wiki", "CRM"]);
        for (const card of await cam.cards.all()) {
          const box = await card.boundingBox();
          assert(box && box.height >= 44 && box.x >= 0 && box.x + box.width <= width);
        }
        await fits(page);
        await both("find-home-" + size);
        await tapSearch();
        await both("find-search-" + size);
        await cam.input.fill("q");
        await cam.option(long).waitFor();
        // A long name gives way. What tells the results apart stays on screen.
        const overflow = await page
          .getByRole("listbox")
          .evaluate((list) => list.scrollWidth - list.clientWidth);
        assert.equal(overflow, 0);
        await fits(page);
        await both("find-search-long-" + size);
        if (width === 430) {
          await cam.context.close();
          continue;
        }

        // Cam loses North with a result under their thumb.
        database.sql(`DELETE FROM memberships m USING accounts a, workspaces w
          WHERE a.id=m.account_id AND w.id=m.workspace_id AND w.name='North' AND a.username='cam'`);
        await cam.recheck();
        const ended = page.getByRole("heading", { name: "Your access to this workspace ended" });
        await ended.waitFor();
        const nothing = async () => {
          assert.equal(await cam.window.count(), 0);
          const content = await page.content();
          for (const value of ["North", "Wiki", long, block.destination])
            assert(!content.includes(value), "Something of North is still on the page");
          assert.equal(await page.title(), "Snowblocks");
        };
        await nothing();
        await cam.focused(ended);
        await fits(page);
        await capture(page, "find-access-ended-320");
        await page.getByRole("button", { name: /Open South/ }).tap();
        await cam.heading("South");
        await cam.says("No recent places yet.");
        await nothing();
        await page.goBack();
        await cam.heading("Workspace unavailable");
        await nothing();
        return cam;
      }
      throw new Error("unreachable");
    },
  };
  for (const cases of [reading, changing]) {
    const outcomes = await Promise.allSettled(
      Object.entries(cases).map(async ([name, run]) => {
        try {
          await (await run()).context.close();
        } catch (error) {
          throw new Error(`Case "${name}" failed`, { cause: error });
        }
      }),
    );
    const failures = outcomes.flatMap((o) => (o.status === "rejected" ? [o.reason] : []));
    if (failures.length) throw new AggregateError(failures);
  }

  // Looking for a block, previewing it and coming back to it never open it.
  assert.deepEqual(outside.visits, [], "The app a block leads to was contacted");
  outside.close();
  await running.stop();
  const logs =
    consoles.join("\n") +
    running.logs() +
    readFileSync(path.join(database.socket, "data/server.log"), "utf8");
  for (const value of [
    ...Object.keys(blocks).filter((name) => name !== "Chat"),
    "Pipeline",
    "Deals",
    "Board",
    "Orchard",
    long,
    new URL(outside.url).host,
    ...Object.values(blocks).map((block) => block.block_id),
  ])
    assert(!logs.includes(value), "Private block data in diagnostics");
}
